import { test } from "node:test";
import assert from "node:assert/strict";
import { execFile, execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { PUSH_LIST_MAX } from "../mods/aidea/git.js";
import { push, readPushSnapshot, resolveTracking, syncBranch, syncReady } from "../mods/aidea/gitpush.js";

const isDir = async (p) => fs.statSync(p, { throwIfNoEntry: false })?.isDirectory() ?? false;

const ENV = {
  ...process.env,
  GIT_CONFIG_GLOBAL: "/dev/null",
  GIT_CONFIG_NOSYSTEM: "1",
  LC_ALL: "C",
  GIT_TERMINAL_PROMPT: "0",
  EDITOR: "false",
  VISUAL: "false",
};
for (const name of ["GIT_DIR", "GIT_WORK_TREE", "GIT_INDEX_FILE", "GIT_EDITOR", "GIT_SEQUENCE_EDITOR"]) delete ENV[name];
const IDENT = ["-c", "user.name=t", "-c", "user.email=t@t"];

const git = (cwd, ...args) => execFileSync("git", [...IDENT, ...args], { cwd, env: ENV, encoding: "utf8" });

const makeRun = (cwd) => (args) => new Promise((resolve) => {
  execFile("git", [...IDENT, ...args], { cwd, env: ENV, maxBuffer: 16 * 1024 * 1024 }, (err, stdout, stderr) => {
    if (!err) return resolve({ code: 0, stdout, stderr });
    resolve({ code: typeof err.code === "number" ? err.code : -1, stdout: stdout ?? "", stderr: stderr || String(err.message) });
  });
});

const after = (run, match, action) => {
  let done = false;
  return async (args) => {
    const result = await run(args);
    if (!done && match(args)) {
      done = true;
      await action();
    }
    return result;
  };
};

const before = (run, match, action) => {
  let done = false;
  return async (args) => {
    if (!done && match(args)) {
      done = true;
      await action();
    }
    return run(args);
  };
};

const commitFile = (dir, name, content, message = name) => {
  fs.writeFileSync(path.join(dir, name), content);
  git(dir, "add", "-A");
  git(dir, "commit", "-q", "-m", message);
  return git(dir, "rev-parse", "HEAD").trim();
};

function setup(t) {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), "aidea-gitpush-"));
  t.after(() => fs.rmSync(base, { recursive: true, force: true }));
  const bare = path.join(base, "remote.git");
  const dir = path.join(base, "work");
  const other = path.join(base, "other");
  git(base, "init", "-q", "--bare", "-b", "main", bare);
  git(base, "init", "-q", "-b", "main", dir);
  commitFile(dir, "a.txt", "1\n2\n3\n", "base");
  git(dir, "remote", "add", "origin", bare);
  git(dir, "push", "-q", "-u", "origin", "main");
  git(base, "clone", "-q", "-b", "main", bare, other);
  const run = makeRun(dir);
  const remote = (name) => {
    try {
      return execFileSync("git", ["--git-dir", bare, "rev-parse", "--verify", "-q", `refs/heads/${name}`], { env: ENV, encoding: "utf8" }).trim();
    } catch {
      return null;
    }
  };
  const local = (ref = "HEAD") => git(dir, "rev-parse", ref).trim();
  const config = (key) => {
    try {
      return git(dir, "config", "--get", key).trim();
    } catch {
      return null;
    }
  };
  const published = (name, count = 1) => {
    git(dir, "switch", "-q", "-c", name, "main");
    for (let i = 0; i < count; i++) commitFile(dir, `${name}-${i}.txt`, `${i}\n`);
    git(dir, "push", "-q", "-u", "origin", name);
  };
  const snapshot = async (branch) => {
    const snap = await readPushSnapshot(run, { branch });
    assert.equal(snap.kind, "ready");
    return snap;
  };
  return { base, bare, dir, other, run, remote, local, config, published, snapshot };
}

test("push sends the commits listed and the remote ends at the local branch", async (t) => {
  const r = setup(t);
  r.published("topic", 1);
  for (const i of [1, 2, 3]) commitFile(r.dir, `more-${i}.txt`, "x\n");
  const snap = await r.snapshot("topic");
  assert.equal(snap.commits.length, 3);
  assert.equal(snap.more, false);
  assert.equal(snap.state.kind, "ahead");
  assert.equal(snap.isNew, false);
  assert.equal(snap.separatePush, false);
  const res = await push(r.run, r.run, snap);
  assert.equal(res.outcome, "pushed");
  assert.equal(res.upstreamFailed, null);
  assert.equal(r.remote("topic"), r.local());
});

