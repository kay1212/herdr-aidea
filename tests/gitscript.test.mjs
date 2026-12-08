import { test } from "node:test";
import assert from "node:assert/strict";
import {
  parseScript, pickLabel, pickCommit, treeRowText, commitLabels, scriptSnapshot, SNAPSHOT_COMMITS,
  parseRefs, buildTree, flattenTree, refsByCommit,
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
  const repo = repoState({ notice, log: { commits: [], error: "git log failed" } });
  const snap = scriptSnapshot({
    repo, rows: [], header: "h", status: "s", busy: { root: repo.root, label: "Keep Changes" },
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
