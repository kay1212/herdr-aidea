import { div } from "gpui-kit";
import { v_flex, h_flex, Input } from "gpui-base";
import { exec, settings } from "herdr";
import { checkoutPlan, newBranchPlan, aheadArgs, fetchArgs, blockedBy } from "./git.js";
import { runPlan, smartCheckout, keepChanges, rollBack } from "./gitflow.js";
import { menuPosition } from "./tree.js";

const OP_TIMEOUT = 60000;
const FETCH_TIMEOUT = 120000;
const MENU_WIDTH = 260;
const ITEM_HEIGHT = 24;
const MENU_PADDING = 8;

const short = (hash) => hash.slice(0, 7);
const commandText = (args) => `git ${args.join(" ")}`;

// gitflow.js needs a runner that never throws: a rejected exec (cannot start, timeout) becomes exit code -1.
// LC_ALL=C keeps git's messages in English, which blockedBy reads.
export function gitRunner(root, { env = [], timeout = OP_TIMEOUT } = {}) {
  return async (args, opts = {}) => {
    try {
      return await exec("env", ["LC_ALL=C", ...env, "git", ...args], { cwd: root, timeout: opts.timeout ?? timeout });
    } catch (e) {
      return { code: -1, stdout: "", stderr: String(e?.message ?? e) };
    }
  };
}

export function where(head) {
  if (!head) return "an unknown position";
  if (head.kind === "branch") return head.branch;
  if (head.kind === "detached") return `detached HEAD at ${short(head.hash)}`;
  return head.branch ? `${head.branch} (no commits yet)` : "a branch with no commits yet";
}

export function button(t, id, label, onClick, { disabled = false, active = false } = {}) {
  return div().id(id).px(7).h(20).flex_none().rounded(4).text_size(11).whitespace_nowrap()
    .text_color(disabled ? t.dim : active ? t.accent : t.muted)
    .when(disabled, (el) => el.opacity(0.5))
    .when(!disabled, (el) => el.cursor_pointer().hover((s) => s.bg(t.hover).text_color(t.foreground)))
    .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
    .on_click((_e, cx) => {
      if (disabled) return;
      onClick(cx);
      cx.notify();
    })
    .child(h_flex().h_full().items_center().child(label));
}

function outputLines(command, result) {
  const lines = [`$ ${commandText(command)}`];
  for (const stream of [result.stderr, result.stdout]) {
    const text = (stream ?? "").replace(/\s+$/, "");
    if (text) lines.push(...text.split("\n"));
  }
  if (lines.length === 1) lines.push(`(exit code ${result.code}, no output)`);
  return lines;
}

const failureLines = (failure) => outputLines(failure.command, failure.result);

const backupLines = (backup) => [
  `Your changes are backed up in ${backup.ref} (${backup.hash}).`,
  `Recover them with: git stash apply ${backup.hash}`,
];

const notice = (tone, title, lines = [], actions = []) => ({ tone, title, lines, actions, closable: tone !== "conflict" });

// A pending conflict choice blocks everything else: its message must stay until Keep Changes or Roll Back is picked.
export const blocked = (view, repo) => Boolean(view.busy || repo?.smart);

function begin(view, repo, label, cx) {
  view.busy = { root: repo.root, label };
  repo.notice = null;
  repo.status = null;
  cx.notify();
}

// Hidden, the panel must not run git; showing it again refreshes on its own.
// Not forced: the log reloads only if a tip moved, so a Fetch or a refused checkout keeps the scroll position.
function finish(view, repo, cx) {
  view.busy = null;
  if (view.visible()) view.refresh(cx, repo);
  cx.notify();
}

// Whatever happens inside, the lock taken by begin() is released, or every operation would stay disabled for good.
async function guarded(view, repo, cx, body) {
  try {
    await body();
  } catch (e) {
    repo.notice = crashNotice(view, repo, e);
  } finally {
    finish(view, repo, cx);
  }
}

function crashNotice(view, repo, e) {
  const lines = [`Internal error: ${String(e?.message ?? e)}`];
  const pending = repo.smart;
  if (!pending) {
    lines.push("If Smart Checkout made a backup, git for-each-ref refs/aidea/smart-checkout lists it.");
    return notice("error", "The operation stopped unexpectedly. Check the repository before trying again.", lines);
  }
  // The conflict choice is still open: its buttons and the backup's ref and hash must stay on screen.
  const conflict = conflictNotice(view, repo, pending.plan, pending.res);
  return { ...conflict, lines: [...lines, ...conflict.lines] };
}

