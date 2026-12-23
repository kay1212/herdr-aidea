// The flows that change the user's repository: plain checkout plans, Smart Checkout, Keep Changes, Roll Back,
// cherry-pick, revert and merge with putting saved changes back, rewriting commits from git objects, and reading and
// writing back a three-way merge.
// `run(args, opts?)` executes git with the given arguments and resolves { code, stdout, stderr } without throwing.
// Free of Herdr imports so it runs under `node --test`.
import {
  FILE_MAX_LINES,
  MESSAGE_LIMIT,
  acceptSteps,
  attrArgs,
  backupInfo,
  backupRef,
  blobArgs,
  blobDiffArgs,
  blobSizeArgs,
  blockedBy,
  blockedFiles,
  changedFilesArgs,
  cleanMessage,
  conflictIdentity,
  discardedInfo,
  discardedRef,
  fetchBranchArgs,
  forcePlan,
  fetchIntoArgs,
  filteredBlobArgs,
  gitPathArgs,
  headArgs,
  headState,
  indexOnly,
  literal,
  mergeAvailability,
  outputMayBeCut,
  parseAttrs,
  parseBranchList,
  parseCommitObject,
  parseConfigValues,
  parseGitVersion,
  parseParents,
  parseUpstream,
  parseUnmerged,
  parseWorktreeHeads,
  pathClashes,
  protectedIn,
  resetArgs,
  resolvable,
  resolveArgs,
  rewriteBlock,
  rewriteMap,
  selectionShape,
  sequenceArgs,
  sourceClash,
  targetClash,
  unmergedPathArgs,
  upstreamConfigArgs,
  utf8Length,
  versionAtLeast,
} from "./git.js";

const BACKUP_PREFIX = "refs/aidea/smart-checkout/";

const failure = (command, result) => ({ command, result });
const failed = (result) => result.code !== 0;
const names = (stdout) => stdout.split("\0").filter(Boolean);

async function probeHead(run) {
  const [symrefArgs, revparseArgs] = headArgs();
  const symref = await run(symrefArgs);
  const revparse = await run(revparseArgs);
  return { head: headState(symref, revparse), revparseArgs, revparse };
}

const readHead = async (run) => (await probeHead(run)).head;

const sameHead = (a, b) => a.kind === b.kind && a.hash === b.hash && (a.branch ?? null) === (b.branch ?? null);

const dropBackupArgs = (backup) => ["update-ref", "-d", backup.ref, backup.hash];

// With submodule.recurse=true git also rewrites the submodules' working trees, and the snapshot of the superproject
// does not contain what is changed inside them.
const rewritesTree = (step) => step[0] === "switch" && (step.includes("-C") || step.includes("--discard-changes"));
const noRecurse = (args) => ["-c", "submodule.recurse=false", ...args];

async function findStash(run, hash) {
  const listed = await run(["stash", "list", "--format=%H"]);
  if (failed(listed)) return null;
  const index = listed.stdout.split("\n").filter(Boolean).indexOf(hash);
  return index === -1 ? null : `stash@{${index}}`;
}

export async function runPlan(run, plan) {
  let result = null;
  for (let i = 0; i < plan.steps.length; i++) {
    result = await run(rewritesTree(plan.steps[i]) ? noRecurse(plan.steps[i]) : plan.steps[i]);
    if (failed(result)) {
      return { ok: false, failedAt: i, command: plan.steps[i], result, switched: i > 0, head: await readHead(run) };
    }
  }
  return { ok: true, failedAt: null, command: null, result, switched: plan.steps.length > 0, head: await readHead(run) };
}

// A second snapshot built the same way as the backup: equal trees mean the working tree and the index hold
// everything the backup holds. `git diff <hash>` cannot tell, because the backup keeps a staged new file that
// was deleted from the working tree.
async function sameAsBackup(run, hash) {
  const snapArgs = ["stash", "create", "aidea: Smart Checkout check"];
  const snap = await run(snapArgs);
  if (failed(snap)) return { failed: failure(snapArgs, snap) };
  const now = snap.stdout.trim();
  if (!now) return { same: false };
  const treesArgs = ["rev-parse", `${now}^{tree}`, `${now}^2^{tree}`, `${hash}^{tree}`, `${hash}^2^{tree}`];
  const trees = await run(treesArgs);
  if (failed(trees)) return { failed: failure(treesArgs, trees) };
  const [tree, index, backupTree, backupIndex] = trees.stdout.split("\n");
  return { same: tree === backupTree && index === backupIndex };
}

export async function keepChanges(run, backup, { target }) {
  const storeArgs = ["stash", "store", "-m", `aidea: before Smart Checkout to ${target}`, backup.hash];
  const stored = await run(storeArgs);
  if (failed(stored)) {
    return { ok: false, storedAs: null, ref: backup.ref, refRemoved: false, failed: failure(storeArgs, stored), head: await readHead(run) };
  }
  // Looked up by hash: another program may have pushed its own entry since the store.
  const storedAs = await findStash(run, backup.hash);
  const dropArgs = dropBackupArgs(backup);
  const dropped = await run(dropArgs);
  return {
    ok: true,
    storedAs,
    ref: backup.ref,
    refRemoved: !failed(dropped),
    failed: failed(dropped) ? failure(dropArgs, dropped) : null,
    head: await readHead(run),
  };
}

export async function rollBack(run, backup, origin) {
  const steps = [
    ["reset", "--hard"],
    origin.kind === "branch" ? ["switch", origin.branch] : ["switch", "--detach", origin.hash],
    ["restore", `--source=${backup.hash}`, "--worktree", "--", "."],
    ["read-tree", `${backup.hash}^2`],
  ];
  for (let i = 0; i < steps.length; i++) {
    const result = await run(steps[i]);
    if (failed(result)) {
      return { ok: false, failedAt: i, command: steps[i], result, backupRemoved: false, cleanupFailed: null, head: await readHead(run) };
    }
  }
  const dropArgs = dropBackupArgs(backup);
  const dropped = await run(dropArgs);
  return {
    ok: true,
    failedAt: null,
    command: null,
    result: dropped,
    backupRemoved: !failed(dropped),
    cleanupFailed: failed(dropped) ? failure(dropArgs, dropped) : null,
    head: await readHead(run),
  };
}

export async function smartCheckout(run, plan, { target, token }) {
  const finish = async (outcome, fields = {}) => ({
    outcome,
    origin: null,
    head: await readHead(run),
    conflicts: [],
    backup: null,
    storedAs: null,
    indexOnly: [],
    failed: null,
    ...fields,
  });

  const probe = await probeHead(run);
  const origin = probe.head;
  if (!origin.hash) return finish("aborted", { origin, failed: failure(probe.revparseArgs, probe.revparse) });

  const label = origin.kind === "branch" ? origin.branch : origin.hash.slice(0, 7);
  const createArgs = ["stash", "create", `aidea: Smart Checkout from ${label} to ${target}`];
  const created = await run(createArgs);
  // Unresolved conflicts make this exit 1 yet still print text, so the exit code is read before the output.
  if (failed(created)) return finish("aborted", { origin, failed: failure(createArgs, created) });
  const hash = created.stdout.trim();
  if (!hash) return finish("nothing-to-carry", { origin });

  const backup = { ref: `${BACKUP_PREFIX}${token}`, hash };
  const keepArgs = ["update-ref", backup.ref, hash];
  const kept = await run(keepArgs);
  if (failed(kept)) return finish("aborted", { origin, failed: failure(keepArgs, kept) });

  const withBackup = (kept) => ({ ...backup, kept });
  const dropBackup = async () => {
    const dropArgs = dropBackupArgs(backup);
    const dropped = await run(dropArgs);
    return failed(dropped) ? failure(dropArgs, dropped) : null;
  };
  const restoreIndex = async () => {
    const args = ["read-tree", `${hash}^2`];
    const restored = await run(args);
    return failed(restored) ? failure(args, restored) : null;
  };
  const abort = async (cause, { indexCleared = false } = {}) => {
    const restoreFailed = indexCleared ? await restoreIndex() : null;
    const dropFailed = restoreFailed ? null : await dropBackup();
    return finish("aborted", {
      origin,
      failed: cause,
      restoreFailed,
      backup: withBackup(Boolean(restoreFailed || dropFailed)),
    });
  };

  const quietArgs = ["diff", "--cached", "--quiet"];
  const quiet = await run(quietArgs);
  if (quiet.code !== 0 && quiet.code !== 1) return abort(failure(quietArgs, quiet));

  let onlyInIndex = [];
  let indexCleared = false;
  if (quiet.code === 1) {
    const cachedArgs = ["diff", "--cached", "--name-only", "-z"];
    const worktreeArgs = ["diff", "--name-only", "-z"];
    const cached = await run(cachedArgs);
    if (failed(cached)) return abort(failure(cachedArgs, cached));
    const worktree = await run(worktreeArgs);
    if (failed(worktree)) return abort(failure(worktreeArgs, worktree));
    onlyInIndex = indexOnly(names(cached.stdout), names(worktree.stdout));
    const resetArgs = ["reset", "-q"];
    const reset = await run(resetArgs);
    // A failed reset may still have touched the index, so it is restored as well.
    if (failed(reset)) return abort(failure(resetArgs, reset), { indexCleared: true });
    indexCleared = true;
  }

  const [verb, ...rest] = plan.steps[0];
  // Step 4 turned staged new files into untracked ones; one that is also ignored would otherwise be overwritten silently.
  const switchArgs = [verb, "--merge", "--no-overwrite-ignore", ...rest];
  const switched = await run(switchArgs);
  if (failed(switched)) {
    const notSwitched = (fields) => finish("not-switched", { origin, failed: failure(switchArgs, switched), ...fields });
    // A killed or timed-out git may have stopped after rewriting the working tree, so nothing is touched.
    if (switched.code === -1) return notSwitched({ state: "interrupted", backup: withBackup(true) });
    const now = await readHead(run);
    if (!sameHead(now, origin)) return notSwitched({ state: "unverified", headMoved: true, backup: withBackup(true) });
    const restoreFailed = indexCleared ? await restoreIndex() : null;
    if (restoreFailed) return notSwitched({ state: "unverified", restoreFailed, backup: withBackup(true) });
    // git resets the working tree before merging the changes back, so a failure can come after files were rewritten.
    const check = await sameAsBackup(run, hash);
    if (check.failed) return notSwitched({ state: "unverified", checkFailed: check.failed, backup: withBackup(true) });
    if (!check.same) return notSwitched({ state: "changed", backup: withBackup(true) });
    const cleanupFailed = await dropBackup();
    return notSwitched({ state: "unchanged", cleanupFailed, backup: withBackup(Boolean(cleanupFailed)) });
  }

  const conflictArgs = ["diff", "--name-only", "--diff-filter=U", "-z"];
  const conflicted = await run(conflictArgs);
  // Exit 0 from `switch --merge` does not mean no conflicts, so they are listed here; on failure keep everything.
  if (failed(conflicted)) {
    return finish("conflicts", { origin, failed: failure(conflictArgs, conflicted), backup: withBackup(true) });
  }
  const conflicts = names(conflicted.stdout);
  if (conflicts.length > 0) return finish("conflicts", { origin, conflicts, backup: withBackup(true) });

  let updateFailed = null;
  for (const step of plan.steps.slice(1)) {
    const result = await run(step);
    if (failed(result)) {
      updateFailed = failure(step, result);
      break;
    }
  }

  let storedAs = null;
  let cleanupFailed = null;
  let backupKept = false;
  if (onlyInIndex.length === 0) {
    cleanupFailed = await dropBackup();
    backupKept = Boolean(cleanupFailed);
  } else {
    const stored = await keepChanges(run, backup, { target });
    storedAs = stored.storedAs;
    cleanupFailed = stored.failed;
    backupKept = !stored.refRemoved;
  }

  return finish(updateFailed ? "switched-update-failed" : "done", {
    origin,
    indexOnly: onlyInIndex,
    storedAs,
    failed: updateFailed,
    cleanupFailed,
    backup: withBackup(backupKept),
  });
}

