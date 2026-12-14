// The flows that change the user's repository: plain checkout plans, Smart Checkout, Keep Changes, Roll Back,
// cherry-pick, revert and merge with putting saved changes back, and reading and writing back a three-way merge.
// `run(args, opts?)` executes git with the given arguments and resolves { code, stdout, stderr } without throwing.
// Free of Herdr imports so it runs under `node --test`.
import {
  FILE_MAX_LINES,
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
  parseUpstream,
  parseUnmerged,
  pathClashes,
  protectedIn,
  resetArgs,
  resolvable,
  resolveArgs,
  sequenceArgs,
  unmergedPathArgs,
  upstreamConfigArgs,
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
    result = await run(plan.steps[i][0] === "switch" ? noRecurse(plan.steps[i]) : plan.steps[i]);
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

async function attempt(run, op, args, isDir) {
  const result = await run(args);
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

export async function applyChange(run, { op, args, label }, isDir) {
  const { outcome, ...fields } = await attempt(run, op, args, isDir);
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

  const stashApplyArgs = ["stash", "apply", backup.hash];
  const applied = await run(stashApplyArgs);
  if (applied.code === 0) {
    const settled = await settleBackup(run, applying.backup);
    return outcomeOf(run, "done", settled);
  }
  const cause = failure(stashApplyArgs, applied);
  // git checks for files in the way before it writes anything, so the snapshot can go back to waiting.
  if (applied.code !== -1 && blockedBy(applied.stderr) !== "other") {
    const back = await moveBackup(run, applying.backup, "saved");
    if (!back.failed) return outcomeOf(run, "saved", { backup: back.backup, failed: cause });
  }
  if (applied.code !== -1) {
    const unmerged = await readUnmerged(run);
    if (!unmerged.failed && unmerged.entries.length > 0) {
      const restoring = await moveBackup(run, applying.backup, "restoring");
      if (restoring.failed) {
        return outcomeOf(run, "uncertain", { conflicts: unmerged.entries, backup: applying.backup, failed: restoring.failed });
      }
      return outcomeOf(run, "restore-conflicts", { conflicts: unmerged.entries, backup: restoring.backup });
    }
  }
  const settled = await settleApplying(run, applying.backup);
  return outcomeOf(run, settled.outcome, { backup: settled.backup, failed: cause });
}

export async function applyWithChangesSaved(run, { op, args, label, token }, isDir) {
  const createArgs = ["stash", "create", `aidea: before ${op} ${label}`];
  const created = await run(createArgs);
  if (failed(created)) return outcomeOf(run, "failed", { label, failed: failure(createArgs, created) });
  const hash = created.stdout.trim();
  if (!hash) return applyChange(run, { op, args, label }, isDir);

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

  const { outcome, ...fields } = await attempt(run, op, args, isDir);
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

export async function readBackups(run) {
  const args = ["for-each-ref", "--sort=-committerdate", "--format=%(refname)%00%(objectname)", "refs/aidea/apply/"];
  const listed = await run(args);
  if (failed(listed)) return [];
  return listed.stdout
    .split("\n")
    .filter(Boolean)
    .map((line) => {
      const [ref, hash] = line.split("\0");
      const info = backupInfo(ref);
      return info ? { ref, hash, ...info } : null;
    })
    .filter(Boolean);
}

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
  if (remote === null || remote === undefined) return true;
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
    const same = await refsUnchanged(run, {
      local: plan.moves,
      remote: plan.expect.remoteRef ?? null,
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

  const stashApplyArgs = ["stash", "apply", backup.hash];
  const applied = await run(stashApplyArgs);
  if (applied.code === 0) return outcomeOf(run, "done", await settleBackup(run, applying.backup));
  const cause = failure(stashApplyArgs, applied);
  // git checks for files in the way before it writes anything, so the snapshot can go back to waiting.
  if (applied.code !== -1 && blockedBy(applied.stderr) !== "other") {
    const back = await moveToDiscarded(run, applying.backup);
    if (!back.failed) return outcomeOf(run, "discarded", { backup: back.backup, failed: cause });
  }
  if (applied.code !== -1) {
    const unmerged = await readUnmerged(run);
    if (!unmerged.failed && unmerged.entries.length > 0) {
      const restoring = await moveBackup(run, applying.backup, "restoring");
      if (restoring.failed) {
        return outcomeOf(run, "uncertain", { conflicts: unmerged.entries, backup: applying.backup, failed: restoring.failed });
      }
      return outcomeOf(run, "restore-conflicts", { conflicts: unmerged.entries, backup: restoring.backup });
    }
  }
  const settled = await settleApplying(run, applying.backup);
  return outcomeOf(run, settled.outcome, { backup: settled.backup, failed: cause });
}

const dropRefusal = (reason, fields = {}) => ({ ok: false, reason, ...fields });

export async function dropChecks(run, { branch, hash }, isDir) {
  const head = await readHead(run);
  if (head.kind !== "branch" || head.branch !== branch) return dropRefusal("moved");
  const start = await freshStart(run, head, isDir);
  if (!start.ok) return dropRefusal(start.outcome, start.failed ? { failed: start.failed } : {});

  const ancestorArgs = ["merge-base", "--is-ancestor", hash, head.hash];
  const ancestor = await run(ancestorArgs);
  if (ancestor.code === 1) return dropRefusal("not-ancestor");
  if (ancestor.code !== 0) return dropRefusal("failed", { failed: failure(ancestorArgs, ancestor) });

  const containingArgs = ["for-each-ref", "--format=%(refname:lstrip=2)", "--contains", hash, "refs/remotes"];
  const remotesArgs = ["remote"];
  const containing = await run(containingArgs);
  if (failed(containing)) return dropRefusal("failed", { failed: failure(containingArgs, containing) });
  const remotes = await run(remotesArgs);
  if (failed(remotes)) return dropRefusal("failed", { failed: failure(remotesArgs, remotes) });
  const protectedBy = protectedIn(containing.stdout.split("\n").filter(Boolean), remotes.stdout.split("\n").filter(Boolean));
  if (protectedBy) return dropRefusal("protected", { protectedBy });

  const mergesArgs = ["rev-list", "--count", "--merges", `${hash}..${head.hash}`];
  const merges = await run(mergesArgs);
  if (failed(merges)) return dropRefusal("failed", { failed: failure(mergesArgs, merges) });
  if (Number(merges.stdout.trim()) > 0) return dropRefusal("merges");
  return { ok: true, oldHead: head.hash };
}

export async function undoDrop(run, { oldHead, newHead, branch }, isDir) {
  const head = await readHead(run);
  if (head.kind !== "branch" || head.branch !== branch || head.hash !== newHead) return outcomeOf(run, "changed");
  const start = await freshStart(run, head, isDir);
  if (!start.ok) return outcomeOf(run, start.outcome === "failed" ? "failed" : "changed", { failed: start.failed ?? null });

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