test("a branch with no upstream and no tracking branch is new and push sets its upstream", async (t) => {
  const r = setup(t);
  git(r.dir, "switch", "-q", "-c", "topic");
  commitFile(r.dir, "t.txt", "t\n");
  const snap = await r.snapshot("topic");
  assert.equal(snap.isNew, true);
  assert.equal(snap.state.kind, "new");
  assert.equal(snap.trackingOid, null);
  assert.equal(snap.commits.length, 1);
  const res = await push(r.run, r.run, snap);
  assert.equal(res.outcome, "pushed");
  assert.equal(r.remote("topic"), r.local());
  assert.equal(r.config("branch.topic.remote"), "origin");
  assert.equal(r.config("branch.topic.merge"), "refs/heads/topic");
});

test("nothing to push reads as same", async (t) => {
  const r = setup(t);
  const snap = await r.snapshot("main");
  assert.equal(snap.state.kind, "same");
  assert.deepEqual(snap.commits, []);
});

test("a push the remote refuses is rejected and leaves the remote alone", async (t) => {
  const r = setup(t);
  r.published("topic", 1);
  git(r.other, "fetch", "-q", "origin");
  git(r.other, "switch", "-q", "topic");
  const theirs = commitFile(r.other, "theirs.txt", "t\n");
  git(r.other, "push", "-q", "origin", "topic");
  commitFile(r.dir, "mine.txt", "m\n");
  const snap = await r.snapshot("topic");
  const res = await push(r.run, r.run, snap);
  assert.equal(res.outcome, "rejected");
  assert.equal(res.reason, "fetch first");
  assert.equal(res.isNew, false);
  assert.equal(r.remote("topic"), theirs);
});

test("force push after a rebase replaces the remote branch", async (t) => {
  const r = setup(t);
  r.published("topic", 2);
  git(r.dir, "commit", "-q", "--amend", "-m", "rewritten");
  const snap = await r.snapshot("topic");
  assert.equal(snap.state.kind, "diverged");
  assert.equal(snap.state.force.disabled, false);
  const res = await push(r.run, r.run, snap, { force: true });
  assert.equal(res.outcome, "pushed");
  assert.equal(res.flag, "+");
  assert.equal(r.remote("topic"), r.local());
});

test("force push when only behind moves the remote back to the local position", async (t) => {
  const r = setup(t);
  r.published("topic", 2);
  git(r.dir, "reset", "-q", "--hard", "HEAD~1");
  const snap = await r.snapshot("topic");
  assert.equal(snap.state.kind, "behind");
  assert.equal(snap.state.force.disabled, false);
  const res = await push(r.run, r.run, snap, { force: true });
  assert.equal(res.outcome, "pushed");
  assert.equal(r.remote("topic"), r.local());
});

test("force push is stale when the remote moved after the snapshot", async (t) => {
  const r = setup(t);
  r.published("topic", 2);
  git(r.dir, "commit", "-q", "--amend", "-m", "rewritten");
  const snap = await r.snapshot("topic");
  git(r.other, "fetch", "-q", "origin");
  git(r.other, "switch", "-q", "topic");
  const theirs = commitFile(r.other, "theirs.txt", "t\n");
  git(r.other, "push", "-q", "origin", "topic");
  const res = await push(r.run, r.run, snap, { force: true });
  assert.equal(res.outcome, "stale");
  assert.equal(r.remote("topic"), theirs);
});

test("a remote address that does not exist fails with the command output", async (t) => {
  const r = setup(t);
  git(r.dir, "switch", "-q", "-c", "topic");
  commitFile(r.dir, "t.txt", "t\n");
  git(r.dir, "remote", "set-url", "origin", path.join(r.base, "nowhere.git"));
  const snap = await r.snapshot("topic");
  const res = await push(r.run, r.run, snap);
  assert.equal(res.outcome, "failed");
  assert.ok(res.failed.result.stderr.length > 0);
});

