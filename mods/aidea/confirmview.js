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
    const lines = Array.isArray(p.lines) ? p.lines.map(String) : [];
    // Only the newer callers send several lines in detail; the older ones keep the exact look they always had.
    const multiline = (lines.length > 0 || Boolean(p.window)) && typeof p.detail === "string" && p.detail.includes("\n");
    const button = (id, label, bg, fg, onClick) => h_flex().id(id).h(32).px(14).items_center().rounded(8).bg(bg).text_color(fg).cursor_pointer()
      .hover((s) => s.opacity(0.88)).on_click(onClick).child(label);
    const title = h_flex().items_center().gap(8)
      .child(div().flex_1().min_w(0).truncate().whitespace_nowrap().text_size(15).font_semibold().text_color(t.foreground).child(p.title ?? "Are you sure?"))
      .child(div().flex_none().text_size(11).text_color(t.dim).child("Esc"));
    // With lines below it, a flex_1 detail would split the height with them.
    const detail = div().min_w(0).when(lines.length > 0, (el) => el.flex_none()).when(lines.length === 0, (el) => el.flex_1().min_h(0))
      .when(!p.wrap, (el) => el.truncate().whitespace_nowrap()).text_color(t.muted)
      .when(!multiline, (el) => el.child(p.detail ?? ""))
      .when(multiline, (el) => el.children(p.detail.split("\n").map((line) => div().child(line || " "))));
    const list = v_flex().id("aidea-confirm-lines").flex_1().min_h(0).min_w(0).overflow_y_scrollbar().text_color(t.foreground)
      .children(lines.map((line) => div().flex_none().min_w(0).truncate().whitespace_nowrap().child(line || " ")));
    const buttons = h_flex().justify_end().gap(8).text_size(12)
      .child(button("aidea-confirm-no", "Cancel", t.raised, t.foreground, () => this.cancel()))
      .child(button("aidea-confirm-yes", p.yes ?? "Confirm", t.solid, t.solid_foreground, () => this.confirm()));
    const root = v_flex().id("aidea-confirm").track_focus(this.handle).size_full().min_h(0).overflow_hidden().rounded(10).border_1().border_color(t.border)
      .bg(t.popover).text_size(13)
      .on_key_down((e, cx) => {
        const k = e.keystroke;
        // A window takes focus when it opens, maybe while Enter is being typed elsewhere; its answer needs a click.
        if (k === "enter" && !p.window) this.confirm();
        else if (k === "escape") this.cancel();
        else return;
        cx.stop_propagation();
      });
    if (!p.window) {
      return root.p(18).gap(12)
        .child(title)
        .child(detail)
        .when(lines.length > 0, (el) => el.child(list))
        .child(buttons);
    }
    // Everything below the title row stops the press, so only the title row drags the window.
    const body = v_flex().flex_1().min_h(0).px(18).pt(6).pb(18).gap(12)
      .on_mouse_down("left", (_e, cx) => {
        this.handle.focus();
        cx.stop_propagation();
      })
      .child(detail)
      .when(lines.length > 0, (el) => el.child(list))
      .child(buttons);
    return root
      .child(title.flex_none().px(18).pt(18).pb(6))
      .child(body);
  }
}
