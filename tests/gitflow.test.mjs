import { test } from "node:test";
import assert from "node:assert/strict";
import { execFile, execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { applyArgs, backupRef, blockedBy, mergeArgs, parseUnmerged } from "../mods/aidea/git.js";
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
} from "../mods/aidea/gitflow.js";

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
  const res = await applyChange(run, pick(hash));
  assert.equal(res.outcome, "done");
  assert.equal(read(dir, "a.txt"), numbered({ 1: "1-pick" }));
  assert.equal(subject(dir), "pick");
  assert.equal(res.head.branch, "main");
});

test("applyChange reverts a commit", async (t) => {
  const { dir, run } = applyRepo(t);
  const hash = commitFiles(dir, { "a.txt": numbered({ 1: "1-x" }) }, "x");
  const res = await applyChange(run, revert(hash));
  assert.equal(res.outcome, "done");
  assert.equal(read(dir, "a.txt"), numbered());
  assert.equal(subject(dir), 'Revert "x"');
});

test("applyChange merges a branch", async (t) => {
  const { dir, run } = applyRepo(t);
  onBranch(dir, "feat", { "a.txt": numbered({ 1: "1-feat" }) });
  commitFiles(dir, { "b.txt": numbered({ 10: "10-main" }) }, "main");
  const res = await applyChange(run, merge("feat"));
  assert.equal(res.outcome, "done");
  assert.equal(subject(dir), "Merge branch 'feat'");
  assert.equal(read(dir, "a.txt"), numbered({ 1: "1-feat" }));
});

test("applyChange cherry-pick with conflicts lists them and leaves the operation in progress", async (t) => {
  const { dir, run } = applyRepo(t);
  const hash = onBranch(dir, "pick", { "a.txt": numbered({ 1: "1-pick" }) });
  commitFiles(dir, { "a.txt": numbered({ 1: "1-main" }) }, "main");
  const res = await applyChange(run, pick(hash));
  assert.equal(res.outcome, "conflicts");
  assert.deepEqual(res.conflicts.map(({ path, stages }) => ({ path, stages })), [{ path: "a.txt", stages: [1, 2, 3] }]);
  assert.equal(has(dir, "CHERRY_PICK_HEAD"), true);
});

test("applyChange revert with conflicts lists them and leaves the operation in progress", async (t) => {
  const { dir, run } = applyRepo(t);
  const hash = commitFiles(dir, { "a.txt": numbered({ 1: "1-x" }) }, "x");
  commitFiles(dir, { "a.txt": numbered({ 1: "1-y" }) }, "y");
  const res = await applyChange(run, revert(hash));
  assert.equal(res.outcome, "conflicts");
  assert.deepEqual(res.conflicts.map(({ path, stages }) => ({ path, stages })), [{ path: "a.txt", stages: [1, 2, 3] }]);
  assert.equal(has(dir, "REVERT_HEAD"), true);
});

test("applyChange merge with conflicts lists them and leaves the operation in progress", async (t) => {
  const { dir, run } = applyRepo(t);
  onBranch(dir, "feat", { "a.txt": numbered({ 1: "1-feat" }) });
  commitFiles(dir, { "a.txt": numbered({ 1: "1-main" }) }, "main");
  const res = await applyChange(run, merge("feat"));
  assert.equal(res.outcome, "conflicts");
  assert.deepEqual(res.conflicts.map(({ path, stages }) => ({ path, stages })), [{ path: "a.txt", stages: [1, 2, 3] }]);
  assert.equal(has(dir, "MERGE_HEAD"), true);
});

test("applyChange skips a cherry-pick whose changes are already in HEAD", async (t) => {
  const { dir, run } = applyRepo(t);
  const hash = onBranch(dir, "pick", { "a.txt": numbered({ 5: "5-same" }) });
  const before = commitFiles(dir, { "a.txt": numbered({ 5: "5-same" }) }, "same");
  const res = await applyChange(run, pick(hash));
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
    const started = await applyChange(run, spec);
    assert.equal(started.outcome, "conflicts");
    const kept = await keepSide(run, started.conflicts[0], "ours", "op");
    assert.deepEqual(kept, { ok: true, failed: null });
    const res = await continueOp(run, op, { readFile: reader(dir) });
    assert.equal(res.outcome, "empty");
    const opHead = op === "cherry-pick" ? "CHERRY_PICK_HEAD" : "REVERT_HEAD";
    assert.equal(has(dir, opHead), true);
    const ended = await endOp(run, op, "skip");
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
    const started = await applyChange(run, pick(hash));
    assert.equal(started.outcome, "conflicts");
    const res = await continueOp(run, "cherry-pick", { readFile: reader(dir) });
    assert.equal(res.outcome, "refused");
    assert.deepEqual(res.refused, [{ path: file, reason }]);
    assert.equal(has(dir, "CHERRY_PICK_HEAD"), true);
    assert.equal(unmerged(dir).length, 1);

    const kept = await keepSide(run, unmerged(dir)[0], "theirs", "op");
    assert.equal(kept.ok, true);
    const done = await continueOp(run, "cherry-pick", { readFile: reader(dir) });
    assert.equal(done.outcome, "done");
    assert.equal(has(dir, "CHERRY_PICK_HEAD"), false);
    assert.equal(subject(dir), "pick");
  });
}

