import { div } from "gpui-kit";
import { v_flex, h_flex, InputState, Input } from "gpui-base";
import { readTextFile, panes, focused, shared, closeOverlay, props, theme, settings } from "herdr";
import * as L from "./lib.js";

const MODES = [
  { id: "files", title: "Files", hint: "File name or path" },
  { id: "symbols", title: "Symbols", hint: "Class, method or function name" },
  { id: "text", title: "Find in Files", hint: "Text to search for" },
  { id: "recent", title: "Recent", hint: "Recently opened file" },
];
const ROW = 24, PREVIEW_ROWS = 9;
const KIND_COLOR = { class: "#6897BB", interface: "#6897BB", trait: "#6897BB", enum: "#6897BB", function: "#FFC66D", method: "#FFC66D", constant: "#9876AA", field: "#9876AA", property: "#9876AA" };

export class SearchView {
  init(p, cx) {
    this.mode = MODES.some((m) => m.id === p.mode) ? p.mode : "files";
    this.root = p.root ?? null;
    this.scope = p.scope || null;
    this.results = [];
    this.at = 0;
    this.top = 0;
    this.seq = 0;
    this.loading = false;
    this.opts = { caseSensitive: false, word: false, regex: false };
    this.previews = new Map();
    this.listHeight = 300;
    this.wheel = 0;
    this.handle = cx.focus_handle();
    this.input = InputState.new({ placeholder: "Search", value: p.seed ?? "" });
    this.input.on("change", (_e, cx) => this.schedule(cx));
    this.input.on("submit", (_e, cx) => this.pick(cx));
    this.input.focus();
    cx.timer.after(120, () => this.input.focus());
    cx.spawn(async (cx) => {
      if (!this.root) {
        const f = focused();
        const pane = f?.pane ? panes().find((x) => x.pane === f.pane) : null;
        const cwd = pane?.cwd ?? f?.cwd ?? null;
        this.root = (pane?.mod === "aidea" ? L.rootOfPane(pane.pane) : null) ?? (cwd && (await L.gitRoot(cwd))) ?? cwd;
      }
      await this.query(this.seq);
      cx.notify();
    });
  }

  close() {
    closeOverlay(props().overlay);
  }

  schedule(cx, immediate) {
    const n = ++this.seq;
    const wait = immediate || this.mode === "files" || this.mode === "recent" ? 30 : 170;
    cx.spawn(async (cx) => {
      await cx.sleep(wait);
      if (n !== this.seq) return;
      await this.query(n);
      cx.notify();
    });
  }

  async query(n) {
    if (!this.root) { this.results = []; return; }
    const q = this.input.value().trim();
    this.loading = true;
    let out = [];
    try {
      if (this.mode === "files") {
        const list = await L.listFiles(this.root);
        out = L.fuzzy(q, list, 300).map(({ item }) => ({ file: item, label: L.basename(item), hint: L.dirname(item) === "/" ? "" : L.dirname(item) }));
      } else if (this.mode === "recent") {
        const list = ((shared(L.RECENT_KEY) ?? {})[this.root] ?? []).map((f) => L.relative(this.root, f));
        // A file outside the project keeps its folder even when that is "/", or it reads like one at the project root.
        const hint = (item) => (item.startsWith("/") || L.dirname(item) !== "/" ? L.dirname(item) : "");
        out = L.fuzzy(q, list, 100).map(({ item }) => ({ file: item, label: L.basename(item), hint: hint(item) }));
      } else if (q.length >= 2 && this.mode === "symbols") {
        const found = (await L.searchSymbols(this.root, q, 80)) ?? (await L.grepDeclarations(this.root, q));
        out = found.map((s) => ({ file: s.file, line: s.line, column: s.column, label: s.name, kind: s.kind, hint: s.qualified, doc: s.doc }));
      } else if (q.length >= 2 && this.mode === "text") {
        const found = await L.searchText(this.root, q, this.mode === "text" && this.scope ? { ...this.opts, dir: this.scope } : this.opts, 400);
        out = found.map((h) => ({ file: h.file, line: h.line, column: h.column, label: h.text, hint: `${L.basename(h.file)}:${h.line}` }));
      }
    } catch { out = []; }
    if (n !== this.seq) return;
    this.results = out;
    this.at = 0;
    this.top = 0;
    this.loading = false;
    await this.loadPreview();
  }

  async loadPreview() {
    const r = this.results[this.at];
    if (!r || this.previews.has(r.file)) return;
    const text = await readTextFile(this.pathOf(r.file)).catch(() => null);
    if (this.previews.size > 40) this.previews.clear();
    this.previews.set(r.file, text === null || text.includes("\0") ? null : text.split("\n"));
  }