// The action already ran, so its buttons must not come back; the backup's ref and hash still have to be on screen.
function actedNotice(action, backup, e) {
  return notice("error", `${action} ran, but its result could not be shown. Check the repository.`,
    [`Internal error: ${String(e?.message ?? e)}`, ...backupLines(backup)]);
}

// ---- context menu ---------------------------------------------------

export function openGitMenu(view, event) {
  const target = view.menuTarget;
  view.menuTarget = null;
  if (!target || !view.repo || !event.local_position) return;
  const zoom = settings().zoom ?? 1;
  view.menu = { target, root: view.repo.root, x: event.local_position.x / zoom, y: event.local_position.y / zoom };
  view.handle.focus();
}

export function closeGitMenu(view) {
  if (!view.menu) return false;
  view.menu = null;
  return true;
}

function currentRef(repo, ref) {
  return repo.refs.find((r) => r.name === ref.name) ?? null;
}

export function menuItems(view, repo, target) {
  const busy = blocked(view, repo);
  if (target.kind === "commit") {
    return [
      { id: "revision", label: "Checkout Revision", disabled: busy },
      { id: "newBranch", label: `New Branch from ${short(target.hash)}…`, disabled: busy },
    ];
  }
  const ref = currentRef(repo, target.ref);
  const plan = ref ? checkoutPlan(ref, { refs: repo.refs, remotes: repo.remotes }) : { disabled: true };
  return [
    { id: "checkout", label: "Checkout", disabled: busy || Boolean(plan.disabled) },
    { id: "newBranch", label: `New Branch from '${target.ref.short}'…`, disabled: busy || !ref },
  ];
}

export function renderGitMenu(view, t) {
  const menu = view.menu;
  const repo = view.repo;
  if (!menu || !repo || repo.root !== menu.root) return null;
  const items = menuItems(view, repo, menu.target);
  const size = { width: MENU_WIDTH + 2, height: MENU_PADDING + items.length * ITEM_HEIGHT + 2 };
  const pos = menuPosition({ x: menu.x, y: menu.y }, size, view.rootSize ?? size);
  const stop = (_e, cx) => cx.stop_propagation();
  return div().id("aidea-git-menu").absolute().left(pos.x).top(pos.y).w(size.width).h(pos.height)
    .rounded(6).border_1().border_color(t.border).bg(t.popover).overflow_hidden()
    .on_mouse_down("left", stop)
    .on_mouse_down("right", stop)
    .on_mouse_down_out((_e, cx) => { closeGitMenu(view); cx.notify(); })
    .child(v_flex().id("aidea-git-menu-list").size_full().py(4).text_size(12)
      .children(items.map((item) => h_flex().id(`aidea-gm-${item.id}`).h(ITEM_HEIGHT).px(12).items_center().flex_none()
        .text_color(item.disabled ? t.dim : t.foreground)
        .when(!item.disabled, (el) => el.hover((s) => s.bg(t.hover)))
        .on_click((_e, cx) => {
          if (item.disabled) return;
          chooseMenuItem(view, repo, item, menu.target, cx);
          cx.notify();
        })
        .child(div().truncate().child(item.label)))));
}

export function chooseMenuItem(view, repo, item, target, cx) {
  closeGitMenu(view);
  act(view, repo, item.id, target, cx);
}

function act(view, repo, id, target, cx) {
  if (id === "newBranch") {
    openBranchBar(view, repo, target);
    return;
  }
  if (id === "revision") {
    cx.spawn(async (cx) => checkout(view, cx, repo, { kind: "commit", hash: target.hash }, short(target.hash)));
    return;
  }
  const ref = currentRef(repo, target.ref);
  if (ref) cx.spawn(async (cx) => checkout(view, cx, repo, ref, ref.short));
}

// ---- new branch input -----------------------------------------------

function openBranchBar(view, repo, target) {
  const start = target.kind === "commit" ? target.hash : target.ref.name;
  const from = target.kind === "commit" ? short(target.hash) : `'${target.ref.short}'`;
  view.bar = { root: repo.root, start, from };
  view.nameInput.set_value("");
  view.nameInput.focus();
}

export function closeBranchBar(view) {
  if (!view.bar) return false;
  view.bar = null;
  view.handle.focus();
  return true;
}

