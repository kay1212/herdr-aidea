import { div } from "gpui-kit";
import { exec, run, layout, layouts, shared, notify, closeOverlay, checking } from "herdr";
import { SHIPPED, planSetup, landed, pickCloneName, setCommand, setFailure, depthOf } from "./setup.js";

const WAIT_MS = 1000, STEP_MS = 50, WRITE_TIMEOUT_MS = 5000;

const sentence = (text) => {
  const trimmed = String(text ?? "").trim().replace(/[.\s]+$/, "");
  return trimmed ? `${trimmed}. ` : "";
};

const gaps = (missing) => [
  missing.button ? "No place for the aidea button: use ⌥⌘E." : "",
  missing.gitButton ? "No place for the agita button: use ⌥⌘G." : "",
  missing.git ? "No place for agita." : "",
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
    const started = { target: null };
    try {
      await this.addTo(cx, started);
    } catch (e) {
      let target = started.target;
      if (target === null) {
        try { target = shared("layout"); } catch {}
      }
      notify({ title: target === null ? "Could not change this layout" : `Could not change "${target}"`, body: `${sentence(e?.message ?? e)}See RECIPE.md to add aidea by hand.`, level: "error" });
    }
  }

  // run() hands the tree over in the same tick, so no layout switch can slip in. Only a tree past the host's
  // nesting limit goes through the CLI, which takes it as a string but starts a process first.
  async write(tree, target) {
    try {
      run("layout.set", { layout: tree });
      return null;
    } catch (e) {
      const message = String(e?.message ?? e);
      if (!/nest/i.test(message)) return { failure: message };
    }
    if (shared("layout") !== target) return { moved: true };
    let result;
    try {
      result = await exec("herdr-app", setCommand(tree), { timeout: WRITE_TIMEOUT_MS });
    } catch (e) {
      return { failure: `This layout is nested too deeply (${depthOf({ layout: tree })} levels) for a direct write and herdr-app could not be run (${e?.message ?? e})` };
    }
    const failure = setFailure(result);
    return failure === null ? null : { failure };
  }

  async addTo(cx, started) {
    let target = shared("layout"), origin = null;
    started.target = target;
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
      started.target = copy;
      plan = planSetup(layout());
    }
    const refused = await this.write(plan.tree, target);
    if (refused?.moved) return this.report("moved", target);
    if (refused) return this.report("failed", target, refused.failure);
    // The person may switch layouts while this waits; the name check keeps a different layout from passing for this one.
    const written = await this.settle(cx, () => (shared("layout") !== target ? "moved" : landed(layout(), plan.added) ? "ok" : null));
    if (written !== "ok") return this.report(written, target);
    const where = origin ? `"${target}" (a copy of "${origin}")` : `"${target}"`;
    const body = gaps(plan.missing);
    const { gitSplit, ...rest } = plan.added;
    const onlyRepaired = gitSplit && !Object.values(rest).some(Boolean);
    const title = onlyRepaired ? `agita can now be resized in ${where}` : `aidea added to ${where}`;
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
