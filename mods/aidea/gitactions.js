import { div } from "gpui-kit";
import { v_flex, h_flex, Input } from "gpui-base";
import { exec, settings, readTextFile, openOverlay } from "herdr";
import {
  checkoutPlan, newBranchPlan, aheadArgs, fetchArgs, blockedBy, applyArgs, mergeArgs, commitMenuState, mergeMenuState,
  progressArgs, progressState, parseUnmerged, mergeAvailability, syncMenuState, menuWidth, rebaseProgress, rebaseTitle,
  REBASE_FILES, gitPathArgs, mergeOidArgs, rebaseArgs, splitRemote, refsArgs, parseRefs,
} from "./git.js";
import {
  runPlan, smartCheckout, keepChanges, rollBack, applyChange, applyWithChangesSaved, restoreChanges, finishRestore, keepSide,
  continueOp, endOp, readBackups, settleApplying, stashBackup, onBranch, readUpstream, fetchBranch, updateOther,
} from "./gitflow.js";
import { menuPosition } from "./tree.js";
import { openFile } from "./lib.js";

const OP_TIMEOUT = 60000;
const FETCH_TIMEOUT = 120000;
const ITEM_HEIGHT = 24;
const MENU_PADDING = 8;
const READ_TIMEOUT = 10000;
const ANCESTRY_CACHE_MAX = 500;

const short = (hash) => hash.slice(0, 7);
const commandText = (args) => `git ${args.join(" ")}`;

// gitflow.js needs a runner that never throws: a rejected exec (cannot start, timeout) becomes exit code -1.
// LC_ALL=C keeps git's messages in English, which blockedBy reads.
// A flow can ask for extra variables per call (GIT_EDITOR=true for --continue) without a runner of its own.
export function gitRunner(root, { env = [], timeout = OP_TIMEOUT } = {}) {
  return async (args, opts = {}) => {
    try {
      return await exec("env", ["LC_ALL=C", ...env, ...(opts.env ?? []), "git", ...args], { cwd: root, timeout: opts.timeout ?? timeout });
    } catch (e) {
      return { code: -1, stdout: "", stderr: String(e?.message ?? e) };
    }
  };
}

export const netRunner = (root) => gitRunner(root, { env: ["GIT_TERMINAL_PROMPT=0"], timeout: FETCH_TIMEOUT });

// A throw, not false, when the answer is unknown: the flows must not take "cannot tell" for "no such directory".
export const isDir = (root) => async (path) => {
  const r = await exec("test", ["-d", path], { cwd: root, timeout: READ_TIMEOUT });
  if (r.code === 0) return true;
  if (r.code === 1) return false;
  throw new Error(`test -d ${path} exited with code ${r.code}`);
};

export function where(head) {
  if (!head) return "an unknown position";
  if (head.kind === "branch") return head.branch;
  if (head.kind === "detached") return `detached HEAD at ${short(head.hash)}`;
  return head.branch ? `${head.branch} (no commits yet)` : "a branch with no commits yet";
}

export function button(t, id, label, onClick, { disabled = false, active = false, tooltip = null } = {}) {
  return div().id(id).px(7).h(20).flex_none().rounded(4).text_size(11).whitespace_nowrap()
    .text_color(disabled ? t.dim : active ? t.accent : t.muted)
    .when(disabled, (el) => el.opacity(0.5))
    .when(!disabled, (el) => el.cursor_pointer().hover((s) => s.bg(t.hover).text_color(t.foreground)))
    .when(Boolean(tooltip), (el) => el.tooltip(tooltip))
    .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
    .on_click((_e, cx) => {
      if (disabled) return;
      onClick(cx);
      cx.notify();
    })
    .child(h_flex().h_full().items_center().child(label));
}

function outputLines(command, result) {
  const lines = command ? [`$ ${commandText(command)}`] : [];
  for (const stream of [result.stderr, result.stdout]) {
    const text = (stream ?? "").replace(/\s+$/, "");
    if (text) lines.push(...text.split("\n"));
  }
  if (lines.length === (command ? 1 : 0)) lines.push(`(exit code ${result.code}, no output)`);
  return lines;
}

export const failureLines = (failure) => outputLines(failure.command, failure.result ?? {});

const backupLines = (backup) => [
  `Your changes are backed up in ${backup.ref} (${backup.hash}).`,
  `Recover them with: git stash apply ${backup.hash}`,
];

const notice = (tone, title, lines = [], actions = []) => ({ tone, title, lines, actions, closable: tone !== "conflict" });

// A pending conflict choice blocks everything else: its message must stay until Keep Changes or Roll Back is picked.
export const blocked = (view, repo) => Boolean(view.busy || repo?.smart);

// A backup in applying/ or restoring/ is as unfinished as a merge: switching branches would bury it.
export const inProgress = (repo) => Boolean(repo?.progress) || ["applying", "restoring"].includes(repo?.backup?.phase);

const locked = (view, repo) => blocked(view, repo) || inProgress(repo);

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
    // Read before the lock goes, or the buttons of the step that just ran would be live for a moment.
    if (view.visible()) {
      try {
        applyState(repo, await loadState(repo.root));
      } catch {}
    }
    finish(view, repo, cx);
  }
}

