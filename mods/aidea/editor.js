import { div } from "gpui-kit";
import { v_flex, h_flex, Editor, EditorState, InputState, Input, ScrollHandle } from "gpui-base";
import {
  exec, run, readTextFile, writeTextFile, nextCommand, openOverlay, panes, focused, spaces, layout, shared, setShared,
  theme, settings, window, checking, watchFolder,
} from "herdr";
import * as L from "./lib.js";
import { PANEL_ID, panelState, nextContext, touch, pickEviction, requestFor, requestDir, contextAfterRequest, crumbParts } from "./dock.js";
import { MATCH_LIMIT, PANEL_ROWS, findMatches, matchRows, windowStart, stepIndex, keepsQuery, landingStart, firstFrom } from "./find.js";
import { clickTarget, pressCollapse, atLineStart } from "./click.js";
import { lockedBy, worthRefresh, visibleDirs, goneDirs, nextDelay, REFRESH_DELAY, REFRESH_DELAY_MAX } from "./tree.js";
import { openTreeMenu, closeTreeMenu, renderTreeMenu, submitName, takeConfirm } from "./treemenu.js";
import { openDiffTab, releaseDiff, renderDiffTab, tabTitle } from "./difftab.js";

const CTX = "HerdrAidea";
const CODE_CTX = "HerdrAideaCode";
const KEYS = [
  ["cmd-s", "save"], ["cmd-w", "close"], ["cmd-f", "find"], ["cmd-r", "replace"], ["cmd-g", "findNext"], ["cmd-shift-g", "findPrev"],
  ["cmd-l", "goto"], ["cmd-f12", "structure"], ["cmd-b", "definition"], ["cmd-shift-b", "usages"], ["alt-f7", "usages"], ["shift-f12", "usages"],
  ["cmd-[", "back"], ["cmd-]", "forward"], ["cmd-/", "comment"], ["cmd-d", "duplicate"], ["cmd-backspace", "deleteLine"],
  ["alt-shift-up", "moveUp"], ["alt-shift-down", "moveDown"], ["cmd-shift-[", "prevTab"], ["cmd-shift-]", "nextTab"],
  ["cmd-1", "tree"], ["ctrl-space", "complete"], ["cmd-shift-c", "copyPath"],
];
const HINTS = [
  ["⇧⌘O", "Go to file"], ["⌘O", "Go to symbol"], ["⇧⌘F", "Find in files"], ["⌘E", "Recent files"], ["⌘B", "Go to declaration"],
  ["⇧⌘B", "Find usages"], ["⌘F12", "File structure"], ["⌘L", "Go to line"], ["⌘F / ⌘R", "Find / replace"], ["⌘1", "Project tree"],
];
const findLast = (list, test) => { for (let i = list.length - 1; i >= 0; i--) if (test(list[i])) return list[i]; return undefined; };
const findLastIndex = (list, test) => { for (let i = list.length - 1; i >= 0; i--) if (test(list[i])) return i; return -1; };
const sameRows = (old, rows) => !!old && old.length === rows.length
  && old.every((e, i) => e.name === rows[i].name && e.dir === rows[i].dir);
const NOTICE_MS = 4000;
const KIND_COLOR = { class: "#6897BB", interface: "#6897BB", trait: "#6897BB", enum: "#6897BB", function: "#FFC66D", method: "#FFC66D", const: "#9876AA" };

// Everything that belongs to one project root. The view reads and writes it through the accessors
// defined below the class, so swapping `ws` swaps the whole editor to another project.
const WORKSPACE_FIELDS = ["root", "tabs", "active", "bar", "panel", "back", "forward", "cursor", "tree", "focusOn", "clip"];

function newWorkspace(root) {
  return {
    root, tabs: [], active: -1, bar: null, panel: null, back: [], forward: [], cursor: null, focusOn: undefined, clip: null,
    // Without a handle the host keeps the scroll offset with the element, which is dropped whenever the tree
    // is not drawn (another tab, a hidden panel), so the tree came back scrolled to the top.
    tree: { open: false, entries: new Map(), expanded: new Set(), loading: new Set(), scroll: ScrollHandle.new() },
  };
}

export class EditorView {
  init(p, cx) {
    this.dock = p.role === "dock";
    this.ws = newWorkspace(this.dock ? null : p.root ?? null);
    this.blank = this.ws;
    this.workspaces = new Map();
    this.order = [];
    this.context = null;
    this.moves = 0;
    this.roots = new Map();
    this.message = null;
    this.lastCommand = { name: null, at: 0 };
    this.press = null;
    this.menu = null;
    this.menuTarget = null;
    this.fsBusy = null;
    this.pendingDelete = null;
    this.rootSize = null;
    this.watch = null;
    this.refresh = { scheduled: false, running: false, again: false, delay: REFRESH_DELAY, lastEnd: 0 };
    this.wasActive = true;
    this.handle = cx.focus_handle();
    this.listScroll = ScrollHandle.new();
    this.panelScroll = ScrollHandle.new();
    this.inputs = {
      find: InputState.new({ placeholder: "Find in file" }),
      replace: InputState.new({ placeholder: "Replace with" }),
      goto: InputState.new({ placeholder: "line[:column]" }),
      list: InputState.new({ placeholder: "Type to filter" }),
      name: InputState.new({ placeholder: "name" }),
    };
    this.inputs.find.on("change", (_e, cx) => {
      // Restoring a workspace's query fires this too; recomputing then would move that workspace's cursor.
      if (this.inputs.find.value() === this.bar?.query) return;
      this.findUpdate(true); cx.notify();
    });
    this.inputs.find.on("submit", (e, cx) => { this.findStep(e?.shift ? -1 : 1); cx.notify(); });
    this.inputs.replace.on("submit", (_e, cx) => { this.replaceOne(); cx.notify(); });
    this.inputs.goto.on("submit", (_e, cx) => this.gotoSubmit(cx));
    this.inputs.list.on("change", (_e, cx) => { this.listFilter(); cx.notify(); });
    this.inputs.list.on("submit", (_e, cx) => this.listPick(cx));
    this.inputs.name.on("submit", (_e, cx) => { submitName(this, cx); cx.notify(); });

    // The code editor has bindings of its own (cmd-f among them) in a deeper context, which wins over
    // CTX. Binding again at that depth, later than the component did, puts ours first. It is scoped
    // to the code editor so the find and filter inputs keep their normal text-editing keys.
    cx.bind_keys(KEYS.flatMap(([keystroke, name]) => [
      { keystroke, action: `aidea::${name}`, context: CTX },
      { keystroke, action: `aidea::${name}`, context: `${CODE_CTX} > Input` },
    ]));
    cx.spawn(async (cx) => {
      for (;;) {
        const c = await nextCommand();
        if (c === "focus") this.focusEditor();
        else this.command(c, cx);
        cx.notify();
      }
    });
    if (!this.dock) cx.spawn(async (cx) => {
      if (!this.root) {
        const cwd = focused()?.cwd;
        this.root = (cwd && (await L.gitRoot(cwd))) ?? cwd ?? null;
      }
      this.restore(cx);
      cx.notify();
    });
    if (checking()) return;
    cx.timer.every(400, (cx) => this.tick(cx));
    cx.timer.every(2000, (cx) => this.pollDisk(cx));
  }

  get tab() { return this.tabs[this.active] ?? null; }
  abs(file) { return file.startsWith("/") ? file : `${this.root}/${file}`; }
  rel(file) { return this.root ? L.relative(this.root, file) : file; }
  say(text) { this.message = { text, until: Date.now() + NOTICE_MS }; }

  // The panel and a pane can show the same project at once; one key would let each overwrite the other's tabs.
  storeKey(root = this.root) { return `${this.dock ? "aidea.dock" : "aidea.tabs"}:${root}`; }
  persist(ws = this.ws) {
    if (!ws.root) return;
    // Diff tabs are not kept across restarts, so the saved index counts file tabs only.
    const files = ws.tabs.filter((t) => !t.diff);
    const active = Math.max(0, files.indexOf(ws.tabs[ws.active]));
    localStorage.setItem(this.storeKey(ws.root), JSON.stringify({ files: files.map((t) => t.path), active, tree: ws.tree.open }));
  }
  restore(cx) {
    if (!this.root) return;
    let saved = null;
    try { saved = JSON.parse(localStorage.getItem(this.storeKey()) ?? "null"); } catch {}
    if (!saved) return;
    if (saved.tree) this.toggleTree(cx);
    const files = (saved.files ?? []).slice(0, 12);
    files.forEach((path) => this.open(path, null, null, cx, { quiet: true }));
    if (files.length) this.active = Math.max(0, Math.min(saved.active ?? 0, this.tabs.length - 1));
  }

