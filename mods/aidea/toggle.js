import { h_flex } from "gpui-base";
import { image } from "gpui-kit";
import { run, layout, theme } from "herdr";
import { PANEL_ID, panelState, buttonLook } from "./dock.js";

const BUTTONS = {
  toggle: { elementId: "aidea-toggle-button", icon: "mods/aidea/aidea.svg", label: "aidea", panelId: PANEL_ID },
  "git-toggle": { elementId: "agita-toggle-button", icon: "mods/aidea/agita.svg", label: "agita", panelId: "aidea-git-panel" },
};

// The tab-bar button. The panel's visibility lives in the layout, so the button only reads it back.
export class ToggleView {
  init(p) {
    this.button = BUTTONS[p?.role] ?? BUTTONS.toggle;
  }

  render() {
    const { elementId, icon, label, panelId } = this.button;
    const t = theme(), tree = layout(), state = panelState(tree, panelId), look = buttonLook(tree);
    const on = state === "shown", missing = state === "missing";
    const button = h_flex().id(elementId).h(look.h).px(look.px).gap(look.gap).flex_none().items_center().rounded(look.rounded).text_size(look.text)
      .bg(on ? t.selected : t.chrome).text_color(on ? t.foreground : missing ? t.dim : t.muted)
      .when(missing, (el) => el.opacity(0.5))
      .when(!missing, (el) => el.cursor_pointer().hover((s) => s.bg(t.hover)))
      .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
      .on_click(() => { if (!missing) run("layout.toggle", { id: panelId }); })
      .child(image(icon).w(look.icon).h(look.icon).flex_none())
      .child(label);
    const bar = h_flex().size_full().pr(6).justify_end().bg(t.chrome);
    return look.strip
      ? bar.items_end().child(h_flex().h(look.strip).items_center().child(button))
      : bar.items_center().border_b(1).border_color(t.border).child(button);
  }
}
