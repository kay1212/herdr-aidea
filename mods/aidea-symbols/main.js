// A key in keys.json can only open a mod by name, so this one hands over to aidea's search dialog in "symbols" mode.
import { View, div } from "gpui-kit";
import { props, openOverlay, closeOverlay, checking } from "herdr";

export default class AideaOpen extends View {
  init() {
    if (checking()) return;
    const self = props()?.overlay;
    openOverlay({ mod: "aidea", kind: "dialog", frame: "none", width: 860, height: 0.74, props: { view: "search", mode: "symbols" } });
    if (self) closeOverlay(self);
  }

  render() {
    return div();
  }
}