  // A copy cannot ask which pane it is, so it claims the aidea pane nobody else registered.
  claim() {
    if (this.dock || !this.root) return;
    const live = panes().filter((p) => p.mod === "aidea");
    const reg = { ...(shared(L.PANES_KEY) ?? {}) };
    let changed = false;
    for (const [root, id] of Object.entries(reg)) {
      if (!live.some((p) => p.pane === id)) { delete reg[root]; changed = true; }
    }
    if (!this.mine) {
      // The newest pane takes over its project, so files open in the split the person just made.
      const taken = new Set(Object.values(reg));
      const free = live.filter((p) => !taken.has(p.pane));
      const fresh = free.find((p) => p.focused) ?? free[free.length - 1];
      this.mine = fresh?.pane ?? reg[this.root] ?? null;
      if (fresh) { reg[this.root] = fresh.pane; changed = true; }
    } else if (!reg[this.root] && live.some((p) => p.pane === this.mine)) {
      reg[this.root] = this.mine; changed = true;
    }
    if (changed) setShared(L.PANES_KEY, reg);
  }

  shown() {
    return !this.dock || panelState(layout()) === "shown";
  }

  // The panel follows the project the person is in, but only when that changes: re-reading focus on
  // every tick would pull it back from a file opened in another project.
  follow(cx) {
    if (!this.shown()) return;
    const f = focused(), space = spaces().find((s) => s.active);
    const next = nextContext(this.context, f ? { space: f.space, cwd: f.cwd } : null, space ? { id: space.id, folder: space.folder } : null);
    if (next === this.context) return;
    this.context = next;
    const dir = next.dir, moves = this.moves;
    if (!dir) { this.switchTo(null, cx); cx.notify(); return; }
    if (this.roots.has(dir)) { this.switchTo(this.roots.get(dir), cx); cx.notify(); return; }
    cx.spawn(async (cx) => {
      const root = (await L.gitRoot(dir)) ?? dir;
      this.roots.set(dir, root);
      if (this.moves !== moves || this.context !== next) return;
      this.switchTo(root, cx);
      cx.notify();
    });
  }

  switchTo(root, cx) {
    this.menu = null;
    this.menuTarget = null;
    this.moves++;
    this.press = null;
    if (this.ws.root === root) return;
    // The name input is shared by every workspace, so a pending name bar would show another project's text.
    if (this.ws.bar?.mode === "name") this.ws.bar = null;
    if (!root) { this.ws = this.blank; return; }
    let ws = this.workspaces.get(root);
    const fresh = !ws;
    if (fresh) { ws = newWorkspace(root); this.workspaces.set(root, ws); }
    this.ws = ws;
    this.order = touch(this.order, root);
    if (fresh) this.restore(cx);
    const dirty = new Set([...this.workspaces].filter(([, w]) => w.tabs.some((t) => t.dirty)).map(([r]) => r));
    for (let victim = pickEviction(this.order, dirty); victim; victim = pickEviction(this.order, dirty)) {
      for (const tab of this.workspaces.get(victim).tabs) { tab.state?.release(); releaseDiff(tab); }
      this.workspaces.delete(victim);
      this.order = this.order.filter((r) => r !== victim);
    }
    // One find input serves every workspace, so it has to show the query of the one now on screen.
    if (this.bar?.mode === "find" && this.inputs.find.value() !== this.bar.query) this.inputs.find.set_value(this.bar.query ?? "");
  }

  tick(cx) {
    takeConfirm(this, cx);
    this.syncWatch(cx);
    const active = window()?.active !== false;
    if (active && !this.wasActive) this.requestRefresh(cx);
    this.wasActive = active;
    if (this.dock) this.follow(cx);
    else this.claim();
    let dirty = false;
    if (this.message && Date.now() > this.message.until) { this.message = null; dirty = true; }
    const tab = this.tab;
    if (tab?.state && window()?.active !== false) {
      const r = tab.state.selected_range();
      if (r.start !== tab.at?.start || r.end !== tab.at?.end) {
        tab.at = r;
        this.cursor = L.positionOf(tab.state.value(), r.start);
        dirty = true;
      }
      this.noteBefore(tab);
    }
    if (dirty) cx.notify();
  }

  pollDisk(cx) {
    const tab = this.tab;
    if (!tab?.state || tab.saving || lockedBy(tab.path, this.fsBusy) || window()?.active === false || !this.shown()) return;
    cx.spawn(async (cx) => {
      const path = tab.path;
      const text = await readTextFile(path).catch(() => undefined);
      if (text === undefined || tab.saving || this.tab !== tab || tab.path !== path) return;
      if (text === null) {
        if (!tab.missing) { tab.missing = true; cx.notify(); }
        return;
      }
      if (text === tab.disk) {
        if (tab.missing) { tab.missing = false; cx.notify(); }
        return;
      }
      tab.missing = false;
      if (tab.dirty) { tab.conflict = true; tab.theirs = text; cx.notify(); return; }
      this.replaceBuffer(tab, text);
      this.say("Reloaded: changed on disk");
      cx.notify();
    });
  }

  replaceBuffer(tab, text) {
    const sel = tab.state.selected_range();
    tab.disk = text;
    tab.state.set_value(text);
    const clamp = (n) => Math.min(n, text.length);
    tab.state.set_selected_range({ start: clamp(sel.start), end: clamp(sel.end) });
    tab.dirty = false; tab.conflict = false; tab.theirs = null; tab.outline = null;
    // set_value is not known to fire "change", so the matches are refreshed here.
    if (tab === this.tab && this.bar?.mode === "find") { this.bar.origin = clamp(sel.start); this.findUpdate(false); }
  }

  open(file, line, column, cx, opts = {}) {
    const path = this.abs(file);
    if (!opts.quiet) this.record();
    let index = this.tabs.findIndex((t) => t.path === path);
    if (index < 0) {
      const tab = { path, state: null, disk: null, dirty: false, loading: true, error: null, pending: line ? { line, column } : null };
      this.tabs.push(tab);
      index = this.tabs.length - 1;
      cx.spawn(async (cx) => {
        try {
          const text = await readTextFile(path);
          if (text === null) throw new Error("File not found");
          if (text.includes("\0")) throw new Error("Binary file");
          const t = theme(), s = settings();
          const hard = /^\t/m.test(text);
          const two = !hard && /^ {2}\S/m.test(text) && !/^ {4}\S/m.test(text);
          tab.disk = text;
          tab.state = EditorState.new({
            language: L.langOf(path), value: text, font_family: s.font_family, tab_size: two ? 2 : 4, hard_tabs: hard,
            syntax: L.syntaxColors(t, s.dark !== false),
          });
          tab.state.on("change", (_e, cx) => {
            const dirty = tab.state.value() !== tab.disk;
            tab.outline = null;
            if (dirty !== tab.dirty) { tab.dirty = dirty; cx.notify(); }
            const bar = this.bar;
            // Replace recomputes on its own; comparing the text keeps a late event from re-running it with the cursor mid-landing.
            if (bar?.mode === "find" && this.tab === tab && tab.state.value() !== bar.text) {
              bar.origin = tab.state.selected_range().start;
              this.findUpdate(false);
              cx.notify();
            }
          });
          if (tab.pending) this.jump(tab, tab.pending.line, tab.pending.column);
          if (this.tab === tab && !opts.quiet) tab.state.focus();
        } catch (e) {
          tab.error = /1 MiB|too large/i.test(String(e)) ? "File is larger than 1 MiB" : String(e?.message ?? e);
        } finally {
          tab.loading = false; tab.pending = null;
          cx.notify();
        }
      });
    } else if (line) {
      const tab = this.tabs[index];
      if (tab.state) this.jump(tab, line, column); else tab.pending = { line, column };
    }
    if (!opts.quiet) {
      this.active = index;
      this.cursor = null;
      this.tabs[index].state?.focus();
      if (this.root) L.pushRecent(this.root, path);
      this.persist();
    }
  }

