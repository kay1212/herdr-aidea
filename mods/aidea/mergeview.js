import { div } from "gpui-kit";
import { v_flex, h_flex, Editor, EditorState, Scrollbar, v_virtual_list, VirtualListScrollHandle } from "gpui-base";
import { exec, readTextFile, writeTextFile, openOverlay, closeOverlay, shared, setShared, settings, theme } from "herdr";
import * as M from "./merge3.js";
import { readMergeInput, applyMerged } from "./gitflow.js";
import { blobDiffArgs } from "./git.js";
import { button, gitRunner } from "./gitactions.js";
import { answersDelete } from "./tree.js";
import { langOf, syntaxColors, basename } from "./lib.js";

const PROGRESS_KEY = "aidea.merge";
const DRAFT_KEY = "aidea.merge.draft";
const EDIT_CTX = "HerdrAideaMergeEdit";
// hitZone reads clicks by these widths: the two gutter cells on each side and the reset cell at the end of the middle column.
const SIDE_CELL = 28;
const GUTTER = SIDE_CELL * 2;
const RESET = 24;
const MAX_RESULT_BYTES = 1024 * 1024;
const TINT = "55";
const SIDES = ["base", "left", "right"];

const untab = (text) => text.replace(/[^\t]*\t/g, (s) => s.slice(0, -1).padEnd((s.length - 1) - ((s.length - 1) % 4) + 4));
const token = () => `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
const record = (key) => {
  const value = shared(key);
  return value && typeof value === "object" ? value : {};
};
const changesSide = (kind, side) => kind === side || kind === "both" || kind === "conflict";

function failureLines(failure) {
  const lines = failure.command ? [`$ git ${failure.command.join(" ")}`] : [];
  const result = failure.result ?? {};
  for (const stream of [result.stderr, result.stdout]) {
    const text = (stream ?? "").replace(/\s+$/, "");
    if (text) lines.push(...text.split("\n"));
  }
  if (lines.length <= (failure.command ? 1 : 0)) lines.push(`(exit code ${result.code}, no output)`);
  return lines;
}

// applyMerged needs true or false for "written or not"; writeTextFile rejects both for a stale baseline and for real
// errors, so the disk is read again to tell them apart: only a real error may surface as a failure.
function writer(abs, text, expected) {
  const matches = async () => {
    try {
      return ((await readTextFile(abs)) ?? null) === expected;
    } catch {
      return false;
    }
  };
  return async () => {
    if (!(await matches())) return false;
    try {
      await writeTextFile(abs, text, expected);
      return true;
    } catch (error) {
      if (!(await matches())) return false;
      throw error;
    }
  };
}

export class MergeView {
  init(p, cx) {
    this.p = p;
    this.key = M.mergeKey(p.root, p.path);
    this.abs = `${p.root}/${p.path}`;
    this.run = gitRunner(p.root);
    this.phase = "loading";
    this.showBase = false;
    this.current = null;
    this.edit = null;
    this.press = null;
    this.pending = null;
    this.busy = false;
    this.over = null;
    this.message = null;
    this.ended = false;
    this.rows = [];
    this.firstRow = new Map();
    this.scroll = VirtualListScrollHandle.new();
    // The code editor binds Escape and Cmd-Enter for itself in a deeper context; binding again there, later, puts ours first.
    cx.bind_keys([
      { keystroke: "cmd-enter", action: "aidea::mergeDone", context: `${EDIT_CTX} > Input` },
      { keystroke: "escape", action: "aidea::mergeCancelEdit", context: `${EDIT_CTX} > Input` },
    ]);
    // A window does not take the keyboard when it opens.
    this.handle = cx.focus_handle();
    this.handle.focus();
    cx.timer.after(120, () => { if (!this.edit) this.handle.focus(); });
    cx.spawn(async (cx) => {
      let input;
      try {
        input = await readMergeInput(this.run, { path: p.path, mode: p.mode }, (rel) => readTextFile(`${p.root}/${rel}`));
      } catch (error) {
        input = { kind: "failed", failed: { command: null, result: { code: -1, stdout: "", stderr: String(error?.message ?? error) } } };
      }
      this.settle(input);
      cx.notify();
    });
  }

  titles() {
    if (this.p.mode !== "rebase") return { left: this.p.left ?? "", right: this.p.right ?? "" };
    const { commit, branch, onto } = this.p;
    return {
      left: commit ? `Rebasing ${commit.slice(0, 7)} from ${branch}` : `Rebasing from ${branch}`,
      right: `Already rebased commits and commits from ${onto}`,
    };
  }

  settle(input) {
    let restoring = false;
    try {
      this.load(input, () => { restoring = true; });
    } catch (error) {
      // A draft that throws on restore would throw again on every reopen.
      if (restoring) setShared(DRAFT_KEY, M.dropRecord(record(DRAFT_KEY), this.key));
      this.edit = null;
      this.phase = "failed";
      this.failure = { command: null, result: { code: -1, stdout: "", stderr: String(error?.message ?? error) } };
    }
  }

  load(input, restoringDraft) {
    if (input.kind === "resolved") { this.phase = "resolved"; return; }
    if (input.kind === "unmergeable") { this.phase = "unmergeable"; this.reason = input.reason; return; }
    if (input.kind !== "ready") { this.phase = "failed"; this.failure = input.failed; return; }
    const { texts, filtered, diffs, identity } = input;
    const hunks = {};
    for (const [i, side] of [[1, "left"], [2, "right"]]) {
      hunks[side] = M.parseHunks(diffs[side]);
      if (hunks[side] === null) {
        this.phase = "failed";
        this.failure = { command: blobDiffArgs(identity.oids[0], identity.oids[i]), result: { code: 0, stdout: diffs[side], stderr: "" } };
        return;
      }
    }
    this.form = M.worktreeForm(SIDES.map((s) => texts[s]), SIDES.map((s) => filtered[s]));
    if (this.form === "other") { this.phase = "unmergeable"; this.reason = "This file is converted by git when checked out"; return; }
    this.texts = texts;
    this.identity = identity;
    this.disk = input.disk;
    this.lines = Object.fromEntries(SIDES.map((s) => [s, M.splitLines(texts[s])]));
    this.eol = M.eolOf(this.lines);
    this.blocks = M.mergeBlocks(this.lines.base, this.lines.left, this.lines.right, hunks.left, hunks.right);
    this.changes = this.blocks.map((b, i) => (b.kind === "same" ? -1 : i)).filter((i) => i >= 0);
    this.hardTabs = /^\t/m.test(texts.base);
    this.tabSize = !this.hardTabs && /^ {2}\S/m.test(texts.base) && !/^ {4}\S/m.test(texts.base) ? 2 : 4;
    this.digits = String(Math.max(...SIDES.map((s) => this.lines[s].length), 1)).length;

    const saved = record(PROGRESS_KEY)[this.key];
    this.states = M.initialStates(this.blocks);
    if (M.usableProgress(saved, { mode: this.p.mode, identity, blockCount: this.blocks.length })) this.states = saved.states;
    else if (saved) setShared(PROGRESS_KEY, M.dropRecord(record(PROGRESS_KEY), this.key));
    this.phase = "ready";
    this.refresh();

    const draft = record(DRAFT_KEY)[this.key];
    const block = draft?.block;
    if (draft && M.sameIdentity(draft.identity, identity) && Number.isInteger(block) && this.blocks[block] && this.blocks[block].kind !== "same"
      && typeof draft.text === "string" && typeof draft.base === "string") {
      restoringDraft();
      this.startEdit(block, { text: draft.text, base: draft.base });
    } else if (draft) {
      setShared(DRAFT_KEY, M.dropRecord(record(DRAFT_KEY), this.key));
    }
    if (this.current === null) {
      this.current = this.changes.find((i) => !M.handled(this.blocks[i], this.states[i])) ?? this.changes[0] ?? null;
    }
    if (this.current !== null) this.scroll.scroll_to_item(this.firstRow.get(this.current), "center");
  }

  refresh() {
    this.rows = M.displayRows(this.blocks, this.states, this.lines, { showBase: this.showBase });
    this.firstRow = new Map();
    this.rows.forEach((row, i) => { if (row.first) this.firstRow.set(row.block, i); });
  }

  setStates(next) {
    this.states = next;
    this.refresh();
    if (this.ended) return;
    setShared(PROGRESS_KEY, M.saveRecord(record(PROGRESS_KEY), this.key, { mode: this.p.mode, identity: this.identity, states: next }, Date.now()));
  }

  forget() {
    this.ended = true;
    for (const key of [PROGRESS_KEY, DRAFT_KEY]) {
      const map = record(key);
      if (this.key in map) setShared(key, M.dropRecord(map, this.key));
    }
  }

  close() {
    closeOverlay(this.p.overlay);
  }

  // ---- editing ----

  startEdit(i, restored = null) {
    const s = settings();
    const base = restored ? restored.base : M.blockResult(this.blocks[i], this.states[i], this.lines);
    const state = EditorState.new({
      language: langOf(this.p.path), value: restored ? restored.text : M.toEditor(base), font_family: s.font_family,
      tab_size: this.tabSize, hard_tabs: this.hardTabs, syntax: syntaxColors(theme(), s.dark !== false),
    });
    const edit = { block: i, state, base, lines: M.editorLineCount(state.value()) };
    // Written on every change, not later: Herdr cancels timers when it closes the window, so a delayed write would lose the last keys.
    state.on("change", (_e, cx) => {
      if (this.edit !== edit) return;
      const lines = M.editorLineCount(state.value());
      if (lines !== edit.lines) { edit.lines = lines; cx.notify(); }
      if (this.ended) return;
      setShared(DRAFT_KEY, M.saveRecord(record(DRAFT_KEY), this.key,
        { identity: this.identity, block: i, base, text: state.value() }, Date.now()));
    });
    this.edit = edit;
    this.current = i;
    // Rows before the edited block stay one item each, so its first row's index is also the edit item's index.
    this.scroll.scroll_to_item(this.firstRow.get(i));
    state.focus();
  }

  endEdit() {
    const edit = this.edit;
    if (!edit) return null;
    this.edit = null;
    if (!this.ended) {
      const map = record(DRAFT_KEY);
      if (this.key in map) setShared(DRAFT_KEY, M.dropRecord(map, this.key));
    }
    const value = edit.state.value();
    edit.state.release();
    this.handle.focus();
    return { edit, value };
  }

  cancelEdit() {
    this.endEdit();
  }

  // Compared with the result before editing began, not with what the editor opened with: a resumed draft already differs.
  commitEdit() {
    const ended = this.endEdit();
    if (!ended) return;
    // The editor shows every line ending as LF, so a block with mixed endings would otherwise change just by passing through it.
    if (ended.value === M.toEditor(ended.edit.base)) return;
    const text = M.fromEditor(ended.value, this.eol);
    if (text !== ended.edit.base) this.setStates(M.setEdited(this.states, ended.edit.block, text));
  }

  // ---- blocks ----

  sideOpen(i, side) {
    const block = this.blocks[i];
    const state = this.states[i];
    return Boolean(state) && changesSide(block.kind, side) && state[side] === "none" && !M.handled(block, state);
  }

  canReset(i) {
    const state = this.states[i];
    return Boolean(state) && (state.left !== "none" || state.right !== "none" || state.edited !== null);
  }

  buttonAction(i, zone) {
    if (zone === "reset") return this.canReset(i) ? () => M.resetBlock(this.states, i) : null;
    const side = zone.startsWith("left-") ? "left" : zone.startsWith("right-") ? "right" : null;
    if (!side || !this.sideOpen(i, side)) return null;
    if (zone.endsWith("-apply")) return () => M.applySide(this.states, i, side);
    if (zone.endsWith("-ignore")) return () => M.ignoreSide(this.states, i, side);
    return null;
  }

  idle() {
    return this.phase === "ready" && !this.over && !this.busy;
  }

  // The editor sits inside the edit item, so the list reports clicks into it too; only the item's first line has buttons.
  clickEditItem(press, lineHeight) {
    const edit = this.edit;
    if (!press || !edit) return;
    const zone = M.hitZone(press.x, press.width, { gutter: GUTTER, reset: RESET });
    const top = this.itemTop ?? 0;
    const onFirstLine = press.y + this.scroll.offset().y - top < lineHeight;
    const action = onFirstLine ? this.buttonAction(edit.block, zone) : null;
    if (!action) return;
    this.cancelEdit();
    this.setStates(action());
  }

  clickRow(key, lineHeight) {
    const press = this.press;
    this.press = null;
    if (!this.idle()) return;
    if (key.startsWith("e")) { this.clickEditItem(press, lineHeight); return; }
    const row = this.rows[Number(key.slice(1))];
    if (!row) return;
    const i = row.block;
    if (!press) { this.commitEdit(); this.current = i; return; }
    const zone = M.hitZone(press.x, press.width, { gutter: GUTTER, reset: RESET });
    const action = row.first ? this.buttonAction(i, zone) : null;
    if (action) {
      // The edited block's own choice wins over its unfinished edit; anywhere else the edit is kept first.
      if (this.edit?.block === i) this.cancelEdit();
      else this.commitEdit();
      this.setStates(action());
      this.current = i;
      return;
    }
    const editable = (zone === "middle" || zone === "reset") && row.kind !== "same" && !this.showBase;
    this.commitEdit();
    this.current = i;
    if (editable) this.startEdit(i);
  }

  step(dir) {
    this.commitEdit();
    const open = this.changes.filter((i) => !M.handled(this.blocks[i], this.states[i]));
    const pool = open.length ? open : this.changes;
    const from = this.current ?? (dir > 0 ? -1 : this.blocks.length);
    let next = null;
    for (const i of pool) {
      if (dir > 0 && i > from) { next = i; break; }
      if (dir < 0 && i < from) next = i;
    }
    if (next === null) return;
    this.current = next;
    this.scroll.scroll_to_item(this.firstRow.get(next), "center");
  }

  applyNonConflicting(which) {
    this.commitEdit();
    this.setStates(M.applyNonConflicting(this.blocks, this.states, which));
  }

  toggleBase() {
    this.commitEdit();
    this.showBase = !this.showBase;
    this.refresh();
  }

  // ---- confirmations ----

  ask({ title, detail, yes, wrap = false }, run) {
    const id = token();
    this.pending = { token: id, run };
    openOverlay({
      mod: "aidea", kind: "dialog", frame: "none", width: 420, height: wrap ? 200 : 170,
      props: { view: "confirm", token: id, yes, title, detail, wrap },
    });
  }

  takeAnswer(cx) {
    const pending = this.pending;
    if (!answersDelete(pending, shared("aidea.confirm"), Date.now())) return;
    this.pending = null;
    // Taken before the task starts, so a click on Apply or Accept in the meantime is ignored.
    const free = this.idle();
    if (free) this.busy = true;
    cx.spawn(async (cx) => {
      await cx.sleep(1);
      if (!this.edit) this.handle.focus();
      try {
        if (free) await pending.run(cx);
      } finally {
        if (free) this.busy = false;
        cx.notify();
      }
    });
  }

  cancel() {
    this.commitEdit();
    if (!M.touched(this.states, null)) { this.close(); return; }
    this.ask({ title: "Discard this merge?", detail: this.p.path, yes: "Discard" }, async () => {
      this.forget();
      this.close();
    });
  }

  apply(cx) {
    if (this.busy) return;
    this.commitEdit();
    const counts = M.counts(this.blocks, this.states);
    const go = (cx) => this.write(cx, "merge");
    if (counts.changes === 0) { this.busy = true; cx.spawn(go); return; }
    this.ask({
      title: "Apply with unprocessed changes?",
      detail: `${M.unprocessedText(counts)} The file is written as the Result column shows it now.`,
      yes: "Apply", wrap: true,
    }, go);
  }

  accept(cx, side) {
    if (this.busy) return;
    this.commitEdit();
    const go = (cx) => this.write(cx, side);
    if (!M.touched(this.states, null)) { this.busy = true; cx.spawn(go); return; }
    this.ask({
      title: `Replace your choices with the ${side} side?`,
      detail: `${this.p.path}: the whole file becomes the ${side} side and is marked resolved.`,
      yes: side === "left" ? "Accept Left" : "Accept Right", wrap: true,
    }, go);
  }

  // ---- writing ----

  async write(cx, kind, prepared = null) {
    this.busy = true;
    let text;
    let res = null;
    try {
      text = prepared ?? M.toWorktree(kind === "merge" ? M.resultText(this.blocks, this.states, this.lines) : this.texts[kind], this.form);
      if (M.utf8Bytes(text) > MAX_RESULT_BYTES) { this.message = ["The result is larger than 1 MiB."]; return; }
      // The whole-file choice also takes that side's mode, as git checkout --ours/--theirs does, whatever the file's mode is now.
      const mode = kind === "merge" ? null : this.identity.modes[kind === "left" ? 1 : 2];
      const chmod = mode ? () => exec("chmod", [mode === "100755" ? "+x" : "-x", this.abs]) : null;
      this.message = null;
      cx.notify();
      res = await applyMerged(this.run, { path: this.p.path, identity: this.identity, mode: this.p.mode }, writer(this.abs, text, this.disk), chmod);
    } catch (error) {
      res = { outcome: "failed", written: false, failed: { command: null, result: { code: -1, stdout: "", stderr: String(error?.message ?? error) } } };
    } finally {
      this.busy = false;
      cx.notify();
    }
    if (!res) return;
    if (res.outcome === "done") {
      this.forget();
      this.close();
    } else if (res.outcome === "changed") {
      this.over = ["This file's conflict changed since the window opened. Close and open Merge… again."];
    } else if (res.outcome === "superseded") {
      this.forget();
      this.over = ["This file was resolved elsewhere while the result was being written. Check it in agita."];
    } else if (res.outcome === "stale") {
      await this.offerOverwrite(kind, text);
    } else {
      if (res.written) this.disk = text;
      this.message = failureLines(res.failed);
    }
    cx.notify();
  }

  async offerOverwrite(kind, text) {
    let now;
    try {
      now = (await readTextFile(this.abs)) ?? null;
    } catch {
      this.message = ["The file in the working tree is too large or not UTF-8 text"];
      return;
    }
    this.ask({ title: `Overwrite ${basename(this.p.path)}?`, detail: "It was changed outside this window since the merge started.", yes: "Overwrite" },
      (cx) => {
        this.disk = now;
        return this.write(cx, kind, text);
      });
  }

  // ---- keys ----

  onKey(e, cx) {
    if (e.keystroke !== "escape") return;
    if (this.edit) this.cancelEdit();
    else if (this.busy) return;
    else if (this.phase !== "ready" || this.over) this.close();
    else this.cancel();
    cx.stop_propagation();
    cx.notify();
  }

  // ---- drawing ----

  render(cx) {
    this.takeAnswer(cx);
    const t = theme();
    const s = settings();
    const ready = this.phase === "ready";
    const counts = ready ? M.counts(this.blocks, this.states) : null;
    const countText = counts ? M.countsText(counts) : "";
    const live = ready && !this.over;
    const disabled = this.busy;
    const tool = (id, label, onClick, opts = {}) => button(t, `aidea-merge-${id}`, label, onClick, { disabled, ...opts }).border_1().border_color(t.border);

    // Everything below the title bar stops the press, so only the title bar drags the window.
    const title = h_flex().h(36).flex_none().px(12).gap(8).items_center().border_b(1).border_color(t.border).bg(t.chrome)
      .child(div().min_w(0).truncate().font_semibold().child(this.p.path ?? ""))
      .when(ready, (el) => el.child(div().flex_none().text_color(t.dim).child(countText)))
      .child(div().flex_1())
      .when(live && Boolean(this.edit), (el) => el
        .child(div().flex_none().text_color(t.muted)
          .child(`Editing change ${this.changes.indexOf(this.edit.block) + 1} of ${this.changes.length}`))
        .child(tool("edit-cancel", "Cancel", () => this.cancelEdit()))
        .child(tool("edit-done", "Done", () => this.commitEdit()))
        .child(div().w(8).flex_none()))
      .when(live, (el) => el
        .child(div().flex_none().text_size(11).text_color(t.dim).child("Apply Non-Conflicting"))
        .child(tool("nc-left", "Left", () => this.applyNonConflicting("left")))
        .child(tool("nc-all", "All", () => this.applyNonConflicting("all")))
        .child(tool("nc-right", "Right", () => this.applyNonConflicting("right")))
        .child(div().w(8).flex_none())
        .child(tool("prev", "↑", () => this.step(-1)))
        .child(tool("next", "↓", () => this.step(1)))
        .child(div().w(8).flex_none())
        .child(tool("base", this.showBase ? "Show Result" : "Show Base", () => this.toggleBase(), { active: this.showBase })));

    const body = v_flex().flex_1().min_h(0).min_w(0)
      .on_mouse_down("left", (_e, cx) => {
        if (!this.edit) this.handle.focus();
        cx.stop_propagation();
      });

    return v_flex().id("aidea-merge").key_context("HerdrAideaMerge").track_focus(this.handle).size_full().min_h(0).overflow_hidden()
      .rounded(10).border_1().border_color(t.border).bg(t.background).text_color(t.foreground).text_size(12)
      .on_key_down((e, cx) => this.onKey(e, cx))
      .child(title)
      .child(ready ? this.renderReady(body, t, s, tool) : this.renderNotice(body, t, s));
  }

  renderNotice(body, t, s) {
    const guide = this.p.mode === "restore"
      ? "Use Keep My Changes / Keep Committed in agita to take one side."
      : "Use Accept Yours / Accept Theirs in agita to take one side.";
    const lines = this.phase === "loading" ? ["Loading…"]
      : this.phase === "resolved" ? ["This file is no longer in conflict."]
        : this.phase === "unmergeable" ? [this.reason, guide]
          : failureLines(this.failure);
    const mono = this.phase === "failed";
    return body
      .child(v_flex().id("aidea-merge-notice").flex_1().min_h(0).p(16).gap(6).overflow_y_scroll()
        .when(mono, (el) => el.font_family(s.font_family))
        .children(lines.map((line, i) => div().text_color(i === 0 && !mono ? t.foreground : t.muted).child(line))))
      .child(h_flex().h(44).flex_none().px(12).gap(8).items_center().border_t(1).border_color(t.border)
        .child(div().flex_1())
        .child(button(t, "aidea-merge-close", "Close", () => this.close()).border_1().border_color(t.border)));
  }

  renderReady(body, t, s, tool) {
    const size = s.font_size ?? 12;
    const height = Math.ceil(size * 1.8);
    const charWidth = size * 0.64;
    const number = Math.ceil(Math.max(3, this.digits) * charWidth) + 4;
    const mark = Math.ceil(charWidth) + 4;
    const live = !this.over;
    const edit = this.edit;

    const tintOf = (kind) => `${kind === "conflict" ? t.ansi1 : t.ansi4}${TINT}`;
    // Every cell keeps the same fixed-width children, so the three text columns split the row evenly as hitZone expects.
    const cellBody = (c, { tint, current, sign = "" }) => h_flex()
      .when(Boolean(tint), (el) => el.bg(tint))
      .child(div().w(3).h_full().flex_none().when(current, (el) => el.bg(t.accent)))
      .child(div().w(number).flex_none().text_right().text_color(t.dim).child(c ? String(c.n) : ""))
      .child(div().w(mark).flex_none().text_center().text_color(t.dim).child(sign))
      .child(div().flex_1().min_w(0).truncate().child(c ? untab(c.text) : ""));
    const cell = (c, opts) => cellBody(c, opts).flex_1().min_w(0).h_full();
    const side = (label, color) => div().w(SIDE_CELL).flex_none().flex().items_center().justify_center()
      .text_color(color).child(label);
    const resetCell = (shown) => div().w(RESET).flex_none().flex().items_center().justify_center().text_color(t.muted).child(shown ? "↺" : "");

    const firstButtons = (i, first, change) => {
      const buttons = first && change && live;
      const block = this.blocks[i];
      const state = this.states[i];
      const leftOpen = buttons && this.sideOpen(i, "left");
      const rightOpen = buttons && this.sideOpen(i, "right");
      return {
        leftApply: leftOpen ? M.applyGlyph(block, state, "left") : "",
        leftIgnore: leftOpen ? "×" : "",
        rightApply: rightOpen ? M.applyGlyph(block, state, "right") : "",
        rightIgnore: rightOpen ? "×" : "",
        reset: buttons && this.canReset(i),
      };
    };

    // Rows are drawn inside the list's layout pass, where registering any handler or creating state throws;
    // clicks are read from the list's on_item_click and the press position recorded around it.
    const rowEl = (row) => {
      const i = row.block;
      const block = this.blocks[i];
      const state = this.states[i];
      const change = row.kind !== "same";
      const current = change && i === this.current;
      const open = change && !row.handled;
      const b = firstButtons(i, row.first, change);
      return h_flex().w_full().h(height).flex_none()
        .child(cell(row.left, { tint: open && changesSide(block.kind, "left") ? tintOf(row.kind) : null, current }))
        .child(side(b.leftApply, t.accent).h_full())
        .child(side(b.leftIgnore, t.muted).h_full())
        .child(h_flex().flex_1().min_w(0).h_full()
          .child(cell(row.mid, { tint: open ? tintOf(row.kind) : null, current, sign: row.first && change && row.handled ? "✓" : "" }))
          .when(row.first && row.edited && Boolean(state), (el) => el.child(div().flex_none().px(4).text_size(10).text_color(t.dim)
            .flex().items_center().child("edited")))
          .child(resetCell(b.reset).h_full()))
        .child(side(b.rightIgnore, t.muted).h_full())
        .child(side(b.rightApply, t.accent).h_full())
        .child(cell(row.right, { tint: open && changesSide(block.kind, "right") ? tintOf(row.kind) : null, current }));
    };

    // The editor state was made outside the renderer; only its element is built here, which the list allows.
    const editEl = (item) => {
      const i = item.block;
      const block = this.blocks[i];
      const first = item.rows[0];
      const open = !first.handled;
      const b = firstButtons(i, true, true);
      const stack = (pick, sideName) => v_flex().flex_1().min_w(0).h_full()
        .children(item.rows.map((row) => cellBody(row[pick], {
          tint: open && changesSide(block.kind, sideName) ? tintOf(block.kind) : null, current: true,
        }).w_full().h(height).flex_none()));
      const gutter = (label, color) => div().w(SIDE_CELL).h_full().flex_none().child(side(label, color).h(height));
      return h_flex().w_full().h(item.lines * height).flex_none()
        .child(stack("left", "left"))
        .child(gutter(b.leftApply, t.accent))
        .child(gutter(b.leftIgnore, t.muted))
        .child(h_flex().flex_1().min_w(0).h_full()
          .child(div().flex_1().min_w(0).h_full().border_1().border_color(t.accent)
            .child(Editor.new(edit.state).font_family(s.font_family).text_size(size).size_full()))
          .child(div().w(RESET).h_full().flex_none().child(resetCell(b.reset).h(height))))
        .child(gutter(b.rightIgnore, t.muted))
        .child(gutter(b.rightApply, t.accent))
        .child(stack("right", "right"));
    };

    const { items, lines } = M.listItems(this.rows, edit ? { block: edit.block, editorLines: edit.lines } : null);
    const keys = [];
    let rowIndex = 0;
    let editTop = 0;
    items.forEach((item, n) => {
      if (item.kind === "edit") {
        keys.push(`e${item.block}`);
        editTop = lines.slice(0, n).reduce((sum, count) => sum + count, 0) * height;
        rowIndex += item.rows.length;
      } else {
        keys.push(`r${rowIndex}`);
        rowIndex += 1;
      }
    });
    this.itemTop = editTop;

    const head = (label) => h_flex().flex_1().min_w(0).h_full().items_center()
      .child(div().w(3 + number + mark).flex_none())
      .child(div().flex_1().min_w(0).truncate().font_semibold().text_color(t.muted).child(label));
    const header = h_flex().w_full().h(26).flex_none().border_b(1).border_color(t.border).bg(t.chrome).text_size(11)
      .child(head(this.titles().left))
      .child(div().w(GUTTER).flex_none())
      .child(h_flex().flex_1().min_w(0).h_full().child(head("Result")).child(div().w(RESET).flex_none()))
      .child(div().w(GUTTER).flex_none())
      .child(head(this.titles().right));

    // The edit key bindings live in this context; the probe showed Escape handled here never reaches the root's on_key_down.
    const list = div().id("aidea-merge-list").key_context(EDIT_CTX).flex_1().min_h(0).relative().font_family(s.font_family).text_size(size)
      .on_mouse_down("left", (e, cx) => {
        const zoom = settings().zoom ?? 1;
        this.press = e.local_position && e.bounds
          ? { x: e.local_position.x / zoom, y: e.local_position.y / zoom, width: e.bounds.width / zoom }
          : null;
        if (!this.edit) this.handle.focus();
        cx.stop_propagation();
      })
      .on_action("aidea::mergeDone", (_e, cx) => { this.commitEdit(); cx.stop_propagation(); cx.notify(); })
      .on_action("aidea::mergeCancelEdit", (_e, cx) => { this.cancelEdit(); cx.stop_propagation(); cx.notify(); })
      .child(v_virtual_list("aidea-merge-rows", items.length, lines.map((count) => count * height), (n) => keys[n],
        (range) => items.slice(range.start, range.end).map((item) => (item.kind === "edit" ? editEl(item) : rowEl(item.row))))
        .track_scroll(this.scroll)
        .on_item_click((key, cx) => { this.clickRow(key, height); cx.notify(); })
        .size_full())
      .child(Scrollbar.vertical("aidea-merge-rows").absolute().inset_0());

    const note = this.over ?? this.message;
    const notice = !note ? null : v_flex().id("aidea-merge-message").max_h(140).flex_none().px(12).py(8).gap(2).overflow_y_scroll()
      .border_t(1).border_color(t.border).bg(t.raised)
      .when(note.length > 1, (el) => el.font_family(s.font_family))
      .children(note.map((line) => div().text_color(t.foreground).child(line)));

    const footer = h_flex().h(44).flex_none().px(12).gap(8).items_center().border_t(1).border_color(t.border)
      .when(live, (el) => el
        .child(tool("accept-left", "Accept Left", (cx) => this.accept(cx, "left")))
        .child(tool("accept-right", "Accept Right", (cx) => this.accept(cx, "right")))
        .child(div().flex_1())
        .child(tool("cancel", "Cancel", () => this.cancel()))
        .child(tool("apply", "Apply", (cx) => this.apply(cx), { active: true })))
      .when(!live, (el) => el
        .child(div().flex_1())
        .child(tool("close", "Close", () => this.close())));

    return body
      .child(header)
      .child(list)
      .when(Boolean(notice), (el) => el.child(notice))
      .child(footer);
  }
}