function crashNotice(view, repo, e) {
  const lines = [`Internal error: ${String(e?.message ?? e)}`];
  const pending = repo.smart;
  if (!pending) {
    lines.push("If Smart Checkout made a backup, git for-each-ref refs/aidea/smart-checkout lists it.");
    lines.push("Backups of cherry-pick, revert and merge are listed by git for-each-ref refs/aidea/apply.");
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

export function openGitMenu(view, event, cx) {
  const target = view.menuTarget;
  view.menuTarget = null;
  if (!target || !view.repo || !event.local_position) return;
  const zoom = settings().zoom ?? 1;
  const menu = { target, root: view.repo.root, x: event.local_position.x / zoom, y: event.local_position.y / zoom };
  view.menu = menu;
  view.handle.focus();
  if (target.kind === "commit") queryAncestry(view, view.repo, target.hash, cx, menu);
}

const ancestryKey = (repo, hash) => `${repo.head.hash}:${hash}`;

// undefined while the answer is still on its way.
export const ancestryOf = (repo, hash) => (repo.head?.hash ? repo.ancestry[ancestryKey(repo, hash)] : undefined);

// The menu is only redrawn for the menu that asked: a later one, or none, must not be disturbed by a late answer.
export function queryAncestry(view, repo, hash, cx, menu = null) {
  if (!repo.head?.hash) return;
  const key = ancestryKey(repo, hash);
  if (key in repo.ancestry || repo.ancestryPending.has(key)) return;
  repo.ancestryPending.add(key);
  // The hash the key was made from, not the name HEAD, which may point elsewhere by the time git runs.
  const args = ["merge-base", "--is-ancestor", hash, repo.head.hash];
  cx.spawn(async (cx) => {
    const r = await gitRunner(repo.root)(args, { timeout: READ_TIMEOUT });
    repo.ancestryPending.delete(key);
    if (Object.keys(repo.ancestry).length >= ANCESTRY_CACHE_MAX) repo.ancestry = {};
    // Anything but "is an ancestor" leaves Cherry-Pick on: git then says what is wrong, or skips an applied commit itself.
    repo.ancestry[key] = r.code === 0;
    if (menu && view.menu === menu) cx.notify();
  });
}

export function closeGitMenu(view) {
  if (!view.menu) return false;
  view.menu = null;
  return true;
}

function currentRef(repo, ref) {
  return repo.refs.find((r) => r.name === ref.name) ?? null;
}

const BUSY_REASON = "Another operation is running";
const PROGRESS_REASON = "Finish the operation in progress first";

function mergeReason(state, ref, repo, busy) {
  if (busy) return BUSY_REASON;
  if (inProgress(repo)) return PROGRESS_REASON;
  if (repo.head?.kind !== "branch") return "Merging needs a checked-out branch";
  return state.disabled && ref.current ? "This is the current branch" : null;
}

export function menuItems(view, repo, target) {
  const busy = blocked(view, repo);
  const stopped = busy || inProgress(repo);
  const why = busy ? BUSY_REASON : PROGRESS_REASON;
  if (target.kind === "commit") {
    const commit = repo.log.commits.find((c) => c.hash === target.hash) ?? { hash: target.hash, parents: [] };
    const state = commitMenuState(commit, { ancestor: ancestryOf(repo, target.hash), blocked: busy, inProgress: inProgress(repo) });
    return [
      { id: "revision", label: "Checkout Revision", disabled: stopped, reason: stopped ? why : null },
      { id: "newBranch", label: `New Branch from ${short(target.hash)}…`, disabled: stopped, reason: stopped ? why : null },
      { id: "cherryPick", label: "Cherry-Pick", disabled: state.cherryPick.disabled, reason: state.cherryPick.reason },
      { id: "revert", label: "Revert Commit", disabled: state.revert.disabled, reason: state.revert.reason },
    ];
  }
  const ref = currentRef(repo, target.ref);
  const plan = ref ? checkoutPlan(ref, { refs: repo.refs, remotes: repo.remotes }) : { disabled: true };
  const items = [
    { id: "checkout", label: "Checkout", disabled: stopped || Boolean(plan.disabled), reason: stopped ? why : null },
    { id: "newBranch", label: `New Branch from '${target.ref.short}'…`, disabled: stopped || !ref, reason: stopped ? why : null },
  ];
  if (!ref) return items;
  const merge = mergeMenuState(ref, { head: repo.head, blocked: busy, inProgress: inProgress(repo) });
  const withMerge = [...items, { id: "merge", label: merge.label, disabled: merge.disabled, reason: merge.disabled ? mergeReason(merge, ref, repo, busy) : null }];
  if (ref.kind === "tag") return withMerge;
  const sync = syncMenuState(ref, { head: repo.head, blocked: busy, inProgress: inProgress(repo), remotes: repo.remotes });
  if (ref.kind === "local") {
    return [...withMerge, { id: "update", label: "Update", ...sync.update }, { id: "push", label: "Push…", ...sync.push }];
  }
  return [...withMerge, { id: "pullMerge", ...sync.pullMerge }, { id: "pullRebase", ...sync.pullRebase }];
}

export function renderGitMenu(view, t) {
  const menu = view.menu;
  const repo = view.repo;
  if (!menu || !repo || repo.root !== menu.root) return null;
  const items = menuItems(view, repo, menu.target);
  const size = { width: menuWidth(items.map((i) => i.label)) + 2, height: MENU_PADDING + items.length * ITEM_HEIGHT + 2 };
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
        .when(item.disabled && Boolean(item.reason), (el) => el.tooltip(item.reason))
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
  if (id === "cherryPick" || id === "revert") {
    const op = id === "revert" ? "revert" : "cherry-pick";
    const request = { op, args: applyArgs(op, target.hash), label: short(target.hash) };
    cx.spawn(async (cx) => applyFlow(view, cx, repo, request));
    return;
  }
  const ref = currentRef(repo, target.ref);
  if (!ref) return;
  if (id === "update") return updateBranch(view, cx, repo, ref);
  if (id === "pullMerge" || id === "pullRebase") return pullInto(view, cx, repo, ref, id === "pullRebase" ? "rebase" : "merge");
  if (id === "push") {
    openOverlay({
      mod: "aidea", kind: "window", key: "aidea-push", width: 760, height: 0.6, frame: "none",
      props: { view: "push", root: repo.root, branch: ref.short },
    });
    return;
  }
  if (id === "merge") {
    const current = repo.head?.kind === "branch" ? repo.head.branch : null;
    const request = { op: "merge", args: mergeArgs(ref, { refs: repo.refs, current }), label: ref.short };
    cx.spawn(async (cx) => applyFlow(view, cx, repo, request));
    return;
  }
  cx.spawn(async (cx) => checkout(view, cx, repo, ref, ref.short));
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
  if (!bar || !repo || repo.root !== bar.root || locked(view, repo)) return;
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
  if (locked(view, repo)) return;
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
  if (locked(view, repo)) return;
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
    const r = await netRunner(repo.root)(args);
    if (r.code === 0) repo.status = "Fetched all remotes";
    else repo.notice = notice("error", "Fetch failed.", outputLines(args, r));
  }));
}

