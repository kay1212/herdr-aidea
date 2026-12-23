import { div } from "gpui-kit";
import { v_flex, h_flex, InputState, Input } from "gpui-base";
import { setShared, closeOverlay, theme } from "herdr";
import { cleanBranchTyping, cleanBranchName, renameError } from "./git.js";

const names = (list) => (Array.isArray(list) ? list.filter((n) => typeof n === "string") : []);

export class RenameView {
  init(p, cx) {
    this.p = p;
    this.old = typeof p.name === "string" ? p.name : "";
    this.locals = names(p.locals);
    this.remotes = names(p.remotes);
    this.hasUpstream = p.hasUpstream === true;
    this.unset = false;
    // Until the first edit the old name is on screen, and a red "already exists" for it would mean nothing.
    this.touched = false;
    this.done = false;
    this.released = false;
    // Without a focusable root, a press on the title row focuses the pane behind the window.
    this.handle = cx.focus_handle();
    this.state = InputState.new({ value: this.old });
    this.state.focus();
    this.state.set_selected_range({ start: 0, end: this.old.length });
    cx.timer.after(120, () => {
      if (!this.done) this.state.focus();
    });
    this.state.on("change", (_e, cx2) => {
      if (this.done) return;
      const value = this.state.value();
      const cleaned = cleanBranchTyping(value);
      // set_value fires change again with the cleaned text, which then passes through unchanged.
      if (cleaned !== value) {
        this.state.set_value(cleaned);
        this.state.set_selected_range({ start: cleaned.length, end: cleaned.length });
      }
      this.touched = true;
      cx2.notify();
    });
    // Enter reaches the root's key handler too, so it is handled here only.
    this.state.on("submit", () => this.confirm());
  }

  name() {
    return cleanBranchName(this.state.value());
  }

  error() {
    return renameError(this.name(), { old: this.old, locals: this.locals, remotes: this.remotes });
  }

  canConfirm() {
    return this.touched && this.error() === null;
  }

  release() {
    if (this.released) return;
    this.released = true;
    this.state.release();
  }

  finish(answer) {
    if (this.done) return;
    this.done = true;
    if (answer && typeof this.p.token === "string" && this.p.token !== "") setShared("aidea.rename", answer);
    this.release();
    closeOverlay(this.p.overlay);
  }

  confirm() {
    if (this.done || !this.canConfirm()) return;
    this.finish({ token: this.p.token, name: this.name(), unset: this.hasUpstream && this.unset, at: Date.now() });
  }

  cancel() {
    this.finish(null);
  }

  // Herdr closes the window without asking on a layout switch; no answer is written then.
  close() {
    this.done = true;
    this.release();
  }

  // A press on the window's own chrome must not leave the keyboard with whatever is behind it.
  keepFocus(cx) {
    if (this.done) return;
    this.state.focus();
    cx.timer.after(60, () => {
      if (!this.done) this.state.focus();
    });
  }

  render(cx) {
    // The overlay may render once more after the text state was released.
    if (this.done) return div();
    const t = theme();
    const error = this.touched ? this.error() : null;
    const ok = this.canConfirm();
    const button = (id, label, bg, fg, onClick) => h_flex().id(id).h(32).px(14).items_center().rounded(8).bg(bg).text_color(fg).cursor_pointer()
      .hover((s) => s.opacity(0.88)).on_click(onClick).child(label);
    const title = h_flex().flex_none().items_center().gap(8).px(18).pt(18).pb(6)
      .child(div().flex_1().min_w(0).truncate().whitespace_nowrap().text_size(15).font_semibold().text_color(t.foreground).child(`Rename Branch ${this.old}`))
      .child(div().flex_none().text_size(11).text_color(t.dim).child("Esc"));
    const box = div().flex_none().w(14).h(14).rounded(3).border_1().border_color(this.unset ? t.accent : t.border)
      .bg(this.unset ? t.accent : t.background).text_size(10).text_color(t.background)
      .child(h_flex().size_full().items_center().justify_center().child(this.unset ? "✓" : ""));
    const checkbox = h_flex().id("aidea-rename-unset").flex_none().gap(8).items_center().cursor_pointer()
      .on_click((_e, cx2) => {
        this.unset = !this.unset;
        this.keepFocus(cx2);
        cx2.notify();
      })
      .child(box)
      .child(div().text_color(t.foreground).child("Unset upstream branch"));
    const body = v_flex().flex_1().min_h(0).px(18).pt(6).pb(18).gap(8)
      .on_mouse_down("left", (_e, cx2) => {
        this.keepFocus(cx2);
        cx2.stop_propagation();
      })
      .child(h_flex().flex_none().gap(10).items_center()
        .child(div().flex_none().text_color(t.muted).child("Branch Name:"))
        .child(h_flex().flex_1().min_w(0).h(28).px(8).items_center().rounded(4).border_1().border_color(error ? t.blocked : t.border).bg(t.background)
          .child(Input.new(this.state).flex_1().h_full().text_color(t.foreground))))
      .child(div().flex_none().h(16).min_w(0).truncate().whitespace_nowrap().text_size(12).text_color(t.blocked).child(error ?? ""))
      .when(this.hasUpstream, (el) => el.child(checkbox))
      .child(div().flex_1().min_h(0))
      .child(h_flex().flex_none().justify_end().gap(8).text_size(12)
        .child(button("aidea-rename-no", "Cancel", t.raised, t.foreground, () => this.cancel()))
        .child(button("aidea-rename-yes", "Rename", t.solid, t.solid_foreground, () => this.confirm())
          .when(!ok, (el) => el.opacity(0.4).cursor_default())));
    return v_flex().id("aidea-rename").track_focus(this.handle).size_full().min_h(0).overflow_hidden().rounded(10).border_1().border_color(t.border)
      .bg(t.popover).text_size(13)
      // Not stopped: Herdr drags the window by a press that reaches it.
      .on_mouse_down("left", (_e, cx2) => this.keepFocus(cx2))
      .on_key_down((e, cx2) => {
        if (e.keystroke !== "escape") return;
        this.cancel();
        cx2.stop_propagation();
      })
      .child(title)
      .child(body);
  }
}
