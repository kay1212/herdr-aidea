// Git argument builders, output parsers, the branch tree and checkout plans for the git panel.
// Free of Herdr imports so it runs under `node --test`. Every builder returns the array that goes after `git`.

export const PAGE = 200;
const NEAR_END = 50;
export const DIFF_MAX_LINES = 1500;
export const DIFF_MAX_LINE_LENGTH = 4000;
export const FILE_MAX_LINES = 20000;

// Read commands must not take the index lock: the user may be running git in a terminal at the same time.
const READ = ["--no-optional-locks"];
const REFS_FORMAT = "%(refname)%00%(objectname)%00%(*objectname)%00%(upstream:short)%00%(upstream:track)%00%(HEAD)%00%(upstream)";
const LOG_FORMAT = "%H%x00%P%x00%an%x00%at%x00%s%x1e";
const SHOW_FORMAT = "%H%x00%P%x00%an%x00%ae%x00%at%x00%B";
const FIRST_PARENT = "--diff-merges=first-parent";

export const refsArgs = () => [...READ, "for-each-ref", `--format=${REFS_FORMAT}`, "refs/heads", "refs/remotes", "refs/tags"];
export const remotesArgs = () => [...READ, "remote"];
export const headArgs = () => [
  [...READ, "symbolic-ref", "-q", "--short", "HEAD"],
  [...READ, "rev-parse", "-q", "--verify", "HEAD"],
];
export const logArgs = (ref, skip) => [...READ, "log", `--format=${LOG_FORMAT}`, "-n", String(PAGE), `--skip=${skip}`, ref, "--"];
export const showArgs = (hash) => [...READ, "show", "-s", `--format=${SHOW_FORMAT}`, hash];
export const filesArgs = (hash) => [...READ, "show", "--format=", "--numstat", "-z", "--no-renames", FIRST_PARENT, hash];
export const fileDiffArgs = (hash, path) => [...READ, "show", "--format=", "--no-ext-diff", "--no-textconv", "--no-color", FIRST_PARENT, hash, "--", path];
export const aheadArgs = (remoteRef, localRef) => [...READ, "rev-list", "--count", `${remoteRef}..${localRef}`];
export const fetchArgs = () => ["fetch", "--all", "--prune"];

const PREFIX = { local: "refs/heads/", remote: "refs/remotes/", tag: "refs/tags/" };

function trackCounts(track) {
  return {
    ahead: Number(/ahead (\d+)/.exec(track)?.[1] ?? 0),
    behind: Number(/behind (\d+)/.exec(track)?.[1] ?? 0),
    gone: track.includes("gone"),
  };
}

export function parseRefs(stdout) {
  const refs = [];
  for (const line of stdout.split("\n")) {
    if (!line) continue;
    const [name, object, deref, upstream, track, head, tracking] = line.split("\0");
    const kind = Object.keys(PREFIX).find((k) => name.startsWith(PREFIX[k]));
    if (!kind) continue;
    if (kind === "remote" && name.endsWith("/HEAD")) continue;
    refs.push({
      kind,
      name,
      short: name.slice(PREFIX[kind].length),
      // An annotated tag's own object id is the tag object, not the commit it points at.
      hash: deref || object,
      upstream: upstream ?? "",
      tracking: tracking ?? "",
      ...trackCounts(track ?? ""),
      current: head === "*",
    });
  }
  return refs;
}

export function splitRemote(shortName, remotes) {
  let best = null;
  for (const remote of remotes) {
    if (shortName.startsWith(`${remote}/`) && (best === null || remote.length > best.length)) best = remote;
  }
  return best === null ? null : { remote: best, branch: shortName.slice(best.length + 1) };
}

const KIND_ORDER = { local: 0, remote: 1, tag: 2 };

export function refsByCommit(refs) {
  const byCommit = new Map();
  const ordered = refs
    .map((ref, index) => ({ ref, index }))
    .sort((a, b) => KIND_ORDER[a.ref.kind] - KIND_ORDER[b.ref.kind] || a.index - b.index);
  for (const { ref } of ordered) {
    if (!byCommit.has(ref.hash)) byCommit.set(ref.hash, []);
    byCommit.get(ref.hash).push({ short: ref.short, kind: ref.kind, current: ref.current });
  }
  return byCommit;
}

export function headState(symref, revparse) {
  const branch = symref.code === 0 ? symref.stdout.trim() : "";
  if (revparse.code !== 0) return { kind: "unborn", branch: branch || null };
  const hash = revparse.stdout.trim();
  return branch ? { kind: "branch", branch, hash } : { kind: "detached", hash };
}

const parents = (field) => field.split(" ").filter(Boolean);

export function parseLog(stdout) {
  const commits = [];
  for (const record of stdout.split("\x1e")) {
    const body = record.replace(/^\n+/, "");
    if (!body) continue;
    const [hash, parentField, author, time, subject] = body.split("\0");
    commits.push({ hash, parents: parents(parentField), author, time: Number(time), subject });
  }
  return commits;
}

export function parseShow(stdout) {
  const fields = stdout.split("\0");
  const [hash, parentField, author, email, time] = fields;
  return { hash, parents: parents(parentField), author, email, time: Number(time), message: fields.slice(5).join("\0").replace(/\s+$/, "") };
}

export function parseNumstat(stdout) {
  const files = [];
  for (const entry of stdout.split("\0")) {
    const body = entry.replace(/^\n+/, "");
    if (!body) continue;
    const first = body.indexOf("\t");
    const second = body.indexOf("\t", first + 1);
    const add = body.slice(0, first);
    const del = body.slice(first + 1, second);
    const binary = add === "-" && del === "-";
    files.push({ path: body.slice(second + 1), add: binary ? 0 : Number(add), del: binary ? 0 : Number(del), binary });
  }
  return files;
}

// Text draws a tab as nothing: pad each to the next 4-column stop.
const untab = (text) => text.replace(/[^\t]*\t/g, (s) => s.slice(0, -1).padEnd((s.length - 1) - ((s.length - 1) % 4) + 4));

export function diffRows(lines) {
  const first = lines.findIndex((line) => line.startsWith("@@"));
  if (first < 0) return [{ kind: "", text: "Binary file changed" }];

  let body = lines.slice(first);
  while (body.length && body[body.length - 1] === "") body = body.slice(0, -1);
  let cut = body.length > DIFF_MAX_LINES;
  body = body.slice(0, DIFF_MAX_LINES);

  let old = 0;
  let next = 0;
  const rows = body.map((raw) => {
    let line = raw;
    if (line.length > DIFF_MAX_LINE_LENGTH) {
      line = `${line.slice(0, DIFF_MAX_LINE_LENGTH)}… (line truncated)`;
      cut = true;
    }
    const match = /^@@ -(\d+)(?:,\d+)? \+(\d+)/.exec(line);
    if (match) {
      old = Number(match[1]);
      next = Number(match[2]);
      return { kind: "@", text: line };
    }
    const kind = line[0];
    if (kind === "-") return { kind, old: old++, text: untab(line.slice(1)) || " " };
    if (kind === "+") return { kind, new: next++, text: untab(line.slice(1)) || " " };
    if (kind === " ") return { kind, old: old++, new: next++, text: untab(line.slice(1)) || " " };
    return { kind: "", text: line };
  });
  if (cut) rows.push({ kind: "", text: "… diff truncated" });
  return rows;
}

export function fileDiffRows({ code, stdout, stderr }, binary) {
  if (code !== 0) return [{ kind: "", text: (stderr || stdout).trim() || `git exited with code ${code}` }];
  const lines = stdout.split("\n");
  // diffRows calls anything without a hunk binary; an empty file or a mode change has no hunk either.
  if (!lines.some((line) => line.startsWith("@@"))) return [{ kind: "", text: binary ? "Binary file changed" : "No text diff" }];
  return diffRows(lines);
}

// exec rejects when the output passes its 8 MiB limit; any other rejection is shown as it came.
export const diffFailure = (message) => (/too large|exceed|MiB/i.test(message) ? "Diff is too large to show" : message);

export const diffTitle = (path, hash) => `${path.split("/").pop()} @ ${hash.slice(0, 7)}`;

// The file as it was at a commit. `hash:path` resolves from the repo root, which is where every read runs.
export const fileAtArgs = (hash, path) => [...READ, "show", "--no-textconv", `${hash}:${path}`];