  move(by, cx) {
    const n = this.results.length;
    if (!n) return;
    this.at = Math.max(0, Math.min(n - 1, this.at + by));
    if (by === 1 && this.at === n - 1 && this.moved === n - 1) this.at = 0;
    if (by === -1 && this.at === 0 && this.moved === 0) this.at = n - 1;
    this.moved = this.at;
    cx.spawn(async (cx) => { await this.loadPreview(); cx.notify(); });
  }

  setMode(mode, cx) {
    this.mode = mode;
    this.results = [];
    this.input.focus();
    this.schedule(cx, true);
  }

  pick(cx, index) {
    const r = this.results[index ?? this.at];
    if (!r || !this.root) return;
    this.close();
    L.openFile(this.root, this.pathOf(r.file), r.line ?? null, r.column ?? null, this.root);
  }

  // Recent files can lie outside the project and are then listed by their absolute path.
  pathOf(file) {
    return file.startsWith("/") ? file : `${this.root}/${file}`;
  }

  label(t, r) {
    const q = this.input.value().trim();
    const base = div().flex_none().max_w(560).truncate().whitespace_nowrap().text_color(t.foreground);
    if (this.mode !== "text" || this.opts.regex || !q) return base.child(r.label);
    const i = r.label.toLowerCase().indexOf(q.toLowerCase());
    if (i < 0) return base.child(r.label);
    return h_flex().flex_none().max_w(560).overflow_hidden().whitespace_nowrap().text_color(t.foreground)
      .child(r.label.slice(0, i))
      .child(div().bg("#32593D").text_color("#ffffff").child(r.label.slice(i, i + q.length)))
      .child(r.label.slice(i + q.length));
  }

  preview(t, mono) {
    const r = this.results[this.at];
    const lines = r ? this.previews.get(r.file) : null;
    const frame = v_flex().h(PREVIEW_ROWS * 18 + 28).flex_none().border_t(1).border_color(t.border).bg(t.background);
    if (!r) return frame;
    const head = h_flex().h(24).flex_none().px(12).items_center().text_size(11).text_color(t.dim).border_b(1).border_color(t.border)
      .child(div().flex_1().min_w(0).truncate().child(`${r.file}${r.line ? `:${r.line}` : ""}`));
    if (!lines) return frame.child(head).child(div().p(12).text_size(11).text_color(t.dim).child(lines === null ? "No text preview" : "Loading…"));
    const target = r.line ?? 1;
    const first = Math.max(1, Math.min(target - 3, lines.length - PREVIEW_ROWS + 1));
    const rows = [];
    for (let n = first; n < first + PREVIEW_ROWS && n <= lines.length; n++) {
      rows.push(h_flex().h(18).flex_none().px(8).gap(10).items_center().when(n === target && Boolean(r.line), (el) => el.bg(t.selected))
        .child(div().w(44).flex_none().text_right().text_color(t.dim).child(String(n)))
        .child(div().flex_1().min_w(0).truncate().whitespace_nowrap().text_color(n === target ? t.foreground : t.muted).child(lines[n - 1].replace(/\t/g, "    ").slice(0, 220) || " ")));
    }
    return frame.child(head).child(v_flex().flex_1().min_h(0).overflow_hidden().font_family(mono).text_size(11.5).children(rows));
  }

  toggle(t, id, label, key) {
    const on = this.opts[key];
    return div().id(id).px(7).h(22).flex_none().rounded(4).text_size(11).cursor_pointer()
      .text_color(on ? t.accent : t.muted).when(on, (el) => el.bg(t.selected)).hover((s) => s.bg(t.hover))
      .on_click((_e, cx) => { this.opts[key] = !on; this.input.focus(); this.schedule(cx, true); cx.notify(); })
      .child(h_flex().h_full().items_center().child(label));
  }

