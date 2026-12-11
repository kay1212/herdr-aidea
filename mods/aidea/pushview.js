import { div } from "gpui-kit";
import { v_flex, h_flex, Scrollbar, v_virtual_list } from "gpui-base";
import { openOverlay, closeOverlay, notify, shared, settings, theme } from "herdr";
import { readPushSnapshot, push, syncBranch } from "./gitpush.js";
import { formatDate, PUSH_LIST_MAX } from "./git.js";
import { button, failureLines, gitRunner, netRunner, isDir } from "./gitactions.js";
import { answersDelete } from "./tree.js";

const LIST_ID = "aidea-push-rows";
const MORE_KEY = "more";

const token = () => `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
const plural = (n, word) => `${n} ${word}${n === 1 ? "" : "s"}`;
const thrown = (error) => ({ command: null, result: { code: -1, stdout: "", stderr: String(error?.message ?? error) } });

// Exit code -1 from git push itself means it timed out or could not be waited on, so the remote may already hold the commits.
const pushFailureLines = (failure) => (failure.command?.[0] === "push" && failure.result?.code === -1
  ? [...failureLines(failure), "The push may have gone through. Fetch to check."]
  : failureLines(failure));

export class PushView {
  init(p, cx) {
    this.p = p;
    this.run = gitRunner(p.root);
    this.net = netRunner(p.root);
    this.isDir = isDir(p.root);
    this.phase = "loading";
    this.snapshot = null;
    this.notes = [];
    this.output = null;
    this.reason = null;
    this.failure = null;
    this.lines = [];
    this.mono = false;
    this.plain = 0;
    this.rejection = null;
    this.pending = null;
    this.from = null;
    // A window does not take the keyboard when it opens.
    this.handle = cx.focus_handle();
    this.handle.focus();
    cx.timer.after(120, () => this.handle.focus());
    cx.spawn(async (cx) => {
      let snapshot;
      try {
        snapshot = await readPushSnapshot(this.run, { branch: p.branch });
      } catch (error) {
        snapshot = { kind: "failed", failed: thrown(error) };
      }
      this.settle(snapshot, null);
      cx.notify();
    });
  }

  close() {
    closeOverlay(this.p.overlay);
  }

  busy() {
    return this.phase === "pushing" || this.phase === "syncing";
  }

  target() {
    const { remote, name } = this.snapshot.target;
    return `${remote}/${name}`;
  }

  countText() {
    const { commits, more } = this.snapshot;
    return more ? `${PUSH_LIST_MAX}+ commits` : plural(commits.length, "commit");
  }

  // With `mono`, every line after the first `plain` ones is git's own output and is drawn in the editor font.
  show(lines, mono = false, plain = 0) {
    this.phase = "message";
    this.lines = lines;
    this.mono = mono;
    this.plain = plain;
  }

  settle(snapshot, note) {
    this.output = null;
    if (snapshot.kind === "ready") {
      this.snapshot = snapshot;
      this.phase = "ready";
      this.notes = note ? [note] : [];
    } else if (snapshot.kind === "unsupported") {
      this.phase = "unsupported";
      this.reason = snapshot.reason;
    } else if (snapshot.kind === "gone") {
      this.show([`${this.p.branch} no longer exists.`]);
    } else {
      this.phase = "failed";
      this.failure = snapshot.failed;
    }
  }

  changedNote() {
    return `${this.p.branch} changed since this window was opened. Review the commits and push again.`;
  }

  // ---- pushing ----

  startPush(cx, force) {
    const back = this.phase;
    if (back !== "ready" && back !== "rejected") return;
    const snapshot = this.snapshot;
    this.from = back;
    this.phase = "pushing";
    this.notes = [];
    this.output = null;
    cx.spawn(async (cx) => {
      let res;
      try {
        res = await push(this.net, this.run, snapshot, { force });
      } catch (error) {
        res = { outcome: "failed", failed: thrown(error) };
      }
      try {
        this.pushed(res, snapshot, force);
      } catch (error) {
        this.show(failureLines(thrown(error)), true);
      }
      cx.notify();
    });
  }

  pushed(res, snapshot, force) {
    const { branch } = snapshot;
    const { remote, name } = snapshot.target;
    if (res.outcome === "pushed") {
      if (res.upstreamFailed) {
        this.show(["Pushed, but the upstream was not set.", ...failureLines(res.upstreamFailed)], true, 1);
        return;
      }
      const title = res.flag === "=" ? "Everything is up to date"
        : force ? `Force-pushed ${branch} to ${remote}/${name}`
          : `Pushed ${this.countText()} to ${remote}/${name}`;
      notify({ title, level: "success" });
      this.close();
    } else if (res.outcome === "changed") {
      this.settle(res.snapshot, this.changedNote());
    } else if (res.outcome === "rejected") {
      if (res.isNew) {
        this.show([`${remote} already has a branch named ${name} with commits that are not in ${branch}. Fetch, look at it, then push again.`]);
      } else {
        this.phase = "rejected";
        this.rejection = res.reason;
      }
    } else if (res.outcome === "stale") {
      this.show(["The remote changed since it was last fetched. Fetch, look at what changed, then force push again."]);
    } else {
      this.phase = "ready";
      this.output = pushFailureLines(res.failed ?? thrown("Push failed."));
    }
  }

  forceState() {
    if (this.phase === "rejected" && this.rejection === "fetch first") {
      return { disabled: true, reason: "Fetch first to see what changed on the remote." };
    }
    return this.snapshot.state.force;
  }

  forcePush() {
    if (this.phase !== "ready" && this.phase !== "rejected") return;
    if (this.forceState().disabled) return;
    const snapshot = this.snapshot;
    const { remote, name } = snapshot.target;
    const id = token();
    this.pending = { token: id, snapshot };
    openOverlay({
      mod: "aidea", kind: "dialog", frame: "none", width: 420, height: 200,
      props: {
        view: "confirm", token: id, yes: "Force Push", wrap: true,
        title: `Force push to ${remote}/${name}?`,
        detail: `Commits on the remote that are not in ${snapshot.branch} will be dropped.`,
      },
    });
  }

  takeAnswer(cx) {
    const pending = this.pending;
    if (!answersDelete(pending, shared("aidea.confirm"), Date.now())) return;
    this.pending = null;
    // The answer was given for the commits on screen then; if the window has moved on since, it no longer applies.
    if (this.snapshot !== pending.snapshot || (this.phase !== "ready" && this.phase !== "rejected")) return;
    if (this.forceState().disabled) return;
    this.startPush(cx, true);
    cx.spawn(async (cx) => {
      await cx.sleep(1);
      this.handle.focus();
      cx.notify();
    });
  }

  // ---- merge or rebase after a rejection ----

  startSync(cx, how) {
    if (this.phase !== "rejected") return;
    const snapshot = this.snapshot;
    this.phase = "syncing";
    cx.spawn(async (cx) => {
      try {
        const res = await syncBranch(this.net, this.run, snapshot, how, this.isDir);
        await this.synced(res, snapshot);
      } catch (error) {
        this.show(failureLines(thrown(error)), true);
      }
      cx.notify();
    });
  }

  async synced(res, snapshot) {
    const { branch } = snapshot;
    const { remote, name } = snapshot.target;
    const outcome = res.outcome;
    if (outcome === "updated") {
      this.settle(res.snapshot, `Updated from ${remote}/${name}. Review the commits, then push.`);
    } else if (outcome === "changed") {
      this.settle(await readPushSnapshot(this.run, { branch }), this.changedNote());
    } else if (outcome === "not-current") {
      this.show([`${branch} is not checked out. Check it out, update it, then push again.`]);
    } else if (outcome === "in-progress") {
      this.show(["Finish the operation in progress first."]);
    } else if (outcome === "conflicts" || outcome === "stopped") {
      this.show(["The update stopped. Finish it in agita, then push again."]);
    } else if (outcome === "blocked") {
      this.show([res.kind === "untracked"
        ? "Untracked files are in the way. Move them, update the branch in agita, then push again."
        : "You have uncommitted changes. Update the branch in agita (it can stash them), then push again."]);
    } else if (outcome === "moved") {
      this.show(["The repository changed during the update. Check agita, then push again."]);
    } else if (outcome === "unmapped") {
      const short = (snapshot.tracking ?? "").replace(/^refs\/remotes\//, "");
      this.show([`Fetch did not update ${short}. This repository's fetch settings do not cover it; update it from the terminal.`]);
    } else {
      this.show(failureLines(res.failed ?? thrown(`Update ended with ${outcome}.`)), true);
    }
  }

  // ---- keys ----

  onKey(e, cx) {
    if (e.keystroke !== "escape") return;
    if (!this.busy()) this.close();
    cx.stop_propagation();
    cx.notify();
  }

  // ---- drawing ----

  render(cx) {
    this.takeAnswer(cx);
    const t = theme();
    const s = settings();
    const rejected = this.phase === "rejected" || this.phase === "syncing" || (this.phase === "pushing" && this.from === "rejected");
    const withList = !rejected && (this.phase === "ready" || this.phase === "pushing");
    const label = rejected ? "Push Rejected" : "Push Commits";

    // Everything below the title bar stops the press, so only the title bar drags the window.
    const title = h_flex().h(36).flex_none().px(12).gap(8).items_center().border_b(1).border_color(t.border).bg(t.chrome)
      .child(div().min_w(0).truncate().font_semibold().child(label))
      .child(div().flex_1())
      .when(Boolean(withList), (el) => el.child(div().flex_none().text_color(t.dim).child(this.countText())));

    const body = v_flex().flex_1().min_h(0).min_w(0)
      .on_mouse_down("left", (_e, cx) => {
        this.handle.focus();
        cx.stop_propagation();
      });

    const content = withList ? this.renderReady(body, t, s)
      : rejected ? this.renderRejected(body, t)
        : this.renderNotice(body, t, s);

    return v_flex().id("aidea-push").key_context("HerdrAideaPush").track_focus(this.handle).size_full().min_h(0).overflow_hidden()
      .rounded(10).border_1().border_color(t.border).bg(t.background).text_color(t.foreground).text_size(12)
      .on_key_down((e, cx) => this.onKey(e, cx))
      .child(title)
      .child(content);
  }

  tool(t, id, label, onClick, opts = {}) {
    return button(t, `aidea-push-${id}`, label, onClick, opts).border_1().border_color(t.border);
  }

  footer(t, status, buttons) {
    return h_flex().h(44).flex_none().px(12).gap(8).items_center().border_t(1).border_color(t.border)
      .when(Boolean(status), (el) => el.child(div().flex_none().text_color(t.muted).child(status)))
      .child(div().flex_1())
      .children(buttons);
  }

  renderNotice(body, t, s) {
    const lines = this.phase === "loading" ? ["Loading…"]
      : this.phase === "unsupported" ? [this.reason]
        : this.phase === "failed" ? failureLines(this.failure)
          : this.lines;
    const monoFrom = this.phase === "failed" ? 0 : this.phase === "message" && this.mono ? this.plain : lines.length;
    const closable = this.phase !== "loading";
    const unsupported = this.phase === "unsupported";
    return body
      .child(v_flex().id("aidea-push-notice").flex_1().min_h(0).p(16).gap(6).overflow_y_scroll()
        .children(lines.map((line, i) => div().text_color(i === 0 ? t.foreground : t.muted)
          .when(i >= monoFrom, (el) => el.font_family(s.font_family)).child(line))))
      .child(this.footer(t, null, [
        ...(closable ? [this.tool(t, "close", "Close", () => this.close())] : []),
        ...(unsupported ? [
          this.tool(t, "force", "Force Push", () => {}, { disabled: true }),
          this.tool(t, "push", "Push", () => {}, { disabled: true }),
        ] : []),
      ]));
  }

  renderRejected(body, t) {
    const syncing = this.phase === "syncing";
    const busy = this.busy();
    const force = this.forceState();
    return body
      .child(v_flex().flex_1().min_h(0).p(16).gap(6)
        .child(div().text_color(t.foreground).child("Remote changes need to be merged before pushing."))
        .child(div().text_color(t.muted).child("Merge or rebase to keep them, then push again.")))
      .child(this.footer(t, busy ? (syncing ? "Updating…" : "Pushing…") : null, [
        this.tool(t, "merge", "Merge", (cx) => this.startSync(cx, "merge"), { disabled: busy }),
        this.tool(t, "rebase", "Rebase", (cx) => this.startSync(cx, "rebase"), { disabled: busy }),
        this.tool(t, "force", "Force Push", () => this.forcePush(), { disabled: busy || force.disabled, tooltip: force.reason }),
        this.tool(t, "cancel", "Cancel", () => this.close(), { disabled: busy }),
      ]));
  }

  renderReady(body, t, s) {
    const snapshot = this.snapshot;
    const pushing = this.phase === "pushing";
    const { branch, target, state, commits, more } = snapshot;
    const size = s.font_size ?? 12;
    const height = Math.ceil(size * 1.8);
    const count = commits.length + (more ? 1 : 0);
    const keyOf = (n) => (n < commits.length ? commits[n].hash : MORE_KEY);

    const head = v_flex().flex_none().px(12).py(8).gap(4).border_b(1).border_color(t.border)
      .child(h_flex().gap(8).items_center()
        .child(div().min_w(0).truncate().child(`${branch} → ${target.remote} : ${target.name}`))
        .when(snapshot.isNew, (el) => el.child(div().flex_none().px(5).rounded(4).text_size(10).text_color(t.accent)
          .border_1().border_color(t.accent).child("New"))))
      .children(this.notes.map((line) => div().text_color(t.foreground).child(line)))
      .when(Boolean(state.line), (el) => el.child(div().text_color(t.muted).child(state.line)))
      .when(snapshot.separatePush, (el) => el.child(div().text_color(t.muted)
        .child("The push URL differs from the fetch URL. This list is based on the last fetch.")));

    // Rows are drawn inside the list's layout pass, where registering a handler or creating state throws.
    const rowEl = (n) => {
      if (n >= commits.length) {
        return h_flex().w_full().h(height).flex_none().px(12).items_center().text_color(t.dim).child("More commits are not shown.");
      }
      const c = commits[n];
      return h_flex().w_full().h(height).flex_none().px(12).gap(12).items_center()
        .child(div().flex_none().text_color(t.dim).child(c.hash.slice(0, 7)))
        .child(div().flex_1().min_w(0).truncate().child(c.subject ?? ""))
        .child(div().w(120).flex_none().truncate().text_color(t.muted).child(c.author ?? ""))
        .child(div().flex_none().text_color(t.dim).child(formatDate(c.time)));
    };

    const list = div().id("aidea-push-list").flex_1().min_h(0).relative().font_family(s.font_family).text_size(size)
      .on_mouse_down("left", (_e, cx) => {
        this.handle.focus();
        cx.stop_propagation();
      })
      .child(v_virtual_list(LIST_ID, count, height, keyOf,
        (range) => Array.from({ length: range.end - range.start }, (_, i) => rowEl(range.start + i)))
        .size_full())
      .child(Scrollbar.vertical(LIST_ID).absolute().inset_0());

    const output = this.output;
    const notice = !output ? null : v_flex().id("aidea-push-output").max_h(140).flex_none().px(12).py(8).gap(2).overflow_y_scroll()
      .border_t(1).border_color(t.border).bg(t.raised).font_family(s.font_family)
      .children(output.map((line) => div().text_color(t.foreground).child(line)));

    const force = this.forceState();
    return body
      .child(head)
      .child(list)
      .when(Boolean(notice), (el) => el.child(notice))
      .child(this.footer(t, pushing ? "Pushing…" : null, [
        this.tool(t, "cancel", "Cancel", () => this.close(), { disabled: pushing }),
        this.tool(t, "force", "Force Push", () => this.forcePush(), { disabled: pushing || force.disabled, tooltip: force.reason }),
        this.tool(t, "push", "Push", (cx) => this.startPush(cx, false),
          { disabled: pushing || state.push.disabled, tooltip: state.push.reason, active: true }),
      ]));
  }
}