export function fileRows({ code, stdout, stderr }) {
  if (code !== 0) return [{ kind: "", text: (stderr || stdout).trim() || `git exited with code ${code}` }];
  if (stdout === "") return [{ kind: "", text: "Empty file" }];
  if (stdout.includes("\0")) return [{ kind: "", text: "Binary file" }];
  const lines = stdout.split("\n");
  if (lines[lines.length - 1] === "") lines.pop();
  const rows = lines.slice(0, FILE_MAX_LINES).map((raw, i) => {
    const line = untab(raw);
    return { kind: " ", new: i + 1, text: line.length > DIFF_MAX_LINE_LENGTH ? `${line.slice(0, DIFF_MAX_LINE_LENGTH)}…` : line };
  });
  if (lines.length > FILE_MAX_LINES) rows.push({ kind: "", text: `… ${lines.length - FILE_MAX_LINES} more lines not shown` });
  return rows;
}

// A commit that deletes a file has no version of it; its parent does.
export const absentAt = (stderr) => /exists on disk, but not in|does not exist in/.test(stderr);

export const revisionTitle = (path, hash) => `${path.split("/").pop()} (${hash.slice(0, 7)})`;

const two = (n) => String(n).padStart(2, "0");

export function formatDate(seconds) {
  const d = new Date(seconds * 1000);
  return `${d.getFullYear()}/${two(d.getMonth() + 1)}/${two(d.getDate())} ${two(d.getHours())}:${two(d.getMinutes())}`;
}

function insertBranch(nodes, segments, ref, scope, trail = []) {
  if (segments.length === 1) {
    nodes.push({ type: "branch", name: segments[0], ref });
    return;
  }
  const [dir, ...rest] = segments;
  const path = [...trail, dir];
  let folder = nodes.find((n) => n.type === "folder" && n.name === dir);
  if (!folder) {
    folder = { type: "folder", name: dir, key: `folder:${scope}:${path.join("/")}`, children: [] };
    nodes.push(folder);
  }
  insertBranch(folder.children, rest, ref, scope, path);
}

function sortNodes(nodes) {
  nodes.sort((a, b) => (a.type === b.type ? a.name.localeCompare(b.name) : a.type === "folder" ? -1 : 1));
  for (const node of nodes) if (node.type === "folder") sortNodes(node.children);
}

export function buildTree(refs, remotes) {
  const local = [];
  const byRemote = new Map();
  for (const ref of refs) {
    if (ref.kind === "local") {
      insertBranch(local, ref.short.split("/"), ref, "local");
    } else if (ref.kind === "remote") {
      const [first, ...tail] = ref.short.split("/");
      const split = splitRemote(ref.short, remotes) ?? { remote: first, branch: tail.join("/") };
      if (!byRemote.has(split.remote)) byRemote.set(split.remote, []);
      insertBranch(byRemote.get(split.remote), split.branch.split("/"), ref, `remote:${split.remote}`);
    }
  }
  sortNodes(local);
  const remoteNodes = [...byRemote].sort(([a], [b]) => a.localeCompare(b)).map(([name, children]) => {
    sortNodes(children);
    return { name, children };
  });
  return { local, remotes: remoteNodes };
}

function branchRows(nodes, depth, closed, filter, rows) {
  for (const node of nodes) {
    if (node.type === "branch") {
      if (filter && !filter(node.ref)) continue;
      rows.push({ kind: "branch", key: `branch:${node.ref.name}`, label: node.name, depth, ref: node.ref, current: node.ref.current });
      continue;
    }
    const inner = [];
    branchRows(node.children, depth + 1, closed, filter, inner);
    if (filter && inner.length === 0) continue;
    const isCollapsed = !filter && closed.has(node.key);
    rows.push({ kind: "folder", key: node.key, label: node.name, depth, collapsed: isCollapsed });
    if (!isCollapsed) rows.push(...inner);
  }
}

export function flattenTree(tree, { collapsed = [], query = "" } = {}) {
  const closed = new Set(collapsed);
  const needle = query.trim().toLowerCase();
  const filter = needle ? (ref) => ref.short.toLowerCase().includes(needle) : null;
  const rows = [];
  if (!filter) rows.push({ kind: "head", key: "head", label: "HEAD", depth: 0 });

  const localRows = [];
  branchRows(tree.local, 1, closed, filter, localRows);
  if (!filter || localRows.length) {
    const isCollapsed = !filter && closed.has("group:local");
    rows.push({ kind: "group", key: "group:local", label: "Local", depth: 0, collapsed: isCollapsed });
    if (!isCollapsed) rows.push(...localRows);
  }

  const remoteRows = [];
  for (const remote of tree.remotes) {
    const inner = [];
    branchRows(remote.children, 2, closed, filter, inner);
    if (filter && inner.length === 0) continue;
    const key = `remote:${remote.name}`;
    const isCollapsed = !filter && closed.has(key);
    remoteRows.push({ kind: "remote", key, label: remote.name, depth: 1, collapsed: isCollapsed });
    if (!isCollapsed) remoteRows.push(...inner);
  }
  if (!filter || remoteRows.length) {
    const isCollapsed = !filter && closed.has("group:remote");
    rows.push({ kind: "group", key: "group:remote", label: "Remote", depth: 0, collapsed: isCollapsed });
    if (!isCollapsed) rows.push(...remoteRows);
  }
  return rows;
}

export const nextPage = ({ loaded, visibleEnd, done, loading }) => !done && !loading && visibleEnd >= loaded - NEAR_END;

export function treeRowText(row, head) {
  const detached = row.kind === "head" && head?.kind === "detached";
  const label = row.kind === "folder" ? `${row.label}/` : detached ? `${row.label} (detached at ${head.hash.slice(0, 7)})` : row.label;
  return { label, current: Boolean(row.current || detached) };
}

// Detached, no branch label marks where the repo is, so the commit itself has to say it.
export function commitLabels(commit, byCommit, head) {
  const refLabels = byCommit.get(commit.hash) ?? [];
  const here = head?.kind === "detached" && head.hash === commit.hash;
  return here ? [{ kind: "head", short: "HEAD", current: true }, ...refLabels] : refLabels;
}

const shortHash = (hash) => hash.slice(0, 7);
const plural = (n, word) => `${n} ${word}${n === 1 ? "" : "s"}`;

export const detachPlan = (hash) => ({ steps: [["switch", "--detach", hash]], targets: [hash], note: `Checked out ${shortHash(hash)}` });

export function newBranchPlan(name, start) {
  const branch = name.trim();
  if (!branch) return { disabled: true };
  return { steps: [["switch", "-c", branch, start]], targets: [start], note: `Created and switched to ${branch}` };
}

function remoteCheckoutPlan(target, { refs, remotes, ahead }) {
  const split = splitRemote(target.short, remotes);
  if (!split) return { disabled: true };
  const { branch } = split;
  const local = refs.find((r) => r.kind === "local" && r.short === branch);
  if (!local) {
    return { steps: [["switch", "-c", branch, "--track", target.name]], targets: [target.name], note: `Switched to new branch ${branch} tracking ${target.short}` };
  }
  if (local.hash === target.hash) {
    return local.current ? { disabled: true } : { steps: [["switch", branch]], targets: [local.name], note: `Switched to ${branch}` };
  }
  if (ahead === undefined || ahead === null) return { needsAhead: { remoteRef: target.name, localRef: local.name } };
  if (ahead === 0) {
    return {
      steps: [["switch", branch], ["merge", "--no-autostash", "--ff-only", target.name]],
      targets: [local.name, target.name],
      note: `Switched to ${branch} and updated it to ${target.short}`,
    };
  }
  return { choose: { local: branch, remote: target.short, ahead, localHash: local.hash, remoteHash: target.hash } };
}

export function checkoutPlan(target, { refs = [], remotes = [], ahead = null } = {}) {
  if (target.kind === "commit") return detachPlan(target.hash);
  if (target.kind === "local") {
    return target.current
      ? { disabled: true }
      : { steps: [["switch", target.short]], targets: [target.name], note: `Switched to ${target.short}` };
  }
  if (target.kind === "remote") return remoteCheckoutPlan(target, { refs, remotes, ahead });
  return { disabled: true };
}

// Git prints both messages when both problems exist, so the untracked one is checked first: Smart Checkout cannot move those files.
// The tracked wording differs per command, and git skips the file list when something is already staged.
export function blockedBy(stderr) {
  if (/untracked working tree files would be overwritten by/.test(stderr)) return "untracked";
  if (/local changes (to the following files )?would be overwritten by/i.test(stderr)) return "tracked";
  if (/cannot rebase: (You have unstaged changes|Your index contains uncommitted changes)/.test(stderr)) return "tracked";
  return "other";
}

// Merge indents the list with a tab or, when the index has changes, with two spaces.
export function blockedFiles(stderr) {
  const files = [];
  let listing = false;
  for (const line of stderr.split("\n")) {
    if (/would be overwritten by [\w-]+:\s*$/.test(line)) {
      listing = true;
    } else if (listing && /^(\t|  )\S/.test(line)) {
      files.push(line.trim());
    } else {
      listing = false;
    }
  }
  return files;
}