  render() {
    const t = theme(), mono = settings().font_family;
    const rows = Math.max(3, Math.floor(this.listHeight / ROW));
    if (this.at < this.top) this.top = this.at;
    if (this.at >= this.top + rows) this.top = this.at - rows + 1;
    this.top = Math.max(0, Math.min(this.top, Math.max(0, this.results.length - rows)));
    const shown = this.results.slice(this.top, this.top + rows);
    const mode = MODES.find((m) => m.id === this.mode);
    const q = this.input.value().trim();
    const empty = !this.root ? "No project folder: focus a terminal inside a project first"
      : this.loading ? "Searching…"
        : (this.mode === "text" || this.mode === "symbols") && q.length < 2 ? `${mode.hint} · at least 2 characters`
          : "Nothing found";

    return v_flex().id("aidea-search").track_focus(this.handle).size_full().min_h(0).overflow_hidden().rounded(10).border_1().border_color(t.border)
      .bg(t.popover).text_color(t.foreground).text_size(12)
      .on_key_down((e, cx) => {
        const k = e.keystroke;
        if (k === "escape") return this.close();
        if (k === "down") this.move(1, cx);
        else if (k === "up") this.move(-1, cx);
        else if (k === "pagedown") this.move(rows - 1, cx);
        else if (k === "pageup") this.move(1 - rows, cx);
        else if (k === "tab" || k === "shift-tab") {
          const i = MODES.findIndex((m) => m.id === this.mode);
          this.setMode(MODES[(i + (k === "tab" ? 1 : MODES.length - 1)) % MODES.length].id, cx);
        } else return;
        cx.stop_propagation();
        cx.notify();
      })
      .child(h_flex().h(34).flex_none().px(8).gap(2).items_center().border_b(1).border_color(t.border).bg(t.chrome)
        .children(MODES.map((m) => div().id(`aidea-mode-${m.id}`).px(10).h(24).rounded(5).cursor_pointer().text_size(12)
          .text_color(m.id === this.mode ? t.foreground : t.muted).when(m.id === this.mode, (el) => el.bg(t.selected).font_semibold())
          .hover((s) => s.bg(t.hover))
          .on_click((_e, cx) => { this.setMode(m.id, cx); cx.notify(); })
          .child(h_flex().h_full().items_center().child(m.title))))
        .child(div().flex_1())
        .when(this.mode === "text" && this.scope, (el) => el.child(div().id("aidea-scope").text_size(11).text_color(t.accent).truncate().max_w(260)
          .child(`in ${this.scope.length > 40 ? `…${this.scope.slice(-39)}` : this.scope}`)))
        .child(div().text_size(11).text_color(t.dim).truncate().max_w(300).child(this.root ? this.root.replace(/^\/Users\/[^/]+/, "~") : "")))
      .child(h_flex().h(38).flex_none().px(12).gap(8).items_center().border_b(1).border_color(t.border)
        .child(Input.new(this.input).flex_1().h_full().text_size(13.5).text_color(t.foreground))
        .when(this.mode === "text", (el) => el
          .child(this.toggle(t, "aidea-opt-case", "Aa", "caseSensitive"))
          .child(this.toggle(t, "aidea-opt-word", "W", "word"))
          .child(this.toggle(t, "aidea-opt-regex", ".*", "regex")))
        .child(div().flex_none().text_size(11).text_color(t.dim).child(this.results.length ? `${this.at + 1}/${this.results.length}${this.results.length >= 300 ? "+" : ""}` : "")))
      .child(v_flex().id("aidea-results").flex_1().min_h(0).overflow_hidden().font_family(mono)
        .on_size_change((size, cx) => { this.listHeight = size.height / (settings().zoom ?? 1); cx.notify(); })
        .on_scroll_wheel((e, cx) => {
          this.wheel -= e.delta.y;
          const steps = Math.trunc(this.wheel / ROW);
          if (!steps) return;
          this.wheel -= steps * ROW;
          this.top = Math.max(0, Math.min(this.top + steps, Math.max(0, this.results.length - rows)));
          this.at = Math.max(this.top, Math.min(this.at, this.top + rows - 1));
          cx.notify();
        })
        .when(!shown.length, (el) => el.child(div().p(14).text_color(t.dim).child(empty)))
        .children(shown.map((r, i) => {
          const index = this.top + i;
          return h_flex().id(`aidea-r-${index}`).h(ROW).flex_none().px(12).gap(10).items_center().cursor_pointer()
            .when(index === this.at, (el) => el.bg(t.selected)).hover((s) => s.bg(t.hover))
            .on_click((_e, cx) => this.pick(cx, index))
            .when(Boolean(r.kind), (el) => el.child(div().w(64).flex_none().text_size(10.5).text_color(KIND_COLOR[r.kind] ?? t.dim).child(r.kind)))
            .child(this.label(t, r))
            .child(div().flex_1().min_w(0).truncate().text_right().text_size(11).text_color(t.dim).child(r.hint ?? ""));
        })))
      .child(this.preview(t, mono))
      .child(h_flex().h(22).flex_none().px(12).gap(14).items_center().text_size(10.5).text_color(t.dim).border_t(1).border_color(t.border).bg(t.chrome)
        .child("↑↓ select").child("Enter open").child("Tab switch mode").child("Esc close"));
  }
}
