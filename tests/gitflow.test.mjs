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
  conflictIdentity,
  discardedRef,
  dropArgs,
  dropLocalPlan,
  gitPathArgs,
  mergeArgs,
  mergeOidArgs,
  parseUnmerged,
  rebaseArgs,
  rebaseOntoArgs,
  rebaseProgress,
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
  forceCheckout,
  freshStart,
  readBackupRefs,
  readDiscarded,
  reconcileDuplicates,
  refsUnchanged,
  resetTo,
  restoreDiscarded,
  settleDiscard,
  undoDrop,
  untrackedInTheWay,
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
const dropOf = (hash) => ({ op: "rebase", args: dropArgs(hash), label: hash.slice(0, 7) });
const subjects = (dir) => git(dir, "log", "--format=%s").split("\n").filter(Boolean);

test("dropChecks passes for a commit in the middle and the old HEAD comes back", async (t) => {
  const { dir, run, c2, c3 } = dropRepo(t);
  assert.deepEqual(await dropChecks(run, { branch: "main", hash: c2 }, isDir), { ok: true, oldHead: c3 });
  const res = await applyChange(run, dropOf(c2), isDir);
  assert.equal(res.outcome, "done");
  assert.deepEqual(subjects(dir), ["c3", "c1", "base"]);
  assert.equal(branchOf(dir), "main");
});

test("dropping the commit at HEAD works the same way", async (t) => {
  const { dir, run, c2, c3 } = dropRepo(t);
  assert.deepEqual(await dropChecks(run, { branch: "main", hash: c3 }, isDir), { ok: true, oldHead: c3 });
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
  assert.equal((await dropChecks(run, { branch: "main", hash: c1 }, isDir)).ok, true);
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
  assert.deepEqual(await dropChecks(run, { branch: "main", hash: c2 }, isDir), { ok: false, reason: "moved" });
  assert.deepEqual(await dropChecks(run, { branch: "side", hash: c2 }, isDir), { ok: false, reason: "not-ancestor" });
  git(dir, "switch", "-q", "main");
  assert.deepEqual(await dropChecks(run, { branch: "main", hash: other }, isDir), { ok: false, reason: "not-ancestor" });
  write(path.join(dir, ".git"), "MERGE_HEAD", `${c2}\n`);
  assert.deepEqual(await dropChecks(run, { branch: "main", hash: c2 }, isDir), { ok: false, reason: "not-clean" });
});

test("dropChecks refuses when a merge commit follows, and when a failed query leaves it unknown", async (t) => {
  const { dir, run, c1, c2 } = dropRepo(t);
  git(dir, "switch", "-q", "-c", "side", c1);
  commitFiles(dir, { "s.txt": "s\n" }, "side");
  git(dir, "switch", "-q", "main");
  git(dir, "merge", "-q", "--no-ff", "-m", "merge side", "side");
  assert.deepEqual(await dropChecks(run, { branch: "main", hash: c2 }, isDir), { ok: false, reason: "merges" });
  const broken = brokenRun(run, (args) => args[0] === "merge-base", { code: 128, stdout: "", stderr: "bad object" });
  const res = await dropChecks(broken, { branch: "main", hash: c2 }, isDir);
  assert.equal(res.ok, false);
  assert.equal(res.reason, "failed");
  assert.equal(res.failed.result.stderr, "bad object");
});

test("dropChecks refuses a commit that has meanwhile reached a protected remote branch", async (t) => {
  const repo = remoteRepo(t);
  const { dir, run } = repo;
  const mine = commitFiles(dir, { "m.txt": "m\n" }, "mine");
  assert.deepEqual(await dropChecks(run, { branch: "main", hash: mine }, isDir), { ok: true, oldHead: mine });
  git(dir, "push", "-q", "origin", "main");
  assert.deepEqual(await dropChecks(run, { branch: "main", hash: mine }, isDir), { ok: false, reason: "protected", protectedBy: "origin/main" });
});

test("a commit that is only on an unprotected remote branch can be dropped", async (t) => {
  const repo = remoteRepo(t);
  const { dir, run } = repo;
  git(dir, "switch", "-q", "-c", "feature");
  const mine = commitFiles(dir, { "m.txt": "m\n" }, "mine");
  git(dir, "push", "-q", "origin", "feature");
  assert.deepEqual(await dropChecks(run, { branch: "feature", hash: mine }, isDir), { ok: true, oldHead: mine });
});

test("undoDrop restores the old HEAD and keeps unstaged changes", async (t) => {
  const { dir, run, c2, c3 } = dropRepo(t);
  const checked = await dropChecks(run, { branch: "main", hash: c2 }, isDir);
  await applyChange(run, dropOf(c2), isDir);
  const newHead = headOf(dir);
  change(dir, { "b.txt": numbered({ 10: "10-local" }) });
  const res = await undoDrop(run, { oldHead: checked.oldHead, newHead, branch: "main" }, isDir);
  assert.equal(res.outcome, "done");
  assert.equal(headOf(dir), c3);
  assert.equal(subjects(dir).includes("c2"), true);
  assert.equal(read(dir, "b.txt"), numbered({ 10: "10-local" }));
});

test("undoDrop after HEAD moved or the branch changed or an operation started: changed, nothing moved", async (t) => {
  const { dir, run, c2, c3 } = dropRepo(t);
  await applyChange(run, dropOf(c2), isDir);
  const newHead = headOf(dir);
  const request = { oldHead: c3, newHead, branch: "main" };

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

test("undoDrop with a change that exists only in the index: staged, and the index is as it was", async (t) => {
  const { dir, run, c2, c3 } = dropRepo(t);
  await applyChange(run, dropOf(c2), isDir);
  const newHead = headOf(dir);
  change(dir, { "b.txt": numbered({ 5: "5-staged" }) });
  git(dir, "add", "b.txt");
  const cached = git(dir, "diff", "--cached");
  const res = await undoDrop(run, { oldHead: c3, newHead, branch: "main" }, isDir);
  assert.equal(res.outcome, "staged");
  assert.equal(headOf(dir), newHead);
  assert.equal(git(dir, "diff", "--cached"), cached);
});

test("undoDrop turns submodule recursion off", async (t) => {
  const { dir, run, c2, c3 } = dropRepo(t);
  await applyChange(run, dropOf(c2), isDir);
  const spy = record(run);
  await undoDrop(spy, { oldHead: c3, newHead: headOf(dir), branch: "main" }, isDir);
  assert.deepEqual(spy.calls.find((args) => args.includes("--keep")).slice(0, 3), ["-c", "submodule.recurse=false", "reset"]);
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
