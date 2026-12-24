import { div } from "gpui-kit";
import { v_flex, h_flex, Input } from "gpui-base";
import { exec, settings, readTextFile, writeTextFile, openOverlay, shared, setShared } from "herdr";
import {
  checkoutPlan, newBranchPlan, aheadArgs, fetchArgs, blockedBy, applyArgs, mergeArgs, commitMenuState, mergeMenuState,
  progressArgs, progressState, parseUnmerged, mergeAvailability, syncMenuState, menuWidth, rebaseProgress, rebaseTitle,
  REBASE_FILES, gitPathArgs, mergeOidArgs, rebaseArgs, splitRemote, refsArgs, parseRefs, resetArgs, dropArgs, rebaseOntoArgs,
  dropLocalPlan, protectedIn, classifyBackups, backupsBlocked, backupsFingerprint, pickAutoRestore, discardedPanel, noticeDisabled,
  pickedOf, selectionShape, selectionMenuState, parseCommitObject, rewriteBlock, squashMessage, MESSAGE_LIMIT, utf8Length,
  dropNoticeLines, clearIfSame, withoutAction, headArgs, headState, branchMenuState, caseTwin, unmergedLines, deletedNotice,
  deleteFailure, restoreFailure, renameFailure, BUSY_STATUS, deletingStatus, renamingStatus, restoringStatus, renamedStatus,
  restoredStatus,
} from "./git.js";
import {
  runPlan, smartCheckout, keepChanges, rollBack, applyChange, applyWithChangesSaved, restoreChanges, finishRestore, keepSide,
  continueOp, endOp, settleApplying, stashBackup, onBranch, readUpstream, fetchBranch, updateOther, readBackupRefs, readDiscarded,
  reconcileDuplicates, resetTo, forceCheckout, restoreDiscarded, deleteDiscarded, dropChecks, undoDrop, refsUnchanged,
  rewordCommit, squashCommits, undoRewrite, deleteBranch, forceDeleteBranch, restoreBranch, renameBranch,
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

// The rewrite flows reach notes and the post-rewrite hook through sh, since exec has no stdin to feed them.
const shRunner = (root) => async (args) => {
  try {
    return await exec("env", ["LC_ALL=C", "sh", ...args], { cwd: root, timeout: OP_TIMEOUT });
  } catch (e) {
    return { code: -1, stdout: "", stderr: String(e?.message ?? e) };
  }
};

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

function outputLines(command, result, shown = commandText) {
  const lines = command ? [`$ ${shown(command)}`] : [];
  for (const stream of [result.stderr, result.stdout]) {
    const text = (stream ?? "").replace(/\s+$/, "");
    if (text) lines.push(...text.split("\n"));
  }
  if (lines.length === (command ? 1 : 0)) lines.push(`(exit code ${result.code}, no output)`);
  return lines;
}

export const failureLines = (failure) => outputLines(failure.command, failure.result ?? {});

// commit-tree gets the whole message as an argument (up to 256 KiB), and the notes step runs through sh, not git.
const shownArg = (arg) => (arg.length > 80 || arg.includes("\n") ? `${arg.split("\n")[0].slice(0, 60)}…` : arg);
const rewriteCommandText = (args) => `${args[0] === "sh" ? "" : "git "}${args.map(shownArg).join(" ")}`;
const rewriteFailureLines = (failure) => outputLines(failure.command, failure.result ?? {}, rewriteCommandText);

const backupLines = (backup) => [
  `Your changes are backed up in ${backup.ref} (${backup.hash}).`,
  `Recover them with: git stash apply ${backup.hash}`,
];

const notice = (tone, title, lines = [], actions = []) => ({ tone, title, lines, actions, closable: tone !== "conflict" });

// A pending conflict choice blocks everything else: its message must stay until Keep Changes or Roll Back is picked.
export const blocked = (view, repo) => Boolean(view.busy || repo?.smart);

// A backup in applying/ or restoring/ is as unfinished as a merge: switching branches would bury it.
// Backups that could not be read, or two sharing a name, leave no way to tell what a write would bury.
export const inProgress = (repo) => Boolean(repo?.progress) || ["applying", "restoring"].includes(repo?.backup?.phase)
  || Boolean(repo && backupsBlocked(repo));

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
  const refused = view.busy?.root === repo.root ? view.busy.refused ?? [] : [];
  view.busy = null;
  // Said again after the operation, whose own status line would otherwise replace the refusal.
  if (refused.length) {
    const own = refused.includes(repo.status) ? null : repo.status;
    repo.status = [own, ...refused].filter(Boolean).join(" · ");
  }
  if (view.visible()) view.refresh(cx, repo);
  cx.notify();
}