// ---- cherry-pick, revert and merge ----

const OP_HEAD = { merge: "MERGE_HEAD", "cherry-pick": "CHERRY_PICK_HEAD", revert: "REVERT_HEAD" };
// `--continue` and `--skip` commit with the message git prepared; without this git would wait for an editor nobody sees.
const NO_EDITOR = { env: ["GIT_EDITOR=true"] };

const outcomeOf = async (run, outcome, fields = {}) => ({
  outcome,
  conflicts: [],
  backup: null,
  storedAs: null,
  failed: null,
  ...fields,
  head: await readHead(run),
});

const makeBackup = (phase, op, token, hash) => ({ ref: backupRef(phase, op, token), hash, phase, op, token });

async function readUnmerged(run) {
  const args = ["ls-files", "-u", "-z"];
  const result = await run(args);
  return failed(result) ? { failed: failure(args, result) } : { entries: parseUnmerged(result.stdout) };
}

async function changedFiles(run) {
  const found = new Set();
  for (const args of changedFilesArgs()) {
    const result = await run(args);
    if (failed(result)) return [];
    for (const name of names(result.stdout)) found.add(name);
  }
  return [...found];
}

async function blockedList(run, kind, stderr, op) {
  const listed = blockedFiles(stderr);
  if (listed.length > 0 || kind !== "tracked") return listed;
  if (op === "rebase") return changedFiles(run);
  // With anything staged, cherry-pick and revert refuse without naming files; every staged file is in the way.
  const cached = await run(["diff", "--cached", "--name-only", "-z"]);
  return failed(cached) ? [] : names(cached.stdout);
}

async function stoppedEmpty(run, op) {
  const pending = await run(["rev-parse", "-q", "--verify", OP_HEAD[op]]);
  if (failed(pending)) return false;
  const quiet = await run(["diff", "--cached", "--quiet"]);
  return quiet.code === 0;
}

const thrown = (error) => ({ code: -1, stdout: "", stderr: String(error?.message ?? error) });

// Asked through git because a linked worktree keeps its rebase state outside the directory the panel was opened in.
export async function inRebase(run, isDir) {
  for (const name of ["rebase-merge", "rebase-apply"]) {
    const args = gitPathArgs(name);
    const located = await run(args);
    if (failed(located)) return { failed: failure(args, located) };
    try {
      if (await isDir(located.stdout.trim())) return { active: true };
    } catch (error) {
      return { failed: failure(null, thrown(error)) };
    }
  }
  return { active: false };
}

const alreadyCurrent = (op, result) => (op === "rebase" ? /is up to date/ : /Already up to date/).test(`${result.stdout}\n${result.stderr}`);

// `env` reaches the operation's own git call, so a retry after saving changes runs with the same variables.
async function attempt(run, op, args, isDir, env = null) {
  const result = await run(args, env ? { env } : undefined);
  if (result.code === 0) return { outcome: "done", upToDate: alreadyCurrent(op, result) };
  const cause = failure(args, result);
  if (result.code === -1) return { outcome: "failed", failed: cause };
  let midRebase = false;
  if (op === "rebase") {
    const state = await inRebase(run, isDir);
    // The rebase's own message is what the user needs; the failed inspection is kept beside it.
    if (state.failed) return { outcome: "failed", failed: cause, stateFailed: state.failed };
    midRebase = state.active;
  }
  const kind = midRebase ? "other" : blockedBy(result.stderr);
  if (kind !== "other") return { outcome: "blocked", kind, files: await blockedList(run, kind, result.stderr, op), failed: cause };
  const unmerged = await readUnmerged(run);
  if (unmerged.failed) return { outcome: "failed", failed: cause };
  if (unmerged.entries.length > 0) return { outcome: "conflicts", conflicts: unmerged.entries };
  if (midRebase) return { outcome: "stopped", failed: cause };
  // git stops with exit 1, no conflicts and nothing staged when the commit's changes are already there.
  if ((op === "cherry-pick" || op === "revert") && (await stoppedEmpty(run, op))) {
    const skipArgs = sequenceArgs(op, "skip");
    const skipped = await run(skipArgs, NO_EDITOR);
    if (failed(skipped)) return { outcome: "failed", failed: failure(skipArgs, skipped) };
    return { outcome: "already-applied" };
  }
  return { outcome: "failed", failed: cause };
}

export async function applyChange(run, { op, args, label, env = null }, isDir) {
  const { outcome, ...fields } = await attempt(run, op, args, isDir, env);
  return outcomeOf(run, outcome, { label, ...fields });
}

// A ref is moved by adding the new name before deleting the old one, so the snapshot always has at least one.
// When the old one is still there after a failed delete the new one is taken back: two live refs would let Restore
// Changes apply twice. A failed delete may have happened anyway (a timeout), so the old ref is checked first; when the
// check itself fails both are kept, since a duplicate can be cleaned up and a lost ref cannot.
async function moveBackup(run, backup, phase) {
  const to = makeBackup(phase, backup.op, backup.token, backup.hash);
  const addArgs = ["update-ref", to.ref, backup.hash];
  const added = await run(addArgs);
  if (failed(added)) return { failed: failure(addArgs, added) };
  const dropArgs = dropBackupArgs(backup);
  const dropped = await run(dropArgs);
  if (failed(dropped)) {
    const old = await run(["rev-parse", "-q", "--verify", backup.ref]);
    if (old.code === 1 && old.stdout.trim() === "") return { backup: to };
    if (old.code === 0 && old.stdout.trim() === backup.hash) await run(dropBackupArgs(to));
    return { failed: failure(dropArgs, dropped) };
  }
  return { backup: to };
}

// The saving rule: the backup ref goes only after anything that exists solely in the snapshot's index is in the stash
// list. The index was reset before the operation, so this is read from the snapshot rather than the working tree.
async function settleBackup(run, backup) {
  const stagedArgs = ["diff", "--name-only", "--no-renames", "-z", `${backup.hash}^`, `${backup.hash}^2`];
  const changedArgs = ["diff", "--name-only", "--no-renames", "-z", `${backup.hash}^2`, backup.hash];
  const kept = (cause) => ({ storedAs: null, indexOnly: [], cleanupFailed: cause, backup: { ...backup, kept: true } });
  const staged = await run(stagedArgs);
  if (failed(staged)) return kept(failure(stagedArgs, staged));
  const changed = await run(changedArgs);
  if (failed(changed)) return kept(failure(changedArgs, changed));
  const onlyInIndex = indexOnly(names(staged.stdout), names(changed.stdout));
  if (onlyInIndex.length === 0) {
    const dropArgs = dropBackupArgs(backup);
    const dropped = await run(dropArgs);
    const cleanupFailed = failed(dropped) ? failure(dropArgs, dropped) : null;
    return { storedAs: null, indexOnly: [], cleanupFailed, backup: { ...backup, kept: Boolean(cleanupFailed) } };
  }
  const stored = await stashBackup(run, backup, backup.op);
  return {
    storedAs: stored.storedAs,
    indexOnly: onlyInIndex,
    cleanupFailed: stored.failed,
    backup: { ...backup, kept: !stored.refRemoved },
  };
}

export async function stashBackup(run, backup, op) {
  const storeArgs = ["stash", "store", "-m", `aidea: before ${op ?? backup.op}`, backup.hash];
  const stored = await run(storeArgs);
  if (failed(stored)) {
    return outcomeOf(run, "failed", { backup, refRemoved: false, failed: failure(storeArgs, stored) });
  }
  // Looked up by hash: another program may have pushed its own entry since the store.
  const storedAs = await findStash(run, backup.hash);
  const dropArgs = dropBackupArgs(backup);
  const dropped = await run(dropArgs);
  return outcomeOf(run, "stored", {
    backup,
    storedAs,
    refRemoved: !failed(dropped),
    failed: failed(dropped) ? failure(dropArgs, dropped) : null,
  });
}

export async function settleApplying(run, backup) {
  const diff = await run(["diff", "--quiet", "HEAD"]);
  const unmerged = await readUnmerged(run);
  if (diff.code === 0 && !unmerged.failed && unmerged.entries.length === 0) {
    // What the user chose to discard must not come back by itself, so it never waits in saved/.
    if (backup.op === "reset" || backup.op === "checkout") {
      const back = await moveToDiscarded(run, backup);
      return back.failed ? { outcome: "uncertain", backup } : { outcome: "discarded", backup: back.backup };
    }
    const moved = await moveBackup(run, backup, "saved");
    if (!moved.failed) return { outcome: "saved", backup: moved.backup };
  }
  // Part of the snapshot may already be in the working tree, so applying it again or dropping it could lose changes.
  return { outcome: "uncertain", backup };
}