// ---- cherry-pick, revert and merge ----------------------------------

const OPS = {
  "cherry-pick": { noun: "Cherry-pick", gerund: "Cherry-picking" },
  revert: { noun: "Revert", gerund: "Reverting" },
  merge: { noun: "Merge", gerund: "Merging" },
  rebase: { noun: "Rebase", gerund: "Rebasing" },
};

const sequenceKinds = Object.keys(OPS);
const plural = (n, word) => `${n} ${word}${n === 1 ? "" : "s"}`;
const currentName = (repo) => (repo.head?.kind === "branch" ? repo.head.branch : where(repo.head));

const doneTitle = (req, here) => {
  if (req.op === "cherry-pick") return `Cherry-picked ${req.label} onto ${here}.`;
  if (req.op === "revert") return `Reverted ${req.label} on ${here}.`;
  if (req.op === "rebase") return `Rebased ${here} onto ${req.label}.`;
  return `Merged '${req.label}' into ${here}.`;
};

const alreadyTitle = (req, here) => (req.op === "revert"
  ? `Nothing to revert: the changes of ${req.label} are already reverted in ${here}.`
  : `Nothing to cherry-pick: the changes of ${req.label} are already in ${here}.`);

// An Update or Pull is asked for one branch; the fetch can take minutes and a retry can come much later, so HEAD may have moved.
async function runApply(view, repo, run, req, { saved }) {
  if (req.branch) {
    const on = await onBranch(run, req.branch);
    if (on.failed) {
      repo.notice = notice("error", "Update failed.", failureLines(on.failed));
      return;
    }
    if (!on.ok) {
      repo.notice = notice("error", `${req.branch} is no longer checked out. Nothing was changed.`);
      return;
    }
  }
  const dir = isDir(repo.root);
  const res = saved ? await applyWithChangesSaved(run, { ...req, token: token() }, dir) : await applyChange(run, req, dir);
  showApplied(view, repo, res, req);
}

async function applyFlow(view, cx, repo, req, { saved = false } = {}) {
  if (locked(view, repo)) return;
  begin(view, repo, commandText(req.args), cx);
  await guarded(view, repo, cx, () => runApply(view, repo, gitRunner(repo.root), req, { saved }));
}

// The lock is taken here, before the task is spawned, so no other click can claim it in between.
function startSync(view, cx, repo, label, body) {
  if (locked(view, repo)) return;
  begin(view, repo, label, cx);
  cx.spawn(async (cx) => guarded(view, repo, cx, () => body(cx)));
}

function fetchFailure(fetched) {
  if (fetched.reason === "fetch") return notice("error", "Update failed.", failureLines(fetched.failed));
  return notice("error", "Update failed.", [
    `Fetch did not update ${fetched.short}. This repository's fetch settings do not cover it; update it from the terminal.`,
  ]);
}