  jump(tab, line, column) {
    const at = L.offsetOf(tab.state.value(), line, column ?? 1);
    this.jumpOffset(tab, at, at);
  }

  // The editor scrolls only as far as it must, which leaves a target on the very edge of the view.
  // Visiting a line below and a line above first puts it a few rows inside, whichever way the jump goes.
  jumpOffset(tab, start, end) {
    const text = tab.state.value(), line = L.positionOf(text, start).line;
    const below = L.offsetOf(text, line + 12, 1), above = L.offsetOf(text, Math.max(1, line - 6), 1);
    tab.focusOnLand = false;
    tab.state.set_selected_range({ start: below, end: below });
    tab.land = [{ start: above, end: above }, { start, end: end ?? start }];
  }

  settle(tab, cx) {
    if (!tab?.land || tab.landing) return;
    tab.landing = true;
    cx.spawn(async (cx) => {
      while (tab.land?.length) {
        await cx.sleep(35);
        const next = tab.land?.shift();
        if (next && tab.state) tab.state.set_selected_range(next);
      }
      tab.land = null; tab.landing = false;
      if (tab.state) tab.before = tab.state.selected_range();
      const give = tab.focusOnLand;
      tab.focusOnLand = false;
      // Focus is given back only if nobody moved it elsewhere while the jump was landing.
      if (give && this.tab === tab && this.handle.is_focused()) this.focusEditor();
      cx.notify();
    });
  }

  here() {
    const tab = this.tab;
    return tab?.state ? { path: tab.path, offset: tab.state.selected_range().start } : null;
  }
  record() {
    const at = this.here();
    if (!at) return;
    const last = this.back[this.back.length - 1];
    if (last?.path === at.path && last.offset === at.offset) return;
    this.back.push(at);
    if (this.back.length > 60) this.back.shift();
    this.forward = [];
  }
  travel(from, to, cx) {
    const target = from.pop();
    if (!target) return this.say("No more history");
    const at = this.here();
    if (at) to.push(at);
    const index = this.tabs.findIndex((t) => t.path === target.path);
    if (index >= 0 && this.tabs[index].state) {
      this.active = index;
      this.jumpOffset(this.tabs[index], Math.min(target.offset, this.tabs[index].state.value().length));
      this.tabs[index].state.focus();
    } else {
      this.open(target.path, null, null, cx, { quiet: true });
      this.active = this.tabs.findIndex((t) => t.path === target.path);
    }
  }

  // A shift-click stretches the selection from the old cursor, and by the time our handler runs the editor has
  // already done it, so the old cursor has to be on record beforehand. tab.at cannot serve: it lags by a tick
  // and also drives the breadcrumb. Mid-jump the cursor sits on a helper line, which must not be recorded.
  noteBefore(tab) {
    // Handlers keep the tab they were rendered with; one closed since then has a released state that cannot be read.
    if (tab === this.tab && tab?.state && !tab.land) tab.before = tab.state.selected_range();
  }

  clickUp(tab, e, cx) {
    const press = this.press;
    this.press = null;
    if (press && tab === this.tab && press.state === tab.state) {
      const up = tab.state.selected_range();
      const moved = Math.hypot(e.position.x - press.pos.x, e.position.y - press.pos.y);
      const hit = clickTarget({ mods: press.mods, clicks: press.clicks, moved, before: press.before, down: press.down, up });
      const text = hit ? tab.state.value() : "";
      if (hit && !atLineStart(text, hit.offset) && L.wordAt(text, hit.offset)) {
        if (hit.action === "usages") {
          tab.state.set_selected_range({ start: hit.offset, end: hit.offset });
          this.usages(cx);
        } else this.definition(cx);
        // Neither call asks for a repaint; without one the panel and the jump wait for the next tick.
        cx.notify();
      }
    }
    this.noteBefore(tab);
  }

  focusEditor() {
    this.focusOn = "editor";
    if (this.tab?.state) this.tab.state.focus(); else this.handle.focus();
  }
  // Until a jump lands the cursor sits on a helper line, where typed keys would edit the wrong place,
  // so focus waits on the root and settle() passes it on.
  handFocus(tab) {
    this.focusOn = "editor";
    this.handle.focus();
    tab.focusOnLand = true;
  }
  closeMatchPanel() {
    if (this.panel?.kind === "matches") this.panel = null;
  }
  setBar(next) {
    this.bar = next;
    if (next?.mode !== "find") this.closeMatchPanel();
  }
  closeBar() {
    this.setBar(null);
    this.focusEditor();
  }

  closeTab(index, cx, force) {
    const tab = this.tabs[index];
    if (!tab) return;
    // The second close only counts while the warning is still on screen; a stale confirmation would discard edits silently.
    if (tab.dirty && !force && !(tab.confirmUntil > Date.now())) {
      tab.confirmUntil = Date.now() + NOTICE_MS;
      this.say(`${L.basename(tab.path)} has unsaved changes: close again to discard`);
      return;
    }
    tab.state?.release();
    releaseDiff(tab);
    this.tabs.splice(index, 1);
    if (this.active >= this.tabs.length) this.active = this.tabs.length - 1;
    else if (index < this.active) this.active--;
    this.cursor = null;
    this.persist();
    this.focusEditor();
  }

  save(cx, overwrite) {
    const tab = this.tab;
    if (!tab?.state || tab.saving) return;
    if (lockedBy(tab.path, this.fsBusy)) return this.say("Not saved: a file operation is running");
    if (!tab.dirty && !overwrite) return this.say("No changes to save");
    const text = tab.state.value();
    tab.saving = true;
    cx.spawn(async (cx) => {
      try {
        const expected = overwrite ? await readTextFile(tab.path) : tab.disk;
        await writeTextFile(tab.path, text, expected);
        tab.disk = text; tab.conflict = false; tab.theirs = null; tab.missing = false;
        tab.dirty = tab.state.value() !== text;
        this.say(`Saved ${L.basename(tab.path)}`);
      } catch {
        tab.conflict = true;
        this.say("Not saved: the file changed on disk");
      } finally {
        tab.saving = false;
        cx.notify();
      }
    });
  }

  selectionText() {
    const tab = this.tab;
    if (!tab?.state) return "";
    const r = tab.state.selected_range();
    const text = r.end > r.start ? tab.state.value().slice(r.start, r.end) : "";
    return text.includes("\n") ? "" : text;
  }

  openSearch(mode, text, scope) {
    if (!this.root) return this.say("No project folder");
    const seed = text ?? (mode === "text" || mode === "symbols" ? this.selectionText() : "");
    const props = { view: "search", mode, root: this.root, seed };
    if (scope) props.scope = scope;
    openOverlay({ mod: "aidea", kind: "dialog", frame: "none", width: 860, height: 0.74, props });
  }

  command(name, cx) {
    const now = Date.now();
    // The same key can arrive twice: as a key-context action and through keys.json.
    if (this.lastCommand.name === name && now - this.lastCommand.at < 60) return;
    this.lastCommand = { name, at: now };
    const tab = this.tab;
    switch (name) {
      case "save": return this.save(cx);
      case "close":
        if (this.dock && !this.tabs.length) return run("layout.hide", { id: PANEL_ID });
        return this.closeTab(this.active, cx);
      case "find": case "replace": return this.findOpen(name === "replace");
      case "findNext": case "findPrev":
        if (this.bar?.mode !== "find") return this.findOpen(false);
        this.findStep(name === "findNext" ? 1 : -1);
        if (this.bar.at >= 0 && tab?.state) this.handFocus(tab);
        return;
      case "goto": if (!tab?.state) return; this.setBar({ mode: "goto" }); this.inputs.goto.set_value(""); return this.inputs.goto.focus();
      case "structure": return this.structureOpen();
      case "complete": return this.completeOpen(cx);
      case "definition": return this.definition(cx);
      case "usages": return this.usages(cx);
      case "back": return this.travel(this.back, this.forward, cx);
      case "forward": return this.travel(this.forward, this.back, cx);
      case "comment": case "duplicate": case "deleteLine": case "moveUp": case "moveDown": return this.lineOp(name);
      case "prevTab": case "nextTab":
        if (!this.tabs.length) return;
        this.active = (this.active + (name === "nextTab" ? 1 : this.tabs.length - 1)) % this.tabs.length;
        this.cursor = null; this.persist();
        return this.focusEditor();
      case "tree": return this.toggleTree(cx);
      case "files": case "symbols": case "text": case "recent": return this.openSearch(name);
      case "copyPath":
        if (!tab?.path) return;
        cx.write_to_clipboard(`${this.rel(tab.path)}${this.cursor ? `:${this.cursor.line}` : ""}`);
        return this.say("Copied path:line");
      case "escape":
        if (closeTreeMenu(this)) return;
        if (this.bar) return this.closeBar();
        if (this.panel) { this.panel = null; return this.focusEditor(); }
        return;
      default: return;
    }
  }