test("two push URLs are unsupported", async (t) => {
  const r = setup(t);
  git(r.dir, "remote", "set-url", "--add", "--push", "origin", r.bare);
  git(r.dir, "remote", "set-url", "--add", "--push", "origin", path.join(r.base, "second.git"));
  const snap = await readPushSnapshot(r.run, { branch: "main" });
  assert.deepEqual(snap, { kind: "unsupported", reason: "origin has several push URLs. Push from the terminal." });
});

test("a push URL that differs from the fetch URL is a separate push and still pushes", async (t) => {
  const r = setup(t);
  git(r.dir, "config", "remote.origin.pushurl", `file://${r.bare}`);
  git(r.dir, "switch", "-q", "-c", "topic");
  commitFile(r.dir, "t.txt", "t\n");
  const snap = await r.snapshot("topic");
  assert.equal(snap.separatePush, true);
  const res = await push(r.run, r.run, snap);
  assert.equal(res.outcome, "pushed");
  assert.equal(r.remote("topic"), r.local());
});

test("push reports changed with a fresh snapshot when the source moved", async (t) => {
  const r = setup(t);
  r.published("topic", 1);
  commitFile(r.dir, "one.txt", "1\n");
  const snap = await r.snapshot("topic");
  const remoteBefore = r.remote("topic");
  commitFile(r.dir, "two.txt", "2\n");
  const res = await push(r.run, r.run, snap);
  assert.equal(res.outcome, "changed");
  assert.equal(res.snapshot.commits.length, 2);
  assert.equal(r.remote("topic"), remoteBefore);
});

test("a deleted upstream makes the branch new and push does not reset the upstream", async (t) => {
  const r = setup(t);
  r.published("topic", 1);
  git(r.other, "fetch", "-q", "origin");
  git(r.other, "push", "-q", "origin", "--delete", "topic");
  git(r.dir, "fetch", "-q", "--prune");
  const snap = await r.snapshot("topic");
  assert.equal(snap.isNew, true);
  assert.equal(snap.target.setUpstream, false);
  const res = await push(r.run, r.run, snap);
  assert.equal(res.outcome, "pushed");
  assert.equal(r.remote("topic"), r.local());
  assert.equal(r.config("branch.topic.remote"), "origin");
  assert.equal(r.config("branch.topic.merge"), "refs/heads/topic");
});

const divergedWithoutUpstream = (r) => {
  git(r.other, "switch", "-q", "-c", "topic");
  const theirs = commitFile(r.other, "theirs.txt", "t\n");
  git(r.other, "push", "-q", "origin", "topic");
  git(r.dir, "switch", "-q", "-c", "topic", "main");
  commitFile(r.dir, "mine.txt", "m\n");
  git(r.dir, "fetch", "-q", "origin");
  return theirs;
};

test("without an upstream but with a tracking branch push is rejected until the branch is updated", async (t) => {
  const r = setup(t);
  const theirs = divergedWithoutUpstream(r);
  const snap = await r.snapshot("topic");
  assert.equal(snap.isNew, false);
  assert.equal(snap.state.kind, "diverged");
  assert.equal(snap.tracking, "refs/remotes/origin/topic");
  const rejected = await push(r.run, r.run, snap);
  assert.equal(rejected.outcome, "rejected");
  assert.equal(r.remote("topic"), theirs);

  const synced = await syncBranch(r.run, r.run, snap, "merge", isDir);
  assert.equal(synced.outcome, "updated");
  const res = await push(r.run, r.run, synced.snapshot);
  assert.equal(res.outcome, "pushed");
  assert.equal(r.remote("topic"), r.local());
  assert.equal(r.config("branch.topic.remote"), "origin");
  assert.equal(r.config("branch.topic.merge"), "refs/heads/topic");
});

test("the tracking branch comes from git when the fetch refspec maps elsewhere", async (t) => {
  const r = setup(t);
  git(r.dir, "config", "remote.origin.fetch", "+refs/heads/*:refs/remotes/cache/*");
  const theirs = divergedWithoutUpstream(r);
  const snap = await r.snapshot("topic");
  assert.equal(snap.tracking, "refs/remotes/cache/topic");
  assert.equal(snap.state.kind, "diverged");
  assert.equal((await push(r.run, r.run, snap)).outcome, "rejected");
  const synced = await syncBranch(r.run, r.run, snap, "merge", isDir);
  assert.equal(synced.outcome, "updated");
  assert.equal(git(r.dir, "rev-parse", "HEAD^2").trim(), theirs);
  assert.equal((await push(r.run, r.run, synced.snapshot)).outcome, "pushed");
  assert.equal(r.remote("topic"), r.local());
  assert.equal(r.config("branch.topic.remote"), "origin");
  assert.equal(r.config("branch.topic.merge"), "refs/heads/topic");
});

