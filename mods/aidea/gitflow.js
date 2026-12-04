// The flows that change the user's repository: plain checkout plans, Smart Checkout, Keep Changes and Roll Back.
// `run(args, opts?)` executes git with the given arguments and resolves { code, stdout, stderr } without throwing.
// Free of Herdr imports so it runs under `node --test`.
import { headArgs, headState, indexOnly } from "./git.js";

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

async function findStash(run, hash) {
  const listed = await run(["stash", "list", "--format=%H"]);
  if (failed(listed)) return null;
  const index = listed.stdout.split("\n").filter(Boolean).indexOf(hash);
  return index === -1 ? null : `stash@{${index}}`;
}

export async function runPlan(run, plan) {
  let result = null;
  for (let i = 0; i < plan.steps.length; i++) {
    result = await run(plan.steps[i]);
    if (failed(result)) {
      return { ok: false, failedAt: i, command: plan.steps[i], result, switched: i > 0, head: await readHead(run) };
    }
  }
  return { ok: true, failedAt: null, command: null, result, switched: plan.steps.length > 0, head: await readHead(run) };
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
  // A second snapshot built the same way as the backup: equal trees mean the working tree and the index hold
  // everything the backup holds. `git diff <hash>` cannot tell, because the backup keeps a staged new file that
  // was deleted from the working tree.
  const sameAsBackup = async () => {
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
    const check = await sameAsBackup();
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