  // ---- find / replace -------------------------------------------------

  findOpen(withReplace) {
    const tab = this.tab;
    if (!tab?.state) return;
    const seed = this.selectionText(), sel = tab.state.selected_range(), bar = this.bar;
    if (bar?.mode !== "find") {
      this.setBar({ mode: "find", replace: withReplace, matches: [], at: -1, origin: sel.start, caseSensitive: false });
      if (seed) this.inputs.find.set_value(seed);
      this.findUpdate(true);
      return this.inputs.find.focus();
    }
    bar.replace = withReplace;
    this.inputs.find.focus();
    const current = bar.at >= 0 ? { start: bar.matches[bar.at], end: bar.matches[bar.at] + bar.query.length } : null;
    // Coming back from the editor the selection is the match itself; seeding from it would swap "foo" for the "FOO" it landed on.
    if (!seed || keepsQuery(sel, current)) return;
    bar.origin = sel.start;
    this.inputs.find.set_value(seed);
    this.findUpdate(true);
  }

  findUpdate(select) {
    const bar = this.bar;
    if (bar?.mode !== "find") return;
    const state = this.tab?.state ?? null, q = this.inputs.find.value();
    bar.state = state;
    bar.text = state ? state.value() : null;
    bar.query = q;
    bar.matches = state && q ? findMatches(bar.text, q, bar.caseSensitive, MATCH_LIMIT) : [];
    bar.at = -1;
    bar.unvisited = false;
    if (bar.matches.length) {
      bar.at = firstFrom(bar.matches, bar.origin);
      if (select) this.jumpOffset(this.tab, bar.matches[bar.at], bar.matches[bar.at] + q.length);
      else bar.unvisited = true;
    }
    this.syncMatchPanel();
  }

  findStep(by) {
    const tab = this.tab, bar = this.bar;
    if (!tab?.state || bar?.mode !== "find") return;
    if (bar.query !== this.inputs.find.value()) return this.findUpdate(true);
    if (!bar.matches.length) return;
    // The cursor may have left the current match (a click, a jump to a line): stepping continues from where it is now.
    const cursor = landingStart(tab.land, tab.state.selected_range().start);
    if (cursor !== bar.matches[bar.at]) { bar.at = firstFrom(bar.matches, cursor); bar.unvisited = true; }
    bar.at = stepIndex(bar.at, by, bar.matches.length, bar.unvisited);
    bar.unvisited = false;
    bar.origin = bar.matches[bar.at];
    this.jumpOffset(tab, bar.origin, bar.origin + bar.query.length);
    this.syncMatchPanel();
  }

  // The panel must not take focus: the find input keeps receiving keys while it updates.
  syncMatchPanel() {
    const bar = this.bar;
    if (bar?.mode !== "find" || !this.tab?.state || bar.at < 0) return this.closeMatchPanel();
    const total = bar.matches.length, start = windowStart(bar.at, total, PANEL_ROWS);
    this.panel = {
      kind: "matches", title: `Matches of "${bar.query}"`,
      items: matchRows(bar.text, bar.matches, bar.query.length, start, PANEL_ROWS),
      start, total, capped: total >= MATCH_LIMIT, at: bar.at,
    };
    this.panelScroll.scroll_to_item(bar.at - start);
  }

  // The bar belongs to the workspace, not to a tab, so every way of changing the current file is caught here instead of at each entry point.
  findSync() {
    const bar = this.bar;
    if (bar?.mode !== "find") return;
    if (!this.tabs.length) { this.bar = null; this.closeMatchPanel(); return; }
    const state = this.tab?.state ?? null;
    if ((bar.state ?? null) === state) return;
    if (state) bar.origin = landingStart(this.tab.land, state.selected_range().start);
    this.findUpdate(false);
  }

  pickMatch(index) {
    const tab = this.tab, bar = this.bar;
    if (!tab?.state || bar?.mode !== "find" || bar.matches[index] === undefined) return;
    this.record();
    bar.at = index;
    bar.origin = bar.matches[index];
    bar.unvisited = false;
    this.jumpOffset(tab, bar.origin, bar.origin + bar.query.length);
    this.syncMatchPanel();
    this.handFocus(tab);
  }

  replaceOne() {
    const tab = this.tab, bar = this.bar;
    if (!tab?.state || bar?.mode !== "find" || bar.at < 0) return;
    const q = this.inputs.find.value(), start = bar.matches[bar.at];
    tab.state.set_selected_range({ start, end: start + q.length });
    tab.state.replace(this.inputs.replace.value());
    bar.origin = start + this.inputs.replace.value().length;
    this.findUpdate(true);
  }

  replaceAll() {
    const tab = this.tab, bar = this.bar;
    if (!tab?.state || bar?.mode !== "find" || !bar.matches.length) return;
    const q = this.inputs.find.value(), text = tab.state.value(), to = this.inputs.replace.value();
    let out = "", last = 0;
    for (const m of bar.matches) { out += text.slice(last, m) + to; last = m + q.length; }
    out += text.slice(last);
    const count = bar.matches.length;
    tab.state.set_selected_range({ start: 0, end: text.length });
    tab.state.replace(out);
    this.findUpdate(false);
    this.say(`Replaced ${count} occurrence${count > 1 ? "s" : ""}`);
  }

  gotoSubmit(cx) {
    const tab = this.tab;
    const m = /^\s*(\d+)(?:\s*[:,]\s*(\d+))?/.exec(this.inputs.goto.value());
    if (tab?.state && m) { this.record(); this.jump(tab, Number(m[1]), m[2] ? Number(m[2]) : 1); }
    this.closeBar();
    cx.notify();
  }

  // ---- list bar: file structure and completion ------------------------

  outlineOf(tab) {
    tab.outline ??= L.outline(tab.state.value(), L.langOf(tab.path));
    return tab.outline;
  }

  structureOpen() {
    const tab = this.tab;
    if (!tab?.state) return;
    const all = this.outlineOf(tab).map((o) => ({ label: o.name, kind: o.kind, hint: `:${o.line}`, indent: o.indent, offset: o.offset }));
    const cursor = tab.state.selected_range().start;
    this.setBar({ mode: "list", title: "Structure", all, items: all, at: Math.max(0, findLastIndex(all, (o) => o.offset <= cursor)),
      pick: (item) => { this.record(); this.jumpOffset(tab, item.offset); } });
    this.inputs.list.set_value("");
    this.inputs.list.focus();
    this.listScroll.scroll_to_item(this.bar.at);
  }