// Unmerged entries that are not the restore's own would land on the restore screen, and Done would then drop the backup
// although `git stash apply` never wrote it. A pending operation would be lost to the reset before a retry.
export async function cleanStart(run, isDir) {
  const unmerged = await readUnmerged(run);
  if (unmerged.failed) return { failed: unmerged.failed };
  if (unmerged.entries.length > 0) return { clean: false };
  for (const name of Object.values(OP_HEAD)) {
    const args = ["rev-parse", "-q", "--verify", name];
    const pending = await run(args);
    if (pending.code === 0) return { clean: false };
    if (pending.code !== 1) return { failed: failure(args, pending) };
  }
  const rebasing = await inRebase(run, isDir);
  if (rebasing.failed) return { failed: rebasing.failed };
  if (rebasing.active) return { clean: false };
  return { clean: true };
}

export async function restoreChanges(run, backup, isDir) {
  // From restoring/ the snapshot is already in the working tree; from applying/ nobody knows how much of it is.
  if (backup.phase !== "saved") return outcomeOf(run, "wrong-phase", { backup });
  const start = await cleanStart(run, isDir);
  if (start.failed) return outcomeOf(run, "saved", { backup, failed: start.failed });
  if (!start.clean) return outcomeOf(run, "not-clean", { backup });
  const applying = await moveBackup(run, backup, "applying");
  if (applying.failed) return outcomeOf(run, "saved", { backup, failed: applying.failed });

  return applyStashed(run, applying.backup, (from) => moveBackup(run, from, "saved"), "saved");
}

// Shared by both Restore Changes flows; they differ only in where a snapshot that git refused to apply waits.
async function applyStashed(run, applying, moveBack, backOutcome) {
  const stashApplyArgs = ["stash", "apply", applying.hash];
  const applied = await run(stashApplyArgs);
  if (applied.code === 0) return outcomeOf(run, "done", await settleBackup(run, applying));
  const cause = failure(stashApplyArgs, applied);
  // git checks for files in the way before it writes anything, so the snapshot can go back to waiting.
  if (applied.code !== -1 && blockedBy(applied.stderr) !== "other") {
    const back = await moveBack(applying);
    if (!back.failed) return outcomeOf(run, backOutcome, { backup: back.backup, failed: cause });
  }
  if (applied.code !== -1) {
    const unmerged = await readUnmerged(run);
    if (!unmerged.failed && unmerged.entries.length > 0) {
      const restoring = await moveBackup(run, applying, "restoring");
      if (restoring.failed) {
        return outcomeOf(run, "uncertain", { conflicts: unmerged.entries, backup: applying, failed: restoring.failed });
      }
      return outcomeOf(run, "restore-conflicts", { conflicts: unmerged.entries, backup: restoring.backup });
    }
  }
  const settled = await settleApplying(run, applying);
  return outcomeOf(run, settled.outcome, { backup: settled.backup, failed: cause });
}

export async function applyWithChangesSaved(run, { op, args, label, token, env = null }, isDir) {
  const createArgs = ["stash", "create", `aidea: before ${op} ${label}`];
  const created = await run(createArgs);
  if (failed(created)) return outcomeOf(run, "failed", { label, failed: failure(createArgs, created) });
  const hash = created.stdout.trim();
  if (!hash) return applyChange(run, { op, args, label, env }, isDir);

  const backup = makeBackup("saved", op, token, hash);
  const keepArgs = ["update-ref", backup.ref, hash];
  const kept = await run(keepArgs);
  if (failed(kept)) return outcomeOf(run, "failed", { label, failed: failure(keepArgs, kept) });

  // The reset would end an operation in progress; nothing has been changed yet, so the snapshot is not needed.
  const start = await cleanStart(run, isDir);
  if (!start.clean) {
    const dropArgs = dropBackupArgs(backup);
    const dropped = await run(dropArgs);
    const cleanupFailed = failed(dropped) ? failure(dropArgs, dropped) : null;
    return outcomeOf(run, start.failed ? "failed" : "not-clean", {
      label, backup: cleanupFailed ? backup : null, failed: start.failed ?? null, cleanupFailed,
    });
  }

  const resetArgs = ["reset", "-q", "--hard"];
  const reset = await run(resetArgs);
  // From here on a failure leaves the working tree alone: the backup in saved/ is the way back.
  if (failed(reset)) return outcomeOf(run, "failed", { label, backup, failed: failure(resetArgs, reset) });

  const { outcome, ...fields } = await attempt(run, op, args, isDir, env);
  if (outcome === "conflicts" || outcome === "stopped") {
    return outcomeOf(run, "waiting", { label, conflicts: fields.conflicts ?? [], backup, failed: fields.failed ?? null });
  }
  if (outcome === "done" || outcome === "already-applied") {
    const restored = await restoreChanges(run, backup, isDir);
    return {
      ...restored,
      outcome: restored.outcome === "done" ? "done-restored" : restored.outcome,
      label,
      applied: true,
      alreadyApplied: outcome === "already-applied",
      upToDate: fields.upToDate ?? false,
    };
  }
  return outcomeOf(run, "failed", { label, backup, failed: fields.failed, kind: fields.kind ?? null });
}

export async function keepSide(run, entry, side, mode) {
  for (const step of acceptSteps(side, entry, mode)) {
    const result = await run(step);
    if (failed(result)) return { ok: false, failed: failure(step, result) };
  }
  return { ok: true, failed: null };
}

// With both sides present a missing content means the read failed, not that a side deleted the file.
const checkEntry = (entry, content) => (content === null && entry.stages.includes(2) && entry.stages.includes(3)
  ? { ok: false, reason: "unreadable" }
  : resolvable(entry, content));

export async function finishRestore(run, backup, entries) {
  if (backup.phase !== "restoring") return outcomeOf(run, "wrong-phase", { backup });
  const refused = entries
    .map((entry) => ({ path: entry.path, check: checkEntry(entry, entry.content) }))
    .filter(({ check }) => !check.ok)
    .map(({ path, check }) => ({ path, reason: check.reason }));
  if (refused.length > 0) return outcomeOf(run, "refused", { refused, backup });

  // `git add` would stage the file and `git restore --staged` fails on a deleted side, so reset takes it out of the conflict.
  if (entries.length > 0) {
    const resetArgs = ["reset", "-q", "--", ...entries.map((entry) => literal(entry.path))];
    const reset = await run(resetArgs);
    if (failed(reset)) return outcomeOf(run, "failed", { backup, failed: failure(resetArgs, reset) });
  }
  const unmerged = await readUnmerged(run);
  if (unmerged.failed) return outcomeOf(run, "failed", { backup, failed: unmerged.failed });
  if (unmerged.entries.length > 0) {
    const left = unmerged.entries.map((entry) => ({ path: entry.path, reason: "conflicted" }));
    return outcomeOf(run, "refused", { refused: left, conflicts: unmerged.entries, backup });
  }

  // A conflicted `git stash apply` stages the files it merged cleanly, while a clean one leaves changes unstaged and
  // only new files staged; the same is done here so Done ends like a clean restore.
  const touchedArgs = ["diff", "--name-only", "--no-renames", "-z", `${backup.hash}^`, backup.hash];
  const stagedArgs = ["diff", "--cached", "--name-only", "--no-renames", "--diff-filter=a", "-z"];
  const touched = await run(touchedArgs);
  if (failed(touched)) return outcomeOf(run, "failed", { backup, failed: failure(touchedArgs, touched) });
  const staged = await run(stagedArgs);
  if (failed(staged)) return outcomeOf(run, "failed", { backup, failed: failure(stagedArgs, staged) });
  const restaged = indexOnly(names(staged.stdout), names(touched.stdout));
  if (restaged.length > 0) {
    const unstageArgs = ["reset", "-q", "--", ...restaged.map(literal)];
    const unstaged = await run(unstageArgs);
    if (failed(unstaged)) return outcomeOf(run, "failed", { backup, failed: failure(unstageArgs, unstaged) });
  }

  const settled = await settleBackup(run, backup);
  return outcomeOf(run, "done", settled);
}

async function readContent(readFile, path) {
  try {
    return (await readFile(path)) ?? null;
  } catch {
    return null;
  }
}

export async function continueOp(run, op, { readFile, isDir }) {
  const unmerged = await readUnmerged(run);
  if (unmerged.failed) return outcomeOf(run, "failed", { failed: unmerged.failed });
  const refused = [];
  for (const entry of unmerged.entries) {
    const check = checkEntry(entry, await readContent(readFile, entry.path));
    if (!check.ok) refused.push({ path: entry.path, reason: check.reason });
  }
  if (refused.length > 0) return outcomeOf(run, "refused", { refused, conflicts: unmerged.entries });

  if (unmerged.entries.length > 0) {
    const addArgs = ["add", "--", ...unmerged.entries.map((entry) => literal(entry.path))];
    const added = await run(addArgs);
    if (failed(added)) return outcomeOf(run, "failed", { failed: failure(addArgs, added) });
  }
  // `--continue` on an empty cherry-pick or revert exits 1 and leaves the operation in progress. A merge always has two
  // parents, and a rebase drops a commit that became empty by itself.
  if (op === "cherry-pick" || op === "revert") {
    const quietArgs = ["diff", "--cached", "--quiet"];
    const quiet = await run(quietArgs);
    if (quiet.code === 0) return outcomeOf(run, "empty");
    if (quiet.code !== 1) return outcomeOf(run, "failed", { failed: failure(quietArgs, quiet) });
  }
  return sequence(run, op, "continue", isDir);
}

async function sequence(run, op, action, isDir) {
  const args = sequenceArgs(op, action);
  const result = await run(args, NO_EDITOR);
  if (result.code === 0) return outcomeOf(run, "done");
  const cause = failure(args, result);
  // A sequence of several commits stops again on the next one that conflicts.
  if (result.code !== -1) {
    const unmerged = await readUnmerged(run);
    if (!unmerged.failed && unmerged.entries.length > 0) {
      return outcomeOf(run, "conflicts", { conflicts: unmerged.entries, failed: cause });
    }
    if (op === "rebase") {
      const state = await inRebase(run, isDir);
      if (state.failed) return outcomeOf(run, "failed", { failed: state.failed });
      if (state.active) return outcomeOf(run, "stopped", { failed: cause });
    }
  }
  return outcomeOf(run, "failed", { failed: cause });
}

