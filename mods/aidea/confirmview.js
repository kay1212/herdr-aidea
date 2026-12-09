import { div } from "gpui-kit";
import { v_flex, h_flex } from "gpui-base";
import { setShared, closeOverlay, theme } from "herdr";

export class ConfirmView {
  init(p, cx) {
    this.p = p;
    this.handle = cx.focus_handle();
    this.handle.focus();
    cx.timer.after(120, () => this.handle.focus());
  }

  cancel() {
    closeOverlay(this.p.overlay);
  }

  confirm() {
    if (typeof this.p.token === "string" && this.p.token !== "") {
      setShared("aidea.confirm", { token: this.p.token, at: Date.now() });
    }
    closeOverlay(this.p.overlay);
  }

  render(cx) {
    const t = theme();
    const p = this.p;
    const button = (id, label, bg, fg, onClick) => h_flex().id(id).h(32).px(14).items_center().rounded(8).bg(bg).text_color(fg).cursor_pointer()
      .hover((s) => s.opacity(0.88)).on_click(onClick).child(label);
    return v_flex().id("aidea-confirm").track_focus(this.handle).size_full().min_h(0).overflow_hidden().rounded(10).border_1().border_color(t.border)
      .bg(t.popover).p(18).gap(12).text_size(13)
      .on_key_down((e, cx) => {
        const k = e.keystroke;
        if (k === "enter") this.confirm();
        else if (k === "escape") this.cancel();
        else return;
        cx.stop_propagation();
      })
      .child(h_flex().items_center().gap(8)
        .child(div().flex_1().min_w(0).truncate().whitespace_nowrap().text_size(15).font_semibold().text_color(t.foreground).child(p.title ?? "Are you sure?"))
        .child(div().flex_none().text_size(11).text_color(t.dim).child("Esc")))
      .child(div().flex_1().min_h(0).min_w(0).when(!p.wrap, (el) => el.truncate().whitespace_nowrap()).text_color(t.muted).child(p.detail ?? ""))
      .child(h_flex().justify_end().gap(8).text_size(12)
        .child(button("aidea-confirm-no", "Cancel", t.raised, t.foreground, () => this.cancel()))
        .child(button("aidea-confirm-yes", p.yes ?? "Confirm", t.solid, t.solid_foreground, () => this.confirm())));
  }
}
