import { View } from "gpui-kit";
import { props } from "herdr";
import { EditorView } from "./editor.js";
import { SearchView } from "./search.js";
import { ToggleView } from "./toggle.js";

export default class Aidea extends View {
  init(_props, cx) {
    const p = props() ?? {};
    this.impl = p.role === "toggle" ? new ToggleView() : p.view === "search" ? new SearchView() : new EditorView();
    this.impl.init(p, cx);
  }

  render(cx) {
    return this.impl.render(cx);
  }
}