test("a new target the remote already has is rejected with isNew", async (t) => {
  const r = setup(t);
  git(r.other, "switch", "-q", "-c", "topic");
  const theirs = commitFile(r.other, "theirs.txt", "t\n");
  git(r.other, "push", "-q", "origin", "topic");
  git(r.dir, "switch", "-q", "-c", "topic");
  commitFile(r.dir, "mine.txt", "m\n");
  const snap = await r.snapshot("topic");
  assert.equal(snap.isNew, true);
  const res = await push(r.run, r.run, snap);
  assert.equal(res.outcome, "rejected");
  assert.equal(res.isNew, true);
  assert.equal(r.remote("topic"), theirs);
});

test("the upstream is set on the remote even when a local branch is named like a remote branch", async (t) => {
  const r = setup(t);
  git(r.dir, "branch", "origin/new");
  git(r.dir, "switch", "-q", "-c", "new");
  commitFile(r.dir, "n.txt", "n\n");
  const snap = await r.snapshot("new");
  const res = await push(r.run, r.run, snap);
  assert.equal(res.outcome, "pushed");
  assert.equal(r.config("branch.new.remote"), "origin");
  assert.equal(r.config("branch.new.merge"), "refs/heads/new");
});

const remoteAhead = (r, name) => {
  git(r.other, "fetch", "-q", "origin");
  git(r.other, "switch", "-q", name);
  const theirs = commitFile(r.other, "theirs.txt", "t\n");
  git(r.other, "push", "-q", "origin", name);
  return theirs;
};

test("syncBranch merge updates the branch with a merge commit and pushes nothing", async (t) => {
  const r = setup(t);
  r.published("topic", 1);
  const theirs = remoteAhead(r, "topic");
  commitFile(r.dir, "mine.txt", "m\n");
  const snap = await r.snapshot("topic");
  const res = await syncBranch(r.run, r.run, snap, "merge", isDir);
  assert.equal(res.outcome, "updated");
  assert.equal(res.snapshot.source, r.local());
  assert.equal(git(r.dir, "rev-parse", "HEAD^2").trim(), theirs);
  assert.equal(r.remote("topic"), theirs);
});

test("syncBranch rebase replays local commits with no merge commit and pushes nothing", async (t) => {
  const r = setup(t);
  r.published("topic", 1);
  const theirs = remoteAhead(r, "topic");
  commitFile(r.dir, "mine.txt", "m\n");
  const snap = await r.snapshot("topic");
  const res = await syncBranch(r.run, r.run, snap, "rebase", isDir);
  assert.equal(res.outcome, "updated");
  assert.equal(res.snapshot.source, r.local());
  assert.equal(git(r.dir, "rev-list", "--merges", "HEAD").trim(), "");
  assert.equal(git(r.dir, "rev-parse", "HEAD~1").trim(), theirs);
  assert.equal(r.remote("topic"), theirs);
});

test("syncBranch reports conflicts", async (t) => {
  const r = setup(t);
  r.published("topic", 1);
  git(r.other, "fetch", "-q", "origin");
  git(r.other, "switch", "-q", "topic");
  commitFile(r.other, "a.txt", "theirs\n2\n3\n");
  git(r.other, "push", "-q", "origin", "topic");
  commitFile(r.dir, "a.txt", "mine\n2\n3\n");
  const snap = await r.snapshot("topic");
  const res = await syncBranch(r.run, r.run, snap, "merge", isDir);
  assert.equal(res.outcome, "conflicts");
  assert.equal(res.conflicts.length, 1);
});