function updateBranch(view, cx, repo, ref) {
  startSync(view, cx, repo, `Update ${ref.short}`, async (cx) => {
    const run = gitRunner(repo.root);
    const upstream = await readUpstream(run, ref.short, ref.tracking);
    if (upstream?.failed) {
      repo.notice = notice("error", "Update failed.", failureLines(upstream.failed));
      return;
    }
    if (!upstream || upstream.local) {
      repo.notice = notice("error", "Update failed.", [`${ref.short} has no remote tracking branch.`]);
      return;
    }
    const net = netRunner(repo.root);
    if (!ref.current) {
      const res = await updateOther(net, run, { remote: upstream.remote, name: upstream.name, local: ref.short });
      if (res.outcome === "updated") repo.status = `Updated ${ref.short}`;
      else if (res.outcome === "up-to-date") repo.status = `${ref.short} is up to date`;
      else if (res.outcome === "not-fast-forward") repo.notice = notice("error", `${ref.short} cannot be fast-forwarded. Check it out and update it there.`);
      else repo.notice = notice("error", "Update failed.", failureLines(res.failed));
      return;
    }
    const fetched = await fetchBranch(net, run, upstream);
    if (!fetched.ok) {
      repo.notice = fetchFailure(fetched);
      return;
    }
    const req = { op: "merge", args: mergeOidArgs(fetched.oid, fetched.short, ref.short), label: fetched.short, branch: ref.short };
    view.busy.label = commandText(req.args);
    cx.notify();
    await runApply(view, repo, run, req, { saved: false });
  });
}

function pullInto(view, cx, repo, ref, op) {
  const split = splitRemote(ref.short, repo.remotes);
  const current = repo.head?.kind === "branch" ? repo.head.branch : null;
  if (!current || locked(view, repo)) return;
  if (!split) {
    repo.notice = notice("error", "Update failed.", [`Could not tell which remote ${ref.short} belongs to.`]);
    return;
  }
  startSync(view, cx, repo, `Pull ${ref.short}`, async (cx) => {
    const fetched = await fetchBranch(netRunner(repo.root), gitRunner(repo.root), { remote: split.remote, name: split.branch, tracking: ref.name });
    if (!fetched.ok) {
      repo.notice = fetchFailure(fetched);
      return;
    }
    const args = op === "rebase" ? rebaseArgs(fetched.oid) : mergeOidArgs(fetched.oid, fetched.short, current);
    view.busy.label = commandText(args);
    cx.notify();
    await runApply(view, repo, gitRunner(repo.root), { op, args, label: fetched.short, branch: current }, { saved: false });
  });
}

// An operation that changed nothing has no sentence to say, only the status line.
function appliedIntro(repo, res, req, here) {
  if (res.upToDate) {
    repo.status = `${here} is up to date`;
    return "";
  }
  return res.alreadyApplied ? alreadyTitle(req, here) : doneTitle(req, here);
}

function showApplied(view, repo, res, req) {
  const here = where(res.head);
  const op = OPS[req.op];
  switch (res.outcome) {
    case "done":
      if (res.upToDate) repo.status = `${here} is up to date`;
      else repo.notice = notice("info", doneTitle(req, here));
      break;
    case "already-applied":
      repo.notice = notice("info", alreadyTitle(req, here));
      break;
    case "conflicts":
      repo.status = `${op.noun} stopped on conflicts`;
      break;
    case "waiting":
      repo.status = `${op.noun} stopped${res.conflicts?.length ? " on conflicts" : ""}; your changes are put back when it ends`;
      if (!res.conflicts?.length && res.failed) repo.notice = notice("error", `${op.noun} stopped.`, failureLines(res.failed));
      break;
    case "stopped":
      repo.status = "Rebase stopped";
      repo.notice = notice("error", "Rebase stopped.", failureLines(res.failed));
      break;
    case "blocked":
      repo.notice = blockedNotice(view, repo, res, req);
      break;
    case "done-restored":
    case "restore-conflicts":
    case "saved":
    case "uncertain":
      showRestored(repo, res, appliedIntro(repo, res, req, here));
      break;
    case "not-clean":
      if (res.applied) {
        showRestored(repo, res, appliedIntro(repo, res, req, here));
      } else {
        repo.notice = notice("error", `${op.noun} did not start: another operation is in progress or files are still in conflict. On ${here}.`,
          cleanupLines({ ...res, backup: res.backup && { ...res.backup, kept: true } }));
      }
      break;
    default: {
      const saved = res.backup ? [`Your changes from before ${req.op} are saved in ${res.backup.ref}.`] : [];
      const lines = [...(res.failed ? failureLines(res.failed) : []), ...(res.backup ? backupLines(res.backup) : [])];
      repo.notice = notice("error", [`${op.noun} failed. On ${here}.`, ...saved].join(" "), lines);
    }
  }
}

function blockedNotice(view, repo, res, req) {
  const op = OPS[req.op];
  const output = failureLines(res.failed);
  if (res.kind !== "tracked") return notice("error", `${op.noun} failed. Untracked files would be overwritten.`, output);
  const files = res.files.length ? res.files.map((f) => `  ${f}`) : output;
  const retry = (cx) => cx.spawn(async (cx) => applyFlow(view, cx, repo, req, { saved: true }));
  if (req.op === "merge") {
    return notice("error", "Your local changes to the following files would be overwritten by merge.", files, [
      { id: "smart", label: "Smart Merge", run: retry },
      { id: "dont", label: "Don't Merge", run: () => { repo.notice = null; } },
    ]);
  }
  const showFiles = () => {
    repo.notice = { ...repo.notice, lines: files, actions: repo.notice.actions.filter((a) => a.id !== "files") };
  };
  const title = req.op === "rebase" ? "Rebase failed. You have uncommitted changes." : `${op.noun} failed. Your local changes would be overwritten by ${req.op}.`;
  return notice("error", title, [], [
    { id: "files", label: "Show Files", run: showFiles },
    { id: "retry", label: "Stash Changes and Retry", run: retry },
  ]);
}