export function submitBranchName(view, cx) {
  const bar = view.bar;
  const repo = view.repo;
  if (!bar || !repo || repo.root !== bar.root || blocked(view, repo)) return;
  const name = view.nameInput.value();
  const plan = newBranchPlan(name, bar.start);
  if (plan.disabled) return;
  closeBranchBar(view);
  begin(view, repo, commandText(plan.steps[0]), cx);
  cx.spawn(async (cx) => guarded(view, repo, cx, () => runSteps(view, cx, repo, plan, name.trim())));
}

export function renderBranchBar(view, t) {
  const bar = view.bar;
  if (!bar || view.repo?.root !== bar.root) return null;
  return h_flex().flex_none().px(10).py(5).gap(8).items_center().border_b(1).border_color(t.border).bg(t.surface).text_size(11).text_color(t.muted)
    .child(`New branch from ${bar.from}`)
    .child(h_flex().h(24).w(320).flex_none().px(8).items_center().rounded(4).border_1().border_color(t.input ?? t.border).bg(t.background)
      .child(Input.new(view.nameInput).flex_1().h_full().text_size(12).text_color(t.foreground)))
    .child(div().text_color(t.dim).child("Enter to create and switch · Esc to cancel"));
}

// ---- running operations ---------------------------------------------

async function checkout(view, cx, repo, target, label) {
  if (blocked(view, repo)) return;
  const first = checkoutPlan(target, { refs: repo.refs, remotes: repo.remotes });
  if (first.disabled) return;
  const aheadQuery = first.needsAhead ? aheadArgs(first.needsAhead.remoteRef, first.needsAhead.localRef) : null;
  begin(view, repo, commandText(aheadQuery ?? first.steps[0]), cx);
  await guarded(view, repo, cx, async () => {
    let plan = first;
    if (aheadQuery) {
      const counted = await gitRunner(repo.root)(aheadQuery);
      const text = counted.stdout.trim();
      if (counted.code !== 0 || !/^\d+$/.test(text)) {
        repo.notice = notice("error", `Could not compare ${label} with the local branch.`, outputLines(aheadQuery, counted));
        return;
      }
      plan = checkoutPlan(target, { refs: repo.refs, remotes: repo.remotes, ahead: Number(text) });
      if (plan.disabled) return;
      view.busy.label = commandText(plan.steps[0]);
      cx.notify();
    }
    await runSteps(view, cx, repo, plan, label);
  });
}

// The caller has already claimed the busy slot with begin() and releases it through guarded().
async function runSteps(view, cx, repo, plan, label) {
  const result = await runPlan(gitRunner(repo.root), plan);
  if (result.ok) {
    repo.status = plan.note;
  } else if (result.failedAt === 0 && blockedBy(result.result.stderr) === "tracked") {
    repo.notice = notice("error", `Checkout blocked by local changes. On ${where(result.head)}.`, outputLines(result.command, result.result), [
      { id: "smart", label: "Smart Checkout", run: (cx) => cx.spawn(async (cx) => smart(view, cx, repo, plan, label)) },
      { id: "dont", label: "Don't Checkout", run: () => { repo.notice = null; } },
    ]);
  } else if (result.switched) {
    repo.notice = notice("error", `Switched to ${where(result.head)}, but the next step failed.`, outputLines(result.command, result.result));
  } else {
    repo.notice = notice("error", `Failed. On ${where(result.head)}.`, outputLines(result.command, result.result));
  }
}