const names = (list) => (typeof list === "string" ? list.split("\0").filter(Boolean) : list);

export function indexOnly(cachedNames, worktreeNames) {
  const worktree = new Set(names(worktreeNames));
  return names(cachedNames).filter((name) => worktree.has(name));
}

// ---- cherry-pick, revert and merge ----

export const applyArgs = (op, hash) => (op === "revert" ? ["revert", "--no-edit", hash] : ["cherry-pick", hash]);

// A short name that is also a tag is ambiguous to git, so the full ref goes in and the message git would have written is spelled out.
export function mergeArgs(ref, { refs = [], current = null } = {}) {
  const clashes = refs.some((r) => r.kind === "tag" && r.short === ref.short);
  if (!clashes) return ["merge", "--no-autostash", "--no-edit", ref.short];
  const what = ref.kind === "remote" ? "remote-tracking branch" : "branch";
  const into = current && current !== "main" && current !== "master" ? ` into ${current}` : "";
  return ["merge", "--no-autostash", "--no-edit", "-m", `Merge ${what} '${ref.short}'${into}`, ref.name];
}

export const sequenceArgs = (op, action) => [op, `--${action}`];

// Pathspec magic (`[`, `*`, `:(`) in a file name must not widen the match, so every pathspec goes through here.
export const literal = (path) => `:(literal)${path}`;

export const unmergedPathArgs = (path) => ["ls-files", "-u", "-z", "--", literal(path)];

export function acceptSteps(side, entry, mode) {
  const stage = side === "ours" ? 2 : 3;
  const path = literal(entry.path);
  const has = entry.stages.includes(stage);
  if (mode === "restore") {
    return [has ? ["checkout", `--${side}`, "--", path] : ["rm", "-f", "--", path], ["reset", "-q", "--", path]];
  }
  return has ? [["checkout", `--${side}`, "--", path], ["add", "--", path]] : [["rm", "--", path]];
}

export const resolveArgs = (path, mode) => (mode === "restore" ? ["reset", "-q", "--", literal(path)] : ["add", "--", literal(path)]);

export function parseUnmerged(stdout) {
  const byPath = new Map();
  for (const record of stdout.split("\0")) {
    const m = /^(\d+) ([0-9a-f]+) ([123])\t([\s\S]+)$/.exec(record);
    if (!m) continue;
    if (!byPath.has(m[4])) byPath.set(m[4], { stages: [], oids: {}, modes: {} });
    const item = byPath.get(m[4]);
    const stage = Number(m[3]);
    item.stages.push(stage);
    item.oids[stage] = m[2];
    item.modes[stage] = m[1];
  }
  return [...byPath].map(([path, { stages, oids, modes }]) => ({ path, stages: stages.sort((a, b) => a - b), oids, modes }));
}

// Screen order is [base, left, right]; restore mode shows the committed side on the right.
// A rebase stops with the commit being replayed in stage 3 and the target in stage 2, so it reads like restore.
export function conflictIdentity(entry, mode) {
  if (![1, 2, 3].every((stage) => entry.stages.includes(stage))) return null;
  const order = mode === "restore" || mode === "rebase" ? [1, 3, 2] : [1, 2, 3];
  return { oids: order.map((stage) => entry.oids[stage]), modes: order.map((stage) => entry.modes[stage]) };
}

const REGULAR_MODES = ["100644", "100755"];

export function mergeAvailability(entry) {
  if (![1, 2, 3].every((stage) => entry.stages.includes(stage))) return { ok: false, reason: "Merge needs both sides and a common ancestor" };
  if (![1, 2, 3].every((stage) => REGULAR_MODES.includes(entry.modes[stage]))) return { ok: false, reason: "Only regular files can be merged here" };
  return { ok: true, reason: null };
}

export const blobSizeArgs = (oid) => ["cat-file", "-s", oid];
export const blobArgs = (oid) => ["cat-file", "blob", oid];
// check-attr and --path= take the literal path, a pathspec prefix would be read as part of the name.
export const filteredBlobArgs = (path, oid) => ["cat-file", "--filters", `--path=${path}`, oid];
export const attrArgs = (path) => ["check-attr", "-z", "filter", "working-tree-encoding", "ident", "--", path];
export const blobDiffArgs = (baseOid, sideOid) => [
  "diff", "--no-color", "--no-ext-diff", "--no-textconv", "--text", "--no-indent-heuristic",
  "--inter-hunk-context=0", "-U0", "--diff-algorithm=histogram", baseOid, sideOid,
];

export function parseAttrs(stdout, path) {
  const parts = stdout.split("\0");
  const values = new Map();
  for (let i = 0; i + 2 < parts.length; i += 3) {
    if (parts[i] === path) values.set(parts[i + 1], parts[i + 2]);
  }
  const names = ["filter", "working-tree-encoding", "ident"];
  if (!names.every((name) => values.has(name))) return null;
  return { converted: names.some((name) => !["unspecified", "unset"].includes(values.get(name))) };
}

export const progressArgs = () => ({
  mergeHead: [...READ, "rev-parse", "-q", "--verify", "MERGE_HEAD"],
  cherryPickHead: [...READ, "rev-parse", "-q", "--verify", "CHERRY_PICK_HEAD"],
  revertHead: [...READ, "rev-parse", "-q", "--verify", "REVERT_HEAD"],
  rebaseMerge: [...READ, "rev-parse", "--git-path", "rebase-merge"],
  rebaseApply: [...READ, "rev-parse", "--git-path", "rebase-apply"],
  unmerged: [...READ, "ls-files", "-u", "-z"],
});

const NO_REBASE_PROGRESS = { branch: null, onto: null, step: null, total: null, commit: null, controls: false };

const found = (r) => Boolean(r) && r.code === 0;

// A rebase that stops on a conflict also leaves CHERRY_PICK_HEAD behind, so it is checked first.
export function progressState({ mergeHead, cherryPickHead, revertHead, rebaseMerge, rebaseApply, mergeMsg, unmerged, rebase = null }) {
  const conflicts = found(unmerged) ? parseUnmerged(unmerged.stdout) : [];
  if (found(rebaseMerge) || found(rebaseApply)) {
    const { branch, onto, step, total, commit, controls } = rebase ?? NO_REBASE_PROGRESS;
    return { kind: "rebase", target: null, conflicts, branch, onto, step, total, commit, controls };
  }
  if (found(mergeHead)) {
    const quoted = found(mergeMsg) ? /'([^']+)'/.exec(mergeMsg.stdout.split("\n")[0]) : null;
    return { kind: "merge", target: quoted ? quoted[1] : shortHash(mergeHead.stdout.trim()), conflicts };
  }
  if (found(cherryPickHead)) return { kind: "cherry-pick", target: shortHash(cherryPickHead.stdout.trim()), conflicts };
  if (found(revertHead)) return { kind: "revert", target: shortHash(revertHead.stdout.trim()), conflicts };
  return { kind: null, target: null, conflicts: [] };
}

export const hasConflictMarkers = (text) => /^<<<<<<< .*$[\s\S]*?^=======\r?$[\s\S]*?^>>>>>>> /m.test(text);

const BINARY_SCAN_BYTES = 8000;

// Deleted and binary conflicts carry no markers: git just leaves one side's version, so adding them would silently pick that side.
export function resolvable(entry, content) {
  if (!entry.stages.includes(2) || !entry.stages.includes(3) || content === null) return { ok: false, reason: "deleted" };
  if (content.slice(0, BINARY_SCAN_BYTES).includes("\0")) return { ok: false, reason: "binary" };
  if (hasConflictMarkers(content)) return { ok: false, reason: "markers" };
  return { ok: true };
}

const BACKUP_PREFIX = "refs/aidea/apply/";
const BACKUP_REF = /^refs\/aidea\/apply\/(saved|applying|restoring)\/(merge|cherry-pick|revert|rebase|reset|checkout)-(.+)$/;

const DISCARDED_REF = /^refs\/aidea\/discarded\/(reset|checkout)-(.+)$/;

export const backupRef = (phase, op, token) => `${BACKUP_PREFIX}${phase}/${op}-${token}`;

export function backupInfo(refname) {
  const m = BACKUP_REF.exec(refname);
  return m ? { phase: m[1], op: m[2], token: m[3] } : null;
}

export const discardedRef = (op, token) => `refs/aidea/discarded/${op}-${token}`;

export function discardedInfo(refname) {
  const m = DISCARDED_REF.exec(refname);
  return m ? { op: m[1], token: m[2] } : null;
}

