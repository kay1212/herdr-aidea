import {
  PUSH_LIST_MAX,
  aheadBehindArgs,
  backupInfo,
  mergeOidArgs,
  parseAheadBehind,
  parseLog,
  parsePush,
  pushArgs,
  pushLogArgs,
  pushState,
  pushTarget,
  pushUrlArgs,
  rebaseArgs,
  remotesArgs,
  setUpstreamSteps,
  trackingQueryArgs,
} from "./git.js";
import { applyChange, cleanStart, fetchBranch, onBranch, readUpstream } from "./gitflow.js";

const failure = (command, result) => ({ command, result });
const failed = (result) => result.code !== 0;
const lines = (stdout) => stdout.split("\n").map((line) => line.trim()).filter(Boolean);
const branchRef = (branch) => `refs/heads/${branch}`;

async function revision(run, args) {
  const result = await run(args);
  return failed(result) ? null : result.stdout.trim() || null;
}

export async function resolveTracking(run, { branch, target, upstream }) {
  let tracking = upstream && !upstream.local ? upstream.tracking : null;
  if (!tracking) {
    const asked = await run(trackingQueryArgs(branch, target));
    tracking = failed(asked) ? "" : asked.stdout.trim();
  }
  if (!tracking) return { tracking: null, oid: null };
  const oid = await revision(run, ["rev-parse", "--verify", "-q", `${tracking}^{commit}`]);
  return oid ? { tracking, oid } : { tracking: null, oid: null };
}

export async function readPushSnapshot(run, { branch }) {
  const listArgs = ["for-each-ref", "--format=%(objectname)%00%(upstream)", branchRef(branch)];
  const listed = await run(listArgs);
  if (failed(listed)) return { kind: "failed", failed: failure(listArgs, listed) };
  const row = lines(listed.stdout)[0];
  if (!row) return { kind: "gone" };
  const [source, upstreamRef] = row.split("\0");

  const upstream = await readUpstream(run, branch, upstreamRef);
  if (upstream?.failed) return { kind: "failed", failed: upstream.failed };
  if (upstream?.local) return { kind: "unsupported", reason: "Tracks a local branch" };

  const remotesCall = remotesArgs();
  const remotes = await run(remotesCall);
  if (failed(remotes)) return { kind: "failed", failed: failure(remotesCall, remotes) };
  const target = pushTarget({ branch, upstream, remotes: lines(remotes.stdout) });
  if (!target) return { kind: "unsupported", reason: "No remotes" };

  const [pushUrlCall, fetchUrlCall] = pushUrlArgs(target.remote);
  const pushUrls = await run(pushUrlCall);
  if (failed(pushUrls)) return { kind: "failed", failed: failure(pushUrlCall, pushUrls) };
  const pushList = lines(pushUrls.stdout);
  if (pushList.length > 1) return { kind: "unsupported", reason: `${target.remote} has several push URLs. Push from the terminal.` };
  const fetchUrls = await run(fetchUrlCall);
  if (failed(fetchUrls)) return { kind: "failed", failed: failure(fetchUrlCall, fetchUrls) };
  const separatePush = pushList.length === 1 && pushList[0] !== lines(fetchUrls.stdout)[0];

  const { tracking, oid: trackingOid } = await resolveTracking(run, { branch, target, upstream });
  const isNew = trackingOid === null;

  let ahead = 0;
  let behind = 0;
  if (!isNew) {
    const countArgs = aheadBehindArgs(trackingOid, source);
    const counted = await run(countArgs);
    if (failed(counted)) return { kind: "failed", failed: failure(countArgs, counted) };
    ({ ahead, behind } = parseAheadBehind(counted.stdout));
  }

  const logArgs = pushLogArgs(source, { trackingOid, remote: target.remote });
  const log = await run(logArgs);
  if (failed(log)) return { kind: "failed", failed: failure(logArgs, log) };
  const all = parseLog(log.stdout);

  const state = pushState({ branch, remote: target.remote, name: target.name, source, trackingOid, ahead, behind, isNew, separatePush });
  return {
    kind: "ready",
    branch,
    source,
    target,
    tracking,
    trackingOid,
    isNew,
    separatePush,
    ahead,
    behind,
    commits: all.slice(0, PUSH_LIST_MAX),
    more: all.length > PUSH_LIST_MAX,
    state,
  };
}