// Whatever happens inside, the lock taken by begin() is released, or every operation would stay disabled for good.
// With a label the lock is taken inside the try, so even a begin() whose notify fails cannot leave it held.
async function guarded(view, repo, cx, body, label = null) {
  try {
    if (label !== null) begin(view, repo, label, cx);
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
    lines.push("Changes discarded by Hard Reset or Force Checkout are listed by git for-each-ref refs/aidea/discarded.");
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
  if (target.kind === "commit") queryAncestry(view, view.repo, target.hashes ?? target.hash, cx, menu);
}

const hashesOf = (hashOrHashes) => (Array.isArray(hashOrHashes) ? hashOrHashes : [hashOrHashes]);
// One hash and a one-element array share a key, so the single-commit answer is the same whichever way it was asked.
const ancestryKey = (repo, hashOrHashes) => `${repo.head.hash}:${hashesOf(hashOrHashes).join(",")}`;

// The selection in list order, which is also the order the menu's query key is made in.
export function pickedInOrder(repo) {
  const order = repo.log.commits.map((c) => c.hash);
  const position = (hash) => (order.includes(hash) ? order.indexOf(hash) : order.length);
  return [...pickedOf(repo)].sort((a, b) => position(a) - position(b));
}

// undefined while the answer is still on its way; { failed: true, ancestor } when this round's check failed.
export function ancestryOf(repo, hashOrHashes) {
  if (!repo.head?.hash) return undefined;
  const key = ancestryKey(repo, hashOrHashes);
  return repo.ancestry[key] ?? repo.ancestryMiss[key];
}

// Four commands however many are selected. Off one line the octopus base is a fork point outside the selection, and
// the flow refuses that before it looks at protected branches, so the menu stops there too.
async function askSelection(repo, hashes, head) {
  const run = gitRunner(repo.root);
  const read = (args) => run(args, { timeout: READ_TIMEOUT });
  const outside = await read(["rev-list", "--count", ...hashes, `^${head}`]);
  const count = outside.stdout.trim();
  if (outside.code !== 0 || !/^\d+$/.test(count)) return { failed: true, ancestor: false };
  if (Number(count) > 0) return { ancestor: false, sameLine: false, oldest: null, protectedBy: null, mergesAfter: 0 };
  const octopus = await read(["merge-base", "--octopus", ...hashes]);
  if (octopus.code !== 0) return { failed: true, ancestor: true };
  const oldest = octopus.stdout.trim();
  if (!hashes.includes(oldest)) return { ancestor: true, sameLine: false, oldest, protectedBy: null, mergesAfter: 0 };
  const [containing, merges] = await Promise.all([
    read(["for-each-ref", "--format=%(refname:lstrip=2)", "--contains", oldest, "refs/remotes"]),
    read(["rev-list", "--count", "--merges", `${oldest}..${head}`]),
  ]);
  const mergeCount = merges.stdout.trim();
  if (containing.code !== 0 || merges.code !== 0 || !/^\d+$/.test(mergeCount)) return { failed: true, ancestor: true };
  const names = containing.stdout.split("\n").filter(Boolean);
  return { ancestor: true, sameLine: true, oldest, protectedBy: protectedIn(names, repo.remotes), mergesAfter: Number(mergeCount) };
}

// The hash the key was made from, not the name HEAD, which may point elsewhere by the time git runs.
async function askAncestry(repo, hashOrHashes, head) {
  const hashes = hashesOf(hashOrHashes);
  if (hashes.length > 1) return askSelection(repo, hashes, head);
  const hash = hashes[0];
  const run = gitRunner(repo.root);
  const read = (args) => run(args, { timeout: READ_TIMEOUT });
  const is = await read(["merge-base", "--is-ancestor", hash, head]);
  if (is.code === 1) return { ancestor: false, protectedBy: null, mergesAfter: 0 };
  // Anything but a clear answer leaves Cherry-Pick on: git then says what is wrong, or skips an applied commit itself.
  if (is.code !== 0) return { failed: true, ancestor: false };
  const [containing, merges] = await Promise.all([
    read(["for-each-ref", "--format=%(refname:lstrip=2)", "--contains", hash, "refs/remotes"]),
    read(["rev-list", "--count", "--merges", `${hash}..${head}`]),
  ]);
  const count = merges.stdout.trim();
  if (containing.code !== 0 || merges.code !== 0 || !/^\d+$/.test(count)) return { failed: true, ancestor: true };
  const names = containing.stdout.split("\n").filter(Boolean);
  return { ancestor: true, protectedBy: protectedIn(names, repo.remotes), mergesAfter: Number(count) };
}

// The menu is only redrawn for the menu that asked: a later one, or none, must not be disturbed by a late answer.
export function queryAncestry(view, repo, hashOrHashes, cx, menu = null) {
  if (!repo.head?.hash) return;
  const key = ancestryKey(repo, hashOrHashes);
  if (key in repo.ancestry || repo.ancestryPending.has(key)) return;
  // A failure is never cached, so every new menu asks again.
  delete repo.ancestryMiss[key];
  repo.ancestryPending.add(key);
  const generation = repo.ancestryGen;
  const head = repo.head.hash;
  cx.spawn(async (cx) => {
    const answer = await askAncestry(repo, hashOrHashes, head);
    repo.ancestryPending.delete(key);
    // The refs changed while git was answering: a protected branch may contain the commit by now.
    if (repo.ancestryGen !== generation) {
      queryAncestry(view, repo, hashOrHashes, cx, menu);
      return;
    }
    if (answer.failed) {
      repo.ancestryMiss[key] = answer;
    } else {
      if (Object.keys(repo.ancestry).length >= ANCESTRY_CACHE_MAX) repo.ancestry = {};
      repo.ancestry[key] = answer;
    }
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
    const hashes = target.hashes ?? [target.hash];
    const many = hashes.length > 1;
    const commit = repo.log.commits.find((c) => c.hash === target.hash) ?? { hash: target.hash, parents: [] };
    const answer = ancestryOf(repo, target.hash);
    const state = commitMenuState(commit, {
      ancestor: answer?.ancestor, blocked: busy, inProgress: inProgress(repo), head: repo.head, drop: answer, many,
    });
    const common = [
      { id: "reset", label: "Reset Current Branch to Here…", ...state.reset },
      { id: "revision", label: "Checkout Revision", ...state.revision },
      { id: "newBranch", label: `New Branch from ${short(target.hash)}…`, ...state.newBranch },
      { id: "cherryPick", label: "Cherry-Pick", ...state.cherryPick },
      { id: "revert", label: "Revert Commit", ...state.revert },
    ];
    if (!many) {
      return [
        ...common,
        { id: "reword", label: "Edit Commit Message…", ...state.reword },
        { id: "drop", label: "Drop Commit", ...state.drop },
      ];
    }
    const selection = selectionMenuState(selectionShape(repo.log.commits, hashes), ancestryOf(repo, hashes), {
      blocked: busy, inProgress: inProgress(repo), head: repo.head,
    });
    return [
      ...common,
      { id: "drop", label: "Drop Commits", ...selection.drop },
      { id: "squash", label: "Squash Commits…", ...selection.squash },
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
    const branch = branchMenuState(ref, { blocked: busy, inProgress: inProgress(repo) });
    return [
      ...withMerge,
      { id: "update", label: "Update", ...sync.update },
      { id: "push", label: "Push…", ...sync.push },
      { id: "rename", label: "Rename…", ...branch.rename },
      ...(branch.delete.hidden ? [] : [{ id: "delete", label: "Delete", disabled: branch.delete.disabled, reason: branch.delete.reason }]),
    ];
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
  if (id === "reset") {
    askReset(view, repo, target);
    return;
  }
  if (id === "drop") {
    askDrop(view, repo, target);
    return;
  }
  if (id === "reword") {
    askReword(view, repo, target, cx);
    return;
  }
  if (id === "squash") {
    const seq = beginPrepare(view);
    cx.spawn(async (cx) => prepareSquash(view, repo, target.hashes, seq, cx));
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
  if (id === "rename") return askRename(view, repo, ref);
  if (id === "delete") {
    cx.spawn(async (cx) => deleteBranchFlow(view, cx, repo, { name: ref.short, hash: ref.hash }));
    return;
  }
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

// ---- answers from the Reset window and the confirmation dialog ------

const RESET_MODES = ["soft", "mixed", "hard", "keep"];
const MOVED = "HEAD has changed since the window was opened. Nothing was changed.";
const NOT_CLEAN = "An operation is in progress. Nothing was changed.";

const isMessage = (pending) => pending?.kind === "reword" || pending?.kind === "squash";

// A confirmation cancelled with Esc or Cancel writes no answer, so only a message window still on screen blocks
// another; a replaced one counts too, since a second window would take the same overlay key.
const messageOpen = (view) => Boolean(view.orphaned) || isMessage(view.pending);

// Only one question is open at a time: a newer one replaces it, and the old window's answer no longer matches the token.
function ask(view, pending, overlay) {
  // The message window stays open under the new question; its OK must still be able to leave a draft. A script opens
  // no window, so nothing would ever answer an orphan made there and it would block every later message window.
  if (isMessage(view.pending) && !view.scripting) view.orphaned = view.pending;
  view.pending = pending;
  // A message still being read must not open its window over this question.
  view.prepareSeq += 1;
  // A script answers with its next step; a window nobody looks at would just stay open.
  if (view.scripting) return;
  openOverlay({ mod: "aidea", kind: "dialog", frame: "none", ...overlay });
}

function askReset(view, repo, target) {
  const head = repo.head;
  if (!head?.hash) return;
  const commit = repo.log.commits.find((c) => c.hash === target.hash);
  const id = token();
  ask(view, {
    kind: "reset", token: id, root: repo.root, hash: target.hash,
    head: { kind: head.kind, branch: head.branch ?? null, hash: head.hash }, at: Date.now(),
  }, {
    kind: "window", key: "aidea-reset", width: 560, height: 520,
    props: {
      view: "reset", token: id, branch: head.kind === "branch" ? head.branch : null, head: head.hash,
      hash: target.hash, subject: commit?.subject ?? "", author: commit?.author ?? "", mode: view.resetMode ?? "mixed",
    },
  });
}

function askDrop(view, repo, target) {
  if (repo.head?.kind !== "branch") return;
  const branch = repo.head.branch;
  const hashes = target.hashes ?? [target.hash];
  const subjects = hashes.map((hash) => repo.log.commits.find((c) => c.hash === hash)?.subject ?? "");
  const many = hashes.length > 1;
  const id = token();
  ask(view, {
    kind: "drop", token: id, root: repo.root, request: { branch, hashes, subjects }, at: Date.now(),
  }, {
    width: 420, height: 200,
    props: {
      view: "confirm", token: id, yes: "Drop", wrap: true, title: many ? "Drop Commits" : "Drop Commit",
      detail: `Do you want to drop ${many ? `${hashes.length} commits` : "1 commit"} from the ${branch} branch?`,
    },
  });
}

// ---- the commit message window --------------------------------------

const REWRITE = {
  reword: {
    running: "Rewording",
    failed: "Could not Edit Commit Message",
    done: "Commit message changed",
    changed: "Cannot edit selected commit: repository state was changed",
    undone: "Commit message edit undone",
    cannotUndo: "Cannot undo commit message edit",
    undoFailed: "Undo commit message edit failed",
  },
  squash: {
    running: "Squashing",
    failed: "Could not Squash Commits",
    done: "Commits Squashed",
    changed: "Cannot edit selected commits: repository state was changed",
    undone: "Squash undone",
    cannotUndo: "Cannot Undo Squash",
    undoFailed: "Undo Squash Failed",
  },
};

function beginPrepare(view) {
  view.prepareSeq += 1;
  view.preparing = view.prepareSeq;
  return view.prepareSeq;
}

// Only this read's own mark is cleared: a later read may have taken over `preparing` meanwhile.
async function preparing(view, seq, cx, body) {
  try {
    await body();
  } finally {
    if (view.preparing === seq) view.preparing = null;
    cx.notify();
  }
}

// A Keep Changes or Roll Back choice, or a running operation's own notice, must not be replaced by this one.
function refusedToRead(view, repo, title, lines) {
  if (repo.smart || view.busy) repo.status = [title, ...lines].join(" ");
  else repo.notice = notice("error", title, lines);
}

async function readMessages(repo, hashes) {
  const run = gitRunner(repo.root);
  const commits = [];
  for (const hash of hashes) {
    const args = ["cat-file", "commit", hash];
    const r = await run(args, { timeout: READ_TIMEOUT });
    if (r.code !== 0) return { lines: outputLines(args, r) };
    const parsed = parseCommitObject(r.stdout);
    const block = rewriteBlock(parsed, hash);
    if (block) return { lines: [block] };
    commits.push({ hash, ...parsed });
  }
  return { commits };
}

// The script answers with its next step, so the window is only opened when nobody is replaying clicks.
function askMessage(view, pending) {
  ask(view, pending, {
    kind: "window", key: "aidea-message", width: 600, height: 420,
    props: { view: "message", token: pending.token, title: pending.title, label: pending.label, message: pending.message },
  });
}

function askReword(view, repo, target, cx) {
  if (repo.head?.kind !== "branch") return;
  const commit = repo.log.commits.find((c) => c.hash === target.hash);
  if (commit && commit.parents.length === 0) {
    const id = token();
    ask(view, { kind: "rewordRoot", token: id, root: repo.root, hash: target.hash, at: Date.now() }, {
      width: 420, height: 200,
      props: {
        view: "confirm", token: id, yes: "Continue", wrap: true, title: "Editing Initial Commit",
        detail: "Are you sure you want to edit the initial commit?",
      },
    });
    return;
  }
  const seq = beginPrepare(view);
  cx.spawn(async (cx) => prepareReword(view, repo, target.hash, seq, cx));
}

// Reading takes no lock; the window opens only if nothing was clicked or asked meanwhile and nothing holds the repo.
async function prepareReword(view, repo, hash, seq, cx) {
  await preparing(view, seq, cx, async () => {
    const read = await readMessages(repo, [hash]);
    if (read.lines) {
      refusedToRead(view, repo, REWRITE.reword.failed, read.lines);
      return;
    }
    const head = repo.head;
    if (view.prepareSeq !== seq || messageOpen(view) || locked(view, repo) || head?.kind !== "branch") return;
    const [commit] = read.commits;
    const subject = repo.log.commits.find((c) => c.hash === hash)?.subject ?? commit.message.split("\n")[0];
    askMessage(view, {
      kind: "reword", token: token(), root: repo.root, request: { branch: head.branch, head: head.hash, hash, subject },
      message: commit.message, title: "Edit Commit Message", label: `Edit message for commit ${short(hash)} by ${commit.author.name}`,
      at: Date.now(),
    });
  });
}

async function prepareSquash(view, repo, hashes, seq, cx) {
  await preparing(view, seq, cx, async () => {
    const read = await readMessages(repo, hashes);
    if (read.lines) {
      refusedToRead(view, repo, REWRITE.squash.failed, read.lines);
      return;
    }
    const head = repo.head;
    if (view.prepareSeq !== seq || messageOpen(view) || locked(view, repo) || head?.kind !== "branch") return;
    askMessage(view, {
      kind: "squash", token: token(), root: repo.root, request: { branch: head.branch, head: head.hash, hashes },
      message: squashMessage(read.commits.map((c) => c.message)), title: "Squashed Commit Message", label: "Edit message for squashed commit",
      at: Date.now(),
    });
  });
}

// ---- message drafts -------------------------------------------------

const DRAFT_TITLE = "Commit message not applied";

// The button keeps the view it was made with, so the row drawn from the draft alone can still run it.
function keepDraft(view, repo, pending, message) {
  const draft = { kind: pending.kind, message, request: pending.request, title: pending.title, label: pending.label };
  draft.action = { id: "reopen", label: "Reopen Message…", safe: true, run: (cx) => reopenMessage(view, repo, cx) };
  repo.draft = draft;
  return draft.action;
}

export function clearDraft(repo) {
  repo.draft = null;
  repo.notice = withoutAction(repo.notice, "reopen");
}

// Not stored in repo.notice: a ✕ there would clear nothing, since the row comes straight back from the draft.
function draftNotice(repo) {
  if (!repo?.draft) return null;
  return { tone: "info", title: DRAFT_TITLE, lines: [], actions: [repo.draft.action], closable: false };
}

export const shownNotice = (repo) => repo?.notice ?? draftNotice(repo);

// Only reads HEAD and opens the window, so it works while an operation is in progress: the draft can always be copied
// or dropped. OK still goes through every check, against the HEAD read here.
function reopenMessage(view, repo, cx) {
  if (!repo.draft) return;
  const seq = beginPrepare(view);
  cx.spawn(async (cx) => preparing(view, seq, cx, async () => {
    const run = gitRunner(repo.root);
    const [symrefArgs, revparseArgs] = headArgs();
    const [symref, revparse] = await Promise.all([run(symrefArgs, { timeout: READ_TIMEOUT }), run(revparseArgs, { timeout: READ_TIMEOUT })]);
    const draft = repo.draft;
    if (!draft || view.prepareSeq !== seq || messageOpen(view) || view.busy) return;
    const readable = (symref.code === 0 || symref.code === 1) && revparse.code === 0;
    const now = readable ? headState(symref, revparse) : null;
    askMessage(view, {
      kind: draft.kind, token: token(), root: repo.root, request: { ...draft.request, head: now?.kind === "branch" ? now.hash : null },
      message: draft.message, title: draft.title, label: draft.label, reopened: true, at: Date.now(),
    });
  }));
}

function askDeleteBackup(view, repo, backup) {
  if (locked(view, repo)) return;
  const id = token();
  ask(view, { kind: "deleteBackup", token: id, root: repo.root, backup, at: Date.now() }, {
    width: 420, height: 200,
    props: {
      view: "confirm", token: id, yes: "Delete", wrap: true, title: "Delete Backup",
      detail: `The discarded changes in ${backup.ref} cannot be recovered after this.`,
    },
  });
}

// The caller has matched the answer to `view.pending` and cleared it; `repo` is the one the question was asked in.
// The panel's render is one caller: a spawned task's first step would run inside that render, where begin() notifying
// left the lock held for good. The sleep moves the flow out of the render, as takeConfirm does.
export function answerPending(view, repo, pending, answer, cx) {
  if (pending.kind === "reset") {
    if (!RESET_MODES.includes(answer?.mode)) return;
    view.resetMode = answer.mode;
    afterRender(cx, (cx) => resetFlow(view, cx, repo, { hash: pending.hash, head: pending.head, mode: answer.mode }));
  } else if (pending.kind === "drop") {
    afterRender(cx, (cx) => dropFlow(view, cx, repo, pending.request));
  } else if (pending.kind === "rewordRoot") {
    const seq = beginPrepare(view);
    afterRender(cx, (cx) => prepareReword(view, repo, pending.hash, seq, cx));
  } else if (pending.kind === "reword" || pending.kind === "squash") {
    afterRender(cx, async (cx) => {
      // Cleared only if shared still holds this very answer; another window may have written its own meanwhile.
      if (clearIfSame(shared("aidea.message"), answer)) setShared("aidea.message", null);
      const message = answer?.message;
      if (message === null) {
        if (pending.reopened) clearDraft(repo);
        cx.notify();
        return;
      }
      if (typeof message !== "string" || utf8Length(message, MESSAGE_LIMIT + 1) > MESSAGE_LIMIT) return;
      await rewriteFlow(view, cx, repo, pending, message);
    });
  } else if (pending.kind === "deleteBackup") {
    afterRender(cx, (cx) => deleteBackupFlow(view, cx, repo, pending.backup));
  } else if (pending.kind === "deleteBranch") {
    afterRender(cx, (cx) => forceDeleteFlow(view, cx, repo, pending.request));
  } else if (pending.kind === "rename") {
    if (typeof answer?.name !== "string" || answer.name === "") return;
    const request = { old: pending.request.name, name: answer.name, unset: answer.unset === true, hash: pending.request.hash };
    afterRender(cx, (cx) => renameFlow(view, cx, repo, request));
  }
}

// The caller has matched the answer to `view.orphaned` and cleared it. Nothing is run: the panel has moved on to
// another question, so OK only keeps the text, as any other result that is not done does.
export function answerOrphaned(view, repo, orphaned, answer, keep, cx) {
  afterRender(cx, async (cx) => {
    if (clearIfSame(shared("aidea.message"), answer)) setShared("aidea.message", null);
    if (keep) keepDraft(view, repo, orphaned, answer.message);
    else if (answer.message === null && orphaned.reopened) clearDraft(repo);
    cx.notify();
  });
}

function afterRender(cx, flow) {
  cx.spawn(async (cx) => {
    await cx.sleep(1);
    await flow(cx);
  });
}

// An answer can arrive long after its window opened; whatever started since must not be run over without a word.
// `actions` go only on a notice of its own; a status line has no buttons.
function refusedWhileLocked(view, repo, title, lines = [], actions = []) {
  if (!locked(view, repo)) return false;
  // A pending conflict choice keeps its message, or Keep Changes and Roll Back would be gone with it. A running
  // operation writes its own notice when it ends, which would hide that the confirmed action never ran.
  const text = [title, ...lines].join(" ");
  if (view.busy?.root === repo.root) view.busy.refused = [...(view.busy.refused ?? []), text];
  if (repo.smart || view.busy) repo.status = text;
  else repo.notice = notice("error", title, lines, actions);
  return true;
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
      if (plan.choose) {
        repo.notice = chooseNotice(view, repo, { ...plan.choose, remoteRef: target.name });
        return;
      }
      view.busy.label = commandText(plan.steps[0]);
      cx.notify();
    }
    await runSteps(view, cx, repo, plan, label);
  });
}

// The caller has already claimed the busy slot with begin() and releases it through guarded().
// `changed` is what to say when a plan with `expect` finds its branches moved before Force Checkout.
async function runSteps(view, cx, repo, plan, label, { changed = null } = {}) {
  const result = await runPlan(gitRunner(repo.root), plan);
  if (result.ok) {
    repo.status = plan.note;
  } else if (result.failedAt === 0 && blockedBy(result.result.stderr) === "tracked") {
    // Force Checkout must find HEAD where it was when this message appeared.
    const head = result.head;
    // Roll Back after a Smart Checkout conflict only switches back; it cannot return a branch that `switch -C` moved.
    const smartAction = plan.moves ? [] : [
      { id: "smart", label: "Smart Checkout", run: (cx) => cx.spawn(async (cx) => smart(view, cx, repo, plan, label)) },
    ];
    repo.notice = notice("error", `Checkout blocked by local changes. On ${where(result.head)}.`, outputLines(result.command, result.result), [
      ...smartAction,
      { id: "dont", label: "Don't Checkout", safe: true, run: () => { repo.notice = null; } },
      {
        id: "force", label: "Force Checkout", tooltip: "Checkout and overwrite local changes",
        run: (cx) => cx.spawn(async (cx) => force(view, cx, repo, { plan, label, head, changed })),
      },
    ]);
  } else if (result.switched) {
    repo.notice = notice("error", `Switched to ${where(result.head)}, but the next step failed.`, outputLines(result.command, result.result));
  } else {
    repo.notice = notice("error", `Failed. On ${where(result.head)}.`, outputLines(result.command, result.result));
  }
}

async function force(view, cx, repo, req) {
  if (locked(view, repo)) return;
  await guarded(view, repo, cx, async () => {
    // A new backup name on every press: gitflow refuses to reuse one, so a retry cannot overwrite an earlier backup.
    const res = await forceCheckout(gitRunner(repo.root), req.plan, { head: req.head, token: token() }, isDir(repo.root));
    showForced(repo, req, res);
  }, `Force Checkout to ${req.label}`);
}

function showForced(repo, req, res) {
  const here = where(res.head);
  switch (res.outcome) {
    case "done":
      repo.status = req.plan.note;
      return;
    case "moved":
      repo.notice = notice("error", "HEAD has changed since the message was shown. Nothing was changed.");
      return;
    case "not-clean":
      repo.notice = notice("error", NOT_CLEAN);
      return;
    case "changed":
      if (req.changed) {
        repo.notice = notice("error", req.changed);
        return;
      }
      break;
    case "untracked":
      repo.notice = notice("error", `Checkout blocked by untracked files. On ${here}.`,
        [...res.paths.map((path) => `  ${path}`), "Move or remove them, then checkout again."]);
      return;
  }
  const lines = [...(res.failed ? failureLines(res.failed) : []), ...(res.backup?.kept ? backupLines(res.backup) : [])];
  const title = res.switched ? `Switched to ${here}, but the next step failed.` : `Failed. On ${here}.`;
  repo.notice = notice("error", title, lines);
}

// ---- remote branch whose local namesake has commits of its own ------

const changedText = (choice) => `${choice.local} or ${choice.remote} has changed. Nothing was changed.`;
const sameRefs = (run, choice) => refsUnchanged(run, {
  local: choice.local, remote: choice.remoteRef, localHash: choice.localHash, remoteHash: choice.remoteHash,
});

// `choice.remoteRef` is the full name of the ref that was clicked, never one put together from its short name.
function chooseNotice(view, repo, choice) {
  const { local, remote } = choice;
  return notice("info", `Checkout ${remote}`, [
    `Local branch '${local}' has commits that do not exist in '${remote}'. Rebase '${local}' onto '${remote}', or drop local commits?`,
  ], [
    { id: "rebaseOnto", label: "Rebase onto Remote", run: (cx) => cx.spawn(async (cx) => rebaseOntoFlow(view, cx, repo, choice)) },
    { id: "dropLocal", label: "Drop Local Commits", run: (cx) => cx.spawn(async (cx) => dropLocalFlow(view, cx, repo, choice)) },
    { id: "cancel", label: "Cancel", safe: true, run: () => { repo.notice = null; } },
  ]);
}

async function rebaseOntoFlow(view, cx, repo, choice, { saved = false } = {}) {
  if (locked(view, repo)) return;
  const req = { op: "rebase", args: rebaseOntoArgs(choice.remoteHash, choice.local), label: choice.remote };
  await guarded(view, repo, cx, async () => {
    const run = gitRunner(repo.root);
    if (!(await sameRefs(run, choice))) {
      repo.notice = notice("error", changedText(choice));
      return;
    }
    const res = await executeApply(repo, run, req, { saved });
    if (!res) return;
    // The rebase names the local branch, so git switches there first and the saved changes come back on it.
    const elsewhere = res.head?.kind !== "branch" || res.head.branch !== choice.local;
    showApplied(view, repo, res, req, {
      retry: (cx) => cx.spawn(async (cx) => rebaseOntoFlow(view, cx, repo, choice, { saved: true })),
      retryTooltip: elsewhere ? `Your changes will be put back on ${choice.local}.` : null,
    });
  }, commandText(req.args));
}

async function dropLocalFlow(view, cx, repo, choice) {
  if (locked(view, repo)) return;
  const plan = dropLocalPlan(choice);
  await guarded(view, repo, cx, async () => {
    if (!(await sameRefs(gitRunner(repo.root), choice))) {
      repo.notice = notice("error", changedText(choice));
      return;
    }
    await runSteps(view, cx, repo, plan, choice.local, { changed: changedText(choice) });
  }, commandText(plan.steps[0]));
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
    // Safe from "in progress", since repo.smart already holds everything else back; not from unreadable backups, since both write.
    { id: "keep", label: "Keep Changes", safe: true, writes: true, run: (cx) => cx.spawn(async (cx) => keep(view, cx, repo)) },
    { id: "rollback", label: "Roll Back", safe: true, writes: true, run: (cx) => cx.spawn(async (cx) => roll(view, cx, repo)) },
  ]);
}

async function keep(view, cx, repo) {
  const pending = repo.smart;
  // A script can press the button directly, past its disabled state.
  if (!pending || view.busy || backupsBlocked(repo)) return;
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
  // A script can press the button directly, past its disabled state.
  if (!pending || view.busy || backupsBlocked(repo)) return;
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
// Resolves to null when it has already said why nothing ran.
async function executeApply(repo, run, req, { saved }) {
  if (req.branch) {
    const on = await onBranch(run, req.branch);
    if (on.failed) {
      repo.notice = notice("error", "Update failed.", failureLines(on.failed));
      return null;
    }
    if (!on.ok) {
      repo.notice = notice("error", `${req.branch} is no longer checked out. Nothing was changed.`);
      return null;
    }
  }
  const dir = isDir(repo.root);
  return saved ? applyWithChangesSaved(run, { ...req, token: token() }, dir) : applyChange(run, req, dir);
}

async function runApply(view, repo, run, req, { saved }) {
  const res = await executeApply(repo, run, req, { saved });
  if (res) showApplied(view, repo, res, req);
}

// ---- dropping a commit ----------------------------------------------

const PUSHED = (name) => `Commits from current branch have already been pushed to protected branch ${name}`;

function dropRefusalLines(request, checked) {
  switch (checked.reason) {
    case "moved": return [`${request.branch} is no longer checked out. Nothing was changed.`];
    case "not-clean": return [NOT_CLEAN];
    case "not-ancestor": return ["The commit is not in the current branch"];
    case "protected": return [`The commit is already pushed to protected branch '${checked.protectedBy}'`];
    case "merges": return ["There are merge commits after this commit"];
    case "merge-commit": return [`Selected commit has ${checked.parents} parents`];
    case "root": return ["The initial commit cannot be dropped here"];
    default: return [request.hashes.length > 1 ? "Could not check the commits" : "Could not check the commit", ...(checked.failed ? failureLines(checked.failed) : [])];
  }
}

// Undo asks whether the oldest dropped commit reached a protected branch, starting from its parent. A root commit
// cannot be dropped, so null here means the parent could not be read, and undoDrop then fails instead of guessing.
async function parentOf(repo, run, hash) {
  const loaded = repo.log.commits.find((c) => c.hash === hash);
  if (loaded) return loaded.parents[0] ?? null;
  const r = await run(["rev-parse", "--verify", "--quiet", `${hash}^`], { timeout: READ_TIMEOUT });
  return r.code === 0 ? r.stdout.trim() || null : null;
}

// Every attempt checks again: the menu's answer, or the one before a Stash Changes and Retry, may be out of date.
async function dropFlow(view, cx, repo, request, { saved = false } = {}) {
  const count = request.hashes.length;
  const title = count > 1 ? "Could not Drop Commits" : "Could not Drop Commit";
  if (refusedWhileLocked(view, repo, title, [NOT_CLEAN])) return;
  await guarded(view, repo, cx, async () => {
    const run = gitRunner(repo.root);
    const checked = await dropChecks(run, { branch: request.branch, hashes: request.hashes }, isDir(repo.root));
    if (!checked.ok) {
      repo.notice = notice("error", title, dropRefusalLines(request, checked));
      return;
    }
    const req = { op: "rebase", ...dropArgs(request.hashes, checked.oldest), label: count > 1 ? `${count} commits` : short(request.hashes[0]) };
    const base = await parentOf(repo, run, checked.oldest);
    const res = await executeApply(repo, run, req, { saved });
    showDropped(view, repo, request, req, res, { oldHead: checked.oldHead, base });
  }, count > 1 ? "Dropping commits" : "Dropping commit");
}

// Undo is offered only when the drop finished in one go and nothing is left waiting in a backup.
function showDropped(view, repo, request, req, res, { oldHead, base }) {
  const count = request.hashes.length;
  const title = count > 1 ? `Dropped ${count} commits` : "Dropped 1 commit";
  const subjects = dropNoticeLines(request.subjects);
  const undo = {
    id: "undo", label: "Undo",
    run: (cx) => cx.spawn(async (cx) => undoFlow(view, cx, repo, { oldHead, newHead: res.head?.hash, branch: request.branch, base })),
  };
  if (res.outcome === "done") {
    repo.notice = notice("info", title, subjects, [undo]);
    return;
  }
  if (res.outcome === "done-restored" && !res.backup?.kept) {
    repo.notice = notice("info", title,
      [...subjects, `Your changes are back on ${where(res.head)}.`, ...indexOnlyLines(res), ...cleanupLines(res)], [undo]);
    return;
  }
  if (["done-restored", "restore-conflicts", "saved", "uncertain"].includes(res.outcome) || (res.outcome === "not-clean" && res.applied)) {
    showRestored(repo, res, `${title}.`);
    return;
  }
  showApplied(view, repo, res, req, {
    retry: (cx) => cx.spawn(async (cx) => dropFlow(view, cx, repo, request, { saved: true })),
  });
}

async function undoFlow(view, cx, repo, args) {
  if (locked(view, repo)) return;
  await guarded(view, repo, cx, async () => {
    const res = await undoDrop(gitRunner(repo.root), args, isDir(repo.root));
    if (res.outcome === "done") repo.status = "Drop undone";
    else if (res.outcome === "changed") repo.notice = notice("error", "Cannot undo drop", ["Repository has already been changed"]);
    else if (res.outcome === "staged") repo.notice = notice("error", "Cannot undo drop", ["Unstage or commit the staged changes first"]);
    else if (res.outcome === "pushed") repo.notice = notice("error", "Cannot undo drop", [PUSHED(res.protectedBy)]);
    else repo.notice = notice("error", "Undo drop failed", res.failed ? failureLines(res.failed) : []);
  }, "Undo");
}

// ---- deleting, restoring and renaming a branch ------------------------

// A running operation's notice stays: these flows say on the status line why they did not start.
function refusedBranchOp(view, repo, cx) {
  if (!locked(view, repo)) return false;
  const text = blocked(view, repo) ? BUSY_REASON : PROGRESS_REASON;
  // The status line shows only "Running: …" while this repo is busy, and the operation's own status replaces the line
  // when it ends; finish() says these again afterwards.
  if (view.busy?.root === repo.root) view.busy.refused = [...(view.busy.refused ?? []), text];
  repo.status = text;
  cx.notify();
  return true;
}

// begin() has already cleared the notice, and a flow that changed nothing must not take it away.
function nothingChanged(repo, kept) {
  repo.notice = kept;
  repo.status = BUSY_STATUS;
}

const gitText = (res) => (res.failed ? failureLines(res.failed) : []);

// The question waits until the lock is gone: asked inside it, a Delete pressed as the window opens would be refused.
// Nothing has changed yet, so the notice cleared by begin() comes back, and Cancel leaves the panel as it was.
async function deleteBranchFlow(view, cx, repo, branch) {
  if (refusedBranchOp(view, repo, cx)) return;
  const kept = repo.notice;
  let unmerged = null;
  await guarded(view, repo, cx, async () => {
    const res = await deleteBranch(gitRunner(repo.root), branch, isDir(repo.root));
    if (res.outcome === "unmerged") unmerged = res;
    else showDeleted(view, repo, branch, res, kept);
  }, deletingStatus(branch.name));
  // Whatever started in the meantime owns the notice now, and the list read before it may no longer hold.
  if (!unmerged || refusedBranchOp(view, repo, cx)) return;
  repo.notice = kept;
  askDeleteBranch(view, repo, branch, unmerged);
  cx.notify();
}

// The base's branch and hash as they were when git compared, not the panel's HEAD, which may be older.
function baseHeadState(res) {
  if (res.baseHead) return { kind: "branch", branch: res.baseHead };
  return res.baseHash ? { kind: "detached", hash: res.baseHash } : null;
}

function askDeleteBranch(view, repo, { name, hash }, res) {
  const { detail, lines } = unmergedLines({ name, base: res.base, head: baseHeadState(res), count: res.count, commits: res.commits });
  const request = {
    name, hash, upstream: res.upstream, effective: res.effective, base: res.base, baseHash: res.baseHash, baseHead: res.baseHead,
  };
  const id = token();
  ask(view, { kind: "deleteBranch", token: id, root: repo.root, request, lines, at: Date.now() }, {
    kind: "window", key: "aidea-delete-branch", width: 520, height: 320,
    props: { view: "confirm", token: id, title: "Branch Is Not Fully Merged", detail, lines, yes: "Delete", wrap: true, window: true },
  });
}

async function forceDeleteFlow(view, cx, repo, request) {
  if (refusedBranchOp(view, repo, cx)) return;
  const kept = repo.notice;
  await guarded(view, repo, cx, async () => {
    const res = await forceDeleteBranch(gitRunner(repo.root), request, isDir(repo.root));
    showDeleted(view, repo, request, res, kept);
  }, deletingStatus(request.name));
}

function showDeleted(view, repo, { name, hash }, res, kept) {
  if (res.outcome === "busy") {
    nothingChanged(repo, kept);
    return;
  }
  if (res.outcome === "done") {
    const shown = deletedNotice({ name, forced: res.forced, warning: res.warning ? res.warning.split("\n") : null });
    const saved = { name, hash, upstream: res.upstream, effective: res.effective };
    const restore = { id: "restore", label: "Restore", run: (cx) => cx.spawn(async (cx) => restoreBranchFlow(view, cx, repo, saved)) };
    repo.notice = notice("info", shown.title, shown.lines, [restore]);
    return;
  }
  const context = { name, other: res.other, target: res.other, extra: gitText(res) };
  const failure = deleteFailure(res.outcome, context) ?? deleteFailure("failed", context);
  repo.notice = notice("error", failure.title, failure.lines);
}

async function restoreBranchFlow(view, cx, repo, saved) {
  if (refusedBranchOp(view, repo, cx)) return;
  const kept = repo.notice;
  await guarded(view, repo, cx, async () => {
    const res = await restoreBranch(gitRunner(repo.root), saved, isDir(repo.root));
    if (res.outcome === "busy") {
      nothingChanged(repo, kept);
      return;
    }
    if (res.outcome === "done") {
      repo.notice = null;
      repo.status = restoredStatus(saved.name);
      return;
    }
    const outcome = res.outcome === "differs" && res.unchecked ? "uncertain" : res.outcome;
    const context = { name: saved.name, other: res.other, extra: gitText(res) };
    const failure = restoreFailure(outcome, context) ?? restoreFailure("failed", context);
    repo.notice = notice("error", failure.title, failure.lines);
  }, restoringStatus(saved.name));
}

// The window checks the name against these lists; a script answering for it checks against the same ones.
function askRename(view, repo, ref) {
  const locals = repo.refs.filter((r) => r.kind === "local").map((r) => r.short);
  const remotes = repo.refs.filter((r) => r.kind === "remote").map((r) => r.short);
  const hasUpstream = ref.upstream !== "";
  const id = token();
  ask(view, {
    kind: "rename", token: id, root: repo.root, request: { name: ref.short, hash: ref.hash }, locals, remotes, at: Date.now(),
  }, {
    kind: "window", key: "aidea-rename", width: 460, height: hasUpstream ? 200 : 170,
    props: { view: "rename", token: id, name: ref.short, locals, remotes, hasUpstream },
  });
}

async function renameFlow(view, cx, repo, request) {
  if (refusedBranchOp(view, repo, cx)) return;
  const kept = repo.notice;
  await guarded(view, repo, cx, async () => {
    const res = await renameBranch(gitRunner(repo.root), request, isDir(repo.root));
    showRenamed(repo, request, res, kept);
  }, renamingStatus(request.old));
}

function showRenamed(repo, { old, name }, res, kept) {
  if (res.outcome === "busy") {
    nothingChanged(repo, kept);
    return;
  }
  if (res.outcome === "done") {
    repo.status = renamedStatus(old, name);
    return;
  }
  const extra = [...gitText(res), ...(res.rereadFailed ? failureLines(res.rereadFailed) : [])];
  const context = { old, name, other: res.other, extra };
  const failure = renameFailure(res.outcome, context) ?? renameFailure("failed", context);
  // renameBranch reports a twin of either name the same way. The source is checked first against every used name,
  // so a twin of the old name can only come from that check.
  const sourceTwin = res.outcome === "twin" && caseTwin(old, [res.other]) !== null;
  const lines = sourceTwin ? renameFailure("twin", { ...context, name: old }).lines : failure.lines;
  repo.notice = notice("error", failure.title, lines);
}

// ---- editing a commit message and squashing --------------------------

function rewriteRefusalLines(kind, res) {
  const words = REWRITE[kind];
  switch (res.reason) {
    case "changed": return [words.changed];
    case "not-clean": return [NOT_CLEAN];
    case "not-ancestor": return ["The commit is not in the current branch"];
    case "protected": return [`The commit is already pushed to protected branch '${res.protectedBy}'`];
    case "merges": return ["There are merge commits after this commit"];
    case "not-adjacent": return ["Only adjacent commits can be squashed here"];
    case "merge-commit": return [`Selected commit has ${res.parents} parents`];
    case "root": return [`Commit ${short(res.hash)} has 0 parents`];
    case "blocked": return [res.text];
    // Nothing to say beyond the title: the window does not let an empty message through, only a script can send one.
    case "empty": return [];
    default: return [res.text ?? res.reason];
  }
}

function uncertainLine(branch, from, to, current) {
  const now = current ? `it now points to ${short(current)}.` : "its current position could not be read.";
  return `Could not confirm that ${branch} was moved. It was at ${short(from)}; the rewritten history ends at ${short(to)}; ${now}`;
}

const rereadLines = (res) => [...rewriteFailureLines(res.failed), ...(res.rereadFailed ? rewriteFailureLines(res.rereadFailed) : [])];

// Anything but `done` keeps what the window sent back, untouched, behind Reopen Message….
async function rewriteFlow(view, cx, repo, pending, message) {
  const kind = pending.kind;
  const words = REWRITE[kind];
  if (locked(view, repo)) {
    refusedWhileLocked(view, repo, words.failed, [NOT_CLEAN], [keepDraft(view, repo, pending, message)]);
    return;
  }
  await guarded(view, repo, cx, async () => {
    const run = gitRunner(repo.root);
    const io = { isDir: isDir(repo.root), sh: shRunner(repo.root), write: (path, text) => writeTextFile(path, text, null) };
    const { branch, head } = pending.request;
    let res;
    try {
      res = kind === "reword"
        ? await rewordCommit(run, { branch, head, hash: pending.request.hash, message, token: pending.token }, io)
        : await squashCommits(run, { branch, head, hashes: pending.request.hashes, message, token: pending.token }, io);
    } catch (e) {
      keepDraft(view, repo, pending, message);
      throw e;
    }
    showRewritten(view, repo, pending, message, res);
  }, words.running);
}

function showRewritten(view, repo, pending, message, res) {
  const kind = pending.kind;
  const words = REWRITE[kind];
  const branch = pending.request.branch;
  if (res.outcome === "done") {
    const lines = res.updateRef ? rewriteFailureLines(res.updateRef) : [];
    if (res.notes) lines.push("Copying notes to the rewritten commits failed.", ...rewriteFailureLines(res.notes));
    if (res.hook) lines.push("The post-rewrite hook failed.", ...rewriteFailureLines(res.hook));
    const undo = {
      id: "undo", label: "Undo",
      run: (cx) => cx.spawn(async (cx) => undoRewriteFlow(view, cx, repo, kind, { branch, oldHead: res.oldHead, newHead: res.newHead, base: res.base })),
    };
    // A first attempt that succeeds leaves an older draft alone; only the reopened one is done with.
    if (pending.reopened) clearDraft(repo);
    repo.notice = notice(res.notes || res.hook ? "error" : "info", words.done, lines, [undo]);
    return;
  }
  const reopen = keepDraft(view, repo, pending, message);
  let lines;
  if (res.outcome === "refused") {
    lines = rewriteRefusalLines(kind, res);
  } else if (res.outcome === "uncertain") {
    lines = [uncertainLine(branch, res.oldHead, res.newHead, res.current), "Notes were not copied and the post-rewrite hook was not run.", ...rereadLines(res)];
  } else {
    lines = [...(res.text ? [res.text] : []), ...(res.commit ? [`Commit ${short(res.commit)}`] : []), ...(res.failed ? rewriteFailureLines(res.failed) : [])];
  }
  repo.notice = notice("error", words.failed, lines, [reopen]);
}

async function undoRewriteFlow(view, cx, repo, kind, args) {
  if (locked(view, repo)) return;
  const words = REWRITE[kind];
  await guarded(view, repo, cx, async () => {
    const res = await undoRewrite(gitRunner(repo.root), args, isDir(repo.root));
    if (res.outcome === "done") repo.status = words.undone;
    else if (res.outcome === "changed") repo.notice = notice("error", words.cannotUndo, ["Repository has already been changed"]);
    else if (res.outcome === "pushed") repo.notice = notice("error", words.cannotUndo, [PUSHED(res.protectedBy)]);
    else if (res.outcome === "uncertain") {
      repo.notice = notice("error", words.undoFailed, [uncertainLine(args.branch, args.newHead, args.oldHead, res.current), ...rereadLines(res)]);
    } else {
      repo.notice = notice("error", words.undoFailed, res.failed ? rewriteFailureLines(res.failed) : []);
    }
  }, "Undo");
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

// `options.retry` replaces what Stash Changes and Retry runs, for flows that must check again before trying.
function showApplied(view, repo, res, req, options = {}) {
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
      repo.notice = blockedNotice(view, repo, res, req, options);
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

function blockedNotice(view, repo, res, req, { retry: retryWith = null, retryTooltip = null } = {}) {
  const op = OPS[req.op];
  const output = failureLines(res.failed);
  if (res.kind !== "tracked") return notice("error", `${op.noun} failed. Untracked files would be overwritten.`, output);
  const files = res.files.length ? res.files.map((f) => `  ${f}`) : output;
  const retry = retryWith ?? ((cx) => cx.spawn(async (cx) => applyFlow(view, cx, repo, req, { saved: true })));
  if (req.op === "merge") {
    return notice("error", "Your local changes to the following files would be overwritten by merge.", files, [
      { id: "smart", label: "Smart Merge", run: retry },
      { id: "dont", label: "Don't Merge", safe: true, run: () => { repo.notice = null; } },
    ]);
  }
  const showFiles = () => {
    repo.notice = { ...repo.notice, lines: files, actions: repo.notice.actions.filter((a) => a.id !== "files") };
  };
  const title = req.op === "rebase" ? "Rebase failed. You have uncommitted changes." : `${op.noun} failed. Your local changes would be overwritten by ${req.op}.`;
  return notice("error", title, [], [
    { id: "files", label: "Show Files", safe: true, run: showFiles },
    { id: "retry", label: "Stash Changes and Retry", tooltip: retryTooltip, run: retry },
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
    case "discarded":
      // The strip offers Restore Changes again, so a git stash apply hint would only compete with it.
      repo.notice = notice("error", `${lead}Putting your changes back failed.`, [
        `They are still kept in ${res.backup.ref}.`,
        ...(res.failed ? failureLines(res.failed) : []),
      ]);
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
  const backup = pickAutoRestore(state);
  if (!backup) {
    repo.notice = notice("info", `${intro} On ${here}.`, notPutBackLines(state));
    return;
  }
  showRestored(repo, asRestored(await restoreChanges(run, backup, isDir(repo.root))), intro);
}

// Said only when the backups are what stopped the restore: an unreadable list may hide one, a clash is checked without it.
function notPutBackLines(state) {
  if (state.progress || !backupsBlocked(state)) return [];
  if (state.backupsUnknown) return ["Could not read the backups. Your changes have not been put back."];
  return pickAutoRestore({ ...state, duplicates: [], backupConflicts: [] }) ? ["Your changes have not been put back."] : [];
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

// ---- reset and the backups of discarded changes --------------------

const headName = (head) => (head.kind === "branch" ? head.branch : "HEAD");

async function resetFlow(view, cx, repo, req) {
  if (refusedWhileLocked(view, repo, NOT_CLEAN)) return;
  await guarded(view, repo, cx, async () => {
    // A new backup name on every attempt: gitflow refuses to reuse one, so a retry cannot overwrite an earlier backup.
    const res = await resetTo(gitRunner(repo.root), { ...req, token: token() }, isDir(repo.root));
    showReset(view, repo, req, res);
  }, commandText(resetArgs(req.mode, req.hash)));
}

function showReset(view, repo, req, res) {
  const here = where(res.head);
  const output = res.failed ? failureLines(res.failed) : [];
  switch (res.outcome) {
    case "done":
      repo.status = `Reset successful. ${headName(req.head)} was at ${short(res.was)}.`;
      break;
    case "moved":
      repo.notice = notice("error", MOVED);
      break;
    case "not-clean":
      repo.notice = notice("error", NOT_CLEAN);
      break;
    case "untracked":
      repo.notice = notice("error", `Reset blocked by untracked files. On ${here}.`,
        [...res.paths.map((path) => `  ${path}`), "Move or remove them, then reset again."]);
      break;
    case "blocked":
      // The same HEAD as the window had, so the start and untracked-file checks run again against it.
      repo.notice = notice("error", `Reset blocked by local changes. On ${here}.`, output, [
        { id: "hard", label: "Hard Reset", run: (cx) => cx.spawn(async (cx) => resetFlow(view, cx, repo, { ...req, mode: "hard" })) },
        { id: "dont", label: "Don't Reset", safe: true, run: () => { repo.notice = null; } },
      ]);
      break;
    default:
      repo.notice = notice("error", `Reset failed. On ${here}.`, [...output, ...(res.backup?.kept ? backupLines(res.backup) : [])]);
  }
}

// Only a backup from a read that succeeded may be written; the button's copy is checked against the latest one.
const currentDiscarded = (repo, backup) => !backupsBlocked(repo)
  && repo.discarded.some((d) => d.ref === backup.ref && d.hash === backup.hash);

async function restoreDiscardedFlow(view, cx, repo, backup) {
  if (locked(view, repo) || !currentDiscarded(repo, backup)) return;
  await guarded(view, repo, cx, async () => {
    showRestored(repo, asRestored(await restoreDiscarded(gitRunner(repo.root), backup, isDir(repo.root))));
  }, "Restore Changes");
}

async function deleteBackupFlow(view, cx, repo, backup) {
  if (refusedWhileLocked(view, repo, NOT_CLEAN) || !currentDiscarded(repo, backup)) return;
  await guarded(view, repo, cx, async () => {
    // The hash goes along, so a backup replaced since the question was asked stays.
    const res = await deleteDiscarded(gitRunner(repo.root), backup);
    if (!res.ok) repo.notice = notice("error", "Delete Backup failed.", failureLines(res.failed));
  }, "Delete Backup");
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
  if (backup?.phase !== "restoring" || view.busy || backupsBlocked(repo)) return;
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
  if (backup?.phase !== "applying" || view.busy || backupsBlocked(repo)) return;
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
    backupsFingerprint(state),
  ]),
});

// Both lists or neither: classifying only the one that was read would show a clashing backup as an ordinary one.
function backupState(applied, discarded) {
  if (!applied.ok || !discarded.ok) {
    return {
      backupsUnknown: true, backupsError: applied.ok ? discarded.failed : applied.failed,
      backups: [], discarded: [], duplicates: [], backupConflicts: [], backupOrder: [],
    };
  }
  return {
    backupsUnknown: false, backupsError: null, ...classifyBackups(applied.items, discarded.items),
    backupOrder: applied.items.map((b) => b.ref),
  };
}

export async function loadState(root) {
  const run = gitRunner(root);
  const args = progressArgs();
  const read = (a) => run(a, { timeout: READ_TIMEOUT });
  const [mergeHead, cherryPickHead, revertHead, unmerged, rebaseMergePath, rebaseApplyPath, applied, discarded] = await Promise.all([
    read(args.mergeHead), read(args.cherryPickHead), read(args.revertHead), read(args.unmerged),
    read(args.rebaseMerge), read(args.rebaseApply), readBackupRefs(read), readDiscarded(read),
  ]);
  const backups = backupState(applied, discarded);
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
    ...backups,
    backup: backups.backups[0] ?? null,
  });
}

// After a failed read the lists from the last good one stay on screen; nothing that writes may act on them.
export function applyState(repo, state) {
  repo.progress = state.progress;
  repo.unmerged = state.unmerged;
  repo.backupsUnknown = state.backupsUnknown;
  repo.backupsError = state.backupsError;
  if (state.backupsUnknown) return;
  repo.backup = state.backup;
  repo.otherBackups = state.backups.slice(1);
  repo.discarded = state.discarded;
  repo.duplicates = state.duplicates;
  repo.backupConflicts = state.backupConflicts;
}

// A backup in applying/ means a restore was cut off; the working tree says whether trying again is safe. A name in both
// apply/ and discarded/ with one hash is a move that was cut off. The lock keeps a click from starting something while
// the refs are being moved; polling itself never writes.
export async function settleLoaded(view, repo, state, cx) {
  if (state.backupsUnknown || view.busy) return state;
  if (!state.duplicates.length && !state.backups.some((b) => b.phase === "applying")) return state;
  view.busy = { root: repo.root, label: "Checking the backup" };
  cx.notify();
  try {
    const run = gitRunner(repo.root);
    let { backups, discarded, backupConflicts } = state;
    if (state.duplicates.length) {
      const reconciled = await reconcileDuplicates(run, state.duplicates);
      const order = (b) => state.backupOrder.indexOf(b.ref);
      backups = [...backups, ...reconciled.settled.map((pair) => pair.apply)].sort((a, b) => order(a) - order(b));
      // Left as an ordinary applying/ backup, Move Backup to Stash List would handle only half of the pair.
      backupConflicts = [...backupConflicts, ...reconciled.conflicts];
    }
    const next = [];
    for (const backup of backups) {
      if (backup.phase !== "applying") {
        next.push(backup);
        continue;
      }
      const settled = await settleApplying(run, backup);
      // That notice says part of the changes may be in the working tree, which the check just ruled out.
      if (settled.outcome !== "uncertain" && repo.notice?.uncertainHash === settled.backup.hash) repo.notice = null;
      if (settled.outcome === "discarded") discarded = [settled.backup, ...discarded];
      else next.push(settled.backup);
    }
    return withText({ ...state, backups: next, discarded, duplicates: [], backupConflicts, backup: next[0] ?? null });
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
  const others = [...(repo.otherBackups ?? []), ...(repo.discarded ?? [])];
  const extra = others.length ? [`Other backups: ${others.map((b) => b.ref).join(", ")}`] : [];
  const base = { files: [], conflicts: [], backup, target: null };

  // Read before the backup's phase: what was cached from an earlier read may no longer be what is on disk.
  if (backupsBlocked(repo)) {
    const warning = blockedWarning(repo);
    // Only git's own state says an operation is under way; a cached backup's phase may be stale, so none of its text or buttons show.
    if (progress) return { ...sequencePanel(view, repo, progress, []), backup: null, warning };
    return { ...base, kind: "backups", tone: "error", ...warning, buttons: [] };
  }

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
    const saved = backup?.phase === "saved"
      ? [`Your changes are still in the backup ${backup.ref}; they are put back once this is finished or abandoned.`]
      : [];
    return { ...sequencePanel(view, repo, progress, [...saved, ...extra]), backup };
  }
  if (backup?.phase === "saved") {
    return {
      ...base, kind: "saved", tone: "info", title: `Your changes from before ${backup.op} are saved in ${backup.ref}.`,
      lines: [...backupLines(backup), ...extra], buttons: [global("restore", "Restore Changes", (cx) => restoreFlow(view, cx, repo))],
    };
  }
  const { current, older } = discardedPanel(repo.discarded ?? []);
  if (current) {
    return {
      ...base, kind: "discarded", tone: "info", backup: current,
      title: `Changes discarded by ${DISCARDED_BY[current.op]} are kept in ${current.ref}.`,
      lines: older.length ? [`Older discarded changes: ${older.map((d) => d.ref).join(", ")}`] : [],
      buttons: [
        { id: "restore", label: "Restore Changes", disabled: locked(view, repo), run: spawned((cx) => restoreDiscardedFlow(view, cx, repo, current)) },
        { id: "delete", label: "Delete Backup", disabled: locked(view, repo), run: () => askDeleteBackup(view, repo, current) },
      ],
    };
  }
  return null;
}

function sequencePanel(view, repo, progress, lines) {
  const global = (id, label, flow) => ({ id, label, disabled: Boolean(view.busy), run: spawned(flow) });
  const sequence = operable(progress);
  const rebasing = progress.kind === "rebase";
  const buttons = !sequence ? [] : [
    global("continue", "Continue", (cx) => continueFlow(view, cx, repo)),
    ...(progress.kind === "merge" ? [] : [global("skip", "Skip", (cx) => endFlow(view, cx, repo, "skip"))]),
    global("abort", "Abort", (cx) => endFlow(view, cx, repo, "abort")),
  ];
  return {
    kind: progress.kind, tone: progress.conflicts.length ? "conflict" : "info", title: progressTitle(repo), lines,
    files: sequence ? conflictRows(view, repo, progress.conflicts, rebasing ? REBASE_ACCEPT : ACCEPT, rebasing ? "rebase" : "accept") : [],
    conflicts: progress.conflicts, target: progress.target, buttons,
    ...(rebasing ? { step: progress.step, total: progress.total, controls: progress.controls } : {}),
  };
}

function blockedWarning(repo) {
  if (repo.backupsUnknown) {
    return { title: "Could not read the backups.", lines: repo.backupsError ? failureLines(repo.backupsError) : [] };
  }
  const [first, ...rest] = [...(repo.backupConflicts ?? []), ...(repo.duplicates ?? [])].map(clashLines);
  return { title: first[0], lines: [...first.slice(1), ...rest.flat()] };
}

const DISCARDED_BY = { reset: "Hard Reset", checkout: "Force Checkout" };

function clashLines(pair) {
  const { apply, discarded } = pair;
  return [
    `Two backups share the name ${apply.op}-${apply.token}.`,
    `  ${apply.ref} (${apply.hash})`,
    `  ${discarded.ref} (${discarded.hash})`,
    "Remove one of them from a terminal: git update-ref -d <ref>",
  ];
}

export const progressButtons = (view, repo) => progressPanel(view, repo)?.buttons ?? [];
export const conflictFiles = (view, repo) => progressPanel(view, repo)?.files ?? [];

export function renderProgress(view, t, mono) {
  const panel = progressPanel(view, view.repo);
  if (!panel) return null;
  return v_flex().id("aidea-git-progress").flex_none().px(10).py(6).gap(4).border_b(1).border_color(t.border).bg(t.surface).text_size(11)
    .when(Boolean(panel.warning), (el) => el.child(v_flex().gap(2)
      .child(div().text_color(t.blocked).child(panel.warning.title))
      .when(panel.warning.lines.length > 0, (w) => w.child(v_flex().font_family(mono).text_color(t.muted)
        .children(panel.warning.lines.map((line) => div().child(line || " ")))))))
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
  const n = shownNotice(repo);
  if (!n) return [];
  // The notice can outlive the moment it was made: only buttons marked safe stay live once an operation has started since.
  const state = { busy: Boolean(view.busy), inProgress: inProgress(repo), backupsBlocked: backupsBlocked(repo) };
  const buttons = n.actions.map((a) => ({
    id: a.id, label: a.label, disabled: noticeDisabled(a, state), active: true, tooltip: a.tooltip ?? null, run: (cx) => a.run(cx),
  }));
  if (n.closable) buttons.push({ id: "close", label: "✕", alias: "Close", disabled: false, active: false, run: () => closeNotice(repo) });
  return buttons;
}

export function renderNotice(view, t, mono) {
  const repo = view.repo;
  const n = shownNotice(repo);
  if (!n) return null;
  return v_flex().flex_none().px(10).py(6).gap(4).border_b(1).border_color(t.border).bg(t.surface).text_size(11)
    .child(h_flex().gap(6).items_center()
      .child(div().flex_1().min_w(0).text_color(n.tone === "info" ? t.foreground : t.blocked).child(n.title))
      .children(noticeButtons(view, repo).map((b) => button(t, `aidea-git-n-${b.id}`, b.label, b.run, {
        disabled: b.disabled, active: b.active, tooltip: b.tooltip,
      }))))
    .when(n.lines.length > 0, (el) => el.child(v_flex().id("aidea-git-notice-body").max_h(140).overflow_y_scrollbar()
      .font_family(mono).text_color(t.muted)
      .children(n.lines.map((line) => div().child(line || " ")))));
}
