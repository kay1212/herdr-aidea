import { div } from "gpui-kit";
import { v_flex, h_flex } from "gpui-base";
import { setShared, closeOverlay, theme } from "herdr";
import { clip } from "./git.js";

const MODES = [
  { mode: "soft", key: "s", name: "Soft", text: "Files won't change, differences will be staged for commit." },
  { mode: "mixed", key: "m", name: "Mixed", text: "Files won't change, differences won't be staged." },
  { mode: "hard", key: "h", name: "Hard", text: "Files will be reverted to the state of the selected commit. Warning: any local changes will be lost." },
  { mode: "keep", key: "k", name: "Keep", text: "Files will be reverted to the state of the selected commit, but local changes will be kept intact." },
];

export class ResetView {
  init(p, cx) {
    this.p = p;
    this.at = Math.max(0, MODES.findIndex((m) => m.mode === p.mode));
    this.handle = cx.focus_handle();
    this.handle.focus();
    cx.timer.after(120, () => this.handle.focus());
  }

  cancel() {
    closeOverlay(this.p.overlay);
  }

  confirm() {
    if (typeof this.p.token === "string" && this.p.token !== "") {
      setShared("aidea.reset", { token: this.p.token, mode: MODES[this.at].mode, at: Date.now() });
    }
    closeOverlay(this.p.overlay);
  }

  render(cx) {
    const t = theme();
    const p = this.p;
    const target = p.branch ?? `HEAD (${String(p.head ?? "").slice(0, 7)})`;
    const line = `${target} -> ${String(p.hash ?? "").slice(0, 7)} "${clip(String(p.subject ?? ""), 40)}" by ${p.author ?? ""}`;
    const button = (id, label, bg, fg, onClick) => h_flex().id(id).h(32).px(14).items_center().rounded(8).bg(bg).text_color(fg).cursor_pointer()
      .hover((s) => s.opacity(0.88)).on_click(onClick).child(label);
    const option = (m, i) => v_flex().id(`aidea-reset-${m.mode}`).px(10).py(6).gap(2).rounded(8).cursor_pointer()
      .when(i === this.at, (el) => el.bg(t.selected))
      .when(i !== this.at, (el) => el.hover((s) => s.bg(t.hover)))
      .on_click((_e, cx) => {
        this.at = i;
        this.handle.focus();
        cx.notify();
      })
      .child(div().font_semibold().text_color(t.foreground).child(m.name))
      .child(div().text_size(12).text_color(t.muted).child(m.text));
    // Everything below the title row stops the press, so only the title row drags the window.
    const title = h_flex().flex_none().items_center().gap(8).px(18).pt(18).pb(6)
      .child(div().flex_1().min_w(0).truncate().whitespace_nowrap().text_size(15).font_semibold().text_color(t.foreground).child("Git Reset"))
      .child(div().flex_none().text_size(11).text_color(t.dim).child("Esc"));
    const body = v_flex().flex_1().min_h(0).px(18).pt(6).pb(18).gap(12)
      .on_mouse_down("left", (_e, cx) => {
        this.handle.focus();
        cx.stop_propagation();
      })
      .child(div().min_w(0).truncate().whitespace_nowrap().text_color(t.foreground).child(line))
      .child(div().text_color(t.muted).child("This will reset the current branch head to the selected commit, and update the working tree and the index according to the selected mode:"))
      .child(v_flex().flex_1().min_h(0).overflow_hidden().gap(4).children(MODES.map(option)))
      .child(h_flex().flex_none().justify_end().gap(8).text_size(12)
        .child(button("aidea-reset-no", "Cancel", t.raised, t.foreground, () => this.cancel()))
        .child(button("aidea-reset-yes", "Reset", t.solid, t.solid_foreground, () => this.confirm())));
    return v_flex().id("aidea-reset").track_focus(this.handle).size_full().min_h(0).overflow_hidden().rounded(10).border_1().border_color(t.border)
      .bg(t.popover).text_size(13)
      .on_key_down((e, cx) => {
        const k = e.keystroke;
        const hit = MODES.findIndex((m) => m.key === k);
        if (k === "enter") this.confirm();
        else if (k === "escape") this.cancel();
        else if (k === "down") this.at = (this.at + 1) % MODES.length;
        else if (k === "up") this.at = (this.at + MODES.length - 1) % MODES.length;
        else if (hit >= 0) this.at = hit;
        else return;
        cx.stop_propagation();
        cx.notify();
      })
      .child(title)
      .child(body);
  }
}