// `intro` is the sentence about the operation that came before the restore. Where the backup stays in saved/ or applying/,
// the progress strip already shows its ref and how to recover it, so the notice leaves those lines out.
function showRestored(repo, res, intro = "") {
  const lead = intro ? `${intro} ` : "";
  const here = where(res.head);
  switch (res.outcome) {
    case "done":
    case "done-restored":
      repo.notice = notice("info", `${lead}Your changes are back on ${here}.`, [...indexOnlyLines(res), ...cleanupLines(res)]);
      break;
    case "restore-conflicts":
      repo.status = "Your changes conflict with the result";
      if (intro) repo.notice = notice("info", intro);
      break;
    case "saved":
      repo.notice = notice("error", `${lead}Putting your changes back failed. They are still saved in ${res.backup.ref}.`,
        res.failed ? failureLines(res.failed) : []);
      break;
    case "not-clean":
      repo.notice = notice("error", `${lead}Resolve the conflicts in the working tree first, then restore your changes.`);
      break;
    case "uncertain":
      repo.notice = {
        ...notice("error", `${lead}Putting your changes back did not finish.`, [
          ...(res.failed ? failureLines(res.failed) : []),
          "Part of them may already be in the working tree.",
        ]),
        uncertainHash: res.backup.hash,
      };
      break;
    case "wrong-phase":
      repo.notice = notice("error", "The backup is not waiting to be put back any more.", backupLines(res.backup));
      break;
    default:
      repo.notice = notice("error", `${lead}Putting your changes back failed.`, [
        ...(res.failed ? failureLines(res.failed) : []),
        ...(res.backup ? backupLines(res.backup) : []),
      ]);
  }
}

const refusalText = {
  markers: "still has conflict markers",
  binary: "is binary: choose Accept Yours or Accept Theirs",
  deleted: "was deleted on one side: choose Accept Yours or Accept Theirs",
  unreadable: "could not be read: choose Accept Yours or Accept Theirs",
};

// The restore screen offers Keep My Changes and Keep Committed, so the Accept wording would point at buttons that are not there.
const restoreRefusalText = {
  markers: "still has conflict markers",
  binary: "is binary: choose Keep My Changes or Keep Committed",
  deleted: "was deleted on one side: choose Keep My Changes or Keep Committed",
  unreadable: "could not be read: choose Keep My Changes or Keep Committed",
  conflicted: "is still in conflict: choose Keep My Changes or Keep Committed",
};

// A rebase queued with steps that need an editor must be finished in the terminal: Continue would pass them silently.
const operable = (progress) => Boolean(progress) && sequenceKinds.includes(progress.kind) && (progress.kind !== "rebase" || progress.controls);

async function continueFlow(view, cx, repo) {
  const op = repo.progress?.kind;
  if (!operable(repo.progress) || view.busy) return;
  begin(view, repo, `Continue ${op}`, cx);
  await guarded(view, repo, cx, async () => {
    const run = gitRunner(repo.root);
    const res = await continueOp(run, op, { readFile: (path) => readTextFile(`${repo.root}/${path}`), isDir: isDir(repo.root) });
    await afterSequence(repo, run, op, res, "continue");
  });
}

async function endFlow(view, cx, repo, action) {
  const op = repo.progress?.kind;
  if (!operable(repo.progress) || view.busy) return;
  begin(view, repo, `${action === "skip" ? "Skip" : "Abort"} ${op}`, cx);
  await guarded(view, repo, cx, async () => {
    const run = gitRunner(repo.root);
    await afterSequence(repo, run, op, await endOp(run, op, action, isDir(repo.root)), action);
  });
}

async function afterSequence(repo, run, op, res, action) {
  const here = where(res.head);
  const noun = OPS[op].noun;
  switch (res.outcome) {
    case "refused":
      repo.notice = notice("error", "Cannot continue yet.", res.refused.map((r) => `${r.path} ${refusalText[r.reason]}`));
      return;
    case "empty":
      repo.notice = notice("info", "Nothing left to commit after resolving.");
      return;
    case "conflicts":
      repo.notice = notice("info", op === "rebase" ? "Rebase stopped again on the next commit." : `${noun} stopped again on the next commit. On ${here}.`);
      return;
    case "stopped":
      repo.status = "Rebase stopped";
      repo.notice = notice("error", "Rebase stopped.", failureLines(res.failed));
      return;
    case "done":
      break;
    default:
      repo.notice = notice("error", `${noun} ${action} failed. On ${here}.`, res.failed ? failureLines(res.failed) : []);
      return;
  }
  const intro = action === "continue" ? `${noun} finished.` : action === "skip" ? "Skipped the commit." : `${noun} aborted.`;
  const state = await loadState(repo.root);
  if (state.progress || state.backup?.phase !== "saved") {
    repo.notice = notice("info", `${intro} On ${here}.`);
    return;
  }
  showRestored(repo, asRestored(await restoreChanges(run, state.backup, isDir(repo.root))), intro);
}

const asRestored = (res) => (res.outcome === "done" ? { ...res, outcome: "done-restored" } : res);

