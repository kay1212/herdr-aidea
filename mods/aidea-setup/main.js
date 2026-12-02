// A palette entry can only open a mod by name, so this one hands over to aidea's "setup" view, which edits the layout.
import { View, div } from "gpui-kit";
import { props, openOverlay, closeOverlay, checking } from "herdr";

export default class AideaOpen extends View {
  init() {
    if (checking()) return;
    const self = props()?.overlay;
    openOverlay({ mod: "aidea", kind: "popup", frame: "none", width: 1, height: 1, props: { view: "setup" } });
    if (self) closeOverlay(self);
  }

  render() {
    return div();
  }
}