// A name shared by apply/ and discarded/ means a move was interrupted; same hash is that, different hash is a real clash.
export function classifyBackups(apply, discarded) {
  const same = (a, d) => a.op === d.op && a.token === d.token;
  const paired = new Set();
  const duplicates = [];
  const backupConflicts = [];
  const backups = [];
  for (const a of apply) {
    const d = discarded.find((x) => same(a, x));
    if (!d) {
      backups.push(a);
      continue;
    }
    paired.add(d);
    (a.hash === d.hash ? duplicates : backupConflicts).push({ apply: a, discarded: d });
  }
  return { backups, discarded: discarded.filter((d) => !paired.has(d)), duplicates, backupConflicts };
}

export const backupsBlocked = (state) => Boolean(state.backupsUnknown || state.duplicates?.length || state.backupConflicts?.length);

// Pairs are keyed only by their two refs and hashes so a pair flipping between duplicates and backupConflicts keeps the same value.
export function backupsFingerprint(state) {
  const pairs = [...(state.duplicates ?? []), ...(state.backupConflicts ?? [])]
    .map((p) => [p.apply.ref, p.apply.hash, p.discarded.ref, p.discarded.hash])
    .sort((a, b) => JSON.stringify(a).localeCompare(JSON.stringify(b)));
  return JSON.stringify({
    unknown: Boolean(state.backupsUnknown),
    backups: (state.backups ?? []).map((b) => [b.ref, b.hash]),
    discarded: (state.discarded ?? []).map((d) => [d.ref, d.hash]),
    pairs,
  });
}

// Backups of discarded changes are never put back automatically: the user chose to throw those away.
export function pickAutoRestore(state) {
  if (state.progress || backupsBlocked(state)) return null;
  const first = state.backups?.[0];
  if (!first || first.phase !== "saved" || first.op === "reset" || first.op === "checkout") return null;
  return first;
}

// Only one backup gets buttons so a script can pick a button by its label.
export const discardedPanel = (discarded) => ({ current: discarded[0] ?? null, older: discarded.slice(1) });

export function noticeDisabled(button, { busy, inProgress, backupsBlocked: blockedBackups }) {
  if (busy) return true;
  if (blockedBackups && button.writes) return true;
  return Boolean(!button.safe && (inProgress || blockedBackups));
}

export function commitMenuState(commit, { ancestor, blocked, inProgress, head, drop, many = false }) {
  const enabled = { disabled: false, reason: null };
  const common = blocked ? "Another operation is running" : inProgress ? "Finish the operation in progress first" : null;
  const isMerge = commit.parents.length > 1;
  const stop = (reason) => ({ disabled: true, reason });
  const dropReason = () => {
    if (isMerge) return `Selected commit has ${commit.parents.length} parents`;
    if (commit.parents.length === 0) return "The initial commit cannot be dropped here";
    if (common) return common;
    if (head?.kind !== "branch") return "Dropping needs a checked-out branch";
    if (drop === undefined) return "Checking whether the commit can be dropped";
    if (drop.failed) return "Could not check the commit";
    if (!drop.ancestor) return "The commit is not in the current branch";
    if (drop.protectedBy) return `The commit is already pushed to protected branch '${drop.protectedBy}'`;
    if (drop.mergesAfter > 0) return "There are merge commits after this commit";
    return null;
  };
  // A merge commit can be reworded only at HEAD, where nothing after it needs replaying.
  const rewordReason = () => {
    if (isMerge && commit.hash !== head?.hash) return `Selected commit has ${commit.parents.length} parents`;
    if (common) return common;
    if (head?.kind !== "branch") return "Editing a commit message needs a checked-out branch";
    if (drop === undefined) return "Checking whether the commit can be edited";
    if (drop.failed) return "Could not check the commit";
    if (!drop.ancestor) return "The commit is not in the current branch";
    if (drop.protectedBy) return `The commit is already pushed to protected branch '${drop.protectedBy}'`;
    if (drop.mergesAfter > 0) return "There are merge commits after this commit";
    return null;
  };
  const dropStop = dropReason();
  const rewordStop = rewordReason();
  const single = many ? stop("Select a single commit") : null;
  return {
    cherryPick: single ?? (isMerge
      ? stop("Merge commits cannot be cherry-picked here")
      : common
        ? stop(common)
        : ancestor === undefined
          ? stop("Checking whether the commit is already in HEAD")
          : ancestor
            ? stop("Already in the current history")
            : enabled),
    revert: single ?? (isMerge ? stop("Merge commits cannot be reverted here") : common ? stop(common) : enabled),
    reset: single ?? (common ? stop(common) : enabled),
    revision: single ?? (common ? stop(common) : enabled),
    newBranch: single ?? (common ? stop(common) : enabled),
    drop: dropStop ? stop(dropStop) : enabled,
    reword: rewordStop ? stop(rewordStop) : enabled,
  };
}

export function mergeMenuState(ref, { head, blocked, inProgress }) {
  const label = `Merge '${ref.short}' into '${head?.kind === "branch" ? head.branch : "HEAD"}'`;
  const disabled = Boolean(blocked) || Boolean(inProgress) || head?.kind !== "branch" || Boolean(ref.current);
  return { label, disabled };
}

// ---- local branch menu, rename and delete ----

export function branchMenuState(ref, { blocked, inProgress }) {
  const reason = blocked ? "Another operation is running" : inProgress ? "Finish the operation in progress first" : null;
  const state = { disabled: reason !== null, reason };
  return { rename: { ...state }, delete: { hidden: Boolean(ref.current), ...state } };
}