test("Continue refuses a text file that still has conflict markers, and adds it once they are gone", async (t) => {
  const { dir, run } = applyRepo(t);
  onBranch(dir, "feat", { "a.txt": numbered({ 1: "1-feat" }) });
  commitFiles(dir, { "a.txt": numbered({ 1: "1-main" }) }, "main");
  assert.equal((await applyChange(run, merge("feat"))).outcome, "conflicts");
  const refused = await continueOp(run, "merge", { readFile: reader(dir) });
  assert.equal(refused.outcome, "refused");
  assert.deepEqual(refused.refused, [{ path: "a.txt", reason: "markers" }]);
  write(dir, "a.txt", numbered({ 1: "1-both" }));
  const res = await continueOp(run, "merge", { readFile: reader(dir) });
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
    const res = await applyChange(run, spec);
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
  assert.equal((await applyChange(run, pick(hash))).outcome, "blocked");
  const res = await applyWithChangesSaved(run, { ...pick(hash), token: OP_TOKEN });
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
  const res = await applyWithChangesSaved(run, { ...merge("feat"), token: OP_TOKEN });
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
  const res = await applyWithChangesSaved(run, { ...pick(hash), token: OP_TOKEN });
  assert.equal(res.outcome, "waiting");
  assert.deepEqual(res.conflicts.map(({ path, stages }) => ({ path, stages })), [{ path: "a.txt", stages: [1, 2, 3] }]);
  assert.equal(res.backup.phase, "saved");
  assert.equal(res.backup.ref, backupRef("saved", "cherry-pick", OP_TOKEN));
  assert.equal(git(dir, "rev-parse", res.backup.ref).trim(), res.backup.hash);
  assert.equal(read(dir, "a.txt").includes("10-local"), false);

  await keepSide(run, res.conflicts[0], "theirs", "op");
  const continued = await continueOp(run, "cherry-pick", { readFile: reader(dir) });
  assert.equal(continued.outcome, "done");
  assert.equal(has(dir, "CHERRY_PICK_HEAD"), false);

  const backups = await readBackups(run);
  assert.equal(backups.length, 1);
  assert.deepEqual(backups[0], res.backup);
  const restored = await restoreChanges(run, backups[0]);
  assert.equal(restored.outcome, "done");
  assert.equal(read(dir, "a.txt"), numbered({ 1: "1-pick", 10: "10-local" }));
  assert.equal(aideaRefs(dir), "");
});

test("Stash Changes and Retry that stops on conflicts puts the changes back after Abort", async (t) => {
  const { dir, run, hash } = waitingRepo(t);
  const res = await applyWithChangesSaved(run, { ...pick(hash), token: OP_TOKEN });
  assert.equal(res.outcome, "waiting");
  const ended = await endOp(run, "cherry-pick", "abort");
  assert.equal(ended.outcome, "done");
  assert.equal(has(dir, "CHERRY_PICK_HEAD"), false);
  const restored = await restoreChanges(run, res.backup);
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
  const res = await applyWithChangesSaved(run, { ...pick(hash), token: OP_TOKEN });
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
  const res = await applyWithChangesSaved(run, { ...pick(hash), token: OP_TOKEN });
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
  const res = await applyWithChangesSaved(run, { ...pick(hash), token: OP_TOKEN });
  assert.equal(res.outcome, "restore-conflicts");
  await keepSide(run, res.conflicts[0], "theirs", "restore");
  assert.equal((await finishRestore(run, res.backup, [])).outcome, "done");
  assert.equal(git(dir, "diff", "--cached", "--name-only"), "");
  assert.equal(status(dir), " M a.txt\n M b.txt\n");
  assert.equal(read(dir, "b.txt"), numbered({ 9: "9-local" }));
});