  completeOpen(cx) {
    const tab = this.tab;
    if (!tab?.state) return;
    const text = tab.state.value(), end = tab.state.selected_range().start;
    let start = end;
    while (start > 0 && /[\w$]/.test(text[start - 1])) start--;
    const prefix = text.slice(start, end);
    const seen = new Map();
    for (const m of text.matchAll(/\$?[A-Za-z_]\w{2,}/g)) {
      if (m.index !== start) seen.set(m[0], (seen.get(m[0]) ?? 0) + 1);
    }
    const all = [...seen.entries()].sort((a, b) => b[1] - a[1]).map(([label]) => ({ label, kind: "word", hint: "this file" }));
    const bar = { mode: "list", title: "Complete", all, items: [], at: 0,
      pick: (item) => { tab.state.set_selected_range({ start, end }); tab.state.replace(item.label); } };
    this.setBar(bar);
    this.inputs.list.set_value(prefix);
    this.listFilter();
    this.inputs.list.focus();
    const bare = prefix.replace(/^\$/, "");
    if (bare.length >= 2) cx.spawn(async (cx) => {
      const found = await L.searchSymbols(this.root, bare, 40);
      if (this.bar !== bar || !found) return;
      const have = new Set(bar.all.map((i) => i.label));
      for (const s of found) if (!have.has(s.name)) { have.add(s.name); bar.all.push({ label: s.name, kind: s.kind, hint: s.qualified }); }
      this.listFilter();
      cx.notify();
    });
  }

  listFilter() {
    const bar = this.bar;
    if (bar?.mode !== "list") return;
    const q = this.inputs.list.value().toLowerCase();
    if (!q) bar.items = bar.all;
    else if (bar.title === "Complete") {
      const starts = bar.all.filter((i) => i.label.toLowerCase().startsWith(q) && i.label.toLowerCase() !== q);
      const inside = bar.all.filter((i) => !i.label.toLowerCase().startsWith(q) && i.label.toLowerCase().includes(q.replace(/^\$/, "")));
      bar.items = [...starts, ...inside].slice(0, 200);
    } else {
      bar.items = bar.all.filter((i) => i.label.toLowerCase().includes(q));
    }
    if (q || bar.title === "Complete") bar.at = 0;
    this.listScroll.scroll_to_item(bar.at);
  }

  listPick(cx, index) {
    const bar = this.bar;
    if (bar?.mode !== "list") return;
    const item = bar.items[index ?? bar.at];
    this.bar = null;
    if (item) bar.pick(item);
    this.focusEditor();
    cx.notify();
  }

  // ---- navigation -----------------------------------------------------

  showPanel(title, items) {
    // Left open, the find bar would put its matches back over this list on the next recompute, and it blocks the list's arrow keys.
    if (this.bar?.mode === "find") this.setBar(null);
    this.panel = { title, items, at: 0 };
    this.focusOn = "panel";
    this.handle.focus();
    this.panelScroll.scroll_to_item(0);
  }

  panelPick(cx, index) {
    const item = this.panel?.items[index ?? this.panel.at];
    if (!item) return;
    this.panel.at = index ?? this.panel.at;
    const tab = this.tab;
    if (item.offset !== undefined && tab?.state) {
      this.record();
      this.jumpOffset(tab, item.offset, item.offset + (item.length ?? 0));
      tab.state.focus();
    } else {
      this.open(item.file, item.line, item.column, cx);
    }
  }

  localHits(tab, at) {
    const text = tab.state.value();
    const scope = L.enclosingFunction(text, at.start);
    return L.occurrences(text, at.word, scope).map((offset) => {
      const pos = L.positionOf(text, offset);
      return { offset, length: at.word.length, file: this.rel(tab.path), line: pos.line, column: pos.column, text: L.lineText(text, offset).trim(), kind: "local" };
    });
  }

  definition(cx) {
    const tab = this.tab;
    if (!tab?.state || !this.root) return;
    const text = tab.state.value();
    const at = L.wordAt(text, tab.state.selected_range().start);
    if (!at) return this.say("Nothing under the cursor");
    if (at.variable) {
      const hits = this.localHits(tab, at);
      if (!hits.length) return this.say(`No declaration of ${at.word}`);
      if (hits[0].offset === at.start) return this.showPanel(`Usages of ${at.word} in this function`, hits);
      this.record();
      return this.jumpOffset(tab, hits[0].offset, hits[0].offset + at.word.length);
    }
    const name = at.word.replace(/^\$/, "");
    const ws = this.ws;
    this.say(`Looking for ${name}…`);
    cx.spawn(async (cx) => {
      const found = (await L.searchSymbols(ws.root, name, 80)) ?? [];
      let hits = found.filter((s) => s.name === name);
      if (!hits.length) hits = await L.grepDeclarations(ws.root, name);
      if (this.ws !== ws) return;
      const mine = this.rel(tab.path);
      const self = at.owner && /^(\$this|self|static|this)$/.test(at.owner);
      const owner = at.owner && !self && !at.owner.startsWith("$") ? at.owner : null;
      const narrowed = self ? hits.filter((s) => s.file === mine)
        : owner ? hits.filter((s) => s.qualified.split(/::|\\|\./).includes(owner))
          : at.isNew ? hits.filter((s) => s.kind === "class") : [];
      if (narrowed.length) hits = narrowed;
      hits = hits.filter((s) => !(s.file === mine && s.line === L.positionOf(text, at.start).line));
      this.message = null;
      if (!hits.length) this.say(`Cannot find declaration of ${name}`);
      else if (hits.length === 1) this.open(hits[0].file, hits[0].line, hits[0].column, cx);
      else this.showPanel(`Declarations of ${name}`, hits.map((s) => ({ file: s.file, line: s.line, column: s.column, text: `${s.kind}  ${s.qualified}`, kind: s.kind })));
      cx.notify();
    });
  }

  usages(cx) {
    const tab = this.tab;
    if (!tab?.state || !this.root) return;
    const text = tab.state.value();
    const at = L.wordAt(text, tab.state.selected_range().start);
    if (!at) return this.say("Nothing under the cursor");
    if (at.variable) return this.showPanel(`Usages of ${at.word} in this function`, this.localHits(tab, at));
    this.usagesOf(at.word.replace(/^\$/, ""), cx);
  }

  usagesOf(name, cx) {
    if (!this.root) return;
    const ws = this.ws;
    this.say(`Finding usages of ${name}…`);
    cx.spawn(async (cx) => {
      const [calls, texts] = await Promise.all([
        L.findCallers(ws.root, name),
        L.searchText(ws.root, name, { word: true, caseSensitive: true }, 400),
      ]);
      if (this.ws !== ws) return;
      const seen = new Set();
      const items = [];
      for (const c of calls ?? []) { seen.add(`${c.file}:${c.line}`); items.push(c); }
      for (const h of texts) {
        if (seen.has(`${h.file}:${h.line}`)) continue;
        items.push({ ...h, kind: "text" });
      }
      this.message = null;
      if (!items.length) this.say(`No usages of ${name}`);
      else this.showPanel(`Usages of ${name}${calls ? ` · ${calls.length} calls from the index` : ""}`, items);
      cx.notify();
    });
  }

  // ---- line operations ------------------------------------------------

  lineOp(name) {
    const tab = this.tab;
    if (!tab?.state) return;
    const text = tab.state.value(), sel = tab.state.selected_range();
    const ls = text.lastIndexOf("\n", sel.start - 1) + 1;
    const ref = sel.end > sel.start && text[sel.end - 1] === "\n" ? sel.end - 1 : sel.end;
    let le = text.indexOf("\n", ref);
    if (le < 0) le = text.length;
    const block = text.slice(ls, le);
    const put = (start, end, value, selection) => {
      tab.state.set_selected_range({ start, end });
      tab.state.replace(value);
      tab.state.set_selected_range(selection);
    };
    if (name === "duplicate") return put(le, le, `\n${block}`, { start: sel.start + block.length + 1, end: sel.end + block.length + 1 });
    if (name === "deleteLine") {
      if (le < text.length) return put(ls, le + 1, "", { start: ls, end: ls });
      const from = Math.max(0, ls - 1);
      return put(from, le, "", { start: from, end: from });
    }
    if (name === "moveUp") {
      if (ls === 0) return;
      const ps = text.lastIndexOf("\n", ls - 2) + 1, prev = text.slice(ps, ls - 1), by = prev.length + 1;
      return put(ps, le, `${block}\n${prev}`, { start: sel.start - by, end: sel.end - by });
    }
    if (name === "moveDown") {
      if (le === text.length) return;
      let ne = text.indexOf("\n", le + 1);
      if (ne < 0) ne = text.length;
      const next = text.slice(le + 1, ne), by = next.length + 1;
      return put(ls, ne, `${next}\n${block}`, { start: sel.start + by, end: sel.end + by });
    }
    const lang = L.langOf(tab.path);
    if (["html", "css", "md", "json", "xml"].includes(lang)) return this.say("No line comment in this language");
    const mark = L.commentPrefix(lang), rows = block.split("\n"), filled = rows.filter((r) => r.trim());
    const all = filled.length > 0 && filled.every((r) => r.trimStart().startsWith(mark));
    const indent = Math.min(...filled.map((r) => r.length - r.trimStart().length), Infinity);
    const next = rows.map((r) => {
      if (!r.trim()) return r;
      if (all) { const i = r.indexOf(mark); return r.slice(0, i) + r.slice(i + mark.length).replace(/^ /, ""); }
      return `${r.slice(0, indent)}${mark} ${r.slice(indent)}`;
    }).join("\n");
    put(ls, le, next, { start: ls, end: ls + next.length });
  }