test("syncBranch rebase is blocked by uncommitted changes the rebase would overwrite", async (t) => {
  const r = setup(t);
  r.published("topic", 1);
  git(r.other, "fetch", "-q", "origin");
  git(r.other, "switch", "-q", "topic");
  commitFile(r.other, "a.txt", "theirs\n2\n3\n");
  git(r.other, "push", "-q", "origin", "topic");
  commitFile(r.dir, "mine.txt", "m\n");
  const snap = await r.snapshot("topic");
  fs.writeFileSync(path.join(r.dir, "a.txt"), "dirty\n2\n3\n");
  const head = r.local();
  const res = await syncBranch(r.run, r.run, snap, "rebase", isDir);
  assert.equal(res.outcome, "blocked");
  assert.equal(r.local(), head);
});

test("syncBranch refuses a branch that is not checked out", async (t) => {
  const r = setup(t);
  r.published("topic", 1);
  const snap = await r.snapshot("topic");
  git(r.dir, "switch", "-q", "main");
  const mainBefore = r.local("main");
  const topicBefore = r.local("topic");
  const res = await syncBranch(r.run, r.run, snap, "merge", isDir);
  assert.equal(res.outcome, "not-current");
  assert.equal(r.local("main"), mainBefore);
  assert.equal(r.local("topic"), topicBefore);
});

test("syncBranch refuses while a merge is in progress and leaves the repo alone", async (t) => {
  const r = setup(t);
  r.published("topic", 1);
  git(r.dir, "switch", "-q", "-c", "side", "main");
  commitFile(r.dir, "a.txt", "side\n2\n3\n");
  git(r.dir, "switch", "-q", "topic");
  commitFile(r.dir, "a.txt", "topic\n2\n3\n");
  assert.throws(() => git(r.dir, "merge", "-q", "side"));
  const snap = await readPushSnapshot(r.run, { branch: "topic" });
  const head = r.local();
  const status = git(r.dir, "status", "--porcelain");
  const res = await syncBranch(r.run, r.run, snap, "merge", isDir);
  assert.equal(res.outcome, "in-progress");
  assert.equal(r.local(), head);
  assert.equal(git(r.dir, "status", "--porcelain"), status);
  assert.deepEqual(await syncReady(r.run, { branch: "topic", source: head }, isDir), { ok: false, why: "in-progress" });
});

test("a commit made on the branch during the fetch stops the update as changed", async (t) => {
  const r = setup(t);
  r.published("topic", 1);
  remoteAhead(r, "topic");
  commitFile(r.dir, "mine.txt", "m\n");
  const snap = await r.snapshot("topic");
  let late;
  const net = after(r.run, (args) => args[0] === "fetch", () => {
    late = commitFile(r.dir, "late.txt", "l\n");
  });
  const res = await syncBranch(net, r.run, snap, "merge", isDir);
  assert.equal(res.outcome, "changed");
  assert.equal(r.local(), late);
  assert.equal(git(r.dir, "rev-list", "--merges", "HEAD").trim(), "");
});

test("a branch switch during the fetch stops the update as not-current", async (t) => {
  const r = setup(t);
  r.published("topic", 1);
  remoteAhead(r, "topic");
  commitFile(r.dir, "mine.txt", "m\n");
  const snap = await r.snapshot("topic");
  const topic = r.local();
  const main = r.local("main");
  const net = after(r.run, (args) => args[0] === "fetch", () => git(r.dir, "switch", "-q", "main"));
  const res = await syncBranch(net, r.run, snap, "merge", isDir);
  assert.equal(res.outcome, "not-current");
  assert.equal(r.local("refs/heads/topic"), topic);
  assert.equal(r.local("refs/heads/main"), main);
});

test("the merge takes the commit the fetch confirmed even if the tracking branch moves afterwards", async (t) => {
  const r = setup(t);
  r.published("topic", 1);
  const theirs = remoteAhead(r, "topic");
  commitFile(r.dir, "mine.txt", "m\n");
  const snap = await r.snapshot("topic");
  const base = r.local("main");
  const run = before(r.run, (args) => args[0] === "merge", () => git(r.dir, "update-ref", "refs/remotes/origin/topic", base));
  const res = await syncBranch(r.run, run, snap, "merge", isDir);
  assert.equal(res.outcome, "updated");
  assert.equal(r.local("refs/remotes/origin/topic"), base);
  assert.equal(git(r.dir, "rev-parse", "HEAD^2").trim(), theirs);
});

