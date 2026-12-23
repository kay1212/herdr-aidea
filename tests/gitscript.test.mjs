import { test } from "node:test";
import assert from "node:assert/strict";
import {
  parseScript, pickLabel, pickCommit, treeRowText, commitLabels, scriptSnapshot, SNAPSHOT_COMMITS,
  parseRefs, buildTree, flattenTree, refsByCommit, mergeAvailability, syncMenuState,
  noticeDisabled, discardedPanel, discardedRef,
} from "../mods/aidea/git.js";

const H1 = "1".repeat(40);
const H2 = "2".repeat(40);
const HA = "abc1234" + "0".repeat(33);
const HB = "abc9999" + "0".repeat(33);

test("parseScript：接受每一種步驟", () => {
  const steps = [
    { select: "refs/heads/main" }, { select: "HEAD" }, { commit: "abc1234" }, { file: "src/a.js" },
    { menu: "branch", item: "Checkout" }, { menu: "commit", item: "New Branch" },
    { name: "feature/x" }, { name: null }, { button: "Smart Checkout" }, { search: "" }, { search: "fea" },
    { menu: "commit", item: "Cherry-Pick" }, { button: "Continue" }, { conflict: "src/a.js", pick: "Accept Yours" },
  ];
  assert.deepEqual(parseScript(JSON.stringify({ steps })), { steps });
});

test("parseScript：不是 JSON、沒有 steps、steps 是空的", () => {
  assert.match(parseScript("{").error, /not valid JSON/);
  assert.match(parseScript("[]").error, /"steps"/);
  assert.match(parseScript(JSON.stringify({ steps: {} })).error, /"steps"/);
  assert.match(parseScript(JSON.stringify({ steps: [] })).error, /no steps/);
});

test("parseScript：不認得或形狀不對的步驟，指出第幾步", () => {
  const bad = [
    [{ run: "rm -rf /" }, /step 1/],
    ["select", /step 1/],
    [{ select: "" }, /select/],
    [{ select: "main", commit: H1 }, /exactly one/],
    [{ commit: "xyz" }, /hexadecimal/],
    [{ commit: "abc" }, /hexadecimal/],
    [{ file: 3 }, /file/],
    [{ menu: "tag", item: "Checkout" }, /menu/],
    [{ menu: "branch" }, /item/],
    [{ menu: "branch", item: "" }, /item/],
    [{ item: "Checkout" }, /step 1/],
    [{ name: 5 }, /name/],
    [{ button: "" }, /button/],
    [{ search: null }, /search/],
    [{ conflict: "a.js" }, /pick/],
    [{ conflict: "", pick: "Open" }, /conflict/],
    [{ conflict: "a.js", pick: 3 }, /pick/],
    [{ conflict: "a.js", pick: "Open", button: "Continue" }, /exactly one/],
    [{ conflict: "a.js", pick: "Open", extra: 1 }, /unknown key "extra"/],
  ];
  for (const [step, pattern] of bad) {
    const r = parseScript(JSON.stringify({ steps: [step] }));
    assert.match(r.error, pattern, JSON.stringify(step));
  }
  assert.match(parseScript(JSON.stringify({ steps: [{ select: "HEAD" }, { bogus: 1 }] })).error, /step 2/);
});

test("pickLabel：完全相同優先，否則開頭唯一相符", () => {
  const items = [{ label: "Checkout" }, { label: "Checkout Revision" }, { label: "New Branch from 'main'…" }];
  assert.equal(pickLabel(items, "Checkout").item, items[0]);
  assert.equal(pickLabel(items, "Checkout Rev").item, items[1]);
  assert.equal(pickLabel(items, "New Branch").item, items[2]);
  assert.match(pickLabel(items, "Fetch").error, /no "Fetch"/);
  assert.match(pickLabel(items, "Check").error, /more than one/);
  assert.match(pickLabel([], "Checkout").error, /no "Checkout"/);
});

