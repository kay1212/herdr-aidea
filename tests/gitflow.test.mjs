import { test } from "node:test";
import assert from "node:assert/strict";
import { execFile, execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { blockedBy } from "../mods/aidea/git.js";
import { runPlan, smartCheckout, keepChanges, rollBack } from "../mods/aidea/gitflow.js";

const ENV = {
  ...process.env,
  GIT_CONFIG_GLOBAL: "/dev/null",
  GIT_CONFIG_NOSYSTEM: "1",
  LC_ALL: "C",
  GIT_TERMINAL_PROMPT: "0",
};
for (const name of ["GIT_DIR", "GIT_WORK_TREE", "GIT_INDEX_FILE"]) delete ENV[name];
const IDENT = ["-c", "user.name=t", "-c", "user.email=t@t"];
const TOKEN = "tok1";
const REF = `refs/aidea/smart-checkout/${TOKEN}`;

const git = (cwd, ...args) => execFileSync("git", [...IDENT, ...args], { cwd, env: ENV, encoding: "utf8" });

const makeRun = (cwd) => (args) => new Promise((resolve) => {
  execFile("git", [...IDENT, ...args], { cwd, env: ENV, maxBuffer: 16 * 1024 * 1024 }, (err, stdout, stderr) => {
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