test("resolveTracking uses the upstream, asks git without one, and gives nulls when nothing maps", async (t) => {
  const r = setup(t);
  r.published("topic", 1);
  const oid = r.local();
  const upstream = { remote: "origin", name: "topic", tracking: "refs/remotes/origin/topic" };
  const target = { remote: "origin", name: "topic", setUpstream: false };
  assert.deepEqual(await resolveTracking(r.run, { branch: "topic", target, upstream }), { tracking: upstream.tracking, oid });

  git(r.dir, "config", "--unset", "branch.topic.remote");
  git(r.dir, "config", "--unset", "branch.topic.merge");
  assert.deepEqual(await resolveTracking(r.run, { branch: "topic", target, upstream: null }), { tracking: upstream.tracking, oid });

  git(r.dir, "config", "remote.origin.fetch", "+refs/heads/main:refs/remotes/origin/main");
  assert.deepEqual(await resolveTracking(r.run, { branch: "topic", target, upstream: null }), { tracking: null, oid: null });
});

test("a config read that fails for another reason than unset is a failed snapshot", async (t) => {
  const r = setup(t);
  const broken = (args) => (args.includes("config") ? Promise.resolve({ code: -1, stdout: "", stderr: "timed out" }) : r.run(args));
  const snap = await readPushSnapshot(broken, { branch: "main" });
  assert.equal(snap.kind, "failed");
  assert.equal(snap.failed.result.stderr, "timed out");
});

test("syncReady when listing the backup refs fails: failed, not ready", async (t) => {
  const r = setup(t);
  const snap = await r.snapshot("main");
  const broken = (args) => (args[0] === "for-each-ref" && args.includes("refs/aidea/apply/")
    ? Promise.resolve({ code: 128, stdout: "", stderr: "cannot list" })
    : r.run(args));
  const res = await syncReady(broken, { branch: "main", source: snap.source }, isDir);
  assert.equal(res.ok, false);
  assert.equal(res.why, "failed");
  assert.equal(res.failed.result.stderr, "cannot list");
});

test("syncReady with a backup in applying/ is in-progress", async (t) => {
  const r = setup(t);
  const snap = await r.snapshot("main");
  git(r.dir, "update-ref", "refs/aidea/apply/applying/merge-tok1", snap.source);
  const res = await syncReady(r.run, { branch: "main", source: snap.source }, isDir);
  assert.deepEqual(res, { ok: false, why: "in-progress" });
});

test("a missing branch reads as gone, a local upstream and no remotes as unsupported", async (t) => {
  const r = setup(t);
  assert.deepEqual(await readPushSnapshot(r.run, { branch: "missing" }), { kind: "gone" });
  git(r.dir, "switch", "-q", "-c", "topic");
  git(r.dir, "branch", "--set-upstream-to=main");
  assert.deepEqual(await readPushSnapshot(r.run, { branch: "topic" }), { kind: "unsupported", reason: "Tracks a local branch" });
  git(r.dir, "branch", "--unset-upstream");
  git(r.dir, "remote", "remove", "origin");
  assert.deepEqual(await readPushSnapshot(r.run, { branch: "topic" }), { kind: "unsupported", reason: "No remotes" });
});

test("the commit list is capped and more says there are others", async (t) => {
  const r = setup(t);
  git(r.dir, "switch", "-q", "-c", "topic");
  const lines = Array.from({ length: PUSH_LIST_MAX + 2 }, (_, i) => `commit refs/heads/topic\nmark :${i + 1}\ncommitter t <t@t> ${1700000000 + i} +0000\ndata 1\nx\n${i === 0 ? "from refs/heads/main\n" : ""}\n`);
  execFileSync("git", ["fast-import", "--quiet"], { cwd: r.dir, env: ENV, input: lines.join("") });
  const snap = await r.snapshot("topic");
  assert.equal(snap.commits.length, PUSH_LIST_MAX);
  assert.equal(snap.more, true);
});

test("syncBranch still reports updated when a tag has the branch's name", async (t) => {
  const r = setup(t);
  r.published("topic", 1);
  remoteAhead(r, "topic");
  commitFile(r.dir, "mine.txt", "m\n");
  git(r.dir, "tag", "topic", "main");
  const snap = await r.snapshot("topic");
  const res = await syncBranch(r.run, r.run, snap, "merge", isDir);
  assert.equal(res.outcome, "updated");
});