async function restoreFlow(view, cx, repo) {
  const backup = repo.backup;
  if (backup?.phase !== "saved" || locked(view, repo)) return;
  begin(view, repo, "Restore Changes", cx);
  await guarded(view, repo, cx, async () => {
    showRestored(repo, asRestored(await restoreChanges(gitRunner(repo.root), backup, isDir(repo.root))));
  });
}

async function readEntries(run, root) {
  const listed = await run(["ls-files", "-u", "-z"]);
  if (listed.code !== 0) return null;
  return Promise.all(parseUnmerged(listed.stdout).map(async (entry) => {
    let content = null;
    try {
      content = (await readTextFile(`${root}/${entry.path}`)) ?? null;
    } catch {}
    return { ...entry, content };
  }));
}

async function doneFlow(view, cx, repo) {
  const backup = repo.backup;
  if (backup?.phase !== "restoring" || view.busy) return;
  begin(view, repo, "Done", cx);
  await guarded(view, repo, cx, async () => {
    const run = gitRunner(repo.root);
    const entries = await readEntries(run, repo.root);
    if (!entries) {
      repo.notice = notice("error", "Could not list the conflicted files.", backupLines(backup));
      return;
    }
    const res = await finishRestore(run, backup, entries);
    if (res.outcome === "done" || res.outcome === "wrong-phase") {
      showRestored(repo, res);
    } else if (res.outcome === "refused") {
      repo.notice = notice("error", "Cannot finish yet.", res.refused.map((r) => `${r.path} ${restoreRefusalText[r.reason]}`));
    } else {
      repo.notice = notice("error", "Could not finish putting your changes back.", [...failureLines(res.failed), ...backupLines(backup)]);
    }
  });
}

async function stashFlow(view, cx, repo) {
  const backup = repo.backup;
  if (backup?.phase !== "applying" || view.busy) return;
  begin(view, repo, "Move Backup to Stash List", cx);
  await guarded(view, repo, cx, async () => {
    const res = await stashBackup(gitRunner(repo.root), backup, backup.op);
    if (res.outcome === "stored") {
      const entry = res.storedAs ?? `the entry for commit ${backup.hash}`;
      const lines = res.refRemoved ? [] : [`The backup ref ${backup.ref} could not be removed:`, ...failureLines(res.failed)];
      repo.notice = notice("info", `Your changes from before ${backup.op} are saved in the stash list as ${entry}.`, lines);
    } else {
      repo.notice = notice("error", "Saving your changes to the stash list failed.", [...failureLines(res.failed), ...backupLines(backup)]);
    }
  });
}

async function acceptFlow(view, cx, repo, entry, side, mode, label) {
  if (view.busy || (repo.progress?.kind === "rebase" && !repo.progress.controls)) return;
  begin(view, repo, `${label}: ${entry.path}`, cx);
  await guarded(view, repo, cx, async () => {
    const res = await keepSide(gitRunner(repo.root), entry, side, mode);
    if (!res.ok) repo.notice = notice("error", `${label} failed for ${entry.path}.`, failureLines(res.failed));
  });
}

// ---- what the repository is in the middle of ------------------------

async function dirExists(root, located) {
  if (located.code !== 0) return located;
  try {
    return await exec("test", ["-d", located.stdout.trim()], { cwd: root, timeout: READ_TIMEOUT });
  } catch (e) {
    return { code: -1, stdout: "", stderr: String(e?.message ?? e) };
  }
}

async function mergeMessage(run, root) {
  const located = await run(["rev-parse", "--git-path", "MERGE_MSG"], { timeout: READ_TIMEOUT });
  if (located.code !== 0) return null;
  const path = located.stdout.trim();
  try {
    const text = await readTextFile(path.startsWith("/") ? path : `${root}/${path}`);
    return text == null ? null : { code: 0, stdout: text };
  } catch {
    return null;
  }
}

// A file that cannot be read counts as missing, not as empty: an empty git-rebase-todo means nothing is left to do.
async function readRebase(run) {
  const readOne = async (name) => {
    const located = await run(gitPathArgs(`rebase-merge/${name}`), { timeout: READ_TIMEOUT });
    if (located.code !== 0) return null;
    try {
      return (await readTextFile(located.stdout.trim())) ?? null;
    } catch {
      return null;
    }
  };
  const [refs, ...texts] = await Promise.all([run(refsArgs(), { timeout: READ_TIMEOUT }), ...REBASE_FILES.map(readOne)]);
  const files = Object.fromEntries(REBASE_FILES.map((name, i) => [name, texts[i]]));
  return rebaseProgress(files, refs.code === 0 ? parseRefs(refs.stdout) : []);
}

const withText = (state) => ({
  ...state,
  text: JSON.stringify([
    state.progress?.kind ?? null, state.progress?.target ?? null,
    state.progress?.branch ?? null, state.progress?.onto ?? null, state.progress?.step ?? null, state.progress?.total ?? null,
    state.progress?.commit ?? null, state.progress?.controls ?? null,
    state.unmerged.map((e) => [e.path, e.stages, e.oids, e.modes]), state.backups.map((b) => [b.ref, b.hash]),
  ]),
});