test("pickLabel：別名也算", () => {
  const items = [{ label: "Fetch" }, { label: "⟳", alias: "Refresh" }, { label: "✕", alias: "Close" }];
  assert.equal(pickLabel(items, "Refresh").item, items[1]);
  assert.equal(pickLabel(items, "⟳").item, items[1]);
  assert.equal(pickLabel(items, "Close").item, items[2]);
});

test("pickCommit：以開頭比對已載入的提交，不分大小寫", () => {
  const commits = [{ hash: HA }, { hash: HB }, { hash: H1 }];
  assert.equal(pickCommit(commits, "ABC1234").hash, HA);
  assert.equal(pickCommit(commits, H1).hash, H1);
  assert.match(pickCommit(commits, "abc").error, /more than one/);
  assert.match(pickCommit(commits, "dead").error, /not among the 3 loaded/);
});

const refs = parseRefs([
  ["refs/heads/main", H1, "", "origin/main", "[ahead 1]", "*"].join("\0"),
  ["refs/heads/feature/x", H2, "", "", "", ""].join("\0"),
  ["refs/remotes/origin/main", H2, "", "", "", ""].join("\0"),
  ["refs/tags/v1", H2, "", "", "", ""].join("\0"),
].join("\n") + "\n");

test("treeRowText：資料夾加斜線，目前分支有圓點，分離 HEAD 寫出雜湊", () => {
  const rows = flattenTree(buildTree(refs, ["origin"]));
  const onBranch = { kind: "branch", branch: "main", hash: H1 };
  assert.deepEqual(rows.map((r) => treeRowText(r, onBranch)), [
    { label: "HEAD", current: false },
    { label: "Local", current: false },
    { label: "feature/", current: false },
    { label: "x", current: false },
    { label: "main", current: true },
    { label: "Remote", current: false },
    { label: "origin", current: false },
    { label: "main", current: false },
  ]);
  assert.deepEqual(treeRowText(rows[0], { kind: "detached", hash: H2 }), { label: `HEAD (detached at ${H2.slice(0, 7)})`, current: true });
});

test("commitLabels：分離 HEAD 時目前的提交多一個 HEAD 標籤", () => {
  const byCommit = refsByCommit(refs);
  const commit = { hash: H2 };
  assert.deepEqual(commitLabels(commit, byCommit, { kind: "branch", branch: "main", hash: H1 }).map((l) => l.short), ["feature/x", "origin/main", "v1"]);
  assert.deepEqual(commitLabels(commit, byCommit, { kind: "detached", hash: H2 }).map((l) => l.short), ["HEAD", "feature/x", "origin/main", "v1"]);
  assert.deepEqual(commitLabels({ hash: "f".repeat(40) }, byCommit, null), []);
});

function repoState(overrides = {}) {
  const tree = buildTree(refs, ["origin"]);
  return {
    root: "/path/to/project",
    head: { kind: "branch", branch: "main", hash: H1 },
    selected: "refs/heads/feature/x",
    commit: H2,
    file: "a.js",
    error: null,
    notice: null,
    tree,
    collapsed: new Set(),
    query: "",
    byCommit: refsByCommit(refs),
    log: { commits: [{ hash: H2, subject: "two" }, { hash: H1, subject: "one" }], error: null },
    ...overrides,
  };
}

test("scriptSnapshot：畫面上看得到的東西", () => {
  const repo = repoState();
  const rows = flattenTree(repo.tree, { collapsed: repo.collapsed, query: repo.query });
  const snap = scriptSnapshot({ repo, rows, header: "main", status: "~/project", busy: null, bar: null, noticeButtons: [], visible: true });
  assert.deepEqual(snap, {
    visible: true,
    head: { kind: "branch", branch: "main", hash: H1 },
    selected: "refs/heads/feature/x",
    commit: H2,
    file: "a.js",
    header: "main",
    status: "~/project",
    error: null,
    notice: null,
    picked: [H2],
    question: null,
    progress: null,
    bar: null,
    busy: null,
    tree: [
      { label: "HEAD", current: false },
      { label: "Local", current: false },
      { label: "feature/", current: false },
      { label: "x", current: false },
      { label: "main", current: true },
      { label: "Remote", current: false },
      { label: "origin", current: false },
      { label: "main", current: false },
    ],
    commits: [
      { subject: "two", labels: ["feature/x", "origin/main", "v1"], hash: H2 },
      { subject: "one", labels: ["main"], hash: H1 },
    ],
  });
});