  // ---- project tree ---------------------------------------------------

  toggleTree(cx) {
    this.menu = null;
    this.menuTarget = null;
    this.tree.open = !this.tree.open;
    if (this.tree.open && !this.tree.entries.has("")) this.loadDir("", cx);
    this.persist();
  }

  syncWatch(cx) {
    if (checking()) return;
    const want = this.tree.open && this.shown() && this.root ? this.root : null;
    if ((this.watch?.root ?? null) === want) return;
    this.watch?.handle?.cancel();
    this.watch = null;
    if (!want) return;
    const watch = { root: want, handle: null };
    this.watch = watch;
    this.requestRefresh(cx);
    cx.spawn(async (cx) => {
      for (;;) {
        if (this.watch !== watch) return;
        let paths;
        try {
          watch.handle = watchFolder(want);
          paths = await watch.handle;
        } catch {
          // Keep this.watch so syncWatch does not retry every tick; a different root starts a new attempt.
          watch.handle = null;
          return;
        }
        if (this.watch !== watch) return;
        if (worthRefresh(want, paths)) this.requestRefresh(cx);
      }
    });
  }

  requestRefresh(cx) {
    if (!this.tree.open || !this.root || !this.shown()) return;
    const r = this.refresh;
    if (r.running) { r.again = true; return; }
    if (r.scheduled) return;
    // Judged at scheduling time so a burst that keeps arriving between short rounds still stretches the wait.
    r.delay = nextDelay(r.delay, r.lastEnd > 0 && Date.now() - r.lastEnd < REFRESH_DELAY_MAX);
    r.scheduled = true;
    cx.spawn(async (cx) => {
      await cx.sleep(r.delay);
      r.scheduled = false;
      await this.refreshVisible(cx);
    });
  }

  async refreshVisible(cx) {
    const r = this.refresh, ws = this.ws;
    if (!ws.root || !ws.tree.open) return;
    r.running = true;
    try {
      for (const dir of visibleDirs(ws.tree.expanded, ws.tree.entries.keys())) {
        // An earlier read in this round may have pruned it; reading it now would write an empty orphan back.
        if (dir !== "" && !ws.tree.expanded.has(dir)) continue;
        ws.tree.loading.delete(dir);
        await this.loadDir(dir, cx, ws);
      }
    } finally {
      r.running = false;
      r.lastEnd = Date.now();
      const pending = r.again;
      r.again = false;
      if (pending) this.requestRefresh(cx);
      cx.notify();
    }
  }

  loadDir(dir, cx, ws = this.ws) {
    const root = ws.root, tree = ws.tree;
    if (!root || tree.loading.has(dir)) return Promise.resolve();
    tree.loading.add(dir);
    // A reload after a file operation can start while an older ls is in flight; only the newest call may write.
    tree.seq ??= new Map();
    const seq = (tree.seq.get(dir) ?? 0) + 1;
    tree.seq.set(dir, seq);
    return new Promise((resolve) => {
      cx.spawn(async (cx) => {
        try {
          const r = await exec("ls", ["-1Ap", dir ? `${root}/${dir}` : root], { timeout: 8000 }).catch(() => null);
          if (tree.seq.get(dir) !== seq) return;
          // A timeout or failed exec says nothing about the folder; blanking it would empty the tree until the next change.
          if (r === null && tree.entries.has(dir)) {
            tree.loading.delete(dir);
            return;
          }
          const rows = (r?.stdout ?? "").split("\n").filter((n) => n && n !== ".git/" && n !== ".DS_Store").slice(0, 800)
            .map((n) => (n.endsWith("/") ? { name: n.slice(0, -1), dir: true } : { name: n, dir: false }))
            .sort((a, b) => Number(b.dir) - Number(a.dir) || a.name.localeCompare(b.name));
          const ok = r !== null && r.code === 0;
          // Every round re-reads every visible folder; an unchanged listing is not rewritten, and the tree is
          // repainted only when something actually changed, so a round does not redraw while the user types.
          const same = ok && sameRows(tree.entries.get(dir), rows);
          if (!same) tree.entries.set(dir, rows);
          let pruned = false;
          if (ok) {
            const names = rows.filter((e) => e.dir).map((e) => e.name);
            for (const gone of goneDirs(dir, names, tree.expanded, tree.entries.keys())) {
              tree.expanded.delete(gone);
              tree.entries.delete(gone);
              pruned = true;
            }
          }
          tree.loading.delete(dir);
          if (!same || pruned) cx.notify();
        } finally {
          resolve();
        }
      });
    });
  }

  treeRows(t, dir, depth, out) {
    const cutPath = this.clip?.cut ? this.clip.path : null;
    for (const entry of this.tree.entries.get(dir) ?? []) {
      if (out.length > 3000) break;
      const path = dir ? `${dir}/${entry.name}` : entry.name, open = this.tree.expanded.has(path);
      const current = !entry.dir && this.tab?.path === `${this.root}/${path}`;
      out.push(h_flex().id(`aidea-tree-${path}`).h(22).flex_none().pl(8 + depth * 14).pr(6).gap(5).items_center().cursor_pointer()
        .when(current, (el) => el.bg(t.selected)).hover((s) => s.bg(t.hover))
        .on_mouse_down("right", () => { this.menuTarget = { path, dir: entry.dir }; })
        .on_click((_e, cx) => {
          if (!entry.dir) this.open(path, null, null, cx);
          else if (open) this.tree.expanded.delete(path);
          else {
            this.tree.expanded.add(path);
            this.loadDir(path, cx);
            // Nested folders left expanded reappear with it and were not refreshed while hidden.
            this.requestRefresh(cx);
          }
          cx.notify();
        })
        .child(div().w(10).flex_none().text_size(9).text_color(t.dim).child(entry.dir ? (open ? "▾" : "▸") : ""))
        .child(div().flex_1().min_w(0).truncate().text_color(path === cutPath ? t.dim : entry.dir ? t.foreground : t.muted).child(entry.name)));
      if (entry.dir && open) this.treeRows(t, path, depth + 1, out);
    }
    return out;
  }

  // ---- rendering ------------------------------------------------------

  button(t, id, label, onClick, active) {
    return div().id(id).px(7).h(20).flex_none().rounded(4).text_size(11).cursor_pointer().whitespace_nowrap()
      .text_color(active ? t.accent : t.muted).when(Boolean(active), (el) => el.bg(t.selected))
      .hover((s) => s.bg(t.hover).text_color(t.foreground))
      .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
      .on_click((_e, cx) => { onClick(cx); cx.notify(); })
      .child(h_flex().h_full().items_center().child(label));
  }