export const endOp = (run, op, action, isDir) => sequence(run, op, action, isDir);

// ---- discarding: reset, Force Checkout, drop commit and the backups of discarded changes ----

async function readRefs(run, prefix, parse) {
  const args = ["for-each-ref", "--sort=-committerdate", "--format=%(refname)%00%(objectname)", prefix];
  const listed = await run(args);
  if (failed(listed)) return { ok: false, failed: failure(args, listed) };
  const items = listed.stdout
    .split("\n")
    .filter(Boolean)
    .map((line) => {
      const [ref, hash] = line.split("\0");
      const info = parse(ref);
      return info ? { ref, hash, ...info } : null;
    })
    .filter(Boolean);
  return { ok: true, items };
}

// A failed read is never an empty list: callers that write must not act on "no backups" they did not see.
export const readBackupRefs = (run) => readRefs(run, "refs/aidea/apply/", backupInfo);
export const readDiscarded = (run) => readRefs(run, "refs/aidea/discarded/", discardedInfo);

export async function freshStart(run, head, isDir) {
  const now = await readHead(run);
  if (!sameHead(now, head)) return { ok: false, outcome: "moved" };
  const start = await cleanStart(run, isDir);
  if (start.failed) return { ok: false, outcome: "failed", failed: start.failed };
  if (!start.clean) return { ok: false, outcome: "not-clean" };
  const backups = await readBackupRefs(run);
  if (!backups.ok) return { ok: false, outcome: "failed", failed: backups.failed };
  if (backups.items.some((backup) => backup.phase !== "saved")) return { ok: false, outcome: "not-clean" };
  return { ok: true };
}

export async function reconcileDuplicates(run, duplicates) {
  const settled = [];
  const conflicts = [];
  for (const pair of duplicates) {
    // The pair may have been read before an operation that moved the apply/ ref on; then discarded/ is the only copy left.
    const kept = await run(["rev-parse", "-q", "--verify", pair.apply.ref]);
    if (failed(kept) || kept.stdout.trim() !== pair.apply.hash) {
      conflicts.push(pair);
      continue;
    }
    const dropped = await run(dropBackupArgs(pair.discarded));
    (failed(dropped) ? conflicts : settled).push(pair);
  }
  return { settled, conflicts };
}

// Only the first of the two ref changes carries an old value: moving towards applying/ must never land on a name that is
// already taken, while moving back has to be able to finish a move that was interrupted.
async function moveToApplying(run, backup) {
  const to = makeBackup("applying", backup.op, backup.token, backup.hash);
  const addArgs = ["update-ref", to.ref, backup.hash, ""];
  const added = await run(addArgs);
  if (failed(added)) return { failed: failure(addArgs, added) };
  const dropArgs = dropBackupArgs(backup);
  const dropped = await run(dropArgs);
  if (failed(dropped)) return { failed: failure(dropArgs, dropped) };
  return { backup: to };
}

async function moveToDiscarded(run, backup) {
  const to = { ref: discardedRef(backup.op, backup.token), hash: backup.hash, op: backup.op, token: backup.token };
  const addArgs = ["update-ref", to.ref, backup.hash];
  const added = await run(addArgs);
  if (failed(added)) return { failed: failure(addArgs, added) };
  const dropArgs = dropBackupArgs(backup);
  const dropped = await run(dropArgs);
  if (failed(dropped)) return { failed: failure(dropArgs, dropped) };
  return { backup: to };
}

export async function deleteDiscarded(run, backup) {
  const args = dropBackupArgs(backup);
  const dropped = await run(args);
  return { ok: !failed(dropped), failed: failed(dropped) ? failure(args, dropped) : null };
}

async function readListing(run, args) {
  const result = await run(args);
  if (failed(result)) return { ok: false, failed: failure(args, result) };
  // Herdr's exec has no truncation marker, so a listing this large cannot be trusted to be complete.
  if (outputMayBeCut(result.stdout)) {
    return { ok: false, failed: failure(args, { code: -1, stdout: "", stderr: "The output is too large to be sure it is complete" }) };
  }
  return { ok: true, stdout: result.stdout };
}

const treeEntry = (entry) => {
  const tab = entry.indexOf("\t");
  return { mode: entry.slice(0, tab).split(" ")[0], path: entry.slice(tab + 1) };
};

export async function untrackedInTheWay(run, target) {
  const othersArgs = ["ls-files", "--others", "--directory", "--no-empty-directory", "-z"];
  const others = await readListing(run, othersArgs);
  if (!others.ok) return others;
  const staged = await readListing(run, ["ls-files", "--stage", "-z"]);
  if (!staged.ok) return staged;
  // Neither the untracked listing nor `git stash create` sees inside a submodule, so each one counts as a nested repo.
  const indexLinks = new Set(names(staged.stdout).map(treeEntry).filter((e) => e.mode === "160000").map((e) => `${e.path}/`));
  const untracked = [...new Set([...names(others.stdout), ...indexLinks])];
  if (untracked.length === 0) return { ok: true, paths: [] };

  const tree = await readListing(run, ["ls-tree", "-r", "-z", "--full-tree", target]);
  if (!tree.ok) return tree;
  const entries = names(tree.stdout).map(treeEntry);
  const targetPaths = {
    paths: entries.filter((e) => e.mode !== "160000").map((e) => e.path),
    gitlinks: entries.filter((e) => e.mode === "160000").map((e) => e.path),
  };

  const first = pathClashes(untracked, targetPaths);
  const found = new Set(first.clashes);
  const expand = [];
  for (const entry of first.expand) (indexLinks.has(entry) ? found.add(entry) : expand.push(entry));
  // One round only: git lists a nested repo inside an expanded folder as a folder again, and that is not opened further.
  for (const dir of expand) {
    const inside = await readListing(run, ["ls-files", "--others", "-z", "--", literal(dir)]);
    if (!inside.ok) return inside;
    const second = pathClashes(names(inside.stdout), targetPaths);
    for (const entry of [...second.clashes, ...second.expand]) found.add(entry);
  }
  return { ok: true, paths: [...found] };
}

// The command's exit code does not say whether the working tree was touched, so a backup goes only when HEAD and both
// trees are provably as before.
export async function settleDiscard(run, backup, head) {
  const now = await readHead(run);
  if (!sameHead(now, head)) return { kept: true };
  const check = await sameAsBackup(run, backup.hash);
  if (check.failed || !check.same) return { kept: true };
  const dropped = await run(dropBackupArgs(backup));
  return { kept: failed(dropped) };
}

async function keepDiscarded(run, op, token) {
  const createArgs = ["stash", "create", `aidea: before ${op}`];
  const created = await run(createArgs);
  if (failed(created)) return { failed: failure(createArgs, created) };
  const hash = created.stdout.trim();
  if (!hash) return { backup: null };
  const backup = { ref: discardedRef(op, token), hash, op, token };
  // The empty old value refuses to overwrite a backup that already has this name.
  const keepArgs = ["update-ref", backup.ref, hash, ""];
  const kept = await run(keepArgs);
  if (failed(kept)) return { failed: failure(keepArgs, kept) };
  return { backup };
}

const startRefusal = (run, start) => outcomeOf(run, start.outcome, { failed: start.failed ?? null });

export async function resetTo(run, { hash, mode, head, token }, isDir) {
  const start = await freshStart(run, head, isDir);
  if (!start.ok) return startRefusal(run, start);

  let backup = null;
  if (mode === "hard") {
    const clash = await untrackedInTheWay(run, hash);
    if (!clash.ok) return outcomeOf(run, "failed", { failed: clash.failed });
    if (clash.paths.length > 0) return outcomeOf(run, "untracked", { paths: clash.paths });
    const kept = await keepDiscarded(run, "reset", token);
    if (kept.failed) return outcomeOf(run, "failed", { failed: kept.failed });
    backup = kept.backup;
  }

  const shown = resetArgs(mode, hash);
  const result = await run(noRecurse(shown));
  if (result.code === 0) return outcomeOf(run, "done", { was: head.hash, backup: backup && { ...backup, kept: true } });

  let outcome = "failed";
  const untrackedStop = /Untracked working tree file/.test(result.stderr);
  if (mode === "keep" && !untrackedStop && /not uptodate|would be overwritten/.test(result.stderr)) outcome = "blocked";
  let kept = true;
  if (backup && result.code !== -1) kept = (await settleDiscard(run, backup, head)).kept;
  return outcomeOf(run, outcome, { failed: failure(shown, result), backup: backup && { ...backup, kept } });
}

const refName = (name, prefix) => (name.startsWith("refs/") ? name : `${prefix}${name}`);

export async function refsUnchanged(run, { local, remote, localHash, remoteHash }) {
  const read = async (ref) => {
    const result = await run(["rev-parse", "-q", "--verify", `${ref}^{commit}`]);
    return result.code === 0 ? result.stdout.trim() : null;
  };
  if ((await read(refName(local, "refs/heads/"))) !== localHash) return false;
  if (!remote) return false;
  return (await read(refName(remote, "refs/remotes/"))) === remoteHash;
}

const validForcePlan = (plan) => Boolean(plan)
  && Array.isArray(plan.steps)
  && plan.steps.length > 0
  && Array.isArray(plan.steps[0])
  && plan.steps[0].length > 0
  && Array.isArray(plan.targets)
  && plan.targets.length > 0;

