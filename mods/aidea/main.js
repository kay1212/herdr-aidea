import { View } from "gpui-kit";
import { props } from "herdr";
import { EditorView } from "./editor.js";
import { SearchView } from "./search.js";
import { ToggleView } from "./toggle.js";
import { SetupView } from "./setupview.js";
import { ConfirmView } from "./confirmview.js";
import { ResetView } from "./resetview.js";
import { MessageView } from "./messageview.js";
import { GitView } from "./gitview.js";
import { MergeView } from "./mergeview.js";
import { PushView } from "./pushview.js";
import { RenameView } from "./renameview.js";

export default class Aidea extends View {
  init(_props, cx) {
    const p = props() ?? {};
    this.impl = p.role === "toggle" || p.role === "git-toggle" ? new ToggleView() : p.role === "git" ? new GitView() : p.view === "search" ? new SearchView() : p.view === "setup" ? new SetupView() : p.view === "confirm" ? new ConfirmView() : p.view === "reset" ? new ResetView() : p.view === "message" ? new MessageView() : p.view === "merge" ? new MergeView() : p.view === "push" ? new PushView() : p.view === "rename" ? new RenameView() : new EditorView();
    this.impl.init(p, cx);
  }

  render(cx) {
    return this.impl.render(cx);
  }

  // Only the rename window is told: the other views' close() is their own Close button, which closes the overlay.
  async close() {
    if (this.impl instanceof RenameView) this.impl.close();
  }
}