function token() {
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

const createdBranch = (plan) => {
  const at = plan.steps[0].indexOf("-c");
  return at === -1 ? null : plan.steps[0][at + 1];
};

const remoteOf = (plan) => (plan.steps[1] ? plan.steps[1][plan.steps[1].length - 1].replace(/^refs\/remotes\//, "") : null);

function indexOnlyLines(res) {
  if (!res.indexOnly.length) return [];
  const storeFailed = res.cleanupFailed?.command[1] === "store";
  const lines = [`Staged versions differed from the working tree in: ${res.indexOnly.join(", ")}.`];
  if (res.storedAs) lines.push(`The state before the switch is saved in the stash list as ${res.storedAs}.`);
  else if (!storeFailed) lines.push(`The state before the switch is saved in the stash list (commit ${res.backup.hash}).`);
  return lines;
}

function cleanupLines(res) {
  const lines = [];
  if (res.cleanupFailed) lines.push("Cleaning up the backup failed:", ...failureLines(res.cleanupFailed));
  if (res.backup?.kept) lines.push(...backupLines(res.backup));
  return lines;
}

async function smart(view, cx, repo, plan, label) {
  if (blocked(view, repo)) return;
  begin(view, repo, `Smart Checkout to ${label}`, cx);
  await guarded(view, repo, cx, () => smartOutcome(view, repo, plan, label));
}

async function smartOutcome(view, repo, plan, label) {
  const res = await smartCheckout(gitRunner(repo.root), plan, { target: label, token: token() });
  const here = where(res.head);
  switch (res.outcome) {
    case "done": {
      repo.status = `Smart Checkout: on ${here} with your changes`;
      const lines = [...indexOnlyLines(res), ...cleanupLines(res)];
      if (lines.length) repo.notice = notice("info", `Switched to ${here} with your changes.`, lines);
      break;
    }
    case "switched-update-failed":
      repo.notice = notice("error", `Switched to ${here} with your changes, but updating it to ${remoteOf(plan)} failed.`,
        [...failureLines(res.failed), ...indexOnlyLines(res), ...cleanupLines(res)]);
      break;
    case "conflicts":
      repo.smart = { res, label, plan };
      repo.notice = conflictNotice(view, repo, plan, res);
      break;
    case "nothing-to-carry":
      repo.notice = notice("info", `Smart Checkout found no changes to carry. On ${here}.`);
      break;
    case "not-switched":
      repo.notice = notice("error", notSwitchedTitle(res, here), notSwitchedLines(res));
      break;
    default: {
      const lines = [...(res.failed ? failureLines(res.failed) : [])];
      if (res.restoreFailed) lines.push("Restoring the staged state failed:", ...failureLines(res.restoreFailed));
      if (res.backup?.kept) lines.push(...backupLines(res.backup));
      repo.notice = notice("error", `Smart Checkout stopped before switching. On ${here}.`, lines);
    }
  }
}

// "As before" only when gitflow compared the repo with the backup and found them equal.
function notSwitchedTitle(res, here) {
  if (res.state === "interrupted") return `Smart Checkout's switch did not finish. On ${here}; files may be partly switched. Nothing was restored.`;
  if (res.headMoved) return `HEAD moved while Smart Checkout was running: now on ${here}. Nothing was restored.`;
  if (res.restoreFailed) return `Smart Checkout could not switch, and restoring the staged state failed. On ${here}.`;
  if (res.state === "unchanged") return `Smart Checkout could not switch. On ${here}, with your changes and staged state as before.`;
  if (res.state === "changed") return `Smart Checkout could not switch. On ${here}, but your files or staged state no longer match the backup.`;
  return `Smart Checkout could not switch. On ${here}. Could not check that your changes are as before.`;
}

function notSwitchedLines(res) {
  const lines = [...failureLines(res.failed)];
  if (res.restoreFailed) lines.push("Restoring the staged state failed:", ...failureLines(res.restoreFailed));
  if (res.checkFailed) lines.push("Comparing the repository with the backup failed:", ...failureLines(res.checkFailed));
  return [...lines, ...cleanupLines(res)];
}

function conflictNotice(view, repo, plan, res) {
  const here = where(res.head);
  const lines = [];
  const remote = remoteOf(plan);
  if (remote) lines.push(`${here} was not updated to ${remote} yet.`);
  if (res.conflicts.length) lines.push("Conflicting files:", ...res.conflicts.map((name) => `  ${name}`));
  else lines.push("Could not list the conflicting files:", ...(res.failed ? failureLines(res.failed) : []));
  lines.push(`Your changes from before the switch are backed up in ${res.backup.ref} (${res.backup.hash}).`);
  lines.push(`Roll Back returns to ${where(res.origin)} and discards anything changed after the switch.`);
  return notice("conflict", `Switched to ${here}. Your changes conflict with it.`, lines, [
    { id: "keep", label: "Keep Changes", run: (cx) => cx.spawn(async (cx) => keep(view, cx, repo)) },
    { id: "rollback", label: "Roll Back", run: (cx) => cx.spawn(async (cx) => roll(view, cx, repo)) },
  ]);
}

async function keep(view, cx, repo) {
  const pending = repo.smart;
  if (!pending || view.busy) return;
  const { res, label } = pending;
  begin(view, repo, "Keep Changes", cx);
  await guarded(view, repo, cx, async () => {
    const r = await keepChanges(gitRunner(repo.root), res.backup, { target: label });
    // The choice has been acted on: left open, a failure below would bring both buttons back for a second run.
    repo.smart = null;
    try {
      if (r.ok) {
        const entry = r.storedAs ?? `the entry for commit ${res.backup.hash}`;
        const lines = [`Run git stash drop on it once the conflicts are resolved.`];
        if (!r.refRemoved) lines.push(`The backup ref ${r.ref} could not be removed:`, ...failureLines(r.failed));
        repo.notice = notice("info", `On ${where(r.head)}. Your changes from before the switch are saved in the stash list as ${entry}.`, lines);
      } else {
        repo.notice = notice("error", `Saving your changes to the stash list failed. On ${where(r.head)}.`,
          [...failureLines(r.failed), ...backupLines(res.backup)]);
      }
    } catch (e) {
      repo.notice = actedNotice("Keep Changes", res.backup, e);
    }
  });
}

async function roll(view, cx, repo) {
  const pending = repo.smart;
  if (!pending || view.busy) return;
  const { res, plan } = pending;
  begin(view, repo, "Roll Back", cx);
  await guarded(view, repo, cx, async () => {
    const r = await rollBack(gitRunner(repo.root), res.backup, res.origin);
    // The choice has been acted on: a second Roll Back would reset whatever was edited since.
    repo.smart = null;
    try {
      if (r.ok) {
        const here = where(r.head);
        const created = createdBranch(plan);
        const lines = created ? [`The branch ${created} that Smart Checkout created is still there; delete it if you do not need it.`] : [];
        repo.status = `Rolled back to ${here}`;
        if (!r.backupRemoved) {
          repo.notice = notice("info", `Rolled back to ${here}, but the backup ref could not be removed.`,
            [...lines, ...failureLines(r.cleanupFailed), ...backupLines(res.backup)]);
        } else if (created) {
          repo.notice = notice("info", `Rolled back to ${here}.`, lines);
        }
      } else {
        repo.notice = notice("error", `Roll Back stopped at step ${r.failedAt + 1} of 4. On ${where(r.head)}.`,
          [...outputLines(r.command, r.result), ...backupLines(res.backup)]);
      }
    } catch (e) {
      repo.notice = actedNotice("Roll Back", res.backup, e);
    }
  });
}

export function fetchAll(view, cx) {
  const repo = view.repo;
  if (!repo || blocked(view, repo)) return;
  const args = fetchArgs();
  // Taken before spawning, as submitBranchName does, so no other action can claim the lock in between.
  begin(view, repo, commandText(args), cx);
  cx.spawn(async (cx) => guarded(view, repo, cx, async () => {
    // No terminal can answer a credential prompt; without this git would wait until the timeout.
    const run = gitRunner(repo.root, { env: ["GIT_TERMINAL_PROMPT=0"], timeout: FETCH_TIMEOUT });
    const r = await run(args);
    if (r.code === 0) repo.status = "Fetched all remotes";
    else repo.notice = notice("error", "Fetch failed.", outputLines(args, r));
  }));
}

// ---- message area ---------------------------------------------------

export function closeNotice(repo) {
  repo.notice = null;
}

export function noticeButtons(view, repo) {
  const n = repo?.notice;
  if (!n) return [];
  const disabled = Boolean(view.busy);
  const buttons = n.actions.map((a) => ({ id: a.id, label: a.label, disabled, active: true, run: (cx) => a.run(cx) }));
  if (n.closable) buttons.push({ id: "close", label: "✕", alias: "Close", disabled: false, active: false, run: () => closeNotice(repo) });
  return buttons;
}

export function renderNotice(view, t, mono) {
  const repo = view.repo;
  const n = repo?.notice;
  if (!n) return null;
  return v_flex().flex_none().px(10).py(6).gap(4).border_b(1).border_color(t.border).bg(t.surface).text_size(11)
    .child(h_flex().gap(6).items_center()
      .child(div().flex_1().min_w(0).text_color(n.tone === "info" ? t.foreground : t.blocked).child(n.title))
      .children(noticeButtons(view, repo).map((b) => button(t, `aidea-git-n-${b.id}`, b.label, b.run, { disabled: b.disabled, active: b.active }))))
    .when(n.lines.length > 0, (el) => el.child(v_flex().id("aidea-git-notice-body").max_h(140).overflow_y_scrollbar()
      .font_family(mono).text_color(t.muted)
      .children(n.lines.map((line) => div().child(line || " ")))));
}