test("scriptSnapshot：訊息區、新分支輸入列、執行中、讀取錯誤", () => {
  const notice = { tone: "conflict", title: "Switched", lines: ["a", "b"], actions: [{ label: "Keep Changes" }], closable: false };
  const repo = repoState({ log: { commits: [], error: "git log failed" } });
  const snap = scriptSnapshot({
    repo, notice, rows: [], header: "h", status: "s", busy: { root: repo.root, label: "Keep Changes" },
    bar: { root: repo.root, from: "'main'" }, noticeButtons: ["Keep Changes", "Roll Back"],
  });
  assert.deepEqual(snap.notice, { level: "conflict", title: "Switched", lines: ["a", "b"], buttons: ["Keep Changes", "Roll Back"] });
  assert.deepEqual(snap.bar, { from: "'main'" });
  assert.equal(snap.busy, "Keep Changes");
  assert.equal(snap.error, "git log failed");
  assert.notEqual(snap.notice.lines, notice.lines);
});

test("scriptSnapshot：別的 repo 的輸入列與操作不算這個 repo 的", () => {
  const repo = repoState();
  const snap = scriptSnapshot({ repo, rows: [], header: "", status: "", busy: { root: "/other", label: "x" }, bar: { root: "/other", from: "x" }, noticeButtons: [] });
  assert.equal(snap.bar, null);
  assert.equal(snap.busy, null);
});

test("scriptSnapshot：提交只取前幾筆，讀取 ref 的錯誤優先", () => {
  const commits = Array.from({ length: SNAPSHOT_COMMITS + 5 }, (_, i) => ({ hash: String(i).padStart(40, "0"), subject: `c${i}` }));
  const repo = repoState({ error: "refs failed", log: { commits, error: "log failed" } });
  const snap = scriptSnapshot({ repo, rows: [], header: "", status: "", busy: null, bar: null, noticeButtons: [] });
  assert.equal(SNAPSHOT_COMMITS, 20);
  assert.equal(snap.commits.length, 20);
  assert.equal(snap.commits[19].subject, "c19");
  assert.equal(snap.error, "refs failed");
});

test("scriptSnapshot：進行中提示的種類、對象、衝突檔案、按鈕與備份", () => {
  const progress = {
    kind: "cherry-pick",
    target: "abc1234",
    conflicts: [{ path: "a.txt", stages: [1, 2, 3] }, { path: "b.txt", stages: [1, 2] }],
    backup: { ref: "refs/aidea/apply/saved/cherry-pick-t", hash: H1, phase: "saved", op: "cherry-pick", token: "t", kept: false },
    files: [{ path: "a.txt", buttons: [{ label: "Open" }] }],
  };
  const snap = scriptSnapshot({
    repo: repoState(), rows: [], header: "", status: "", busy: null, bar: null, noticeButtons: [],
    progress, progressButtons: ["Continue", "Skip", "Abort"],
  });
  assert.deepEqual(snap.progress, {
    kind: "cherry-pick",
    target: "abc1234",
    conflicts: [{ path: "a.txt", stages: [1, 2, 3] }, { path: "b.txt", stages: [1, 2] }],
    buttons: ["Continue", "Skip", "Abort"],
    files: [],
    backup: { phase: "saved", ref: "refs/aidea/apply/saved/cherry-pick-t" },
  });
  assert.notEqual(snap.progress.conflicts[0].stages, progress.conflicts[0].stages);
});