  renderTabs(t) {
    const names = this.tabs.map((tab) => (tab.diff ? tabTitle(tab) : L.basename(tab.path)));
    return h_flex().h(32).flex_none().items_center().border_b(1).border_color(t.border).bg(t.chrome)
      .child(h_flex().id("aidea-tabs").flex_1().min_w(0).h_full().overflow_x_scroll().children(this.tabs.map((tab, i) => {
        const on = i === this.active, twin = names.filter((n) => n === names[i]).length > 1;
        return h_flex().id(`aidea-tab-${i}`).h_full().flex_none().px(10).gap(6).items_center().cursor_pointer().border_r(1).border_color(t.border)
          .when(on, (el) => el.bg(t.background)).hover((s) => s.bg(on ? t.background : t.hover))
          .on_click((_e, cx) => { this.active = i; this.cursor = null; this.persist(); this.focusEditor(); cx.notify(); })
          .on_mouse_down("middle", (_e, cx) => { this.closeTab(i, cx); cx.notify(); })
          .child(div().text_size(12).text_color(on ? t.foreground : t.muted).whitespace_nowrap()
            .child(twin ? `${L.basename(L.dirname(tab.path ?? tab.diff.file))}/${names[i]}` : names[i]))
          .child(div().id(`aidea-tab-x-${i}`).w(14).text_size(11).text_color(tab.dirty ? t.accent : t.dim)
            .hover((s) => s.text_color(t.foreground))
            .on_click((_e, cx) => { cx.stop_propagation(); this.closeTab(i, cx); cx.notify(); })
            .child(tab.dirty ? "●" : "×"));
      })))
      .child(h_flex().flex_none().px(6).gap(2).items_center()
        .child(this.button(t, "aidea-b-tree", "Project", (cx) => this.toggleTree(cx), this.tree.open))
        .child(this.button(t, "aidea-b-files", "Files", () => this.openSearch("files")))
        .child(this.button(t, "aidea-b-symbols", "Symbols", () => this.openSearch("symbols")))
        .child(this.button(t, "aidea-b-text", "Find in Files", () => this.openSearch("text")))
        .child(this.button(t, "aidea-b-structure", "Structure", () => this.structureOpen()))
        .child(this.button(t, "aidea-b-save", "Save", (cx) => this.save(cx)))
        .when(this.dock, (el) => el.child(this.button(t, "aidea-b-hide", "×", () => run("layout.hide", { id: PANEL_ID })))));
  }

  renderCrumbs(t, tab) {
    const parts = crumbParts(this.root, tab.path);
    if (tab.state && this.cursor) {
      const offset = tab.state.selected_range().start, items = this.outlineOf(tab);
      const type = findLast(items, (o) => o.offset <= offset && !["function", "method", "const"].includes(o.kind));
      const fn = findLast(items, (o) => o.offset <= offset && (o.kind === "function" || o.kind === "method") && (!type || o.offset >= type.offset));
      if (type) parts.push(type.name);
      if (fn) parts.push(`${fn.name}()`);
    }
    return h_flex().h(22).flex_none().px(10).gap(5).items_center().text_size(11).text_color(t.dim).border_b(1).border_color(t.border)
      .child(div().flex_1().min_w(0).truncate().child(parts.join("  ›  ")))
      .when(Boolean(this.cursor), (el) => el.child(div().flex_none().child(`${this.cursor.line}:${this.cursor.column}`)));
  }

  renderBar(t, mono) {
    const bar = this.bar;
    const field = (state, width) => h_flex().h(24).w(width).flex_none().px(8).items_center().rounded(4).border_1().border_color(t.input ?? t.border).bg(t.background)
      .child(Input.new(state).flex_1().h_full().text_size(12).text_color(t.foreground));
    const frame = (el) => el.flex_none().px(10).py(5).gap(8).border_b(1).border_color(t.border).bg(t.surface).text_size(11).text_color(t.muted);
    if (bar.mode === "goto") {
      return frame(h_flex().items_center()).child("Go to line").child(field(this.inputs.goto, 140)).child(div().text_color(t.dim).child("Enter to jump · Esc to cancel"));
    }
    if (bar.mode === "name") {
      return frame(h_flex().items_center()).child(bar.title).child(field(this.inputs.name, 320)).child(div().text_color(t.dim).child("Enter to confirm · Esc to cancel"));
    }
    if (bar.mode === "find") {
      const count = bar.matches.length ? `${bar.at + 1}/${bar.matches.length}${bar.matches.length >= MATCH_LIMIT ? "+" : ""}` : this.inputs.find.value() ? "no matches" : "";
      return frame(v_flex())
        .child(h_flex().items_center().gap(6)
          .child(field(this.inputs.find, 300))
          .child(this.button(t, "aidea-find-case", "Aa", () => { bar.caseSensitive = !bar.caseSensitive; this.findUpdate(true); }, bar.caseSensitive))
          .child(this.button(t, "aidea-find-prev", "↑", () => this.findStep(-1)))
          .child(this.button(t, "aidea-find-next", "↓", () => this.findStep(1)))
          .child(div().w(90).text_color(bar.matches.length ? t.muted : t.blocked).child(count))
          .child(div().flex_1())
          .child(this.button(t, "aidea-find-close", "×", () => this.closeBar())))
        .when(bar.replace, (el) => el.child(h_flex().items_center().gap(6)
          .child(field(this.inputs.replace, 300))
          .child(this.button(t, "aidea-rep-one", "Replace", () => this.replaceOne()))
          .child(this.button(t, "aidea-rep-all", "Replace All", () => this.replaceAll()))));
    }
    return frame(v_flex())
      .child(h_flex().items_center().gap(8).child(bar.title).child(field(this.inputs.list, 320))
        .child(div().text_color(t.dim).child(`${bar.items.length} · ↑↓ Enter · Esc`)))
      .child(v_flex().id("aidea-list").h(Math.min(264, Math.max(1, Math.min(bar.items.length, 400)) * 22)).flex_none().overflow_y_scrollbar().track_scroll(this.listScroll).font_family(mono)
        .children(bar.items.slice(0, 400).map((item, i) => h_flex().id(`aidea-li-${i}`).h(22).flex_none().px(6).gap(8).items_center().rounded(3).cursor_pointer()
          .when(i === bar.at, (el) => el.bg(t.selected)).hover((s) => s.bg(t.hover))
          .on_click((_e, cx) => this.listPick(cx, i))
          .child(div().w(62).flex_none().text_size(10).text_color(KIND_COLOR[item.kind] ?? t.dim).child(item.kind))
          .child(div().pl(Math.min(40, item.indent ?? 0) * 1.5).text_size(12).text_color(t.foreground).whitespace_nowrap().child(item.label))
          .child(div().flex_1().min_w(0).truncate().text_size(11).text_color(t.dim).child(item.hint ?? "")))));
  }

  renderPanel(t, mono) {
    const panel = this.panel, matches = panel.kind === "matches";
    const note = matches
      ? `${panel.total}${panel.capped ? "+" : ""} match${panel.total === 1 ? "" : "es"}`
      : `${panel.items.length} result${panel.items.length === 1 ? "" : "s"} · ↑↓ Enter · Esc`;
    const row = (i, on) => h_flex().id(`aidea-pi-${i}`).h(22).flex_none().px(10).gap(10).items_center().cursor_pointer()
      .when(on, (el) => el.bg(t.selected)).hover((s) => s.bg(t.hover));
    const rows = matches
      ? panel.items.map((item, i) => row(i, panel.start + i === panel.at)
          .on_click((_e, cx) => { this.pickMatch(panel.start + i); cx.notify(); })
          .child(div().w(44).flex_none().text_right().text_size(11.5).text_color(t.dim).child(String(item.line)))
          .child(h_flex().flex_1().min_w(0).overflow_hidden().whitespace_nowrap().text_size(11.5).text_color(t.muted)
            .child(item.before)
            .child(div().bg("#32593D").text_color("#ffffff").child(item.hit))
            .child(item.after)))
      : panel.items.slice(0, 600).map((item, i) => row(i, i === panel.at)
          .on_click((_e, cx) => { this.panelPick(cx, i); cx.notify(); })
          .child(div().w(34).flex_none().text_size(10).text_color(item.kind === "call" ? "#FFC66D" : t.dim).child(item.kind ?? ""))
          .child(div().flex_none().max_w(380).truncate().text_size(11.5).text_color(t.accent).child(`${item.file.length > 58 ? `…${item.file.slice(-57)}` : item.file}:${item.line}`))
          .child(div().flex_1().min_w(0).truncate().text_size(11.5).text_color(t.muted).child(item.text ?? "")));
    return v_flex().h(230).flex_none().border_t(1).border_color(t.border).bg(t.surface)
      .child(h_flex().h(24).flex_none().px(10).gap(8).items_center().text_size(11).border_b(1).border_color(t.border)
        .child(div().font_semibold().text_color(t.foreground).child(panel.title))
        .child(div().text_color(t.dim).child(note))
        .child(div().flex_1())
        .child(this.button(t, "aidea-panel-close", "×", () => { this.panel = null; this.focusEditor(); })))
      .child(v_flex().id("aidea-panel").flex_1().min_h(0).overflow_y_scrollbar().track_scroll(this.panelScroll).font_family(mono)
        .children(rows));
  }