export async function loadState(root) {
  const run = gitRunner(root);
  const args = progressArgs();
  const read = (a) => run(a, { timeout: READ_TIMEOUT });
  const [mergeHead, cherryPickHead, revertHead, unmerged, rebaseMergePath, rebaseApplyPath, backups] = await Promise.all([
    read(args.mergeHead), read(args.cherryPickHead), read(args.revertHead), read(args.unmerged),
    read(args.rebaseMerge), read(args.rebaseApply), readBackups(run),
  ]);
  // rev-parse --git-path prints a path whether or not the directory exists, so only `test -d` says a rebase is running.
  const [rebaseMerge, rebaseApply] = await Promise.all([dirExists(root, rebaseMergePath), dirExists(root, rebaseApplyPath)]);
  const mergeMsg = mergeHead.code === 0 ? await mergeMessage(run, root) : null;
  let rebase = null;
  if (rebaseMerge.code === 0) rebase = await readRebase(run);
  else if (rebaseApply.code === 0) rebase = rebaseProgress({}, [], { apply: true });
  const progress = progressState({ mergeHead, cherryPickHead, revertHead, rebaseMerge, rebaseApply, mergeMsg, unmerged, rebase });
  return withText({
    progress: progress.kind ? progress : null,
    unmerged: unmerged.code === 0 ? parseUnmerged(unmerged.stdout) : [],
    backups,
    backup: backups[0] ?? null,
  });
}

export function applyState(repo, state) {
  repo.progress = state.progress;
  repo.unmerged = state.unmerged;
  repo.backup = state.backup;
  repo.otherBackups = state.backups.slice(1);
}

// A backup in applying/ means a restore was cut off; the working tree says whether trying again is safe.
// The lock keeps a click from starting something while the ref is being moved.
export async function settleLoaded(view, repo, state, cx) {
  if (state.backup?.phase !== "applying" || view.busy) return state;
  view.busy = { root: repo.root, label: "Checking the backup" };
  cx.notify();
  try {
    const settled = await settleApplying(gitRunner(repo.root), state.backup);
    // That notice says part of the changes may be in the working tree, which the check just ruled out.
    if (settled.outcome === "saved" && repo.notice?.uncertainHash === settled.backup.hash) repo.notice = null;
    const backups = [settled.backup, ...state.backups.slice(1)];
    return withText({ ...state, backups, backup: settled.backup });
  } finally {
    view.busy = null;
    cx.notify();
  }
}

// ---- progress strip -------------------------------------------------

function progressTitle(repo) {
  const { kind, target, conflicts } = repo.progress;
  if (kind === "rebase" && !repo.progress.controls) return "Rebase in progress · finish it in the terminal";
  const base = kind === "rebase" ? rebaseTitle(repo.progress)
    : kind === "merge" ? `Merging ${target} into ${currentName(repo)}` : `${OPS[kind].gerund} ${target}`;
  return `${base} · ${conflicts.length ? plural(conflicts.length, "conflicted file") : "no conflicts left"}`;
}

const spawned = (flow) => (cx) => cx.spawn(async (cx) => flow(cx));

function openMergeWindow(repo, entry, mode) {
  if (mode === "rebase") {
    const { commit, branch, onto } = repo.progress;
    openOverlay({
      mod: "aidea", kind: "window", key: "aidea-merge", width: 0.9, height: 0.9, frame: "none",
      props: { view: "merge", root: repo.root, path: entry.path, mode, commit, branch, onto },
    });
    return;
  }
  const left = mode === "accept" ? `Yours (${currentName(repo)})` : "Your Changes";
  const right = mode === "accept" ? `Theirs (${repo.progress.target})` : "Committed";
  openOverlay({
    mod: "aidea", kind: "window", key: "aidea-merge", width: 0.9, height: 0.9, frame: "none",
    props: { view: "merge", root: repo.root, path: entry.path, mode, left, right },
  });
}

function conflictRows(view, repo, entries, choices, mode) {
  const open = (entry) => ({ id: "open", label: "Open", disabled: false, run: () => openFile(repo.root, `${repo.root}/${entry.path}`) });
  // Opening the window changes nothing in the repository, so only the file's shape can disable it, not a running operation.
  const merge = (entry) => {
    const { ok, reason } = mergeAvailability(entry);
    return { id: "merge", label: "Merge…", disabled: !ok, reason, run: () => openMergeWindow(repo, entry, mode) };
  };
  return entries.map((entry) => ({
    ...entry,
    buttons: [
      open(entry),
      merge(entry),
      ...choices.map(({ id, label, side, mode }) => ({
        id, label, disabled: Boolean(view.busy), run: spawned((cx) => acceptFlow(view, cx, repo, entry, side, mode, label)),
      })),
    ],
  }));
}

const ACCEPT = [
  { id: "yours", label: "Accept Yours", side: "ours", mode: "accept" },
  { id: "theirs", label: "Accept Theirs", side: "theirs", mode: "accept" },
];

// Mid-rebase "ours" is the commits already moved and "theirs" the commit being moved, the reverse of what the words say elsewhere.
const REBASE_ACCEPT = [
  { id: "yours", label: "Accept Yours", side: "theirs", mode: "accept" },
  { id: "theirs", label: "Accept Theirs", side: "ours", mode: "accept" },
];

