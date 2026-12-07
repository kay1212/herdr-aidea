import { h_flex } from "gpui-base";
import { image } from "gpui-kit";
import { run, layout, theme, props } from "herdr";
import { PANEL_ID, panelState } from "./dock.js";

const BUTTONS = {
  toggle: { elementId: "aidea-toggle-button", icon: "mods/aidea/aidea.svg", label: "aidea", panelId: PANEL_ID },
  "git-toggle": { elementId: "agita-toggle-button", icon: "mods/aidea/agita.svg", label: "agita", panelId: "aidea-git-panel" },
};

// The tab-bar button. The panel's visibility lives in the layout, so the button only reads it back.
export class ToggleView {
  init() {
    this.button = BUTTONS[props()?.role] ?? BUTTONS.toggle;
  }

  render() {
    const { elementId, icon, label, panelId } = this.button;
    const t = theme(), state = panelState(layout(), panelId);
    const on = state === "shown", missing = state === "missing";
    return h_flex().size_full().pr(6).items_center().justify_end().bg(t.chrome).border_b(1).border_color(t.border)
      .child(h_flex().id(elementId).h(26).px(8).gap(5).flex_none().items_center().rounded(6).text_size(12)
        .bg(on ? t.selected : t.chrome).text_color(on ? t.foreground : missing ? t.dim : t.muted)
        .when(missing, (el) => el.opacity(0.5))
        .when(!missing, (el) => el.cursor_pointer().hover((s) => s.bg(t.hover)))
        .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
        .on_click(() => { if (!missing) run("layout.toggle", { id: panelId }); })
        .child(image(icon).w(16).h(16).flex_none())
        .child(label));
  }
}