export async function forceCheckout(run, plan, { head, token }, isDir) {
  const refuse = (outcome, fields = {}) => outcomeOf(run, outcome, { switched: false, ...fields });
  // The untracked-file check works from the targets; a plan without them must not get around it.
  if (!validForcePlan(plan)) {
    return refuse("failed", { failed: failure(null, thrown(new Error("The checkout plan has no steps or no targets to check"))) });
  }
  const start = await freshStart(run, head, isDir);
  if (!start.ok) return refuse(start.outcome, { failed: start.failed ?? null });
  if (plan.expect) {
    // Both refs are checked or nothing is: a half check would let a moved remote branch through unnoticed.
    if (!plan.expect.remoteRef || !plan.moves) {
      return refuse("failed", { failed: failure(null, thrown(new Error("The checkout plan lacks the refs to verify"))) });
    }
    const same = await refsUnchanged(run, {
      local: plan.moves,
      remote: plan.expect.remoteRef,
      localHash: plan.expect.local,
      remoteHash: plan.expect.remote,
    });
    if (!same) return refuse("changed");
  }

  const paths = [];
  for (const target of plan.targets) {
    const clash = await untrackedInTheWay(run, target);
    if (!clash.ok) return refuse("failed", { failed: clash.failed });
    for (const path of clash.paths) if (!paths.includes(path)) paths.push(path);
  }
  if (paths.length > 0) return refuse("untracked", { paths });

  const kept = await keepDiscarded(run, "checkout", token);
  if (kept.failed) return refuse("failed", { failed: kept.failed });
  const backup = kept.backup;

  const ran = await runPlan(run, forcePlan(plan));
  if (ran.ok) return outcomeOf(run, "done", { switched: true, backup: backup && { ...backup, kept: true } });
  const switched = ran.switched || !sameHead(ran.head, head);
  let stays = true;
  if (backup && ran.failedAt === 0 && ran.result.code !== -1) stays = (await settleDiscard(run, backup, head)).kept;
  return outcomeOf(run, "failed", {
    failed: failure(ran.command, ran.result),
    failedAt: ran.failedAt,
    switched,
    backup: backup && { ...backup, kept: stays },
  });
}

export async function restoreDiscarded(run, backup, isDir) {
  const start = await cleanStart(run, isDir);
  if (start.failed) return outcomeOf(run, "discarded", { backup, failed: start.failed });
  if (!start.clean) return outcomeOf(run, "not-clean", { backup });
  const applying = await moveToApplying(run, backup);
  if (applying.failed) return outcomeOf(run, "discarded", { backup, failed: applying.failed });

  return applyStashed(run, applying.backup, (from) => moveToDiscarded(run, from), "discarded");
}

// ---- editing commits: Edit Commit Message, Squash Commits, Drop Commits ----

const refusal = (reason, fields = {}) => ({ ok: false, reason, ...fields });
const linesOf = (stdout) => stdout.split("\n").filter(Boolean);

async function protectedContaining(run, hash) {
  const containingArgs = ["for-each-ref", "--format=%(refname:lstrip=2)", "--contains", hash, "refs/remotes"];
  const containing = await run(containingArgs);
  if (failed(containing)) return { failed: failure(containingArgs, containing) };
  const remotesArgs = ["remote"];
  const remotes = await run(remotesArgs);
  if (failed(remotes)) return { failed: failure(remotesArgs, remotes) };
  return { protectedBy: protectedIn(linesOf(containing.stdout), linesOf(remotes.stdout)) };
}

// Only the oldest rewritten commit is looked up: anything newer on a protected branch would have brought it along.
async function rewrittenProtected(run, base, newHead) {
  const args = ["rev-list", "--reverse", "--first-parent", base ? `${base}..${newHead}` : newHead];
  const listed = await run(args);
  if (failed(listed)) return { failed: failure(args, listed) };
  const [oldest] = linesOf(listed.stdout);
  return oldest ? protectedContaining(run, oldest) : { protectedBy: null };
}

// `head` left out (a drop) compares only the branch name, as Drop Commit always has.
async function startsFrom(run, { branch, head }, isDir, changed) {
  const now = await readHead(run);
  if (now.kind !== "branch" || now.branch !== branch) return refusal(changed);
  if (head !== undefined && now.hash !== head) return refusal(changed);
  const start = await freshStart(run, now, isDir);
  if (start.ok) return { ok: true, head: now };
  if (start.outcome === "failed") return refusal("failed", { failed: start.failed });
  return refusal(start.outcome === "moved" ? changed : start.outcome);
}

export async function editChecks(run, { branch, head, hashes, kind }, isDir) {
  const changed = kind === "drop" ? "moved" : "changed";
  if (kind !== "drop" && (head === null || head === undefined)) return refusal(changed);
  const start = await startsFrom(run, { branch, head }, isDir, changed);
  if (!start.ok) return start;
  const tip = start.head.hash;
  const single = hashes.length === 1;

  const parentsArgs = ["rev-list", "--no-walk", "--parents", ...hashes];
  const listed = await run(parentsArgs);
  if (failed(listed)) return refusal("failed", { failed: failure(parentsArgs, listed) });
  const shape = selectionShape(parseParents(listed.stdout), hashes);
  // Only the message of a merge commit at HEAD can change: nothing after it has to be redone on top of two parents.
  const merge = shape.merges.find((c) => !(kind === "reword" && c.hash === tip));
  if (merge) return refusal("merge-commit", { hash: merge.hash, parents: merge.parents.length });
  if (kind !== "reword" && shape.roots.length) return refusal("root", { hash: shape.roots[0].hash, parents: 0 });

  let oldest = hashes[0];
  if (single) {
    const ancestorArgs = ["merge-base", "--is-ancestor", oldest, tip];
    const ancestor = await run(ancestorArgs);
    if (ancestor.code === 1) return refusal("not-ancestor");
    if (ancestor.code !== 0) return refusal("failed", { failed: failure(ancestorArgs, ancestor) });
  } else {
    const outsideArgs = ["rev-list", "--count", ...hashes, `^${tip}`];
    const outside = await run(outsideArgs);
    if (failed(outside)) return refusal("failed", { failed: failure(outsideArgs, outside) });
    if (Number(outside.stdout.trim()) > 0) return refusal("not-ancestor");
    // On one line the octopus base is the oldest selected commit; off it, the fork point, which is not selected.
    const octopusArgs = ["merge-base", "--octopus", ...hashes];
    const octopus = await run(octopusArgs);
    if (failed(octopus)) return refusal("failed", { failed: failure(octopusArgs, octopus) });
    const found = octopus.stdout.trim();
    if (!hashes.includes(found)) return refusal("merges");
    oldest = shape.adjacent ? shape.oldest : found;
  }

  const guard = await protectedContaining(run, oldest);
  if (guard.failed) return refusal("failed", { failed: guard.failed });
  if (guard.protectedBy) return refusal("protected", { protectedBy: guard.protectedBy });

  const mergesArgs = ["rev-list", "--count", "--merges", `${oldest}..${tip}`];
  const merges = await run(mergesArgs);
  if (failed(merges)) return refusal("failed", { failed: failure(mergesArgs, merges) });
  if (Number(merges.stdout.trim()) > 0) return refusal("merges");
  if (kind === "squash" && !shape.adjacent) return refusal("not-adjacent");
  // A drop needs no chain: the rebase from the parent of the oldest replays the rest itself.
  if (kind === "drop") return { ok: true, oldHead: tip, oldest };

  const newest = single ? hashes[0] : shape.newest;
  const chainArgs = ["rev-list", "--first-parent", "--reverse", `${newest}..${tip}`];
  const chain = await run(chainArgs);
  if (failed(chain)) return refusal("failed", { failed: failure(chainArgs, chain) });
  return { ok: true, oldHead: tip, oldest, newest, chain: linesOf(chain.stdout) };
}

export const dropChecks = (run, { branch, hashes }, isDir) => editChecks(run, { branch, hashes, kind: "drop" }, isDir);

// Decided only from the branch as read back: a non-zero exit can come after the swap took effect (a killed git, or a
// reference-transaction hook that moved the branch on), so the exit code says nothing either way.
async function swapBranch(run, branch, from, to, reflog) {
  const args = ["update-ref", "-m", reflog, `refs/heads/${branch}`, to, from];
  const result = await run(args);
  if (result.code === 0) return { outcome: "done", updateRef: null };
  const cause = failure(args, result);
  const readArgs = ["rev-parse", "--verify", "--quiet", `refs/heads/${branch}`];
  const reread = await run(readArgs);
  const current = reread.code === 0 ? reread.stdout.trim() : "";
  if (!current) return { outcome: "uncertain", current: null, failed: cause, rereadFailed: failure(readArgs, reread) };
  // Compared with `from` first: when the rewrite came out identical, a branch that is still there did not move.
  if (current === from) return { outcome: "failed", failed: cause };
  if (current === to) return { outcome: "done", updateRef: cause };
  return { outcome: "uncertain", current, failed: cause, rereadFailed: null };
}

const HOOK_STDIN_GIT = [2, 40, 0];
const MISMATCH = "A rewritten commit did not come out as expected. Nothing was changed.";

const blocked = (text) => ({ outcome: "refused", reason: "blocked", text });
const failedWith = (cause, fields = {}) => ({ outcome: "failed", failed: cause, ...fields });
const shFailure = (args, result) => failure(["sh", ...args], result);
const withoutNewline = (stdout) => stdout.replace(/\n$/, "");

async function rewriteSettings(run, io) {
  const signArgs = ["config", "--type=bool", "--get", "commit.gpgSign"];
  const sign = await run(signArgs);
  if (sign.code !== 0 && sign.code !== 1) return { failed: failure(signArgs, sign) };

  const encodingArgs = ["config", "--get", "i18n.commitEncoding"];
  const encoding = await run(encodingArgs);
  if (encoding.code !== 0 && encoding.code !== 1) return { failed: failure(encodingArgs, encoding) };
  const value = encoding.code === 0 ? encoding.stdout.trim() : "";
  // commit-tree writes an encoding header from this setting although the message it gets is UTF-8.
  if (value && !/^utf-?8$/i.test(value)) return { text: `i18n.commitEncoding is ${value}; only UTF-8 is supported here.` };

  const versionArgs = ["version"];
  const version = await run(versionArgs);
  if (failed(version)) return { failed: failure(versionArgs, version) };
  const parsed = parseGitVersion(version.stdout);
  let runHook = true;
  // `git hook run --to-stdin` came with 2.40; before that a hook that would run must not be skipped silently.
  if (!parsed || !versionAtLeast(parsed, HOOK_STDIN_GIT)) {
    const pathArgs = ["rev-parse", "--git-path", "hooks/post-rewrite"];
    const located = await run(pathArgs);
    if (failed(located)) return { failed: failure(pathArgs, located) };
    const checkArgs = ["-c", 'test -f "$1" && test -x "$1"', "sh", withoutNewline(located.stdout)];
    const check = await io.sh(checkArgs);
    if (check.code === 0) {
      const found = version.stdout.trim().replace(/^git version /, "");
      return { text: `This repository has a post-rewrite hook; running it here needs git 2.40 or later (found ${found}).` };
    }
    // Only a clear "no such executable file" counts as no hook; a check that could not run says nothing.
    if (check.code !== 1) return { failed: shFailure(checkArgs, check) };
    runHook = false;
  }
  return { sign: sign.code === 0 && sign.stdout.trim() === "true", runHook };
}