// The stash's own conflict has the committed result as stage 2 and the saved change as stage 3.
const KEEP = [
  { id: "mine", label: "Keep My Changes", side: "theirs", mode: "restore" },
  { id: "committed", label: "Keep Committed", side: "ours", mode: "restore" },
];

// What the panel shows follows the backup's place and the repository's state, so a restart or an evicted repo lands on the same step.
export function progressPanel(view, repo) {
  if (!repo) return null;
  const global = (id, label, flow) => ({ id, label, disabled: Boolean(view.busy), run: spawned(flow) });
  const backup = repo.backup;
  const progress = repo.progress;
  const others = repo.otherBackups ?? [];
  const extra = others.length ? [`Other backups: ${others.map((b) => b.ref).join(", ")}`] : [];
  const base = { files: [], conflicts: [], backup, target: null };

  if (backup?.phase === "restoring") {
    const files = conflictRows(view, repo, repo.unmerged, KEEP, "restore");
    const none = files.length ? [] : ["No conflicted files left. Done finishes putting your changes back."];
    return {
      ...base, kind: "restore", tone: "conflict", title: "Your changes conflict with the result.",
      lines: [...none, ...backupLines(backup), ...extra], files, conflicts: repo.unmerged,
      buttons: [global("done", "Done", (cx) => doneFlow(view, cx, repo))],
    };
  }
  if (backup?.phase === "applying") {
    return {
      ...base, kind: "applying", tone: "error", title: "Putting your changes back did not finish.",
      lines: ["Part of your changes may already be in the working tree.", ...backupLines(backup), ...extra],
      buttons: [global("stash", "Move Backup to Stash List", (cx) => stashFlow(view, cx, repo))],
    };
  }
  if (progress) {
    const sequence = operable(progress);
    const rebasing = progress.kind === "rebase";
    const saved = backup?.phase === "saved"
      ? [`Your changes are still in the backup ${backup.ref}; they are put back once this is finished or abandoned.`]
      : [];
    const buttons = !sequence ? [] : [
      global("continue", "Continue", (cx) => continueFlow(view, cx, repo)),
      ...(progress.kind === "merge" ? [] : [global("skip", "Skip", (cx) => endFlow(view, cx, repo, "skip"))]),
      global("abort", "Abort", (cx) => endFlow(view, cx, repo, "abort")),
    ];
    return {
      ...base, kind: progress.kind, tone: progress.conflicts.length ? "conflict" : "info", title: progressTitle(repo),
      lines: [...saved, ...extra], files: sequence ? conflictRows(view, repo, progress.conflicts, rebasing ? REBASE_ACCEPT : ACCEPT, rebasing ? "rebase" : "accept") : [],
      conflicts: progress.conflicts, target: progress.target, buttons,
      ...(rebasing ? { step: progress.step, total: progress.total, controls: progress.controls } : {}),
    };
  }
  if (backup?.phase === "saved") {
    return {
      ...base, kind: "saved", tone: "info", title: `Your changes from before ${backup.op} are saved in ${backup.ref}.`,
      lines: [...backupLines(backup), ...extra], buttons: [global("restore", "Restore Changes", (cx) => restoreFlow(view, cx, repo))],
    };
  }
  return null;
}

export const progressButtons = (view, repo) => progressPanel(view, repo)?.buttons ?? [];
export const conflictFiles = (view, repo) => progressPanel(view, repo)?.files ?? [];

export function renderProgress(view, t, mono) {
  const panel = progressPanel(view, view.repo);
  if (!panel) return null;
  return v_flex().id("aidea-git-progress").flex_none().px(10).py(6).gap(4).border_b(1).border_color(t.border).bg(t.surface).text_size(11)
    .child(h_flex().gap(6).items_center()
      .child(div().flex_1().min_w(0).text_color(panel.tone === "info" ? t.foreground : t.blocked).child(panel.title))
      .children(panel.buttons.map((b) => button(t, `aidea-git-p-${b.id}`, b.label, b.run, { disabled: b.disabled, active: true }))))
    .when(panel.lines.length > 0, (el) => el.child(v_flex().font_family(mono).text_color(t.muted)
      .children(panel.lines.map((line) => div().child(line || " ")))))
    .when(panel.files.length > 0, (el) => el.child(v_flex().id("aidea-git-progress-files").max_h(140).overflow_y_scrollbar().font_family(mono)
      .children(panel.files.map((file, i) => h_flex().h(24).flex_none().gap(6).items_center()
        .child(div().flex_1().min_w(0).truncate().text_color(t.foreground).child(file.path))
        .children(file.buttons.map((b) => button(t, `aidea-git-f-${i}-${b.id}`, b.label, b.run, { disabled: b.disabled, tooltip: b.disabled ? b.reason : null })))))));
}

// ---- message area ---------------------------------------------------

export function closeNotice(repo) {
  repo.notice = null;
}

export function noticeButtons(view, repo) {
  const n = repo?.notice;
  if (!n) return [];
  // The notice can outlive the moment it was made: an operation started in a terminal since then must not be stashed away.
  const retries = ["smart", "retry"];
  const buttons = n.actions.map((a) => ({
    id: a.id, label: a.label, disabled: Boolean(view.busy) || (retries.includes(a.id) && inProgress(repo)), active: true, run: (cx) => a.run(cx),
  }));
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