const sameTarget = (a, b) => a.source === b.source && a.target.remote === b.target.remote && a.target.name === b.target.name && a.trackingOid === b.trackingOid;

export async function push(net, run, snapshot, { force = false } = {}) {
  const fresh = await readPushSnapshot(run, { branch: snapshot.branch });
  if (fresh.kind === "failed") return { outcome: "failed", failed: fresh.failed };
  if (fresh.kind !== "ready" || !sameTarget(snapshot, fresh)) return { outcome: "changed", snapshot: fresh };

  if (force && snapshot.state.force.disabled) {
    return { outcome: "failed", failed: failure(null, { code: -1, stdout: "", stderr: "Force push is not allowed for this branch." }) };
  }
  const { target } = snapshot;
  const args = pushArgs({ remote: target.remote, name: target.name, source: snapshot.source, lease: force ? snapshot.trackingOid : null });
  const result = await net(args);
  const parsed = parsePush(result.stdout, result.code, target.name);
  if (parsed.ok) {
    let upstreamFailed = null;
    if (target.setUpstream) {
      for (const step of setUpstreamSteps(snapshot.branch, target)) {
        const set = await run(step);
        if (failed(set)) {
          upstreamFailed = failure(step, set);
          break;
        }
      }
    }
    return { outcome: "pushed", flag: parsed.flag, upstreamFailed };
  }
  if (parsed.reason === "fetch first" || parsed.reason === "non-fast-forward") {
    return { outcome: "rejected", reason: parsed.reason, isNew: snapshot.isNew };
  }
  if (parsed.reason === "stale info") return { outcome: "stale" };
  return { outcome: "failed", failed: failure(args, result) };
}

export async function syncReady(run, { branch, source }, isDir) {
  const head = await onBranch(run, branch);
  if (head.failed) return { ok: false, why: "failed", failed: head.failed };
  if (!head.ok) return { ok: false, why: "not-current" };

  const start = await cleanStart(run, isDir);
  if (start.failed) return { ok: false, why: "failed", failed: start.failed };
  if (!start.clean) return { ok: false, why: "in-progress" };
  // Listed here rather than through readBackups, which reads a failed listing as "no backups".
  const backupsCall = ["for-each-ref", "--format=%(refname)", "refs/aidea/apply/"];
  const backups = await run(backupsCall);
  if (failed(backups)) return { ok: false, why: "failed", failed: failure(backupsCall, backups) };
  if (lines(backups.stdout).some((ref) => ["applying", "restoring"].includes(backupInfo(ref)?.phase))) return { ok: false, why: "in-progress" };

  const revCall = ["rev-parse", branchRef(branch)];
  const current = await run(revCall);
  if (failed(current)) return { ok: false, why: "failed", failed: failure(revCall, current) };
  if (current.stdout.trim() !== source) return { ok: false, why: "changed" };
  return { ok: true };
}

const notReady = (ready) => (ready.why === "failed" ? { outcome: "failed", failed: ready.failed } : { outcome: ready.why });

export async function syncBranch(net, run, snapshot, how, isDir) {
  const { branch, source, target, tracking } = snapshot;
  if (snapshot.isNew) {
    return { outcome: "failed", failed: failure(null, { code: -1, stdout: "", stderr: "There is nothing to update from." }) };
  }
  const ready = await syncReady(run, { branch, source }, isDir);
  if (!ready.ok) return notReady(ready);

  const fetched = await fetchBranch(net, run, { remote: target.remote, name: target.name, tracking });
  if (!fetched.ok) return fetched.reason === "unmapped" ? { outcome: "unmapped" } : { outcome: "failed", failed: fetched.failed };

  const again = await syncReady(run, { branch, source }, isDir);
  if (!again.ok) return notReady(again);

  const change = how === "rebase"
    ? { op: "rebase", args: rebaseArgs(fetched.oid), label: fetched.short }
    : { op: "merge", args: mergeOidArgs(fetched.oid, fetched.short, branch), label: fetched.short };
  const applied = await applyChange(run, change, isDir);
  if (applied.outcome === "done") {
    const head = await run(["symbolic-ref", "-q", "HEAD"]);
    if (failed(head) || head.stdout.trim() !== branchRef(branch)) return { outcome: "moved" };
    return { outcome: "updated", snapshot: await readPushSnapshot(run, { branch }) };
  }
  if (["conflicts", "stopped", "blocked"].includes(applied.outcome)) return applied;
  return { outcome: "failed", failed: applied.failed };
}
