import { div } from "gpui-kit";
import { v_flex, h_flex, Scrollbar, v_virtual_list, VirtualListScrollHandle, ScrollHandle } from "gpui-base";
import { exec, settings } from "herdr";
import { fileDiffArgs, fileDiffRows, diffFailure, diffTitle, fileAtArgs, fileRows, absentAt, revisionTitle } from "./git.js";
import { button } from "./gitactions.js";

const READ_TIMEOUT = 10000;
const short = (hash) => hash.slice(0, 7);
// Alpha for the added/removed row tint. The built-in changes mod uses 18, which is too faint to tell rows apart at a glance.
const TINT = "55";

export const tabTitle = (tab) => (tab.diff.mode === "file" ? revisionTitle : diffTitle)(tab.diff.path, tab.diff.hash);

// A diff tab has no file path and no editor state, so every guard on `tab.state` in the editor already leaves it alone.
// mode "diff" shows what the commit changed in the file; mode "file" shows the whole file as it was at that commit.
export function openDiffTab(view, { hash, path, binary, mode = "diff" }, cx) {
  if (!view.root || !hash || !path) return;
  let index = view.tabs.findIndex((tab) => tab.diff?.hash === hash && tab.diff.path === path && tab.diff.mode === mode);
  if (index < 0) {
    const diff = {
      root: view.root, hash, path, mode, shown: hash, binary: Boolean(binary), file: `${view.root}/${path}`,
      loading: true, rows: [], longest: 0, digits: 1, canOpen: false, released: false,
      // Each tab keeps its own positions so switching between two diffs does not carry one's scroll into the other.
      scroll: VirtualListScrollHandle.new(), xScroll: ScrollHandle.new(),
    };
    view.tabs.push({ path: null, state: null, diff, dirty: false, loading: false, error: null });
    index = view.tabs.length - 1;
    load(diff, cx);
  }
  view.active = index;
  view.cursor = null;
  view.persist();
  view.focusEditor();
}

export function releaseDiff(tab) {
  if (!tab.diff || tab.diff.released) return;
  tab.diff.released = true;
  tab.diff.scroll.release();
  tab.diff.xScroll.release();
}

function load(diff, cx) {
  cx.spawn(async (cx) => {
    let rows;
    let shown = diff.hash;
    try {
      // absentAt reads git's message, so it must not come back translated.
      const git = (args) => exec("env", ["LC_ALL=C", "git", ...args], { cwd: diff.root, timeout: READ_TIMEOUT });
      if (diff.mode === "file") {
        let r = await git(fileAtArgs(diff.hash, diff.path));
        if (r.code !== 0 && absentAt(r.stderr)) {
          shown = `${diff.hash}^`;
          r = await git(fileAtArgs(shown, diff.path));
        }
        rows = fileRows(r);
      } else {
        rows = fileDiffRows(await git(fileDiffArgs(diff.hash, diff.path)), diff.binary);
      }
    } catch (e) {
      const text = diffFailure(String(e?.message ?? e));
      rows = [{ kind: "", text: diff.mode === "file" ? text.replace(/^Diff /, "File ") : text }];
    }
    const exists = await exec("test", ["-f", diff.file]).catch(() => null);
    if (diff.released) return;
    diff.rows = rows;
    diff.shown = shown;
    // Not Math.max(...rows): a whole file can have more rows than a call can take as arguments.
    diff.longest = rows.reduce((max, row) => Math.max(max, row.text.length), 0);
    diff.digits = String(rows.reduce((max, row) => Math.max(max, row.old ?? 0, row.new ?? 0), 0)).length;
    diff.canOpen = exists?.code === 0;
    diff.loading = false;
    cx.notify();
  });
}

export function renderDiffTab(view, t, tab, mono) {
  const diff = tab.diff;
  const size = settings().font_size ?? 12;
  const height = Math.ceil(size * 1.8);
  const charWidth = size * 0.64;
  const number = Math.ceil(Math.max(3, diff.digits) * charWidth) + 4;
  const gutter = number * 2 + Math.ceil(charWidth) + 30;
  const rows = diff.rows;
  const whole = diff.mode === "file";
  const before = diff.shown !== diff.hash;
  const cell = (n) => div().w(number).flex_none().text_right().text_color(t.dim).child(n === undefined ? "" : String(n));
  const diffRow = ({ kind, old, new: next, text }) => {
    if (kind === "@") return div().w_full().h(height).flex_none().px(10).truncate().bg(t.raised).text_color(t.dim).child(text);
    return h_flex().w_full().h(height).flex_none().gap(10)
      .when(kind === "+", (el) => el.bg(`${t.ansi2}${TINT}`))
      .when(kind === "-", (el) => el.bg(`${t.ansi1}${TINT}`))
      .when(!whole, (el) => el.child(cell(old)))
      .child(cell(next))
      .when(!whole, (el) => el.child(div().w(Math.ceil(charWidth)).flex_none().text_color(kind === "+" ? t.ansi2 : t.ansi1).child(kind === "+" ? "+" : kind === "-" ? "-" : "")))
      .child(div().flex_1().min_w(0).truncate().child(text));
  };
  return v_flex().flex_1().min_w(0).h_full()
    .child(h_flex().h(26).flex_none().px(10).gap(8).items_center().border_b(1).border_color(t.border).text_size(11)
      .child(div().min_w(0).truncate().text_color(t.muted).child(diff.path))
      .child(div().flex_none().text_color(t.dim).child(whole ? `${before ? "before " : "at "}${short(diff.hash)} · read-only` : short(diff.hash)))
      .child(button(t, "aidea-diff-open", "Open File", (cx) => view.open(diff.file, null, null, cx), { disabled: !diff.canOpen }).border_1().border_color(t.border)
        .when(!diff.loading && !diff.canOpen, (el) => el.tooltip("This file is not in the working tree now")))
      .when(!whole, (el) => el.child(button(t, "aidea-diff-revision", "Open Repository Version",
        (cx) => openDiffTab(view, { hash: diff.hash, path: diff.path, mode: "file" }, cx)).border_1().border_color(t.border)))
      .child(div().flex_1()))
    .child(div().flex_1().min_h(0).relative().font_family(mono).text_size(size)
      .when(diff.loading, (el) => el.child(div().p(10).text_color(t.dim).child("Loading…")))
      .when(!diff.loading, (el) => el
        .child(div().id("aidea-diff-x").size_full().overflow_x_scrollbar().track_scroll(diff.xScroll)
          .child(div().w_full().min_w(Math.max(300, diff.longest * charWidth + gutter + 20)).h_full()
            .child(v_virtual_list("aidea-diff", rows.length, height, (i) => String(i),
              (range) => rows.slice(range.start, range.end).map(diffRow))
              .track_scroll(diff.scroll)
              .size_full())))
        .child(Scrollbar.vertical("aidea-diff").viewport_from_layout().absolute().inset_0())));
}
