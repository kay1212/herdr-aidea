import { div } from "gpui-kit";
import { exec, run, layout, layouts, shared, notify, closeOverlay, checking } from "herdr";
import { SHIPPED, planSetup, landed, pickCloneName, setCommand, setFailure, depthOf } from "./setup.js";

const WAIT_MS = 1000, STEP_MS = 50, WRITE_TIMEOUT_MS = 10000;

const sentence = (text) => `${String(text).trim().replace(/[.\s]+$/, "")}. `;

const gaps = (missing) => [
  missing.button ? "No place for the button: use ⌥⌘E." : "",
  missing.git ? "No place for the git panel." : "",
].filter(Boolean).join(" ") || undefined;

export class SetupView {
  init(p, cx) {
    // `herdr-app check` loads every view; it must not edit the person's layout.
    if (checking()) return;
    cx.spawn(async (cx) => {
      try {
        await this.add(cx);
      } finally {
        if (p.overlay) closeOverlay(p.overlay);
      }
    });
  }

  // Commands apply after run() returns and report nothing back, so every step is confirmed by reading again.
  async settle(cx, test) {
    for (let waited = 0; waited < WAIT_MS; waited += STEP_MS) {
      await cx.sleep(STEP_MS);
      const result = test();
      if (result) return result;
    }
    return "failed";
  }

  async add(cx) {
    try {
      await this.addTo(cx);
    } catch (e) {
      let target = "this layout";
      try { target = `"${shared("layout")}"`; } catch {}
      notify({ title: `Could not change ${target}`, body: `${sentence(e?.message ?? e)}See RECIPE.md to add aidea by hand.`, level: "error" });
    }
  }

  // The CLI takes the layout as a string, which sidesteps the host's nesting limit on command arguments.
  async write(tree) {
    let result;
    try {
      result = await exec("herdr-app", setCommand(tree), { timeout: WRITE_TIMEOUT_MS });
    } catch {
      return this.writeInProcess(tree);
    }
    return setFailure(result);
  }

  writeInProcess(tree) {
    try {
      run("layout.set", { layout: tree });
      return null;
    } catch (e) {
      const message = String(e?.message ?? e);
      if (/nest/i.test(message)) {
        return `This layout is nested too deeply (${depthOf({ layout: tree })} levels) to write without herdr-app, and herdr-app was not found`;
      }
      return message;
    }
  }

  async addTo(cx) {
    let target = shared("layout"), origin = null;
    let plan = planSetup(layout());
    // Checked before `changed`: a layout with no place for the panel also plans no change.
    if (plan.missing.panel) return notify({ title: "This layout has no place to dock aidea", body: "Nothing was changed.", level: "warning" });
    if (!plan.changed) {
      return notify({ title: `aidea is already in "${target}"`, body: gaps(plan.missing), level: "info" });
    }
    if (SHIPPED.includes(target)) {
      const copy = pickCloneName(target, layouts());
      run("layout.clone", { name: target, as: copy });
      const shown = await this.settle(cx, () => {
        const now = shared("layout");
        return now === copy ? "ok" : now !== target ? "moved" : null;
      });
      if (shown !== "ok") return this.report(shown, target);
      origin = target;
      target = copy;
      plan = planSetup(layout());
    }
    const refused = await this.write(plan.tree);
    if (refused) return this.report("failed", target, refused);
    // The person may switch layouts while this waits; the name check keeps a different layout from passing for this one.
    const written = await this.settle(cx, () => (shared("layout") !== target ? "moved" : landed(layout(), plan.added) ? "ok" : null));
    if (written !== "ok") return this.report(written, target);
    const where = origin ? `"${target}" (a copy of "${origin}")` : `"${target}"`;
    const body = gaps(plan.missing);
    const { gitSplit, ...rest } = plan.added;
    const onlyRepaired = gitSplit && !Object.values(rest).some(Boolean);
    const title = onlyRepaired ? `aidea git panel can now be resized in ${where}` : `aidea added to ${where}`;
    return notify({ title, body, level: body ? "warning" : "success" });
  }

  report(outcome, target, reason) {
    if (outcome === "moved") {
      return notify({ title: `The layout changed while aidea was being added to "${target}"`, body: "Run the command again there.", level: "warning" });
    }
    return notify({ title: `Could not change "${target}"`, body: `${reason ? sentence(reason) : ""}See RECIPE.md to add aidea by hand.`, level: "error" });
  }

  render() {
    return div();
  }
}