test("putting changes back over a deleted file: Keep My Changes leaves it untracked with the original change", async (t) => {
  const { dir, run, hash } = restoreConflictRepo(t, { "a.txt": null }, { "a.txt": numbered({ 1: "1-local" }) });
  const res = await applyWithChangesSaved(run, { ...pick(hash), token: OP_TOKEN });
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
  const res = await applyWithChangesSaved(run, { ...pick(hash), token: OP_TOKEN });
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
  const res = await applyWithChangesSaved(run, { ...pick(hash), token: OP_TOKEN });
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
  const res = await applyWithChangesSaved(run, { ...pick(hash), token: OP_TOKEN });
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
  const res = await restoreChanges(run, found);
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
  const first = await applyWithChangesSaved(run, { ...pick(hash), token: OP_TOKEN });
  assert.equal(first.outcome, "restore-conflicts");
  await keepSide(run, first.conflicts[0], "theirs", "restore");

  const [found] = await readBackups(run);
  assert.equal(found.phase, "restoring");
  assert.equal(found.hash, first.backup.hash);
  const before = status(dir);
  const again = await restoreChanges(run, found);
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
  const res = await restoreChanges(run, backup);
  assert.equal(res.outcome, "saved");
  assert.equal(res.backup.phase, "saved");
  assert.deepEqual(res.failed.command, ["stash", "apply", backup.hash]);
  assert.equal(aideaRefs(dir), `${backup.hash} commit\t${backup.ref}`);
  assert.equal(status(dir), "");
  assert.equal((await finishRestore(run, res.backup, [])).outcome, "wrong-phase");
  assert.equal(aideaRefs(dir), `${backup.hash} commit\t${backup.ref}`);

  fs.rmSync(lock);
  const retried = await restoreChanges(run, res.backup);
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
  assert.equal((await restoreChanges(run, res.backup)).outcome, "done");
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
  assert.equal((await restoreChanges(run, res.backup)).outcome, "wrong-phase");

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
  const res = await restoreChanges(killed, backup);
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
  const res = await applyWithChangesSaved(broken, { ...pick(hash), token: OP_TOKEN });
  assert.equal(res.outcome, "failed");
  assert.equal(res.backup.phase, "saved");
  assert.equal(git(dir, "rev-parse", res.backup.ref).trim(), res.backup.hash);
  assert.equal(read(dir, "a.txt"), numbered({ 10: "10-local" }));
});

test("Continue runs git with GIT_EDITOR=true", async (t) => {
  const { dir, run } = applyRepo(t);
  onBranch(dir, "feat", { "a.txt": numbered({ 1: "1-feat" }) });
  commitFiles(dir, { "a.txt": numbered({ 1: "1-main" }) }, "main");
  assert.equal((await applyChange(run, merge("feat"))).outcome, "conflicts");
  write(dir, "a.txt", numbered({ 1: "1-both" }));
  const seen = [];
  const watched = (args, opts) => {
    seen.push({ args, env: opts?.env });
    return run(args, opts);
  };
  assert.equal((await continueOp(watched, "merge", { readFile: reader(dir) })).outcome, "done");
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
  const res = await restoreChanges(broken, saved);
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
  const res = await restoreChanges(run, backup);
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
  const res = await restoreChanges(run, backup);
  assert.equal(res.outcome, "not-clean");
  assert.equal(aideaRefs(dir), `${backup.hash} commit\t${backup.ref}`);
  assert.equal(status(dir), before);
  assert.equal(has(dir, "MERGE_HEAD"), true);
});

test("Restore Changes refused by git because a file it changes was edited since: back in saved/, working tree untouched", async (t) => {
  const { dir, run } = applyRepo(t);
  const backup = saveManually(dir, "revert");
  change(dir, { "a.txt": numbered({ 3: "3-new" }) });
  const res = await restoreChanges(run, backup);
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
  const res = await applyWithChangesSaved(run, { ...pick(hash), token: OP_TOKEN });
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
  assert.equal((await applyChange(run, merge("feat"))).outcome, "conflicts");
  const unreadable = async () => {
    throw new Error("EACCES");
  };
  const res = await continueOp(run, "merge", { readFile: unreadable });
  assert.equal(res.outcome, "refused");
  assert.deepEqual(res.refused, [{ path: "a.txt", reason: "unreadable" }]);

  const restoring = { ref: backupRef("restoring", "merge", OP_TOKEN), hash: "0".repeat(40), phase: "restoring", op: "merge", token: OP_TOKEN };
  const done = await finishRestore(run, restoring, [{ path: "a.txt", stages: [1, 2, 3], content: null }]);
  assert.equal(done.outcome, "refused");
  assert.deepEqual(done.refused, [{ path: "a.txt", reason: "unreadable" }]);
});
