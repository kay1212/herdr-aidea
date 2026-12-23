import { test } from "node:test";
import assert from "node:assert/strict";
import { execFile, execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import {
  OUTPUT_LIMIT,
  REBASE_FILES,
  applyArgs,
  backupRef,
  blockedBy,
  classifyBackups,
  cleanMessage,
  conflictIdentity,
  discardedRef,
  dropArgs,
  dropLocalPlan,
  gitPathArgs,
  mergeArgs,
  mergeOidArgs,
  parseCommitObject,
  parseUnmerged,
  rebaseArgs,
  rebaseOntoArgs,
  rebaseProgress,
  rewriteMap,
  squashMessage,
} from "../mods/aidea/git.js";
import { splitLines, toWorktree, worktreeForm } from "../mods/aidea/merge3.js";
import {
  runPlan,
  smartCheckout,
  keepChanges,
  rollBack,
  applyChange,
  applyWithChangesSaved,
  restoreChanges,
  finishRestore,
  keepSide,
  continueOp,
  endOp,
  settleApplying,
  stashBackup,
  readMergeInput,
  applyMerged,
  cleanStart,
  fetchBranch,
  inRebase,
  onBranch as onBranchFlow,
  readUpstream,
  updateOther,
  deleteDiscarded,
  dropChecks,
  editChecks,
  forceCheckout,
  freshStart,
  readBackupRefs,
  readDiscarded,
  reconcileDuplicates,
  refsUnchanged,
  resetTo,
  restoreDiscarded,
  rewordCommit,
  settleDiscard,
  squashCommits,
  undoDrop,
  undoRewrite,
  untrackedInTheWay,
  readBranches,
  readWorktreeHeads,
  deleteBranch,
  forceDeleteBranch,
  restoreBranch,
  renameBranch,
} from "../mods/aidea/gitflow.js";

const isDir = async (p) => fs.statSync(p, { throwIfNoEntry: false })?.isDirectory() ?? false;

const ENV = {
  ...process.env,
  GIT_CONFIG_GLOBAL: "/dev/null",
  GIT_CONFIG_NOSYSTEM: "1",
  LC_ALL: "C",
  GIT_TERMINAL_PROMPT: "0",
  // An editor that fails makes any git call that would open one fail, unless the flow passes GIT_EDITOR=true itself.
  EDITOR: "false",
  VISUAL: "false",
};
for (const name of ["GIT_DIR", "GIT_WORK_TREE", "GIT_INDEX_FILE", "GIT_EDITOR", "GIT_SEQUENCE_EDITOR"]) delete ENV[name];
const IDENT = ["-c", "user.name=t", "-c", "user.email=t@t"];
const TOKEN = "tok1";
const REF = `refs/aidea/smart-checkout/${TOKEN}`;

const git = (cwd, ...args) => execFileSync("git", [...IDENT, ...args], { cwd, env: ENV, encoding: "utf8" });

// `opts.env` is a list of NAME=value strings, the same shape gitRunner passes to `env`.
const envOf = (list = []) => ({
  ...ENV,
  ...Object.fromEntries(list.map((pair) => [pair.slice(0, pair.indexOf("=")), pair.slice(pair.indexOf("=") + 1)])),
});

const makeRun = (cwd) => (args, opts = {}) => new Promise((resolve) => {
  execFile("git", [...IDENT, ...args], { cwd, env: envOf(opts.env), maxBuffer: 16 * 1024 * 1024 }, (err, stdout, stderr) => {
    if (!err) return resolve({ code: 0, stdout, stderr });
    resolve({ code: typeof err.code === "number" ? err.code : -1, stdout: stdout ?? "", stderr: stderr || String(err.message) });
  });
});

const before = (run, match, action) => {
  let done = false;
  return async (args, opts) => {
    if (!done && match(args)) {
      done = true;
      await action();
    }
    return run(args, opts);
  };
};

const record = (run) => {
  const calls = [];
  const wrapped = (args, opts) => {
    calls.push(args);
    return run(args, opts);
  };
  wrapped.calls = calls;
  return wrapped;
};

const numbered = (marks = {}) => `${Array.from({ length: 10 }, (_, i) => marks[i + 1] ?? `${i + 1}`).join("\n")}\n`;
const write = (dir, name, text) => fs.writeFileSync(path.join(dir, name), text);
const read = (dir, name) => fs.readFileSync(path.join(dir, name), "utf8");
const commitAll = (dir, message) => {
  git(dir, "add", "-A");
  git(dir, "commit", "-q", "-m", message);
};

function fixture(t) {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), "aidea-gitflow-"));
  t.after(() => fs.rmSync(base, { recursive: true, force: true }));
  const dir = path.join(base, "work");
  const bare = path.join(base, "remote.git");
  git(base, "init", "-q", "--bare", bare);
  git(base, "init", "-q", "-b", "main", dir);
  write(dir, "a.txt", numbered());
  write(dir, "b.txt", numbered());
  write(dir, "c.txt", numbered());
  write(dir, "e.txt", "e\n");
  write(dir, "中文.txt", "base\n");
  write(dir, "del.txt", "del\n");
  commitAll(dir, "base");

  git(dir, "switch", "-q", "-c", "top");
  write(dir, "a.txt", numbered({ 1: "1-top" }));
  write(dir, "b.txt", numbered({ 1: "1-top" }));
  commitAll(dir, "top");

  git(dir, "switch", "-q", "-c", "topnext");
  write(dir, "a.txt", numbered({ 1: "1-top", 10: "10-next" }));
  commitAll(dir, "topnext");

  git(dir, "switch", "-q", "-c", "clash", "main");
  write(dir, "a.txt", numbered({ 1: "1-clash" }));
  write(dir, "中文.txt", "clash\n");
  fs.rmSync(path.join(dir, "del.txt"));
  commitAll(dir, "clash");

  git(dir, "switch", "-q", "-c", "withnew", "main");
  write(dir, "new.txt", "theirs\n");
  write(dir, "a.txt", numbered({ 1: "1-withnew" }));
  commitAll(dir, "withnew");

  git(dir, "remote", "add", "origin", bare);
  git(dir, "push", "-q", "origin", "topnext:top");
  git(dir, "fetch", "-q", "origin");

  git(dir, "switch", "-q", "main");
  write(dir, "c.txt", numbered({ 2: "2-stash-one" }));
  git(dir, "stash", "push", "-q", "-m", "one");
  write(dir, "c.txt", numbered({ 2: "2-stash-two" }));
  git(dir, "stash", "push", "-q", "-m", "two");
  return { dir, run: makeRun(dir), stashesBefore: stashes(dir) };
}

const stashes = (dir) => git(dir, "stash", "list", "--format=%H").split("\n").filter(Boolean);
const aideaRefs = (dir) => git(dir, "for-each-ref", "refs/aidea").trim();

const snapshot = (dir) => ({
  status: git(dir, "status", "--porcelain=v1", "-z"),
  diff: git(dir, "diff"),
  cached: git(dir, "diff", "--cached"),
  head: git(dir, "rev-parse", "HEAD").trim(),
  branch: git(dir, "branch", "--show-current").trim(),
});

const toTop = { steps: [["switch", "top"]], note: "Switched to top" };
const toClash = { steps: [["switch", "clash"]], note: "Switched to clash" };

const dirtyOverlap = (dir) => {
  write(dir, "a.txt", numbered({ 10: "10-local" }));
  write(dir, "b.txt", numbered({ 10: "10-local" }));
};

const dirtyConflicting = (dir) => {
  write(dir, "b.txt", numbered({ 5: "5-staged" }));
  git(dir, "add", "b.txt");
  write(dir, "c.txt", numbered({ 3: "3-unstaged" }));
  write(dir, "a.txt", numbered({ 1: "1-local" }));
  write(dir, "中文.txt", "local\n");
  write(dir, "del.txt", "changed\n");
  write(dir, "new-staged.txt", "ns\n");
  git(dir, "add", "new-staged.txt");
  fs.rmSync(path.join(dir, "e.txt"));
  write(dir, "u.txt", "u\n");
};

test("runPlan: every step succeeds", async (t) => {
  const { dir, run, stashesBefore } = fixture(t);
  const plan = { steps: [["switch", "top"], ["merge", "--ff-only", "refs/remotes/origin/top"]], note: "" };
  const res = await runPlan(run, plan);
  assert.equal(res.ok, true);
  assert.equal(res.failedAt, null);
  assert.equal(res.switched, true);
  assert.deepEqual(res.head.branch, "top");
  assert.equal(res.head.hash, git(dir, "rev-parse", "refs/remotes/origin/top").trim());
  assert.deepEqual(stashes(dir), stashesBefore);
});

test("runPlan: the first step fails, nothing is switched", async (t) => {
  const { dir, run, stashesBefore } = fixture(t);
  const snap = snapshot(dir);
  const res = await runPlan(run, { steps: [["switch", "nosuch"]], note: "" });
  assert.equal(res.ok, false);
  assert.equal(res.failedAt, 0);
  assert.equal(res.switched, false);
  assert.deepEqual(res.command, ["switch", "nosuch"]);
  assert.notEqual(res.result.code, 0);
  assert.equal(res.head.branch, "main");
  assert.deepEqual(snapshot(dir), snap);
  assert.deepEqual(stashes(dir), stashesBefore);
});

test("runPlan: the second step fails after the switch happened", async (t) => {
  const { dir, run, stashesBefore } = fixture(t);
  dirtyOverlap(dir);
  const plan = { steps: [["switch", "--merge", "top"], ["merge", "--ff-only", "refs/remotes/origin/top"]], note: "" };
  const res = await runPlan(run, plan);
  assert.equal(res.ok, false);
  assert.equal(res.failedAt, 1);
  assert.equal(res.switched, true);
  assert.equal(res.head.branch, "top");
  assert.deepEqual(stashes(dir), stashesBefore);
});

test("blockedBy on real git output: tracked only, then untracked as well", async (t) => {
  const { dir, run, stashesBefore } = fixture(t);
  write(dir, "a.txt", numbered({ 10: "10-local" }));
  const tracked = await runPlan(run, toTop);
  assert.equal(blockedBy(tracked.result.stderr), "tracked");
  write(dir, "new.txt", "mine\n");
  const both = await runPlan(run, { steps: [["switch", "withnew"]], note: "" });
  assert.equal(blockedBy(both.result.stderr), "untracked");
  assert.deepEqual(stashes(dir), stashesBefore);
});

test("Smart Checkout carries unstaged changes and leaves no backup or stash", async (t) => {
  const { dir, run, stashesBefore } = fixture(t);
  dirtyOverlap(dir);
  const res = await smartCheckout(run, toTop, { target: "top", token: TOKEN });
  assert.equal(res.outcome, "done");
  assert.equal(res.head.branch, "top");
  assert.equal(res.origin.branch, "main");
  assert.deepEqual(res.conflicts, []);
  assert.deepEqual(res.indexOnly, []);
  assert.equal(res.storedAs, null);
  assert.equal(res.failed, null);
  assert.equal(res.backup.kept, false);
  assert.equal(read(dir, "a.txt"), numbered({ 1: "1-top", 10: "10-local" }));
  assert.equal(read(dir, "b.txt"), numbered({ 1: "1-top", 10: "10-local" }));
  assert.equal(aideaRefs(dir), "");
  assert.deepEqual(stashes(dir), stashesBefore);
});

test("Smart Checkout carries staged changes and staged new files", async (t) => {
  const { dir, run, stashesBefore } = fixture(t);
  write(dir, "a.txt", numbered({ 10: "10-staged" }));
  git(dir, "add", "a.txt");
  write(dir, "b.txt", numbered({ 10: "10-local" }));
  write(dir, "added.txt", "added\n");
  git(dir, "add", "added.txt");
  write(dir, "u.txt", "untracked\n");
  const res = await smartCheckout(run, toTop, { target: "top", token: TOKEN });
  assert.equal(res.outcome, "done");
  assert.deepEqual(res.indexOnly, []);
  assert.equal(res.head.branch, "top");
  assert.equal(read(dir, "a.txt"), numbered({ 1: "1-top", 10: "10-staged" }));
  assert.equal(read(dir, "b.txt"), numbered({ 1: "1-top", 10: "10-local" }));
  assert.equal(read(dir, "added.txt"), "added\n");
  assert.equal(read(dir, "u.txt"), "untracked\n");
  assert.equal(aideaRefs(dir), "");
  assert.deepEqual(stashes(dir), stashesBefore);
});

test("Smart Checkout keeps staged-only versions in a new stash entry", async (t) => {
  const { dir, run, stashesBefore } = fixture(t);
  write(dir, "a.txt", numbered({ 10: "10-staged" }));
  git(dir, "add", "a.txt");
  write(dir, "a.txt", numbered());
  write(dir, "ghost.txt", "ghost\n");
  git(dir, "add", "ghost.txt");
  fs.rmSync(path.join(dir, "ghost.txt"));
  write(dir, "b.txt", numbered({ 10: "10-local" }));
  const res = await smartCheckout(run, toTop, { target: "top", token: TOKEN });
  assert.equal(res.outcome, "done");
  assert.deepEqual([...res.indexOnly].sort(), ["a.txt", "ghost.txt"]);
  assert.equal(res.storedAs, "stash@{0}");
  assert.equal(res.backup.kept, false);
  assert.deepEqual(stashes(dir), [res.backup.hash, ...stashesBefore]);
  assert.equal(git(dir, "show", "stash@{0}^2:a.txt"), numbered({ 10: "10-staged" }));
  assert.equal(git(dir, "show", "stash@{0}^2:ghost.txt"), "ghost\n");
  assert.equal(aideaRefs(dir), "");
  assert.equal(res.head.branch, "top");
});

test("Smart Checkout when switching fails for another reason restores everything", async (t) => {
  const { dir, run, stashesBefore } = fixture(t);
  write(dir, "a.txt", numbered({ 10: "10-staged" }));
  git(dir, "add", "a.txt");
  write(dir, "b.txt", numbered({ 10: "10-local" }));
  const snap = snapshot(dir);
  const res = await smartCheckout(run, { steps: [["switch", "nosuch"]], note: "" }, { target: "nosuch", token: TOKEN });
  assert.equal(res.outcome, "not-switched");
  assert.deepEqual(res.failed.command, ["switch", "--merge", "--no-overwrite-ignore", "nosuch"]);
  assert.notEqual(res.failed.result.code, 0);
  assert.equal(res.state, "unchanged");
  assert.equal(res.backup.kept, false);
  assert.equal(res.head.branch, "main");
  assert.deepEqual(snapshot(dir), snap);
  assert.equal(aideaRefs(dir), "");
  assert.deepEqual(stashes(dir), stashesBefore);
});

test("Smart Checkout blocked by a staged new file that becomes untracked restores the index", async (t) => {
  const { dir, run, stashesBefore } = fixture(t);
  write(dir, "new.txt", "mine\n");
  git(dir, "add", "new.txt");
  write(dir, "a.txt", numbered({ 10: "10-staged" }));
  git(dir, "add", "a.txt");
  write(dir, "b.txt", numbered({ 10: "10-local" }));
  const snap = snapshot(dir);
  const res = await smartCheckout(run, { steps: [["switch", "withnew"]], note: "" }, { target: "withnew", token: TOKEN });
  assert.equal(res.outcome, "not-switched");
  assert.match(res.failed.result.stderr, /Untracked working tree file .new\.txt. would be overwritten/);
  assert.equal(res.state, "unchanged");
  assert.deepEqual(snapshot(dir), snap);
  assert.equal(read(dir, "new.txt"), "mine\n");
  assert.equal(aideaRefs(dir), "");
  assert.deepEqual(stashes(dir), stashesBefore);
});

test("Smart Checkout with staged-only versions, when the switch is refused, verifies the repo is as before", async (t) => {
  const { dir, run, stashesBefore } = fixture(t);
  write(dir, "a.txt", numbered({ 10: "10-staged" }));
  git(dir, "add", "a.txt");
  write(dir, "a.txt", numbered());
  write(dir, "ghost.txt", "ghost\n");
  git(dir, "add", "ghost.txt");
  fs.rmSync(path.join(dir, "ghost.txt"));
  write(dir, "b.txt", numbered({ 10: "10-local" }));
  const snap = snapshot(dir);
  const res = await smartCheckout(run, { steps: [["switch", "nosuch"]], note: "" }, { target: "nosuch", token: TOKEN });
  assert.equal(res.outcome, "not-switched");
  assert.equal(res.state, "unchanged");
  assert.equal(res.backup.kept, false);
  assert.deepEqual(snapshot(dir), snap);
  assert.equal(aideaRefs(dir), "");
  assert.deepEqual(stashes(dir), stashesBefore);
});

test("Smart Checkout keeps the backup when the switch fails after rewriting the working tree", async (t) => {
  const { dir, run, stashesBefore } = fixture(t);
  dirtyOverlap(dir);
  const partial = (args, opts) => {
    if (args[0] === "switch" && args.includes("--merge")) {
      write(dir, "a.txt", git(dir, "show", "top:a.txt"));
      return Promise.resolve({ code: 128, stdout: "", stderr: "fatal: died midway" });
    }
    return run(args, opts);
  };
  const res = await smartCheckout(partial, toTop, { target: "top", token: TOKEN });
  assert.equal(res.outcome, "not-switched");
  assert.equal(res.head.branch, "main");
  assert.equal(res.backup.kept, true);
  assert.equal(git(dir, "rev-parse", REF).trim(), res.backup.hash);
  assert.equal(res.state, "changed");
  assert.equal(git(dir, "show", `${res.backup.hash}:a.txt`), numbered({ 10: "10-local" }));
  assert.deepEqual(stashes(dir), stashesBefore);
});

test("Smart Checkout keeps the backup and restores nothing when the switch process did not finish", async (t) => {
  const { dir, run, stashesBefore } = fixture(t);
  write(dir, "a.txt", numbered({ 10: "10-staged" }));
  git(dir, "add", "a.txt");
  write(dir, "b.txt", numbered({ 10: "10-local" }));
  const spy = record((args, opts) => (args[0] === "switch" && args.includes("--merge")
    ? Promise.resolve({ code: -1, stdout: "", stderr: "timed out" })
    : run(args, opts)));
  const res = await smartCheckout(spy, toTop, { target: "top", token: TOKEN });
  assert.equal(res.outcome, "not-switched");
  assert.equal(res.backup.kept, true);
  assert.equal(git(dir, "rev-parse", REF).trim(), res.backup.hash);
  assert.equal(res.state, "interrupted");
  assert.equal(spy.calls.some((a) => a[0] === "read-tree"), false);
  assert.deepEqual(stashes(dir), stashesBefore);
});

test("Smart Checkout keeps the backup when checking the repo after a refused switch fails", async (t) => {
  const { dir, run, stashesBefore } = fixture(t);
  dirtyOverlap(dir);
  let creates = 0;
  const broken = (args, opts) => {
    if (args[0] === "stash" && args[1] === "create" && ++creates === 2) {
      return Promise.resolve({ code: 1, stdout: "", stderr: "broken" });
    }
    return run(args, opts);
  };
  const res = await smartCheckout(broken, { steps: [["switch", "nosuch"]], note: "" }, { target: "nosuch", token: TOKEN });
  assert.equal(res.outcome, "not-switched");
  assert.equal(res.state, "unverified");
  assert.equal(res.checkFailed.result.stderr, "broken");
  assert.equal(res.backup.kept, true);
  assert.equal(git(dir, "rev-parse", REF).trim(), res.backup.hash);
  assert.deepEqual(stashes(dir), stashesBefore);
});

test("Smart Checkout does not overwrite a staged new file that is also ignored", async (t) => {
  const { dir, run, stashesBefore } = fixture(t);
  write(dir, ".gitignore", "gen.txt\n");
  commitAll(dir, "ignore gen.txt");
  git(dir, "switch", "-q", "-c", "gen");
  write(dir, "gen.txt", "theirs\n");
  git(dir, "add", "-f", "gen.txt");
  git(dir, "commit", "-q", "-m", "gen");
  git(dir, "switch", "-q", "main");
  write(dir, "gen.txt", "mine\n");
  git(dir, "add", "-f", "gen.txt");
  const plan = { steps: [["switch", "gen"]], note: "" };
  const plain = await runPlan(run, plan);
  assert.equal(blockedBy(plain.result.stderr), "tracked");
  const snap = snapshot(dir);
  const res = await smartCheckout(run, plan, { target: "gen", token: TOKEN });
  assert.equal(res.outcome, "not-switched");
  assert.equal(res.state, "unchanged");
  assert.equal(res.head.branch, "main");
  assert.equal(read(dir, "gen.txt"), "mine\n");
  assert.deepEqual(snapshot(dir), snap);
  assert.equal(aideaRefs(dir), "");
  assert.deepEqual(stashes(dir), stashesBefore);
});

test("Smart Checkout creating a branch from a start point carries the changes", async (t) => {
  const { dir, run, stashesBefore } = fixture(t);
  dirtyOverlap(dir);
  const plan = { steps: [["switch", "-c", "fresh", "top"]], note: "" };
  const res = await smartCheckout(run, plan, { target: "fresh", token: TOKEN });
  assert.equal(res.outcome, "done");
  assert.equal(res.head.branch, "fresh");
  assert.equal(res.head.hash, git(dir, "rev-parse", "top").trim());
  assert.equal(read(dir, "a.txt"), numbered({ 1: "1-top", 10: "10-local" }));
  assert.equal(aideaRefs(dir), "");
  assert.deepEqual(stashes(dir), stashesBefore);
});

test("Smart Checkout creating a branch that tracks a remote branch carries the changes", async (t) => {
  const { dir, run, stashesBefore } = fixture(t);
  write(dir, "a.txt", numbered({ 5: "5-local" }));
  const plan = { steps: [["switch", "-c", "tracked", "--track", "refs/remotes/origin/top"]], note: "" };
  const res = await smartCheckout(run, plan, { target: "origin/top", token: TOKEN });
  assert.equal(res.outcome, "done");
  assert.equal(res.head.branch, "tracked");
  assert.equal(res.head.hash, git(dir, "rev-parse", "refs/remotes/origin/top").trim());
  assert.equal(git(dir, "rev-parse", "--abbrev-ref", "tracked@{upstream}").trim(), "origin/top");
  assert.equal(read(dir, "a.txt"), numbered({ 1: "1-top", 5: "5-local", 10: "10-next" }));
  assert.equal(aideaRefs(dir), "");
  assert.deepEqual(stashes(dir), stashesBefore);
});

test("Smart Checkout to a detached commit carries the changes", async (t) => {
  const { dir, run, stashesBefore } = fixture(t);
  dirtyOverlap(dir);
  const hash = git(dir, "rev-parse", "top").trim();
  const res = await smartCheckout(run, { steps: [["switch", "--detach", hash]], note: "" }, { target: hash.slice(0, 7), token: TOKEN });
  assert.equal(res.outcome, "done");
  assert.equal(res.head.kind, "detached");
  assert.equal(res.head.hash, hash);
  assert.equal(read(dir, "a.txt"), numbered({ 1: "1-top", 10: "10-local" }));
  assert.equal(aideaRefs(dir), "");
  assert.deepEqual(stashes(dir), stashesBefore);
});

test("Smart Checkout reports a plan step that fails after the switch", async (t) => {
  const { dir, run, stashesBefore } = fixture(t);
  dirtyOverlap(dir);
  const plan = { steps: [["switch", "top"], ["merge", "--ff-only", "refs/remotes/origin/top"]], note: "" };
  const res = await smartCheckout(run, plan, { target: "top", token: TOKEN });
  assert.equal(res.outcome, "switched-update-failed");
  assert.equal(res.head.branch, "top");
  assert.equal(res.failed.command[0], "merge");
  assert.notEqual(res.failed.result.code, 0);
  assert.equal(res.backup.kept, false);
  assert.equal(read(dir, "a.txt"), numbered({ 1: "1-top", 10: "10-local" }));
  assert.equal(aideaRefs(dir), "");
  assert.deepEqual(stashes(dir), stashesBefore);
});

test("Smart Checkout with conflicts: detects them although git exits 0, keeps the backup, skips the rest of the plan", async (t) => {
  const { dir, run, stashesBefore } = fixture(t);
  dirtyConflicting(dir);
  const spy = record(run);
  const plan = { steps: [["switch", "clash"], ["merge", "--ff-only", "refs/remotes/origin/top"]], note: "" };
  const res = await smartCheckout(spy, plan, { target: "clash", token: TOKEN });
  assert.equal(res.outcome, "conflicts");
  assert.equal(res.head.branch, "clash");
  assert.deepEqual([...res.conflicts].sort(), ["a.txt", "del.txt", "中文.txt"]);
  assert.equal(res.backup.ref, REF);
  assert.equal(res.backup.kept, true);
  assert.equal(git(dir, "rev-parse", REF).trim(), res.backup.hash);
  assert.equal(spy.calls.some((a) => a[0] === "merge"), false);
  assert.deepEqual(stashes(dir), stashesBefore);
});

test("Keep Changes after conflicts stores the backup as a new stash entry and leaves the conflicts alone", async (t) => {
  const { dir, run, stashesBefore } = fixture(t);
  dirtyConflicting(dir);
  const res = await smartCheckout(run, toClash, { target: "clash", token: TOKEN });
  const conflicted = snapshot(dir);
  const kept = await keepChanges(run, res.backup, { target: "clash" });
  assert.equal(kept.ok, true);
  assert.equal(kept.storedAs, "stash@{0}");
  assert.equal(kept.ref, REF);
  assert.equal(kept.head.branch, "clash");
  assert.deepEqual(stashes(dir), [res.backup.hash, ...stashesBefore]);
  assert.match(git(dir, "stash", "list", "-1"), /aidea: before Smart Checkout to clash/);
  assert.equal(aideaRefs(dir), "");
  assert.deepEqual(snapshot(dir), conflicted);
});

test("Keep Changes keeps the ref when git stash store fails", async (t) => {
  const { dir, run, stashesBefore } = fixture(t);
  dirtyConflicting(dir);
  const res = await smartCheckout(run, toClash, { target: "clash", token: TOKEN });
  const failing = (args, opts) => (args[0] === "stash" && args[1] === "store"
    ? Promise.resolve({ code: 1, stdout: "", stderr: "no" })
    : run(args, opts));
  const kept = await keepChanges(failing, res.backup, { target: "clash" });
  assert.equal(kept.ok, false);
  assert.equal(kept.storedAs, null);
  assert.equal(kept.ref, REF);
  assert.equal(kept.failed.result.stderr, "no");
  assert.equal(git(dir, "rev-parse", REF).trim(), res.backup.hash);
  assert.deepEqual(stashes(dir), stashesBefore);
});

test("Roll Back after conflicts returns to the exact state before Smart Checkout", async (t) => {
  const { dir, run, stashesBefore } = fixture(t);
  dirtyConflicting(dir);
  const snap = snapshot(dir);
  const res = await smartCheckout(run, toClash, { target: "clash", token: TOKEN });
  assert.equal(res.outcome, "conflicts");
  write(dir, "b.txt", numbered({ 5: "5-after-switch" }));
  const back = await rollBack(run, res.backup, res.origin);
  assert.equal(back.ok, true);
  assert.equal(back.failedAt, null);
  assert.equal(back.head.branch, "main");
  assert.deepEqual(snapshot(dir), snap);
  assert.equal(read(dir, "u.txt"), "u\n");
  assert.equal(fs.existsSync(path.join(dir, "e.txt")), false);
  assert.equal(aideaRefs(dir), "");
  assert.deepEqual(stashes(dir), stashesBefore);
});

test("Smart Checkout from a detached HEAD carries the changes", async (t) => {
  const { dir, run, stashesBefore } = fixture(t);
  git(dir, "switch", "-q", "--detach", "main");
  dirtyOverlap(dir);
  const res = await smartCheckout(run, toTop, { target: "top", token: TOKEN });
  assert.equal(res.outcome, "done");
  assert.equal(res.origin.kind, "detached");
  assert.equal(res.head.branch, "top");
  assert.equal(read(dir, "a.txt"), numbered({ 1: "1-top", 10: "10-local" }));
  assert.equal(aideaRefs(dir), "");
  assert.deepEqual(stashes(dir), stashesBefore);
});

test("Roll Back after conflicts from a detached HEAD stays detached on the same commit", async (t) => {
  const { dir, run, stashesBefore } = fixture(t);
  git(dir, "switch", "-q", "--detach", "main");
  dirtyConflicting(dir);
  const snap = snapshot(dir);
  const res = await smartCheckout(run, toClash, { target: "clash", token: TOKEN });
  assert.equal(res.outcome, "conflicts");
  const back = await rollBack(run, res.backup, res.origin);
  assert.equal(back.ok, true);
  assert.equal(back.head.kind, "detached");
  assert.equal(back.head.hash, snap.head);
  assert.equal(snapshot(dir).branch, "");
  assert.deepEqual(snapshot(dir), snap);
  assert.equal(aideaRefs(dir), "");
  assert.deepEqual(stashes(dir), stashesBefore);
});

test("Roll Back stops and keeps the backup when the origin branch was deleted", async (t) => {
  const { dir, run, stashesBefore } = fixture(t);
  dirtyConflicting(dir);
  const res = await smartCheckout(run, toClash, { target: "clash", token: TOKEN });
  git(dir, "branch", "-q", "-D", "main");
  const back = await rollBack(run, res.backup, res.origin);
  assert.equal(back.ok, false);
  assert.equal(back.failedAt, 1);
  assert.deepEqual(back.command, ["switch", "main"]);
  assert.notEqual(back.result.code, 0);
  assert.equal(git(dir, "rev-parse", REF).trim(), res.backup.hash);
  assert.deepEqual(stashes(dir), stashesBefore);
});

test("a stash added by another program while the flow runs survives (no stash store)", async (t) => {
  const { dir, run, stashesBefore } = fixture(t);
  dirtyOverlap(dir);
  const extra = () => {
    write(dir, "c.txt", numbered({ 7: "7-extra" }));
    git(dir, "stash", "push", "-q", "-m", "extra", "--", "c.txt");
  };
  const racing = before(run, (a) => a[0] === "update-ref" && a[1] === "-d", extra);
  const res = await smartCheckout(racing, toTop, { target: "top", token: TOKEN });
  assert.equal(res.outcome, "done");
  const after = stashes(dir);
  assert.equal(after.length, stashesBefore.length + 1);
  assert.deepEqual(after.slice(1), stashesBefore);
  assert.equal(git(dir, "show", "stash@{0}:c.txt"), numbered({ 7: "7-extra" }));
  assert.equal(aideaRefs(dir), "");
});

test("a stash added while the flow runs survives and storedAs points at the right entry", async (t) => {
  const { dir, run, stashesBefore } = fixture(t);
  write(dir, "a.txt", numbered({ 10: "10-staged" }));
  git(dir, "add", "a.txt");
  write(dir, "a.txt", numbered());
  write(dir, "b.txt", numbered({ 10: "10-local" }));
  const extra = () => {
    write(dir, "c.txt", numbered({ 7: "7-extra" }));
    git(dir, "stash", "push", "-q", "-m", "extra", "--", "c.txt");
  };
  const racing = before(run, (a) => a[0] === "stash" && a[1] === "list", extra);
  const res = await smartCheckout(racing, toTop, { target: "top", token: TOKEN });
  assert.equal(res.outcome, "done");
  assert.equal(res.storedAs, "stash@{1}");
  const after = stashes(dir);
  assert.equal(after[1], res.backup.hash);
  assert.deepEqual(after.slice(2), stashesBefore);
  assert.equal(git(dir, "show", "stash@{0}:c.txt"), numbered({ 7: "7-extra" }));
});

test("Smart Checkout with nothing to carry changes nothing", async (t) => {
  const { dir, run, stashesBefore } = fixture(t);
  const snap = snapshot(dir);
  const res = await smartCheckout(run, toTop, { target: "top", token: TOKEN });
  assert.equal(res.outcome, "nothing-to-carry");
  assert.equal(res.backup, null);
  assert.equal(res.head.branch, "main");
  assert.deepEqual(snapshot(dir), snap);
  assert.equal(aideaRefs(dir), "");
  assert.deepEqual(stashes(dir), stashesBefore);
});

test("Smart Checkout aborts when stash create fails on unresolved conflicts, even though it prints text", async (t) => {
  const { dir, run, stashesBefore } = fixture(t);
  git(dir, "switch", "-q", "top");
  assert.throws(() => git(dir, "merge", "-q", "clash"));
  const snap = snapshot(dir);
  const created = await run(["stash", "create", "probe"]);
  assert.equal(created.code, 1);
  assert.notEqual(created.stdout.trim(), "");
  const res = await smartCheckout(run, { steps: [["switch", "main"]], note: "" }, { target: "main", token: TOKEN });
  assert.equal(res.outcome, "aborted");
  assert.equal(res.failed.command[0], "stash");
  assert.equal(res.backup, null);
  assert.deepEqual(snapshot(dir), snap);
  assert.equal(aideaRefs(dir), "");
  assert.deepEqual(stashes(dir), stashesBefore);
});

test("Smart Checkout aborts without changing the repo when the backup ref cannot be created", async (t) => {
  const { dir, run, stashesBefore } = fixture(t);
  dirtyOverlap(dir);
  git(dir, "update-ref", `${REF}/x`, "HEAD");
  const snap = snapshot(dir);
  const res = await smartCheckout(run, toTop, { target: "top", token: TOKEN });
  assert.equal(res.outcome, "aborted");
  assert.equal(res.failed.command[0], "update-ref");
  assert.equal(res.backup, null);
  assert.deepEqual(snapshot(dir), snap);
  assert.deepEqual(stashes(dir), stashesBefore);
});

test("Smart Checkout aborts when git diff --cached --quiet itself errors", async (t) => {
  const { dir, run, stashesBefore } = fixture(t);
  write(dir, "a.txt", numbered({ 10: "10-staged" }));
  git(dir, "add", "a.txt");
  const snap = snapshot(dir);
  const broken = (args, opts) => (args.includes("--quiet")
    ? Promise.resolve({ code: 129, stdout: "", stderr: "usage" })
    : run(args, opts));
  const res = await smartCheckout(broken, toTop, { target: "top", token: TOKEN });
  assert.equal(res.outcome, "aborted");
  assert.equal(res.failed.result.code, 129);
  assert.equal(res.backup.kept, false);
  assert.deepEqual(snapshot(dir), snap);
  assert.equal(aideaRefs(dir), "");
  assert.deepEqual(stashes(dir), stashesBefore);
});

test("Smart Checkout aborts when listing the staged files fails after the diff said there are some", async (t) => {
  const { dir, run, stashesBefore } = fixture(t);
  write(dir, "a.txt", numbered({ 10: "10-staged" }));
  git(dir, "add", "a.txt");
  const snap = snapshot(dir);
  const broken = (args, opts) => (args.includes("--name-only") && args.includes("--cached")
    ? Promise.resolve({ code: 128, stdout: "", stderr: "fatal" })
    : run(args, opts));
  const res = await smartCheckout(broken, toTop, { target: "top", token: TOKEN });
  assert.equal(res.outcome, "aborted");
  assert.equal(res.failed.result.code, 128);
  assert.deepEqual(snapshot(dir), snap);
  assert.equal(aideaRefs(dir), "");
  assert.deepEqual(stashes(dir), stashesBefore);
});

test("Smart Checkout keeps the backup when restoring the index fails after the switch was refused", async (t) => {
  const { dir, run, stashesBefore } = fixture(t);
  write(dir, "a.txt", numbered({ 10: "10-staged" }));
  git(dir, "add", "a.txt");
  const broken = (args, opts) => (args[0] === "read-tree"
    ? Promise.resolve({ code: 1, stdout: "", stderr: "nope" })
    : run(args, opts));
  const res = await smartCheckout(broken, { steps: [["switch", "nosuch"]], note: "" }, { target: "nosuch", token: TOKEN });
  assert.equal(res.outcome, "not-switched");
  assert.equal(res.backup.kept, true);
  assert.equal(res.restoreFailed.result.stderr, "nope");
  assert.equal(res.state, "unverified");
  assert.equal(git(dir, "rev-parse", REF).trim(), res.backup.hash);
  assert.deepEqual(stashes(dir), stashesBefore);
});

test("Smart Checkout keeps the backup and says so when HEAD moved before the failed switch was cleaned up", async (t) => {
  const { dir, run, stashesBefore } = fixture(t);
  dirtyOverlap(dir);
  const moved = (args, opts) => {
    if (args[0] === "switch" && args[1] === "--merge") {
      git(dir, "reset", "-q", "--soft", "top");
      return Promise.resolve({ code: 1, stdout: "", stderr: "refused" });
    }
    return run(args, opts);
  };
  const res = await smartCheckout(moved, toTop, { target: "top", token: TOKEN });
  assert.equal(res.outcome, "not-switched");
  assert.equal(res.headMoved, true);
  assert.equal(res.state, "unverified");
  assert.equal(res.backup.kept, true);
  assert.equal(git(dir, "rev-parse", REF).trim(), res.backup.hash);
  assert.deepEqual(stashes(dir), stashesBefore);
});

// ---- cherry-pick, revert and merge ----

const OP_TOKEN = "tok2";

function applyRepo(t) {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), "aidea-gitflow-"));
  t.after(() => fs.rmSync(base, { recursive: true, force: true }));
  const dir = path.join(base, "work");
  git(base, "init", "-q", "-b", "main", dir);
  write(dir, "a.txt", numbered());
  write(dir, "b.txt", numbered());
  commitAll(dir, "base");
  return { dir, run: makeRun(dir) };
}

const change = (dir, files) => {
  for (const [name, content] of Object.entries(files)) {
    if (content === null) fs.rmSync(path.join(dir, name));
    else write(dir, name, content);
  }
};

const commitFiles = (dir, files, message) => {
  change(dir, files);
  commitAll(dir, message);
  return git(dir, "rev-parse", "HEAD").trim();
};

const onBranch = (dir, branch, files) => {
  git(dir, "switch", "-q", "-c", branch, "main");
  const hash = commitFiles(dir, files, branch);
  git(dir, "switch", "-q", "main");
  return hash;
};

const has = (dir, name) => {
  try {
    git(dir, "rev-parse", "-q", "--verify", name);
    return true;
  } catch {
    return false;
  }
};

const status = (dir) => git(dir, "status", "--porcelain");
const subject = (dir) => git(dir, "log", "-1", "--format=%s").trim();
const exists = (dir, name) => fs.existsSync(path.join(dir, name));
const reader = (dir) => async (name) => {
  try {
    return await fs.promises.readFile(path.join(dir, name), "utf8");
  } catch {
    return null;
  }
};
const unmerged = (dir) => parseUnmerged(git(dir, "ls-files", "-u", "-z"));

const pick = (hash) => ({ op: "cherry-pick", args: applyArgs("cherry-pick", hash), label: hash.slice(0, 7) });
const revert = (hash) => ({ op: "revert", args: applyArgs("revert", hash), label: hash.slice(0, 7) });
const merge = (branch) => ({
  op: "merge",
  args: mergeArgs({ short: branch, kind: "local", name: `refs/heads/${branch}` }, { refs: [], current: "main" }),
  label: branch,
});

const saveManually = (dir, op) => {
  change(dir, { "a.txt": numbered({ 10: "10-local" }) });
  const hash = git(dir, "stash", "create").trim();
  const ref = backupRef("saved", op, OP_TOKEN);
  git(dir, "update-ref", ref, hash);
  git(dir, "reset", "-q", "--hard");
  return { ref, hash, phase: "saved", op, token: OP_TOKEN };
};

test("applyChange cherry-picks a commit", async (t) => {
  const { dir, run } = applyRepo(t);
  const hash = onBranch(dir, "pick", { "a.txt": numbered({ 1: "1-pick" }) });
  const res = await applyChange(run, pick(hash), isDir);
  assert.equal(res.outcome, "done");
  assert.equal(read(dir, "a.txt"), numbered({ 1: "1-pick" }));
  assert.equal(subject(dir), "pick");
  assert.equal(res.head.branch, "main");
});

test("applyChange reverts a commit", async (t) => {
  const { dir, run } = applyRepo(t);
  const hash = commitFiles(dir, { "a.txt": numbered({ 1: "1-x" }) }, "x");
  const res = await applyChange(run, revert(hash), isDir);
  assert.equal(res.outcome, "done");
  assert.equal(read(dir, "a.txt"), numbered());
  assert.equal(subject(dir), 'Revert "x"');
});

test("applyChange merges a branch", async (t) => {
  const { dir, run } = applyRepo(t);
  onBranch(dir, "feat", { "a.txt": numbered({ 1: "1-feat" }) });
  commitFiles(dir, { "b.txt": numbered({ 10: "10-main" }) }, "main");
  const res = await applyChange(run, merge("feat"), isDir);
  assert.equal(res.outcome, "done");
  assert.equal(subject(dir), "Merge branch 'feat'");
  assert.equal(read(dir, "a.txt"), numbered({ 1: "1-feat" }));
});

test("applyChange cherry-pick with conflicts lists them and leaves the operation in progress", async (t) => {
  const { dir, run } = applyRepo(t);
  const hash = onBranch(dir, "pick", { "a.txt": numbered({ 1: "1-pick" }) });
  commitFiles(dir, { "a.txt": numbered({ 1: "1-main" }) }, "main");
  const res = await applyChange(run, pick(hash), isDir);
  assert.equal(res.outcome, "conflicts");
  assert.deepEqual(res.conflicts.map(({ path, stages }) => ({ path, stages })), [{ path: "a.txt", stages: [1, 2, 3] }]);
  assert.equal(has(dir, "CHERRY_PICK_HEAD"), true);
});

test("applyChange revert with conflicts lists them and leaves the operation in progress", async (t) => {
  const { dir, run } = applyRepo(t);
  const hash = commitFiles(dir, { "a.txt": numbered({ 1: "1-x" }) }, "x");
  commitFiles(dir, { "a.txt": numbered({ 1: "1-y" }) }, "y");
  const res = await applyChange(run, revert(hash), isDir);
  assert.equal(res.outcome, "conflicts");
  assert.deepEqual(res.conflicts.map(({ path, stages }) => ({ path, stages })), [{ path: "a.txt", stages: [1, 2, 3] }]);
  assert.equal(has(dir, "REVERT_HEAD"), true);
});

test("applyChange merge with conflicts lists them and leaves the operation in progress", async (t) => {
  const { dir, run } = applyRepo(t);
  onBranch(dir, "feat", { "a.txt": numbered({ 1: "1-feat" }) });
  commitFiles(dir, { "a.txt": numbered({ 1: "1-main" }) }, "main");
  const res = await applyChange(run, merge("feat"), isDir);
  assert.equal(res.outcome, "conflicts");
  assert.deepEqual(res.conflicts.map(({ path, stages }) => ({ path, stages })), [{ path: "a.txt", stages: [1, 2, 3] }]);
  assert.equal(has(dir, "MERGE_HEAD"), true);
});

test("applyChange skips a cherry-pick whose changes are already in HEAD", async (t) => {
  const { dir, run } = applyRepo(t);
  const hash = onBranch(dir, "pick", { "a.txt": numbered({ 5: "5-same" }) });
  const before = commitFiles(dir, { "a.txt": numbered({ 5: "5-same" }) }, "same");
  const res = await applyChange(run, pick(hash), isDir);
  assert.equal(res.outcome, "already-applied");
  assert.equal(has(dir, "CHERRY_PICK_HEAD"), false);
  assert.equal(git(dir, "rev-parse", "HEAD").trim(), before);
  assert.equal(status(dir), "");
});

for (const op of ["cherry-pick", "revert"]) {
  test(`${op}: Accept Yours on the only conflict leaves nothing to commit, Continue says so and Skip ends it`, async (t) => {
    const { dir, run } = applyRepo(t);
    let spec;
    if (op === "cherry-pick") {
      const hash = onBranch(dir, "pick", { "a.txt": numbered({ 1: "1-pick" }) });
      commitFiles(dir, { "a.txt": numbered({ 1: "1-main" }) }, "main");
      spec = pick(hash);
    } else {
      const hash = commitFiles(dir, { "a.txt": numbered({ 1: "1-x" }) }, "x");
      commitFiles(dir, { "a.txt": numbered({ 1: "1-y" }) }, "y");
      spec = revert(hash);
    }
    const head = git(dir, "rev-parse", "HEAD").trim();
    const started = await applyChange(run, spec, isDir);
    assert.equal(started.outcome, "conflicts");
    const kept = await keepSide(run, started.conflicts[0], "ours", "op");
    assert.deepEqual(kept, { ok: true, failed: null });
    const res = await continueOp(run, op, { readFile: reader(dir), isDir });
    assert.equal(res.outcome, "empty");
    const opHead = op === "cherry-pick" ? "CHERRY_PICK_HEAD" : "REVERT_HEAD";
    assert.equal(has(dir, opHead), true);
    const ended = await endOp(run, op, "skip", isDir);
    assert.equal(ended.outcome, "done");
    assert.equal(has(dir, opHead), false);
    assert.equal(git(dir, "rev-parse", "HEAD").trim(), head);
    assert.equal(status(dir), "");
  });
}

const refusals = [
  {
    name: "a binary file changed on both sides",
    setup: (dir) => {
      commitFiles(dir, { "bin.dat": Buffer.from([0, 1, 1]) }, "bin");
      const hash = onBranch(dir, "pick", { "bin.dat": Buffer.from([0, 2, 2]) });
      commitFiles(dir, { "bin.dat": Buffer.from([0, 3, 3]) }, "main");
      return { hash, file: "bin.dat", reason: "binary" };
    },
  },
  {
    name: "a file I changed and they deleted",
    setup: (dir) => {
      const hash = onBranch(dir, "pick", { "a.txt": null });
      commitFiles(dir, { "a.txt": numbered({ 1: "1-main" }) }, "main");
      return { hash, file: "a.txt", reason: "deleted" };
    },
  },
  {
    name: "a file I deleted and they changed",
    setup: (dir) => {
      const hash = onBranch(dir, "pick", { "a.txt": numbered({ 1: "1-pick" }) });
      commitFiles(dir, { "a.txt": null }, "main");
      return { hash, file: "a.txt", reason: "deleted" };
    },
  },
];

for (const { name, setup } of refusals) {
  test(`Continue refuses ${name}; Accept Theirs lets it finish`, async (t) => {
    const { dir, run } = applyRepo(t);
    const { hash, file, reason } = setup(dir);
    const started = await applyChange(run, pick(hash), isDir);
    assert.equal(started.outcome, "conflicts");
    const res = await continueOp(run, "cherry-pick", { readFile: reader(dir), isDir });
    assert.equal(res.outcome, "refused");
    assert.deepEqual(res.refused, [{ path: file, reason }]);
    assert.equal(has(dir, "CHERRY_PICK_HEAD"), true);
    assert.equal(unmerged(dir).length, 1);

    const kept = await keepSide(run, unmerged(dir)[0], "theirs", "op");
    assert.equal(kept.ok, true);
    const done = await continueOp(run, "cherry-pick", { readFile: reader(dir), isDir });
    assert.equal(done.outcome, "done");
    assert.equal(has(dir, "CHERRY_PICK_HEAD"), false);
    assert.equal(subject(dir), "pick");
  });
}

test("Continue refuses a text file that still has conflict markers, and adds it once they are gone", async (t) => {
  const { dir, run } = applyRepo(t);
  onBranch(dir, "feat", { "a.txt": numbered({ 1: "1-feat" }) });
  commitFiles(dir, { "a.txt": numbered({ 1: "1-main" }) }, "main");
  assert.equal((await applyChange(run, merge("feat"), isDir)).outcome, "conflicts");
  const refused = await continueOp(run, "merge", { readFile: reader(dir), isDir });
  assert.equal(refused.outcome, "refused");
  assert.deepEqual(refused.refused, [{ path: "a.txt", reason: "markers" }]);
  write(dir, "a.txt", numbered({ 1: "1-both" }));
  const res = await continueOp(run, "merge", { readFile: reader(dir), isDir });
  assert.equal(res.outcome, "done");
  assert.equal(has(dir, "MERGE_HEAD"), false);
  assert.equal(subject(dir), "Merge branch 'feat'");
  assert.equal(read(dir, "a.txt"), numbered({ 1: "1-both" }));
});

const blockedCases = [
  {
    name: "cherry-pick, unstaged changes",
    op: "cherry-pick",
    local: (dir) => change(dir, { "a.txt": numbered({ 10: "10-local" }) }),
    kind: "tracked",
    files: ["a.txt"],
  },
  {
    name: "cherry-pick, staged changes",
    op: "cherry-pick",
    local: (dir) => {
      change(dir, { "b.txt": numbered({ 10: "10-staged" }) });
      git(dir, "add", "b.txt");
    },
    kind: "tracked",
    files: ["b.txt"],
  },
  {
    name: "cherry-pick, untracked file",
    op: "cherry-pick",
    local: (dir) => change(dir, { "n.txt": "local\n" }),
    kind: "untracked",
    files: ["n.txt"],
  },
  {
    name: "revert, staged changes",
    op: "revert",
    local: (dir) => {
      change(dir, { "b.txt": numbered({ 10: "10-staged" }) });
      git(dir, "add", "b.txt");
    },
    kind: "tracked",
    files: ["b.txt"],
  },
  {
    name: "merge, unstaged changes",
    op: "merge",
    local: (dir) => change(dir, { "a.txt": numbered({ 10: "10-local" }) }),
    kind: "tracked",
    files: ["a.txt"],
  },
  {
    name: "merge, staged changes",
    op: "merge",
    local: (dir) => {
      change(dir, { "a.txt": numbered({ 10: "10-staged" }) });
      git(dir, "add", "a.txt");
    },
    kind: "tracked",
    files: ["a.txt"],
  },
  {
    name: "merge, untracked file (fast-forward)",
    op: "merge",
    fastForward: true,
    local: (dir) => change(dir, { "n.txt": "local\n" }),
    kind: "untracked",
    files: ["n.txt"],
  },
];

for (const c of blockedCases) {
  test(`applyChange blocked by local changes: ${c.name}`, async (t) => {
    const { dir, run } = applyRepo(t);
    let spec;
    if (c.op === "revert") {
      spec = revert(commitFiles(dir, { "a.txt": numbered({ 1: "1-x" }), "n.txt": "theirs\n" }, "x"));
      git(dir, "rm", "-q", "n.txt");
      git(dir, "commit", "-q", "-m", "drop n");
    } else {
      const hash = onBranch(dir, "feat", { "a.txt": numbered({ 1: "1-feat" }), "n.txt": "theirs\n" });
      if (!c.fastForward) commitFiles(dir, { "b.txt": numbered({ 1: "1-main" }) }, "main");
      spec = c.op === "merge" ? merge("feat") : pick(hash);
    }
    c.local(dir);
    const head = git(dir, "rev-parse", "HEAD").trim();
    const before = status(dir);
    const res = await applyChange(run, spec, isDir);
    assert.equal(res.outcome, "blocked");
    assert.equal(res.kind, c.kind);
    assert.deepEqual(res.files, c.files);
    assert.equal(git(dir, "rev-parse", "HEAD").trim(), head);
    assert.equal(status(dir), before);
    for (const name of ["MERGE_HEAD", "CHERRY_PICK_HEAD", "REVERT_HEAD"]) assert.equal(has(dir, name), false);
  });
}

test("Stash Changes and Retry cherry-picks and puts the changes back, leaving no backup or stash", async (t) => {
  const { dir, run } = applyRepo(t);
  const hash = onBranch(dir, "pick", { "a.txt": numbered({ 1: "1-pick" }) });
  change(dir, { "a.txt": numbered({ 10: "10-local" }) });
  assert.equal((await applyChange(run, pick(hash), isDir)).outcome, "blocked");
  const res = await applyWithChangesSaved(run, { ...pick(hash), token: OP_TOKEN }, isDir);
  assert.equal(res.outcome, "done-restored");
  assert.equal(subject(dir), "pick");
  assert.equal(read(dir, "a.txt"), numbered({ 1: "1-pick", 10: "10-local" }));
  assert.equal(status(dir), " M a.txt\n");
  assert.equal(res.storedAs, null);
  assert.equal(aideaRefs(dir), "");
  assert.deepEqual(stashes(dir), []);
});

test("Smart Merge merges and puts staged changes back as unstaged ones", async (t) => {
  const { dir, run } = applyRepo(t);
  onBranch(dir, "feat", { "a.txt": numbered({ 1: "1-feat" }) });
  commitFiles(dir, { "b.txt": numbered({ 10: "10-main" }) }, "main");
  change(dir, { "a.txt": numbered({ 5: "5-staged" }) });
  git(dir, "add", "a.txt");
  const res = await applyWithChangesSaved(run, { ...merge("feat"), token: OP_TOKEN }, isDir);
  assert.equal(res.outcome, "done-restored");
  assert.equal(subject(dir), "Merge branch 'feat'");
  assert.equal(read(dir, "a.txt"), numbered({ 1: "1-feat", 5: "5-staged" }));
  assert.equal(status(dir), " M a.txt\n");
  assert.equal(aideaRefs(dir), "");
  assert.deepEqual(stashes(dir), []);
});

const waitingRepo = (t) => {
  const repo = applyRepo(t);
  const { dir } = repo;
  const hash = onBranch(dir, "pick", { "a.txt": numbered({ 1: "1-pick" }) });
  commitFiles(dir, { "a.txt": numbered({ 1: "1-main" }) }, "main");
  change(dir, { "a.txt": numbered({ 1: "1-main", 10: "10-local" }) });
  return { ...repo, hash };
};

test("Stash Changes and Retry that stops on conflicts keeps the changes in saved/ until Continue, then puts them back", async (t) => {
  const { dir, run, hash } = waitingRepo(t);
  const res = await applyWithChangesSaved(run, { ...pick(hash), token: OP_TOKEN }, isDir);
  assert.equal(res.outcome, "waiting");
  assert.deepEqual(res.conflicts.map(({ path, stages }) => ({ path, stages })), [{ path: "a.txt", stages: [1, 2, 3] }]);
  assert.equal(res.backup.phase, "saved");
  assert.equal(res.backup.ref, backupRef("saved", "cherry-pick", OP_TOKEN));
  assert.equal(git(dir, "rev-parse", res.backup.ref).trim(), res.backup.hash);
  assert.equal(read(dir, "a.txt").includes("10-local"), false);

  await keepSide(run, res.conflicts[0], "theirs", "op");
  const continued = await continueOp(run, "cherry-pick", { readFile: reader(dir), isDir });
  assert.equal(continued.outcome, "done");
  assert.equal(has(dir, "CHERRY_PICK_HEAD"), false);

  const backups = (await readBackupRefs(run)).items;
  assert.equal(backups.length, 1);
  assert.deepEqual(backups[0], res.backup);
  const restored = await restoreChanges(run, backups[0], isDir);
  assert.equal(restored.outcome, "done");
  assert.equal(read(dir, "a.txt"), numbered({ 1: "1-pick", 10: "10-local" }));
  assert.equal(aideaRefs(dir), "");
});

test("Stash Changes and Retry that stops on conflicts puts the changes back after Abort", async (t) => {
  const { dir, run, hash } = waitingRepo(t);
  const res = await applyWithChangesSaved(run, { ...pick(hash), token: OP_TOKEN }, isDir);
  assert.equal(res.outcome, "waiting");
  const ended = await endOp(run, "cherry-pick", "abort", isDir);
  assert.equal(ended.outcome, "done");
  assert.equal(has(dir, "CHERRY_PICK_HEAD"), false);
  const restored = await restoreChanges(run, res.backup, isDir);
  assert.equal(restored.outcome, "done");
  assert.equal(read(dir, "a.txt"), numbered({ 1: "1-main", 10: "10-local" }));
  assert.equal(status(dir), " M a.txt\n");
  assert.equal(aideaRefs(dir), "");
});

const restoreConflictRepo = (t, picked, local) => {
  const repo = applyRepo(t);
  const { dir } = repo;
  const hash = onBranch(dir, "pick", picked);
  change(dir, local);
  return { ...repo, hash };
};

test("putting changes back conflicts: Keep My Changes keeps the original change unstaged, Done leaves nothing staged", async (t) => {
  const { dir, run, hash } = restoreConflictRepo(t, { "a.txt": numbered({ 1: "1-pick" }) }, { "a.txt": numbered({ 1: "1-local" }) });
  const res = await applyWithChangesSaved(run, { ...pick(hash), token: OP_TOKEN }, isDir);
  assert.equal(res.outcome, "restore-conflicts");
  assert.deepEqual(res.conflicts.map(({ path, stages }) => ({ path, stages })), [{ path: "a.txt", stages: [1, 2, 3] }]);
  assert.equal(res.backup.phase, "restoring");
  assert.equal(git(dir, "rev-parse", backupRef("restoring", "cherry-pick", OP_TOKEN)).trim(), res.backup.hash);
  assert.equal(subject(dir), "pick");

  assert.deepEqual(await keepSide(run, res.conflicts[0], "theirs", "restore"), { ok: true, failed: null });
  assert.equal(status(dir), " M a.txt\n");
  assert.equal(read(dir, "a.txt"), numbered({ 1: "1-local" }));

  const done = await finishRestore(run, res.backup, []);
  assert.equal(done.outcome, "done");
  assert.equal(git(dir, "diff", "--cached", "--name-only"), "");
  assert.equal(status(dir), " M a.txt\n");
  assert.equal(aideaRefs(dir), "");
  assert.deepEqual(stashes(dir), []);
});

test("putting changes back conflicts: Keep Committed keeps the result", async (t) => {
  const { dir, run, hash } = restoreConflictRepo(t, { "a.txt": numbered({ 1: "1-pick" }) }, { "a.txt": numbered({ 1: "1-local" }) });
  const res = await applyWithChangesSaved(run, { ...pick(hash), token: OP_TOKEN }, isDir);
  assert.equal(res.outcome, "restore-conflicts");
  await keepSide(run, res.conflicts[0], "ours", "restore");
  assert.equal(read(dir, "a.txt"), numbered({ 1: "1-pick" }));
  assert.equal(status(dir), "");
  assert.equal((await finishRestore(run, res.backup, [])).outcome, "done");
  assert.equal(aideaRefs(dir), "");
});

test("Done unstages the files that git stash apply merged cleanly next to a conflict", async (t) => {
  const { dir, run, hash } = restoreConflictRepo(
    t,
    { "a.txt": numbered({ 1: "1-pick" }) },
    { "a.txt": numbered({ 1: "1-local" }), "b.txt": numbered({ 9: "9-local" }) },
  );
  const res = await applyWithChangesSaved(run, { ...pick(hash), token: OP_TOKEN }, isDir);
  assert.equal(res.outcome, "restore-conflicts");
  await keepSide(run, res.conflicts[0], "theirs", "restore");
  assert.equal((await finishRestore(run, res.backup, [])).outcome, "done");
  assert.equal(git(dir, "diff", "--cached", "--name-only"), "");
  assert.equal(status(dir), " M a.txt\n M b.txt\n");
  assert.equal(read(dir, "b.txt"), numbered({ 9: "9-local" }));
});

test("putting changes back over a deleted file: Keep My Changes leaves it untracked with the original change", async (t) => {
  const { dir, run, hash } = restoreConflictRepo(t, { "a.txt": null }, { "a.txt": numbered({ 1: "1-local" }) });
  const res = await applyWithChangesSaved(run, { ...pick(hash), token: OP_TOKEN }, isDir);
  assert.equal(res.outcome, "restore-conflicts");
  assert.deepEqual(res.conflicts.map(({ path, stages }) => ({ path, stages })), [{ path: "a.txt", stages: [1, 3] }]);
  await keepSide(run, res.conflicts[0], "theirs", "restore");
  assert.equal(status(dir), "?? a.txt\n");
  assert.equal(read(dir, "a.txt"), numbered({ 1: "1-local" }));
  assert.equal((await finishRestore(run, res.backup, [])).outcome, "done");
  assert.equal(status(dir), "?? a.txt\n");
  assert.equal(aideaRefs(dir), "");
});

test("putting changes back over a deleted file: Keep Committed deletes it", async (t) => {
  const { dir, run, hash } = restoreConflictRepo(t, { "a.txt": null }, { "a.txt": numbered({ 1: "1-local" }) });
  const res = await applyWithChangesSaved(run, { ...pick(hash), token: OP_TOKEN }, isDir);
  assert.equal(res.outcome, "restore-conflicts");
  await keepSide(run, res.conflicts[0], "ours", "restore");
  assert.equal(exists(dir, "a.txt"), false);
  assert.equal(status(dir), "");
  assert.equal((await finishRestore(run, res.backup, [])).outcome, "done");
  assert.equal(aideaRefs(dir), "");
});

test("Done keeps a staged-only version in the stash list before removing the backup", async (t) => {
  const { dir, run } = applyRepo(t);
  const hash = onBranch(dir, "pick", { "b.txt": numbered({ 1: "1-pick" }) });
  change(dir, { "a.txt": numbered({ 5: "5-staged" }) });
  git(dir, "add", "a.txt");
  change(dir, { "a.txt": numbered(), "b.txt": numbered({ 1: "1-local" }) });
  const res = await applyWithChangesSaved(run, { ...pick(hash), token: OP_TOKEN }, isDir);
  assert.equal(res.outcome, "restore-conflicts");
  assert.deepEqual(res.conflicts.map((c) => c.path), ["b.txt"]);
  await keepSide(run, res.conflicts[0], "theirs", "restore");
  const done = await finishRestore(run, res.backup, []);
  assert.equal(done.outcome, "done");
  assert.equal(done.storedAs, "stash@{0}");
  assert.deepEqual(stashes(dir), [res.backup.hash]);
  assert.equal(git(dir, "show", `${res.backup.hash}^2:a.txt`), numbered({ 5: "5-staged" }));
  assert.equal(aideaRefs(dir), "");
});

test("Done checks files edited by hand: refuses conflict markers, then unstages the resolved file", async (t) => {
  const { dir, run, hash } = restoreConflictRepo(t, { "a.txt": numbered({ 1: "1-pick" }) }, { "a.txt": numbered({ 1: "1-local" }) });
  const res = await applyWithChangesSaved(run, { ...pick(hash), token: OP_TOKEN }, isDir);
  assert.equal(res.outcome, "restore-conflicts");
  const entry = res.conflicts[0];
  const refused = await finishRestore(run, res.backup, [{ ...entry, content: read(dir, "a.txt") }]);
  assert.equal(refused.outcome, "refused");
  assert.deepEqual(refused.refused, [{ path: "a.txt", reason: "markers" }]);
  assert.equal(git(dir, "rev-parse", res.backup.ref).trim(), res.backup.hash);

  write(dir, "a.txt", numbered({ 1: "1-both" }));
  const done = await finishRestore(run, res.backup, [{ ...entry, content: read(dir, "a.txt") }]);
  assert.equal(done.outcome, "done");
  assert.equal(status(dir), " M a.txt\n");
  assert.equal(aideaRefs(dir), "");
});

test("a backup in saved/ with no operation in progress: Restore Changes puts it back", async (t) => {
  const { dir, run } = applyRepo(t);
  const backup = saveManually(dir, "merge");
  const [found] = (await readBackupRefs(run)).items;
  assert.deepEqual(found, backup);
  const res = await restoreChanges(run, found, isDir);
  assert.equal(res.outcome, "done");
  assert.equal(read(dir, "a.txt"), numbered({ 10: "10-local" }));
  assert.equal(aideaRefs(dir), "");
  assert.deepEqual(stashes(dir), []);
});

test("readBackupRefs reports a failed listing instead of an empty one", async (t) => {
  const { dir, run } = applyRepo(t);
  saveManually(dir, "merge");
  const broken = brokenRun(run, (args) => args[0] === "for-each-ref", { code: -1, stdout: "", stderr: "timeout" });
  const res = await readBackupRefs(broken);
  assert.equal(res.ok, false);
  assert.equal(res.failed.command[0], "for-each-ref");
});

test("putting changes back after a restart in the middle of the conflicts: back to the conflicts, no Restore Changes, Done once all are chosen", async (t) => {
  const { dir, run, hash } = restoreConflictRepo(
    t,
    { "a.txt": numbered({ 1: "1-pick" }), "b.txt": numbered({ 1: "1-pick" }) },
    { "a.txt": numbered({ 1: "1-local" }), "b.txt": numbered({ 1: "1-local" }) },
  );
  const first = await applyWithChangesSaved(run, { ...pick(hash), token: OP_TOKEN }, isDir);
  assert.equal(first.outcome, "restore-conflicts");
  await keepSide(run, first.conflicts[0], "theirs", "restore");

  const [found] = (await readBackupRefs(run)).items;
  assert.equal(found.phase, "restoring");
  assert.equal(found.hash, first.backup.hash);
  const before = status(dir);
  const again = await restoreChanges(run, found, isDir);
  assert.equal(again.outcome, "wrong-phase");
  assert.equal(status(dir), before);
  assert.equal(git(dir, "rev-parse", found.ref).trim(), found.hash);

  const left = unmerged(dir);
  assert.deepEqual(left.map((e) => e.path), ["b.txt"]);
  await keepSide(run, left[0], "theirs", "restore");
  assert.deepEqual(unmerged(dir), []);
  const done = await finishRestore(run, found, []);
  assert.equal(done.outcome, "done");
  assert.equal(status(dir), " M a.txt\n M b.txt\n");
  assert.equal(aideaRefs(dir), "");
});

test("Restore Changes when git stash apply fails without conflicts (index.lock): back in saved/, no Done", async (t) => {
  const { dir, run } = applyRepo(t);
  const backup = saveManually(dir, "revert");
  const lock = path.join(dir, ".git", "index.lock");
  fs.writeFileSync(lock, "");
  const res = await restoreChanges(run, backup, isDir);
  assert.equal(res.outcome, "saved");
  assert.equal(res.backup.phase, "saved");
  assert.deepEqual(res.failed.command, ["stash", "apply", backup.hash]);
  assert.equal(aideaRefs(dir), `${backup.hash} commit\t${backup.ref}`);
  assert.equal(status(dir), "");
  assert.equal((await finishRestore(run, res.backup, [])).outcome, "wrong-phase");
  assert.equal(aideaRefs(dir), `${backup.hash} commit\t${backup.ref}`);

  fs.rmSync(lock);
  const retried = await restoreChanges(run, res.backup, isDir);
  assert.equal(retried.outcome, "done");
  assert.equal(read(dir, "a.txt"), numbered({ 10: "10-local" }));
  assert.equal(aideaRefs(dir), "");
});

test("a backup left in applying/ with the working tree unchanged goes back to saved/", async (t) => {
  const { dir, run } = applyRepo(t);
  const saved = saveManually(dir, "cherry-pick");
  const applyingRef = backupRef("applying", "cherry-pick", OP_TOKEN);
  git(dir, "update-ref", applyingRef, saved.hash);
  git(dir, "update-ref", "-d", saved.ref, saved.hash);
  const [found] = (await readBackupRefs(run)).items;
  assert.equal(found.phase, "applying");
  const res = await settleApplying(run, found);
  assert.equal(res.outcome, "saved");
  assert.deepEqual(res.backup, saved);
  assert.equal(aideaRefs(dir), `${saved.hash} commit\t${saved.ref}`);
  assert.equal((await restoreChanges(run, res.backup, isDir)).outcome, "done");
  assert.equal(read(dir, "a.txt"), numbered({ 10: "10-local" }));
});

test("a backup left in applying/ with the working tree changed offers only Move Backup to Stash List", async (t) => {
  const { dir, run } = applyRepo(t);
  const saved = saveManually(dir, "cherry-pick");
  const applyingRef = backupRef("applying", "cherry-pick", OP_TOKEN);
  git(dir, "update-ref", applyingRef, saved.hash);
  git(dir, "update-ref", "-d", saved.ref, saved.hash);
  change(dir, { "b.txt": numbered({ 3: "3-partly" }) });
  const [found] = (await readBackupRefs(run)).items;
  const res = await settleApplying(run, found);
  assert.equal(res.outcome, "uncertain");
  assert.equal(res.backup.ref, applyingRef);
  assert.equal(git(dir, "rev-parse", applyingRef).trim(), saved.hash);
  assert.equal((await restoreChanges(run, res.backup, isDir)).outcome, "wrong-phase");

  const stored = await stashBackup(run, res.backup, "cherry-pick");
  assert.equal(stored.outcome, "stored");
  assert.equal(stored.storedAs, "stash@{0}");
  assert.deepEqual(stashes(dir), [saved.hash]);
  assert.equal(git(dir, "stash", "list", "--format=%gs").trim(), "aidea: before cherry-pick");
  assert.equal(aideaRefs(dir), "");
  assert.equal(read(dir, "b.txt"), numbered({ 3: "3-partly" }));
});

test("Move Backup to Stash List keeps the ref when git stash store fails", async (t) => {
  const { dir, run } = applyRepo(t);
  const saved = saveManually(dir, "merge");
  const broken = (args, opts) => (args[0] === "stash" && args[1] === "store"
    ? Promise.resolve({ code: 1, stdout: "", stderr: "nope" })
    : run(args, opts));
  const res = await stashBackup(broken, saved, "merge");
  assert.equal(res.outcome, "failed");
  assert.equal(res.failed.result.stderr, "nope");
  assert.equal(git(dir, "rev-parse", saved.ref).trim(), saved.hash);
});

test("Restore Changes interrupted while git stash apply runs leaves the backup in applying/ and reports uncertain", async (t) => {
  const { dir, run } = applyRepo(t);
  const backup = saveManually(dir, "merge");
  const killed = async (args, opts) => {
    if (args[0] === "stash" && args[1] === "apply") {
      await run(args, opts);
      return { code: -1, stdout: "", stderr: "timed out" };
    }
    return run(args, opts);
  };
  const res = await restoreChanges(killed, backup, isDir);
  assert.equal(res.outcome, "uncertain");
  assert.equal(res.backup.phase, "applying");
  assert.equal(git(dir, "rev-parse", backupRef("applying", "merge", OP_TOKEN)).trim(), backup.hash);
  assert.equal(has(dir, backup.ref), false);
});

test("Stash Changes and Retry keeps the backup in saved/ when the reset fails", async (t) => {
  const { dir, run } = applyRepo(t);
  const hash = onBranch(dir, "pick", { "a.txt": numbered({ 1: "1-pick" }) });
  change(dir, { "a.txt": numbered({ 10: "10-local" }) });
  const broken = (args, opts) => (args[0] === "reset"
    ? Promise.resolve({ code: 128, stdout: "", stderr: "nope" })
    : run(args, opts));
  const res = await applyWithChangesSaved(broken, { ...pick(hash), token: OP_TOKEN }, isDir);
  assert.equal(res.outcome, "failed");
  assert.equal(res.backup.phase, "saved");
  assert.equal(git(dir, "rev-parse", res.backup.ref).trim(), res.backup.hash);
  assert.equal(read(dir, "a.txt"), numbered({ 10: "10-local" }));
});

test("Continue runs git with GIT_EDITOR=true", async (t) => {
  const { dir, run } = applyRepo(t);
  onBranch(dir, "feat", { "a.txt": numbered({ 1: "1-feat" }) });
  commitFiles(dir, { "a.txt": numbered({ 1: "1-main" }) }, "main");
  assert.equal((await applyChange(run, merge("feat"), isDir)).outcome, "conflicts");
  write(dir, "a.txt", numbered({ 1: "1-both" }));
  const seen = [];
  const watched = (args, opts) => {
    seen.push({ args, env: opts?.env });
    return run(args, opts);
  };
  assert.equal((await continueOp(watched, "merge", { readFile: reader(dir), isDir })).outcome, "done");
  assert.deepEqual(seen.find((c) => c.args.includes("--continue")).env, ["GIT_EDITOR=true"]);
});

test("moving a backup whose old ref was deleted but reported as failed still leaves a ref on the snapshot", async (t) => {
  const { dir, run } = applyRepo(t);
  const saved = saveManually(dir, "cherry-pick");
  const applyingRef = backupRef("applying", "cherry-pick", OP_TOKEN);
  git(dir, "update-ref", applyingRef, saved.hash);
  git(dir, "update-ref", "-d", saved.ref, saved.hash);
  const lying = async (args, opts) => {
    if (args[0] === "update-ref" && args[1] === "-d" && args[2] === applyingRef) {
      await run(args, opts);
      return { code: -1, stdout: "", stderr: "timed out" };
    }
    return run(args, opts);
  };
  const [found] = (await readBackupRefs(run)).items;
  const res = await settleApplying(lying, found);
  const left = git(dir, "for-each-ref", "--format=%(objectname)", "refs/aidea/apply/").split("\n").filter(Boolean);
  assert.ok(left.includes(saved.hash));
  assert.equal(res.outcome, "saved");
  assert.equal(git(dir, "rev-parse", res.backup.ref).trim(), saved.hash);
});

test("moving a backup keeps both refs when checking the old one after a failed delete fails too", async (t) => {
  const { dir, run } = applyRepo(t);
  const saved = saveManually(dir, "cherry-pick");
  const applyingRef = backupRef("applying", "cherry-pick", OP_TOKEN);
  const broken = (args, opts) => {
    if (args[0] === "update-ref" && args[1] === "-d" && args[2] === saved.ref) {
      return Promise.resolve({ code: -1, stdout: "", stderr: "timed out" });
    }
    if (args[0] === "rev-parse" && args.includes(saved.ref)) return Promise.resolve({ code: -1, stdout: "", stderr: "timed out" });
    return run(args, opts);
  };
  const res = await restoreChanges(broken, saved, isDir);
  assert.equal(res.outcome, "saved");
  assert.equal(git(dir, "rev-parse", saved.ref).trim(), saved.hash);
  assert.equal(git(dir, "rev-parse", applyingRef).trim(), saved.hash);
  assert.equal(status(dir), "");
});

// `git stash pop` that conflicts leaves unmerged entries and no *_HEAD, so only the index tells.
const popConflict = (dir) => {
  change(dir, { "b.txt": numbered({ 2: "2-mine" }) });
  git(dir, "stash", "push", "-q");
  commitFiles(dir, { "b.txt": numbered({ 2: "2-other" }) }, "other");
  assert.throws(() => git(dir, "stash", "pop"));
  assert.equal(unmerged(dir).length, 1);
};

test("Restore Changes over unmerged entries left by another command: not-clean, the backup stays in saved/", async (t) => {
  const { dir, run } = applyRepo(t);
  const backup = saveManually(dir, "merge");
  popConflict(dir);
  const before = status(dir);
  const res = await restoreChanges(run, backup, isDir);
  assert.equal(res.outcome, "not-clean");
  assert.deepEqual(res.backup, backup);
  assert.equal(aideaRefs(dir), `${backup.hash} commit\t${backup.ref}`);
  assert.equal(git(dir, "show", `${backup.hash}:a.txt`), numbered({ 10: "10-local" }));
  assert.equal(status(dir), before);
});

test("Restore Changes while a merge is in progress without conflicts: not-clean, nothing touched", async (t) => {
  const { dir, run } = applyRepo(t);
  onBranch(dir, "feat", { "b.txt": numbered({ 1: "1-feat" }) });
  const backup = saveManually(dir, "merge");
  git(dir, "merge", "-q", "--no-commit", "--no-ff", "feat");
  assert.equal(has(dir, "MERGE_HEAD"), true);
  const before = status(dir);
  const res = await restoreChanges(run, backup, isDir);
  assert.equal(res.outcome, "not-clean");
  assert.equal(aideaRefs(dir), `${backup.hash} commit\t${backup.ref}`);
  assert.equal(status(dir), before);
  assert.equal(has(dir, "MERGE_HEAD"), true);
});

test("Restore Changes refused by git because a file it changes was edited since: back in saved/, working tree untouched", async (t) => {
  const { dir, run } = applyRepo(t);
  const backup = saveManually(dir, "revert");
  change(dir, { "a.txt": numbered({ 3: "3-new" }) });
  const res = await restoreChanges(run, backup, isDir);
  assert.equal(res.outcome, "saved");
  assert.equal(res.backup.ref, backup.ref);
  assert.match(res.failed.result.stderr, /would be overwritten/);
  assert.equal(aideaRefs(dir), `${backup.hash} commit\t${backup.ref}`);
  assert.equal(read(dir, "a.txt"), numbered({ 3: "3-new" }));
  assert.equal(status(dir), " M a.txt\n");
});

test("Stash Changes and Retry during a merge in progress: not-clean, no reset, no backup left", async (t) => {
  const { dir, run } = applyRepo(t);
  onBranch(dir, "feat", { "b.txt": numbered({ 1: "1-feat" }) });
  const hash = onBranch(dir, "pick", { "a.txt": numbered({ 1: "1-pick" }) });
  git(dir, "merge", "-q", "--no-commit", "--no-ff", "feat");
  change(dir, { "a.txt": numbered({ 10: "10-local" }) });
  const before = status(dir);
  const res = await applyWithChangesSaved(run, { ...pick(hash), token: OP_TOKEN }, isDir);
  assert.equal(res.outcome, "not-clean");
  assert.equal(res.backup, null);
  assert.equal(has(dir, "MERGE_HEAD"), true);
  assert.equal(status(dir), before);
  assert.equal(read(dir, "a.txt"), numbered({ 10: "10-local" }));
  assert.equal(aideaRefs(dir), "");
});

test("Continue and Done refuse a file in conflict on both sides that cannot be read, as unreadable", async (t) => {
  const { dir, run } = applyRepo(t);
  onBranch(dir, "feat", { "a.txt": numbered({ 1: "1-feat" }) });
  commitFiles(dir, { "a.txt": numbered({ 1: "1-main" }) }, "main");
  assert.equal((await applyChange(run, merge("feat"), isDir)).outcome, "conflicts");
  const unreadable = async () => {
    throw new Error("EACCES");
  };
  const res = await continueOp(run, "merge", { readFile: unreadable, isDir });
  assert.equal(res.outcome, "refused");
  assert.deepEqual(res.refused, [{ path: "a.txt", reason: "unreadable" }]);

  const restoring = { ref: backupRef("restoring", "merge", OP_TOKEN), hash: "0".repeat(40), phase: "restoring", op: "merge", token: OP_TOKEN };
  const done = await finishRestore(run, restoring, [{ path: "a.txt", stages: [1, 2, 3], content: null }]);
  assert.equal(done.outcome, "refused");
  assert.deepEqual(done.refused, [{ path: "a.txt", reason: "unreadable" }]);
});

// ---- merge window: reading the three versions and writing the result back ----

const OK = { code: 0, stdout: "", stderr: "" };
const CONFLICT = { base: numbered(), ours: numbered({ 1: "1-ours" }), theirs: numbered({ 1: "1-theirs" }) };
const RESTORE = { base: numbered(), committed: numbered({ 1: "1-pick" }), local: numbered({ 1: "1-local" }) };
const MERGED = numbered({ 1: "1-merged" });

const gitInput = (cwd, input, ...args) => execFileSync("git", [...IDENT, ...args], { cwd, env: ENV, encoding: "utf8", input });
const bytes = (dir, name) => fs.readFileSync(path.join(dir, name));
const execBits = (dir, name) => fs.statSync(path.join(dir, name)).mode & 0o111;
const entryOf = (dir, name) => unmerged(dir).find((entry) => entry.path === name);

function emptyRepo(t, { config = [], attributes = null }) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "aidea-gitflow-"));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const dir = path.join(root, "work");
  git(root, "init", "-q", "-b", "main", dir);
  for (const [key, value] of config) git(dir, "config", key, value);
  if (attributes !== null) write(dir, ".gitattributes", attributes);
  return dir;
}

const putFiles = (dir, files, mode = "100644") => {
  for (const [name, content] of Object.entries(files)) {
    write(dir, name, content);
    fs.chmodSync(path.join(dir, name), mode === "100755" ? 0o755 : 0o644);
  }
};

function conflictFiles(t, { base, ours, theirs, config, attributes, modes = {} }) {
  const dir = emptyRepo(t, { config, attributes });
  putFiles(dir, base, modes.base);
  commitAll(dir, "base");
  git(dir, "switch", "-q", "-c", "theirs");
  putFiles(dir, theirs, modes.theirs);
  commitAll(dir, "theirs");
  git(dir, "switch", "-q", "main");
  putFiles(dir, ours, modes.ours);
  commitAll(dir, "ours");
  assert.throws(() => git(dir, "merge", "-q", "theirs"));
  return { dir, run: makeRun(dir) };
}

const conflictRepo = (t, { base, ours, theirs, name = "f.txt", config = [], attributes = null, modes }) =>
  conflictFiles(t, { base: { [name]: base }, ours: { [name]: ours }, theirs: { [name]: theirs }, config, attributes, modes });

// Stage 2 is what HEAD committed, stage 3 the change that `git stash apply` tried to put back.
function restoreFiles(t, { base, committed, local, config, attributes }) {
  const dir = emptyRepo(t, { config, attributes });
  putFiles(dir, base);
  commitAll(dir, "base");
  putFiles(dir, local);
  const hash = git(dir, "stash", "create").trim();
  const backup = { ref: backupRef("restoring", "cherry-pick", OP_TOKEN), hash, phase: "restoring", op: "cherry-pick", token: OP_TOKEN };
  git(dir, "update-ref", backup.ref, hash);
  git(dir, "reset", "-q", "--hard");
  putFiles(dir, committed);
  commitAll(dir, "committed");
  assert.throws(() => git(dir, "stash", "apply", "-q", hash));
  return { dir, run: makeRun(dir), backup };
}

const restoreConflict = (t, { base, committed, local, name = "f.txt", config = [], attributes = null }) =>
  restoreFiles(t, { base: { [name]: base }, committed: { [name]: committed }, local: { [name]: local }, config, attributes });

const open = (run, dir, { mode = "accept", name = "f.txt" } = {}) => readMergeInput(run, { path: name, mode }, reader(dir));
const linesOf = (texts) => Object.values(texts).flatMap(splitLines);
const formOf = (input) => worktreeForm(linesOf(input.texts), linesOf(input.filtered));

// Stands in for writeTextFile: compares the file with the baseline and writes only when they match.
const writer = (dir, name, text, expected, { before = null, after = null } = {}) => {
  const fn = async () => {
    fn.calls += 1;
    if (before) await before();
    const now = exists(dir, name) ? read(dir, name) : null;
    if (now !== expected) return false;
    write(dir, name, text);
    if (after) await after();
    return true;
  };
  fn.calls = 0;
  return fn;
};

const failing = (run, match, result = { code: 1, stdout: "", stderr: "fatal: simulated" }) => {
  let left = 1;
  return (args, opts) => {
    if (left > 0 && match(args)) {
      left -= 1;
      return Promise.resolve(result);
    }
    return run(args, opts);
  };
};
const failingAlways = (run, verb) => (args, opts) => (args[0] === verb ? Promise.resolve({ code: 1, stdout: "", stderr: "fatal: simulated" }) : run(args, opts));

const unmergeable = async (t, setup, reason, opts) => {
  const { dir, run } = setup();
  const input = await open(run, dir, opts);
  assert.deepEqual(input, { kind: "unmergeable", reason });
};

test("readMergeInput reads the three versions, the identity, the file on disk and both diffs", async (t) => {
  const { dir, run } = conflictRepo(t, CONFLICT);
  const input = await open(run, dir);
  assert.equal(input.kind, "ready");
  assert.deepEqual(input.texts, { base: CONFLICT.base, left: CONFLICT.ours, right: CONFLICT.theirs });
  assert.deepEqual(input.filtered, input.texts);
  assert.deepEqual(input.identity, conflictIdentity(parseUnmerged(git(dir, "ls-files", "-u", "-z"))[0], "accept"));
  assert.equal(input.disk, read(dir, "f.txt"));
  assert.match(input.disk, /^<<<<<<< /m);
  assert.match(input.diffs.left, /^@@ /m);
  assert.match(input.diffs.right, /^@@ /m);
  assert.equal(formOf(input), "same");
});

test("readMergeInput in restore mode shows the change that was put back on the left", async (t) => {
  const { dir, run } = restoreConflict(t, RESTORE);
  const input = await open(run, dir, { mode: "restore" });
  assert.equal(input.kind, "ready");
  assert.deepEqual(input.texts, { base: RESTORE.base, left: RESTORE.local, right: RESTORE.committed });
  assert.deepEqual(input.identity, conflictIdentity(entryOf(dir, "f.txt"), "restore"));
});

test("readMergeInput after git add: resolved", async (t) => {
  const { dir, run } = conflictRepo(t, CONFLICT);
  git(dir, "add", "f.txt");
  assert.deepEqual(await open(run, dir), { kind: "resolved" });
});

test("readMergeInput with a symlink on one side: only regular files", async (t) => {
  await unmergeable(t, () => {
    const repo = conflictRepo(t, CONFLICT);
    gitInput(repo.dir, `120000 ${entryOf(repo.dir, "f.txt").oids[2]} 2\tf.txt\n`, "update-index", "--index-info");
    assert.equal(entryOf(repo.dir, "f.txt").modes[2], "120000");
    return repo;
  }, "Only regular files can be merged here");
});

test("readMergeInput with a NUL in one version: Binary file", async (t) => {
  await unmergeable(t, () => conflictRepo(t, { base: "a\n", ours: "b\n", theirs: "c\0d\n" }), "Binary file");
});

test("readMergeInput with bytes that are not UTF-8: Not UTF-8 text", async (t) => {
  await unmergeable(t, () => conflictRepo(t, { base: "a\n", ours: "b\n", theirs: Buffer.from([0xff, 0xfe, 0x41]) }), "Not UTF-8 text");
});

test("readMergeInput with 20001 lines: too large", async (t) => {
  const base = Array.from({ length: 20001 }, (_, i) => `${i}\n`).join("");
  const rest = base.slice(2);
  await unmergeable(t, () => conflictRepo(t, { base, ours: `ours\n${rest}`, theirs: `theirs\n${rest}` }), "File is too large to merge here");
});

test("readMergeInput with a blob over 1 MiB: too large, and no content is read", async (t) => {
  const { dir, run } = conflictRepo(t, { base: "a\n", ours: "b\n", theirs: `c\n${"0123456789abcde\n".repeat(70000)}` });
  const recorded = record(run);
  const input = await open(recorded, dir);
  assert.deepEqual(input, { kind: "unmergeable", reason: "File is too large to merge here" });
  const big = entryOf(dir, "f.txt").oids[3];
  assert.ok(recorded.calls.some((args) => args.join(" ") === `cat-file -s ${big}`));
  assert.equal(recorded.calls.some((args) => args[0] === "cat-file" && args[1] === "blob"), false);
});

test("readMergeInput when the file on disk cannot be read: no baseline, so unmergeable", async (t) => {
  const { run } = conflictRepo(t, CONFLICT);
  const input = await readMergeInput(run, { path: "f.txt", mode: "accept" }, async () => {
    throw new Error("too large");
  });
  assert.deepEqual(input, { kind: "unmergeable", reason: "The file in the working tree is too large or not UTF-8 text" });
});

for (const [label, opts, form] of [
  ["core.autocrlf=true", { config: [["core.autocrlf", "true"]] }, "crlf"],
  ["core.autocrlf=input", { config: [["core.autocrlf", "input"]] }, "same"],
  ["eol=crlf", { attributes: "f.txt eol=crlf\n" }, "crlf"],
]) {
  test(`readMergeInput with ${label}: ready, working tree form is ${form}`, async (t) => {
    const { dir, run } = conflictRepo(t, { ...CONFLICT, ...opts });
    const input = await open(run, dir);
    assert.equal(input.kind, "ready");
    assert.deepEqual(input.texts, { base: CONFLICT.base, left: CONFLICT.ours, right: CONFLICT.theirs });
    assert.equal(formOf(input), form);
  });
}

test("readMergeInput with eol=lf: ready, working tree form is same", async (t) => {
  const { dir, run } = conflictRepo(t, { ...CONFLICT, attributes: "f.txt eol=lf\n" });
  const input = await open(run, dir);
  assert.equal(input.kind, "ready");
  assert.equal(formOf(input), "same");
});

test("readMergeInput with a carriage return inside a line: ready, kept as it is", async (t) => {
  const withCr = (extra) => `a\rb\n${extra}\n`;
  const { dir, run } = conflictRepo(t, { base: withCr("x"), ours: withCr("o"), theirs: withCr("t") });
  const input = await open(run, dir);
  assert.equal(input.kind, "ready");
  assert.deepEqual(input.texts, { base: withCr("x"), left: withCr("o"), right: withCr("t") });
  assert.equal(formOf(input), "same");
});

test("readMergeInput with the ident attribute: converted by git", async (t) => {
  await unmergeable(t, () => conflictRepo(t, { ...CONFLICT, attributes: "f.txt ident\n" }), "This file is converted by git when checked out");
});

test("readMergeInput when the first ls-files fails: failed, not resolved", async (t) => {
  const { dir, run } = conflictRepo(t, CONFLICT);
  const broken = failing(run, (args) => args[0] === "ls-files", { code: -1, stdout: "", stderr: "timed out" });
  const input = await open(broken, dir);
  assert.equal(input.kind, "failed");
  assert.deepEqual(input.failed.command, ["ls-files", "-u", "-z", "--", ":(literal)f.txt"]);
});

test("readMergeInput when only stages 2 and 3 exist: unmergeable, not resolved", async (t) => {
  const { dir, run } = conflictFiles(t, { base: { "keep.txt": "k\n" }, ours: { "f.txt": "ours\n" }, theirs: { "f.txt": "theirs\n" } });
  assert.deepEqual(entryOf(dir, "f.txt").stages, [2, 3]);
  assert.deepEqual(await open(run, dir), { kind: "unmergeable", reason: "Merge needs both sides and a common ancestor" });
});

const FILTER = [["filter.up.clean", "cat"], ["filter.up.smudge", "cat"]];
for (const [name, pattern] of [["f.txt", "f.txt"], ["a[1].txt", "a\\[1\\].txt"], ["中文.txt", "中文.txt"]]) {
  test(`readMergeInput with a filter on ${name}: converted by git`, async (t) => {
    await unmergeable(
      t,
      () => conflictRepo(t, { ...CONFLICT, name, config: FILTER, attributes: `${pattern} filter=up\n` }),
      "This file is converted by git when checked out",
      { name },
    );
  });
}

test("readMergeInput with working-tree-encoding: converted by git", async (t) => {
  await unmergeable(t, () => {
    const repo = conflictRepo(t, CONFLICT);
    write(repo.dir, ".gitattributes", "f.txt working-tree-encoding=UTF-16\n");
    return repo;
  }, "This file is converted by git when checked out");
});

const readyInput = async (run, dir, opts) => {
  const input = await open(run, dir, opts);
  assert.equal(input.kind, "ready");
  return input;
};

test("applyMerged in accept mode writes the result and adds it; Continue then finishes the merge", async (t) => {
  const { dir, run } = conflictRepo(t, CONFLICT);
  const input = await readyInput(run, dir);
  const res = await applyMerged(run, { path: "f.txt", identity: input.identity, mode: "accept" }, writer(dir, "f.txt", MERGED, input.disk));
  assert.deepEqual(res, { outcome: "done", written: true, failed: null });
  assert.equal(read(dir, "f.txt"), MERGED);
  assert.equal(git(dir, "ls-files", "-u"), "");
  assert.equal(git(dir, "cat-file", "blob", ":f.txt"), MERGED);
  const done = await continueOp(run, "merge", { readFile: reader(dir), isDir });
  assert.equal(done.outcome, "done");
  assert.equal(has(dir, "MERGE_HEAD"), false);
  assert.equal(git(dir, "show", "HEAD:f.txt"), MERGED);
});

test("applyMerged in restore mode leaves the result unstaged; Done then finishes", async (t) => {
  const { dir, run, backup } = restoreConflict(t, RESTORE);
  const input = await readyInput(run, dir, { mode: "restore" });
  const res = await applyMerged(run, { path: "f.txt", identity: input.identity, mode: "restore" }, writer(dir, "f.txt", MERGED, input.disk));
  assert.deepEqual(res, { outcome: "done", written: true, failed: null });
  assert.equal(read(dir, "f.txt"), MERGED);
  assert.equal(status(dir), " M f.txt\n");
  const done = await finishRestore(run, backup, []);
  assert.equal(done.outcome, "done");
  assert.equal(status(dir), " M f.txt\n");
  assert.equal(aideaRefs(dir), "");
});

test("applyMerged when the conflict was resolved in a terminal after opening: changed, nothing written", async (t) => {
  const { dir, run } = conflictRepo(t, CONFLICT);
  const input = await readyInput(run, dir);
  git(dir, "checkout", "--theirs", "f.txt");
  git(dir, "add", "f.txt");
  const write = writer(dir, "f.txt", MERGED, input.disk);
  const res = await applyMerged(run, { path: "f.txt", identity: input.identity, mode: "accept" }, write);
  assert.deepEqual(res, { outcome: "changed", written: false, failed: null });
  assert.equal(write.calls, 0);
  assert.equal(read(dir, "f.txt"), CONFLICT.theirs);
});

test("applyMerged when only the mode of stage 2 changed: changed", async (t) => {
  const { dir, run } = conflictRepo(t, CONFLICT);
  const input = await readyInput(run, dir);
  gitInput(dir, `100755 ${entryOf(dir, "f.txt").oids[2]} 2\tf.txt\n`, "update-index", "--index-info");
  const write = writer(dir, "f.txt", MERGED, input.disk);
  const res = await applyMerged(run, { path: "f.txt", identity: input.identity, mode: "accept" }, write);
  assert.deepEqual(res, { outcome: "changed", written: false, failed: null });
  assert.equal(write.calls, 0);
  assert.equal(read(dir, "f.txt"), input.disk);
});

test("applyMerged when write reports a different file on disk: stale, the index is untouched", async (t) => {
  const { dir, run } = conflictRepo(t, CONFLICT);
  const input = await readyInput(run, dir);
  const res = await applyMerged(run, { path: "f.txt", identity: input.identity, mode: "accept" }, async () => false);
  assert.deepEqual(res, { outcome: "stale", written: false, failed: null });
  assert.equal(unmerged(dir)[0].stages.length, 3);
  assert.equal(read(dir, "f.txt"), input.disk);
});

test("applyMerged when the file changes between the check and the write: stale, the later content stays", async (t) => {
  const { dir, run } = conflictRepo(t, CONFLICT);
  const input = await readyInput(run, dir);
  const write = writer(dir, "f.txt", MERGED, input.disk, { before: () => fs.writeFileSync(path.join(dir, "f.txt"), "saved elsewhere\n") });
  const res = await applyMerged(run, { path: "f.txt", identity: input.identity, mode: "accept" }, write);
  assert.deepEqual(res, { outcome: "stale", written: false, failed: null });
  assert.equal(read(dir, "f.txt"), "saved elsewhere\n");
  assert.equal(unmerged(dir)[0].stages.length, 3);
});

test("applyMerged when the merge is aborted right after the write: superseded, no chmod, index untouched", async (t) => {
  const { dir, run: plain } = conflictRepo(t, CONFLICT);
  const run = record(plain);
  const input = await readyInput(run, dir);
  let chmodded = false;
  const chmod = async () => {
    chmodded = true;
    return OK;
  };
  const write = writer(dir, "f.txt", CONFLICT.theirs, input.disk, { after: () => git(dir, "merge", "--abort") });
  const res = await applyMerged(run, { path: "f.txt", identity: input.identity, mode: "accept" }, write, chmod);
  assert.deepEqual(res, { outcome: "superseded", written: true, failed: null });
  assert.equal(chmodded, false);
  assert.equal(status(dir), "");
  assert.equal(has(dir, "MERGE_HEAD"), false);
  const secondLsFiles = run.calls.map((args, i) => (args[0] === "ls-files" ? i : -1)).filter((i) => i >= 0)[1];
  assert.ok(secondLsFiles > 0);
  assert.deepEqual(run.calls.slice(secondLsFiles + 1).filter((args) => ["add", "reset"].includes(args[0])), []);
});

test("applyMerged when git add fails: failed after writing; a retry with the result as baseline finishes", async (t) => {
  const { dir, run } = conflictRepo(t, CONFLICT);
  const input = await readyInput(run, dir);
  const target = { path: "f.txt", identity: input.identity, mode: "accept" };
  const res = await applyMerged(failingAlways(run, "add"), target, writer(dir, "f.txt", MERGED, input.disk));
  assert.equal(res.outcome, "failed");
  assert.equal(res.written, true);
  assert.deepEqual(res.failed.command, ["add", "--", ":(literal)f.txt"]);
  assert.equal(read(dir, "f.txt"), MERGED);
  assert.equal(unmerged(dir)[0].stages.length, 3);
  const again = await applyMerged(run, target, writer(dir, "f.txt", MERGED, MERGED));
  assert.deepEqual(again, { outcome: "done", written: true, failed: null });
  assert.equal(git(dir, "ls-files", "-u"), "");
});

test("applyMerged when git reset fails in restore mode: failed after writing; a retry finishes", async (t) => {
  const { dir, run } = restoreConflict(t, RESTORE);
  const input = await readyInput(run, dir, { mode: "restore" });
  const target = { path: "f.txt", identity: input.identity, mode: "restore" };
  const res = await applyMerged(failingAlways(run, "reset"), target, writer(dir, "f.txt", MERGED, input.disk));
  assert.equal(res.outcome, "failed");
  assert.equal(res.written, true);
  assert.deepEqual(res.failed.command, ["reset", "-q", "--", ":(literal)f.txt"]);
  assert.equal(unmerged(dir)[0].stages.length, 3);
  const again = await applyMerged(run, target, writer(dir, "f.txt", MERGED, MERGED));
  assert.deepEqual(again, { outcome: "done", written: true, failed: null });
  assert.equal(status(dir), " M f.txt\n");
});

test("applyMerged when the first ls-files fails: failed, nothing written", async (t) => {
  const { dir, run } = conflictRepo(t, CONFLICT);
  const input = await readyInput(run, dir);
  const write = writer(dir, "f.txt", MERGED, input.disk);
  const broken = failing(run, (args) => args[0] === "ls-files", { code: -1, stdout: "", stderr: "timed out" });
  const res = await applyMerged(broken, { path: "f.txt", identity: input.identity, mode: "accept" }, write);
  assert.equal(res.outcome, "failed");
  assert.equal(res.written, false);
  assert.deepEqual(res.failed.command, ["ls-files", "-u", "-z", "--", ":(literal)f.txt"]);
  assert.equal(write.calls, 0);
  assert.equal(read(dir, "f.txt"), input.disk);
});

test("applyMerged when the ls-files after the write fails: failed, written, index untouched", async (t) => {
  const { dir, run } = conflictRepo(t, CONFLICT);
  const input = await readyInput(run, dir);
  let seen = 0;
  const broken = (args, opts) => (args[0] === "ls-files" && ++seen === 2 ? Promise.resolve({ code: 128, stdout: "", stderr: "fatal" }) : run(args, opts));
  const res = await applyMerged(broken, { path: "f.txt", identity: input.identity, mode: "accept" }, writer(dir, "f.txt", MERGED, input.disk));
  assert.equal(res.outcome, "failed");
  assert.equal(res.written, true);
  assert.equal(read(dir, "f.txt"), MERGED);
  assert.equal(unmerged(dir)[0].stages.length, 3);
});

test("applyMerged when chmod fails: failed after writing, not added", async (t) => {
  const { dir, run } = conflictRepo(t, CONFLICT);
  const input = await readyInput(run, dir);
  const chmod = async () => ({ code: 1, stdout: "", stderr: "Operation not permitted" });
  const res = await applyMerged(run, { path: "f.txt", identity: input.identity, mode: "accept" }, writer(dir, "f.txt", MERGED, input.disk), chmod);
  assert.equal(res.outcome, "failed");
  assert.equal(res.written, true);
  assert.equal(res.failed.result.stderr, "Operation not permitted");
  assert.equal(unmerged(dir)[0].stages.length, 3);
});

test("applyMerged when chmod fails and then a retry succeeds: the retry finishes", async (t) => {
  const { dir, run } = conflictRepo(t, CONFLICT);
  const input = await readyInput(run, dir);
  const target = { path: "f.txt", identity: input.identity, mode: "accept" };
  const refuse = async () => ({ code: 1, stdout: "", stderr: "Operation not permitted" });
  const first = await applyMerged(run, target, writer(dir, "f.txt", MERGED, input.disk), refuse);
  assert.equal(first.outcome, "failed");
  assert.equal(first.written, true);
  assert.equal(unmerged(dir)[0].stages.length, 3);
  const again = await applyMerged(run, target, writer(dir, "f.txt", MERGED, MERGED), async () => OK);
  assert.deepEqual(again, { outcome: "done", written: true, failed: null });
  assert.equal(git(dir, "ls-files", "-u"), "");
});

test("applyMerged when write throws: failed, not written", async (t) => {
  const { dir, run } = conflictRepo(t, CONFLICT);
  const input = await readyInput(run, dir);
  const res = await applyMerged(run, { path: "f.txt", identity: input.identity, mode: "accept" }, async () => {
    throw new Error("EACCES");
  });
  assert.equal(res.outcome, "failed");
  assert.equal(res.written, false);
  assert.match(res.failed.result.stderr, /EACCES/);
  assert.equal(unmerged(dir)[0].stages.length, 3);
});

// Taking one whole side through applyMerged must leave the repo exactly as the panel's keepSide does.
async function bothWays(t, setup, { mode, side }) {
  const { dir } = setup();
  const twin = `${dir}-twin`;
  fs.cpSync(dir, twin, { recursive: true });
  const stage = { accept: { left: "ours", right: "theirs" }, restore: { left: "theirs", right: "ours" } }[mode][side];
  assert.deepEqual(await keepSide(makeRun(dir), entryOf(dir, "f.txt"), stage, mode), { ok: true, failed: null });

  const run = makeRun(twin);
  const input = await readyInput(run, twin, { mode });
  const executable = input.identity.modes[side === "left" ? 1 : 2] === "100755";
  const chmod = async () => {
    fs.chmodSync(path.join(twin, "f.txt"), executable ? 0o755 : 0o644);
    return OK;
  };
  const text = toWorktree(input.texts[side], formOf(input));
  const res = await applyMerged(run, { path: "f.txt", identity: input.identity, mode }, writer(twin, "f.txt", text, input.disk), chmod);
  assert.deepEqual(res, { outcome: "done", written: true, failed: null });

  assert.deepEqual(bytes(twin, "f.txt"), bytes(dir, "f.txt"));
  assert.equal(execBits(twin, "f.txt"), execBits(dir, "f.txt"));
  assert.equal(git(twin, "ls-files", "-s"), git(dir, "ls-files", "-s"));
  assert.equal(status(twin), status(dir));
}

const CONVERSIONS = [
  ["no conversion", {}],
  ["core.autocrlf=true", { config: [["core.autocrlf", "true"]] }],
  ["eol=crlf", { attributes: "f.txt eol=crlf\n" }],
];
for (const mode of ["accept", "restore"]) {
  for (const side of ["left", "right"]) {
    for (const [label, opts] of CONVERSIONS) {
      test(`taking the ${side} side in ${mode} mode (${label}) matches keepSide`, async (t) => {
        const setup = mode === "accept" ? () => conflictRepo(t, { ...CONFLICT, ...opts }) : () => restoreConflict(t, { ...RESTORE, ...opts });
        await bothWays(t, setup, { mode, side });
      });
    }
  }
}

const withMode = (t, modes, worktree) => () => {
  const repo = conflictRepo(t, { ...CONFLICT, modes });
  if (worktree !== null) fs.chmodSync(path.join(repo.dir, "f.txt"), worktree);
  return repo;
};
for (const [label, modes, worktree, side] of [
  ["both sides 100755, working tree 0644", { base: "100755", ours: "100755", theirs: "100755" }, 0o644, "left"],
  ["both sides 100644, working tree 0755", {}, 0o755, "right"],
  ["sides differ, taking the executable one", { ours: "100755" }, null, "left"],
  ["sides differ, taking the plain one", { ours: "100755" }, null, "right"],
]) {
  test(`taking one side sets the executable bit like keepSide: ${label}`, async (t) => {
    await bothWays(t, withMode(t, modes, worktree), { mode: "accept", side });
  });
}

test("Apply in crlf form: CRLF in the working tree, LF in the index", async (t) => {
  const { dir, run } = conflictRepo(t, { ...CONFLICT, config: [["core.autocrlf", "true"]] });
  const input = await readyInput(run, dir);
  assert.equal(formOf(input), "crlf");
  const text = toWorktree(MERGED, "crlf");
  const res = await applyMerged(run, { path: "f.txt", identity: input.identity, mode: "accept" }, writer(dir, "f.txt", text, input.disk));
  assert.deepEqual(res, { outcome: "done", written: true, failed: null });
  assert.equal(read(dir, "f.txt"), MERGED.replace(/\n/g, "\r\n"));
  assert.equal(git(dir, "cat-file", "blob", ":f.txt"), MERGED);
});

const GLOB = {
  base: { "a1.txt": numbered(), "a[1].txt": numbered() },
  ours: { "a1.txt": numbered({ 1: "plain-ours" }), "a[1].txt": numbered({ 1: "glob-ours" }) },
  theirs: { "a1.txt": numbered({ 1: "plain-theirs" }), "a[1].txt": numbered({ 1: "glob-theirs" }) },
};

test("a1.txt and a[1].txt in conflict: reading, writing, keepSide and Continue touch only a[1].txt", async (t) => {
  const { dir, run } = conflictFiles(t, GLOB);
  const keepTwin = `${dir}-keep`;
  const continueTwin = `${dir}-continue`;
  fs.cpSync(dir, keepTwin, { recursive: true });
  fs.cpSync(dir, continueTwin, { recursive: true });
  const plainBytes = bytes(dir, "a1.txt");
  const plainEntry = entryOf(dir, "a1.txt");

  const input = await readyInput(run, dir, { name: "a[1].txt" });
  assert.deepEqual(input.identity, conflictIdentity(entryOf(dir, "a[1].txt"), "accept"));
  assert.equal(input.texts.left, GLOB.ours["a[1].txt"]);
  const res = await applyMerged(run, { path: "a[1].txt", identity: input.identity, mode: "accept" }, writer(dir, "a[1].txt", MERGED, input.disk));
  assert.deepEqual(res, { outcome: "done", written: true, failed: null });
  assert.equal(entryOf(dir, "a[1].txt"), undefined);
  assert.deepEqual(entryOf(dir, "a1.txt"), plainEntry);
  assert.deepEqual(bytes(dir, "a1.txt"), plainBytes);

  const kept = await keepSide(makeRun(keepTwin), entryOf(keepTwin, "a[1].txt"), "theirs", "accept");
  assert.deepEqual(kept, { ok: true, failed: null });
  assert.equal(entryOf(keepTwin, "a[1].txt"), undefined);
  assert.deepEqual(entryOf(keepTwin, "a1.txt"), plainEntry);
  assert.deepEqual(bytes(keepTwin, "a1.txt"), plainBytes);

  // a1.txt is out of the conflict but still holds markers in the working tree; a glob add would commit them.
  git(continueTwin, "checkout", "--ours", "a1.txt");
  git(continueTwin, "add", "a1.txt");
  const markers = "<<<<<<< ours\nx\n=======\ny\n>>>>>>> theirs\n";
  write(continueTwin, "a1.txt", markers);
  write(continueTwin, "a[1].txt", MERGED);
  const done = await continueOp(makeRun(continueTwin), "merge", { readFile: reader(continueTwin), isDir });
  assert.equal(done.outcome, "done");
  assert.equal(git(continueTwin, "show", "HEAD:a[1].txt"), MERGED);
  assert.equal(git(continueTwin, "show", "HEAD:a1.txt"), GLOB.ours["a1.txt"]);
  assert.equal(status(continueTwin), " M a1.txt\n");
  assert.equal(read(continueTwin, "a1.txt"), markers);
});

test("a1.txt and a[1].txt in conflict after putting changes back: Done resets only a[1].txt", async (t) => {
  const { dir, run, backup } = restoreFiles(t, {
    base: GLOB.base,
    committed: { "a1.txt": numbered({ 1: "plain-pick" }), "a[1].txt": numbered({ 1: "glob-pick" }) },
    local: { "a1.txt": numbered({ 1: "plain-local" }), "a[1].txt": numbered({ 1: "glob-local" }) },
  });
  const plainEntry = entryOf(dir, "a1.txt");
  const plainBytes = bytes(dir, "a1.txt");
  const input = await readyInput(run, dir, { mode: "restore", name: "a[1].txt" });
  assert.equal(input.texts.left, numbered({ 1: "glob-local" }));
  write(dir, "a[1].txt", MERGED);
  const res = await finishRestore(run, backup, [{ ...entryOf(dir, "a[1].txt"), content: MERGED }]);
  assert.equal(res.outcome, "refused");
  assert.deepEqual(res.refused, [{ path: "a1.txt", reason: "conflicted" }]);
  assert.equal(entryOf(dir, "a[1].txt"), undefined);
  assert.deepEqual(entryOf(dir, "a1.txt"), plainEntry);
  assert.deepEqual(bytes(dir, "a1.txt"), plainBytes);
});

// ---- remote sync: fetch, update, rebase ----

function remoteRepo(t) {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), "aidea-gitflow-"));
  t.after(() => fs.rmSync(base, { recursive: true, force: true }));
  const bare = path.join(base, "remote.git");
  const dir = path.join(base, "work");
  const other = path.join(base, "other");
  git(base, "init", "-q", "--bare", "-b", "main", bare);
  git(base, "init", "-q", "-b", "main", dir);
  write(dir, "a.txt", numbered());
  write(dir, "b.txt", numbered());
  commitAll(dir, "base");
  git(dir, "remote", "add", "origin", bare);
  git(dir, "push", "-q", "-u", "origin", "main");
  git(base, "clone", "-q", bare, other);
  const run = makeRun(dir);
  const head = (cwd) => git(cwd, "rev-parse", "HEAD").trim();
  const target = { remote: "origin", name: "main", tracking: "refs/remotes/origin/main" };
  const rebaseOnto = (oid) => ({ op: "rebase", args: rebaseArgs(oid), label: "origin/main" });
  return { dir, other, bare, run, head, target, rebaseOnto };
}

const rebaseConflict = async (t, { localCommits = [{ "a.txt": numbered({ 1: "1-mine" }) }], remoteCommit = { "a.txt": numbered({ 1: "1-theirs" }) } } = {}) => {
  const repo = remoteRepo(t);
  const original = [];
  for (const [i, files] of localCommits.entries()) original.push(commitFiles(repo.dir, files, `mine${i + 1}`));
  commitFiles(repo.other, remoteCommit, "theirs");
  git(repo.other, "push", "-q", "origin", "main");
  const fetched = await fetchBranch(repo.run, repo.run, repo.target);
  const started = await applyChange(repo.run, repo.rebaseOnto(fetched.oid), isDir);
  return { ...repo, fetched, started, original };
};

const logSubjects = (dir) => git(dir, "log", "--format=%s").split("\n").filter(Boolean);

test("fetchBranch returns the commit the remote branch is at", async (t) => {
  const { other, run, head, target } = remoteRepo(t);
  commitFiles(other, { "r.txt": "r\n" }, "remote");
  git(other, "push", "-q", "origin", "main");
  const res = await fetchBranch(run, run, target);
  assert.deepEqual(res, { ok: true, oid: head(other), short: "origin/main" });
});

test("fetchBranch reports a failing fetch", async (t) => {
  const { run, target } = remoteRepo(t);
  const res = await fetchBranch(run, run, { ...target, remote: "nowhere" });
  assert.equal(res.ok, false);
  assert.equal(res.reason, "fetch");
  assert.ok(res.failed);
});

test("fetchBranch reports unmapped when the fetch refspec does not cover the branch and leaves the tracking ref alone", async (t) => {
  const { dir, other, run } = remoteRepo(t);
  git(other, "switch", "-q", "-c", "topic");
  commitFiles(other, { "t.txt": "t\n" }, "topic");
  git(other, "push", "-q", "origin", "topic");
  git(dir, "config", "remote.origin.fetch", "+refs/heads/main:refs/remotes/origin/main");
  const old = git(dir, "rev-parse", "HEAD").trim();
  git(dir, "update-ref", "refs/remotes/origin/topic", old);
  const res = await fetchBranch(run, run, { remote: "origin", name: "topic", tracking: "refs/remotes/origin/topic" });
  assert.equal(res.ok, false);
  assert.equal(res.reason, "unmapped");
  assert.equal(git(dir, "rev-parse", "refs/remotes/origin/topic").trim(), old);
});

test("fetchBranch takes the branch when the remote also has a tag of the same name", async (t) => {
  const { dir, other, run } = remoteRepo(t);
  const tagged = git(other, "rev-parse", "HEAD").trim();
  git(other, "tag", "v1", tagged);
  git(other, "switch", "-q", "-c", "v1");
  const onBranch = commitFiles(other, { "v.txt": "v\n" }, "branch v1");
  git(other, "push", "-q", "origin", "refs/tags/v1", "refs/heads/v1");
  const res = await fetchBranch(run, run, { remote: "origin", name: "v1", tracking: "refs/remotes/origin/v1" });
  assert.equal(res.ok, true);
  assert.equal(res.oid, onBranch);
  assert.notEqual(res.oid, tagged);
  assert.equal(git(dir, "rev-parse", "refs/remotes/origin/v1").trim(), onBranch);
});

test("updateOther fast-forwards another branch without touching HEAD or the working tree", async (t) => {
  const { dir, other, run, head } = remoteRepo(t);
  git(other, "switch", "-q", "-c", "dev");
  git(other, "push", "-q", "origin", "dev");
  git(dir, "fetch", "-q", "origin");
  git(dir, "branch", "dev", "origin/dev");
  commitFiles(other, { "d.txt": "d\n" }, "dev 2");
  git(other, "push", "-q", "origin", "dev");
  const before = head(dir);
  const res = await updateOther(run, run, { remote: "origin", name: "dev", local: "dev" });
  assert.deepEqual(res, { outcome: "updated" });
  assert.equal(git(dir, "rev-parse", "dev").trim(), head(other));
  assert.equal(head(dir), before);
  assert.equal(status(dir), "");
  assert.equal(exists(dir, "d.txt"), false);

  const again = await updateOther(run, run, { remote: "origin", name: "dev", local: "dev" });
  assert.deepEqual(again, { outcome: "up-to-date" });
});

test("updateOther refuses a branch that diverged and leaves one that is only ahead alone", async (t) => {
  const { dir, other, run } = remoteRepo(t);
  git(other, "switch", "-q", "-c", "dev");
  git(other, "push", "-q", "origin", "dev");
  git(dir, "fetch", "-q", "origin");
  git(dir, "branch", "dev", "origin/dev");
  git(dir, "switch", "-q", "dev");
  const ahead = commitFiles(dir, { "mine.txt": "m\n" }, "mine");
  git(dir, "switch", "-q", "main");
  assert.deepEqual(await updateOther(run, run, { remote: "origin", name: "dev", local: "dev" }), { outcome: "up-to-date" });
  assert.equal(git(dir, "rev-parse", "dev").trim(), ahead);

  commitFiles(other, { "d.txt": "d\n" }, "dev 2");
  git(other, "push", "-q", "origin", "dev");
  assert.deepEqual(await updateOther(run, run, { remote: "origin", name: "dev", local: "dev" }), { outcome: "not-fast-forward" });
  assert.equal(git(dir, "rev-parse", "dev").trim(), ahead);
});

test("updateOther reports a failing fetch", async (t) => {
  const { run } = remoteRepo(t);
  const res = await updateOther(run, run, { remote: "origin", name: "missing", local: "dev" });
  assert.equal(res.outcome, "failed");
  assert.ok(res.failed);
});

test("rebase onto the fetched commit puts the remote commits first without a merge commit", async (t) => {
  const { dir, other, run, target, rebaseOnto } = remoteRepo(t);
  commitFiles(dir, { "l.txt": "l\n" }, "local");
  commitFiles(other, { "r.txt": "r\n" }, "remote");
  git(other, "push", "-q", "origin", "main");
  const fetched = await fetchBranch(run, run, target);
  const res = await applyChange(run, rebaseOnto(fetched.oid), isDir);
  assert.equal(res.outcome, "done");
  assert.equal(res.upToDate, false);
  assert.deepEqual(logSubjects(dir), ["local", "remote", "base"]);
  assert.equal(git(dir, "rev-list", "--merges", "HEAD").trim(), "");

  const again = await applyChange(run, rebaseOnto(fetched.oid), isDir);
  assert.equal(again.outcome, "done");
  assert.equal(again.upToDate, true);
});

test("merge of a commit already contained reports up to date", async (t) => {
  const { dir, run, head } = remoteRepo(t);
  const res = await applyChange(run, { op: "merge", args: mergeOidArgs(head(dir), "origin/main", "main"), label: "origin/main" }, isDir);
  assert.equal(res.outcome, "done");
  assert.equal(res.upToDate, true);
});

test("a rebase that stops on a conflict keeps the own commit as the Accept Yours side", async (t) => {
  const { dir, run, started } = await rebaseConflict(t);
  assert.equal(started.outcome, "conflicts");
  const [entry] = started.conflicts;
  const kept = await keepSide(run, entry, "theirs", "accept");
  assert.equal(kept.ok, true);
  const done = await continueOp(run, "rebase", { readFile: reader(dir), isDir });
  assert.equal(done.outcome, "done");
  assert.equal(read(dir, "a.txt"), numbered({ 1: "1-mine" }));
  assert.deepEqual((await inRebase(run, isDir)), { active: false });
});

test("skip drops the conflicting commit and abort restores the branch", async (t) => {
  const first = await rebaseConflict(t);
  const skipped = await endOp(first.run, "rebase", "skip", isDir);
  assert.equal(skipped.outcome, "done");
  assert.deepEqual(logSubjects(first.dir), ["theirs", "base"]);

  const second = await rebaseConflict(t);
  const aborted = await endOp(second.run, "rebase", "abort", isDir);
  assert.equal(aborted.outcome, "done");
  assert.equal(git(second.dir, "rev-parse", "HEAD").trim(), second.original[0]);
  assert.deepEqual(await inRebase(second.run, isDir), { active: false });
});

test("a rebase stops again on the next commit that conflicts", async (t) => {
  const { dir, run, started } = await rebaseConflict(t, {
    localCommits: [
      { "a.txt": numbered({ 1: "1-mine" }) },
      { "b.txt": numbered({ 5: "5-mine" }) },
      { "a.txt": numbered({ 1: "1-mine", 10: "10-mine" }) },
    ],
    remoteCommit: { "a.txt": numbered({ 1: "1-theirs", 10: "10-theirs" }) },
  });
  assert.equal(started.outcome, "conflicts");
  write(dir, "a.txt", numbered({ 1: "1-mine", 10: "10-theirs" }));
  const next = await continueOp(run, "rebase", { readFile: reader(dir), isDir });
  assert.equal(next.outcome, "conflicts");
  assert.equal(next.conflicts[0].path, "a.txt");
  assert.equal(read(dir, "b.txt"), numbered({ 5: "5-mine" }));
});

test("resolving to the upstream content continues the rebase instead of reporting an empty commit", async (t) => {
  const { dir, run, started } = await rebaseConflict(t);
  await keepSide(run, started.conflicts[0], "ours", "accept");
  const done = await continueOp(run, "rebase", { readFile: reader(dir), isDir });
  assert.equal(done.outcome, "done");
  assert.deepEqual(logSubjects(dir), ["theirs", "base"]);
});

test("a rebase is blocked by staged or unstaged changes and by an index that differs only from HEAD", async (t) => {
  for (const prepare of [
    (dir) => write(dir, "b.txt", numbered({ 2: "dirty" })),
    (dir) => {
      write(dir, "b.txt", numbered({ 2: "dirty" }));
      git(dir, "add", "b.txt");
    },
    (dir) => {
      write(dir, "b.txt", numbered({ 2: "dirty" }));
      git(dir, "add", "b.txt");
      write(dir, "b.txt", numbered());
    },
  ]) {
    const { dir, other, run, target, rebaseOnto } = remoteRepo(t);
    commitFiles(dir, { "l.txt": "l\n" }, "local");
    commitFiles(other, { "r.txt": "r\n" }, "remote");
    git(other, "push", "-q", "origin", "main");
    const fetched = await fetchBranch(run, run, target);
    prepare(dir);
    const before = git(dir, "rev-parse", "HEAD").trim();
    const res = await applyChange(run, rebaseOnto(fetched.oid), isDir);
    assert.equal(res.outcome, "blocked");
    assert.equal(res.kind, "tracked");
    assert.deepEqual(res.files, ["b.txt"]);
    assert.equal(git(dir, "rev-parse", "HEAD").trim(), before);
  }
});

test("applyWithChangesSaved rebases around uncommitted changes and puts them back", async (t) => {
  const { dir, other, run, target, rebaseOnto } = remoteRepo(t);
  commitFiles(dir, { "l.txt": "l\n" }, "local");
  commitFiles(other, { "r.txt": "r\n" }, "remote");
  git(other, "push", "-q", "origin", "main");
  const fetched = await fetchBranch(run, run, target);
  write(dir, "b.txt", numbered({ 2: "dirty" }));
  const res = await applyWithChangesSaved(run, { ...rebaseOnto(fetched.oid), token: OP_TOKEN }, isDir);
  assert.equal(res.outcome, "done-restored");
  assert.equal(read(dir, "b.txt"), numbered({ 2: "dirty" }));
  assert.deepEqual(logSubjects(dir), ["local", "remote", "base"]);
  assert.equal(aideaRefs(dir), "");
});

test("applyWithChangesSaved keeps the saved changes while a rebase waits on a conflict", async (t) => {
  const { dir, other, run, target, rebaseOnto } = remoteRepo(t);
  commitFiles(dir, { "a.txt": numbered({ 1: "1-mine" }) }, "mine");
  commitFiles(other, { "a.txt": numbered({ 1: "1-theirs" }) }, "theirs");
  git(other, "push", "-q", "origin", "main");
  const fetched = await fetchBranch(run, run, target);
  write(dir, "b.txt", numbered({ 2: "dirty" }));
  const res = await applyWithChangesSaved(run, { ...rebaseOnto(fetched.oid), token: OP_TOKEN }, isDir);
  assert.equal(res.outcome, "waiting");
  assert.equal(res.backup.phase, "saved");
  assert.match(git(dir, "for-each-ref", "--format=%(refname)", "refs/aidea/apply/saved/"), /refs\/aidea\/apply\/saved\//);
  assert.equal(read(dir, "b.txt"), numbered());
  const ended = await endOp(run, "rebase", "abort", isDir);
  assert.equal(ended.outcome, "done");
  const restored = await restoreChanges(run, res.backup, isDir);
  assert.equal(restored.outcome, "done");
  assert.equal(read(dir, "b.txt"), numbered({ 2: "dirty" }));
});

test("rebase.autoStash and merge.autoStash do not hide changes from the blocked check", async (t) => {
  const rebasing = remoteRepo(t);
  commitFiles(rebasing.dir, { "l.txt": "l\n" }, "local");
  commitFiles(rebasing.other, { "r.txt": "r\n" }, "remote");
  git(rebasing.other, "push", "-q", "origin", "main");
  git(rebasing.dir, "config", "rebase.autoStash", "true");
  const fetched = await fetchBranch(rebasing.run, rebasing.run, rebasing.target);
  write(rebasing.dir, "b.txt", numbered({ 2: "dirty" }));
  const res = await applyChange(rebasing.run, rebasing.rebaseOnto(fetched.oid), isDir);
  assert.equal(res.outcome, "blocked");
  assert.equal(stashes(rebasing.dir).length, 0);

  const merging = remoteRepo(t);
  commitFiles(merging.other, { "b.txt": numbered({ 1: "1-theirs" }) }, "remote");
  git(merging.other, "push", "-q", "origin", "main");
  git(merging.dir, "config", "merge.autoStash", "true");
  const got = await fetchBranch(merging.run, merging.run, merging.target);
  write(merging.dir, "b.txt", numbered({ 1: "1-dirty" }));
  const merged = await applyChange(merging.run, { op: "merge", args: mergeOidArgs(got.oid, got.short, "main"), label: "origin/main" }, isDir);
  assert.equal(merged.outcome, "blocked");
  assert.equal(stashes(merging.dir).length, 0);
});

test("cleanStart is not clean during a rebase even when every conflict was staged, and nothing is reset", async (t) => {
  const { dir, run, started, rebaseOnto, fetched } = await rebaseConflict(t);
  await keepSide(run, started.conflicts[0], "theirs", "accept");
  git(dir, "add", "a.txt");
  assert.deepEqual(await cleanStart(run, isDir), { clean: false });
  const res = await applyWithChangesSaved(run, { ...rebaseOnto(fetched.oid), token: OP_TOKEN }, isDir);
  assert.equal(res.outcome, "not-clean");
  assert.equal((await inRebase(run, isDir)).active, true);
  assert.equal(aideaRefs(dir), "");
});

test("a failing isDir is a failure, never a clean start", async (t) => {
  const { run } = remoteRepo(t);
  const broken = async () => {
    throw new Error("stat failed");
  };
  const start = await cleanStart(run, broken);
  assert.ok(start.failed);
  assert.equal(start.clean, undefined);
  assert.ok((await inRebase(run, broken)).failed);
});

test("inRebase finds the rebase from the git directory, whatever the process directory is", async (t) => {
  const { dir, run } = await rebaseConflict(t);
  assert.notEqual(path.resolve(process.cwd()), fs.realpathSync(dir));
  assert.deepEqual(await inRebase(run, isDir), { active: true });
});

test("a rebase blocked mid-way by an untracked file after a conflict is stopped, and abort needs the file removed", async (t) => {
  const { dir, run, started, original } = await rebaseConflict(t, {
    localCommits: [{ "a.txt": numbered({ 1: "1-mine" }) }, { "x.txt": "x\n" }],
  });
  await keepSide(run, started.conflicts[0], "theirs", "accept");
  write(dir, "x.txt", "untracked\n");
  const res = await continueOp(run, "rebase", { readFile: reader(dir), isDir });
  assert.equal(res.outcome, "stopped");
  assert.ok(res.failed);
  assert.equal((await inRebase(run, isDir)).active, true);
  const refused = await endOp(run, "rebase", "abort", isDir);
  assert.equal(refused.outcome, "stopped");
  fs.rmSync(path.join(dir, "x.txt"));
  const ended = await endOp(run, "rebase", "abort", isDir);
  assert.equal(ended.outcome, "done");
  assert.equal(git(dir, "rev-parse", "HEAD").trim(), original[1]);
  assert.equal(git(dir, "symbolic-ref", "--short", "HEAD").trim(), "main");
});

const rebaseFiles = (dir) => {
  const files = {};
  for (const name of REBASE_FILES) {
    const file = execFileSync("git", gitPathArgs(`rebase-merge/${name}`), { cwd: dir, env: ENV, encoding: "utf8" }).trim();
    if (fs.existsSync(file)) files[name] = fs.readFileSync(file, "utf8");
  }
  return files;
};

test("attempt: a rebase blocked at its start by an untracked file is stopped, not blocked, and abort keeps the file", async (t) => {
  const { dir, other, run, target } = remoteRepo(t);
  git(dir, "switch", "-q", "-c", "mine");
  commitFiles(dir, { "x.txt": "x\n" }, "add x");
  commitFiles(dir, { "g.txt": "g\n" }, "add g");
  const original = commitFiles(dir, { "x.txt": null }, "delete x");
  commitFiles(other, { "r.txt": "r\n" }, "remote");
  git(other, "push", "-q", "origin", "main");
  const fetched = await fetchBranch(run, run, target);
  write(dir, "x.txt", "untracked\n");
  const res = await applyChange(run, { op: "rebase", args: rebaseArgs(fetched.oid), label: "origin/main" }, isDir);
  assert.match(res.failed.result.stderr, /untracked working tree files would be overwritten/);
  assert.equal(res.outcome, "stopped");
  assert.equal((await inRebase(run, isDir)).active, true);
  assert.equal(rebaseProgress(rebaseFiles(dir), []).controls, true);
  const ended = await endOp(run, "rebase", "abort", isDir);
  assert.equal(ended.outcome, "done");
  assert.equal(git(dir, "rev-parse", "HEAD").trim(), original);
  assert.equal(git(dir, "symbolic-ref", "--short", "HEAD").trim(), "mine");
  assert.equal(read(dir, "x.txt"), "untracked\n");
});

test("controls are off for an interactive rebase with a reword and on for a plain one", async (t) => {
  const setup = () => ({
    localCommits: [{ "a.txt": numbered({ 1: "1-mine" }) }, { "b.txt": numbered({ 5: "5-mine" }) }],
  });
  const plain = await rebaseConflict(t, setup());
  assert.equal(rebaseProgress(rebaseFiles(plain.dir), []).controls, true);

  const repo = remoteRepo(t);
  commitFiles(repo.dir, { "a.txt": numbered({ 1: "1-mine" }) }, "mine1");
  commitFiles(repo.dir, { "b.txt": numbered({ 5: "5-mine" }) }, "mine2");
  commitFiles(repo.other, { "a.txt": numbered({ 1: "1-theirs" }) }, "theirs");
  git(repo.other, "push", "-q", "origin", "main");
  const fetched = await fetchBranch(repo.run, repo.run, repo.target);
  const editing = (args, opts = {}) => repo.run(args, { ...opts, env: [...(opts.env ?? []), "GIT_SEQUENCE_EDITOR=sed -i.bak '2s/^pick/reword/'"] });
  const started = await applyChange(editing, { op: "rebase", args: ["rebase", "-i", "--no-autostash", fetched.oid], label: "x" }, isDir);
  assert.equal(started.outcome, "conflicts");
  assert.equal(rebaseProgress(rebaseFiles(repo.dir), []).controls, false);
});

test("applyMerged in rebase mode takes the user's own commit as the left side and stages the result", async (t) => {
  const { dir, run, started } = await rebaseConflict(t);
  const [entry] = started.conflicts;
  const identity = conflictIdentity(entry, "rebase");
  assert.equal(identity.oids[1], entry.oids[3]);
  const res = await applyMerged(run, { path: "a.txt", identity, mode: "rebase" }, () => {
    write(dir, "a.txt", numbered({ 1: "1-merged" }));
    return true;
  });
  assert.equal(res.outcome, "done");
  assert.equal(git(dir, "ls-files", "-u").trim(), "");
});

test("readUpstream reads a remote branch, a local upstream and no upstream", async (t) => {
  const { dir, run } = remoteRepo(t);
  assert.deepEqual(await readUpstream(run, "main", "refs/remotes/origin/main"), {
    remote: "origin",
    name: "main",
    tracking: "refs/remotes/origin/main",
  });
  git(dir, "branch", "feature", "main");
  git(dir, "branch", "-q", "--set-upstream-to=main", "feature");
  assert.deepEqual(await readUpstream(run, "feature", ""), { local: true });
  git(dir, "branch", "lone", "main");
  assert.equal(await readUpstream(run, "lone", ""), null);
});

// ---- final review fixes ----

const brokenRun = (run, match, result = { code: 2, stdout: "", stderr: "boom" }) => async (args, opts) => (match(args) ? result : run(args, opts));

test("onBranch: on the branch, on another branch, detached, and with a tag of the same name", async (t) => {
  const { dir, run } = remoteRepo(t);
  assert.deepEqual(await onBranchFlow(run, "main"), { ok: true });
  git(dir, "switch", "-q", "-c", "feature");
  assert.deepEqual(await onBranchFlow(run, "main"), { ok: false });
  assert.deepEqual(await onBranchFlow(run, "feature"), { ok: true });
  git(dir, "tag", "main");
  git(dir, "switch", "-q", "--detach", "HEAD");
  assert.deepEqual(await onBranchFlow(run, "main"), { ok: false });
  assert.deepEqual(await onBranchFlow(run, "feature"), { ok: false });
});

test("onBranch when git fails: failed", async (t) => {
  const { run } = remoteRepo(t);
  const res = await onBranchFlow(brokenRun(run, (args) => args[0] === "symbolic-ref"), "main");
  assert.equal(res.ok, undefined);
  assert.equal(res.failed.result.stderr, "boom");
});

test("readUpstream when the config read fails for another reason than unset: failed", async (t) => {
  const { run } = remoteRepo(t);
  const broken = brokenRun(run, (args) => args.includes("config"), { code: -1, stdout: "", stderr: "timed out" });
  const res = await readUpstream(broken, "main", "refs/remotes/origin/main");
  assert.equal(res.failed.result.stderr, "timed out");
  const other = brokenRun(run, (args) => args.includes("config") && args.at(-1).endsWith(".merge"), { code: 128, stdout: "", stderr: "bad config" });
  assert.equal((await readUpstream(other, "main", "refs/remotes/origin/main")).failed.result.code, 128);
});

async function divergedDev(t) {
  const repo = remoteRepo(t);
  const { dir, other } = repo;
  git(other, "switch", "-q", "-c", "dev");
  git(other, "push", "-q", "origin", "dev");
  git(dir, "fetch", "-q", "origin");
  git(dir, "branch", "dev", "origin/dev");
  git(dir, "switch", "-q", "dev");
  commitFiles(dir, { "mine.txt": "m\n" }, "mine");
  git(dir, "switch", "-q", "main");
  commitFiles(other, { "d.txt": "d\n" }, "dev 2");
  git(other, "push", "-q", "origin", "dev");
  return repo;
}

test("updateOther when the ancestor check fails for another reason than not-an-ancestor: failed", async (t) => {
  const { run } = await divergedDev(t);
  const broken = brokenRun(run, (args) => args[0] === "merge-base", { code: 128, stdout: "", stderr: "bad object" });
  const res = await updateOther(broken, broken, { remote: "origin", name: "dev", local: "dev" });
  assert.equal(res.outcome, "failed");
  assert.equal(res.failed.result.stderr, "bad object");
});

test("updateOther when reading the local ref after a successful fetch fails: failed", async (t) => {
  const { dir, other, run } = remoteRepo(t);
  git(other, "switch", "-q", "-c", "dev");
  git(other, "push", "-q", "origin", "dev");
  git(dir, "fetch", "-q", "origin");
  git(dir, "branch", "dev", "origin/dev");
  commitFiles(other, { "d.txt": "d\n" }, "dev 2");
  git(other, "push", "-q", "origin", "dev");
  let reads = 0;
  const flaky = async (args, opts) => {
    if (args[0] === "rev-parse" && args.at(-1) === "refs/heads/dev" && ++reads === 2) return { code: 128, stdout: "", stderr: "gone" };
    return run(args, opts);
  };
  const res = await updateOther(flaky, flaky, { remote: "origin", name: "dev", local: "dev" });
  assert.equal(res.outcome, "failed");
});

test("a rebase that stops and then cannot be inspected keeps git's own message and is never clean", async (t) => {
  const repo = remoteRepo(t);
  commitFiles(repo.dir, { "a.txt": numbered({ 1: "1-mine" }) }, "mine");
  commitFiles(repo.other, { "a.txt": numbered({ 1: "1-theirs" }) }, "theirs");
  git(repo.other, "push", "-q", "origin", "main");
  const fetched = await fetchBranch(repo.run, repo.run, repo.target);
  const broken = brokenRun(repo.run, (args) => args.includes("--git-path"), { code: 128, stdout: "", stderr: "no git path" });
  const res = await applyChange(broken, repo.rebaseOnto(fetched.oid), isDir);
  assert.equal(res.outcome, "failed");
  assert.match(res.failed.result.stderr, /CONFLICT|could not apply/);
  assert.equal(res.stateFailed.result.stderr, "no git path");
});

test("fetchBranch still returns the commit with fetch.writeFetchHEAD=false", async (t) => {
  const { dir, other, run, head, target } = remoteRepo(t);
  git(dir, "config", "fetch.writeFetchHEAD", "false");
  commitFiles(other, { "r.txt": "r\n" }, "remote");
  git(other, "push", "-q", "origin", "main");
  const res = await fetchBranch(run, run, target);
  assert.deepEqual(res, { ok: true, oid: head(other), short: "origin/main" });
});

// ---- discarding: reset, Force Checkout, drop commit and the backups of discarded changes ----

const DTOKEN = "tok3";
const headOf = (dir) => git(dir, "rev-parse", "HEAD").trim();
const branchOf = (dir) => git(dir, "branch", "--show-current").trim();
const identityOf = (dir) => ({ kind: "branch", branch: branchOf(dir), hash: headOf(dir) });
const discardedList = (dir) => git(dir, "for-each-ref", "--format=%(refname) %(objectname)", "refs/aidea/discarded/").trim();
const applyList = (dir) => git(dir, "for-each-ref", "--format=%(refname) %(objectname)", "refs/aidea/apply/").trim();
const configOf = (dir, key) => {
  try {
    return git(dir, "config", "--get", key).trim();
  } catch {
    return null;
  }
};
const hasCall = (run, verb) => run.calls.some((args) => args.includes(verb));

// A refusal must leave the branch, the commit, every named file and the backup refs exactly as they were.
const watch = (dir, files = []) => {
  const was = { head: headOf(dir), branch: branchOf(dir), contents: files.map((name) => bytes(dir, name)), status: status(dir) };
  return () => {
    assert.equal(headOf(dir), was.head);
    assert.equal(branchOf(dir), was.branch);
    assert.equal(discardedList(dir), "");
    assert.equal(status(dir), was.status);
    files.forEach((name, i) => assert.deepEqual(bytes(dir, name), was.contents[i], `${name} changed`));
  };
};

const ENDING = { code: 0, stdout: "", stderr: "" };
const without = (run, match, result) => (args, opts) => (match(args) ? Promise.resolve(result) : run(args, opts));
const verbIs = (verb) => (args) => args.includes(verb) && args.indexOf(verb) < 4;

function resetRepo(t) {
  const repo = applyRepo(t);
  const { dir } = repo;
  const first = headOf(dir);
  const second = commitFiles(dir, { "a.txt": numbered({ 1: "1-two" }), "extra.txt": "extra\n" }, "two");
  const third = commitFiles(dir, { "b.txt": numbered({ 1: "1-three" }) }, "three");
  return { ...repo, first, second, third };
}

// HEAD lacks the files that the returned target commit has, so a hard reset has to write them.
function clashRepo(t, files, { ignore = "ign.txt\nnode_modules/\n" } = {}) {
  const repo = applyRepo(t);
  const { dir } = repo;
  commitFiles(dir, { ".gitignore": ignore }, "ignore");
  for (const [name, content] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(dir, name)), { recursive: true });
    write(dir, name, content);
  }
  git(dir, "add", "-f", "-A");
  git(dir, "commit", "-q", "-m", "target");
  const target = headOf(dir);
  git(dir, "rm", "-rfq", "--ignore-unmatch", "--", ...Object.keys(files));
  git(dir, "commit", "-q", "-m", "remove");
  return { ...repo, target };
}

const reset = (repo, hash, mode, extra = {}) => resetTo(repo.run, { hash, mode, head: identityOf(repo.dir), token: DTOKEN, ...extra }, isDir);

const nested = (dir, name, files = { "inner.txt": "inner\n" }) => {
  fs.mkdirSync(path.join(dir, name), { recursive: true });
  git(path.join(dir, name), "init", "-q", "-b", "main", ".");
  for (const [file, content] of Object.entries(files)) write(path.join(dir, name), file, content);
  commitAll(path.join(dir, name), "inner");
};

test("freshStart passes when HEAD is as expected and nothing is in progress", async (t) => {
  const { dir, run } = resetRepo(t);
  assert.deepEqual(await freshStart(run, identityOf(dir), isDir), { ok: true });
});

test("freshStart: two branches at the same commit, the other one is checked out: moved", async (t) => {
  const { dir, run } = resetRepo(t);
  git(dir, "branch", "twin");
  const expected = identityOf(dir);
  git(dir, "switch", "-q", "twin");
  assert.deepEqual(await freshStart(run, expected, isDir), { ok: false, outcome: "moved" });
});

test("freshStart: MERGE_HEAD without any unmerged file: not-clean", async (t) => {
  const { dir, run, first } = resetRepo(t);
  write(path.join(dir, ".git"), "MERGE_HEAD", `${first}\n`);
  assert.deepEqual(await freshStart(run, identityOf(dir), isDir), { ok: false, outcome: "not-clean" });
});

test("freshStart: a backup in applying/ or restoring/ is an operation in progress, saved/ is not", async (t) => {
  const { dir, run, first } = resetRepo(t);
  git(dir, "update-ref", backupRef("saved", "reset", DTOKEN), first);
  assert.deepEqual(await freshStart(run, identityOf(dir), isDir), { ok: true });
  git(dir, "update-ref", backupRef("applying", "reset", DTOKEN), first);
  assert.deepEqual(await freshStart(run, identityOf(dir), isDir), { ok: false, outcome: "not-clean" });
  git(dir, "update-ref", "-d", backupRef("applying", "reset", DTOKEN));
  git(dir, "update-ref", backupRef("restoring", "checkout", DTOKEN), first);
  assert.deepEqual(await freshStart(run, identityOf(dir), isDir), { ok: false, outcome: "not-clean" });
});

test("freshStart: when the backups cannot be read it fails instead of letting the flow go on", async (t) => {
  const { dir, run } = resetRepo(t);
  const broken = brokenRun(run, (args) => args[0] === "for-each-ref" && args.includes("refs/aidea/apply/"), { code: -1, stdout: "", stderr: "timeout" });
  const res = await freshStart(broken, identityOf(dir), isDir);
  assert.equal(res.ok, false);
  assert.equal(res.outcome, "failed");
  assert.equal(res.failed.result.code, -1);
});

test("runPlan leaves an ordinary switch step as it is", async (t) => {
  const { run } = fixture(t);
  const spy = record(run);
  const res = await runPlan(spy, { steps: [["switch", "top"], ["merge", "--ff-only", "topnext"]], note: "" });
  assert.equal(res.ok, true);
  assert.deepEqual(spy.calls.slice(0, 2), [["switch", "top"], ["merge", "--ff-only", "topnext"]]);
});

test("runPlan turns the recursion off for the switch steps that overwrite the working tree", async (t) => {
  const { run } = fixture(t);
  const spy = record(run);
  await runPlan(spy, { steps: [["switch", "--discard-changes", "top"], ["switch", "--no-track", "-C", "again", "top"]], note: "" });
  assert.deepEqual(spy.calls.slice(0, 2), [
    ["-c", "submodule.recurse=false", "switch", "--discard-changes", "top"],
    ["-c", "submodule.recurse=false", "switch", "--no-track", "-C", "again", "top"],
  ]);
});

test("runPlan still reports the step as the plan spelled it", async (t) => {
  const { run } = fixture(t);
  const res = await runPlan(run, { steps: [["switch", "no-such-branch"]], note: "" });
  assert.equal(res.ok, false);
  assert.deepEqual(res.command, ["switch", "no-such-branch"]);
});

// ---- untrackedInTheWay and a hard reset ----

test("a hard reset onto a commit with a same-named untracked file is refused and leaves the file alone", async (t) => {
  const repo = clashRepo(t, { "new.txt": "from target\n" });
  write(repo.dir, "new.txt", "mine, untracked\n");
  const intact = watch(repo.dir, ["new.txt"]);
  const res = await reset(repo, repo.target, "hard");
  assert.equal(res.outcome, "untracked");
  assert.deepEqual(res.paths, ["new.txt"]);
  intact();
});

test("an untracked file where the target wants a folder, and an untracked folder where it wants a file: both refused", async (t) => {
  const repo = clashRepo(t, { "d/x.txt": "x\n", "f": "file\n" });
  write(repo.dir, "d", "i am a file\n");
  fs.mkdirSync(path.join(repo.dir, "f"));
  write(repo.dir, "f/y.txt", "y\n");
  const intact = watch(repo.dir, ["d", "f/y.txt"]);
  const res = await reset(repo, repo.target, "hard");
  assert.equal(res.outcome, "untracked");
  assert.deepEqual([...res.paths].sort(), ["d", "f/"]);
  intact();
});

test("an ignored file in the way is refused too", async (t) => {
  const repo = clashRepo(t, { "ign.txt": "from target\n" });
  write(repo.dir, "ign.txt", "ignored, mine\n");
  const intact = watch(repo.dir, ["ign.txt"]);
  const res = await reset(repo, repo.target, "hard");
  assert.equal(res.outcome, "untracked");
  assert.deepEqual(res.paths, ["ign.txt"]);
  intact();
});

test("names that differ only by case are the same file: refused", async (t) => {
  const repo = clashRepo(t, { "Name.txt": "from target\n" });
  write(repo.dir, "name.txt", "mine\n");
  const intact = watch(repo.dir, ["name.txt"]);
  const res = await reset(repo, repo.target, "hard");
  assert.equal(res.outcome, "untracked");
  assert.deepEqual(res.paths, ["name.txt"]);
  intact();
});

test("a long s and an s are the same file on a filesystem that folds them: refused", async (t) => {
  const probe = fs.mkdtempSync(path.join(os.tmpdir(), "aidea-fold-"));
  t.after(() => fs.rmSync(probe, { recursive: true, force: true }));
  fs.writeFileSync(path.join(probe, "s.txt"), "s");
  if (!fs.existsSync(path.join(probe, "ſ.txt"))) {
    t.skip("this filesystem keeps s and ſ apart");
    return;
  }
  const repo = clashRepo(t, { "s.txt": "from target\n" });
  write(repo.dir, "ſ.txt", "mine\n");
  const intact = watch(repo.dir, ["ſ.txt"]);
  const res = await reset(repo, repo.target, "hard");
  assert.equal(res.outcome, "untracked");
  assert.deepEqual(res.paths, ["ſ.txt"]);
  intact();
});

test("an untracked folder holding a nested git repo that the target writes into: refused", async (t) => {
  const repo = clashRepo(t, { "nest/x.txt": "from target\n" });
  nested(repo.dir, "nest");
  const intact = watch(repo.dir, ["nest/inner.txt"]);
  const res = await reset(repo, repo.target, "hard");
  assert.equal(res.outcome, "untracked");
  assert.deepEqual(res.paths, ["nest/"]);
  intact();
});

test("a nested git repo the target does not touch is left alone and the reset goes through", async (t) => {
  const repo = clashRepo(t, { "new.txt": "from target\n" });
  nested(repo.dir, "other");
  const res = await reset(repo, repo.target, "hard");
  assert.equal(res.outcome, "done");
  assert.equal(read(repo.dir, "new.txt"), "from target\n");
  assert.equal(read(repo.dir, "other/inner.txt"), "inner\n");
});

test("a very large ignored folder is not expanded and does not stop the reset", async (t) => {
  const repo = clashRepo(t, { "new.txt": "from target\n" });
  fs.mkdirSync(path.join(repo.dir, "node_modules"));
  for (let i = 0; i < 1500; i++) write(repo.dir, `node_modules/f${i}.js`, "x\n");
  const spy = record(repo.run);
  const res = await resetTo(spy, { hash: repo.target, mode: "hard", head: identityOf(repo.dir), token: DTOKEN }, isDir);
  assert.equal(res.outcome, "done");
  assert.equal(spy.calls.some((args) => args.some((arg) => String(arg).includes("node_modules"))), false);
  assert.equal(exists(repo.dir, "node_modules/f1499.js"), true);
});

test("an untracked folder with only unrelated files in it does not stop the reset", async (t) => {
  const repo = clashRepo(t, { "docs/guide.txt": "from target\n" });
  fs.mkdirSync(path.join(repo.dir, "docs"));
  write(repo.dir, "docs/notes.txt", "mine\n");
  const res = await reset(repo, repo.target, "hard");
  assert.equal(res.outcome, "done");
  assert.equal(read(repo.dir, "docs/notes.txt"), "mine\n");
  assert.equal(read(repo.dir, "docs/guide.txt"), "from target\n");
});

test("an untracked folder holding a nested repo a/nest/ where the target has a/nest/x.txt: refused", async (t) => {
  const repo = clashRepo(t, { "a/nest/x.txt": "from target\n" });
  fs.mkdirSync(path.join(repo.dir, "a"));
  write(repo.dir, "a/other.txt", "other\n");
  nested(repo.dir, "a/nest", { "x.txt": "mine in the nested repo\n" });
  const intact = watch(repo.dir, ["a/nest/x.txt", "a/other.txt"]);
  const res = await reset(repo, repo.target, "hard");
  assert.equal(res.outcome, "untracked");
  assert.ok(res.paths.includes("a/nest/"), res.paths.join());
  intact();
});

const gitlinkCommit = (dir, linkPath, hash, message) => {
  git(dir, "update-index", "--add", "--cacheinfo", `160000,${hash},${linkPath}`);
  git(dir, "commit", "-q", "-m", message);
  return headOf(dir);
};

test("a/nest is a submodule in the target and an untracked nested repo is there: the reset goes through", async (t) => {
  const repo = applyRepo(t);
  const { dir } = repo;
  const pointer = headOf(dir);
  const target = gitlinkCommit(dir, "a/nest", pointer, "target");
  git(dir, "rm", "-q", "--cached", "a/nest");
  git(dir, "commit", "-q", "-m", "remove");
  fs.mkdirSync(path.join(dir, "a"));
  write(dir, "a/other.txt", "other\n");
  nested(dir, "a/nest");
  const res = await reset(repo, target, "hard");
  assert.equal(res.outcome, "done");
  assert.equal(read(dir, "a/nest/inner.txt"), "inner\n");
  assert.equal(read(dir, "a/other.txt"), "other\n");
});

test("the target has a submodule sub and an untracked plain file sub is there: refused", async (t) => {
  const repo = applyRepo(t);
  const { dir } = repo;
  const target = gitlinkCommit(dir, "sub", headOf(dir), "target");
  git(dir, "rm", "-q", "--cached", "sub");
  git(dir, "commit", "-q", "-m", "remove");
  write(dir, "sub", "plain file\n");
  const intact = watch(repo.dir, ["sub"]);
  const res = await reset(repo, target, "hard");
  assert.equal(res.outcome, "untracked");
  assert.deepEqual(res.paths, ["sub"]);
  intact();
});

test("the target has a submodule a/sub and an untracked folder a/ holds a plain file a/sub: refused", async (t) => {
  const repo = applyRepo(t);
  const { dir } = repo;
  const target = gitlinkCommit(dir, "a/sub", headOf(dir), "target");
  git(dir, "rm", "-q", "--cached", "a/sub");
  git(dir, "commit", "-q", "-m", "remove");
  fs.mkdirSync(path.join(dir, "a"));
  write(dir, "a/sub", "plain file\n");
  write(dir, "a/keep.txt", "keep\n");
  const intact = watch(repo.dir, ["a/sub", "a/keep.txt"]);
  const res = await reset(repo, target, "hard");
  assert.equal(res.outcome, "untracked");
  assert.deepEqual(res.paths, ["a/sub"]);
  intact();
});

function submoduleRepo(t) {
  const repo = applyRepo(t);
  const { dir } = repo;
  const source = path.join(path.dirname(dir), "subsource");
  git(path.dirname(dir), "init", "-q", "-b", "main", source);
  write(source, "s.txt", "sub\n");
  commitAll(source, "sub base");
  const plain = commitFiles(dir, { sub: "plain\n" }, "plain file sub");
  git(dir, "rm", "-q", "sub");
  git(dir, "-c", "protocol.file.allow=always", "submodule", "add", "-q", source, "sub");
  git(dir, "commit", "-q", "-m", "add submodule");
  const added = headOf(dir);
  return { ...repo, source, plain, added };
}

test("submodule.recurse=true with changes inside the submodule: they survive a hard reset", async (t) => {
  const repo = submoduleRepo(t);
  const { dir, added } = repo;
  commitFiles(dir, { "a.txt": numbered({ 1: "1-after" }) }, "after");
  git(dir, "config", "submodule.recurse", "true");
  write(dir, "sub/s.txt", "changed inside the submodule\n");
  const res = await reset(repo, added, "hard");
  assert.equal(res.outcome, "done");
  assert.equal(read(dir, "a.txt"), numbered());
  assert.equal(read(dir, "sub/s.txt"), "changed inside the submodule\n");
});

test("the target replaces a submodule with a plain file and the submodule has uncommitted changes: refused", async (t) => {
  const repo = submoduleRepo(t);
  write(repo.dir, "sub/s.txt", "uncommitted inside\n");
  const intact = watch(repo.dir, ["sub/s.txt"]);
  const res = await reset(repo, repo.plain, "hard");
  assert.equal(res.outcome, "untracked");
  assert.deepEqual(res.paths, ["sub/"]);
  intact();
});

test("a submodule that the target points at another commit: the reset goes through and the folder stays as it was", async (t) => {
  const repo = submoduleRepo(t);
  const { dir, added } = repo;
  const sub = path.join(dir, "sub");
  write(sub, "s.txt", "sub, second\n");
  commitAll(sub, "second inside");
  const inside = headOf(sub);
  git(dir, "add", "sub");
  git(dir, "commit", "-q", "-m", "move pointer");
  const res = await reset(repo, added, "hard");
  assert.equal(res.outcome, "done");
  assert.equal(headOf(sub), inside);
  assert.equal(read(dir, "sub/s.txt"), "sub, second\n");
});

test("a target without the submodule: the reset goes through and the submodule folder stays", async (t) => {
  const repo = submoduleRepo(t);
  const { dir, plain } = repo;
  const base = git(dir, "rev-parse", `${plain}^`).trim();
  const res = await reset(repo, base, "hard");
  assert.equal(res.outcome, "done");
  assert.equal(read(dir, "sub/s.txt"), "sub\n");
});

test("a submodule that was never initialised: the reset goes through and its folder stays", async (t) => {
  const repo = submoduleRepo(t);
  const { dir, added } = repo;
  commitFiles(dir, { "a.txt": numbered({ 1: "1-after" }) }, "after");
  const copy = path.join(path.dirname(dir), "copy");
  git(path.dirname(dir), "clone", "-q", dir, copy);
  assert.equal(exists(copy, "sub/s.txt"), false);
  const res = await resetTo(makeRun(copy), { hash: added, mode: "hard", head: identityOf(copy), token: DTOKEN }, isDir);
  assert.equal(res.outcome, "done");
  assert.equal(fs.statSync(path.join(copy, "sub")).isDirectory(), true);
});

test("a listing as large as the output limit, even with exit code 0, refuses the reset", async (t) => {
  const repo = clashRepo(t, { "new.txt": "from target\n" });
  write(repo.dir, "unrelated.txt", "mine\n");
  const intact = watch(repo.dir, ["unrelated.txt"]);
  const huge = without(repo.run, (args) => args[0] === "ls-tree", { code: 0, stdout: "a".repeat(OUTPUT_LIMIT), stderr: "" });
  const res = await resetTo(huge, { hash: repo.target, mode: "hard", head: identityOf(repo.dir), token: DTOKEN }, isDir);
  assert.equal(res.outcome, "failed");
  intact();
});

test("a failing listing command refuses the reset and keeps the failed command", async (t) => {
  const repo = clashRepo(t, { "new.txt": "from target\n" });
  write(repo.dir, "unrelated.txt", "mine\n");
  for (const verb of ["ls-files", "ls-tree"]) {
    const intact = watch(repo.dir, ["unrelated.txt"]);
    const broken = brokenRun(repo.run, (args) => args[0] === verb, { code: -1, stdout: "", stderr: "timeout" });
    const res = await resetTo(broken, { hash: repo.target, mode: "hard", head: identityOf(repo.dir), token: DTOKEN }, isDir);
    assert.equal(res.outcome, "failed", verb);
    assert.equal(res.failed.command[0], verb);
    intact();
  }
});

test("untrackedInTheWay: nothing untracked passes without reading the target", async (t) => {
  const repo = clashRepo(t, { "new.txt": "from target\n" });
  const spy = record(repo.run);
  assert.deepEqual(await untrackedInTheWay(spy, repo.target), { ok: true, paths: [] });
  assert.equal(hasCall(spy, "ls-tree"), false);
});

test("untrackedInTheWay: the same unrelated file in a listing the target also has but untracked elsewhere passes", async (t) => {
  const repo = clashRepo(t, { "new.txt": "from target\n" });
  write(repo.dir, "other.txt", "mine\n");
  assert.deepEqual(await untrackedInTheWay(repo.run, repo.target), { ok: true, paths: [] });
});

// ---- resetTo, the rest ----

test("reset --soft moves HEAD and keeps the index and the working tree", async (t) => {
  const repo = resetRepo(t);
  const res = await reset(repo, repo.first, "soft");
  assert.equal(res.outcome, "done");
  assert.equal(headOf(repo.dir), repo.first);
  assert.equal(git(repo.dir, "diff", "--cached", "--name-only").split("\n").filter(Boolean).sort().join(), "a.txt,b.txt,extra.txt");
  assert.equal(read(repo.dir, "b.txt"), numbered({ 1: "1-three" }));
});

test("reset --mixed moves HEAD, resets the index and keeps the working tree", async (t) => {
  const repo = resetRepo(t);
  const res = await reset(repo, repo.first, "mixed");
  assert.equal(res.outcome, "done");
  assert.equal(git(repo.dir, "diff", "--cached", "--name-only"), "");
  assert.equal(read(repo.dir, "b.txt"), numbered({ 1: "1-three" }));
  assert.match(status(repo.dir), / M a\.txt/);
});

test("reset --hard resets everything and --keep does so when nothing is modified", async (t) => {
  const hard = resetRepo(t);
  assert.equal((await reset(hard, hard.first, "hard")).outcome, "done");
  assert.equal(status(hard.dir), "");
  assert.equal(read(hard.dir, "b.txt"), numbered());
  const keep = resetRepo(t);
  assert.equal((await reset(keep, keep.first, "keep")).outcome, "done");
  assert.equal(headOf(keep.dir), keep.first);
  assert.equal(status(keep.dir), "");
});

test("hard reset with changes keeps them in refs/aidea/discarded/, staged content included, and writes no stash entry", async (t) => {
  const repo = resetRepo(t);
  const { dir } = repo;
  write(dir, "b.txt", numbered({ 5: "5-staged" }));
  git(dir, "add", "b.txt");
  write(dir, "a.txt", numbered({ 1: "1-two", 10: "10-unstaged" }));
  write(dir, "unrelated.txt", "untouched\n");
  const before = bytes(dir, "unrelated.txt");
  const res = await reset(repo, repo.first, "hard");
  assert.equal(res.outcome, "done");
  assert.equal(res.was, repo.third);
  assert.equal(res.backup.ref, discardedRef("reset", DTOKEN));
  assert.equal(res.backup.kept, true);
  assert.equal(git(dir, "rev-parse", res.backup.ref).trim(), res.backup.hash);
  assert.equal(git(dir, "show", `${res.backup.hash}^2:b.txt`), numbered({ 5: "5-staged" }));
  assert.equal(git(dir, "show", `${res.backup.hash}:a.txt`), numbered({ 1: "1-two", 10: "10-unstaged" }));
  assert.equal(headOf(dir), repo.first);
  assert.equal(status(dir), "?? unrelated.txt\n");
  assert.deepEqual(bytes(dir, "unrelated.txt"), before);
  assert.equal(applyList(dir), "");
  assert.deepEqual(stashes(dir), []);
});

test("hard reset of a clean tree leaves no backup", async (t) => {
  const repo = resetRepo(t);
  const res = await reset(repo, repo.first, "hard");
  assert.equal(res.outcome, "done");
  assert.equal(res.backup, null);
  assert.equal(discardedList(repo.dir), "");
});

test("keep reset blocked by a tracked modification: blocked, nothing changed, no backup", async (t) => {
  const repo = resetRepo(t);
  write(repo.dir, "a.txt", numbered({ 1: "1-two", 10: "10-local" }));
  const intact = watch(repo.dir, ["a.txt"]);
  const res = await reset(repo, repo.first, "keep");
  assert.equal(res.outcome, "blocked");
  assert.equal(res.backup, null);
  assert.match(res.failed.result.stderr, /not uptodate|would be overwritten/);
  intact();
});

test("keep reset blocked by an untracked file is failed, not blocked", async (t) => {
  const repo = clashRepo(t, { "new.txt": "from target\n" });
  write(repo.dir, "new.txt", "mine\n");
  const intact = watch(repo.dir, ["new.txt"]);
  const res = await reset(repo, repo.target, "keep");
  assert.equal(res.outcome, "failed");
  assert.match(res.failed.result.stderr, /Untracked working tree file/);
  intact();
});

test("a reset after the window was opened on another branch at the same commit: moved, nothing changed", async (t) => {
  const repo = resetRepo(t);
  git(repo.dir, "branch", "twin");
  const opened = identityOf(repo.dir);
  git(repo.dir, "switch", "-q", "twin");
  write(repo.dir, "a.txt", numbered({ 10: "10-local" }));
  const before = bytes(repo.dir, "a.txt");
  const res = await resetTo(repo.run, { hash: repo.first, mode: "hard", head: opened, token: DTOKEN }, isDir);
  assert.equal(res.outcome, "moved");
  assert.equal(branchOf(repo.dir), "twin");
  assert.equal(headOf(repo.dir), repo.third);
  assert.deepEqual(bytes(repo.dir, "a.txt"), before);
  assert.equal(discardedList(repo.dir), "");
});

test("a reset during a merge without conflicts: not-clean and the merge state is still there", async (t) => {
  const repo = resetRepo(t);
  write(path.join(repo.dir, ".git"), "MERGE_HEAD", `${repo.first}\n`);
  write(repo.dir, "a.txt", numbered({ 10: "10-local" }));
  const res = await reset(repo, repo.first, "hard");
  assert.equal(res.outcome, "not-clean");
  assert.equal(exists(path.join(repo.dir, ".git"), "MERGE_HEAD"), true);
  assert.equal(headOf(repo.dir), repo.third);
  assert.equal(read(repo.dir, "a.txt"), numbered({ 10: "10-local" }));
  assert.equal(discardedList(repo.dir), "");
});

test("a hard reset whose stash create fails does not reset, and one whose backup ref cannot be written does not either", async (t) => {
  for (const verb of ["stash", "update-ref"]) {
    const repo = resetRepo(t);
    write(repo.dir, "a.txt", numbered({ 10: "10-local" }));
    const intact = watch(repo.dir, ["a.txt"]);
    const broken = brokenRun(repo.run, (args) => args[0] === verb, { code: 1, stdout: "", stderr: "fatal: simulated" });
    const res = await resetTo(broken, { hash: repo.first, mode: "hard", head: identityOf(repo.dir), token: DTOKEN }, isDir);
    assert.equal(res.outcome, "failed", verb);
    intact();
  }
});

test("a failed reset that changed nothing removes its backup, one that moved HEAD keeps it, one that never finished keeps it", async (t) => {
  const refused = resetRepo(t);
  write(refused.dir, "a.txt", numbered({ 10: "10-local" }));
  const none = without(refused.run, (args) => args.includes("reset") && args.includes("--hard"), { code: 1, stdout: "", stderr: "fatal: simulated" });
  const res1 = await resetTo(none, { hash: refused.first, mode: "hard", head: identityOf(refused.dir), token: DTOKEN }, isDir);
  assert.equal(res1.outcome, "failed");
  assert.equal(res1.backup.kept, false);
  assert.equal(discardedList(refused.dir), "");
  assert.equal(read(refused.dir, "a.txt"), numbered({ 10: "10-local" }));

  const moved = resetRepo(t);
  write(moved.dir, "a.txt", numbered({ 10: "10-local" }));
  const afterwards = async (args, opts) => {
    const real = await moved.run(args, opts);
    return args.includes("--hard") ? { ...real, code: 1 } : real;
  };
  const res2 = await resetTo(afterwards, { hash: moved.first, mode: "hard", head: identityOf(moved.dir), token: DTOKEN }, isDir);
  assert.equal(res2.outcome, "failed");
  assert.equal(res2.backup.kept, true);
  assert.equal(discardedList(moved.dir), `${discardedRef("reset", DTOKEN)} ${res2.backup.hash}`);

  const killed = resetRepo(t);
  write(killed.dir, "a.txt", numbered({ 10: "10-local" }));
  const never = without(killed.run, (args) => args.includes("--hard"), { code: -1, stdout: "", stderr: "timeout" });
  const res3 = await resetTo(never, { hash: killed.first, mode: "hard", head: identityOf(killed.dir), token: DTOKEN }, isDir);
  assert.equal(res3.outcome, "failed");
  assert.equal(res3.backup.kept, true);
  assert.equal(discardedList(killed.dir), `${discardedRef("reset", DTOKEN)} ${res3.backup.hash}`);
});

test("the reset commands that rewrite files turn submodule recursion off", async (t) => {
  const repo = resetRepo(t);
  const spy = record(repo.run);
  await resetTo(spy, { hash: repo.first, mode: "hard", head: identityOf(repo.dir), token: DTOKEN }, isDir);
  assert.deepEqual(spy.calls.find((args) => args.includes("reset")).slice(0, 3), ["-c", "submodule.recurse=false", "reset"]);
});

test("settleDiscard removes the backup only when HEAD and both trees are unchanged", async (t) => {
  const repo = resetRepo(t);
  const { dir, run } = repo;
  write(dir, "a.txt", numbered({ 10: "10-local" }));
  const head = identityOf(dir);
  const hash = git(dir, "stash", "create").trim();
  const backup = { ref: discardedRef("reset", DTOKEN), hash };
  git(dir, "update-ref", backup.ref, hash);
  write(dir, "a.txt", numbered({ 10: "10-different" }));
  assert.deepEqual(await settleDiscard(run, backup, head), { kept: true });
  write(dir, "a.txt", numbered({ 10: "10-local" }));
  git(dir, "add", "a.txt");
  assert.deepEqual(await settleDiscard(run, backup, head), { kept: true });
  git(dir, "reset", "-q");
  assert.deepEqual(await settleDiscard(run, backup, { ...head, hash: repo.first }), { kept: true });
  assert.equal(discardedList(dir), `${backup.ref} ${hash}`);
  assert.deepEqual(await settleDiscard(run, backup, head), { kept: false });
  assert.equal(discardedList(dir), "");
});

test("settleDiscard keeps the backup when the check cannot be made, and when the tree is already clean", async (t) => {
  const repo = resetRepo(t);
  const { dir, run } = repo;
  write(dir, "a.txt", numbered({ 10: "10-local" }));
  const head = identityOf(dir);
  const hash = git(dir, "stash", "create").trim();
  const backup = { ref: discardedRef("reset", DTOKEN), hash };
  git(dir, "update-ref", backup.ref, hash);
  const broken = brokenRun(run, (args) => args[0] === "stash", { code: 1, stdout: "", stderr: "boom" });
  assert.deepEqual(await settleDiscard(broken, backup, head), { kept: true });
  git(dir, "reset", "-q", "--hard");
  assert.deepEqual(await settleDiscard(run, backup, head), { kept: true });
  assert.equal(discardedList(dir), `${backup.ref} ${hash}`);
});

// ---- Force Checkout ----

function forceRepo(t) {
  const repo = applyRepo(t);
  const { dir } = repo;
  commitFiles(dir, { ".gitignore": "ign.txt\nonly-local.txt\n" }, "ignore");
  git(dir, "switch", "-q", "-c", "top");
  commitFiles(dir, { "a.txt": numbered({ 1: "1-top" }), "b.txt": numbered({ 1: "1-top" }) }, "top");
  git(dir, "switch", "-q", "main");
  return repo;
}

const toTopPlan = { steps: [["switch", "top"]], targets: ["refs/heads/top"], note: "Switched to top" };
const force = (repo, plan, extra = {}) => forceCheckout(repo.run, plan, { head: identityOf(repo.dir), token: DTOKEN, ...extra }, isDir);

test("Force Checkout overwrites local changes and keeps them, staged ones included, in refs/aidea/discarded/", async (t) => {
  const repo = forceRepo(t);
  const { dir } = repo;
  write(dir, "b.txt", numbered({ 5: "5-staged" }));
  git(dir, "add", "b.txt");
  write(dir, "a.txt", numbered({ 10: "10-local" }));
  const res = await force(repo, toTopPlan);
  assert.equal(res.outcome, "done");
  assert.equal(res.switched, true);
  assert.equal(res.head.branch, "top");
  assert.equal(branchOf(dir), "top");
  assert.equal(status(dir), "");
  assert.equal(res.backup.ref, discardedRef("checkout", DTOKEN));
  assert.equal(git(dir, "show", `${res.backup.hash}:a.txt`), numbered({ 10: "10-local" }));
  assert.equal(git(dir, "show", `${res.backup.hash}^2:b.txt`), numbered({ 5: "5-staged" }));
  assert.equal(applyList(dir), "");
  assert.deepEqual(stashes(dir), []);
});

test("Force Checkout of a clean tree leaves no backup", async (t) => {
  const repo = forceRepo(t);
  const res = await force(repo, toTopPlan);
  assert.equal(res.outcome, "done");
  assert.equal(res.backup, null);
});

test("Force Checkout refused for an untracked file that only showed up after the plain checkout was blocked", async (t) => {
  const repo = forceRepo(t);
  const { dir } = repo;
  git(dir, "switch", "-q", "top");
  commitFiles(dir, { "late.txt": "from top\n" }, "late");
  git(dir, "switch", "-q", "main");
  write(dir, "late.txt", "mine\n");
  write(dir, "a.txt", numbered({ 10: "10-local" }));
  const intact = watch(dir, ["late.txt", "a.txt"]);
  const res = await force(repo, toTopPlan);
  assert.equal(res.outcome, "untracked");
  assert.deepEqual(res.paths, ["late.txt"]);
  intact();
});

test("Force Checkout to a branch behind its remote refuses an ignored file that only the local branch's tree has", async (t) => {
  const repo = forceRepo(t);
  const { dir } = repo;
  git(dir, "switch", "-q", "-c", "lagging", "main");
  write(dir, "only-local.txt", "from lagging\n");
  git(dir, "add", "-f", "only-local.txt");
  git(dir, "commit", "-q", "-m", "only local");
  const localTip = headOf(dir);
  git(dir, "rm", "-q", "only-local.txt");
  git(dir, "commit", "-q", "-m", "remote removes it");
  git(dir, "update-ref", "refs/remotes/origin/lagging", headOf(dir));
  git(dir, "switch", "-q", "main");
  git(dir, "branch", "-f", "lagging", localTip);
  write(dir, "only-local.txt", "ignored, mine\n");
  const plan = {
    steps: [["switch", "lagging"], ["merge", "--ff-only", "refs/remotes/origin/lagging"]],
    targets: ["refs/heads/lagging", "refs/remotes/origin/lagging"],
    note: "",
  };
  const intact = watch(dir, ["only-local.txt"]);
  const res = await force(repo, plan);
  assert.equal(res.outcome, "untracked");
  assert.deepEqual(res.paths, ["only-local.txt"]);
  intact();
});

test("Force Checkout whose post-checkout hook exits 1: already switched, the backup stays", async (t) => {
  const repo = forceRepo(t);
  const { dir } = repo;
  const hook = path.join(dir, ".git", "hooks", "post-checkout");
  fs.mkdirSync(path.dirname(hook), { recursive: true });
  fs.writeFileSync(hook, "#!/bin/sh\nexit 1\n", { mode: 0o755 });
  write(dir, "a.txt", numbered({ 10: "10-local" }));
  const res = await force(repo, toTopPlan);
  assert.equal(res.outcome, "failed");
  assert.equal(res.switched, true);
  assert.equal(branchOf(dir), "top");
  assert.equal(res.backup.kept, true);
  assert.equal(git(dir, "show", `${res.backup.hash}:a.txt`), numbered({ 10: "10-local" }));
  assert.equal(discardedList(dir), `${discardedRef("checkout", DTOKEN)} ${res.backup.hash}`);
});

test("Force Checkout whose switch never reported back (-1): the backup stays", async (t) => {
  const repo = forceRepo(t);
  write(repo.dir, "a.txt", numbered({ 10: "10-local" }));
  const hung = without(repo.run, (args) => args.includes("--discard-changes"), { code: -1, stdout: "", stderr: "timeout" });
  const res = await forceCheckout(hung, toTopPlan, { head: identityOf(repo.dir), token: DTOKEN }, isDir);
  assert.equal(res.outcome, "failed");
  assert.equal(res.backup.kept, true);
  assert.equal(discardedList(repo.dir), `${discardedRef("checkout", DTOKEN)} ${res.backup.hash}`);
});

test("Force Checkout that git refuses with nothing changed removes its backup", async (t) => {
  const repo = forceRepo(t);
  write(repo.dir, "a.txt", numbered({ 10: "10-local" }));
  const intact = watch(repo.dir, ["a.txt"]);
  const res = await force(repo, { steps: [["switch", "no-such-branch"]], targets: ["refs/heads/main"], note: "" });
  assert.equal(res.outcome, "failed");
  assert.equal(res.switched, false);
  assert.equal(res.backup.kept, false);
  intact();
});

test("Force Checkout whose second step fails after the switch keeps the backup", async (t) => {
  const repo = forceRepo(t);
  write(repo.dir, "a.txt", numbered({ 10: "10-local" }));
  const plan = { steps: [["switch", "top"], ["merge", "--ff-only", "refs/heads/no-such"]], targets: ["refs/heads/top", "refs/heads/top"], note: "" };
  const res = await force(repo, plan);
  assert.equal(res.outcome, "failed");
  assert.equal(res.switched, true);
  assert.equal(res.backup.kept, true);
});

test("Force Checkout without targets, or with an empty list, does not run any switch", async (t) => {
  for (const plan of [{ steps: [["switch", "top"]], note: "" }, { steps: [["switch", "top"]], targets: [], note: "" }, { targets: ["x"], note: "" }, null]) {
    const repo = forceRepo(t);
    write(repo.dir, "a.txt", numbered({ 10: "10-local" }));
    const spy = record(repo.run);
    const intact = watch(repo.dir, ["a.txt"]);
    const res = await forceCheckout(spy, plan, { head: identityOf(repo.dir), token: DTOKEN }, isDir);
    assert.equal(res.outcome, "failed");
    assert.equal(hasCall(spy, "switch"), false);
    intact();
  }
});

test("Force Checkout when HEAD moved, an operation is in progress or the backups cannot be read changes nothing", async (t) => {
  const moved = forceRepo(t);
  const opened = identityOf(moved.dir);
  git(moved.dir, "switch", "-q", "-c", "twin");
  write(moved.dir, "a.txt", numbered({ 10: "10-local" }));
  assert.equal((await forceCheckout(moved.run, toTopPlan, { head: opened, token: DTOKEN }, isDir)).outcome, "moved");
  assert.equal(branchOf(moved.dir), "twin");

  const busy = forceRepo(t);
  write(path.join(busy.dir, ".git"), "MERGE_HEAD", `${headOf(busy.dir)}\n`);
  assert.equal((await force(busy, toTopPlan)).outcome, "not-clean");
  assert.equal(branchOf(busy.dir), "main");

  const blind = forceRepo(t);
  const broken = brokenRun(blind.run, (args) => args[0] === "for-each-ref", { code: -1, stdout: "", stderr: "timeout" });
  assert.equal((await forceCheckout(broken, toTopPlan, { head: identityOf(blind.dir), token: DTOKEN }, isDir)).outcome, "failed");
  assert.equal(branchOf(blind.dir), "main");
});

test("Force Checkout with a plan that moves a branch checks the refs it was built from first", async (t) => {
  const stale = async (change) => {
    const repo = divergedRepo(t);
    const { dir, other, mine, remoteHash } = repo;
    const plan = dropLocalPlan({ local: "main", remote: "origin/main", remoteRef: "refs/remotes/origin/main", localHash: mine, remoteHash });
    change(dir, other);
    const intact = watch(dir);
    return { repo, plan, intact };
  };

  const local = await stale((dir) => {
    git(dir, "switch", "-q", "main");
    commitFiles(dir, { "later.txt": "l\n" }, "later");
    git(dir, "switch", "-q", "side");
  });
  const movedLocal = await forceCheckout(local.repo.run, local.plan, { head: identityOf(local.repo.dir), token: DTOKEN }, isDir);
  assert.equal(movedLocal.outcome, "changed");
  local.intact();

  const remote = await stale((dir, other) => {
    commitFiles(other, { "more.txt": "m\n" }, "more");
    git(other, "push", "-q", "origin", "main");
    git(dir, "fetch", "-q", "origin");
  });
  const movedRemote = await forceCheckout(remote.repo.run, remote.plan, { head: identityOf(remote.repo.dir), token: DTOKEN }, isDir);
  assert.equal(movedRemote.outcome, "changed");
  remote.intact();

  const fresh = await stale(() => {});
  write(fresh.repo.dir, "a.txt", numbered({ 10: "10-local" }));
  const done = await forceCheckout(fresh.repo.run, fresh.plan, { head: identityOf(fresh.repo.dir), token: DTOKEN }, isDir);
  assert.equal(done.outcome, "done");
  assert.equal(git(fresh.repo.dir, "rev-parse", "refs/heads/main").trim(), fresh.plan.targets[0]);
  assert.equal(branchOf(fresh.repo.dir), "main");
});

test("Force Checkout with an expect that cannot be verified fails without touching anything", async (t) => {
  const repo = divergedRepo(t);
  const { dir, run, mine, remoteHash } = repo;
  const plan = dropLocalPlan({ local: "main", remote: "origin/main", remoteRef: "refs/remotes/origin/main", localHash: mine, remoteHash });
  const { remoteRef, ...partial } = plan.expect;
  const { moves, ...unmoved } = plan;
  for (const broken of [{ ...plan, expect: partial }, unmoved]) {
    const spy = record(run);
    const intact = watch(dir);
    const res = await forceCheckout(spy, broken, { head: identityOf(dir), token: DTOKEN }, isDir);
    assert.equal(res.outcome, "failed");
    assert.equal(hasCall(spy, "switch"), false);
    assert.equal(hasCall(spy, "create"), false);
    intact();
  }
  assert.equal(remoteRef, "refs/remotes/origin/main");
  assert.equal(moves, "main");
});

test("refsUnchanged is true while both refs are where they were and false when either moved or cannot be read", async (t) => {
  const repo = remoteRepo(t);
  const { dir, other, run } = repo;
  commitFiles(dir, { "a.txt": numbered({ 1: "1-mine" }) }, "mine");
  commitFiles(other, { "r.txt": "r\n" }, "remote");
  git(other, "push", "-q", "origin", "main");
  git(dir, "fetch", "-q", "origin");
  const expected = () => ({
    local: "main",
    remote: "origin/main",
    localHash: git(dir, "rev-parse", "refs/heads/main").trim(),
    remoteHash: git(dir, "rev-parse", "refs/remotes/origin/main").trim(),
  });
  const was = expected();
  assert.equal(await refsUnchanged(run, was), true);
  assert.equal(await refsUnchanged(run, { ...was, localHash: was.remoteHash }), false);
  assert.equal(await refsUnchanged(run, { ...was, remoteHash: was.localHash }), false);
  assert.equal(await refsUnchanged(run, { ...was, local: "no-such" }), false);
  assert.equal(await refsUnchanged(brokenRun(run, (args) => args[0] === "rev-parse", { code: -1, stdout: "", stderr: "x" }), was), false);
  commitFiles(dir, { "b.txt": numbered({ 1: "1-later" }) }, "later");
  assert.equal(await refsUnchanged(run, was), false);
});

// ---- backups of discarded changes ----

const discardManually = (dir, { op = "reset", token = DTOKEN, file = "a.txt", content = numbered({ 10: "10-local" }) } = {}) => {
  change(dir, { [file]: content });
  const hash = git(dir, "stash", "create").trim();
  const ref = discardedRef(op, token);
  git(dir, "update-ref", ref, hash);
  git(dir, "reset", "-q", "--hard");
  return { ref, hash, op, token };
};

test("readBackupRefs and readDiscarded read their own namespace and report failures instead of returning nothing", async (t) => {
  const { dir, run } = applyRepo(t);
  const saved = saveManually(dir, "cherry-pick");
  const discarded = discardManually(dir, { op: "checkout" });
  assert.deepEqual(await readDiscarded(run), { ok: true, items: [{ ref: discarded.ref, hash: discarded.hash, op: "checkout", token: DTOKEN }] });
  assert.deepEqual(await readBackupRefs(run), { ok: true, items: [{ ref: saved.ref, hash: saved.hash, phase: "saved", op: "cherry-pick", token: OP_TOKEN }] });
  const broken = brokenRun(run, (args) => args[0] === "for-each-ref", { code: -1, stdout: "", stderr: "timeout" });
  for (const read of [readBackupRefs, readDiscarded]) {
    const res = await read(broken);
    assert.equal(res.ok, false);
    assert.equal(res.failed.result.code, -1);
    assert.equal("items" in res, false);
  }
});

test("restoreDiscarded puts the changes back and leaves no backup, no stash and no other ref", async (t) => {
  const repo = resetRepo(t);
  const { dir, run } = repo;
  write(dir, "a.txt", numbered({ 1: "1-two", 10: "10-local" }));
  const done = await reset(repo, repo.first, "hard");
  const backup = (await readDiscarded(run)).items[0];
  assert.equal(backup.hash, done.backup.hash);
  git(dir, "switch", "-q", "--detach", repo.third);
  const res = await restoreDiscarded(run, backup, isDir);
  assert.equal(res.outcome, "done");
  assert.equal(read(dir, "a.txt"), numbered({ 1: "1-two", 10: "10-local" }));
  assert.equal(aideaRefs(dir), "");
  assert.deepEqual(stashes(dir), []);
});

test("restoreDiscarded with a staged-only version keeps it in the stash list before the ref goes", async (t) => {
  const { dir, run } = applyRepo(t);
  change(dir, { "a.txt": numbered({ 5: "5-staged" }) });
  git(dir, "add", "a.txt");
  change(dir, { "a.txt": numbered({ 5: "5-worktree" }) });
  const hash = git(dir, "stash", "create").trim();
  git(dir, "update-ref", discardedRef("reset", DTOKEN), hash);
  git(dir, "reset", "-q", "--hard");
  const res = await restoreDiscarded(run, { ref: discardedRef("reset", DTOKEN), hash, op: "reset", token: DTOKEN }, isDir);
  assert.equal(res.outcome, "done");
  assert.equal(res.storedAs, "stash@{0}");
  assert.deepEqual(stashes(dir), [hash]);
  assert.equal(git(dir, "show", `${hash}^2:a.txt`), numbered({ 5: "5-staged" }));
  assert.equal(read(dir, "a.txt"), numbered({ 5: "5-worktree" }));
  assert.equal(aideaRefs(dir), "");
});

test("restoreDiscarded blocked by what is in the working tree goes back to discarded/, never to saved/", async (t) => {
  const { dir, run } = applyRepo(t);
  const backup = discardManually(dir);
  change(dir, { "a.txt": numbered({ 10: "10-other" }) });
  const res = await restoreDiscarded(run, backup, isDir);
  assert.equal(res.outcome, "discarded");
  assert.deepEqual(res.backup, backup);
  assert.equal(res.failed.command[0], "stash");
  assert.equal(discardedList(dir), `${backup.ref} ${backup.hash}`);
  assert.equal(applyList(dir), "");
  assert.equal(read(dir, "a.txt"), numbered({ 10: "10-other" }));
});

test("restoreDiscarded with conflicts moves the backup to restoring/", async (t) => {
  const { dir, run } = applyRepo(t);
  const backup = discardManually(dir);
  commitFiles(dir, { "a.txt": numbered({ 10: "10-committed" }) }, "committed");
  const res = await restoreDiscarded(run, backup, isDir);
  assert.equal(res.outcome, "restore-conflicts");
  assert.deepEqual(res.conflicts.map((c) => c.path), ["a.txt"]);
  assert.equal(res.backup.phase, "restoring");
  assert.equal(res.backup.ref, backupRef("restoring", "reset", DTOKEN));
  assert.equal(discardedList(dir), "");
  assert.equal(applyList(dir), `${res.backup.ref} ${backup.hash}`);
});

test("restoreDiscarded when removing the discarded/ ref fails stops before applying anything and keeps both refs", async (t) => {
  const { dir, run } = applyRepo(t);
  const backup = discardManually(dir);
  const spy = record(brokenRun(run, (args) => args[0] === "update-ref" && args[1] === "-d" && args[2].startsWith("refs/aidea/discarded/"), { code: 1, stdout: "", stderr: "fatal: simulated" }));
  const res = await restoreDiscarded(spy, backup, isDir);
  assert.equal(res.outcome, "discarded");
  assert.equal(res.failed.result.stderr, "fatal: simulated");
  assert.equal(hasCall(spy, "apply"), false);
  assert.equal(git(dir, "rev-parse", backup.ref).trim(), backup.hash);
  assert.equal(git(dir, "rev-parse", backupRef("applying", "reset", DTOKEN)).trim(), backup.hash);
  assert.equal(status(dir), "");
});

test("restoreDiscarded creates the applying/ ref only if it does not exist yet", async (t) => {
  const { dir, run } = applyRepo(t);
  const backup = discardManually(dir);
  git(dir, "update-ref", backupRef("applying", "reset", DTOKEN), headOf(dir));
  const res = await restoreDiscarded(run, backup, isDir);
  assert.equal(res.outcome, "discarded");
  assert.deepEqual(res.failed.command, ["update-ref", backupRef("applying", "reset", DTOKEN), backup.hash, ""]);
  assert.equal(git(dir, "rev-parse", backupRef("applying", "reset", DTOKEN)).trim(), headOf(dir));
  assert.equal(git(dir, "rev-parse", backup.ref).trim(), backup.hash);
  assert.equal(status(dir), "");
});

test("restoreDiscarded during a merge: not-clean, the backup is where it was", async (t) => {
  const { dir, run } = applyRepo(t);
  const backup = discardManually(dir);
  write(path.join(dir, ".git"), "MERGE_HEAD", `${headOf(dir)}\n`);
  const res = await restoreDiscarded(run, backup, isDir);
  assert.equal(res.outcome, "not-clean");
  assert.equal(discardedList(dir), `${backup.ref} ${backup.hash}`);
  assert.equal(applyList(dir), "");
});

test("a discarded/ backup is still there after a merge stops, Abort, and after Continue", async (t) => {
  const { dir, run } = applyRepo(t);
  onBranch(dir, "other", { "a.txt": numbered({ 1: "1-other" }) });
  commitFiles(dir, { "a.txt": numbered({ 1: "1-main" }) }, "main");
  const backup = discardManually(dir, { file: "b.txt", content: numbered({ 10: "10-local" }) });
  const listed = `${backup.ref} ${backup.hash}`;

  const stopped = await applyChange(run, merge("other"), isDir);
  assert.equal(stopped.outcome, "conflicts");
  assert.equal(discardedList(dir), listed);
  assert.equal((await endOp(run, "merge", "abort", isDir)).outcome, "done");
  assert.equal(discardedList(dir), listed);
  assert.equal(applyList(dir), "");

  const again = await applyChange(run, merge("other"), isDir);
  await keepSide(run, again.conflicts[0], "theirs", "op");
  assert.equal((await continueOp(run, "merge", { readFile: reader(dir), isDir })).outcome, "done");
  assert.equal(discardedList(dir), listed);
  assert.equal(applyList(dir), "");
  assert.equal(subject(dir).startsWith("Merge"), true);
});

test("deleteDiscarded removes the ref only while it still holds the same snapshot", async (t) => {
  const { dir, run } = applyRepo(t);
  const backup = discardManually(dir);
  const swapped = { ...backup, hash: headOf(dir) };
  const refused = await deleteDiscarded(run, swapped);
  assert.equal(refused.ok, false);
  assert.equal(discardedList(dir), `${backup.ref} ${backup.hash}`);
  assert.equal((await deleteDiscarded(run, backup)).ok, true);
  assert.equal(discardedList(dir), "");
});

const pairRepo = (t, { sameHash = true } = {}) => {
  const repo = applyRepo(t);
  const { dir } = repo;
  const backup = discardManually(dir);
  const applying = backupRef("applying", "reset", DTOKEN);
  git(dir, "update-ref", applying, sameHash ? backup.hash : headOf(dir));
  return { ...repo, backup, applying };
};

test("an interrupted move leaves a pair: reconcileDuplicates finishes it, settleApplying then goes back to a single discarded/ ref", async (t) => {
  const { dir, run, backup, applying } = pairRepo(t);
  const classified = classifyBackups((await readBackupRefs(run)).items, (await readDiscarded(run)).items);
  assert.equal(classified.duplicates.length, 1);
  assert.deepEqual(classified.backups, []);
  assert.deepEqual(classified.discarded, []);
  const res = await reconcileDuplicates(run, classified.duplicates);
  assert.equal(res.settled.length, 1);
  assert.deepEqual(res.conflicts, []);
  assert.equal(discardedList(dir), "");
  assert.equal(applyList(dir), `${applying} ${backup.hash}`);

  const [found] = (await readBackupRefs(run)).items;
  const settled = await settleApplying(run, found);
  assert.equal(settled.outcome, "discarded");
  assert.deepEqual(settled.backup, backup);
  assert.equal(discardedList(dir), `${backup.ref} ${backup.hash}`);
  assert.equal(applyList(dir), "");
});

test("when the discarded/ ref cannot be deleted the pair is a conflict and nothing changes", async (t) => {
  const { dir, run, backup, applying } = pairRepo(t);
  const classified = classifyBackups((await readBackupRefs(run)).items, (await readDiscarded(run)).items);
  const stuck = brokenRun(run, (args) => args[0] === "update-ref" && args[1] === "-d", { code: 1, stdout: "", stderr: "fatal: simulated" });
  const res = await reconcileDuplicates(stuck, classified.duplicates);
  assert.deepEqual(res.settled, []);
  assert.equal(res.conflicts.length, 1);
  assert.equal(discardedList(dir), `${backup.ref} ${backup.hash}`);
  assert.equal(applyList(dir), `${applying} ${backup.hash}`);
});

test("a pair read before its apply/ ref went away is a conflict: the discarded/ ref, now the only copy, stays", async (t) => {
  const { dir, run, backup, applying } = pairRepo(t);
  const classified = classifyBackups((await readBackupRefs(run)).items, (await readDiscarded(run)).items);
  assert.equal(classified.duplicates.length, 1);
  git(dir, "update-ref", "-d", applying);
  const res = await reconcileDuplicates(run, classified.duplicates);
  assert.deepEqual(res.settled, []);
  assert.equal(res.conflicts.length, 1);
  assert.equal(discardedList(dir), `${backup.ref} ${backup.hash}`);
  assert.equal(applyList(dir), "");
});

test("a pair with different hashes is a conflict for classifyBackups and both refs are left as they are", async (t) => {
  const { dir, run, backup, applying } = pairRepo(t, { sameHash: false });
  const classified = classifyBackups((await readBackupRefs(run)).items, (await readDiscarded(run)).items);
  assert.equal(classified.duplicates.length, 0);
  assert.equal(classified.backupConflicts.length, 1);
  assert.equal(discardedList(dir), `${backup.ref} ${backup.hash}`);
  assert.equal(applyList(dir), `${applying} ${headOf(dir)}`);
});

test("settleApplying moves a reset or checkout backup back to discarded/ when the tree is unchanged, keeps it when not", async (t) => {
  for (const op of ["reset", "checkout"]) {
    const { dir, run } = applyRepo(t);
    const backup = discardManually(dir, { op });
    const applying = backupRef("applying", op, DTOKEN);
    git(dir, "update-ref", applying, backup.hash);
    git(dir, "update-ref", "-d", backup.ref, backup.hash);
    const [found] = (await readBackupRefs(run)).items;
    const res = await settleApplying(run, found);
    assert.equal(res.outcome, "discarded", op);
    assert.deepEqual(res.backup, backup);
    assert.equal(discardedList(dir), `${backup.ref} ${backup.hash}`);
    assert.equal(applyList(dir), "");
    assert.equal(aideaRefs(dir).includes("saved"), false);
  }
  const { dir, run } = applyRepo(t);
  const backup = discardManually(dir);
  const applying = backupRef("applying", "reset", DTOKEN);
  git(dir, "update-ref", applying, backup.hash);
  git(dir, "update-ref", "-d", backup.ref, backup.hash);
  change(dir, { "b.txt": numbered({ 3: "3-partly" }) });
  const [found] = (await readBackupRefs(run)).items;
  const res = await settleApplying(run, found);
  assert.equal(res.outcome, "uncertain");
  assert.equal(applyList(dir), `${applying} ${backup.hash}`);
  assert.equal(discardedList(dir), "");
});

// ---- Drop Commit ----

function dropRepo(t) {
  const repo = applyRepo(t);
  const { dir } = repo;
  const c1 = commitFiles(dir, { "c1.txt": "1\n" }, "c1");
  const c2 = commitFiles(dir, { "c2.txt": "2\n" }, "c2");
  const c3 = commitFiles(dir, { "c3.txt": "3\n" }, "c3");
  return { ...repo, c1, c2, c3 };
}
const dropOf = (hash) => ({ op: "rebase", ...dropArgs([hash], hash), label: hash.slice(0, 7) });
const subjects = (dir) => git(dir, "log", "--format=%s").split("\n").filter(Boolean);

test("dropChecks passes for a commit in the middle and the old HEAD comes back", async (t) => {
  const { dir, run, c2, c3 } = dropRepo(t);
  assert.deepEqual(await dropChecks(run, { branch: "main", hashes: [c2] }, isDir), { ok: true, oldHead: c3, oldest: c2 });
  const res = await applyChange(run, dropOf(c2), isDir);
  assert.equal(res.outcome, "done");
  assert.deepEqual(subjects(dir), ["c3", "c1", "base"]);
  assert.equal(branchOf(dir), "main");
});

test("dropping the commit at HEAD works the same way", async (t) => {
  const { dir, run, c2, c3 } = dropRepo(t);
  assert.deepEqual(await dropChecks(run, { branch: "main", hashes: [c3] }, isDir), { ok: true, oldHead: c3, oldest: c3 });
  const res = await applyChange(run, dropOf(c3), isDir);
  assert.equal(res.outcome, "done");
  assert.equal(headOf(dir), c2);
});

test("a drop that stops on a conflict: Abort brings everything back", async (t) => {
  const repo = applyRepo(t);
  const { dir, run } = repo;
  const c1 = commitFiles(dir, { "a.txt": numbered({ 1: "1-c1" }) }, "c1");
  commitFiles(dir, { "a.txt": numbered({ 1: "1-c1", 2: "2-c2" }) }, "c2");
  const c3 = commitFiles(dir, { "a.txt": numbered({ 1: "1-c1", 2: "2-c2", 3: "3-c3" }) }, "c3");
  assert.equal((await dropChecks(run, { branch: "main", hashes: [c1] }, isDir)).ok, true);
  const res = await applyChange(run, dropOf(c1), isDir);
  assert.equal(res.outcome, "conflicts");
  assert.equal((await endOp(run, "rebase", "abort", isDir)).outcome, "done");
  assert.equal(headOf(dir), c3);
  assert.equal(branchOf(dir), "main");
  assert.equal(status(dir), "");
});

test("a drop blocked by a local change is redone with the changes saved and they come back", async (t) => {
  const { dir, run, c2 } = dropRepo(t);
  commitFiles(dir, { "a.txt": numbered({ 1: "1-c4" }) }, "c4");
  const c5 = commitFiles(dir, { "c5.txt": "5\n" }, "c5");
  change(dir, { "a.txt": numbered({ 1: "1-c4", 10: "10-local" }) });
  const blocked = await applyChange(run, dropOf(c2), isDir);
  assert.equal(blocked.outcome, "blocked");
  const res = await applyWithChangesSaved(run, { ...dropOf(c2), token: OP_TOKEN }, isDir);
  assert.equal(res.outcome, "done-restored");
  assert.equal(read(dir, "a.txt"), numbered({ 1: "1-c4", 10: "10-local" }));
  assert.equal(subjects(dir).includes("c2"), false);
  assert.notEqual(headOf(dir), c5);
  assert.equal(aideaRefs(dir), "");
});

test("dropChecks refuses when the branch changed, an operation is in progress, or the commit is not in the history", async (t) => {
  const { dir, run, c2 } = dropRepo(t);
  git(dir, "switch", "-q", "-c", "side", "main~2");
  const other = commitFiles(dir, { "s.txt": "s\n" }, "side");
  assert.deepEqual(await dropChecks(run, { branch: "main", hashes: [c2] }, isDir), { ok: false, reason: "moved" });
  assert.deepEqual(await dropChecks(run, { branch: "side", hashes: [c2] }, isDir), { ok: false, reason: "not-ancestor" });
  git(dir, "switch", "-q", "main");
  assert.deepEqual(await dropChecks(run, { branch: "main", hashes: [other] }, isDir), { ok: false, reason: "not-ancestor" });
  write(path.join(dir, ".git"), "MERGE_HEAD", `${c2}\n`);
  assert.deepEqual(await dropChecks(run, { branch: "main", hashes: [c2] }, isDir), { ok: false, reason: "not-clean" });
});

test("dropChecks refuses when a merge commit follows, and when a failed query leaves it unknown", async (t) => {
  const { dir, run, c1, c2 } = dropRepo(t);
  git(dir, "switch", "-q", "-c", "side", c1);
  commitFiles(dir, { "s.txt": "s\n" }, "side");
  git(dir, "switch", "-q", "main");
  git(dir, "merge", "-q", "--no-ff", "-m", "merge side", "side");
  assert.deepEqual(await dropChecks(run, { branch: "main", hashes: [c2] }, isDir), { ok: false, reason: "merges" });
  const broken = brokenRun(run, (args) => args[0] === "merge-base", { code: 128, stdout: "", stderr: "bad object" });
  const res = await dropChecks(broken, { branch: "main", hashes: [c2] }, isDir);
  assert.equal(res.ok, false);
  assert.equal(res.reason, "failed");
  assert.equal(res.failed.result.stderr, "bad object");
});

test("dropChecks refuses a commit that has meanwhile reached a protected remote branch", async (t) => {
  const repo = remoteRepo(t);
  const { dir, run } = repo;
  const mine = commitFiles(dir, { "m.txt": "m\n" }, "mine");
  assert.deepEqual(await dropChecks(run, { branch: "main", hashes: [mine] }, isDir), { ok: true, oldHead: mine, oldest: mine });
  git(dir, "push", "-q", "origin", "main");
  assert.deepEqual(await dropChecks(run, { branch: "main", hashes: [mine] }, isDir), { ok: false, reason: "protected", protectedBy: "origin/main" });
});

test("a commit that is only on an unprotected remote branch can be dropped", async (t) => {
  const repo = remoteRepo(t);
  const { dir, run } = repo;
  git(dir, "switch", "-q", "-c", "feature");
  const mine = commitFiles(dir, { "m.txt": "m\n" }, "mine");
  git(dir, "push", "-q", "origin", "feature");
  assert.deepEqual(await dropChecks(run, { branch: "feature", hashes: [mine] }, isDir), { ok: true, oldHead: mine, oldest: mine });
});

test("undoDrop restores the old HEAD and keeps unstaged changes", async (t) => {
  const { dir, run, c1, c2, c3 } = dropRepo(t);
  const checked = await dropChecks(run, { branch: "main", hashes: [c2] }, isDir);
  await applyChange(run, dropOf(c2), isDir);
  const newHead = headOf(dir);
  change(dir, { "b.txt": numbered({ 10: "10-local" }) });
  const res = await undoDrop(run, { oldHead: checked.oldHead, newHead, branch: "main", base: c1 }, isDir);
  assert.equal(res.outcome, "done");
  assert.equal(headOf(dir), c3);
  assert.equal(subjects(dir).includes("c2"), true);
  assert.equal(read(dir, "b.txt"), numbered({ 10: "10-local" }));
});

test("undoDrop after HEAD moved or the branch changed or an operation started: changed, nothing moved", async (t) => {
  const { dir, run, c1, c2, c3 } = dropRepo(t);
  await applyChange(run, dropOf(c2), isDir);
  const newHead = headOf(dir);
  const request = { oldHead: c3, newHead, branch: "main", base: c1 };

  write(path.join(dir, ".git"), "MERGE_HEAD", `${c3}\n`);
  assert.equal((await undoDrop(run, request, isDir)).outcome, "changed");
  fs.rmSync(path.join(dir, ".git", "MERGE_HEAD"));

  git(dir, "switch", "-q", "-c", "side");
  assert.equal((await undoDrop(run, request, isDir)).outcome, "changed");
  git(dir, "switch", "-q", "main");

  commitFiles(dir, { "later.txt": "l\n" }, "later");
  const moved = headOf(dir);
  assert.equal((await undoDrop(run, request, isDir)).outcome, "changed");
  assert.equal(headOf(dir), moved);
});

test("undoDrop without a base: failed, nothing checked, nothing moved", async (t) => {
  const { dir, run, c2, c3 } = dropRepo(t);
  await applyChange(run, dropOf(c2), isDir);
  const newHead = headOf(dir);
  for (const base of [undefined, null]) {
    const spy = record(run);
    const res = await undoDrop(spy, { oldHead: c3, newHead, branch: "main", base }, isDir);
    assert.equal(res.outcome, "failed");
    assert.equal(spy.calls.some((args) => ["rev-list", "for-each-ref", "reset", "diff"].includes(args.find((a) => !a.startsWith("-") && !a.includes("=")))), false);
    assert.equal(headOf(dir), newHead);
  }
});

test("undoDrop with a change that exists only in the index: staged, and the index is as it was", async (t) => {
  const { dir, run, c1, c2, c3 } = dropRepo(t);
  await applyChange(run, dropOf(c2), isDir);
  const newHead = headOf(dir);
  change(dir, { "b.txt": numbered({ 5: "5-staged" }) });
  git(dir, "add", "b.txt");
  const cached = git(dir, "diff", "--cached");
  const res = await undoDrop(run, { oldHead: c3, newHead, branch: "main", base: c1 }, isDir);
  assert.equal(res.outcome, "staged");
  assert.equal(headOf(dir), newHead);
  assert.equal(git(dir, "diff", "--cached"), cached);
});

test("undoDrop turns submodule recursion off", async (t) => {
  const { dir, run, c1, c2, c3 } = dropRepo(t);
  await applyChange(run, dropOf(c2), isDir);
  const spy = record(run);
  await undoDrop(spy, { oldHead: c3, newHead: headOf(dir), branch: "main", base: c1 }, isDir);
  assert.deepEqual(spy.calls.find((args) => args.includes("--keep")).slice(0, 3), ["-c", "submodule.recurse=false", "reset"]);
});

const dropMany = (hashes, oldest, label = `${hashes.length} commits`) => ({ op: "rebase", ...dropArgs(hashes, oldest), label });
const rebaseDirGone = (dir) => !fs.existsSync(path.join(dir, ".git", "rebase-merge"));

test("dropping two commits that are not next to each other leaves the rest in order", async (t) => {
  const { dir, run, c1, c3 } = dropRepo(t);
  commitFiles(dir, { "c4.txt": "4\n" }, "c4");
  const checked = await dropChecks(run, { branch: "main", hashes: [c3, c1] }, isDir);
  assert.equal(checked.ok, true);
  assert.equal(checked.oldest, c1);
  const res = await applyChange(run, dropMany([c3, c1], checked.oldest), isDir);
  assert.equal(res.outcome, "done");
  assert.deepEqual(subjects(dir), ["c4", "c2", "base"]);
  assert.equal(branchOf(dir), "main");
  assert.equal(rebaseDirGone(dir), true);
});

test("dropping every commit up to HEAD ends on the parent of the oldest", async (t) => {
  const { dir, run, c1, c2, c3 } = dropRepo(t);
  const base = git(dir, "rev-parse", `${c1}^`).trim();
  const res = await applyChange(run, dropMany([c3, c2, c1], c1), isDir);
  assert.equal(res.outcome, "done");
  assert.equal(headOf(dir), base);
  assert.equal(branchOf(dir), "main");
});

test("a multi-commit drop that stops on a conflict has the panel's controls and finishes with Continue", async (t) => {
  const { dir, run } = applyRepo(t);
  const c1 = commitFiles(dir, { "a.txt": numbered({ 1: "1-c1" }) }, "c1");
  commitFiles(dir, { "a.txt": numbered({ 1: "1-c1", 2: "2-c2" }) }, "c2");
  const c3 = commitFiles(dir, { "x.txt": "x\n" }, "c3");
  const res = await applyChange(run, dropMany([c3, c1], c1), isDir);
  assert.equal(res.outcome, "conflicts");
  assert.equal(rebaseProgress(rebaseFiles(dir), []).controls, true);
  write(dir, "a.txt", numbered({ 2: "2-c2" }));
  const done = await continueOp(run, "rebase", { readFile: reader(dir), isDir });
  assert.equal(done.outcome, "done");
  assert.deepEqual(subjects(dir), ["c2", "base"]);
  assert.equal(read(dir, "a.txt"), numbered({ 2: "2-c2" }));
  assert.equal(branchOf(dir), "main");
});

const hostileRebaseConfig = (dir) => {
  git(dir, "config", "core.commentChar", ";");
  git(dir, "config", "rebase.abbreviateCommands", "true");
  git(dir, "config", "rebase.autoSquash", "true");
  git(dir, "config", "rebase.updateRefs", "true");
  git(dir, "config", "rebase.missingCommitsCheck", "error");
  git(dir, "config", "sequence.editor", "false");
  git(dir, "config", "rebase.rebaseMerges", "true");
  git(dir, "config", "rebase.instructionFormat", "%s%nexec printf RAN > marker");
};

test("a drop with every interfering rebase setting turned on drops exactly the chosen commits and runs no exec", async (t) => {
  const { dir, run, c2, c3 } = dropRepo(t);
  commitFiles(dir, { "c1.txt": "1b\n" }, "fixup! c1");
  const c5 = commitFiles(dir, { "c5.txt": "5\n" }, "c5");
  git(dir, "branch", "other", c3);
  hostileRebaseConfig(dir);
  const res = await applyChange(run, dropMany([c5, c2], c2), isDir);
  assert.equal(res.outcome, "done");
  assert.deepEqual(subjects(dir), ["fixup! c1", "c3", "c1", "base"]);
  assert.equal(exists(dir, "marker"), false);
  assert.equal(git(dir, "rev-parse", "other").trim(), c3);
  assert.equal(rebaseDirGone(dir), true);
});

test("the same hostile settings on the saved-changes retry: done, changes back, no exec", async (t) => {
  const { dir, run, c2 } = dropRepo(t);
  commitFiles(dir, { "a.txt": numbered({ 1: "1-c4" }) }, "c4");
  hostileRebaseConfig(dir);
  change(dir, { "a.txt": numbered({ 1: "1-c4", 10: "10-local" }) });
  const blocked = await applyChange(run, dropMany([c2], c2, c2.slice(0, 7)), isDir);
  assert.equal(blocked.outcome, "blocked");
  const res = await applyWithChangesSaved(run, { ...dropMany([c2], c2, c2.slice(0, 7)), token: OP_TOKEN }, isDir);
  assert.equal(res.outcome, "done-restored");
  assert.deepEqual(subjects(dir), ["c4", "c3", "c1", "base"]);
  assert.equal(read(dir, "a.txt"), numbered({ 1: "1-c4", 10: "10-local" }));
  assert.equal(exists(dir, "marker"), false);
  assert.equal(aideaRefs(dir), "");
});

function emptyAfterRepo(t) {
  const repo = applyRepo(t);
  const { dir } = repo;
  const a = commitFiles(dir, { "x.txt": "x\n" }, "A");
  const b = commitFiles(dir, { "x.txt": null }, "B");
  const c = commitFiles(dir, { "x.txt": "x\n" }, "C");
  git(dir, "commit", "-q", "--allow-empty", "-m", "E");
  const d = commitFiles(dir, { "y.txt": "y\n" }, "D");
  return { ...repo, a, b, c, d };
}

test("a commit that becomes empty after a single drop is skipped; one that was empty from the start stays", async (t) => {
  const { dir, run, b } = emptyAfterRepo(t);
  const res = await applyChange(run, dropOf(b), isDir);
  assert.equal(res.outcome, "done");
  assert.deepEqual(subjects(dir), ["D", "E", "A", "base"]);
  assert.equal(rebaseDirGone(dir), true);
});

test("a commit that becomes empty after a multi-commit drop is skipped as well", async (t) => {
  const { dir, run, b, d } = emptyAfterRepo(t);
  const res = await applyChange(run, dropMany([d, b], b), isDir);
  assert.equal(res.outcome, "done");
  assert.deepEqual(subjects(dir), ["E", "A", "base"]);
  assert.equal(rebaseDirGone(dir), true);
});

test("a drop whose hashes are not all in the todo list changes nothing", async (t) => {
  const { dir, run, c2 } = dropRepo(t);
  const side = onBranch(dir, "side", { "s.txt": "s\n" });
  const head = headOf(dir);
  const res = await applyChange(run, dropMany([c2, side], c2), isDir);
  assert.equal(res.outcome, "failed");
  assert.equal(headOf(dir), head);
  assert.equal(branchOf(dir), "main");
  assert.equal(status(dir), "");
  assert.equal(rebaseDirGone(dir), true);
});

test("with rebase.updateRefs=true a single drop leaves other branches where they were", async (t) => {
  const { dir, run, c1, c2 } = dropRepo(t);
  git(dir, "branch", "keep", c2);
  git(dir, "config", "rebase.updateRefs", "true");
  const res = await applyChange(run, dropOf(c1), isDir);
  assert.equal(res.outcome, "done");
  assert.equal(git(dir, "rev-parse", "keep").trim(), c2);
  assert.deepEqual(subjects(dir), ["c3", "c2", "base"]);
});

test("undoDrop after a multi-commit drop brings every dropped commit back", async (t) => {
  const { dir, run, c1, c3 } = dropRepo(t);
  const base = git(dir, "rev-parse", `${c1}^`).trim();
  const c4 = commitFiles(dir, { "c4.txt": "4\n" }, "c4");
  const checked = await dropChecks(run, { branch: "main", hashes: [c3, c1] }, isDir);
  await applyChange(run, dropMany([c3, c1], checked.oldest), isDir);
  const res = await undoDrop(run, { oldHead: checked.oldHead, newHead: headOf(dir), branch: "main", base }, isDir);
  assert.equal(res.outcome, "done");
  assert.equal(headOf(dir), c4);
  assert.deepEqual(subjects(dir), ["c4", "c3", "c2", "c1", "base"]);
});

test("undoDrop after the rewritten commits reached a protected remote branch: pushed, nothing moved", async (t) => {
  const { dir, run } = remoteRepo(t);
  const m1 = commitFiles(dir, { "m1.txt": "1\n" }, "m1");
  const m2 = commitFiles(dir, { "m2.txt": "2\n" }, "m2");
  const m3 = commitFiles(dir, { "m3.txt": "3\n" }, "m3");
  await applyChange(run, dropOf(m2), isDir);
  const newHead = headOf(dir);
  git(dir, "push", "-q", "origin", "main");
  const res = await undoDrop(run, { oldHead: m3, newHead, branch: "main", base: m1 }, isDir);
  assert.equal(res.outcome, "pushed");
  assert.equal(res.protectedBy, "origin/main");
  assert.equal(headOf(dir), newHead);
});

test("undoDrop after dropping only HEAD and pushing has nothing rewritten to protect and goes back", async (t) => {
  const { dir, run } = remoteRepo(t);
  commitFiles(dir, { "m1.txt": "1\n" }, "m1");
  const m2 = commitFiles(dir, { "m2.txt": "2\n" }, "m2");
  const m3 = commitFiles(dir, { "m3.txt": "3\n" }, "m3");
  await applyChange(run, dropOf(m3), isDir);
  git(dir, "push", "-q", "origin", "main");
  const res = await undoDrop(run, { oldHead: m3, newHead: m2, branch: "main", base: m2 }, isDir);
  assert.equal(res.outcome, "done");
  assert.equal(headOf(dir), m3);
});

// ---- remote branch checkout when the local branch has commits of its own ----

function divergedRepo(t) {
  const repo = remoteRepo(t);
  const { dir, other, run } = repo;
  const mine = commitFiles(dir, { "mine.txt": "m\n" }, "mine");
  commitFiles(other, { "theirs.txt": "t\n" }, "theirs");
  git(other, "push", "-q", "origin", "main");
  git(dir, "fetch", "-q", "origin");
  git(dir, "branch", "side", "main~1");
  git(dir, "switch", "-q", "side");
  return { ...repo, mine, remoteHash: git(dir, "rev-parse", "refs/remotes/origin/main").trim(), run };
}

test("Rebase onto Remote started from another branch ends on the local branch with the commits on top", async (t) => {
  const { dir, run, remoteHash } = divergedRepo(t);
  const res = await applyChange(run, { op: "rebase", args: rebaseOntoArgs(remoteHash, "main"), label: "origin/main" }, isDir);
  assert.equal(res.outcome, "done");
  assert.equal(branchOf(dir), "main");
  assert.deepEqual(subjects(dir).slice(0, 3), ["mine", "theirs", "base"]);
});

test("Rebase onto Remote that stops on a conflict: Abort is on the local branch and it is back at its commit", async (t) => {
  const repo = remoteRepo(t);
  const { dir, other, run } = repo;
  const mine = commitFiles(dir, { "a.txt": numbered({ 1: "1-mine" }) }, "mine");
  commitFiles(other, { "a.txt": numbered({ 1: "1-theirs" }) }, "theirs");
  git(other, "push", "-q", "origin", "main");
  git(dir, "fetch", "-q", "origin");
  git(dir, "branch", "side", "main~1");
  git(dir, "switch", "-q", "side");
  const remoteHash = git(dir, "rev-parse", "refs/remotes/origin/main").trim();
  const stopped = await applyChange(run, { op: "rebase", args: rebaseOntoArgs(remoteHash, "main"), label: "origin/main" }, isDir);
  assert.equal(stopped.outcome, "conflicts");
  assert.equal((await endOp(run, "rebase", "abort", isDir)).outcome, "done");
  assert.equal(branchOf(dir), "main");
  assert.equal(headOf(dir), mine);
});

test("Rebase onto Remote redone with the changes saved: after Abort they are put back on the local branch", async (t) => {
  const repo = remoteRepo(t);
  const { dir, other, run } = repo;
  const mine = commitFiles(dir, { "a.txt": numbered({ 1: "1-mine" }) }, "mine");
  commitFiles(other, { "a.txt": numbered({ 1: "1-theirs" }) }, "theirs");
  git(other, "push", "-q", "origin", "main");
  git(dir, "fetch", "-q", "origin");
  git(dir, "branch", "side", "main~1");
  git(dir, "switch", "-q", "side");
  change(dir, { "b.txt": numbered({ 10: "10-local" }) });
  const remoteHash = git(dir, "rev-parse", "refs/remotes/origin/main").trim();
  const request = { op: "rebase", args: rebaseOntoArgs(remoteHash, "main"), label: "origin/main", token: OP_TOKEN };
  const waiting = await applyWithChangesSaved(run, request, isDir);
  assert.equal(waiting.outcome, "waiting");
  assert.equal((await endOp(run, "rebase", "abort", isDir)).outcome, "done");
  const restored = await restoreChanges(run, waiting.backup, isDir);
  assert.equal(restored.outcome, "done");
  assert.equal(branchOf(dir), "main");
  assert.equal(headOf(dir), mine);
  assert.equal(read(dir, "b.txt"), numbered({ 10: "10-local" }));
});

test("Drop Local Commits run as a plan: the local branch is at the remote commit and the upstream settings did not move", async (t) => {
  const cases = {
    "tracks another remote branch": (dir, other) => {
      git(other, "switch", "-q", "-c", "elsewhere");
      git(other, "push", "-q", "origin", "elsewhere");
      git(dir, "fetch", "-q", "origin");
      git(dir, "branch", "--set-upstream-to=origin/elsewhere", "main");
    },
    "has no upstream": (dir) => git(dir, "branch", "--unset-upstream", "main"),
    "autoSetupMerge is false": (dir) => {
      git(dir, "branch", "--unset-upstream", "main");
      git(dir, "config", "branch.autoSetupMerge", "false");
    },
  };
  for (const [name, prepare] of Object.entries(cases)) {
    const repo = divergedRepo(t);
    const { dir, other, run, mine, remoteHash } = repo;
    prepare(dir, other);
    const keys = ["branch.main.remote", "branch.main.merge"];
    const was = keys.map((key) => configOf(dir, key));
    const plan = dropLocalPlan({ local: "main", remote: "origin/main", remoteRef: "refs/remotes/origin/main", localHash: mine, remoteHash });
    const res = await runPlan(run, plan);
    assert.equal(res.ok, true, name);
    assert.equal(git(dir, "rev-parse", "refs/heads/main").trim(), remoteHash, name);
    assert.equal(branchOf(dir), "main", name);
    assert.deepEqual(keys.map((key) => configOf(dir, key)), was, name);
  }
});

test("Drop Local Commits when the local branch is the current one", async (t) => {
  const repo = divergedRepo(t);
  const { dir, run, mine, remoteHash } = repo;
  git(dir, "switch", "-q", "main");
  const res = await runPlan(run, dropLocalPlan({ local: "main", remote: "origin/main", remoteRef: "refs/remotes/origin/main", localHash: mine, remoteHash }));
  assert.equal(res.ok, true);
  assert.equal(headOf(dir), remoteHash);
  assert.equal(branchOf(dir), "main");
});

// ---- Edit Commit Message, Squash Commits and their Undo ----

// makeRun passes the identity as -c arguments, which a git started by sh does not get, so sh carries it as variables.
const IDENTITY = { GIT_AUTHOR_NAME: "t", GIT_AUTHOR_EMAIL: "t@t", GIT_COMMITTER_NAME: "t", GIT_COMMITTER_EMAIL: "t@t" };
const makeSh = (cwd) => (args) => new Promise((resolve) => {
  execFile("sh", args, { cwd, env: { ...ENV, ...IDENTITY } }, (err, stdout, stderr) => {
    if (!err) return resolve({ code: 0, stdout, stderr });
    resolve({ code: typeof err.code === "number" ? err.code : -1, stdout: stdout ?? "", stderr: stderr || String(err.message) });
  });
});
const ioOf = (dir, extra = {}) => ({ isDir, sh: makeSh(dir), write: (p, text) => fs.writeFileSync(p, text), ...extra });
const RTOKEN = "tok4";

const commitObject = (dir, hash) => parseCommitObject(git(dir, "cat-file", "commit", hash));
const firstParents = (dir, ref = "HEAD") => git(dir, "rev-list", "--first-parent", ref).split("\n").filter(Boolean);
const gitDirOf = (dir) => git(dir, "rev-parse", "--absolute-git-dir").trim();
const leftovers = (dir) => fs.readdirSync(gitDirOf(dir)).filter((name) => name.startsWith("aidea-rewritten-"));
const noteOf = (dir, hash) => {
  try {
    return execFileSync("git", ["notes", "show", hash], { cwd: dir, env: ENV, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] });
  } catch {
    return null;
  }
};
const lastReflog = (dir, ref) => git(dir, "reflog", "-1", "--format=%gs", ref).trim();
const gitBytes = (dir, ...args) => execFileSync("git", args, { cwd: dir, env: ENV });

const commitAs = (dir, files, message, { name, email = "x@x", date }) => {
  change(dir, files);
  git(dir, "add", "-A");
  execFileSync("git", [...IDENT, "commit", "-q", "-m", message], {
    cwd: dir,
    env: { ...ENV, GIT_AUTHOR_NAME: name, GIT_AUTHOR_EMAIL: email, GIT_AUTHOR_DATE: date },
  });
  return headOf(dir);
};

// Objects that git's own commands would never write, made the way another tool might.
const craftCommit = (dir, { parent, author = "Ann <a@a> 1700000000 +0000", extra = "", message, tree = `${parent}^{tree}` }) => {
  const treeHash = git(dir, "rev-parse", tree).trim();
  const head = Buffer.from(`tree ${treeHash}\nparent ${parent}\nauthor `, "utf8");
  const who = Buffer.isBuffer(author) ? author : Buffer.from(author, "utf8");
  const rest = Buffer.isBuffer(message) ? message : Buffer.from(message, "utf8");
  const body = Buffer.concat([head, who, Buffer.from(`\ncommitter t <t@t> 1700000000 +0000\n${extra}\n`, "utf8"), rest]);
  return execFileSync("git", ["hash-object", "-t", "commit", "-w", "--stdin"], { cwd: dir, env: ENV, input: body, encoding: "utf8" }).trim();
};
const onTop = (dir, spec) => {
  const hash = craftCommit(dir, { parent: headOf(dir), ...spec });
  git(dir, "update-ref", "refs/heads/main", hash);
  git(dir, "reset", "-q", "--hard");
  return hash;
};

function rewriteRepo(t) {
  const repo = applyRepo(t);
  const { dir } = repo;
  const root = headOf(dir);
  const c1 = commitAs(dir, { "c1.txt": "1\n" }, "c1", { name: "Ann", date: "@1700000000 +0100" });
  const c2 = commitAs(dir, { "c2.txt": "2\n" }, "c2\n\nbody of c2", { name: "Bob", date: "@1700000100 -0500" });
  const c3 = commitAs(dir, { "c3.txt": "3\n" }, "c3", { name: "Cy", date: "@1700000200 +0000" });
  return { ...repo, root, c1, c2, c3, base: path.dirname(dir) };
}

const reword = (run, dir, { hash, head = headOf(dir), message = "c2 new\n\nnew body\n", branch = "main" }, io = ioOf(dir)) => (
  rewordCommit(run, { branch, head, hash, message, token: RTOKEN }, io)
);

const installHook = (hooksDir, name, body) => {
  fs.mkdirSync(hooksDir, { recursive: true });
  const file = path.join(hooksDir, name);
  fs.writeFileSync(file, `#!/bin/sh\n${body}`);
  fs.chmodSync(file, 0o755);
  return file;
};
const recordingHook = (hooksDir, out, exit = 0) => installHook(
  hooksDir,
  "post-rewrite",
  `printf '%s\\n' "$@" > "${out}/hook-args"\ncat > "${out}/hook-stdin"\nexit ${exit}\n`,
);
const hookRan = (out) => fs.existsSync(path.join(out, "hook-args"));

const updateRefAs = (run, { execute = false, code = -1, after = null, rereadFails = false }) => {
  let reached = false;
  const wrapped = async (args, opts) => {
    if (args[0] === "update-ref" && args.includes("-m")) {
      reached = true;
      if (execute) await run(args, opts);
      if (after) await after();
      return { code, stdout: "", stderr: "fatal: timed out" };
    }
    if (reached && rereadFails && args[0] === "rev-parse" && args.includes("--quiet")) return { code: -1, stdout: "", stderr: "timed out" };
    return run(args, opts);
  };
  return wrapped;
};

// ---- editChecks ----

test("editChecks passes a commit in the middle with the commits after it as the chain", async (t) => {
  const { run, c1, c2, c3 } = rewriteRepo(t);
  assert.deepEqual(
    await editChecks(run, { branch: "main", head: c3, hashes: [c2], kind: "reword" }, isDir),
    { ok: true, oldHead: c3, oldest: c2, newest: c2, chain: [c3] },
  );
  assert.deepEqual(
    await editChecks(run, { branch: "main", head: c3, hashes: [c3, c2], kind: "squash" }, isDir),
    { ok: true, oldHead: c3, oldest: c2, newest: c3, chain: [] },
  );
  assert.deepEqual(
    await editChecks(run, { branch: "main", head: c3, hashes: [c2, c1], kind: "squash" }, isDir),
    { ok: true, oldHead: c3, oldest: c1, newest: c2, chain: [c3] },
  );
});

test("editChecks: a HEAD that moved, a missing HEAD, another branch or a detached HEAD are changed", async (t) => {
  const { dir, run, c2, c3 } = rewriteRepo(t);
  const req = (fields) => ({ branch: "main", head: c3, hashes: [c2], kind: "reword", ...fields });
  assert.deepEqual(await editChecks(run, req({ head: null }), isDir), { ok: false, reason: "changed" });
  assert.deepEqual(await editChecks(run, req({ head: c2 }), isDir), { ok: false, reason: "changed" });
  assert.deepEqual(await editChecks(run, req({ branch: "other" }), isDir), { ok: false, reason: "changed" });
  git(dir, "switch", "-q", "--detach", c3);
  assert.deepEqual(await editChecks(run, req({}), isDir), { ok: false, reason: "changed" });
  assert.deepEqual(await editChecks(run, req({ kind: "squash", hashes: [c3, c2] }), isDir), { ok: false, reason: "changed" });
});

test("editChecks for a drop compares only the branch name and calls a different branch moved", async (t) => {
  const { dir, run, c1, c2 } = rewriteRepo(t);
  const c4 = commitFiles(dir, { "c4.txt": "4\n" }, "c4");
  assert.deepEqual(await editChecks(run, { branch: "main", hashes: [c2, c1], kind: "drop" }, isDir), { ok: true, oldHead: c4, oldest: c1 });
  git(dir, "switch", "-q", "-c", "side");
  assert.deepEqual(await editChecks(run, { branch: "main", hashes: [c2], kind: "drop" }, isDir), { ok: false, reason: "moved" });
});

test("editChecks: an operation in progress is not-clean and a failed read is failed", async (t) => {
  const { dir, run, c2, c3 } = rewriteRepo(t);
  const req = { branch: "main", head: c3, hashes: [c2], kind: "reword" };
  const broken = brokenRun(run, (args) => args[0] === "rev-list" && args.includes("--parents"), { code: 128, stdout: "", stderr: "bad object" });
  const res = await editChecks(broken, req, isDir);
  assert.equal(res.reason, "failed");
  assert.equal(res.failed.result.stderr, "bad object");
  write(path.join(dir, ".git"), "MERGE_HEAD", `${c2}\n`);
  assert.deepEqual(await editChecks(run, req, isDir), { ok: false, reason: "not-clean" });
});

test("editChecks: commits outside the history are not-ancestor, for one commit and for several", async (t) => {
  const { dir, run, c2, c3 } = rewriteRepo(t);
  const side = onBranch(dir, "side", { "s.txt": "s\n" });
  assert.deepEqual(await editChecks(run, { branch: "main", head: c3, hashes: [side], kind: "reword" }, isDir), { ok: false, reason: "not-ancestor" });
  assert.deepEqual(await editChecks(run, { branch: "main", head: c3, hashes: [side, c2], kind: "drop" }, isDir), { ok: false, reason: "not-ancestor" });
});

test("editChecks: merges after the oldest commit or a selection off one line are merges", async (t) => {
  const { dir, run, c1, c2 } = rewriteRepo(t);
  git(dir, "switch", "-q", "-c", "side", c1);
  const side = commitFiles(dir, { "s.txt": "s\n" }, "side");
  git(dir, "switch", "-q", "main");
  git(dir, "merge", "-q", "--no-ff", "-m", "merge side", "side");
  const head = headOf(dir);
  assert.deepEqual(await editChecks(run, { branch: "main", head, hashes: [c2], kind: "reword" }, isDir), { ok: false, reason: "merges" });
  assert.deepEqual(await editChecks(run, { branch: "main", head, hashes: [c2], kind: "drop" }, isDir), { ok: false, reason: "merges" });
  assert.deepEqual(await editChecks(run, { branch: "main", head, hashes: [side, c2], kind: "drop" }, isDir), { ok: false, reason: "merges" });
});

test("editChecks: a merge commit is merge-commit unless it is HEAD and only its message changes", async (t) => {
  const { dir, run, c1 } = rewriteRepo(t);
  git(dir, "switch", "-q", "-c", "side", c1);
  commitFiles(dir, { "s.txt": "s\n" }, "side");
  git(dir, "switch", "-q", "main");
  git(dir, "merge", "-q", "--no-ff", "-m", "merge side", "side");
  const merge = headOf(dir);
  assert.deepEqual(
    await editChecks(run, { branch: "main", head: merge, hashes: [merge], kind: "reword" }, isDir),
    { ok: true, oldHead: merge, oldest: merge, newest: merge, chain: [] },
  );
  const after = commitFiles(dir, { "z.txt": "z\n" }, "after");
  assert.deepEqual(
    await editChecks(run, { branch: "main", head: after, hashes: [merge], kind: "reword" }, isDir),
    { ok: false, reason: "merge-commit", hash: merge, parents: 2 },
  );
  assert.deepEqual(
    await editChecks(run, { branch: "main", head: after, hashes: [after, merge], kind: "squash" }, isDir),
    { ok: false, reason: "merge-commit", hash: merge, parents: 2 },
  );
  assert.deepEqual(
    await editChecks(run, { branch: "main", head: after, hashes: [merge], kind: "drop" }, isDir),
    { ok: false, reason: "merge-commit", hash: merge, parents: 2 },
  );
});

test("editChecks: the first commit is root for squash and drop but can have its message edited", async (t) => {
  const { run, root, c1, c2, c3 } = rewriteRepo(t);
  assert.deepEqual(
    await editChecks(run, { branch: "main", head: c3, hashes: [root], kind: "reword" }, isDir),
    { ok: true, oldHead: c3, oldest: root, newest: root, chain: [c1, c2, c3] },
  );
  assert.deepEqual(await editChecks(run, { branch: "main", head: c3, hashes: [c1, root], kind: "squash" }, isDir), { ok: false, reason: "root", hash: root, parents: 0 });
  assert.deepEqual(await editChecks(run, { branch: "main", hashes: [root], kind: "drop" }, isDir), { ok: false, reason: "root", hash: root, parents: 0 });
});

test("editChecks: commits that are not adjacent cannot be squashed but can be dropped", async (t) => {
  const { run, c1, c3 } = rewriteRepo(t);
  assert.deepEqual(await editChecks(run, { branch: "main", head: c3, hashes: [c3, c1], kind: "squash" }, isDir), { ok: false, reason: "not-adjacent" });
  assert.deepEqual(await editChecks(run, { branch: "main", hashes: [c3, c1], kind: "drop" }, isDir), { ok: true, oldHead: c3, oldest: c1 });
});

test("editChecks: the oldest commit on a protected remote branch is protected", async (t) => {
  const { dir, run } = remoteRepo(t);
  const m1 = commitFiles(dir, { "m1.txt": "1\n" }, "m1");
  const m2 = commitFiles(dir, { "m2.txt": "2\n" }, "m2");
  git(dir, "push", "-q", "origin", `${m1}:refs/heads/main`);
  assert.deepEqual(
    await editChecks(run, { branch: "main", head: m2, hashes: [m2, m1], kind: "squash" }, isDir),
    { ok: false, reason: "protected", protectedBy: "origin/main" },
  );
  assert.deepEqual(
    await editChecks(run, { branch: "main", head: m2, hashes: [m1], kind: "reword" }, isDir),
    { ok: false, reason: "protected", protectedBy: "origin/main" },
  );
  assert.equal((await editChecks(run, { branch: "main", head: m2, hashes: [m2], kind: "reword" }, isDir)).ok, true);
});

// ---- rewordCommit ----

test("rewordCommit on a commit in the middle: new message, the commits after it keep tree, author and message", async (t) => {
  const { dir, run, c1, c2, c3 } = rewriteRepo(t);
  const res = await reword(run, dir, { hash: c2 });
  const [n3, n2, n1] = firstParents(dir);
  assert.deepEqual(res, { outcome: "done", oldHead: c3, newHead: n3, base: c1, notes: null, hook: null, updateRef: null });
  assert.equal(n1, c1);
  const [o2, x2, o3, x3] = [c2, n2, c3, n3].map((h) => commitObject(dir, h));
  assert.equal(x2.message, "c2 new\n\nnew body\n");
  assert.deepEqual([x2.tree, x2.parents, x2.authorLine], [o2.tree, o2.parents, o2.authorLine]);
  assert.deepEqual([x3.tree, x3.authorLine, x3.message], [o3.tree, o3.authorLine, o3.message]);
  assert.deepEqual(x3.parents, [n2]);
  assert.equal(branchOf(dir), "main");
  assert.equal(lastReflog(dir, "main"), "agita: Edit Commit Message");
  assert.deepEqual(leftovers(dir), []);
});

test("rewordCommit on HEAD replaces only HEAD", async (t) => {
  const { dir, run, c2, c3 } = rewriteRepo(t);
  const res = await reword(run, dir, { hash: c3, message: "c3 new" });
  assert.equal(res.outcome, "done");
  assert.equal(res.base, c2);
  const x3 = commitObject(dir, headOf(dir));
  assert.deepEqual(x3.parents, [c2]);
  assert.equal(x3.message, "c3 new\n");
  assert.equal(x3.authorLine, commitObject(dir, c3).authorLine);
});

test("rewordCommit on the first commit rewrites the whole history and its base is null", async (t) => {
  const { dir, run, root, c3 } = rewriteRepo(t);
  const res = await reword(run, dir, { hash: root, message: "first\n" });
  assert.equal(res.outcome, "done");
  assert.equal(res.base, null);
  const list = firstParents(dir);
  assert.equal(list.length, 4);
  const newRoot = commitObject(dir, list[3]);
  assert.deepEqual(newRoot.parents, []);
  assert.equal(newRoot.message, "first\n");
  assert.equal(commitObject(dir, list[0]).tree, commitObject(dir, c3).tree);
});

test("rewordCommit on a merge commit at HEAD keeps both parents", async (t) => {
  const { dir, run, c1 } = rewriteRepo(t);
  git(dir, "switch", "-q", "-c", "side", c1);
  commitFiles(dir, { "s.txt": "s\n" }, "side");
  git(dir, "switch", "-q", "main");
  git(dir, "merge", "-q", "--no-ff", "-m", "merge side", "side");
  const merge = headOf(dir);
  const res = await reword(run, dir, { hash: merge, message: "merged\n" });
  assert.equal(res.outcome, "done");
  const [before, after] = [merge, headOf(dir)].map((h) => commitObject(dir, h));
  assert.deepEqual(after.parents, before.parents);
  assert.equal(after.tree, before.tree);
  assert.equal(after.message, "merged\n");
  assert.equal(res.base, before.parents[0]);
});

test("rewordCommit leaves unstaged, staged, index-only and untracked changes byte for byte", async (t) => {
  const { dir, run, c2 } = rewriteRepo(t);
  change(dir, { "a.txt": numbered({ 1: "staged" }) });
  git(dir, "add", "a.txt");
  change(dir, { "a.txt": numbered({ 1: "staged", 2: "unstaged" }), "only.txt": "only in index\n" });
  git(dir, "add", "only.txt");
  fs.rmSync(path.join(dir, "only.txt"));
  change(dir, { "b.txt": numbered({ 9: "unstaged" }), "new.txt": "untracked\n" });
  const take = () => ({
    diff: gitBytes(dir, "diff"),
    cached: gitBytes(dir, "diff", "--cached"),
    status: gitBytes(dir, "status", "--porcelain=v1", "-z", "--untracked-files=all"),
    files: ["a.txt", "b.txt", "new.txt"].map((name) => fs.readFileSync(path.join(dir, name))),
  });
  const was = take();
  assert.equal((await reword(run, dir, { hash: c2 })).outcome, "done");
  const now = take();
  assert.ok(was.diff.equals(now.diff));
  assert.ok(was.cached.equals(now.cached));
  assert.ok(was.status.equals(now.status));
  was.files.forEach((buffer, i) => assert.ok(buffer.equals(now.files[i])));
});

test("rewordCommit after HEAD moved since the window opened: changed, nothing moved, no hook", async (t) => {
  const { dir, run, c2, c3, base } = rewriteRepo(t);
  recordingHook(path.join(dir, ".git", "hooks"), base);
  const c4 = commitFiles(dir, { "c4.txt": "4\n" }, "c4");
  assert.deepEqual(await reword(run, dir, { hash: c2, head: c3 }), { outcome: "refused", reason: "changed" });
  assert.equal(headOf(dir), c4);
  assert.equal(hookRan(base), false);
});

test("rewordCommit refuses an empty message and one longer than 256 KB", async (t) => {
  const { dir, run, c2, c3 } = rewriteRepo(t);
  assert.deepEqual(await reword(run, dir, { hash: c2, message: " \n\t\n" }), { outcome: "refused", reason: "empty" });
  assert.deepEqual(
    await reword(run, dir, { hash: c2, message: `${"x".repeat(256 * 1024)}\n` }),
    { outcome: "refused", reason: "blocked", text: "The message is longer than 256 KB." },
  );
  assert.equal(headOf(dir), c3);
});

test("rewordCommit when the branch moves between the recheck and update-ref: uncertain, three hashes, nothing after", async (t) => {
  const { dir, run, c2, c3, base } = rewriteRepo(t);
  recordingHook(path.join(dir, ".git", "hooks"), base);
  git(dir, "config", "notes.rewriteRef", "refs/notes/commits");
  git(dir, "notes", "add", "-m", "note on c2", c2);
  let inserted = null;
  const racing = before(run, (args) => args[0] === "update-ref" && args.includes("-m"), async () => {
    inserted = commitFiles(dir, { "i.txt": "i\n" }, "inserted");
  });
  const res = await reword(racing, dir, { hash: c2, head: c3 });
  assert.equal(res.outcome, "uncertain");
  assert.equal(res.oldHead, c3);
  assert.equal(res.current, inserted);
  assert.notEqual(res.newHead, c3);
  assert.equal(res.failed.command[0], "update-ref");
  assert.equal(headOf(dir), inserted);
  assert.equal(hookRan(base), false);
  assert.equal(noteOf(dir, commitObject(dir, res.newHead).parents[0]), null);
  assert.deepEqual(leftovers(dir), []);
});

test("rewordCommit when a branch on the same commit is checked out after the chain is built: changed, both branches stay", async (t) => {
  const { dir, run, c2, c3 } = rewriteRepo(t);
  const racing = before(run, (args) => args.includes("--absolute-git-dir"), async () => git(dir, "switch", "-q", "-c", "other"));
  assert.deepEqual(await reword(racing, dir, { hash: c2, head: c3 }), { outcome: "refused", reason: "changed" });
  assert.equal(git(dir, "rev-parse", "main").trim(), c3);
  assert.equal(git(dir, "rev-parse", "other").trim(), c3);
  assert.deepEqual(leftovers(dir), []);
});

test("rewordCommit when a merge starts after the chain is built: changed", async (t) => {
  const { dir, run, c2, c3 } = rewriteRepo(t);
  const racing = before(run, (args) => args.includes("--absolute-git-dir"), async () => write(path.join(dir, ".git"), "MERGE_HEAD", `${c2}\n`));
  assert.deepEqual(await reword(racing, dir, { hash: c2, head: c3 }), { outcome: "refused", reason: "changed" });
  assert.equal(headOf(dir), c3);
});

test("rewordCommit: update-ref reports -1 without moving the branch: failed, nothing moved", async (t) => {
  const { dir, run, c2, c3 } = rewriteRepo(t);
  const res = await reword(updateRefAs(run, {}), dir, { hash: c2 });
  assert.equal(res.outcome, "failed");
  assert.equal(res.failed.command[0], "update-ref");
  assert.equal(headOf(dir), c3);
  assert.deepEqual(leftovers(dir), []);
});

test("rewordCommit: update-ref moved the branch but reported -1: done, with what git said", async (t) => {
  const { dir, run, c2, c3 } = rewriteRepo(t);
  const res = await reword(updateRefAs(run, { execute: true }), dir, { hash: c2 });
  assert.equal(res.outcome, "done");
  assert.equal(res.oldHead, c3);
  assert.equal(res.newHead, headOf(dir));
  assert.equal(res.updateRef.command[0], "update-ref");
  assert.equal(res.updateRef.result.stderr, "fatal: timed out");
});

test("rewordCommit: update-ref reported -1 and the branch cannot be read back: uncertain with no current", async (t) => {
  const { dir, run, c2, c3 } = rewriteRepo(t);
  const res = await reword(updateRefAs(run, { rereadFails: true }), dir, { hash: c2 });
  assert.equal(res.outcome, "uncertain");
  assert.equal(res.current, null);
  assert.equal(res.oldHead, c3);
  assert.equal(res.failed.command[0], "update-ref");
  assert.equal(res.rereadFailed.result.stderr, "timed out");
  assert.equal(headOf(dir), c3);
});

test("rewordCommit: update-ref moved the branch, something moved it on, exit 1: uncertain, not changed", async (t) => {
  const { dir, run, c2, base } = rewriteRepo(t);
  recordingHook(path.join(dir, ".git", "hooks"), base);
  let third = null;
  const wrapped = updateRefAs(run, {
    execute: true,
    code: 1,
    after: async () => {
      third = commitFiles(dir, { "t.txt": "t\n" }, "third");
    },
  });
  const res = await reword(wrapped, dir, { hash: c2 });
  assert.equal(res.outcome, "uncertain");
  assert.equal(res.current, third);
  assert.equal(headOf(dir), third);
  assert.equal(hookRan(base), false);
});

test("rewordCommit that comes out as the same commit and update-ref reports -1 is failed, not done", async (t) => {
  const { dir, run, c3 } = rewriteRepo(t);
  const date = git(dir, "log", "-1", "--format=%cd", "--date=raw", c3).trim();
  const made = [];
  const sameDate = async (args, opts = {}) => {
    if (args[0] !== "commit-tree") return run(args, opts);
    const r = await run(args, { ...opts, env: [...(opts.env ?? []), `GIT_COMMITTER_DATE=@${date}`] });
    made.push(r.stdout.trim());
    return r;
  };
  const res = await reword(updateRefAs(sameDate, {}), dir, { hash: c3, message: "c3\n" });
  assert.deepEqual(made, [c3]);
  assert.equal(res.outcome, "failed");
  assert.equal(headOf(dir), c3);
});

test("rewordCommit with a reference-transaction hook that moves the branch on and kills update-ref: uncertain", async (t) => {
  const { dir, run, c2, c3, base } = rewriteRepo(t);
  recordingHook(path.join(dir, ".git", "hooks"), base);
  git(dir, "config", "notes.rewriteRef", "refs/notes/commits");
  git(dir, "notes", "add", "-m", "note on c2", c2);
  const thirdFile = path.join(base, "third");
  const armed = before(run, (args) => args[0] === "update-ref" && args.includes("-m"), async () => {
    installHook(path.join(dir, ".git", "hooks"), "reference-transaction", [
      '[ "$1" = committed ] || exit 0',
      'rm -f "$0"',
      "new=$(git rev-parse refs/heads/main)",
      'third=$(git commit-tree "$new^{tree}" -p "$new" -m third)',
      'git update-ref refs/heads/main "$third"',
      `printf %s "$third" > "${thirdFile}"`,
      'kill -TERM "$PPID"',
      "",
    ].join("\n"));
  });
  const res = await reword(armed, dir, { hash: c2, head: c3 });
  const third = fs.readFileSync(thirdFile, "utf8");
  assert.equal(res.outcome, "uncertain");
  assert.equal(res.current, third);
  assert.equal(headOf(dir), third);
  assert.deepEqual(commitObject(dir, third).parents, [res.newHead]);
  assert.equal(hookRan(base), false);
  assert.equal(noteOf(dir, commitObject(dir, res.newHead).parents[0]), null);
  assert.deepEqual(leftovers(dir), []);
});

test("rewordCommit refuses a commit followed by a merge and one on a protected remote branch", async (t) => {
  const { dir, run, c1, c2 } = rewriteRepo(t);
  git(dir, "switch", "-q", "-c", "side", c1);
  commitFiles(dir, { "s.txt": "s\n" }, "side");
  git(dir, "switch", "-q", "main");
  git(dir, "merge", "-q", "--no-ff", "-m", "merge side", "side");
  assert.deepEqual(await reword(run, dir, { hash: c2 }), { outcome: "refused", reason: "merges" });

  const remote = remoteRepo(t);
  const m1 = commitFiles(remote.dir, { "m1.txt": "1\n" }, "m1");
  git(remote.dir, "push", "-q", "origin", "main");
  assert.deepEqual(await reword(remote.run, remote.dir, { hash: m1 }), { outcome: "refused", reason: "protected", protectedBy: "origin/main" });
});

test("rewordCommit refuses an encoding header, a Latin-1 author, a message without a final newline or over 256 KB", async (t) => {
  const cases = [
    [{ extra: "encoding ISO-8859-1\n", message: "m\n" }, (h) => `Commit ${h.slice(0, 7)} has headers this panel cannot copy (encoding).`],
    [{ author: Buffer.from("Andr\xe9 <a@a> 1700000000 +0000", "latin1"), message: "m\n" }, (h) => `The author of commit ${h.slice(0, 7)} is not UTF-8 text.`],
    [{ message: "no newline" }, (h) => `The message of commit ${h.slice(0, 7)} does not end with a newline.`],
    [{ message: `${"y".repeat(256 * 1024)}\n` }, (h) => `The message of commit ${h.slice(0, 7)} is longer than 256 KB.`],
  ];
  for (const [spec, text] of cases) {
    const { dir, run, c2 } = rewriteRepo(t);
    const odd = onTop(dir, spec);
    assert.deepEqual(await reword(run, dir, { hash: c2 }), { outcome: "refused", reason: "blocked", text: text(odd) });
    assert.equal(headOf(dir), odd);
  }
});

test("rewordCommit stops when an author name with spaces around it would not be copied exactly", async (t) => {
  const { dir, run, c2 } = rewriteRepo(t);
  const odd = onTop(dir, { author: " Ann  <a@a> 1700000000 +0000", message: "m\n" });
  const res = await reword(run, dir, { hash: c2 });
  assert.equal(res.outcome, "failed");
  assert.equal(res.text, "A rewritten commit did not come out as expected. Nothing was changed.");
  assert.equal(res.commit, odd);
  assert.equal(headOf(dir), odd);
  assert.deepEqual(leftovers(dir), []);
});

test("rewordCommit redoes a message with CRLF line ends exactly", async (t) => {
  const { dir, run, c2 } = rewriteRepo(t);
  onTop(dir, { message: "crlf\r\nline\r\n" });
  assert.equal((await reword(run, dir, { hash: c2 })).outcome, "done");
  assert.equal(commitObject(dir, headOf(dir)).message, "crlf\r\nline\r\n");
});

test("rewordCommit with commit.gpgSign signs every new commit, and a failing signer moves nothing", async (t) => {
  const { dir, run, c2, c3, base } = rewriteRepo(t);
  const good = installHook(base, "gpg-good", "cat > /dev/null\nprintf '\\n[GNUPG:] SIG_CREATED D 1 8 00 0 X\\n' >&2\nprintf -- '-----BEGIN PGP SIGNATURE-----\\nZmFrZQ==\\n-----END PGP SIGNATURE-----\\n'\n");
  const bad = installHook(base, "gpg-bad", "cat > /dev/null\necho 'signing failed' >&2\nexit 1\n");
  git(dir, "config", "commit.gpgSign", "true");

  git(dir, "config", "gpg.program", bad);
  const refused = await reword(run, dir, { hash: c2 });
  assert.equal(refused.outcome, "failed");
  assert.equal(refused.failed.command[0], "commit-tree");
  assert.equal(headOf(dir), c3);

  git(dir, "config", "gpg.program", good);
  const spy = record(run);
  assert.equal((await reword(spy, dir, { hash: c2 })).outcome, "done");
  const trees = spy.calls.filter((args) => args[0] === "commit-tree");
  assert.equal(trees.length, 2);
  assert.ok(trees.every((args) => args.includes("-S")));
  assert.ok(commitObject(dir, headOf(dir)).headers.some((h) => h.name === "gpgsig"));
});

test("rewordCommit without commit.gpgSign does not sign", async (t) => {
  const { dir, run, c2 } = rewriteRepo(t);
  const spy = record(run);
  assert.equal((await reword(spy, dir, { hash: c2 })).outcome, "done");
  assert.ok(spy.calls.filter((args) => args[0] === "commit-tree").every((args) => !args.includes("-S")));
});

test("rewordCommit refuses when i18n.commitEncoding is not UTF-8", async (t) => {
  const { dir, run, c2, c3 } = rewriteRepo(t);
  git(dir, "config", "i18n.commitEncoding", "ISO-8859-1");
  assert.deepEqual(
    await reword(run, dir, { hash: c2 }),
    { outcome: "refused", reason: "blocked", text: "i18n.commitEncoding is ISO-8859-1; only UTF-8 is supported here." },
  );
  git(dir, "config", "i18n.commitEncoding", "utf8");
  assert.equal((await reword(run, dir, { hash: c2 })).outcome, "done");
  assert.notEqual(headOf(dir), c3);
});

test("rewordCommit when commit-tree fails half way: failed, branch unchanged", async (t) => {
  const { dir, run, c2, c3 } = rewriteRepo(t);
  let count = 0;
  const flaky = async (args, opts) => {
    if (args[0] === "commit-tree" && ++count === 2) return { code: 128, stdout: "", stderr: "fatal: disk full" };
    return run(args, opts);
  };
  const res = await reword(flaky, dir, { hash: c2 });
  assert.equal(res.outcome, "failed");
  assert.equal(res.failed.result.stderr, "fatal: disk full");
  assert.equal(headOf(dir), c3);
});

// ---- squashCommits ----

function squashRepo(t) {
  const repo = rewriteRepo(t);
  const c4 = commitAs(repo.dir, { "c4.txt": "4\n", "c2.txt": "2b\n" }, "c4", { name: "Di", date: "@1700000300 +0200" });
  return { ...repo, c4 };
}

const squash = (run, dir, { hashes, head = headOf(dir), message = "squashed\n" }, io = ioOf(dir)) => (
  squashCommits(run, { branch: "main", head, hashes, message, token: RTOKEN }, io)
);

test("squashCommits on two adjacent commits below HEAD: newest tree, oldest author and parent, later commits redone", async (t) => {
  const { dir, run, c1, c2, c3, c4 } = squashRepo(t);
  const res = await squash(run, dir, { hashes: [c3, c2] });
  const [n4, sq, n1] = firstParents(dir);
  assert.deepEqual(res, { outcome: "done", oldHead: c4, newHead: n4, base: c1, notes: null, hook: null, updateRef: null });
  assert.equal(n1, c1);
  const made = commitObject(dir, sq);
  assert.equal(made.tree, commitObject(dir, c3).tree);
  assert.deepEqual(made.parents, [c1]);
  assert.equal(made.authorLine, commitObject(dir, c2).authorLine);
  assert.equal(made.message, "squashed\n");
  const [o4, x4] = [c4, n4].map((h) => commitObject(dir, h));
  assert.deepEqual([x4.tree, x4.authorLine, x4.message], [o4.tree, o4.authorLine, o4.message]);
  assert.equal(lastReflog(dir, "main"), "agita: Squash Commits");
});

test("squashCommits on three adjacent commits up to HEAD leaves one commit with HEAD's tree", async (t) => {
  const { dir, run, c1, c2, c3, c4 } = squashRepo(t);
  const res = await squash(run, dir, { hashes: [c4, c3, c2] });
  assert.equal(res.outcome, "done");
  const made = commitObject(dir, headOf(dir));
  assert.equal(made.tree, commitObject(dir, c4).tree);
  assert.deepEqual(made.parents, [c1]);
  assert.equal(made.authorLine, commitObject(dir, c2).authorLine);
  assert.deepEqual(firstParents(dir).slice(1, 2), [c1]);
});

test("the default squash message goes through squashCommits with one blank line between the messages", async (t) => {
  const { dir, run, c2, c3 } = squashRepo(t);
  const message = squashMessage([c3, c2].map((h) => commitObject(dir, h).message));
  assert.equal(message, "c3\n\n\nc2\n\nbody of c2");
  assert.equal((await squash(run, dir, { hashes: [c3, c2], message })).outcome, "done");
  assert.equal(commitObject(dir, firstParents(dir)[1]).message, "c3\n\nc2\n\nbody of c2\n");
});

test("squashCommits refuses commits that are not adjacent, the first commit and a merge commit", async (t) => {
  const { dir, run, root, c1, c2, c4 } = squashRepo(t);
  assert.deepEqual(await squash(run, dir, { hashes: [c4, c2] }), { outcome: "refused", reason: "not-adjacent" });
  assert.deepEqual(await squash(run, dir, { hashes: [c1, root] }), { outcome: "refused", reason: "root", hash: root, parents: 0 });
  git(dir, "switch", "-q", "-c", "side", c1);
  commitFiles(dir, { "s.txt": "s\n" }, "side");
  git(dir, "switch", "-q", "main");
  git(dir, "merge", "-q", "--no-ff", "-m", "merge side", "side");
  const merge = headOf(dir);
  const after = commitFiles(dir, { "z.txt": "z\n" }, "after");
  assert.deepEqual(await squash(run, dir, { hashes: [after, merge] }), { outcome: "refused", reason: "merge-commit", hash: merge, parents: 2 });
  assert.equal(headOf(dir), after);
});

test("squashCommits leaves staged and unstaged changes as they were", async (t) => {
  const { dir, run, c2, c3 } = squashRepo(t);
  change(dir, { "a.txt": numbered({ 1: "staged" }) });
  git(dir, "add", "a.txt");
  change(dir, { "a.txt": numbered({ 1: "staged", 2: "unstaged" }), "new.txt": "untracked\n" });
  const was = [gitBytes(dir, "diff"), gitBytes(dir, "diff", "--cached"), gitBytes(dir, "status", "--porcelain=v1", "-z")];
  assert.equal((await squash(run, dir, { hashes: [c3, c2] })).outcome, "done");
  const now = [gitBytes(dir, "diff"), gitBytes(dir, "diff", "--cached"), gitBytes(dir, "status", "--porcelain=v1", "-z")];
  was.forEach((buffer, i) => assert.ok(buffer.equals(now[i])));
});

// ---- notes and the post-rewrite hook ----

test("the post-rewrite hook gets rebase and exactly the rewrite map after an edited message", async (t) => {
  const { dir, run, c2, c3, base } = rewriteRepo(t);
  recordingHook(path.join(dir, ".git", "hooks"), base);
  const res = await reword(run, dir, { hash: c2 });
  assert.equal(res.outcome, "done");
  assert.equal(res.hook, null);
  const [n3, n2] = firstParents(dir);
  assert.equal(read(base, "hook-args"), "rebase\n");
  assert.equal(read(base, "hook-stdin"), rewriteMap([c2], n2, [[c3, n3]]));
  assert.deepEqual(leftovers(dir), []);
});

test("the post-rewrite hook after a squash maps every squashed commit, oldest first, then the commits after", async (t) => {
  const { dir, run, c2, c3, c4, base } = squashRepo(t);
  recordingHook(path.join(dir, ".git", "hooks"), base);
  assert.equal((await squash(run, dir, { hashes: [c3, c2] })).outcome, "done");
  const [n4, sq] = firstParents(dir);
  assert.equal(read(base, "hook-stdin"), rewriteMap([c2, c3], sq, [[c4, n4]]));
  assert.equal(read(base, "hook-args"), "rebase\n");
});

test("the post-rewrite hook in core.hooksPath runs as well", async (t) => {
  const { dir, run, c2, base } = rewriteRepo(t);
  const hooks = path.join(base, "hooks");
  recordingHook(hooks, base);
  git(dir, "config", "core.hooksPath", hooks);
  assert.equal((await reword(run, dir, { hash: c2 })).outcome, "done");
  assert.equal(read(base, "hook-args"), "rebase\n");
});

test("a failing post-rewrite hook does not undo the rewrite and is reported with the result", async (t) => {
  const { dir, run, c2, c3, base } = rewriteRepo(t);
  recordingHook(path.join(dir, ".git", "hooks"), base, 1);
  const res = await reword(run, dir, { hash: c2 });
  assert.equal(res.outcome, "done");
  assert.equal(res.hook.result.code, 1);
  assert.equal(res.hook.command[0], "hook");
  assert.equal(res.oldHead, c3);
  assert.equal(headOf(dir), res.newHead);
});

test("notes follow the rewritten commits when notes.rewriteRef is set, and stay untouched when it is not", async (t) => {
  const { dir, run, c2, c3 } = rewriteRepo(t);
  git(dir, "notes", "add", "-m", "note on c2", c2);
  git(dir, "notes", "add", "-m", "note on c3", c3);
  const notesBefore = git(dir, "rev-parse", "refs/notes/commits").trim();
  assert.equal((await reword(run, dir, { hash: c2 })).outcome, "done");
  assert.equal(git(dir, "rev-parse", "refs/notes/commits").trim(), notesBefore);

  const again = rewriteRepo(t);
  git(again.dir, "config", "notes.rewriteRef", "refs/notes/commits");
  git(again.dir, "notes", "add", "-m", "note on c2", again.c2);
  git(again.dir, "notes", "add", "-m", "note on c3", again.c3);
  const res = await reword(again.run, again.dir, { hash: again.c2 });
  assert.equal(res.notes, null);
  const [n3, n2] = firstParents(again.dir);
  assert.equal(git(again.dir, "notes", "show", n2), "note on c2\n");
  assert.equal(git(again.dir, "notes", "show", n3), "note on c3\n");
});

test("notes after a squash follow onto the squashed commit", async (t) => {
  const { dir, run, c2, c3 } = squashRepo(t);
  git(dir, "config", "notes.rewriteRef", "refs/notes/commits");
  git(dir, "notes", "add", "-m", "note on c2", c2);
  assert.equal((await squash(run, dir, { hashes: [c3, c2] })).outcome, "done");
  assert.equal(git(dir, "notes", "show", firstParents(dir)[1]), "note on c2\n");
});

test("a failed notes copy is reported, the hook still runs", async (t) => {
  const { dir, run, c2, base } = rewriteRepo(t);
  recordingHook(path.join(dir, ".git", "hooks"), base);
  const sh = makeSh(dir);
  const failingNotes = async (args) => (args[1]?.includes("notes copy") ? { code: 1, stdout: "", stderr: "notes broke" } : sh(args));
  const res = await reword(run, dir, { hash: c2 }, ioOf(dir, { sh: failingNotes }));
  assert.equal(res.outcome, "done");
  assert.equal(res.notes.result.stderr, "notes broke");
  assert.equal(res.notes.command[0], "sh");
  assert.equal(hookRan(base), true);
});

test("the rewrite map is written next to the repository's git files and removed after success, refusal and failure", async (t) => {
  const { dir, run, c2, c3 } = rewriteRepo(t);
  const written = [];
  const io = ioOf(dir, { write: (p, text) => { written.push([p, text]); fs.writeFileSync(p, text); } });
  const racing = before(run, (args) => args.includes("--absolute-git-dir"), async () => commitFiles(dir, { "r.txt": "r\n" }, "race"));
  assert.equal((await reword(racing, dir, { hash: c2, head: c3 }, io)).reason, "changed");
  assert.equal((await reword(updateRefAs(run, {}), dir, { hash: c2 }, io)).outcome, "failed");
  assert.equal((await reword(run, dir, { hash: c2 }, io)).outcome, "done");
  assert.equal(written.length, 3);
  assert.ok(written.every(([p]) => p === path.join(gitDirOf(dir), `aidea-rewritten-${RTOKEN}`)));
  assert.deepEqual(leftovers(dir), []);
});

test("a rewrite map that cannot be written fails before anything moves", async (t) => {
  const { dir, run, c2, c3 } = rewriteRepo(t);
  const io = ioOf(dir, { write: () => { throw new Error("read-only file system"); } });
  const res = await reword(run, dir, { hash: c2 }, io);
  assert.equal(res.outcome, "failed");
  assert.equal(res.text, "Could not write the list of rewritten commits: read-only file system");
  assert.equal(headOf(dir), c3);
});

test("in a linked worktree the rewrite map goes to the worktree's own git folder", async (t) => {
  const { dir, base } = rewriteRepo(t);
  const wt = path.join(base, "wt");
  git(dir, "worktree", "add", "-q", "-b", "wtb", wt);
  const w1 = commitFiles(wt, { "w1.txt": "1\n" }, "w1");
  commitFiles(wt, { "w2.txt": "2\n" }, "w2");
  const written = [];
  const io = ioOf(wt, { write: (p, text) => { written.push(p); fs.writeFileSync(p, text); } });
  const res = await rewordCommit(makeRun(wt), { branch: "wtb", head: headOf(wt), hash: w1, message: "w1 new\n", token: RTOKEN }, io);
  assert.equal(res.outcome, "done");
  assert.equal(written[0], path.join(gitDirOf(wt), `aidea-rewritten-${RTOKEN}`));
  assert.match(written[0], /worktrees/);
  assert.equal(commitObject(wt, firstParents(wt)[1]).message, "w1 new\n");
  assert.deepEqual(leftovers(wt), []);
});

test("the post-rewrite hook does not run when the rewrite is refused or fails", async (t) => {
  const { dir, run, c2, c3, base } = rewriteRepo(t);
  recordingHook(path.join(dir, ".git", "hooks"), base);
  assert.equal((await reword(run, dir, { hash: c2, head: c2 })).reason, "changed");
  assert.equal((await reword(updateRefAs(run, {}), dir, { hash: c2 })).outcome, "failed");
  assert.equal(hookRan(base), false);
  assert.equal(headOf(dir), c3);
});

const oldGit = (run) => async (args, opts) => (args[0] === "version" ? { code: 0, stdout: "git version 2.39.5\n", stderr: "" } : run(args, opts));

test("with git older than 2.40 an executable post-rewrite hook refuses the rewrite before anything moves", async (t) => {
  const { dir, run, c2, c3, base } = rewriteRepo(t);
  recordingHook(path.join(dir, ".git", "hooks"), base);
  const written = [];
  const io = ioOf(dir, { write: (p) => written.push(p) });
  assert.deepEqual(
    await reword(oldGit(run), dir, { hash: c2 }, io),
    { outcome: "refused", reason: "blocked", text: "This repository has a post-rewrite hook; running it here needs git 2.40 or later (found 2.39.5)." },
  );
  assert.equal(headOf(dir), c3);
  assert.equal(hookRan(base), false);
  assert.deepEqual(written, []);
});

test("with git older than 2.40 a hook that is not executable, or none at all, lets the rewrite go ahead without it", async (t) => {
  const { dir, run, c2, base } = rewriteRepo(t);
  const hook = recordingHook(path.join(dir, ".git", "hooks"), base);
  fs.chmodSync(hook, 0o644);
  git(dir, "config", "notes.rewriteRef", "refs/notes/commits");
  git(dir, "notes", "add", "-m", "note on c2", c2);
  const res = await reword(oldGit(run), dir, { hash: c2 });
  assert.equal(res.outcome, "done");
  assert.equal(res.hook, null);
  assert.equal(hookRan(base), false);
  assert.equal(git(dir, "notes", "show", firstParents(dir)[1]), "note on c2\n");

  const again = rewriteRepo(t);
  assert.equal((await reword(oldGit(again.run), again.dir, { hash: again.c2 })).outcome, "done");
});

test("with git older than 2.40 a hook check that cannot answer fails without touching anything", async (t) => {
  const { dir, run, c2, c3, base } = rewriteRepo(t);
  recordingHook(path.join(dir, ".git", "hooks"), base);
  const sh = makeSh(dir);
  const checkAs = (code) => async (args) => (args[1]?.includes("test -x") ? { code, stdout: "", stderr: "sh: broken" } : sh(args));
  for (const code of [-1, 127]) {
    const written = [];
    const res = await reword(oldGit(run), dir, { hash: c2 }, ioOf(dir, { sh: checkAs(code), write: (p) => written.push(p) }));
    assert.equal(res.outcome, "failed");
    assert.equal(res.failed.result.code, code);
    assert.equal(res.failed.command[0], "sh");
    assert.deepEqual(written, []);
    assert.equal(headOf(dir), c3);
  }
  const noPath = brokenRun(oldGit(run), (args) => args.includes("hooks/post-rewrite"), { code: 128, stdout: "", stderr: "no git path" });
  const res = await reword(noPath, dir, { hash: c2 });
  assert.equal(res.outcome, "failed");
  assert.equal(res.failed.result.stderr, "no git path");
  assert.equal(headOf(dir), c3);
  assert.equal(hookRan(base), false);

  const done = await reword(oldGit(run), dir, { hash: c2 }, ioOf(dir, { sh: checkAs(1) }));
  assert.equal(done.outcome, "done");
  assert.equal(hookRan(base), false);
});

test("a failed git version read fails the rewrite before anything moves", async (t) => {
  const { dir, run, c2, c3 } = rewriteRepo(t);
  const broken = brokenRun(run, (args) => args[0] === "version", { code: -1, stdout: "", stderr: "spawn failed" });
  const res = await reword(broken, dir, { hash: c2 });
  assert.equal(res.outcome, "failed");
  assert.equal(res.failed.result.stderr, "spawn failed");
  assert.equal(headOf(dir), c3);
});

// ---- undoRewrite ----

const undoOf = (res, branch = "main") => ({ branch, oldHead: res.oldHead, newHead: res.newHead, base: res.base });

test("undoRewrite puts the branch back, keeps staged changes and runs no hook", async (t) => {
  const { dir, run, c2, c3, base } = rewriteRepo(t);
  const res = await reword(run, dir, { hash: c2 });
  recordingHook(path.join(dir, ".git", "hooks"), base);
  change(dir, { "a.txt": numbered({ 1: "staged" }) });
  git(dir, "add", "a.txt");
  fs.rmSync(path.join(dir, "a.txt"));
  const cached = gitBytes(dir, "diff", "--cached");
  assert.deepEqual(await undoRewrite(run, undoOf(res), isDir), { outcome: "done" });
  assert.equal(headOf(dir), c3);
  assert.equal(branchOf(dir), "main");
  assert.ok(gitBytes(dir, "diff", "--cached").equals(cached));
  assert.equal(lastReflog(dir, "main"), "agita: Undo");
  assert.equal(hookRan(base), false);
});

test("undoRewrite after HEAD moved or with an operation in progress: changed, nothing moved", async (t) => {
  const { dir, run, c2 } = rewriteRepo(t);
  const res = await reword(run, dir, { hash: c2 });
  write(path.join(dir, ".git"), "MERGE_HEAD", `${c2}\n`);
  assert.deepEqual(await undoRewrite(run, undoOf(res), isDir), { outcome: "changed" });
  fs.rmSync(path.join(dir, ".git", "MERGE_HEAD"));
  const later = commitFiles(dir, { "l.txt": "l\n" }, "later");
  assert.deepEqual(await undoRewrite(run, undoOf(res), isDir), { outcome: "changed" });
  assert.equal(headOf(dir), later);
});

test("undoRewrite after the rewritten commits were pushed to a protected branch: pushed", async (t) => {
  const { dir, run } = remoteRepo(t);
  const m1 = commitFiles(dir, { "m1.txt": "1\n" }, "m1");
  commitFiles(dir, { "m2.txt": "2\n" }, "m2");
  const res = await reword(run, dir, { hash: m1, message: "m1 new\n" });
  assert.equal(res.outcome, "done");
  git(dir, "push", "-q", "origin", "main");
  assert.deepEqual(await undoRewrite(run, undoOf(res), isDir), { outcome: "pushed", protectedBy: "origin/main" });
  assert.equal(headOf(dir), res.newHead);
});

test("undoRewrite after a push to a branch that is not protected goes back", async (t) => {
  const { dir, run } = remoteRepo(t);
  const m1 = commitFiles(dir, { "m1.txt": "1\n" }, "m1");
  const m2 = commitFiles(dir, { "m2.txt": "2\n" }, "m2");
  const res = await reword(run, dir, { hash: m1, message: "m1 new\n" });
  git(dir, "push", "-q", "origin", "main:feature");
  assert.deepEqual(await undoRewrite(run, undoOf(res), isDir), { outcome: "done" });
  assert.equal(headOf(dir), m2);
});

test("undoRewrite when update-ref reports -1: failed if the branch stayed, done if it moved, uncertain if unreadable", async (t) => {
  const { dir, run, c2, c3 } = rewriteRepo(t);
  const res = await reword(run, dir, { hash: c2 });
  const stayed = await undoRewrite(updateRefAs(run, {}), undoOf(res), isDir);
  assert.equal(stayed.outcome, "failed");
  assert.equal(stayed.failed.command[0], "update-ref");
  assert.equal(headOf(dir), res.newHead);

  const unreadable = await undoRewrite(updateRefAs(run, { rereadFails: true }), undoOf(res), isDir);
  assert.equal(unreadable.outcome, "uncertain");
  assert.equal(unreadable.current, null);
  assert.equal(headOf(dir), res.newHead);

  assert.equal((await undoRewrite(updateRefAs(run, { execute: true }), undoOf(res), isDir)).outcome, "done");
  assert.equal(headOf(dir), c3);
});

test("undoRewrite when the branch is moved on after update-ref and it exits non-zero: uncertain, not changed", async (t) => {
  const { dir, run, c2 } = rewriteRepo(t);
  const res = await reword(run, dir, { hash: c2 });
  let third = null;
  const wrapped = updateRefAs(run, {
    execute: true,
    code: 1,
    after: async () => {
      third = commitFiles(dir, { "t.txt": "t\n" }, "third");
    },
  });
  const undone = await undoRewrite(wrapped, undoOf(res), isDir);
  assert.equal(undone.outcome, "uncertain");
  assert.equal(undone.current, third);
  assert.equal(headOf(dir), third);
});

test("undoRewrite after a squash puts the squashed commits back", async (t) => {
  const { dir, run, c2, c3, c4 } = squashRepo(t);
  const res = await squash(run, dir, { hashes: [c3, c2] });
  assert.deepEqual(await undoRewrite(run, undoOf(res), isDir), { outcome: "done" });
  assert.equal(headOf(dir), c4);
});

// ---- cleanMessage against git stripspace ----

test("cleanMessage gives the same text as git stripspace", (t) => {
  const { dir } = applyRepo(t);
  const inputs = [
    "a\n", "a", "  a  \n\n\n b\t\n\n", "\n\nfirst\r\n\r\nsecond \t\r\n\n\n", "# kept\n\nx\n",
    "x\v\n", "x\f \n", "", "\n\n", "a\n\n\n\nb\n", "a\rb\n", "x\r", "c3\n\n\nc2\n\nbody", "  lead\n\ttab\n",
  ];
  for (const input of inputs) {
    const expected = execFileSync("git", ["stripspace"], { cwd: dir, env: ENV, input, encoding: "utf8" });
    assert.equal(cleanMessage(input), expected, JSON.stringify(input));
  }
});

// ---- deleting, restoring and renaming branches ----

const caseInsensitiveFs = (() => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "aidea-case-"));
  try {
    fs.writeFileSync(path.join(dir, "a"), "");
    return fs.existsSync(path.join(dir, "A"));
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
})();

function branchRepo(t) {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), "aidea-branch-"));
  t.after(() => fs.rmSync(base, { recursive: true, force: true }));
  const dir = path.join(base, "work");
  const bare = path.join(base, "remote.git");
  git(base, "init", "-q", "--bare", bare);
  git(base, "init", "-q", "-b", "main", dir);
  write(dir, "a.txt", "base\n");
  commitAll(dir, "base");
  git(dir, "remote", "add", "origin", bare);
  return { base, dir, run: makeRun(dir), main: tipOf(dir, "HEAD") };
}

const tipOf = (dir, ref) => git(dir, "rev-parse", "--verify", "-q", `${ref}^{commit}`).trim();
const resolves = (dir, ref) => {
  try {
    git(dir, "rev-parse", "--verify", "-q", ref);
    return true;
  } catch {
    return false;
  }
};
const heads = (dir) => git(dir, "for-each-ref", "--format=%(refname)", "refs/heads/")
  .split("\n")
  .filter(Boolean)
  .map((ref) => ref.slice("refs/heads/".length));
const headsWithTips = (dir) => git(dir, "for-each-ref", "--format=%(refname) %(objectname)", "refs/heads/");
const ownHead = (dir) => {
  try {
    return git(dir, "symbolic-ref", "-q", "HEAD").trim().replace(/^refs\/heads\//, "");
  } catch {
    return null;
  }
};
// Commits that share their parent's tree: reachability is all these flows look at, and nothing needs a checkout.
const commitAfter = (dir, parent, subject) => git(dir, "commit-tree", `${parent}^{tree}`, "-p", parent, "-m", subject).trim();
const configAll = (dir, key, ...scope) => {
  try {
    return git(dir, "config", ...scope, "--null", "--get-all", key).split("\0").slice(0, -1);
  } catch (error) {
    if (error.status === 1) return [];
    throw error;
  }
};
const setUpstream = (dir, name, remote, merges) => {
  git(dir, "config", "--add", `branch.${name}.remote`, remote);
  for (const merge of merges) git(dir, "config", "--add", `branch.${name}.merge`, merge);
};
const NO_SETTINGS = { remote: [], merge: [] };
const branchCalls = (calls, flag) => calls.filter((args) => args[0] === "branch" && (flag === undefined || args[1] === flag));
const isHeadsList = (args) => args[0] === "for-each-ref" && args.includes("refs/heads/");

// Like `git worktree add <path> <other spelling>` on a case-insensitive file system; elsewhere only HEAD is pointed there.
function otherSpellingWorktree(dir, wt, spelling) {
  if (caseInsensitiveFs) {
    git(dir, "worktree", "add", "-q", wt, spelling);
  } else {
    git(dir, "worktree", "add", "-q", "--detach", wt);
    git(wt, "symbolic-ref", "HEAD", `refs/heads/${spelling}`);
  }
}

function unbornWorktree(dir, wt, branch) {
  git(dir, "worktree", "add", "-q", "--detach", wt);
  git(wt, "switch", "-q", "--orphan", branch);
}

const firstCommitWorks = (wt) => {
  write(wt, "first.txt", "first\n");
  git(wt, "add", "first.txt");
  git(wt, "commit", "-q", "-m", "first");
  return resolves(wt, "HEAD");
};

const conflictedMerge = (dir) => {
  git(dir, "switch", "-q", "-c", "side");
  write(dir, "a.txt", "side\n");
  commitAll(dir, "side");
  git(dir, "switch", "-q", "main");
  write(dir, "a.txt", "main\n");
  commitAll(dir, "main change");
  try {
    git(dir, "merge", "-q", "side");
  } catch {
    // the conflict is the point
  }
  assert.ok(resolves(dir, "MERGE_HEAD"));
};

const lockedDuring = (run, dir, match) => async (args, opts) => {
  if (!match(args)) return run(args, opts);
  const lock = path.join(dir, ".git", "config.lock");
  fs.writeFileSync(lock, "");
  try {
    return await run(args, opts);
  } finally {
    fs.rmSync(lock, { force: true });
  }
};

const TIMED_OUT = { code: -1, stdout: "", stderr: "timed out" };

const BRANCH_FLOWS = {
  deleteBranch: (run, dir, { name, hash }) => deleteBranch(run, { name, hash }, isDir),
  forceDeleteBranch: (run, dir, { name, hash }) => forceDeleteBranch(run, {
    name,
    hash,
    upstream: null,
    effective: NO_SETTINGS,
    base: "HEAD",
    baseHash: tipOf(dir, "HEAD"),
    baseHead: ownHead(dir),
  }, isDir),
  restoreBranch: (run, dir, { name, hash }) => restoreBranch(run, { name: `${name}-gone`, hash, upstream: null, effective: NO_SETTINGS }, isDir),
  renameBranch: (run, dir, { name, hash }) => renameBranch(run, { old: name, name: `${name}-new`, unset: false, hash }, isDir),
};

for (const [flowName, flow] of Object.entries(BRANCH_FLOWS)) {
  test(`${flowName}：repo 停在有衝突的 merge 時是 busy，分支不變`, async (t) => {
    const { dir, run, main } = branchRepo(t);
    const extra = commitAfter(dir, main, "extra");
    git(dir, "branch", "b", extra);
    conflictedMerge(dir);
    const before = headsWithTips(dir);
    const res = await flow(run, dir, { name: "b", hash: extra });
    assert.equal(res.outcome, "busy");
    assert.equal(headsWithTips(dir), before);
  });

  test(`${flowName}：分支清單或 worktree 清單讀不到是 failed，不是 changed`, async (t) => {
    const { dir, run, main } = branchRepo(t);
    git(dir, "branch", "b", main);
    for (const match of [isHeadsList, (args) => args[0] === "worktree"]) {
      const before = headsWithTips(dir);
      const res = await flow(brokenRun(run, match, TIMED_OUT), dir, { name: "b", hash: main });
      assert.equal(res.outcome, "failed");
      assert.equal(res.failed.result.code, -1);
      assert.equal(headsWithTips(dir), before);
    }
  });

  test(`${flowName}：不乾淨又來源已移動時回 busy`, async (t) => {
    const { dir, run, main } = branchRepo(t);
    git(dir, "branch", "b", main);
    conflictedMerge(dir);
    const res = await flow(run, dir, { name: "b", hash: "0".repeat(40) });
    assert.equal(res.outcome, "busy");
  });
}

test("readBranches 與 readWorktreeHeads：名稱、雜湊、symbolic ref 與自己的 HEAD", async (t) => {
  const { base, dir, run, main } = branchRepo(t);
  git(dir, "symbolic-ref", "refs/heads/alias", "refs/heads/main");
  unbornWorktree(dir, path.join(base, "wt"), "Fresh");
  const branches = await readBranches(run);
  assert.equal(branches.ok, true);
  assert.deepEqual(branches.items, [
    { name: "alias", hash: main, symref: "refs/heads/main" },
    { name: "main", hash: main, symref: "" },
  ]);
  const worktrees = await readWorktreeHeads(run);
  assert.deepEqual(worktrees, { ok: true, names: ["main", "Fresh"], own: "main" });
  git(dir, "switch", "-q", "--detach");
  assert.equal((await readWorktreeHeads(run)).own, null);
});

// ---- deleteBranch ----

test("deleteBranch：已合併的分支刪掉，設定也不在", async (t) => {
  const { dir, run, main } = branchRepo(t);
  git(dir, "branch", "b", main);
  setUpstream(dir, "b", "origin", ["refs/heads/b"]);
  const res = await deleteBranch(run, { name: "b", hash: main }, isDir);
  assert.equal(res.outcome, "done");
  assert.equal(res.forced, false);
  assert.equal(res.warning, null);
  assert.deepEqual(res.upstream, { remote: ["origin"], merge: ["refs/heads/b"] });
  assert.deepEqual(res.effective, { remote: ["origin"], merge: ["refs/heads/b"] });
  assert.ok(!heads(dir).includes("b"));
  assert.deepEqual(configAll(dir, "branch.b.remote"), []);
  assert.deepEqual(configAll(dir, "branch.b.merge"), []);
});

test("deleteBranch：未合併、沒有上游時是 unmerged，基準是 HEAD，清單正確", async (t) => {
  const { dir, run, main } = branchRepo(t);
  const c1 = commitAfter(dir, main, "one");
  const c2 = commitAfter(dir, c1, "two");
  git(dir, "branch", "b", c2);
  const res = await deleteBranch(run, { name: "b", hash: c2 }, isDir);
  assert.equal(res.outcome, "unmerged");
  assert.ok(heads(dir).includes("b"));
  assert.equal(res.base, "HEAD");
  assert.equal(res.baseHash, main);
  assert.equal(res.baseHead, "main");
  assert.equal(res.upstream, null);
  assert.deepEqual(res.effective, NO_SETTINGS);
  assert.equal(res.count, 2);
  assert.deepEqual(res.commits, [
    { hash: c2.slice(0, 7), subject: "two" },
    { hash: c1.slice(0, 7), subject: "one" },
  ]);
});

test("deleteBranch：合併進 HEAD 但沒推到上游時基準是上游", async (t) => {
  const { dir, run, main } = branchRepo(t);
  git(dir, "update-ref", "refs/remotes/origin/b", main);
  const c1 = commitAfter(dir, main, "one");
  git(dir, "branch", "b", c1);
  setUpstream(dir, "b", "origin", ["refs/heads/b"]);
  git(dir, "merge", "-q", "--ff-only", "b");
  const res = await deleteBranch(run, { name: "b", hash: c1 }, isDir);
  assert.equal(res.outcome, "unmerged");
  assert.equal(res.base, "refs/remotes/origin/b");
  assert.equal(res.baseHash, main);
  assert.equal(res.baseHead, null);
  assert.equal(res.count, 1);
  assert.ok(heads(dir).includes("b"));
});

test("deleteBranch：HEAD 與上游都沒有完全合併、兩邊差的提交不同時，清單是對上游的那一份", async (t) => {
  const { dir, run, main } = branchRepo(t);
  const c1 = commitAfter(dir, main, "one");
  const c2 = commitAfter(dir, c1, "two");
  git(dir, "update-ref", "refs/remotes/origin/b", c1);
  git(dir, "branch", "b", c2);
  setUpstream(dir, "b", "origin", ["refs/heads/b"]);
  const res = await deleteBranch(run, { name: "b", hash: c2 }, isDir);
  assert.equal(res.outcome, "unmerged");
  assert.equal(res.base, "refs/remotes/origin/b");
  assert.equal(res.baseHash, c1);
  assert.equal(res.count, 1);
  assert.deepEqual(res.commits, [{ hash: c2.slice(0, 7), subject: "two" }]);
});

test("deleteBranch：遠端追蹤分支已被 prune 時 upstream 是設定值，基準是 HEAD", async (t) => {
  const { dir, run, main } = branchRepo(t);
  const c1 = commitAfter(dir, main, "one");
  git(dir, "branch", "b", c1);
  setUpstream(dir, "b", "origin", ["refs/heads/gone"]);
  const res = await deleteBranch(run, { name: "b", hash: c1 }, isDir);
  assert.equal(res.outcome, "unmerged");
  assert.deepEqual(res.upstream, { remote: ["origin"], merge: ["refs/heads/gone"] });
  assert.equal(res.base, "HEAD");
  assert.equal(res.baseHead, "main");
});

test("deleteBranch：merge 有兩個值時兩個都記下，順序不變", async (t) => {
  const { dir, run, main } = branchRepo(t);
  git(dir, "branch", "b", main);
  setUpstream(dir, "b", ".", ["refs/heads/main", "refs/heads/other"]);
  const res = await deleteBranch(run, { name: "b", hash: main }, isDir);
  assert.equal(res.outcome, "done");
  assert.deepEqual(res.upstream, { remote: ["."], merge: ["refs/heads/main", "refs/heads/other"] });
});

test("deleteBranch：上游查詢逾時是 failed，不退回 HEAD", async (t) => {
  const { dir, run, main } = branchRepo(t);
  git(dir, "branch", "b", main);
  const wrapped = record(brokenRun(run, (args) => args.some((arg) => arg.endsWith("@{upstream}")), TIMED_OUT));
  const res = await deleteBranch(wrapped, { name: "b", hash: main }, isDir);
  assert.equal(res.outcome, "failed");
  assert.equal(res.failed.result.code, -1);
  assert.deepEqual(branchCalls(wrapped.calls, "-d"), []);
  assert.ok(heads(dir).includes("b"));
});

test("deleteBranch：HEAD 分離時刪別的分支照常", async (t) => {
  const { dir, run, main } = branchRepo(t);
  const c1 = commitAfter(dir, main, "one");
  git(dir, "branch", "b", c1);
  git(dir, "branch", "merged", main);
  git(dir, "switch", "-q", "--detach");
  const res = await deleteBranch(run, { name: "b", hash: c1 }, isDir);
  assert.equal(res.outcome, "unmerged");
  assert.equal(res.base, "HEAD");
  assert.equal(res.baseHash, main);
  assert.equal(res.baseHead, null);
  assert.equal(res.count, 1);
  assert.equal((await deleteBranch(run, { name: "merged", hash: main }, isDir)).outcome, "done");
});

test("deleteBranch：HEAD 還沒有任何提交時是 unmerged，清單是 null", async (t) => {
  const { dir, run, main } = branchRepo(t);
  git(dir, "branch", "b", main);
  git(dir, "switch", "-q", "--orphan", "empty");
  const res = await deleteBranch(run, { name: "b", hash: main }, isDir);
  assert.equal(res.outcome, "unmerged");
  assert.equal(res.base, "HEAD");
  assert.equal(res.baseHash, null);
  assert.equal(res.baseHead, "empty");
  assert.equal(res.count, null);
  assert.equal(res.commits, null);
  assert.ok(heads(dir).includes("b"));
});

test("deleteBranch：目前分支與雜湊不符都是 changed", async (t) => {
  const { dir, run, main } = branchRepo(t);
  git(dir, "branch", "b", main);
  const wrapped = record(run);
  assert.equal((await deleteBranch(wrapped, { name: "main", hash: main }, isDir)).outcome, "changed");
  assert.equal((await deleteBranch(wrapped, { name: "b", hash: "0".repeat(40) }, isDir)).outcome, "changed");
  assert.deepEqual(branchCalls(wrapped.calls), []);
  assert.deepEqual(heads(dir), ["b", "main"]);
});

test("deleteBranch：Feature 改名成 feature 並簽出之後刪 Feature 是 changed", async (t) => {
  const { dir, run, main } = branchRepo(t);
  git(dir, "branch", "Feature", main);
  git(dir, "pack-refs", "--all");
  git(dir, "branch", "-m", "Feature", "feature");
  git(dir, "switch", "-q", "feature");
  const res = await deleteBranch(run, { name: "Feature", hash: main }, isDir);
  assert.equal(res.outcome, "changed");
  assert.equal(tipOf(dir, "HEAD"), main);
  assert.ok(heads(dir).includes("feature"));
});

test("deleteBranch：MyCase 在 packed-refs、MYCASE 被簽出時刪 MyCase 是 twin（雜湊相同也是）", async (t) => {
  for (const same of [false, true]) {
    const { dir, run, main } = branchRepo(t);
    const c1 = commitAfter(dir, main, "one");
    git(dir, "branch", "MyCase", c1);
    git(dir, "pack-refs", "--all");
    git(dir, "branch", "MYCASE", same ? c1 : main);
    git(dir, "switch", "-q", "MYCASE");
    const head = tipOf(dir, "HEAD");
    const wrapped = record(run);
    const res = await deleteBranch(wrapped, { name: "MyCase", hash: c1 }, isDir);
    assert.equal(res.outcome, "twin");
    assert.equal(res.other, "MYCASE");
    assert.deepEqual(branchCalls(wrapped.calls), []);
    assert.ok(heads(dir).includes("MyCase") && heads(dir).includes("MYCASE"));
    assert.equal(tipOf(dir, "HEAD"), head);
  }
});

test("deleteBranch：被別的 worktree 簽出時 git 拒絕，failed，分支還在", async (t) => {
  const { base, dir, run, main } = branchRepo(t);
  git(dir, "branch", "b", main);
  git(dir, "worktree", "add", "-q", path.join(base, "wt"), "b");
  const res = await deleteBranch(run, { name: "b", hash: main }, isDir);
  assert.equal(res.outcome, "failed");
  assert.match(res.failed.result.stderr, /used by worktree/);
  assert.deepEqual(res.failed.command, ["branch", "-d", "--", "b"]);
  assert.ok(heads(dir).includes("b"));
});

test("deleteBranch：別的 worktree 以另一種大小寫簽出時是 twin（feature 對 Feature、ς 對 Σ）", async (t) => {
  for (const [name, spelling] of [["Feature", "feature"], ["Σ", "ς"]]) {
    const { base, dir, run, main } = branchRepo(t);
    const c1 = commitAfter(dir, main, "one");
    git(dir, "branch", name, c1);
    const wt = path.join(base, "wt");
    otherSpellingWorktree(dir, wt, spelling);
    const res = await deleteBranch(run, { name, hash: c1 }, isDir);
    assert.equal(res.outcome, "twin", name);
    assert.equal(res.other, spelling);
    assert.ok(heads(dir).includes(name));
    if (caseInsensitiveFs) assert.equal(tipOf(wt, "HEAD"), c1);
  }
});

test("deleteBranch：上游設定來自 include.path 時 upstream 是 null，刪除再復原後的值仍是一筆", async (t) => {
  const { base, dir, run, main } = branchRepo(t);
  write(base, "inc.cfg", "[branch \"b\"]\n\tremote = origin\n\tmerge = refs/heads/b\n");
  git(dir, "config", "include.path", path.join(base, "inc.cfg"));
  git(dir, "branch", "b", main);
  const before = configAll(dir, "branch.b.merge");
  assert.deepEqual(before, ["refs/heads/b"]);
  const res = await deleteBranch(run, { name: "b", hash: main }, isDir);
  assert.equal(res.outcome, "done");
  assert.equal(res.upstream, null);
  assert.deepEqual(res.effective, { remote: ["origin"], merge: ["refs/heads/b"] });
  const restored = await restoreBranch(run, { name: "b", hash: main, upstream: res.upstream, effective: res.effective }, isDir);
  assert.equal(restored.outcome, "done");
  assert.deepEqual(configAll(dir, "branch.b.merge"), before);
  assert.deepEqual(configAll(dir, "branch.b.remote"), ["origin"]);
});

test("deleteBranch：基準在讀完雜湊之後被移動時，清單與數目仍對記下的 baseHash", async (t) => {
  const { dir, run, main } = branchRepo(t);
  const c1 = commitAfter(dir, main, "one");
  const c2 = commitAfter(dir, c1, "two");
  git(dir, "branch", "b", c2);
  const wrapped = before(run, isHeadsList, async () => git(dir, "reset", "-q", "--hard", c1));
  const res = await deleteBranch(wrapped, { name: "b", hash: c2 }, isDir);
  assert.equal(res.outcome, "unmerged");
  assert.equal(res.baseHash, main);
  assert.equal(res.count, 2);
  assert.equal(res.commits.length, 2);
});

test("deleteBranch：設定檔被鎖住時是 done 並帶 warning", async (t) => {
  const { dir, run, main } = branchRepo(t);
  git(dir, "branch", "b", main);
  setUpstream(dir, "b", "origin", ["refs/heads/b"]);
  const wrapped = lockedDuring(run, dir, (args) => args[0] === "branch" && args[1] === "-d");
  const res = await deleteBranch(wrapped, { name: "b", hash: main }, isDir);
  assert.equal(res.outcome, "done");
  assert.match(res.warning, /update of config-file failed/);
  assert.ok(!heads(dir).includes("b"));
  assert.deepEqual(configAll(dir, "branch.b.merge"), ["refs/heads/b"]);
});

test("deleteBranch：讀上游設定失敗時拒絕，分支還在", async (t) => {
  const { dir, run, main } = branchRepo(t);
  git(dir, "branch", "b", main);
  const wrapped = record(brokenRun(run, (args) => args[0] === "config" && args.includes("--get-all"), TIMED_OUT));
  const res = await deleteBranch(wrapped, { name: "b", hash: main }, isDir);
  assert.equal(res.outcome, "failed");
  assert.deepEqual(branchCalls(wrapped.calls), []);
  assert.ok(heads(dir).includes("b"));
});

test("deleteBranch：名稱是 -f 的請求不會被當成選項", async (t) => {
  const { dir, run, main } = branchRepo(t);
  git(dir, "update-ref", "refs/heads/-f", main);
  git(dir, "branch", "keep", main);
  const res = await deleteBranch(run, { name: "-f", hash: main }, isDir);
  assert.equal(res.outcome, "done");
  assert.deepEqual(heads(dir), ["keep", "main"]);
  assert.equal(ownHead(dir), "main");

  const c1 = commitAfter(dir, main, "one");
  git(dir, "update-ref", "refs/heads/-f", c1);
  setUpstream(dir, "-f", ".", ["refs/heads/keep"]);
  const asked = await deleteBranch(run, { name: "-f", hash: c1 }, isDir);
  assert.equal(asked.outcome, "unmerged");
  assert.equal(asked.base, "refs/heads/keep");
  const forced = await forceDeleteBranch(run, { name: "-f", hash: c1, ...pickRequest(asked) }, isDir);
  assert.equal(forced.outcome, "done");
  assert.deepEqual(heads(dir), ["keep", "main"]);
  assert.equal(ownHead(dir), "main");
});

// ---- deleteBranch and forceDeleteBranch ----

test("deleteBranch 與 forceDeleteBranch：來源是 symbolic ref 時是 symref，沒有跑刪除", async (t) => {
  for (const where of ["here", "other worktree"]) {
    const { base, dir, run, main } = branchRepo(t);
    git(dir, "symbolic-ref", "refs/heads/alias", "refs/heads/main");
    if (where === "here") {
      git(dir, "switch", "-q", "alias");
    } else {
      git(dir, "switch", "-q", "-c", "dev");
      git(dir, "worktree", "add", "-q", path.join(base, "wt"), "alias");
    }
    const wrapped = record(run);
    const res = await deleteBranch(wrapped, { name: "alias", hash: main }, isDir);
    assert.equal(res.outcome, "symref", where);
    assert.equal(res.other, "refs/heads/main");
    const forced = await forceDeleteBranch(wrapped, {
      name: "alias", hash: main, upstream: null, effective: NO_SETTINGS, base: "HEAD", baseHash: main, baseHead: ownHead(dir),
    }, isDir);
    assert.equal(forced.outcome, "symref", where);
    assert.deepEqual(branchCalls(wrapped.calls), []);
    assert.equal(tipOf(dir, "HEAD"), main);
    assert.ok(heads(dir).includes("alias"));
  }
});

test("deleteBranch 與 forceDeleteBranch：-d 與確認後的 -D 都把 upstream 與 effective 帶到結果裡", async (t) => {
  const { dir, run, main } = branchRepo(t);
  git(dir, "branch", "merged", main);
  setUpstream(dir, "merged", "origin", ["refs/heads/merged"]);
  const done = await deleteBranch(run, { name: "merged", hash: main }, isDir);
  assert.equal(done.outcome, "done");
  assert.deepEqual(done.upstream, { remote: ["origin"], merge: ["refs/heads/merged"] });
  assert.deepEqual(done.effective, { remote: ["origin"], merge: ["refs/heads/merged"] });

  const c1 = commitAfter(dir, main, "one");
  git(dir, "branch", "b", c1);
  setUpstream(dir, "b", "origin", ["refs/heads/gone"]);
  const asked = await deleteBranch(run, { name: "b", hash: c1 }, isDir);
  assert.equal(asked.outcome, "unmerged");
  const forced = await forceDeleteBranch(run, { name: "b", hash: c1, ...pickRequest(asked) }, isDir);
  assert.equal(forced.outcome, "done");
  assert.equal(forced.forced, true);
  assert.deepEqual(forced.upstream, { remote: ["origin"], merge: ["refs/heads/gone"] });
  assert.deepEqual(forced.effective, { remote: ["origin"], merge: ["refs/heads/gone"] });
});

const pickRequest = ({ upstream, effective, base, baseHash, baseHead }) => ({ upstream, effective, base, baseHash, baseHead });

// ---- forceDeleteBranch ----

async function unmergedBranch(t) {
  const repo = branchRepo(t);
  const { dir, run, main } = repo;
  const c1 = commitAfter(dir, main, "one");
  git(dir, "branch", "b", c1);
  setUpstream(dir, "b", "origin", ["refs/heads/gone"]);
  const asked = await deleteBranch(run, { name: "b", hash: c1 }, isDir);
  assert.equal(asked.outcome, "unmerged");
  return { ...repo, c1, request: { name: "b", hash: c1, ...pickRequest(asked) } };
}

test("forceDeleteBranch：刪掉未合併的分支", async (t) => {
  const { dir, run, request } = await unmergedBranch(t);
  const res = await forceDeleteBranch(run, request, isDir);
  assert.equal(res.outcome, "done");
  assert.equal(res.forced, true);
  assert.equal(res.warning, null);
  assert.ok(!heads(dir).includes("b"));
  assert.deepEqual(configAll(dir, "branch.b.remote"), []);
});

test("forceDeleteBranch：雜湊不符是 changed", async (t) => {
  const { dir, run, request } = await unmergedBranch(t);
  const res = await forceDeleteBranch(run, { ...request, hash: "0".repeat(40) }, isDir);
  assert.equal(res.outcome, "changed");
  assert.ok(heads(dir).includes("b"));
});

test("forceDeleteBranch：視窗打開後上游設定換成另一個是 changed", async (t) => {
  const { dir, run, request } = await unmergedBranch(t);
  git(dir, "config", "--replace-all", "branch.b.merge", "refs/heads/other");
  const res = await forceDeleteBranch(run, request, isDir);
  assert.equal(res.outcome, "changed");
  assert.ok(heads(dir).includes("b"));
});

test("forceDeleteBranch：基準的名稱相同但被移動是 changed", async (t) => {
  const { dir, run, request } = await unmergedBranch(t);
  git(dir, "commit", "-q", "--allow-empty", "-m", "moved");
  const res = await forceDeleteBranch(run, request, isDir);
  assert.equal(res.outcome, "changed");
  assert.ok(heads(dir).includes("b"));
});

test("forceDeleteBranch：基準是 HEAD 而切到同一個提交上的另一個分支是 changed", async (t) => {
  const { dir, run, request } = await unmergedBranch(t);
  assert.equal(request.baseHead, "main");
  git(dir, "switch", "-q", "-c", "same");
  const res = await forceDeleteBranch(run, request, isDir);
  assert.equal(res.outcome, "changed");
  assert.ok(heads(dir).includes("b"));
});

test("forceDeleteBranch：來源在核對上游之後、-D 之前被移動是 changed", async (t) => {
  const { dir, run, c1, request } = await unmergedBranch(t);
  const c3 = commitAfter(dir, c1, "three");
  const wrapped = record(before(run, isHeadsList, async () => git(dir, "update-ref", "refs/heads/b", c3)));
  const res = await forceDeleteBranch(wrapped, request, isDir);
  assert.equal(res.outcome, "changed");
  assert.deepEqual(branchCalls(wrapped.calls), []);
  assert.equal(tipOf(dir, "refs/heads/b"), c3);
});

test("forceDeleteBranch：只差大小寫的名稱是 twin（含別的 worktree）", async (t) => {
  {
    const { dir, run, main } = branchRepo(t);
    const c1 = commitAfter(dir, main, "one");
    git(dir, "branch", "MyCase", c1);
    git(dir, "pack-refs", "--all");
    git(dir, "branch", "MYCASE", main);
    const res = await forceDeleteBranch(run, {
      name: "MyCase", hash: c1, upstream: null, effective: NO_SETTINGS, base: "HEAD", baseHash: main, baseHead: "main",
    }, isDir);
    assert.equal(res.outcome, "twin");
    assert.equal(res.other, "MYCASE");
    assert.ok(heads(dir).includes("MyCase") && heads(dir).includes("MYCASE"));
  }
  {
    const { base, dir, run, main } = branchRepo(t);
    const c1 = commitAfter(dir, main, "one");
    git(dir, "branch", "Feature", c1);
    const wt = path.join(base, "wt");
    otherSpellingWorktree(dir, wt, "feature");
    const res = await forceDeleteBranch(run, {
      name: "Feature", hash: c1, upstream: null, effective: NO_SETTINGS, base: "HEAD", baseHash: main, baseHead: "main",
    }, isDir);
    assert.equal(res.outcome, "twin");
    assert.equal(res.other, "feature");
    assert.ok(heads(dir).includes("Feature"));
    if (caseInsensitiveFs) assert.equal(tipOf(wt, "HEAD"), c1);
  }
});

// ---- restoreBranch ----

async function deletedBranch(t, name, { remote = null, merges = [], tip = null } = {}) {
  const repo = branchRepo(t);
  const { dir, run, main } = repo;
  const hash = tip ?? main;
  git(dir, "branch", name, hash);
  if (remote !== null) setUpstream(dir, name, remote, merges);
  const settings = { remote: configAll(dir, `branch.${name}.remote`), merge: configAll(dir, `branch.${name}.merge`) };
  const res = await deleteBranch(run, { name, hash }, isDir);
  assert.equal(res.outcome, "done");
  return { ...repo, settings, request: { name, hash, upstream: res.upstream, effective: res.effective } };
}

test("restoreBranch：回到原本的提交，上游設定的值與順序逐字相同（兩個 merge、remote 是 .、名稱含 . 與 '）", async (t) => {
  const name = "rel.1'x";
  const { dir, run, main, settings, request } = await deletedBranch(t, name, { remote: ".", merges: ["refs/heads/main", "refs/heads/other"] });
  assert.ok(!heads(dir).includes(name));
  const res = await restoreBranch(run, request, isDir);
  assert.equal(res.outcome, "done");
  assert.equal(tipOf(dir, `refs/heads/${name}`), main);
  assert.deepEqual(configAll(dir, `branch.${name}.remote`), ["."]);
  assert.deepEqual(configAll(dir, `branch.${name}.merge`), ["refs/heads/main", "refs/heads/other"]);
  assert.deepEqual({ remote: configAll(dir, `branch.${name}.remote`), merge: configAll(dir, `branch.${name}.merge`) }, settings);
});

test("restoreBranch：沒有上游", async (t) => {
  const { dir, run, main, request } = await deletedBranch(t, "b");
  assert.equal(request.upstream, null);
  const res = await restoreBranch(run, request, isDir);
  assert.equal(res.outcome, "done");
  assert.equal(tipOf(dir, "refs/heads/b"), main);
  assert.deepEqual(configAll(dir, "branch.b.remote"), []);
});

test("restoreBranch：同名分支已存在是 exists，既有的分支不變，沒有跑 git branch", async (t) => {
  const { dir, run, main, request } = await deletedBranch(t, "b");
  const other = commitAfter(dir, main, "other");
  git(dir, "branch", "b", other);
  const wrapped = record(run);
  const res = await restoreBranch(wrapped, request, isDir);
  assert.equal(res.outcome, "exists");
  assert.equal(res.other, "b");
  assert.deepEqual(branchCalls(wrapped.calls), []);
  assert.equal(tipOf(dir, "refs/heads/b"), other);
});

test("restoreBranch：同名分支在目標的檢查之後才出現時 git 拒絕，failed", async (t) => {
  const { dir, run, main, request } = await deletedBranch(t, "b");
  const other = commitAfter(dir, main, "other");
  const wrapped = before(run, (args) => args[0] === "branch" && args[1] === "--no-track", async () => git(dir, "branch", "b", other));
  const res = await restoreBranch(wrapped, request, isDir);
  assert.equal(res.outcome, "failed");
  assert.deepEqual(res.failed.command, ["branch", "--no-track", "--", "b", request.hash]);
  assert.equal(tipOf(dir, "refs/heads/b"), other);
});

test("restoreBranch：某個 worktree 還沒有提交的 HEAD 是 topic 而要復原 topic/sub 是 dir", async (t) => {
  const { base, dir, run, request } = await deletedBranch(t, "topic/sub");
  const wt = path.join(base, "wt");
  unbornWorktree(dir, wt, "topic");
  const res = await restoreBranch(run, request, isDir);
  assert.equal(res.outcome, "dir");
  assert.equal(res.other, "topic");
  assert.ok(!heads(dir).includes("topic/sub"));
  assert.ok(firstCommitWorks(wt));
});

test("restoreBranch：repo 自己的值在前、include 的值在後時分支建回，回報與之前不同，不寫 include 的檔案", async (t) => {
  const repo = branchRepo(t);
  const { base, dir, run, main } = repo;
  git(dir, "branch", "b", main);
  git(dir, "config", "branch.b.merge", "refs/heads/own");
  const inc = path.join(base, "inc.cfg");
  write(base, "inc.cfg", "[branch \"b\"]\n\tmerge = refs/heads/included\n");
  git(dir, "config", "include.path", inc);
  assert.deepEqual(configAll(dir, "branch.b.merge"), ["refs/heads/own", "refs/heads/included"]);
  const deleted = await deleteBranch(run, { name: "b", hash: main }, isDir);
  assert.equal(deleted.outcome, "done");
  assert.deepEqual(deleted.upstream, { remote: [], merge: ["refs/heads/own"] });
  const res = await restoreBranch(run, { name: "b", hash: main, upstream: deleted.upstream, effective: deleted.effective }, isDir);
  assert.equal(res.outcome, "differs");
  assert.equal(res.unchecked, false);
  assert.equal(tipOf(dir, "refs/heads/b"), main);
  assert.equal(fs.readFileSync(inc, "utf8"), "[branch \"b\"]\n\tmerge = refs/heads/included\n");
});

test("restoreBranch：最後一次讀有效值失敗時分支建回，回報無法核對", async (t) => {
  const { dir, run, main, request } = await deletedBranch(t, "b", { remote: "origin", merges: ["refs/heads/b"] });
  const effectiveRead = (args) => args[0] === "config" && args.includes("--get-all") && !args.includes("--local");
  const res = await restoreBranch(brokenRun(run, effectiveRead, TIMED_OUT), request, isDir);
  assert.equal(res.outcome, "differs");
  assert.equal(res.unchecked, true);
  assert.equal(res.failed.result.code, -1);
  assert.equal(tipOf(dir, "refs/heads/b"), main);
  assert.deepEqual(configAll(dir, "branch.b.merge"), ["refs/heads/b"]);
});

test("restoreBranch：遠端追蹤分支已不在時設定照樣寫回", async (t) => {
  const { dir, run, request } = await deletedBranch(t, "b", { remote: "origin", merges: ["refs/heads/gone"] });
  const res = await restoreBranch(run, request, isDir);
  assert.equal(res.outcome, "done");
  assert.deepEqual(configAll(dir, "branch.b.remote"), ["origin"]);
  assert.deepEqual(configAll(dir, "branch.b.merge"), ["refs/heads/gone"]);
});

test("restoreBranch：本地有 origin/feature 而上游是遠端的 origin/feature 時 remote 仍是 origin", async (t) => {
  const repo = branchRepo(t);
  const { dir, run, main } = repo;
  git(dir, "update-ref", "refs/remotes/origin/feature", main);
  git(dir, "branch", "origin/feature", main);
  git(dir, "branch", "b", main);
  setUpstream(dir, "b", "origin", ["refs/heads/feature"]);
  const deleted = await deleteBranch(run, { name: "b", hash: main }, isDir);
  assert.equal(deleted.outcome, "done");
  const res = await restoreBranch(run, { name: "b", hash: main, upstream: deleted.upstream, effective: deleted.effective }, isDir);
  assert.equal(res.outcome, "done");
  assert.deepEqual(configAll(dir, "branch.b.remote"), ["origin"]);
  assert.equal(git(dir, "rev-parse", "--symbolic-full-name", "b@{upstream}").trim(), "refs/remotes/origin/feature");
});

test("restoreBranch：pack-refs 之後有只差大小寫的分支是 twin，那個分支不變", async (t) => {
  const { dir, run, main, request } = await deletedBranch(t, "mycase");
  const other = commitAfter(dir, main, "other");
  git(dir, "branch", "MyCase", other);
  git(dir, "pack-refs", "--all");
  const res = await restoreBranch(run, request, isDir);
  assert.equal(res.outcome, "twin");
  assert.equal(res.other, "MyCase");
  assert.equal(tipOf(dir, "refs/heads/MyCase"), other);
  assert.ok(!heads(dir).includes("mycase"));
});

test("restoreBranch：某個 worktree 在 switch --orphan 之後還沒有提交時是 exists", async (t) => {
  const { base, dir, run, request } = await deletedBranch(t, "b");
  const wt = path.join(base, "wt");
  unbornWorktree(dir, wt, "b");
  const res = await restoreBranch(run, request, isDir);
  assert.equal(res.outcome, "exists");
  assert.ok(!resolves(wt, "HEAD"));
  assert.ok(!heads(dir).includes("b"));
});

test("restoreBranch：刪除時設定檔被鎖住留下兩個 merge 值，復原後值與順序與刪除前相同", async (t) => {
  const { dir, run, main } = branchRepo(t);
  git(dir, "branch", "b", main);
  setUpstream(dir, "b", ".", ["refs/heads/main", "refs/heads/other"]);
  const wrapped = lockedDuring(run, dir, (args) => args[0] === "branch" && args[1] === "-d");
  const deleted = await deleteBranch(wrapped, { name: "b", hash: main }, isDir);
  assert.equal(deleted.outcome, "done");
  assert.match(deleted.warning, /update of config-file failed/);
  assert.deepEqual(configAll(dir, "branch.b.merge"), ["refs/heads/main", "refs/heads/other"]);
  const res = await restoreBranch(run, { name: "b", hash: main, upstream: deleted.upstream, effective: deleted.effective }, isDir);
  assert.equal(res.outcome, "done");
  assert.deepEqual(configAll(dir, "branch.b.remote"), ["."]);
  assert.deepEqual(configAll(dir, "branch.b.merge"), ["refs/heads/main", "refs/heads/other"]);
});

test("restoreBranch：寫回上游設定失敗時分支已建回，回報 upstream", async (t) => {
  const { dir, run, main, request } = await deletedBranch(t, "b", { remote: "origin", merges: ["refs/heads/b"] });
  const res = await restoreBranch(brokenRun(run, (args) => args[0] === "config" && args.includes("--replace-all"), { code: 4, stdout: "", stderr: "error: simulated" }), request, isDir);
  assert.equal(res.outcome, "upstream");
  assert.equal(res.failed.result.stderr, "error: simulated");
  assert.equal(tipOf(dir, "refs/heads/b"), main);
});

// ---- renameBranch ----

const rename = (run, old, name, hash, unset = false) => renameBranch(run, { old, name, unset, hash }, isDir);

test("renameBranch：一般分支", async (t) => {
  const { dir, run, main } = branchRepo(t);
  git(dir, "branch", "b", main);
  const res = await rename(run, "b", "c", main);
  assert.equal(res.outcome, "done");
  assert.deepEqual(heads(dir), ["c", "main"]);
  assert.equal(tipOf(dir, "refs/heads/c"), main);
});

test("renameBranch：目前分支，HEAD 跟著", async (t) => {
  const { dir, run, main } = branchRepo(t);
  const res = await rename(run, "main", "trunk", main);
  assert.equal(res.outcome, "done");
  assert.equal(ownHead(dir), "trunk");
  assert.equal(tipOf(dir, "HEAD"), main);
});

test("renameBranch：上游保留，unset 時取消上游", async (t) => {
  const { dir, run, main } = branchRepo(t);
  git(dir, "branch", "b", main);
  setUpstream(dir, "b", "origin", ["refs/heads/b"]);
  assert.equal((await rename(run, "b", "c", main)).outcome, "done");
  assert.deepEqual(configAll(dir, "branch.c.remote"), ["origin"]);
  assert.deepEqual(configAll(dir, "branch.c.merge"), ["refs/heads/b"]);
  assert.equal((await rename(run, "c", "d", main, true)).outcome, "done");
  assert.deepEqual(configAll(dir, "branch.d.remote"), []);
  assert.deepEqual(configAll(dir, "branch.d.merge"), []);
  assert.ok(heads(dir).includes("d"));
});

test("renameBranch：沒有上游時 unset 照樣成功", async (t) => {
  const { dir, run, main } = branchRepo(t);
  git(dir, "branch", "b", main);
  const res = await rename(run, "b", "c", main, true);
  assert.equal(res.outcome, "done");
  assert.ok(heads(dir).includes("c"));
});

test("renameBranch：取消上游失敗時分支已改名，回報 unset", async (t) => {
  const { dir, run, main } = branchRepo(t);
  git(dir, "branch", "b", main);
  setUpstream(dir, "b", "origin", ["refs/heads/b"]);
  const wrapped = brokenRun(run, (args) => args.includes("--unset-upstream"), { code: 128, stdout: "", stderr: "fatal: simulated" });
  const res = await rename(wrapped, "b", "c", main, true);
  assert.equal(res.outcome, "unset");
  assert.deepEqual(res.failed.command, ["branch", "--unset-upstream", "--", "c"]);
  assert.deepEqual(heads(dir), ["c", "main"]);
});

test("renameBranch：新名稱已存在是 exists；檢查之後才出現時 git 拒絕，failed", async (t) => {
  const { dir, run, main } = branchRepo(t);
  git(dir, "branch", "b", main);
  git(dir, "branch", "c", main);
  const wrapped = record(run);
  const res = await rename(wrapped, "b", "c", main);
  assert.equal(res.outcome, "exists");
  assert.equal(res.other, "c");
  assert.deepEqual(branchCalls(wrapped.calls), []);
  assert.deepEqual(heads(dir), ["b", "c", "main"]);

  const late = before(run, (args) => args[0] === "branch" && args[1] === "-m", async () => git(dir, "branch", "d", main));
  const refused = await rename(late, "b", "d", main);
  assert.equal(refused.outcome, "failed");
  assert.match(refused.failed.result.stderr, /already exists/);
  assert.deepEqual(heads(dir), ["b", "c", "d", "main"]);
});

test("renameBranch：某個 worktree 還沒有提交的 HEAD 是 topic/sub 而新名稱是 topic 時是 dir", async (t) => {
  const { base, dir, run, main } = branchRepo(t);
  git(dir, "branch", "b", main);
  const wt = path.join(base, "wt");
  unbornWorktree(dir, wt, "topic/sub");
  const res = await rename(run, "b", "topic", main);
  assert.equal(res.outcome, "dir");
  assert.equal(res.other, "topic/sub");
  assert.ok(heads(dir).includes("b"));
  assert.ok(firstCommitWorks(wt));
});

test("renameBranch：雜湊不符是 changed", async (t) => {
  const { dir, run, main } = branchRepo(t);
  git(dir, "branch", "b", main);
  const res = await rename(run, "b", "c", "0".repeat(40));
  assert.equal(res.outcome, "changed");
  assert.ok(heads(dir).includes("b"));
});

test("renameBranch：新名稱是 -f 時 git 拒絕，沒有分支被蓋掉", async (t) => {
  const { dir, run, main } = branchRepo(t);
  const c1 = commitAfter(dir, main, "one");
  git(dir, "branch", "b", c1);
  const before = headsWithTips(dir);
  const res = await rename(run, "b", "-f", c1);
  assert.equal(res.outcome, "failed");
  assert.deepEqual(res.failed.command, ["branch", "-m", "--", "b", "-f"]);
  assert.equal(headsWithTips(dir), before);
  assert.equal(ownHead(dir), "main");
});

test("renameBranch：pack-refs 之後把另一個分支改成只差大小寫的名稱是 twin，兩個都不變", async (t) => {
  const { dir, run, main } = branchRepo(t);
  const c1 = commitAfter(dir, main, "one");
  git(dir, "branch", "mycase", main);
  git(dir, "branch", "other", c1);
  git(dir, "pack-refs", "--all");
  const before = headsWithTips(dir);
  const res = await rename(run, "other", "MYCASE", c1);
  assert.equal(res.outcome, "twin");
  assert.equal(res.other, "mycase");
  assert.equal(headsWithTips(dir), before);
});

test("renameBranch：只改自己的大小寫照 git 的結果", async (t) => {
  {
    const { dir, run, main } = branchRepo(t);
    git(dir, "branch", "mycase", main);
    git(dir, "pack-refs", "--all");
    const res = await rename(run, "mycase", "MyCase", main);
    assert.equal(res.outcome, "done");
    assert.deepEqual(heads(dir), ["MyCase", "main"]);
  }
  {
    const { dir, run, main } = branchRepo(t);
    git(dir, "branch", "mycase", main);
    const res = await rename(run, "mycase", "MyCase", main);
    if (caseInsensitiveFs) {
      assert.equal(res.outcome, "failed");
      assert.ok(heads(dir).includes("mycase"));
    } else {
      assert.equal(res.outcome, "done");
      assert.deepEqual(heads(dir), ["MyCase", "main"]);
    }
  }
});

test("renameBranch：來源有只差大小寫的名稱是 twin（含別的 worktree 以另一種大小寫簽出）", async (t) => {
  {
    const { dir, run, main } = branchRepo(t);
    const c1 = commitAfter(dir, main, "one");
    git(dir, "branch", "MyCase", c1);
    git(dir, "pack-refs", "--all");
    git(dir, "branch", "MYCASE", main);
    const before = headsWithTips(dir);
    const res = await rename(run, "MyCase", "renamed", c1);
    assert.equal(res.outcome, "twin");
    assert.equal(res.other, "MYCASE");
    assert.equal(headsWithTips(dir), before);
  }
  {
    const { base, dir, run, main } = branchRepo(t);
    git(dir, "branch", "Feature", main);
    const wt = path.join(base, "wt");
    otherSpellingWorktree(dir, wt, "feature");
    const res = await rename(run, "Feature", "renamed", main);
    assert.equal(res.outcome, "twin");
    assert.equal(res.other, "feature");
    assert.ok(heads(dir).includes("Feature"));
    if (caseInsensitiveFs) assert.equal(tipOf(wt, "HEAD"), main);
  }
});

test("renameBranch：新名稱是某個 worktree 還沒有提交的 HEAD 時是 exists，拼法不同時是 twin", async (t) => {
  const { base, dir, run, main } = branchRepo(t);
  git(dir, "branch", "b", main);
  const wt = path.join(base, "wt");
  unbornWorktree(dir, wt, "fresh");
  const exists = await rename(run, "b", "fresh", main);
  assert.equal(exists.outcome, "exists");
  assert.equal(exists.other, "fresh");
  const twin = await rename(run, "b", "FRESH", main);
  assert.equal(twin.outcome, "twin");
  assert.equal(twin.other, "fresh");
  assert.ok(heads(dir).includes("b"));
  assert.ok(!resolves(wt, "HEAD"));
});

test("renameBranch：被別的 worktree 以相同拼法簽出的分支只改大小寫，照 git 的結果，那個 worktree 的 HEAD 跟著", async (t) => {
  const { base, dir, run, main } = branchRepo(t);
  git(dir, "branch", "mycase", main);
  const wt = path.join(base, "wt");
  git(dir, "worktree", "add", "-q", wt, "mycase");
  git(dir, "pack-refs", "--all");
  const res = await rename(run, "mycase", "MyCase", main);
  if (res.outcome === "done") {
    assert.equal(ownHead(wt), "MyCase");
    assert.equal(tipOf(wt, "HEAD"), main);
  } else {
    assert.equal(res.outcome, "failed");
    assert.ok(heads(dir).includes("mycase"));
  }
});

test("renameBranch：設定檔被鎖住時是 partial", async (t) => {
  const { dir, run, main } = branchRepo(t);
  git(dir, "branch", "b", main);
  setUpstream(dir, "b", "origin", ["refs/heads/b"]);
  const wrapped = lockedDuring(run, dir, (args) => args[0] === "branch" && args[1] === "-m");
  const res = await rename(wrapped, "b", "c", main);
  assert.equal(res.outcome, "partial");
  assert.match(res.failed.result.stderr, /update of config-file failed/);
  assert.deepEqual(heads(dir), ["c", "main"]);
});

test("renameBranch：-m 失敗後兩個名稱都不在是 uncertain", async (t) => {
  const { dir, run, main } = branchRepo(t);
  git(dir, "branch", "b", main);
  const wrapped = before(run, (args) => args[0] === "branch" && args[1] === "-m", async () => git(dir, "branch", "-D", "b"));
  const res = await rename(wrapped, "b", "c", main);
  assert.equal(res.outcome, "uncertain");
  assert.ok(res.failed.result.code !== 0);
  assert.deepEqual(heads(dir), ["main"]);
});

test("renameBranch：舊名稱不在而新名稱指向別的提交是 uncertain", async (t) => {
  const { dir, run, main } = branchRepo(t);
  const c1 = commitAfter(dir, main, "one");
  git(dir, "branch", "b", main);
  const wrapped = async (args, opts) => {
    if (args[0] === "branch" && args[1] === "-m") {
      await run(args, opts);
      git(dir, "update-ref", "refs/heads/c", c1);
      return { code: 128, stdout: "", stderr: "fatal: simulated" };
    }
    return run(args, opts);
  };
  const res = await rename(wrapped, "b", "c", main);
  assert.equal(res.outcome, "uncertain");
  assert.equal(res.failed.result.stderr, "fatal: simulated");
  assert.equal(tipOf(dir, "refs/heads/c"), c1);
});

test("renameBranch：topic 改成 topic/sub 再改回來", async (t) => {
  const { dir, run, main } = branchRepo(t);
  git(dir, "branch", "topic", main);
  assert.equal((await rename(run, "topic", "topic/sub", main)).outcome, "done");
  assert.deepEqual(heads(dir), ["main", "topic/sub"]);
  assert.equal((await rename(run, "topic/sub", "topic", main)).outcome, "done");
  assert.deepEqual(heads(dir), ["main", "topic"]);
});