test("scriptSnapshot：放回衝突的畫面沒有進行中的操作，也沒有對象", () => {
  const progress = {
    kind: "restore",
    target: null,
    conflicts: [{ path: "a.txt", stages: [2, 3] }],
    backup: { ref: "refs/aidea/apply/restoring/merge-t", hash: H1, phase: "restoring" },
  };
  const snap = scriptSnapshot({
    repo: repoState(), rows: [], header: "", status: "", busy: null, bar: null, noticeButtons: [],
    progress, progressButtons: ["Done"],
  });
  assert.equal(snap.progress.kind, "restore");
  assert.equal(snap.progress.target, null);
  assert.deepEqual(snap.progress.buttons, ["Done"]);
  assert.deepEqual(snap.progress.backup, { phase: "restoring", ref: "refs/aidea/apply/restoring/merge-t" });
});

test("scriptSnapshot：沒有進行中的操作時 progress 是 null，備份只有 saved 時仍會出現", () => {
  const none = scriptSnapshot({ repo: repoState(), rows: [], header: "", status: "", busy: null, bar: null, noticeButtons: [] });
  assert.equal(none.progress, null);
  const saved = scriptSnapshot({
    repo: repoState(), rows: [], header: "", status: "", busy: null, bar: null, noticeButtons: [],
    progress: { kind: "saved", target: null, conflicts: [], backup: { ref: "refs/aidea/apply/saved/revert-t", phase: "saved" } },
    progressButtons: ["Restore Changes"],
  });
  assert.deepEqual(saved.progress.conflicts, []);
  assert.deepEqual(saved.progress.buttons, ["Restore Changes"]);
});

test("pickLabel：進行中提示的整體按鈕與衝突檔案的按鈕都用同一套比對", () => {
  const buttons = [{ label: "Continue" }, { label: "Skip" }, { label: "Abort" }, { label: "✕", alias: "Close" }];
  assert.equal(pickLabel(buttons, "Abort").item, buttons[2]);
  const file = [{ label: "Open" }, { label: "Accept Yours" }, { label: "Accept Theirs" }];
  assert.equal(pickLabel(file, "Accept Yours").item, file[1]);
  assert.match(pickLabel(file, "Accept").error, /more than one/);
  assert.match(pickLabel(file, "Keep Committed").error, /no "Keep Committed"/);
});

// Mirrors how gitscript.js hands the per-file buttons of gitactions.js to the snapshot.
const fileButtons = (entry, labels) => {
  const merge = mergeAvailability(entry);
  return [{ label: "Open" }, { label: "Merge…", disabled: !merge.ok }, ...labels.map((label) => ({ label }))];
};

const filesSnapshot = (kind, entries, labels) => scriptSnapshot({
  repo: repoState(), rows: [], header: "", status: "", busy: null, bar: null, noticeButtons: [],
  progress: { kind, target: kind === "restore" ? null : "abc1234", conflicts: entries, backup: null },
  progressButtons: [],
  progressFiles: entries.map((e) => ({
    path: e.path, buttons: fileButtons(e, labels).map((b) => ({ label: b.label, disabled: Boolean(b.disabled) })),
  })),
});

const regular = { 1: "100644", 2: "100644", 3: "100644" };

test("scriptSnapshot：merge 衝突的檔案按鈕依序是 Open、Merge…、Accept Yours、Accept Theirs", () => {
  const snap = filesSnapshot("merge", [{ path: "a.txt", stages: [1, 2, 3], oids: {}, modes: regular }], ["Accept Yours", "Accept Theirs"]);
  assert.deepEqual(snap.progress.files[0].buttons.map((b) => b.label), ["Open", "Merge…", "Accept Yours", "Accept Theirs"]);
  assert.equal(snap.progress.files[0].buttons[1].disabled, false);
});

test("scriptSnapshot：一邊刪除的檔案 Merge… 是停用的", () => {
  const snap = filesSnapshot("merge", [{ path: "gone.txt", stages: [1, 2], oids: {}, modes: { 1: "100644", 2: "100644" } }], ["Accept Yours", "Accept Theirs"]);
  assert.deepEqual(snap.progress.files[0].buttons[1], { label: "Merge…", disabled: true });
});

