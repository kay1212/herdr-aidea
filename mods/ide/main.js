import { View } from "gpui-kit";
import { props } from "herdr";
import { EditorView } from "./editor.js";
import { SearchView } from "./search.js";

export default class Ide extends View {
  init(_props, cx) {
    const p = props() ?? {};
    this.impl = p.view === "search" ? new SearchView() : new EditorView();
    this.impl.init(p, cx);
  }

  render(cx) {
    return this.impl.render(cx);
  }
}