// A fixed point, so that removing one piece cannot leave a forbidden one behind (`a@@{{b`, `~-f`).
export function cleanBranchTyping(text) {
  let name = text.replace(/[\x00-\x20\x7f]/g, "-").replace(/[~:^?*"[\\]/g, "");
  for (let previous = null; previous !== name;) {
    previous = name;
    name = name.replaceAll("@{", "").replaceAll("//", "/").replaceAll("..", ".").replaceAll("/.", "/").replaceAll("./", "/").replace(/^[.\-/]+/, "");
  }
  return name;
}

export function cleanBranchName(text) {
  let name = cleanBranchTyping(text);
  for (let previous = null; previous !== name;) {
    previous = name;
    name = name.replace(/(\.lock|[./])$/, "");
  }
  return name;
}

export function validBranchName(name) {
  if (name === "" || name.startsWith("-") || /[./]$/.test(name)) return false;
  if (name.includes("@{") || name.includes("..") || /[\x00-\x20\x7f~^:?*[\\]/.test(name)) return false;
  return name.split("/").every((part) => part !== "" && !part.startsWith(".") && !part.endsWith(".lock"));
}

const folderRelated = (a, b) => a.startsWith(`${b}/`) || b.startsWith(`${a}/`);

export function renameError(name, { old, locals, remotes }) {
  if (name === "") return "Specify name for the new branch";
  if (foldPath(name) === "head") return "HEAD is a reserved keyword";
  if (remotes.includes(name)) return `Branch name ${name} conflicts with remote branch with the same name`;
  if (locals.some((other) => other !== old && folderRelated(name, other))) return `Branch name ${name} conflicts with local branch directory with the same name`;
  if (locals.includes(name)) return `Branch name ${name} already exists`;
  if (!validBranchName(name)) return `Branch name ${name} is not valid`;
  return null;
}

// The file system may treat both spellings as one name; git's own checks only compare the exact spelling.
export function caseTwin(name, names) {
  const folded = foldPath(name);
  const sameFolded = (other) => {
    const f = foldPath(other);
    return f === folded || folderRelated(f, folded);
  };
  return names.find((other) => other !== name && !folderRelated(name, other) && sameFolded(other)) ?? null;
}

export function targetClash(name, used, { except = [] } = {}) {
  const rest = used.filter((other) => !except.includes(other));
  if (rest.includes(name)) return { kind: "exists", other: name };
  const twin = caseTwin(name, rest);
  if (twin !== null) return { kind: "twin", other: twin };
  const dir = rest.find((other) => folderRelated(name, other));
  return dir === undefined ? null : { kind: "dir", other: dir };
}

export function sourceClash(name, used) {
  const twin = caseTwin(name, used);
  return twin === null ? null : { kind: "twin", other: twin };
}

const HEADS = "refs/heads/";

export function parseBranchList(stdout) {
  const items = [];
  for (const line of stdout.split("\n")) {
    const [ref, hash, symref] = line.split("\0");
    if (ref?.startsWith(HEADS)) items.push({ name: ref.slice(HEADS.length), hash, symref: symref ?? "" });
  }
  return items;
}

// A path may hold a newline, so fields are split on NUL only; a worktree without commits still names its branch.
export function parseWorktreeHeads(stdout) {
  return stdout.split("\0").filter((field) => field.startsWith(`branch ${HEADS}`)).map((field) => field.slice(`branch ${HEADS}`.length));
}

export function parseConfigValues(stdout) {
  const values = stdout.split("\0");
  if (values.at(-1) === "") values.pop();
  return values;
}

export function baseLabel(base, head) {
  if (base === "HEAD") return head?.kind === "branch" ? head.branch : head?.kind === "detached" ? shortHash(head.hash) : head?.branch ?? "HEAD";
  return base.replace(/^refs\/(remotes|heads)\//, "");
}

const UNMERGED_SHOWN = 10;

export function unmergedLines({ name, base, head, count, commits }) {
  const first = `The branch ${name} is not fully merged to ${baseLabel(base, head)}.`;
  if (count === null || commits === null) return { detail: `${first}\nCould not read the list of unmerged commits.`, lines: [] };
  const lines = commits.slice(0, UNMERGED_SHOWN).map((c) => `${c.hash} ${clip(c.subject, 60)}`);
  if (count > UNMERGED_SHOWN) lines.push("...");
  return { detail: `${first}\nBelow is the list of unmerged commits.`, lines };
}

export const BUSY_STATUS = "An operation is in progress. Nothing was changed.";
export const deletingStatus = (name) => `Deleting ${name}`;
export const renamingStatus = (name) => `Renaming ${name}`;
export const restoringStatus = (name) => `Restoring ${name}`;
export const renamedStatus = (old, name) => `Branch ${old} was renamed to ${name}`;
export const restoredStatus = (name) => `Restored branch ${name}`;

export function deletedNotice({ name, forced, warning }) {
  const lines = forced ? ["Unmerged commits were discarded"] : [];
  const extra = [warning ?? []].flat();
  if (extra.length) lines.push("The branch settings could not be removed:", ...extra);
  return { title: `Deleted Branch: ${name}`, lines };
}

// `extra` holds git's own output, already formatted by the caller.
function refusalLines(outcome, { name, other, target, extra = [] }) {
  switch (outcome) {
    case "changed": return ["Repository has already been changed"];
    case "exists": return [`Branch name ${name} already exists`];
    case "dir": return [`Branch name ${name} conflicts with local branch directory with the same name`];
    case "twin": return [`Branch names ${name} and ${other} collide on a case-insensitive file system`, "Use the terminal for these branches"];
    case "symref": return [`Branch ${name} is a symbolic ref to ${target}`, "Use the terminal for these branches"];
    case "uncertain": return ["The result could not be confirmed", ...extra];
    case "failed": return [...extra];
    default: return null;
  }
}

export function deleteFailure(outcome, context) {
  const lines = refusalLines(outcome, context);
  return lines && { title: `Branch ${context.name} wasn't deleted`, lines };
}

export function restoreFailure(outcome, context) {
  const { name, extra = [] } = context;
  switch (outcome) {
    case "upstream": return { title: `Restored ${name}, but could not set its upstream`, lines: [...extra] };
    case "differs": return { title: `Restored ${name}, but its upstream settings are not the same as before`, lines: [] };
    case "uncertain": return { title: `Restored ${name}, but its upstream settings could not be checked`, lines: [...extra] };
    default: {
      const lines = refusalLines(outcome, context);
      return lines && { title: `Could not Restore ${name}`, lines };
    }
  }
}

export function renameFailure(outcome, context) {
  const { old, name, extra = [] } = context;
  switch (outcome) {
    case "partial": return { title: `Branch ${old} was renamed to ${name}, but its settings could not be moved`, lines: [...extra] };
    case "unset": return { title: `Could not unset upstream of branch ${name}`, lines: [...extra] };
    default: {
      const lines = refusalLines(outcome, context);
      return lines && { title: `Could not rename ${old} to ${name}`, lines };
    }
  }
}

// ---- discarding operations: reset, force checkout, drop ----

export const OUTPUT_LIMIT = 7 * 1024 * 1024;

// The engine Herdr runs mods in has no TextEncoder, so the UTF-8 size is counted by hand. Stops once `stopAt` is reached.
export function utf8Length(text, stopAt = Infinity) {
  let bytes = 0;
  for (let i = 0; i < text.length; i++) {
    const unit = text.charCodeAt(i);
    if (unit < 0x80) {
      bytes += 1;
    } else if (unit < 0x800) {
      bytes += 2;
    } else if (unit >= 0xd800 && unit <= 0xdbff && i + 1 < text.length
      && text.charCodeAt(i + 1) >= 0xdc00 && text.charCodeAt(i + 1) <= 0xdfff) {
      bytes += 4;
      i++;
    } else {
      bytes += 3;
    }
    if (bytes >= stopAt) return bytes;
  }
  return bytes;
}

// Herdr's exec gives no truncation marker, so a listing this large is treated as possibly incomplete.
export const outputMayBeCut = (stdout) => {
  if (stdout.length >= OUTPUT_LIMIT) return true;
  if (stdout.length * 3 < OUTPUT_LIMIT) return false;
  return utf8Length(stdout, OUTPUT_LIMIT) >= OUTPUT_LIMIT;
};

// Approximates the filesystem's case folding: lowercasing alone keeps "s" and "ſ", "ß" and "ss" apart. Wrong guesses must err towards matching.
export const foldPath = (text) => text.normalize("NFD").toLowerCase().toUpperCase().toLowerCase().replace(/ς/g, "σ").normalize("NFC");

export function pathClashes(untracked, { paths, gitlinks }) {
  const folded = paths.map(foldPath);
  const foldedLinks = gitlinks.map(foldPath);
  const under = (child, parent) => child.startsWith(`${parent}/`);
  const clashes = [];
  const expand = [];
  for (const entry of untracked) {
    const isDir = entry.endsWith("/");
    const name = foldPath(isDir ? entry.slice(0, -1) : entry);
    let clash = false;
    let open = false;
    for (const p of folded) {
      if (under(name, p) || (isDir ? name === p : p === name || under(p, name))) clash = true;
      else if (isDir && under(p, name)) open = true;
    }
    for (const p of foldedLinks) {
      if (!isDir && (name === p || under(p, name))) clash = true;
      else if (isDir && under(p, name)) open = true;
    }
    if (clash) clashes.push(entry);
    else if (open) expand.push(entry);
  }
  return { clashes, expand };
}

export const clip = (text, max) => (text.length > max ? `${text.slice(0, max)}…` : text);

export const resetArgs = (mode, hash) => ["reset", `--${mode}`, hash];
export const rebaseOntoArgs = (remoteHash, local) => ["rebase", "--merge", "--no-autostash", remoteHash, local];

// ---- selecting and rewriting commits ----

export function pickClick({ picked, anchor }, hash, { platform, shift }, order) {
  const at = order.indexOf(hash);
  const from = order.indexOf(anchor);
  const ranged = at >= 0 && from >= 0;
  const range = () => {
    if (!ranged) return [hash];
    const slice = from <= at ? order.slice(from, at + 1) : order.slice(at, from + 1).reverse();
    return [...slice.filter((h) => h !== hash), hash];
  };
  if (platform && shift) {
    const added = range();
    return { picked: [...picked.filter((h) => !added.includes(h)), ...added], anchor: ranged ? anchor : hash, focus: hash };
  }
  if (platform) {
    const next = picked.includes(hash) ? picked.filter((h) => h !== hash) : [...picked, hash];
    return { picked: next, anchor: hash, focus: next.length ? next[next.length - 1] : null };
  }
  if (shift && ranged) return { picked: range(), anchor, focus: hash };
  return { picked: [hash], anchor: hash, focus: hash };
}

export function pickRetain({ picked, anchor, focus }, order) {
  const present = (h) => order.includes(h);
  return { picked: present(focus) ? picked.filter(present) : [], anchor: present(anchor) ? anchor : null, focus: present(focus) ? focus : null };
}

export function pickedOf(repo) {
  if (repo.picked?.length) return repo.picked;
  return repo.commit ? [repo.commit] : [];
}

export function selectionShape(commits, picked) {
  const chosen = new Set(picked);
  const found = commits.filter((c) => chosen.has(c.hash));
  const merges = found.filter((c) => c.parents.length > 1);
  const roots = found.filter((c) => c.parents.length === 0);
  const apart = { merges, roots, adjacent: false, newest: null, oldest: null };
  if (!chosen.size || found.length !== chosen.size || found.some((c) => c.parents.length !== 1)) return apart;
  const parents = found.map((c) => c.parents[0]);
  if (new Set(parents).size !== parents.length) return apart;
  const outside = found.filter((c) => !chosen.has(c.parents[0]));
  if (outside.length !== 1) return apart;
  const newest = found.find((c) => !parents.includes(c.hash));
  return { merges, roots, adjacent: true, newest: newest.hash, oldest: outside[0].hash };
}

export function parseParents(text) {
  return text.split("\n").filter(Boolean).map((line) => {
    const [hash, ...parents] = line.split(" ");
    return { hash, parents };
  });
}

export function selectionMenuState(shape, answer, { blocked, inProgress, head }) {
  const common = blocked ? BUSY_REASON : inProgress ? IN_PROGRESS_REASON : null;
  const queried = () => {
    if (answer === undefined) return "Checking whether the commits can be edited";
    if (answer.failed) return "Could not check the commits";
    if (!answer.ancestor) return "The commit is not in the current branch";
    if (answer.protectedBy) return `The commit is already pushed to protected branch '${answer.protectedBy}'`;
    if (!answer.sameLine || answer.mergesAfter > 0) return "There are merge commits after this commit";
    return null;
  };
  const reasonFor = (rootReason, detachedReason, last) => {
    if (shape.merges.length) return `Selected commit has ${shape.merges[0].parents.length} parents`;
    if (shape.roots.length) return rootReason;
    if (common) return common;
    if (head?.kind !== "branch") return detachedReason;
    return queried() ?? last;
  };
  const verdict = (reason) => (reason ? { disabled: true, reason } : { disabled: false, reason: null });
  return {
    drop: verdict(reasonFor("The initial commit cannot be dropped here", "Dropping needs a checked-out branch", null)),
    squash: verdict(reasonFor(
      `Commit ${shortHash(shape.roots[0]?.hash ?? "")} has 0 parents`,
      "Squashing needs a checked-out branch",
      shape.adjacent ? null : "Only adjacent commits can be squashed here",
    )),
  };
}

const COPIED_HEADERS = ["tree", "parent", "author", "committer", "gpgsig", "gpgsig-sha256"];

export function parseCommitObject(text) {
  const gap = text.indexOf("\n\n");
  const head = gap < 0 ? text.replace(/\n$/, "") : text.slice(0, gap);
  const headers = [];
  for (const line of head.split("\n")) {
    if (line.startsWith(" ") && headers.length) {
      headers[headers.length - 1].value += `\n${line.slice(1)}`;
      continue;
    }
    const space = line.indexOf(" ");
    headers.push(space < 0 ? { name: line, value: "" } : { name: line.slice(0, space), value: line.slice(space + 1) });
  }
  const first = (name) => headers.find((h) => h.name === name)?.value ?? "";
  const authorLine = first("author");
  const who = /^(.*) <([^<>]*)> (\d+ [+-]\d{4})$/.exec(authorLine);
  return {
    tree: first("tree"),
    parents: headers.filter((h) => h.name === "parent").map((h) => h.value),
    author: who ? { name: who[1], email: who[2], when: who[3] } : { name: authorLine, email: "", when: "" },
    authorLine,
    headers,
    message: gap < 0 ? "" : text.slice(gap + 2),
  };
}

export const MESSAGE_LIMIT = 256 * 1024;

// exec decodes non-UTF-8 bytes to U+FFFD, so the original can no longer be recovered from the string.
const notUtf8 = (text) => text.includes("\0") || text.includes("\uFFFD");

export function rewriteBlock(parsed, hash) {
  const id = shortHash(hash);
  const extra = [...new Set(parsed.headers.map((h) => h.name).filter((name) => !COPIED_HEADERS.includes(name)))];
  if (extra.length) return `Commit ${id} has headers this panel cannot copy (${extra.join(", ")}).`;
  if (notUtf8(parsed.message)) return `The message of commit ${id} is not UTF-8 text.`;
  if (notUtf8(parsed.authorLine)) return `The author of commit ${id} is not UTF-8 text.`;
  if (!parsed.message.endsWith("\n")) return `The message of commit ${id} does not end with a newline.`;
  if (utf8Length(parsed.message, MESSAGE_LIMIT + 1) > MESSAGE_LIMIT) return `The message of commit ${id} is longer than 256 KB.`;
  return null;
}

export function cleanMessage(text) {
  const lines = text.split("\n").map((line) => line.replace(/[ \t\r]+$/, ""));
  const kept = [];
  for (const line of lines) {
    if (line === "" && (!kept.length || kept[kept.length - 1] === "")) continue;
    kept.push(line);
  }
  while (kept.length && kept[kept.length - 1] === "") kept.pop();
  return kept.length ? `${kept.join("\n")}\n` : "";
}

const AUTOSQUASH_TITLE = /^(fixup|squash|amend)! (.+)/;

export function squashMessage(messages) {
  const bodies = messages.map((m) => m.replace(/\s+$/, ""));
  const titles = bodies.map((m) => m.split("\n")[0]);
  const kept = [];
  bodies.forEach((body, i) => {
    const target = AUTOSQUASH_TITLE.exec(titles[i])?.[2];
    const stripped = target !== undefined && titles.some((t, j) => j !== i && t === target)
      ? body.split("\n").slice(1).join("\n").replace(/^(\s*\n)+/, "")
      : body;
    if (stripped.trim() === "" || kept.includes(stripped)) return;
    kept.push(stripped);
  });
  return kept.join("\n\n\n");
}

export function rewriteMap(replaced, replacement, chain) {
  const lines = [...replaced.map((old) => [old, replacement]), ...chain];
  return lines.map(([old, next]) => `${old} ${next}\n`).join("");
}

export function parseGitVersion(text) {
  const found = /git version (\d+)\.(\d+)(?:\.(\d+))?/.exec(text);
  return found ? [Number(found[1]), Number(found[2]), Number(found[3] ?? 0)] : null;
}

export function versionAtLeast(version, minimum) {
  for (let i = 0; i < 3; i++) {
    if (version[i] !== minimum[i]) return version[i] > minimum[i];
  }
  return true;
}

export const DROP_EDITOR = String.raw`f() { awk -v drop="$AIDEA_DROP" 'BEGIN { n = split(drop, d, " ") } /^pick / { for (i = 1; i <= n; i++) if (length($2) >= 4 && index(d[i], $2) == 1) { hit++; next } } $0 !~ /^#/ && $0 !~ /^[ \t]*$/ { kept++; if ($0 !~ /^pick /) bad++ } { print } END { if (bad || hit != n) exit 3; if (kept == 0) print "noop" }' "$1" > "$1.aidea" && mv "$1.aidea" "$1"; }; f`;

export function dropArgs(hashes, oldest) {
  return {
    args: [
      "-c", "rebase.missingCommitsCheck=ignore", "-c", "rebase.abbreviateCommands=false", "-c", "core.commentChar=#", "-c", "rebase.instructionFormat=%s",
      "rebase", "-i", "--empty=drop", "--no-autosquash", "--no-rebase-merges", "--no-update-refs", "--no-autostash", `${oldest}^`,
    ],
    env: [`AIDEA_DROP=${hashes.join(" ")}`, "GIT_EDITOR=true", `GIT_SEQUENCE_EDITOR=${DROP_EDITOR}`],
  };
}

export function dropNoticeLines(subjects) {
  const lines = subjects.slice(0, 10).map((s) => `"${clip(s, 40)}"`);
  return subjects.length > 10 ? [...lines, "..."] : lines;
}

// Must equal CONFIRM_TTL in tree.js; this file imports nothing, so the value is repeated.
const MESSAGE_TTL = 20000;

const isStamped = (answer) => Boolean(answer) && typeof answer === "object" && typeof answer.token === "string" && typeof answer.at === "number";

export function messageSweep(answer, now) {
  if (answer === null || answer === undefined) return false;
  return !isStamped(answer) || now - answer.at >= MESSAGE_TTL;
}

export function clearIfSame(current, received) {
  return isStamped(received) && isStamped(current) && current.token === received.token && current.at === received.at;
}

// A message window whose question `ask` replaced: OK keeps the text as a draft instead of losing it, Cancel drops it,
// and an answer past its lifetime can no longer be taken, so the replaced question is forgotten with it.
export function orphanAnswer(orphaned, answer, now) {
  if (!orphaned || typeof orphaned.token !== "string" || orphaned.token === "") return null;
  if (!isStamped(answer) || answer.token !== orphaned.token) return null;
  if (now - answer.at >= MESSAGE_TTL) return "expire";
  const { message } = answer;
  return typeof message === "string" && utf8Length(message, MESSAGE_LIMIT + 1) <= MESSAGE_LIMIT ? "draft" : "discard";
}

export function withoutAction(notice, id) {
  if (!notice?.actions?.some((a) => a.id === id)) return notice;
  return { ...notice, actions: notice.actions.filter((a) => a.id !== id) };
}

export function repoKeep(repos, { busyRoot, pendingRoot }) {
  const list = repos instanceof Map ? repos.values() : repos;
  const keep = new Set();
  for (const r of list) {
    if (r.smart || r.draft || r.root === busyRoot || r.root === pendingRoot) keep.add(r.root);
  }
  return keep;
}

export function forcePlan(plan) {
  const [first, ...rest] = plan.steps;
  const forced = [first[0], "--discard-changes", ...first.slice(1)];
  return { ...plan, steps: [forced, ...rest] };
}

// --no-track keeps the branch's upstream setting untouched; `switch -C <local> <remote ref>` would repoint it.
export function dropLocalPlan({ local, remote, remoteRef, localHash, remoteHash }) {
  return {
    steps: [["switch", "--no-track", "-C", local, remoteHash]],
    targets: [remoteHash],
    moves: local,
    expect: { local: localHash, remote: remoteHash, remoteRef },
    note: `Switched to ${local} and reset it to ${remote}. It was at ${shortHash(localHash)}`,
  };
}

export function protectedIn(names, remotes) {
  for (const name of names) {
    if (name.endsWith("/HEAD")) continue;
    const split = splitRemote(name, remotes);
    if (split && PROTECTED_BRANCHES.includes(split.branch)) return name;
  }
  return null;
}

// ---- remote sync: upstream, fetch, rebase, push ----

export const upstreamConfigArgs = (branch) => [
  [...READ, "config", "--get", `branch.${branch}.remote`],
  [...READ, "config", "--get", `branch.${branch}.merge`],
];

export function parseUpstream({ remote, merge, tracking }) {
  const remoteName = (remote ?? "").trim();
  const mergeRef = (merge ?? "").trim();
  if (remoteName === ".") return { local: true };
  if (!remoteName || !(tracking ?? "") || !mergeRef.startsWith("refs/heads/")) return null;
  return { remote: remoteName, name: mergeRef.slice("refs/heads/".length), tracking };
}

// FETCH_HEAD is read after the fetch, and fetch.writeFetchHEAD=false in a user's config would leave it stale.
export const fetchBranchArgs = (remote, name) => ["fetch", "--write-fetch-head", remote, `refs/heads/${name}`];
export const fetchIntoArgs = (remote, name, local) => ["fetch", "--write-fetch-head", remote, `refs/heads/${name}:refs/heads/${local}`];

// The default message for merging a bare hash is "Merge commit '<hash>'", so the one git writes for a branch is spelled out.
export const mergeOidArgs = (oid, short, current) => [
  "merge", "--no-autostash", "--no-edit", "-m", `Merge remote-tracking branch '${short}' into ${current}`, oid,
];

// --no-autostash: with rebase.autoStash git hides the changes itself and a failed re-apply still exits 0 with no rebase directory left.
export const rebaseArgs = (oid) => ["rebase", "--merge", "--no-autostash", oid];

// The union of both lists is the set of files with changes; `git diff HEAD` misses a file staged and then deleted from the work tree.
export const changedFilesArgs = () => [
  ["diff", "--cached", "--name-only", "--no-renames", "-z"],
  ["diff", "--name-only", "--no-renames", "-z"],
];

export const gitPathArgs = (name) => [...READ, "rev-parse", "--path-format=absolute", "--git-path", name];

export const REBASE_FILES = ["head-name", "onto", "msgnum", "end", "stopped-sha", "done", "git-rebase-todo"];

const stepWords = (text) => text.split("\n").map((line) => line.trim()).filter((line) => line && !line.startsWith("#")).map((line) => line.split(/\s+/)[0]);

// Buttons are offered only when Continue with GIT_EDITOR=true cannot skip past a step that needs the user: the stopped step
// is a pick and every waiting step is a pick or an update-ref (written when rebase.updateRefs is on, and needs no editor).
export function rebaseProgress(files, refs, { apply = false } = {}) {
  const text = (name) => (typeof files[name] === "string" ? files[name].trim() : null);
  const headName = text("head-name");
  const ontoHash = text("onto");
  const stopped = text("stopped-sha");
  const number = (name) => {
    const value = text(name);
    return value !== null && /^\d+$/.test(value) ? Number(value) : null;
  };
  const named = ontoHash
    ? refs.find((r) => r.kind === "remote" && r.hash === ontoHash) ?? refs.find((r) => r.kind === "local" && r.hash === ontoHash)
    : null;
  const done = typeof files.done === "string" ? stepWords(files.done) : null;
  const todo = typeof files["git-rebase-todo"] === "string" ? stepWords(files["git-rebase-todo"]) : null;
  const readable = headName !== null && ontoHash !== null && text("msgnum") !== null && text("end") !== null;
  return {
    branch: headName === null ? null : headName.replace(/^refs\/heads\//, ""),
    onto: ontoHash === null ? null : named ? named.short : ontoHash.slice(0, 7),
    step: number("msgnum"),
    total: number("end"),
    commit: stopped || null,
    controls: !apply && readable && done !== null && done.at(-1) === "pick" && todo !== null && todo.every((word) => word === "pick" || word === "update-ref"),
  };
}

export const rebaseTitle = (p) => `Rebasing ${p.branch} onto ${p.onto} · ${p.step}/${p.total}`;

const BUSY_REASON = "Another operation is running";
const IN_PROGRESS_REASON = "Finish the operation in progress first";

export function pullLabel(branch, how, max = 62) {
  const head = "Pull into '";
  const tail = `' Using ${how}`;
  if (head.length + branch.length + tail.length <= max) return `${head}${branch}${tail}`;
  const keep = Math.max(2, max - head.length - tail.length - 1);
  const front = Math.ceil(keep / 2);
  const back = keep - front;
  return `${head}${branch.slice(0, front)}…${branch.slice(branch.length - back)}${tail}`;
}

export const menuWidth = (labels) => Math.min(480, Math.max(260, Math.max(0, ...labels.map((l) => l.length)) * 7 + 40));

export function syncMenuState(ref, { head, blocked, inProgress, remotes }) {
  const verdict = (reason) => (reason ? { disabled: true, reason } : { disabled: false, reason: null });
  const common = blocked ? BUSY_REASON : inProgress ? IN_PROGRESS_REASON : null;
  if (ref.kind === "local") {
    const tracksLocal = ref.tracking.startsWith("refs/heads/");
    return {
      update: verdict(common ?? (!ref.tracking ? "No tracking branch" : tracksLocal ? "Tracks a local branch" : null)),
      push: verdict(common ?? (remotes.length === 0 ? "No remotes" : tracksLocal ? "Tracks a local branch" : null)),
    };
  }
  const name = head?.kind === "branch" ? head.branch : "HEAD";
  const pullReason = common ?? (head?.kind === "detached" ? "Check out a branch first" : head?.kind === "unborn" ? "The current branch has no commits yet" : null);
  return {
    pullMerge: { label: pullLabel(name, "Merge"), ...verdict(pullReason) },
    pullRebase: { label: pullLabel(name, "Rebase"), ...verdict(pullReason) },
  };
}

export const PROTECTED_BRANCHES = ["main", "master"];

export function pushTarget({ branch, upstream, remotes }) {
  if (upstream && !upstream.local) return { remote: upstream.remote, name: upstream.name, setUpstream: false };
  if (remotes.length === 0) return null;
  return { remote: remotes.includes("origin") ? "origin" : remotes[0], name: branch, setUpstream: true };
}

// -c applies to this one command only, so asking git where a fetch would land never touches the repo's config.
export const trackingQueryArgs = (branch, target) => [
  "-c", `branch.${branch}.remote=${target.remote}`,
  "-c", `branch.${branch}.merge=refs/heads/${target.name}`,
  "for-each-ref", "--format=%(upstream)", `refs/heads/${branch}`,
];

export const pushUrlArgs = (remote) => [
  [...READ, "remote", "get-url", "--push", "--all", remote],
  [...READ, "remote", "get-url", remote],
];

export const aheadBehindArgs = (trackingOid, source) => [...READ, "rev-list", "--left-right", "--count", `${trackingOid}...${source}`];

export function parseAheadBehind(stdout) {
  const [behind, ahead] = stdout.trim().split(/\s+/).map(Number);
  return { behind, ahead };
}

export const PUSH_LIST_MAX = 500;

export function pushLogArgs(source, { trackingOid = null, remote }) {
  const range = trackingOid ? [`${trackingOid}..${source}`] : [source, "--not", `--remotes=${remote}/*`];
  return [...READ, "log", `--format=${LOG_FORMAT}`, "-n", String(PUSH_LIST_MAX + 1), ...range, "--"];
}

export function pushArgs({ remote, name, source, lease = null }) {
  return ["push", "--porcelain", ...(lease ? [`--force-with-lease=refs/heads/${name}:${lease}`] : []), remote, `${source}:refs/heads/${name}`];
}

const PUSH_REJECTIONS = ["fetch first", "non-fast-forward", "stale info", "failed to lock"];

// Only the line for the pushed ref counts: with several push URLs git prints one block per URL, and a success next to a rejection must not read as success.
export function parsePush(stdout, code, name) {
  const lines = stdout.split("\n").map((line) => line.split("\t")).filter((cols) => cols.length >= 3 && cols[1].endsWith(`:refs/heads/${name}`));
  if (lines.length !== 1) return { ok: false, reason: "other" };
  const [flag, , summary] = lines[0];
  if (flag === "!") {
    const reason = /\(([^()]*)\)\s*$/.exec(summary)?.[1];
    return { ok: false, reason: PUSH_REJECTIONS.includes(reason) ? reason : "other" };
  }
  if ([" ", "*", "=", "+"].includes(flag) && code === 0) return { ok: true, flag };
  return { ok: false, reason: "other" };
}

export function pushState({ branch, remote, name, source, trackingOid, ahead, behind, isNew, separatePush }) {
  const free = { disabled: false, reason: null };
  const idle = { disabled: !separatePush, reason: null };
  const force = PROTECTED_BRANCHES.includes(name) ? { disabled: true, reason: `Force push to "${name}" is prohibited.` } : free;
  const remoteBranch = `${remote}/${name}`;
  const notIn = `${remoteBranch} has ${plural(behind, "commit")} that are not in ${branch}.`;
  if (isNew) return { kind: "new", line: null, push: free, force: { disabled: true, reason: null } };
  if (source === trackingOid || (ahead === 0 && behind === 0)) {
    return { kind: "same", line: "Everything is up to date", push: idle, force: { disabled: true, reason: force.reason } };
  }
  if (ahead > 0 && behind === 0) return { kind: "ahead", line: null, push: free, force };
  if (ahead > 0) return { kind: "diverged", line: notIn, push: free, force };
  return { kind: "behind", line: `Nothing to push. ${notIn}`, push: idle, force };
}

export const setUpstreamSteps = (branch, target) => [
  ["config", `branch.${branch}.remote`, target.remote],
  ["config", `branch.${branch}.merge`, `refs/heads/${target.name}`],
];

// ---- git-script: steps that replay clicks, and what the panel shows after each ----

export const SNAPSHOT_COMMITS = 20;

const nonEmpty = (v) => typeof v === "string" && v.length > 0;

// Each kind lists the keys it takes; any other key makes the step invalid, so a typo cannot be silently ignored.
const STEP_KINDS = {
  select: { keys: ["select"], check: (s) => nonEmpty(s.select) || '"select" must be a full ref name or "HEAD"' },
  commit: {
    keys: ["commit", "with"],
    check: (s) => {
      if (typeof s.commit !== "string" || !/^[0-9a-f]{4,40}$/i.test(s.commit)) return '"commit" must be 4 to 40 hexadecimal characters';
      return s.with === undefined || ["cmd", "shift", "cmd-shift"].includes(s.with) || '"with" must be "cmd", "shift" or "cmd-shift"';
    },
  },
  message: { keys: ["message"], check: (s) => s.message === null || typeof s.message === "string" || '"message" must be text or null' },
  file: { keys: ["file"], check: (s) => nonEmpty(s.file) || '"file" must be a path' },
  menu: {
    keys: ["menu", "item"],
    check: (s) => (s.menu !== "branch" && s.menu !== "commit" ? '"menu" must be "branch" or "commit"' : nonEmpty(s.item) || '"item" must be a menu label'),
  },
  name: { keys: ["name"], check: (s) => s.name === null || typeof s.name === "string" || '"name" must be text or null' },
  button: { keys: ["button"], check: (s) => nonEmpty(s.button) || '"button" must be a button label' },
  search: { keys: ["search"], check: (s) => typeof s.search === "string" || '"search" must be text' },
  reset: { keys: ["reset"], check: (s) => s.reset === null || ["soft", "mixed", "hard", "keep"].includes(s.reset) || '"reset" must be "soft", "mixed", "hard", "keep" or null' },
  confirm: { keys: ["confirm"], check: (s) => typeof s.confirm === "boolean" || '"confirm" must be true or false' },
  rename: {
    keys: ["rename", "unset"],
    check: (s) => {
      if (s.rename !== null && typeof s.rename !== "string") return '"rename" must be text or null';
      return s.unset === undefined || typeof s.unset === "boolean" || '"unset" must be true or false';
    },
  },
  conflict: { keys: ["conflict", "pick"], check: (s) => (nonEmpty(s.conflict) ? nonEmpty(s.pick) || '"pick" must be a button label' : '"conflict" must be a path') },
};

function stepError(step) {
  if (!step || typeof step !== "object" || Array.isArray(step)) return "must be an object";
  const kinds = Object.keys(STEP_KINDS).filter((k) => k in step);
  if (kinds.length !== 1) return `must have exactly one of ${Object.keys(STEP_KINDS).join(", ")}`;
  const kind = STEP_KINDS[kinds[0]];
  const extra = Object.keys(step).filter((k) => !kind.keys.includes(k));
  if (extra.length) return `has unknown key ${extra.map((k) => `"${k}"`).join(", ")}`;
  const ok = kind.check(step);
  return ok === true ? null : ok;
}

export function parseScript(text) {
  let script;
  try { script = JSON.parse(text); } catch (e) { return { error: `not valid JSON (${e.message})` }; }
  if (!script || typeof script !== "object" || !Array.isArray(script.steps)) return { error: 'must be an object with a "steps" array' };
  if (!script.steps.length) return { error: "has no steps" };
  for (const [i, step] of script.steps.entries()) {
    const error = stepError(step);
    if (error) return { error: `step ${i + 1} ${error}` };
  }
  return { steps: script.steps };
}

// An exact label wins, so "Checkout" picks Checkout even where Checkout Revision is also on offer.
export function pickLabel(items, wanted) {
  const labelsOf = (item) => [item.label, item.alias].filter(Boolean);
  const exact = items.filter((item) => labelsOf(item).includes(wanted));
  const found = exact.length ? exact : items.filter((item) => labelsOf(item).some((l) => l.startsWith(wanted)));
  if (found.length === 1) return { item: found[0] };
  const offered = items.map((item) => item.label).join(", ") || "nothing";
  return { error: found.length ? `more than one "${wanted}" (${offered})` : `no "${wanted}" (offered: ${offered})` };
}

export function pickCommit(commits, prefix) {
  const want = prefix.toLowerCase();
  const found = commits.filter((c) => c.hash.startsWith(want));
  if (found.length === 1) return { hash: found[0].hash };
  return { error: found.length ? `more than one loaded commit starts with ${prefix}` : `${prefix} is not among the ${commits.length} loaded commits` };
}

// `visible` false means the window was in the background: operations then skip their refresh, so refs may be stale.
export function scriptSnapshot({
  repo, rows, header, status, busy, bar, noticeButtons, visible, notice = null, pending = null, progress = null, progressButtons = [], progressFiles = [],
}) {
  const n = notice;
  const order = repo.log.commits.map((c) => c.hash);
  const position = (hash) => (order.includes(hash) ? order.indexOf(hash) : order.length);
  const asked = pending && pending.root === repo.root ? pending : null;
  return {
    visible,
    head: repo.head ? { ...repo.head } : null,
    selected: repo.selected,
    commit: repo.commit,
    file: repo.file,
    header,
    status,
    error: repo.error ?? repo.log.error ?? null,
    notice: n ? { level: n.tone, title: n.title, lines: [...n.lines], buttons: [...noticeButtons] } : null,
    picked: [...pickedOf(repo)].sort((a, b) => position(a) - position(b)),
    question: asked
      ? {
        kind: asked.kind,
        message: asked.kind === "reword" || asked.kind === "squash" ? asked.message ?? null : null,
        ...(asked.kind === "deleteBranch" ? { lines: [...(asked.lines ?? [])] } : {}),
      }
      : null,
    progress: progress
      ? {
        kind: progress.kind,
        target: progress.target,
        ...(progress.kind === "rebase" ? { step: progress.step, total: progress.total, controls: progress.controls } : {}),
        conflicts: progress.conflicts.map((c) => ({ path: c.path, stages: [...c.stages] })),
        buttons: [...progressButtons],
        files: progressFiles.map((f) => ({ path: f.path, buttons: f.buttons.map((b) => ({ label: b.label, disabled: b.disabled })) })),
        backup: progress.backup ? { phase: progress.backup.phase, ref: progress.backup.ref } : null,
      }
      : null,
    bar: bar && bar.root === repo.root ? { from: bar.from } : null,
    busy: busy && busy.root === repo.root ? busy.label : null,
    tree: rows.map((row) => treeRowText(row, repo.head)),
    commits: repo.log.commits.slice(0, SNAPSHOT_COMMITS).map((c) => ({
      subject: c.subject, labels: commitLabels(c, repo.byCommit, repo.head).map((l) => l.short), hash: c.hash,
    })),
  };
}