async function readCommit(run, hash) {
  const args = ["cat-file", "commit", hash];
  const result = await run(args);
  if (failed(result)) return { failed: failure(args, result) };
  const parsed = parseCommitObject(result.stdout);
  const block = rewriteBlock(parsed, hash);
  return block ? { text: block } : { commit: { hash, ...parsed } };
}

// Read back and compared because git may quietly change what it was given, such as spaces around an author name.
async function writeCommit(run, spec, sign) {
  const args = ["commit-tree", spec.tree, ...spec.parents.flatMap((p) => ["-p", p]), "-m", spec.message, ...(sign ? ["-S"] : [])];
  const env = [`GIT_AUTHOR_NAME=${spec.author.name}`, `GIT_AUTHOR_EMAIL=${spec.author.email}`, `GIT_AUTHOR_DATE=@${spec.author.when}`];
  const made = await run(args, { env });
  if (failed(made)) return { failed: failure(args, made) };
  const readArgs = ["cat-file", "commit", made.stdout.trim()];
  const back = await run(readArgs);
  if (failed(back)) return { failed: failure(readArgs, back) };
  const got = parseCommitObject(back.stdout);
  const same = got.tree === spec.tree
    && sameList(got.parents, spec.parents)
    && got.authorLine === spec.authorLine
    && got.message === spec.message;
  return same ? { hash: made.stdout.trim() } : { failed: failure(readArgs, back), mismatch: true };
}

const redo = (commit, parents, message = commit.message) => ({
  tree: commit.tree,
  parents,
  author: commit.author,
  authorLine: commit.authorLine,
  message,
});

async function readAll(run, hashes) {
  const commits = [];
  for (const hash of hashes) {
    const read = await readCommit(run, hash);
    if (!read.commit) return read;
    commits.push(read.commit);
  }
  return { commits };
}

const removeMap = (io, file) => io.sh(["-c", 'exec rm -f -- "$1"', "sh", file]);

async function afterMove(run, io, file, runHook) {
  const notesArgs = ["-c", 'exec git notes copy --for-rewrite=rebase --stdin < "$1"', "sh", file];
  const notes = await io.sh(notesArgs);
  let hook = null;
  if (runHook) {
    const hookArgs = ["hook", "run", "--ignore-missing", `--to-stdin=${file}`, "post-rewrite", "--", "rebase"];
    const ran = await run(hookArgs);
    if (failed(ran)) hook = failure(hookArgs, ran);
  }
  return { notes: failed(notes) ? shFailure(notesArgs, notes) : null, hook };
}

async function rewrite(run, { branch, head, hashes, message: typed, token }, io, kind) {
  const message = cleanMessage(typed);
  if (!message) return { outcome: "refused", reason: "empty" };
  if (utf8Length(message, MESSAGE_LIMIT + 1) > MESSAGE_LIMIT) return blocked("The message is longer than 256 KB.");

  const checks = await editChecks(run, { branch, head, hashes, kind }, io.isDir);
  if (!checks.ok) {
    const { ok, reason, ...fields } = checks;
    return reason === "failed" ? failedWith(fields.failed) : { outcome: "refused", reason, ...fields };
  }
  const settings = await rewriteSettings(run, io);
  if (settings.failed) return failedWith(settings.failed);
  if (settings.text) return blocked(settings.text);

  const picked = await readAll(run, hashes);
  if (picked.failed) return failedWith(picked.failed);
  if (picked.text) return blocked(picked.text);
  const later = await readAll(run, checks.chain);
  if (later.failed) return failedWith(later.failed);
  if (later.text) return blocked(later.text);

  const byHash = new Map(picked.commits.map((c) => [c.hash, c]));
  const ordered = [];
  for (let c = byHash.get(checks.newest); c && !ordered.includes(c); c = byHash.get(c.parents[0])) ordered.unshift(c);
  const [oldest, newest] = [ordered[0], ordered[ordered.length - 1]];

  const sign = settings.sign;
  const replaced = await writeCommit(run, { ...redo(oldest, oldest.parents, message), tree: newest.tree }, sign);
  if (replaced.failed) return replaced.mismatch ? failedWith(replaced.failed, { text: MISMATCH, commit: oldest.hash }) : failedWith(replaced.failed);
  const pairs = [];
  let tip = replaced.hash;
  for (const commit of later.commits) {
    const made = await writeCommit(run, redo(commit, [tip]), sign);
    if (made.failed) return made.mismatch ? failedWith(made.failed, { text: MISMATCH, commit: commit.hash }) : failedWith(made.failed);
    pairs.push([commit.hash, made.hash]);
    tip = made.hash;
  }
  const oldHead = checks.oldHead;
  const newHead = tip;

  const treesArgs = ["rev-parse", `${newHead}^{tree}`, `${oldHead}^{tree}`];
  const trees = await run(treesArgs);
  if (failed(trees)) return failedWith(failure(treesArgs, trees));
  const [newTree, oldTree] = linesOf(trees.stdout);
  if (!newTree || newTree !== oldTree) return failedWith(failure(treesArgs, trees), { text: MISMATCH, commit: oldHead });

  // exec has no stdin, so the old-to-new list reaches notes and the hook as a file inside this worktree's git folder.
  const dirArgs = ["rev-parse", "--absolute-git-dir"];
  const located = await run(dirArgs);
  if (failed(located)) return failedWith(failure(dirArgs, located));
  const file = `${withoutNewline(located.stdout)}/aidea-rewritten-${token}`;
  try {
    await io.write(file, rewriteMap(ordered.map((c) => c.hash), replaced.hash, pairs));
  } catch (error) {
    const reason = String(error?.message ?? error);
    return failedWith(failure(null, thrown(error)), { text: `Could not write the list of rewritten commits: ${reason}` });
  }

  try {
    // update-ref compares only the branch's own hash, not which branch is checked out or whether a merge started.
    const again = await startsFrom(run, { branch, head: oldHead }, io.isDir, "changed");
    if (!again.ok) return again.reason === "failed" ? failedWith(again.failed) : { outcome: "refused", reason: "changed" };
    const reflog = kind === "reword" ? "agita: Edit Commit Message" : "agita: Squash Commits";
    const moved = await swapBranch(run, branch, oldHead, newHead, reflog);
    if (moved.outcome === "failed") return failedWith(moved.failed);
    if (moved.outcome === "uncertain") {
      return { outcome: "uncertain", oldHead, newHead, current: moved.current, failed: moved.failed, rereadFailed: moved.rereadFailed };
    }
    const { notes, hook } = await afterMove(run, io, file, settings.runHook);
    return { outcome: "done", oldHead, newHead, base: oldest.parents[0] ?? null, notes, hook, updateRef: moved.updateRef };
  } finally {
    await removeMap(io, file);
  }
}

export const rewordCommit = (run, { branch, head, hash, message, token }, io) => rewrite(
  run, { branch, head, hashes: [hash], message, token }, io, "reword",
);

export const squashCommits = (run, { branch, head, hashes, message, token }, io) => rewrite(
  run, { branch, head, hashes, message, token }, io, "squash",
);

// Moves only the branch: `reset --keep` would also put the index back and lose what exists only there.
export async function undoRewrite(run, { branch, oldHead, newHead, base }, isDir) {
  const refused = (check) => (check.reason === "failed" ? { outcome: "failed", failed: check.failed } : { outcome: "changed" });
  const start = await startsFrom(run, { branch, head: newHead }, isDir, "changed");
  if (!start.ok) return refused(start);
  const guard = await rewrittenProtected(run, base, newHead);
  if (guard.failed) return { outcome: "failed", failed: guard.failed };
  if (guard.protectedBy) return { outcome: "pushed", protectedBy: guard.protectedBy };

  const treesArgs = ["rev-parse", `${oldHead}^{tree}`, `${newHead}^{tree}`];
  const trees = await run(treesArgs);
  if (failed(trees)) return { outcome: "failed", failed: failure(treesArgs, trees) };
  const [oldTree, newTree] = linesOf(trees.stdout);
  if (!oldTree || oldTree !== newTree) return { outcome: "failed", failed: failure(treesArgs, trees) };

  const again = await startsFrom(run, { branch, head: newHead }, isDir, "changed");
  if (!again.ok) return refused(again);
  const moved = await swapBranch(run, branch, newHead, oldHead, "agita: Undo");
  if (moved.outcome === "done") return { outcome: "done" };
  if (moved.outcome === "failed") return { outcome: "failed", failed: moved.failed };
  return { outcome: "uncertain", current: moved.current, failed: moved.failed, rereadFailed: moved.rereadFailed };
}

export async function undoDrop(run, { oldHead, newHead, branch, base }, isDir) {
  // A root commit cannot be dropped, so a missing base means the parent could not be read, not "the whole history".
  if (typeof base !== "string" || base === "") return outcomeOf(run, "failed");
  const head = await readHead(run);
  if (head.kind !== "branch" || head.branch !== branch || head.hash !== newHead) return outcomeOf(run, "changed");
  const start = await freshStart(run, head, isDir);
  if (!start.ok) return outcomeOf(run, start.outcome === "failed" ? "failed" : "changed", { failed: start.failed ?? null });

  const guard = await rewrittenProtected(run, base, newHead);
  if (guard.failed) return outcomeOf(run, "failed", { failed: guard.failed });
  if (guard.protectedBy) return outcomeOf(run, "pushed", { protectedBy: guard.protectedBy });

  const quietArgs = ["diff", "--cached", "--quiet"];
  const quiet = await run(quietArgs);
  // `reset --keep` puts the index back to the commit, so a version that exists only in the index would be lost.
  if (quiet.code === 1) return outcomeOf(run, "staged");
  if (quiet.code !== 0) return outcomeOf(run, "failed", { failed: failure(quietArgs, quiet) });

  const keepArgs = ["reset", "--keep", oldHead];
  const kept = await run(noRecurse(keepArgs));
  if (failed(kept)) return outcomeOf(run, "failed", { failed: failure(keepArgs, kept) });
  return outcomeOf(run, "done");
}

// ---- three-way merge window ----

const MAX_BLOB_BYTES = 1024 * 1024;
const BINARY_SCAN_CHARS = 8000;
const SIDES = ["base", "left", "right"];

