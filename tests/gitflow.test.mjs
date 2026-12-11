import { test } from "node:test";
import assert from "node:assert/strict";
import { execFile, execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import {
  REBASE_FILES,
  applyArgs,
  backupRef,
  blockedBy,
  conflictIdentity,
  gitPathArgs,
  mergeArgs,
  mergeOidArgs,
  parseUnmerged,
  rebaseArgs,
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
  readBackups,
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

  const backups = await readBackups(run);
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
  const [found] = await readBackups(run);
  assert.deepEqual(found, backup);
  const res = await restoreChanges(run, found, isDir);
  assert.equal(res.outcome, "done");
  assert.equal(read(dir, "a.txt"), numbered({ 10: "10-local" }));
  assert.equal(aideaRefs(dir), "");
  assert.deepEqual(stashes(dir), []);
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

  const [found] = await readBackups(run);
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
  const [found] = await readBackups(run);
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
  const [found] = await readBackups(run);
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
  const [found] = await readBackups(run);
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