test("scriptSnapshot：放回衝突的檔案按鈕依序是 Open、Merge…、Keep My Changes、Keep Committed", () => {
  const snap = filesSnapshot("restore", [{ path: "a.txt", stages: [1, 2, 3], oids: {}, modes: regular }], ["Keep My Changes", "Keep Committed"]);
  assert.deepEqual(snap.progress.files[0].buttons.map((b) => b.label), ["Open", "Merge…", "Keep My Changes", "Keep Committed"]);
});

// Mirrors how gitactions.js turns syncMenuState into menu items for the script's `menu` step.
const syncItems = (ref, state) => (ref.kind === "local"
  ? [{ id: "update", label: "Update", ...state.update }, { id: "push", label: "Push…", ...state.push }]
  : [{ id: "pullMerge", ...state.pullMerge }, { id: "pullRebase", ...state.pullRebase }]);

const localRef = { kind: "local", short: "feature", tracking: "refs/remotes/origin/feature", current: false };
const remoteRef = { kind: "remote", short: "origin/feature", tracking: "", current: false };
const onMain = { kind: "branch", branch: "main", hash: H1 };

test("scriptSnapshot 的選單項目：本地分支的 Update 與 Push… 用完整標籤選得到，停用有原因", () => {
  const free = syncMenuState(localRef, { head: onMain, blocked: false, inProgress: false, remotes: ["origin"] });
  const items = syncItems(localRef, free);
  assert.equal(pickLabel(items, "Update").item.id, "update");
  assert.equal(pickLabel(items, "Push…").item.id, "push");
  assert.equal(pickLabel(items, "Push").item.id, "push");
  const busy = syncMenuState(localRef, { head: onMain, blocked: true, inProgress: false, remotes: ["origin"] });
  assert.deepEqual(syncItems(localRef, busy).map((i) => [i.disabled, i.reason]), [[true, "Another operation is running"], [true, "Another operation is running"]]);
  const none = syncMenuState({ ...localRef, tracking: "" }, { head: onMain, blocked: false, inProgress: false, remotes: [] });
  assert.deepEqual(syncItems(localRef, none).map((i) => i.reason), ["No tracking branch", "No remotes"]);
});

test("scriptSnapshot 的選單項目：遠端分支的兩個 Pull 用 Merge、Rebase 區分", () => {
  const free = syncMenuState(remoteRef, { head: onMain, blocked: false, inProgress: false, remotes: ["origin"] });
  const items = syncItems(remoteRef, free);
  assert.deepEqual(items.map((i) => i.label), ["Pull into 'main' Using Merge", "Pull into 'main' Using Rebase"]);
  assert.equal(pickLabel(items, "Pull into 'main' Using Rebase").item.id, "pullRebase");
  assert.match(pickLabel(items, "Pull").error, /more than one/);
  const detached = syncMenuState(remoteRef, { head: { kind: "detached", hash: H1 }, blocked: false, inProgress: false, remotes: ["origin"] });
  assert.deepEqual(syncItems(remoteRef, detached).map((i) => i.reason), ["Check out a branch first", "Check out a branch first"]);
});

const rebaseSnapshot = (extra) => scriptSnapshot({
  repo: repoState(), rows: [], header: "", status: "", busy: null, bar: null, noticeButtons: [],
  progress: { kind: "rebase", target: null, conflicts: [], backup: null, branch: "feature", onto: "origin/main", step: 2, total: 5, commit: null, ...extra.progress },
  progressButtons: extra.buttons ?? [],
  progressFiles: extra.files ?? [],
});