const bySide = (values) => Object.fromEntries(SIDES.map((side, i) => [side, values[i]]));
const lineCount = (text) => (text === "" ? 0 : text.split("\n").length - (text.endsWith("\n") ? 1 : 0));
const sameList = (a, b) => a.length === b.length && a.every((value, i) => value === b[i]);
const sameConflict = (a, b) => Boolean(a) && Boolean(b) && sameList(a.oids, b.oids) && sameList(a.modes, b.modes);
const unmergeable = (reason) => ({ kind: "unmergeable", reason });
const readFailed = (cause) => ({ kind: "failed", failed: cause });

// Only the entry whose path is exactly this one counts; a missing stage means it is no longer a three-way conflict.
async function readConflict(run, path, mode) {
  const args = unmergedPathArgs(path);
  const result = await run(args);
  if (failed(result)) return { failed: failure(args, result) };
  const entry = parseUnmerged(result.stdout).find((item) => item.path === path) ?? null;
  return { entry, identity: entry ? conflictIdentity(entry, mode) : null };
}

async function eachOid(run, oids, build) {
  const values = [];
  for (const oid of oids) {
    const args = build(oid);
    const result = await run(args);
    if (failed(result)) return { failed: failure(args, result) };
    values.push(result.stdout);
  }
  return { values };
}

export async function readMergeInput(run, { path, mode }, readFile) {
  const conflict = await readConflict(run, path, mode);
  if (conflict.failed) return readFailed(conflict.failed);
  if (!conflict.entry) return { kind: "resolved" };
  // The panel's list may be older than the index, so the stages and modes are checked again here.
  const availability = mergeAvailability(conflict.entry);
  if (!availability.ok) return unmergeable(availability.reason);
  const { identity } = conflict;

  // Sizes first: a huge blob would be read in full just to be refused.
  const sizes = await eachOid(run, identity.oids, blobSizeArgs);
  if (sizes.failed) return readFailed(sizes.failed);
  if (sizes.values.some((size) => Number(size.trim()) > MAX_BLOB_BYTES)) return unmergeable("File is too large to merge here");

  const blobs = await eachOid(run, identity.oids, blobArgs);
  if (blobs.failed) return readFailed(blobs.failed);
  const raw = blobs.values;
  if (raw.some((text) => text.slice(0, BINARY_SCAN_CHARS).includes("\0"))) return unmergeable("Binary file");
  // exec has already decoded the output, so invalid bytes only show up as replacement characters.
  if (raw.some((text) => text.includes("\uFFFD"))) return unmergeable("Not UTF-8 text");
  if (raw.some((text) => lineCount(text) > FILE_MAX_LINES)) return unmergeable("File is too large to merge here");

  // Writing back is only safe against a baseline; without one the file cannot be merged here.
  let disk;
  try {
    disk = (await readFile(path)) ?? null;
  } catch {
    return unmergeable("The file in the working tree is too large or not UTF-8 text");
  }

  const attrsArgs = attrArgs(path);
  const attrs = await run(attrsArgs);
  if (failed(attrs)) return readFailed(failure(attrsArgs, attrs));
  const parsed = parseAttrs(attrs.stdout, path);
  if (!parsed) return readFailed(failure(attrsArgs, attrs));
  if (parsed.converted) return unmergeable("This file is converted by git when checked out");

  const filtered = await eachOid(run, identity.oids, (oid) => filteredBlobArgs(path, oid));
  if (filtered.failed) return readFailed(filtered.failed);

  const diffs = {};
  for (const side of ["left", "right"]) {
    const args = blobDiffArgs(identity.oids[0], identity.oids[SIDES.indexOf(side)]);
    const result = await run(args);
    if (failed(result)) return readFailed(failure(args, result));
    // Output with no hunk header means git printed something else (a binary notice), not a diff to split.
    if (result.stdout.trim() !== "" && !/^@@ /m.test(result.stdout)) return readFailed(failure(args, result));
    diffs[side] = result.stdout;
  }

  return { kind: "ready", identity, texts: bySide(raw), filtered: bySide(filtered.values), diffs, disk };
}

export async function applyMerged(run, { path, identity, mode }, write, chmod = null) {
  const outcome = (name, written, cause = null) => ({ outcome: name, written, failed: cause });

  const before = await readConflict(run, path, mode);
  // A failed read is not the same as "no longer in conflict", so it never counts as changed.
  if (before.failed) return outcome("failed", false, before.failed);
  if (!sameConflict(before.identity, identity)) return outcome("changed", false);

  let wrote;
  try {
    wrote = await write();
  } catch (error) {
    return outcome("failed", false, failure(null, thrown(error)));
  }
  if (!wrote) return outcome("stale", false);

  // The panel, a terminal or Abort may have ended the conflict while the file was being written; touching the
  // index or the mode now would act on a state nobody chose.
  const after = await readConflict(run, path, mode);
  if (after.failed) return outcome("failed", true, after.failed);
  if (!sameConflict(after.identity, before.identity)) return outcome("superseded", true);

  if (chmod) {
    let changed;
    try {
      changed = await chmod();
    } catch (error) {
      changed = thrown(error);
    }
    if (failed(changed)) return outcome("failed", true, failure(null, changed));
  }

  const args = resolveArgs(path, mode);
  const resolved = await run(args);
  if (failed(resolved)) return outcome("failed", true, failure(args, resolved));
  return outcome("done", true);
}

// ---- remote sync ----

export async function readUpstream(run, branch, tracking) {
  const [remoteArgs, mergeArgs] = upstreamConfigArgs(branch);
  const values = {};
  for (const [key, args] of [["remote", remoteArgs], ["merge", mergeArgs]]) {
    const result = await run(args);
    // git config --get exits 1 only for a key that is not set; any other code means the read itself did not work.
    if (result.code === 1) values[key] = "";
    else if (failed(result)) return { failed: failure(args, result) };
    else values[key] = result.stdout;
  }
  return parseUpstream({ ...values, tracking });
}

export async function onBranch(run, branch) {
  const args = ["symbolic-ref", "-q", "HEAD"];
  const head = await run(args);
  if (head.code === 1) return { ok: false };
  if (failed(head)) return { failed: failure(args, head) };
  return { ok: head.stdout.trim() === `refs/heads/${branch}` };
}

const revision = async (run, args) => {
  const result = await run(args);
  return failed(result) ? null : result.stdout.trim() || null;
};