  renderEmpty(t) {
    return v_flex().flex_1().min_h(0).items_center().justify_center().gap(6).text_size(12).text_color(t.muted)
      .child(div().mb(8).text_size(13).text_color(t.dim).child(this.root ? this.root.split("/").pop() : "No project folder"))
      .children(HINTS.map(([key, what]) => h_flex().gap(14)
        .child(div().w(150).text_right().text_color(t.dim).child(what))
        .child(div().w(90).text_color(t.accent).child(key))));
  }

  onKey(e, cx) {
    const k = e.keystroke;
    if (k === "escape") {
      if (!this.menu && !this.bar && !this.panel) return;
      this.command("escape", cx);
    } else if (this.bar?.mode === "list" && (k === "down" || k === "up")) {
      const n = Math.min(this.bar.items.length, 400);
      if (!n) return;
      this.bar.at = (this.bar.at + (k === "down" ? 1 : n - 1)) % n;
      this.listScroll.scroll_to_item(this.bar.at);
    } else if (this.panel && !this.bar && this.focusOn === "panel" && (k === "down" || k === "up")) {
      const n = Math.min(this.panel.items.length, 600);
      this.panel.at = (this.panel.at + (k === "down" ? 1 : n - 1)) % n;
      this.panelScroll.scroll_to_item(this.panel.at);
    } else if (this.panel && !this.bar && this.focusOn === "panel" && k === "enter") {
      this.panelPick(cx);
    } else return;
    cx.stop_propagation();
    cx.notify();
  }

  render(cx) {
    const role = this.dock ? "dock" : "pane";
    const req = shared(L.OPEN_KEY);
    if (requestFor(req, { role, root: this.root, seen: this.seen, now: Date.now() })) {
      this.seen = req.n;
      let dir = null;
      if (this.dock) {
        dir = requestDir(req, this.root);
        // Set before waiting, or follow() compares a stale context with the focus and drags the panel away.
        const f = focused(), space = spaces().find((s) => s.active);
        this.context = contextAfterRequest(f ? { space: f.space, cwd: f.cwd } : null, space ? { id: space.id, folder: space.folder } : null, dir);
      }
      // Opening a tab that is already loaded moves its selection, which the host refuses during render.
      cx.spawn(async (cx) => {
        await cx.sleep(1);
        if (this.dock && dir) {
          const root = this.roots.get(dir) ?? (await L.gitRoot(dir)) ?? dir;
          this.roots.set(dir, root);
          // Not this.moves: switchTo bumps it even for the same root, which would drop a request that still stands.
          if (this.seen !== req.n) return;
          this.switchTo(root, cx);
        }
        this.open(req.file, req.line, req.column, cx);
        cx.notify();
      });
    }
    const diffReq = shared(L.DIFF_KEY);
    if (requestFor(diffReq, { role, root: this.root, seen: this.seenDiff, now: Date.now() })) {
      this.seenDiff = diffReq.n;
      cx.spawn(async (cx) => {
        await cx.sleep(1);
        if (this.dock) this.switchTo(diffReq.root, cx);
        openDiffTab(this, diffReq, cx);
        cx.notify();
      });
    }
    takeConfirm(this, cx);
    this.findSync();
    const t = theme(), s = settings(), tab = this.tab, mono = s.font_family;
    this.settle(tab, cx);
    let root = v_flex().id("aidea-root").relative().key_context(CTX).track_focus(this.handle).size_full().min_h(0).overflow_hidden()
      .bg(t.background).text_color(t.foreground).text_size(12)
      .on_key_down((e, cx) => this.onKey(e, cx))
      .on_size_change((size, cx) => {
        const zoom = settings().zoom ?? 1;
        this.rootSize = { width: size.width / zoom, height: size.height / zoom };
        cx.notify();
      })
      .on_mouse_down("right", (e, cx) => { openTreeMenu(this, e); cx.notify(); });
    for (const [, name] of KEYS) root = root.on_action(`aidea::${name}`, (_e, cx) => { this.command(name, cx); cx.notify(); });

    const body = h_flex().flex_1().min_h(0)
      .when(this.tree.open, (el) => el.child(v_flex().id("aidea-tree").w(230).flex_none().h_full().overflow_y_scrollbar().track_scroll(this.tree.scroll).py(4)
        .border_r(1).border_color(t.border).bg(t.chrome).text_size(12)
        .on_mouse_down("right", () => { this.menuTarget ??= { path: "", dir: true }; })
        .children(this.treeRows(t, "", 0, []))))
      .child(!tab ? this.renderEmpty(t)
        : tab.diff ? renderDiffTab(this, t, tab, mono)
        : tab.state ? div().id("aidea-editor").key_context(CODE_CTX).flex_1().min_w(0).h_full()
          .on_mouse_down("left", (e) => {
            this.focusOn = "editor";
            const press = { state: tab.state, mods: e.modifiers, clicks: e.click_count, pos: e.position, before: tab.before, down: tab.state.selected_range() };
            const caret = pressCollapse(press);
            if (caret !== null) {
              press.down = { start: caret, end: caret };
              tab.state.set_selected_range(press.down);
            }
            this.press = press;
          })
          .on_mouse_up("left", (e, cx) => this.clickUp(tab, e, cx))
          // A press that ends outside never reaches on_mouse_up here; left behind, it would pair with an unrelated release.
          .on_mouse_down_out(() => { this.press = null; })
          .on_mouse_move((e) => { if (!e.pressed_button) this.noteBefore(tab); })
          .on_modifiers_changed(() => this.noteBefore(tab))
          .child(Editor.new(tab.state).font_family(mono).text_size(s.font_size).size_full())
          : div().flex_1().p(14).text_color(tab.error ? t.blocked : t.dim).child(tab.error ?? "Loading…"));

    const banner = tab?.conflict || tab?.missing;
    return root
      .child(this.renderTabs(t))
      .when(Boolean(tab) && !tab.diff, (el) => el.child(this.renderCrumbs(t, tab)))
      .when(Boolean(this.bar), (el) => el.child(this.renderBar(t, mono)))
      .when(Boolean(banner), (el) => el.child(h_flex().flex_none().px(10).py(4).gap(8).items_center().bg(t.raised).text_size(11).text_color(t.blocked)
        .child(tab.missing ? "This file was deleted on disk." : "This file changed on disk while you have unsaved edits.")
        .when(Boolean(tab.conflict), (el) => el
          .child(this.button(t, "aidea-conf-theirs", "Load disk version", () => { if (tab.theirs !== null && tab.theirs !== undefined) this.replaceBuffer(tab, tab.theirs); tab.conflict = false; }))
          .child(this.button(t, "aidea-conf-mine", "Overwrite with mine", (cx) => this.save(cx, true))))))
      .child(body)
      .when(Boolean(this.panel), (el) => el.child(this.renderPanel(t, mono)))
      .child(h_flex().h(20).flex_none().px(10).gap(12).items_center().text_size(10.5).text_color(t.dim).border_t(1).border_color(t.border).bg(t.chrome)
        .child(div().flex_1().min_w(0).truncate().text_color(this.message ? t.foreground : t.dim)
          .child(this.message?.text ?? (this.root ? this.root.replace(/^\/Users\/[^/]+/, "~") : "")))
        .when(Boolean(tab?.state), (el) => el
          .child(div().flex_none().child(tab.saving ? "saving…" : tab.dirty ? "modified" : "saved"))
          .child(div().flex_none().child(L.langOf(tab.path)))))
      .when(Boolean(this.menu), (el) => el.child(renderTreeMenu(this, t)));
  }
}

for (const field of WORKSPACE_FIELDS) {
  Object.defineProperty(EditorView.prototype, field, {
    get() { return this.ws[field]; },
    set(value) { this.ws[field] = value; },
  });
}