test("scriptSnapshot：rebase 進行中帶 step、total、controls 與三個按鈕", () => {
  const entry = { path: "a.txt", stages: [1, 2, 3], oids: {}, modes: regular };
  const snap = rebaseSnapshot({
    progress: { controls: true, conflicts: [entry] },
    buttons: ["Continue", "Skip", "Abort"],
    files: [{ path: "a.txt", buttons: fileButtons(entry, ["Accept Yours", "Accept Theirs"]).map((b) => ({ label: b.label, disabled: Boolean(b.disabled) })) }],
  });
  assert.equal(snap.progress.kind, "rebase");
  assert.equal(snap.progress.step, 2);
  assert.equal(snap.progress.total, 5);
  assert.equal(snap.progress.controls, true);
  assert.deepEqual(snap.progress.buttons, ["Continue", "Skip", "Abort"]);
  assert.deepEqual(snap.progress.files[0].buttons.map((b) => b.label), ["Open", "Merge…", "Accept Yours", "Accept Theirs"]);
});

test("scriptSnapshot：rebase 的 controls 是 false 時沒有按鈕、files 是空的", () => {
  const snap = rebaseSnapshot({ progress: { controls: false } });
  assert.equal(snap.progress.controls, false);
  assert.deepEqual(snap.progress.buttons, []);
  assert.deepEqual(snap.progress.files, []);
});

test("scriptSnapshot：其他種類的進行中提示沒有 step、total、controls", () => {
  const snap = filesSnapshot("merge", [], []);
  assert.equal("controls" in snap.progress, false);
});

const NOTICE_BUTTONS = {
  "Smart Checkout": {},
  "Don't Checkout": { safe: true },
  "Keep Changes": { safe: true, writes: true },
  "Roll Back": { safe: true, writes: true },
  "Show Files": { safe: true },
  "Stash Changes and Retry": {},
  "Force Checkout": {},
  "Hard Reset": {},
  "Undo": {},
  "Rebase onto Remote": {},
  "Drop Local Commits": {},
  "Don't Reset": { safe: true },
  "Cancel": { safe: true },
};

test("訊息區的按鈕：有操作進行中時只有標 safe 的可用", () => {
  const state = { busy: false, inProgress: true, backupsBlocked: false };
  for (const [label, flags] of Object.entries(NOTICE_BUTTONS)) {
    assert.equal(noticeDisabled(flags, state), !flags.safe, label);
  }
});

test("訊息區的按鈕：備份讀取有問題時，會動 repo 的停用，只讀的不受影響", () => {
  const state = { busy: false, inProgress: false, backupsBlocked: true };
  for (const [label, flags] of Object.entries(NOTICE_BUTTONS)) {
    assert.equal(noticeDisabled(flags, state), !flags.safe || Boolean(flags.writes), label);
  }
  assert.equal(noticeDisabled(NOTICE_BUTTONS["Keep Changes"], state), true);
  assert.equal(noticeDisabled(NOTICE_BUTTONS["Show Files"], state), false);
});

test("訊息區的按鈕：沒有任何阻擋時全部可用，執行中全部停用", () => {
  const free = { busy: false, inProgress: false, backupsBlocked: false };
  for (const [label, flags] of Object.entries(NOTICE_BUTTONS)) {
    assert.equal(noticeDisabled(flags, free), false, label);
    assert.equal(noticeDisabled(flags, { ...free, busy: true }), true, label);
  }
});

test("兩份 discarded 備份時只有最新的一份拿到 Restore Changes 與 Delete Backup", () => {
  const items = [
    { ref: discardedRef("reset", "new"), hash: H1, op: "reset", token: "new" },
    { ref: discardedRef("checkout", "old"), hash: H2, op: "checkout", token: "old" },
  ];
  const { current, older } = discardedPanel(items);
  assert.equal(current.ref, items[0].ref);
  assert.deepEqual(older.map((d) => d.ref), [items[1].ref]);
});

const DRAFT_ROW = { tone: "info", title: "Commit message not applied", lines: [], closable: false };
const baseSnapshot = (extra = {}) => ({ rows: [], header: "", status: "", busy: null, bar: null, noticeButtons: [], ...extra });
const listed = [{ hash: H1, subject: "one" }, { hash: H2, subject: "two" }, { hash: HA, subject: "three" }];

test("scriptSnapshot：picked 依清單順序，不依點擊順序", () => {
  const repo = repoState({ log: { commits: listed, error: null }, picked: [HA, H1], commit: H1 });
  assert.deepEqual(scriptSnapshot(baseSnapshot({ repo })).picked, [H1, HA]);
  assert.equal(scriptSnapshot(baseSnapshot({ repo })).commit, H1);
});