// A fetch that only names the branch updates the remote-tracking ref when the remote's fetch refspec maps it; an oid read
// from FETCH_HEAD that differs from the tracking ref means the ref was not updated and the panel would show stale data.
export async function fetchBranch(net, run, { remote, name, tracking }) {
  const short = tracking.replace(/^refs\/remotes\//, "");
  const args = fetchBranchArgs(remote, name);
  const fetched = await net(args);
  if (failed(fetched)) return { ok: false, reason: "fetch", failed: failure(args, fetched), short };
  const oid = await revision(run, ["rev-parse", "FETCH_HEAD"]);
  const tracked = await revision(run, ["rev-parse", "--verify", "-q", tracking]);
  if (!oid || oid !== tracked) return { ok: false, reason: "unmapped", short };
  return { ok: true, oid, short };
}

export async function updateOther(net, run, { remote, name, local }) {
  const localRef = `refs/heads/${local}`;
  const before = await revision(run, ["rev-parse", localRef]);
  const args = fetchIntoArgs(remote, name, local);
  const fetched = await net(args);
  if (failed(fetched)) {
    if (fetched.code !== -1 && fetched.stderr.includes("(non-fast-forward)")) {
      const ancestorArgs = ["merge-base", "--is-ancestor", "FETCH_HEAD", localRef];
      const ancestor = await run(ancestorArgs);
      if (ancestor.code === 0) return { outcome: "up-to-date" };
      if (ancestor.code === 1) return { outcome: "not-fast-forward" };
      return { outcome: "failed", failed: failure(ancestorArgs, ancestor) };
    }
    return { outcome: "failed", failed: failure(args, fetched) };
  }
  const after = await revision(run, ["rev-parse", localRef]);
  if (after === null) return { outcome: "failed", failed: failure(["rev-parse", localRef], { code: -1, stdout: "", stderr: `Could not read ${localRef} after the fetch.` }) };
  return { outcome: after === before ? "up-to-date" : "updated" };
}

// ---- deleting, restoring and renaming branches ----

const HEADS = "refs/heads/";
const UPSTREAM_KEYS = ["remote", "merge"];
const OWN_CONFIG = ["--local", "--no-includes"];
const NO_UPSTREAM = { remote: [], merge: [] };

const branchOutcome = (outcome, fields = {}) => ({ outcome, failed: null, other: null, ...fields });
const refusedBy = (cause) => branchOutcome("failed", { failed: cause });

export async function readBranches(run) {
  const args = ["for-each-ref", "--format=%(refname)%00%(objectname)%00%(symref)", HEADS];
  const listed = await run(args);
  if (failed(listed)) return { ok: false, failed: failure(args, listed) };
  return { ok: true, items: parseBranchList(listed.stdout) };
}

async function ownBranch(run) {
  const args = ["symbolic-ref", "-q", "HEAD"];
  const head = await run(args);
  if (head.code === 1) return { name: null };
  if (failed(head)) return { failed: failure(args, head) };
  const ref = head.stdout.trim();
  return { name: ref.startsWith(HEADS) ? ref.slice(HEADS.length) : null };
}

// The first worktree listed is the main one, not necessarily this one, so this worktree's branch is read from its HEAD.
export async function readWorktreeHeads(run) {
  const args = ["worktree", "list", "--porcelain", "-z"];
  const listed = await run(args);
  if (failed(listed)) return { ok: false, failed: failure(args, listed) };
  const own = await ownBranch(run);
  if (own.failed) return { ok: false, failed: own.failed };
  return { ok: true, names: parseWorktreeHeads(listed.stdout), own: own.name };
}

// The panel polls every few seconds, so a merge or rebase just started in a terminal may not have disabled the menu yet.
async function branchStart(run, isDir) {
  const start = await cleanStart(run, isDir);
  if (start.failed) return refusedBy(start.failed);
  if (!start.clean) return branchOutcome("busy");
  const backups = await readBackupRefs(run);
  if (!backups.ok) return refusedBy(backups.failed);
  if (backups.items.some((backup) => backup.phase !== "saved")) return branchOutcome("busy");
  return null;
}

async function readSettings(run, name, scope) {
  const settings = {};
  for (const key of UPSTREAM_KEYS) {
    const args = ["config", ...scope, "--null", "--get-all", "--", `branch.${name}.${key}`];
    const result = await run(args);
    if (result.code === 1) settings[key] = [];
    else if (failed(result)) return { failed: failure(args, result) };
    else settings[key] = parseConfigValues(result.stdout);
  }
  return { settings };
}

// Only the repository's own file is written back: `git branch -d` clears just that one, so values from an include or
// the global file survive and would be doubled. The effective values are kept only to compare after a restore.
async function readUpstreamSettings(run, name) {
  const own = await readSettings(run, name, OWN_CONFIG);
  if (own.failed) return own;
  const effective = await readSettings(run, name, []);
  if (effective.failed) return effective;
  const { remote, merge } = own.settings;
  return { upstream: remote.length === 0 && merge.length === 0 ? null : own.settings, effective: effective.settings };
}

const sameSettings = (a, b) => {
  const left = a ?? NO_UPSTREAM;
  const right = b ?? NO_UPSTREAM;
  return UPSTREAM_KEYS.every((key) => Array.isArray(left[key]) && Array.isArray(right[key]) && sameList(left[key], right[key]));
};

// git branch -d compares with the upstream when it resolves and with HEAD otherwise. HEAD's branch is kept too: the
// string "HEAD" stays the same when the user switches to another branch on the same commit.
async function readBase(run, name) {
  // Without --end-of-options a name like -f is taken as an option and the lookup fails as if there were no upstream.
  const upstreamArgs = ["rev-parse", "--symbolic-full-name", "--verify", "--quiet", "--end-of-options", `${name}@{upstream}`];
  const upstream = await run(upstreamArgs);
  if (upstream.code !== 0 && upstream.code !== 1) return { failed: failure(upstreamArgs, upstream) };
  const base = upstream.code === 0 ? upstream.stdout.trim() : "HEAD";
  const hashArgs = ["rev-parse", "--verify", "--quiet", "--end-of-options", `${base}^{commit}`];
  const resolved = await run(hashArgs);
  if (resolved.code !== 0 && resolved.code !== 1) return { failed: failure(hashArgs, resolved) };
  const baseHash = resolved.code === 0 ? resolved.stdout.trim() : null;
  if (base !== "HEAD") return { base, baseHash, baseHead: null };
  const head = await ownBranch(run);
  if (head.failed) return { failed: head.failed };
  return { base, baseHash, baseHead: head.name };
}

async function readUsedNames(run) {
  const branches = await readBranches(run);
  if (!branches.ok) return { failed: branches.failed };
  const worktrees = await readWorktreeHeads(run);
  if (!worktrees.ok) return { failed: worktrees.failed };
  // A worktree without commits names a branch that is not a ref yet; creating that name would graft history onto it.
  const used = [...new Set([...branches.items.map((item) => item.name), ...worktrees.names])];
  return { items: branches.items, used, own: worktrees.own };
}

// Exact spelling only: on a case-insensitive file system another spelling can resolve to a different ref. A symbolic
// ref that is checked out shows up as its target in HEAD and the worktree list, so deleting it would break that HEAD.
async function checkSource(run, { name, hash }, deleting) {
  const state = await readUsedNames(run);
  if (state.failed) return { refusal: refusedBy(state.failed) };
  const item = state.items.find((entry) => entry.name === name);
  if (!item || item.hash !== hash) return { refusal: branchOutcome("changed") };
  if (deleting && item.symref !== "") return { refusal: branchOutcome("symref", { other: item.symref }) };
  const clash = sourceClash(name, state.used);
  if (clash) return { refusal: branchOutcome("twin", { other: clash.other }) };
  if (deleting && state.own === name) return { refusal: branchOutcome("changed") };
  return { used: state.used };
}

// The range uses the recorded hashes, so the list, the count and the base checked before -D are the same snapshot.
async function unmergedCommits(run, baseHash, hash) {
  if (baseHash === null) return { count: null, commits: null, failed: null };
  const range = `${baseHash}..${hash}`;
  const countArgs = ["rev-list", "--count", range, "--"];
  const counted = await run(countArgs);
  if (failed(counted)) return { count: null, commits: null, failed: failure(countArgs, counted) };
  const logArgs = ["log", "--format=%h%x00%s", "-n", "10", range, "--"];
  const logged = await run(logArgs);
  if (failed(logged)) return { count: null, commits: null, failed: failure(logArgs, logged) };
  const commits = linesOf(logged.stdout).map((line) => {
    const cut = line.indexOf("\0");
    return { hash: line.slice(0, cut), subject: line.slice(cut + 1) };
  });
  return { count: Number(counted.stdout.trim()), commits, failed: null };
}

// git exits 0 when the branch is gone but its settings could not be removed (another git holds the config lock).
const configWarning = (result) => (result.stderr.includes("update of config-file failed") ? result.stderr.trim() : null);

export async function deleteBranch(run, { name, hash }, isDir) {
  const busy = await branchStart(run, isDir);
  if (busy) return busy;
  const settings = await readUpstreamSettings(run, name);
  if (settings.failed) return refusedBy(settings.failed);
  const base = await readBase(run, name);
  if (base.failed) return refusedBy(base.failed);
  const source = await checkSource(run, { name, hash }, true);
  if (source.refusal) return source.refusal;

  const args = ["branch", "-d", "--", name];
  const result = await run(args);
  const kept = { upstream: settings.upstream, effective: settings.effective };
  if (result.code === 0) return branchOutcome("done", { forced: false, ...kept, warning: configWarning(result) });
  if (result.code !== -1 && result.stderr.includes("is not fully merged")) {
    const list = await unmergedCommits(run, base.baseHash, hash);
    return branchOutcome("unmerged", {
      base: base.base,
      baseHash: base.baseHash,
      baseHead: base.baseHead,
      ...kept,
      count: list.count,
      commits: list.commits,
      failed: list.failed,
    });
  }
  return refusedBy(failure(args, result));
}

// The user agreed to lose the commits listed against that base, and Restore writes back the settings read then.
export async function forceDeleteBranch(run, { name, hash, upstream, base, baseHash, baseHead }, isDir) {
  const busy = await branchStart(run, isDir);
  if (busy) return busy;
  const settings = await readUpstreamSettings(run, name);
  if (settings.failed) return refusedBy(settings.failed);
  if (!sameSettings(settings.upstream, upstream)) return branchOutcome("changed");
  const now = await readBase(run, name);
  if (now.failed) return refusedBy(now.failed);
  if (now.base !== base || now.baseHash !== baseHash || now.baseHead !== baseHead) return branchOutcome("changed");
  const source = await checkSource(run, { name, hash }, true);
  if (source.refusal) return source.refusal;

  const args = ["branch", "-D", "--", name];
  const result = await run(args);
  if (failed(result)) return refusedBy(failure(args, result));
  return branchOutcome("done", { forced: true, upstream: settings.upstream, effective: settings.effective, warning: configWarning(result) });
}

// Settings are written as values, not through --set-upstream-to: a short name like origin/feature can resolve to a
// local branch of that name once the remote-tracking ref is pruned. --replace-all also clears values left behind when
// the delete could not lock the config file.
async function writeUpstream(run, name, upstream) {
  for (const key of UPSTREAM_KEYS) {
    for (const [i, value] of (upstream[key] ?? []).entries()) {
      const args = ["config", "--local", i === 0 ? "--replace-all" : "--add", "--", `branch.${name}.${key}`, value];
      const result = await run(args);
      if (failed(result)) return failure(args, result);
    }
  }
  return null;
}

export async function restoreBranch(run, { name, hash, upstream, effective }, isDir) {
  const busy = await branchStart(run, isDir);
  if (busy) return busy;
  const state = await readUsedNames(run);
  if (state.failed) return refusedBy(state.failed);
  const clash = targetClash(name, state.used);
  if (clash) return branchOutcome(clash.kind, { other: clash.other });

  const args = ["branch", "--no-track", "--", name, hash];
  const created = await run(args);
  if (failed(created)) return refusedBy(failure(args, created));
  if (upstream) {
    const cause = await writeUpstream(run, name, upstream);
    if (cause) return branchOutcome("upstream", { failed: cause });
  }
  // A value from an include that sorted after the old section now comes first, so git may track something else.
  const after = await readSettings(run, name, []);
  if (after.failed) return branchOutcome("differs", { unchecked: true, failed: after.failed });
  if (!sameSettings(after.settings, effective)) return branchOutcome("differs", { unchecked: false });
  return branchOutcome("done");
}

// A failed exit does not prove nothing happened: git renames the ref before it moves the settings.
async function afterFailedRename(run, { old, name, hash }, cause) {
  const reread = await readBranches(run);
  if (!reread.ok) return branchOutcome("uncertain", { failed: cause, rereadFailed: reread.failed });
  const find = (wanted) => reread.items.find((item) => item.name === wanted);
  const source = find(old);
  const target = find(name);
  if (source && source.hash === hash) return branchOutcome("failed", { failed: cause });
  if (!source && target?.hash === hash && cause.result.stderr.includes("update of config-file failed")) {
    return branchOutcome("partial", { failed: cause });
  }
  return branchOutcome("uncertain", { failed: cause, rereadFailed: null });
}

export async function renameBranch(run, { old, name, unset, hash }, isDir) {
  const busy = await branchStart(run, isDir);
  if (busy) return busy;
  const source = await checkSource(run, { name: old, hash }, false);
  if (source.refusal) return source.refusal;
  // Worktrees on the source carry its exact name, so leaving it out also leaves them out; a case-only rename goes to git.
  const clash = targetClash(name, source.used, { except: [old] });
  if (clash) return branchOutcome(clash.kind, { other: clash.other });

  const args = ["branch", "-m", "--", old, name];
  const moved = await run(args);
  if (failed(moved)) return afterFailedRename(run, { old, name, hash }, failure(args, moved));
  if (!unset) return branchOutcome("done");
  const unsetArgs = ["branch", "--unset-upstream", "--", name];
  const cleared = await run(unsetArgs);
  const hadNone = cleared.code !== -1 && cleared.stderr.includes("has no upstream information");
  if (failed(cleared) && !hadNone) return branchOutcome("unset", { failed: failure(unsetArgs, cleared) });
  return branchOutcome("done");
}
