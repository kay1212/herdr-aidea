import { div } from "gpui-kit";
import { v_flex, h_flex, TextareaState, Textarea } from "gpui-base";
import { setShared, closeOverlay, theme } from "herdr";
import { cleanMessage, utf8Length, MESSAGE_LIMIT } from "./git.js";

export class MessageView {
  init(p, cx) {
    this.p = p;
    const initial = typeof p.message === "string" ? p.message : "";
    this.state = TextareaState.new({ value: initial });
    this.state.set_soft_wrap(true);
    // Without a focusable root, a press on the title row focuses the pane behind the window.
    this.handle = cx.focus_handle();
    this.state.focus();
    this.state.set_selected_range({ start: 0, end: 0 });
    cx.timer.after(120, () => this.state.focus());
    this.current = initial;
    this.previous = initial;
    this.done = false;
    this.state.on("change", (_e, cx2) => {
      this.previous = this.current;
      this.current = this.state.value();
      cx2.notify();
    });
    // Cmd+Enter inserts a newline before `submit` fires, so the text typed before it is the answer.
    this.state.on("submit", (e) => {
      if (e && e.secondary === true) this.confirm(this.previous);
    });
  }

  tooLong(value) {
    return utf8Length(value, MESSAGE_LIMIT + 1) > MESSAGE_LIMIT;
  }

  canConfirm(value) {
    return cleanMessage(value) !== "" && !this.tooLong(value);
  }

  finish(message) {
    if (this.done) return;
    this.done = true;
    if (typeof this.p.token === "string" && this.p.token !== "") {
      setShared("aidea.message", { token: this.p.token, message, at: Date.now() });
    }
    this.state.release();
    closeOverlay(this.p.overlay);
  }

  confirm(value) {
    if (this.canConfirm(value)) this.finish(value);
  }

  cancel() {
    this.finish(null);
  }

  // A press on the window's own chrome must not leave the keyboard with whatever is behind it.
  keepFocus(cx) {
    this.state.focus();
    cx.timer.after(60, () => {
      if (!this.done) this.state.focus();
    });
  }

  render(cx) {
    // The overlay may render once more after finish() released the text state.
    if (this.done) return div();
    const t = theme();
    const p = this.p;
    const ok = this.canConfirm(this.current);
    const button = (id, label, bg, fg, onClick) => h_flex().id(id).h(32).px(14).items_center().rounded(8).bg(bg).text_color(fg).cursor_pointer()
      .hover((s) => s.opacity(0.88)).on_click(onClick).child(label);
    const title = h_flex().flex_none().items_center().gap(8).px(18).pt(18).pb(6)
      .child(div().flex_1().min_w(0).truncate().whitespace_nowrap().text_size(15).font_semibold().text_color(t.foreground).child(String(p.title ?? "")))
      .child(div().flex_none().text_size(11).text_color(t.dim).child("Esc"));
    // The Textarea, not the root, takes the focus: a click in the text area must keep the keyboard there.
    const body = v_flex().flex_1().min_h(0).px(18).pt(6).pb(18).gap(10)
      .on_mouse_down("left", (_e, cx2) => {
        this.keepFocus(cx2);
        cx2.stop_propagation();
      })
      .child(div().flex_none().min_w(0).truncate().whitespace_nowrap().text_color(t.muted).child(String(p.label ?? "")))
      .child(Textarea.new(this.state).flex_1().min_h(0).text_color(t.foreground))
      .when(this.tooLong(this.current), (el) => el.child(div().flex_none().text_size(12).text_color(t.blocked).child("The message is longer than 256 KB.")))
      .child(h_flex().flex_none().justify_end().gap(8).text_size(12)
        .child(button("aidea-message-no", "Cancel", t.raised, t.foreground, () => this.cancel()))
        .child(button("aidea-message-yes", "OK", t.solid, t.solid_foreground, () => this.confirm(this.current))
          .when(!ok, (el) => el.opacity(0.4).cursor_default())));
    return v_flex().id("aidea-message").track_focus(this.handle).size_full().min_h(0).overflow_hidden().rounded(10).border_1().border_color(t.border)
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