test("scriptSnapshot：picked 是空的時退回焦點提交，都沒有時是空陣列", () => {
  const single = repoState({ log: { commits: listed, error: null }, picked: [], commit: H2 });
  assert.deepEqual(scriptSnapshot(baseSnapshot({ repo: single })).picked, [H2]);
  const empty = repoState({ log: { commits: listed, error: null }, picked: [], commit: null });
  assert.deepEqual(scriptSnapshot(baseSnapshot({ repo: empty })).picked, []);
});

test("scriptSnapshot：question 只在 pending.root 相符時出現", () => {
  const repo = repoState();
  const ask = (pending) => scriptSnapshot(baseSnapshot({ repo, pending })).question;
  assert.equal(ask(null), null);
  assert.equal(ask({ kind: "reword", root: "/elsewhere", message: "x" }), null);
  assert.deepEqual(ask({ kind: "reword", root: repo.root, message: "subject\nbody\n" }), { kind: "reword", message: "subject\nbody\n" });
  assert.deepEqual(ask({ kind: "squash", root: repo.root, message: "C\n\n\nB" }), { kind: "squash", message: "C\n\n\nB" });
  for (const kind of ["rewordRoot", "drop", "reset", "deleteBackup"]) {
    assert.deepEqual(ask({ kind, root: repo.root, message: "ignored" }), { kind, message: null }, kind);
  }
});

test("scriptSnapshot：notice 以傳入的為準，不讀 repo.notice", () => {
  const repo = repoState({ notice: null });
  const snap = scriptSnapshot(baseSnapshot({ repo, notice: DRAFT_ROW, noticeButtons: ["Reopen Message…"] }));
  assert.deepEqual(snap.notice, { level: "info", title: "Commit message not applied", lines: [], buttons: ["Reopen Message…"] });
  const stale = repoState({ notice: { tone: "error", title: "old", lines: [], actions: [], closable: true } });
  assert.equal(scriptSnapshot(baseSnapshot({ repo: stale })).notice, null);
});

test("parseScript：rename 步驟", () => {
  const ok = (step) => assert.deepEqual(parseScript(JSON.stringify({ steps: [step] })).steps, [step]);
  ok({ rename: "new-name" });
  ok({ rename: "new-name", unset: true });
  ok({ rename: "new-name", unset: false });
  ok({ rename: null });
  ok({ rename: null, unset: true });
  const bad = (step) => assert.match(parseScript(JSON.stringify({ steps: [step] })).error, /^step 1 /);
  bad({ rename: 5 });
  bad({ rename: true });
  bad({ rename: ["a"] });
  bad({ rename: "a", unset: "yes" });
  bad({ rename: "a", unset: 1 });
  bad({ rename: "a", unset: null });
  bad({ rename: "a", extra: 1 });
  bad({ unset: true });
  bad({ rename: "a", name: "b" });
});

test("scriptSnapshot：question.lines 只在 deleteBranch 出現", () => {
  const repo = repoState();
  const ask = (pending) => scriptSnapshot(baseSnapshot({ repo, pending })).question;
  const lines = ["abc1234 subject", "..."];
  assert.deepEqual(ask({ kind: "deleteBranch", root: repo.root, lines }), { kind: "deleteBranch", message: null, lines });
  assert.deepEqual(ask({ kind: "deleteBranch", root: repo.root }), { kind: "deleteBranch", message: null, lines: [] });
  assert.deepEqual(ask({ kind: "rename", root: repo.root, lines }), { kind: "rename", message: null });
  assert.deepEqual(ask({ kind: "drop", root: repo.root, lines }), { kind: "drop", message: null });
  const copy = ["x"];
  const snap = ask({ kind: "deleteBranch", root: repo.root, lines: copy });
  copy.push("y");
  assert.deepEqual(snap.lines, ["x"]);
});
