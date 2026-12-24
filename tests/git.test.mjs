import { test } from "node:test";
import assert from "node:assert/strict";
import {
  PAGE, refsArgs, remotesArgs, headArgs, logArgs, showArgs, filesArgs, fileDiffArgs,
  parseRefs, splitRemote, refsByCommit, headState, parseLog, parseShow, parseNumstat, diffRows, fileDiffRows, diffFailure, diffTitle, formatDate,
  buildTree, flattenTree, nextPage,
  checkoutPlan, aheadArgs, newBranchPlan, detachPlan, fetchArgs, blockedBy, indexOnly,
  fileAtArgs, fileRows, absentAt, revisionTitle, FILE_MAX_LINES,
  applyArgs, mergeArgs, sequenceArgs, acceptSteps, blockedFiles, parseUnmerged, progressState, progressArgs, resolvable, hasConflictMarkers,
  backupInfo, backupRef, commitMenuState, mergeMenuState, parseScript, scriptSnapshot,
  literal, unmergedPathArgs, conflictIdentity, mergeAvailability, blobSizeArgs, blobArgs, filteredBlobArgs, blobDiffArgs, attrArgs, parseAttrs, resolveArgs,
  upstreamConfigArgs, parseUpstream, fetchBranchArgs, fetchIntoArgs, mergeOidArgs, rebaseArgs, changedFilesArgs, gitPathArgs,
  REBASE_FILES, rebaseProgress, rebaseTitle, syncMenuState, pullLabel, menuWidth,
  OUTPUT_LIMIT, outputMayBeCut, foldPath, pathClashes, clip, resetArgs, dropArgs, rebaseOntoArgs, forcePlan, dropLocalPlan, protectedIn,
  discardedRef, discardedInfo, classifyBackups, backupsBlocked, backupsFingerprint, pickAutoRestore, noticeDisabled, discardedPanel,
  PROTECTED_BRANCHES, pushTarget, trackingQueryArgs, pushUrlArgs, aheadBehindArgs, parseAheadBehind, PUSH_LIST_MAX, pushLogArgs, pushArgs, parsePush, pushState, setUpstreamSteps,
  pickClick, pickRetain, pickedOf, selectionShape, parseParents, selectionMenuState, parseCommitObject, rewriteBlock, MESSAGE_LIMIT, utf8Length,
  cleanMessage, squashMessage, rewriteMap, parseGitVersion, versionAtLeast, DROP_EDITOR, dropNoticeLines, messageSweep, clearIfSame, withoutAction, repoKeep,
  orphanAnswer,
  branchMenuState, cleanBranchTyping, cleanBranchName, validBranchName, renameError, caseTwin, targetClash, sourceClash,
  parseBranchList, parseWorktreeHeads, parseConfigValues, baseLabel, unmergedLines,
  deletedNotice, deleteFailure, restoreFailure, renameFailure, BUSY_STATUS, deletingStatus, renamingStatus, restoringStatus, renamedStatus, restoredStatus,
} from "../mods/aidea/git.js";
import { touch, pickEviction } from "../mods/aidea/dock.js";

const H1 = "1".repeat(40);
const H2 = "2".repeat(40);
const H3 = "3".repeat(40);
const H4 = "4".repeat(40);
const refLine = (name, obj, deref = "", upstream = "", track = "", head = "", tracking = "") =>
  [name, obj, deref, upstream, track, head, tracking].join("\0");
const refOut = (...lines) => lines.join("\n") + "\n";

test("讀取用的參數都以 --no-optional-locks 開頭", () => {
  const all = [refsArgs(), remotesArgs(), ...headArgs(), logArgs("HEAD", 0), showArgs(H1), filesArgs(H1), fileDiffArgs(H1, "a.js"), aheadArgs("refs/remotes/o/x", "refs/heads/x")];
  for (const args of all) assert.equal(args[0], "--no-optional-locks");
});

test("參數的內容", () => {
  assert.equal(PAGE, 200);
  assert.deepEqual(refsArgs().slice(1, 3), ["for-each-ref", "--format=%(refname)%00%(objectname)%00%(*objectname)%00%(upstream:short)%00%(upstream:track)%00%(HEAD)%00%(upstream)"]);
  assert.deepEqual(refsArgs().slice(3), ["refs/heads", "refs/remotes", "refs/tags"]);
  assert.deepEqual(remotesArgs(), ["--no-optional-locks", "remote"]);
  const [sym, rev] = headArgs();
  assert.deepEqual(sym, ["--no-optional-locks", "symbolic-ref", "-q", "--short", "HEAD"]);
  assert.deepEqual(rev, ["--no-optional-locks", "rev-parse", "-q", "--verify", "HEAD"]);
  assert.deepEqual(logArgs("refs/heads/main", 400), ["--no-optional-locks", "log", "--format=%H%x00%P%x00%an%x00%at%x00%s%x1e", "-n", "200", "--skip=400", "refs/heads/main", "--"]);
  assert.deepEqual(showArgs(H1), ["--no-optional-locks", "show", "-s", "--format=%H%x00%P%x00%an%x00%ae%x00%at%x00%B", H1]);
  assert.deepEqual(filesArgs(H1), ["--no-optional-locks", "show", "--format=", "--numstat", "-z", "--no-renames", "--diff-merges=first-parent", H1]);
  assert.deepEqual(fileDiffArgs(H1, "src/a b.js"), ["--no-optional-locks", "show", "--format=", "--no-ext-diff", "--no-textconv", "--no-color", "--diff-merges=first-parent", H1, "--", "src/a b.js"]);
  assert.deepEqual(aheadArgs("refs/remotes/origin/x", "refs/heads/x"), ["--no-optional-locks", "rev-list", "--count", "refs/remotes/origin/x..refs/heads/x"]);
  assert.deepEqual(fetchArgs(), ["fetch", "--all", "--prune"]);
});

test("parseRefs：本地、遠端、輕量標籤、目前分支", () => {
  const refs = parseRefs(refOut(
    refLine("refs/heads/main", H1, "", "origin/main", "", "*", "refs/remotes/origin/main"),
    refLine("refs/heads/feature/x", H2),
    refLine("refs/remotes/origin/main", H1),
    refLine("refs/tags/v1", H3),
  ));
  assert.deepEqual(refs, [
    { kind: "local", name: "refs/heads/main", short: "main", hash: H1, upstream: "origin/main", tracking: "refs/remotes/origin/main", ahead: 0, behind: 0, gone: false, current: true },
    { kind: "local", name: "refs/heads/feature/x", short: "feature/x", hash: H2, upstream: "", tracking: "", ahead: 0, behind: 0, gone: false, current: false },
    { kind: "remote", name: "refs/remotes/origin/main", short: "origin/main", hash: H1, upstream: "", tracking: "", ahead: 0, behind: 0, gone: false, current: false },
    { kind: "tag", name: "refs/tags/v1", short: "v1", hash: H3, upstream: "", tracking: "", ahead: 0, behind: 0, gone: false, current: false },
  ]);
});

test("parseRefs：附註標籤取它指向的提交，不是 tag 物件", () => {
  const [tag] = parseRefs(refOut(refLine("refs/tags/v2", H4, H1)));
  assert.equal(tag.hash, H1);
});

test("parseRefs：上游的領先與落後", () => {
  const out = refOut(
    refLine("refs/heads/a", H1, "", "origin/a", "[ahead 2, behind 3]"),
    refLine("refs/heads/b", H1, "", "origin/b", "[ahead 4]"),
    refLine("refs/heads/c", H1, "", "origin/c", "[behind 5]"),
    refLine("refs/heads/d", H1, "", "origin/d", "[gone]"),
    refLine("refs/heads/e", H1, "", "origin/e", ""),
  );
  const [a, b, c, d, e] = parseRefs(out);
  assert.deepEqual([a.ahead, a.behind], [2, 3]);
  assert.deepEqual([b.ahead, b.behind], [4, 0]);
  assert.deepEqual([c.ahead, c.behind], [0, 5]);
  assert.deepEqual([d.gone, d.ahead, d.behind], [true, 0, 0]);
  assert.deepEqual([e.gone, e.ahead, e.behind], [false, 0, 0]);
});

test("parseRefs：遠端的 HEAD 指標不列出，空輸出是空陣列", () => {
  const refs = parseRefs(refOut(refLine("refs/remotes/origin/HEAD", H1), refLine("refs/remotes/origin/main", H1)));
  assert.deepEqual(refs.map((r) => r.short), ["origin/main"]);
  assert.deepEqual(parseRefs(""), []);
});

test("splitRemote：遠端名稱有斜線、一個遠端是另一個的前綴", () => {
  assert.deepEqual(splitRemote("origin/feature/x", ["origin"]), { remote: "origin", branch: "feature/x" });
  assert.deepEqual(splitRemote("team/origin/feature/y", ["origin", "team/origin"]), { remote: "team/origin", branch: "feature/y" });
  assert.deepEqual(splitRemote("team/origin/x", ["team", "team/origin"]), { remote: "team/origin", branch: "x" });
  assert.deepEqual(splitRemote("team/x", ["team", "team/origin"]), { remote: "team", branch: "x" });
  assert.equal(splitRemote("other/x", ["origin"]), null);
});

test("refsByCommit：同一個提交的分支與標籤，本地在前、再遠端、再標籤", () => {
  const refs = parseRefs(refOut(
    refLine("refs/tags/v1", H4, H1),
    refLine("refs/remotes/origin/main", H1),
    refLine("refs/heads/main", H1, "", "", "", "*"),
    refLine("refs/heads/other", H2),
  ));
  const map = refsByCommit(refs);
  assert.deepEqual(map.get(H1), [
    { short: "main", kind: "local", current: true },
    { short: "origin/main", kind: "remote", current: false },
    { short: "v1", kind: "tag", current: false },
  ]);
  assert.deepEqual(map.get(H2), [{ short: "other", kind: "local", current: false }]);
  assert.equal(map.get(H3), undefined);
});

test("headState：在分支上、分離 HEAD、還沒有任何提交", () => {
  assert.deepEqual(headState({ code: 0, stdout: "main\n" }, { code: 0, stdout: `${H1}\n` }), { kind: "branch", branch: "main", hash: H1 });
  assert.deepEqual(headState({ code: 1, stdout: "" }, { code: 0, stdout: `${H1}\n` }), { kind: "detached", hash: H1 });
  assert.deepEqual(headState({ code: 0, stdout: "main\n" }, { code: 1, stdout: "" }), { kind: "unborn", branch: "main" });
});

test("parseLog：一般、tab 與引號與非 ASCII、沒有父提交、多個父提交", () => {
  const rec = (h, p, a, t, s) => [h, p, a, t, s].join("\0") + "\x1e";
  const out = [
    rec(H1, `${H2} ${H3}`, "kay", "1700000000", "Merge \"x\"\tand 中文"),
    rec(H2, H4, "mia", "1700000100", "fix: a"),
    rec(H4, "", "sam", "1700000200", "root"),
  ].join("\n") + "\n";
  assert.deepEqual(parseLog(out), [
    { hash: H1, parents: [H2, H3], author: "kay", time: 1700000000, subject: "Merge \"x\"\tand 中文" },
    { hash: H2, parents: [H4], author: "mia", time: 1700000100, subject: "fix: a" },
    { hash: H4, parents: [], author: "sam", time: 1700000200, subject: "root" },
  ]);
});

test("parseLog：空輸出、最後一筆後面沒有換行", () => {
  assert.deepEqual(parseLog(""), []);
  assert.deepEqual(parseLog("\n"), []);
  const one = [H1, "", "kay", "5", "s"].join("\0") + "\x1e";
  assert.equal(parseLog(one).length, 1);
});

test("parseShow：訊息有多行與 NUL 以外的任何字元", () => {
  const out = [H1, `${H2}`, "kay", "kay@example.com", "1700000000", "subject\n\nbody line\twith tab\n"].join("\0");
  assert.deepEqual(parseShow(out), { hash: H1, parents: [H2], author: "kay", email: "kay@example.com", time: 1700000000, message: "subject\n\nbody line\twith tab" });
});

test("parseNumstat：一般檔、二進位檔、路徑有空白與非 ASCII、空輸出", () => {
  const out = "3\t1\tsrc/a b.js\0-\t-\timg/圖.png\0" + "20\t0\tnew.txt\0";
  assert.deepEqual(parseNumstat(out), [
    { path: "src/a b.js", add: 3, del: 1, binary: false },
    { path: "img/圖.png", add: 0, del: 0, binary: true },
    { path: "new.txt", add: 20, del: 0, binary: false },
  ]);
  assert.deepEqual(parseNumstat(""), []);
});

test("diffRows：行號、@@、換行提示、tab", () => {
  const rows = diffRows([
    "diff --git a/a.js b/a.js",
    "index 1..2 100644",
    "--- a/a.js",
    "+++ b/a.js",
    "@@ -10,3 +10,4 @@ fn",
    " keep",
    "-gone",
    "+new\tx",
    "+more",
    "\\ No newline at end of file",
  ]);
  assert.deepEqual(rows, [
    { kind: "@", text: "@@ -10,3 +10,4 @@ fn" },
    { kind: " ", old: 10, new: 10, text: "keep" },
    { kind: "-", old: 11, text: "gone" },
    { kind: "+", new: 11, text: "new x" },
    { kind: "+", new: 12, text: "more" },
    { kind: "", text: "\\ No newline at end of file" },
  ]);
});

test("diffRows：第二個 hunk 的行號重新開始，空白的內容用一個空白撐住", () => {
  const rows = diffRows(["@@ -1 +1 @@", "+", "@@ -50,2 +60,2 @@", " x"]);
  assert.deepEqual(rows.map((r) => [r.old, r.new]), [[undefined, undefined], [undefined, 1], [undefined, undefined], [50, 60]]);
  assert.equal(rows[1].text, " ");
});

test("diffRows：舊行號與新行號各自往下數", () => {
  const rows = diffRows(["@@ -3,3 +7,3 @@", " a", "-b", "-c", "+d", " e"]);
  assert.deepEqual(rows.slice(1).map((r) => [r.kind, r.old, r.new]), [
    [" ", 3, 7], ["-", 4, undefined], ["-", 5, undefined], ["+", undefined, 8], [" ", 6, 9],
  ]);
});

test("fileDiffRows：有 hunk 時交給 diffRows", () => {
  const rows = fileDiffRows({ code: 0, stdout: "diff --git a/a b/a\n@@ -1 +1 @@\n-x\n+y\n", stderr: "" }, false);
  assert.deepEqual(rows, [{ kind: "@", text: "@@ -1 +1 @@" }, { kind: "-", old: 1, text: "x" }, { kind: "+", new: 1, text: "y" }]);
});

test("fileDiffRows：沒有 hunk 時，二進位檔與其他情況的說明不同", () => {
  const binary = "diff --git a/x.png b/x.png\nBinary files a/x.png and b/x.png differ\n";
  assert.deepEqual(fileDiffRows({ code: 0, stdout: binary, stderr: "" }, true), [{ kind: "", text: "Binary file changed" }]);
  assert.deepEqual(fileDiffRows({ code: 0, stdout: "", stderr: "" }, false), [{ kind: "", text: "No text diff" }]);
  assert.deepEqual(fileDiffRows({ code: 0, stdout: "diff --git a/s b/s\nold mode 100644\nnew mode 100755\n", stderr: "" }, false), [{ kind: "", text: "No text diff" }]);
});

test("fileDiffRows：git 失敗時顯示它的錯誤", () => {
  assert.deepEqual(fileDiffRows({ code: 128, stdout: "", stderr: "fatal: bad object\n" }, false), [{ kind: "", text: "fatal: bad object" }]);
  assert.deepEqual(fileDiffRows({ code: 1, stdout: "", stderr: "" }, false), [{ kind: "", text: "git exited with code 1" }]);
});

test("diffFailure：輸出超過上限的訊息改成一句話，其他原樣顯示", () => {
  assert.equal(diffFailure("output exceeds 8 MiB"), "Diff is too large to show");
  assert.equal(diffFailure("Output too large"), "Diff is too large to show");
  assert.equal(diffFailure("no such folder: /path/to/project"), "no such folder: /path/to/project");
});

test("diffTitle：檔名加上 7 碼雜湊", () => {
  assert.equal(diffTitle("src/app/main.js", H1), "main.js @ 1111111");
  assert.equal(diffTitle("README.md", H2), "README.md @ 2222222");
});

test("diffRows：沒有 @@ 的輸出（二進位檔）", () => {
  assert.deepEqual(diffRows(["diff --git a/x.png b/x.png", "Binary files a/x.png and b/x.png differ"]), [{ kind: "", text: "Binary file changed" }]);
  assert.deepEqual(diffRows([]), [{ kind: "", text: "Binary file changed" }]);
});

test("diffRows：超過 1500 行就截斷並在最後說明", () => {
  const lines = ["@@ -1,0 +1,2000 @@"];
  for (let i = 0; i < 2000; i++) lines.push(`+l${i}`);
  const rows = diffRows(lines);
  assert.equal(rows.length, 1501);
  assert.equal(rows[1499].text, "l1498");
  assert.equal(rows[1500].kind, "");
  assert.match(rows[1500].text, /truncated/i);
});

test("diffRows：剛好 1500 行不截斷；單行超過 4000 字元會被截斷並說明", () => {
  const exact = ["@@ -1 +1,1499 @@"];
  for (let i = 0; i < 1499; i++) exact.push(`+l${i}`);
  assert.equal(diffRows(exact).length, 1500);

  const rows = diffRows(["@@ -1 +1 @@", `+${"x".repeat(5000)}`]);
  assert.equal(rows.length, 3);
  assert.equal(rows[1].text.startsWith("x".repeat(3999)), true);
  assert.equal(rows[1].text.length < 4100, true);
  assert.match(rows[2].text, /truncated/i);
});

test("formatDate：本機時區的 YYYY/MM/DD HH:mm", () => {
  const d = new Date(2026, 0, 5, 3, 7);
  assert.equal(formatDate(d.getTime() / 1000), "2026/01/05 03:07");
});

const remoteRefs = () => parseRefs(refOut(
  refLine("refs/heads/main", H1, "", "origin/main", "[ahead 2]", "*"),
  refLine("refs/heads/feature/x", H2),
  refLine("refs/heads/a", H2),
  refLine("refs/heads/a/b", H2),
  refLine("refs/remotes/origin/main", H1),
  refLine("refs/remotes/origin/feature/y", H3),
  refLine("refs/remotes/team/origin/feature/y", H3),
));

test("buildTree：/ 分成資料夾，資料夾在前，同名的資料夾與分支並存", () => {
  const tree = buildTree(remoteRefs(), ["origin", "team/origin"]);
  const names = (nodes) => nodes.map((n) => `${n.type}:${n.name}`);
  assert.deepEqual(names(tree.local), ["folder:a", "folder:feature", "branch:a", "branch:main"]);
  const a = tree.local.find((n) => n.type === "folder" && n.name === "a");
  assert.deepEqual(names(a.children), ["branch:b"]);
  assert.deepEqual(tree.remotes.map((r) => r.name), ["origin", "team/origin"]);
  assert.deepEqual(names(tree.remotes[0].children), ["folder:feature", "branch:main"]);
  assert.equal(tree.remotes[1].children[0].children[0].ref.short, "team/origin/feature/y");
});

test("buildTree：標籤不進分支樹，遠端沒有分支時不列出", () => {
  const refs = parseRefs(refOut(refLine("refs/tags/v1", H1), refLine("refs/heads/main", H1)));
  const tree = buildTree(refs, ["origin"]);
  assert.equal(tree.local.length, 1);
  assert.deepEqual(tree.remotes, []);
});

const keys = (rows) => rows.map((r) => r.key);
const labels = (rows) => rows.map((r) => `${"  ".repeat(r.depth)}${r.label}`);

test("flattenTree：固定順序 HEAD、Local、Remote，帶深度與目前分支", () => {
  const rows = flattenTree(buildTree(remoteRefs(), ["origin", "team/origin"]));
  assert.deepEqual(labels(rows), [
    "HEAD", "Local",
    "  a", "    b", "  feature", "    x", "  a", "  main",
    "Remote",
    "  origin", "    feature", "      y", "    main",
    "  team/origin", "    feature", "      y",
  ]);
  assert.equal(rows[0].kind, "head");
  assert.equal(rows.find((r) => r.label === "main" && r.kind === "branch").current, true);
  assert.equal(rows.find((r) => r.kind === "branch" && r.label === "x").ref.name, "refs/heads/feature/x");
  assert.equal(new Set(keys(rows)).size, rows.length);
});

test("flattenTree：收合資料夾、群組與遠端", () => {
  const tree = buildTree(remoteRefs(), ["origin", "team/origin"]);
  const all = flattenTree(tree);
  const folder = all.find((r) => r.kind === "folder" && r.label === "feature");
  const remote = all.find((r) => r.kind === "remote" && r.label === "origin");
  const group = all.find((r) => r.kind === "group" && r.label === "Remote");
  const collapsedRows = flattenTree(tree, { collapsed: new Set([folder.key, remote.key]) });
  assert.equal(collapsedRows.find((r) => r.key === folder.key).collapsed, true);
  assert.equal(collapsedRows.some((r) => r.label === "x"), false);
  assert.equal(collapsedRows.some((r) => r.label === "main" && r.depth === 2 && r.ref.kind === "remote"), false);
  assert.equal(collapsedRows.some((r) => r.label === "team/origin"), true);
  const noRemote = flattenTree(tree, { collapsed: [group.key] });
  assert.equal(noRemote.some((r) => r.kind === "remote"), false);
});

test("flattenTree：搜尋不分大小寫、忽略收合、保留上層資料夾、沒有符合的群組不顯示", () => {
  const tree = buildTree(remoteRefs(), ["origin", "team/origin"]);
  const folder = flattenTree(tree).find((r) => r.kind === "folder" && r.label === "feature");
  const rows = flattenTree(tree, { collapsed: new Set([folder.key]), query: "FEATURE/X" });
  assert.deepEqual(labels(rows), ["Local", "  feature", "    x"]);
  const remoteHit = flattenTree(tree, { query: "team/origin/feature" });
  assert.deepEqual(labels(remoteHit), ["Remote", "  team/origin", "    feature", "      y"]);
  assert.deepEqual(flattenTree(tree, { query: "zzz" }), []);
  assert.equal(flattenTree(tree, { query: "   " })[0].kind, "head");
});

test("nextPage：離尾端 50 列內才要，到底了與載入中不要", () => {
  assert.equal(nextPage({ loaded: 200, visibleEnd: 150, done: false, loading: false }), true);
  assert.equal(nextPage({ loaded: 200, visibleEnd: 149, done: false, loading: false }), false);
  assert.equal(nextPage({ loaded: 200, visibleEnd: 200, done: true, loading: false }), false);
  assert.equal(nextPage({ loaded: 200, visibleEnd: 200, done: false, loading: true }), false);
  assert.equal(nextPage({ loaded: 20, visibleEnd: 10, done: false, loading: false }), true);
});

const refsFor = () => parseRefs(refOut(
  refLine("refs/heads/main", H1, "", "", "", "*"),
  refLine("refs/heads/feature/x", H2),
  refLine("refs/heads/same", H3),
  refLine("refs/heads/behind", H1),
  refLine("refs/heads/diverged", H2),
  refLine("refs/remotes/origin/feature/y", H3),
  refLine("refs/remotes/origin/same", H3),
  refLine("refs/remotes/origin/behind", H4),
  refLine("refs/remotes/origin/diverged", H4),
  refLine("refs/remotes/origin/main", H1),
  refLine("refs/remotes/team/origin/feature/y", H3),
));
const byName = (refs, name) => refs.find((r) => r.name === name);

test("checkoutPlan：本地分支用短名稱，目前分支不能按", () => {
  const refs = refsFor();
  const plan = checkoutPlan(byName(refs, "refs/heads/feature/x"), { refs, remotes: ["origin"] });
  assert.deepEqual(plan.steps, [["switch", "feature/x"]]);
  assert.match(plan.note, /feature\/x/);
  assert.deepEqual(checkoutPlan(byName(refs, "refs/heads/main"), { refs, remotes: ["origin"] }), { disabled: true });
});

test("checkoutPlan：遠端分支而本地沒有，用 -c 與完整的追蹤對象", () => {
  const refs = refsFor();
  const plan = checkoutPlan(byName(refs, "refs/remotes/origin/feature/y"), { refs, remotes: ["origin", "team/origin"] });
  assert.deepEqual(plan.steps, [["switch", "-c", "feature/y", "--track", "refs/remotes/origin/feature/y"]]);
  const team = checkoutPlan(byName(refs, "refs/remotes/team/origin/feature/y"), { refs, remotes: ["origin", "team/origin"] });
  assert.deepEqual(team.steps, [["switch", "-c", "feature/y", "--track", "refs/remotes/team/origin/feature/y"]]);
});

test("checkoutPlan：遠端分支而本地有同名、同一個提交", () => {
  const refs = refsFor();
  const plan = checkoutPlan(byName(refs, "refs/remotes/origin/same"), { refs, remotes: ["origin"] });
  assert.deepEqual(plan.steps, [["switch", "same"]]);
  assert.doesNotMatch(plan.note, /updated|not on/i);
});

test("checkoutPlan：同名本地分支雜湊不同又沒給 ahead 時，回報需要先問", () => {
  const refs = refsFor();
  const plan = checkoutPlan(byName(refs, "refs/remotes/origin/behind"), { refs, remotes: ["origin"] });
  assert.deepEqual(plan, { needsAhead: { remoteRef: "refs/remotes/origin/behind", localRef: "refs/heads/behind" } });
  assert.equal(checkoutPlan(byName(refs, "refs/remotes/origin/behind"), { refs, remotes: ["origin"], ahead: null }).needsAhead.localRef, "refs/heads/behind");
});

test("checkoutPlan：ahead 是 0 就快轉到遠端的位置", () => {
  const refs = refsFor();
  const plan = checkoutPlan(byName(refs, "refs/remotes/origin/behind"), { refs, remotes: ["origin"], ahead: 0 });
  assert.deepEqual(plan.steps, [["switch", "behind"], ["merge", "--no-autostash", "--ff-only", "refs/remotes/origin/behind"]]);
  assert.match(plan.note, /updated/i);
});

test("checkoutPlan：ahead 大於 0 要先問，不回傳步驟", () => {
  const refs = refsFor();
  const plan = checkoutPlan(byName(refs, "refs/remotes/origin/diverged"), { refs, remotes: ["origin"], ahead: 3 });
  assert.equal(plan.steps, undefined);
  assert.deepEqual(plan, {
    choose: { local: "diverged", remote: "origin/diverged", ahead: 3, localHash: byName(refs, "refs/heads/diverged").hash, remoteHash: H4 },
  });
});

test("checkoutPlan：目前分支對應的遠端分支，同一個提交時不能按；不同時仍可更新", () => {
  const refs = refsFor();
  assert.deepEqual(checkoutPlan(byName(refs, "refs/remotes/origin/main"), { refs, remotes: ["origin"] }), { disabled: true });
  const moved = refsFor().map((r) => (r.name === "refs/remotes/origin/main" ? { ...r, hash: H4 } : r));
  const plan = checkoutPlan(byName(moved, "refs/remotes/origin/main"), { refs: moved, remotes: ["origin"], ahead: 0 });
  assert.deepEqual(plan.steps, [["switch", "main"], ["merge", "--no-autostash", "--ff-only", "refs/remotes/origin/main"]]);
});

test("checkoutPlan：提交、無法處理的種類", () => {
  const refs = refsFor();
  const plan = checkoutPlan({ kind: "commit", hash: H2 }, { refs, remotes: [] });
  assert.deepEqual(plan, detachPlan(H2));
  assert.deepEqual(plan.steps, [["switch", "--detach", H2]]);
  assert.match(plan.note, /2222222/);
  assert.deepEqual(checkoutPlan({ kind: "tag", name: "refs/tags/v1" }, { refs, remotes: [] }), { disabled: true });
});

test("newBranchPlan：起點是完整 ref 或雜湊，名稱去掉頭尾空白，空白不執行", () => {
  assert.deepEqual(newBranchPlan("fix/abc", H2).steps, [["switch", "-c", "fix/abc", H2]]);
  assert.deepEqual(newBranchPlan("  topic ", "refs/remotes/origin/main").steps, [["switch", "-c", "topic", "refs/remotes/origin/main"]]);
  assert.match(newBranchPlan("fix/abc", H2).note, /fix\/abc/);
  assert.deepEqual(newBranchPlan("   ", H2), { disabled: true });
  assert.deepEqual(newBranchPlan("", H2), { disabled: true });
});

test("blockedBy：只被已追蹤的修改擋住、只被未追蹤的檔案擋住、兩者同時、其他原因", () => {
  const tracked = "error: Your local changes to the following files would be overwritten by checkout:\n\ta.txt\nPlease commit your changes or stash them before you switch branches.\nAborting\n";
  const untracked = "error: The following untracked working tree files would be overwritten by checkout:\n\tb.txt\nPlease move or remove them before you switch branches.\nAborting\n";
  assert.equal(blockedBy(tracked), "tracked");
  assert.equal(blockedBy(untracked), "untracked");
  assert.equal(blockedBy(`${tracked}${untracked}`), "untracked");
  assert.equal(blockedBy(`${untracked}${tracked}`), "untracked");
  assert.equal(blockedBy("fatal: invalid reference: nope\n"), "other");
  assert.equal(blockedBy(""), "other");
});

test("indexOnly：沒有交集、有交集、路徑有空白與非 ASCII、空輸出", () => {
  assert.deepEqual(indexOnly(["a.txt"], ["b.txt"]), []);
  assert.deepEqual(indexOnly(["a.txt", "b.txt", "c.txt"], ["c.txt", "a.txt"]), ["a.txt", "c.txt"]);
  assert.deepEqual(indexOnly(["dir/a b.txt", "文件.txt"], ["文件.txt", "dir/a b.txt", "x"]), ["dir/a b.txt", "文件.txt"]);
  assert.deepEqual(indexOnly([], []), []);
  assert.deepEqual(indexOnly(["a"], []), []);
});

test("indexOnly：也接受 -z 的原始輸出", () => {
  assert.deepEqual(indexOnly("a b.txt\0文件.txt\0", "文件.txt\0"), ["文件.txt"]);
  assert.deepEqual(indexOnly("", ""), []);
});

test("fileAtArgs：讀某個提交當時的檔案內容", () => {
  assert.deepEqual(fileAtArgs(H1, "src/a b.js"), ["--no-optional-locks", "show", "--no-textconv", `${H1}:src/a b.js`]);
});

test("fileRows：每行一列，只有新的行號，結尾的換行不多出一列", () => {
  assert.deepEqual(fileRows({ code: 0, stdout: "a\n\tb\n", stderr: "" }), [
    { kind: " ", new: 1, text: "a" },
    { kind: " ", new: 2, text: "    b" },
  ]);
});

test("fileRows：空檔、二進位、失敗、過長的行", () => {
  assert.deepEqual(fileRows({ code: 0, stdout: "", stderr: "" }), [{ kind: "", text: "Empty file" }]);
  assert.deepEqual(fileRows({ code: 0, stdout: "a\0b", stderr: "" }), [{ kind: "", text: "Binary file" }]);
  assert.deepEqual(fileRows({ code: 128, stdout: "", stderr: "fatal: bad object\n" }), [{ kind: "", text: "fatal: bad object" }]);
  const [row] = fileRows({ code: 0, stdout: "x".repeat(5000), stderr: "" });
  assert.equal(row.text.length, 4001);
  assert.ok(row.text.endsWith("…"));
});

test("absentAt：檔案在那個提交裡不存在（被該提交刪除）", () => {
  assert.equal(absentAt("fatal: path 'a.txt' exists on disk, but not in '1111111'"), true);
  assert.equal(absentAt("fatal: path 'a.txt' does not exist in '1111111'"), true);
  assert.equal(absentAt("fatal: bad object 1111111"), false);
  assert.equal(absentAt(""), false);
});

test("revisionTitle：檔名加上括號裡的 7 碼雜湊，與 diff 分頁的標題不同", () => {
  assert.equal(revisionTitle("src/app/main.js", H1), "main.js (1111111)");
  assert.notEqual(revisionTitle("a.js", H1), diffTitle("a.js", H1));
});

test("fileRows：超過行數上限時截斷，最後一列說明還有幾行", () => {
  const rows = fileRows({ code: 0, stdout: "x\n".repeat(FILE_MAX_LINES + 5), stderr: "" });
  assert.equal(rows.length, FILE_MAX_LINES + 1);
  assert.equal(rows[FILE_MAX_LINES - 1].new, FILE_MAX_LINES);
  assert.deepEqual(rows[FILE_MAX_LINES], { kind: "", text: "… 5 more lines not shown" });
});

const A40 = "a".repeat(40);
const M = "100644";
const U = (stage, path, mode = "100644") => `${mode} ${"a".repeat(40)} ${stage}\t${path}\0`;
const ok = (stdout = "") => ({ code: 0, stdout });
const none = { code: 1, stdout: "" };
const idle = { mergeHead: none, cherryPickHead: none, revertHead: none, rebaseMerge: none, rebaseApply: none, mergeMsg: none, unmerged: ok() };

test("applyArgs、sequenceArgs", () => {
  assert.deepEqual(applyArgs("cherry-pick", H1), ["cherry-pick", H1]);
  assert.deepEqual(applyArgs("revert", H1), ["revert", "--no-edit", H1]);
  assert.deepEqual(sequenceArgs("merge", "abort"), ["merge", "--abort"]);
  assert.deepEqual(sequenceArgs("cherry-pick", "continue"), ["cherry-pick", "--continue"]);
  assert.deepEqual(sequenceArgs("revert", "skip"), ["revert", "--skip"]);
});

test("mergeArgs：本地、遠端用短名稱；與標籤同名時帶 -m 與完整 ref", () => {
  const refs = parseRefs(refOut(
    refLine("refs/heads/feat", H1), refLine("refs/remotes/origin/feat", H1), refLine("refs/tags/v1", H2), refLine("refs/heads/v1", H3), refLine("refs/remotes/origin/v1", H3), refLine("refs/tags/origin/v1", H4),
  ));
  const get = (name) => refs.find((r) => r.name === name);
  assert.deepEqual(mergeArgs(get("refs/heads/feat"), { refs, current: "main" }), ["merge", "--no-autostash", "--no-edit", "feat"]);
  assert.deepEqual(mergeArgs(get("refs/remotes/origin/feat"), { refs, current: "main" }), ["merge", "--no-autostash", "--no-edit", "origin/feat"]);
  assert.deepEqual(mergeArgs(get("refs/heads/v1"), { refs, current: "main" }), ["merge", "--no-autostash", "--no-edit", "-m", "Merge branch 'v1'", "refs/heads/v1"]);
  assert.deepEqual(mergeArgs(get("refs/heads/v1"), { refs, current: "dev" }), ["merge", "--no-autostash", "--no-edit", "-m", "Merge branch 'v1' into dev", "refs/heads/v1"]);
  assert.deepEqual(mergeArgs(get("refs/heads/v1"), { refs, current: "master" }).slice(4, 5), ["Merge branch 'v1'"]);
  assert.deepEqual(mergeArgs(get("refs/remotes/origin/v1"), { refs, current: "dev" }), ["merge", "--no-autostash", "--no-edit", "-m", "Merge remote-tracking branch 'origin/v1' into dev", "refs/remotes/origin/v1"]);
});

test("blockedBy：design D3 的六種實測訊息與 checkout 的兩種", () => {
  const mergeLocal = "error: Your local changes to the following files would be overwritten by merge:\n\ta.txt\nPlease commit your changes or stash them before you merge.\nAborting\n";
  const staged = "error: Your local changes to the following files would be overwritten by merge:\n  a.txt\nMerge with strategy ort failed.\n";
  const pickStaged = "error: your local changes would be overwritten by cherry-pick.\nhint: commit your changes or stash them to proceed.\nfatal: cherry-pick failed\n";
  const revertStaged = "error: your local changes would be overwritten by revert.\nhint: commit your changes or stash them to proceed.\nfatal: revert failed\n";
  const untracked = "error: The following untracked working tree files would be overwritten by merge:\n\tb.txt\nPlease move or remove them before you merge.\nAborting\n";
  const checkoutTracked = "error: Your local changes to the following files would be overwritten by checkout:\n\ta.txt\nAborting\n";
  const checkoutUntracked = "error: The following untracked working tree files would be overwritten by checkout:\n\tb.txt\nAborting\n";
  for (const text of [mergeLocal, staged, pickStaged, revertStaged, checkoutTracked]) assert.equal(blockedBy(text), "tracked");
  for (const text of [untracked, checkoutUntracked]) assert.equal(blockedBy(text), "untracked");
  assert.equal(blockedBy(mergeLocal + untracked), "untracked");
  assert.equal(blockedBy(untracked + pickStaged), "untracked");
  assert.equal(blockedBy("CONFLICT (content): Merge conflict in a.txt\n"), "other");
});

test("blockedBy：rebase 的兩句是 tracked", () => {
  assert.equal(blockedBy("error: cannot rebase: You have unstaged changes.\n"), "tracked");
  assert.equal(blockedBy("error: cannot rebase: Your index contains uncommitted changes.\n"), "tracked");
});

test("blockedFiles：tab 縮排、兩個空白縮排、沒有列檔案", () => {
  assert.deepEqual(blockedFiles("error: Your local changes to the following files would be overwritten by merge:\n\ta.txt\n\tdir/b c.txt\nPlease commit your changes\n"), ["a.txt", "dir/b c.txt"]);
  assert.deepEqual(blockedFiles("error: Your local changes to the following files would be overwritten by merge:\n  a.txt\n  b.txt\nMerge with strategy ort failed.\n"), ["a.txt", "b.txt"]);
  assert.deepEqual(blockedFiles("error: your local changes would be overwritten by cherry-pick.\nhint: commit your changes or stash them to proceed.\n"), []);
  assert.deepEqual(blockedFiles(""), []);
  assert.deepEqual(blockedFiles("error: Your local changes to the following files would be overwritten by merge:\nPlease commit your changes\n\ta.txt\n"), []);
});

test("parseUnmerged：一般衝突、我刪對方改、我改對方刪、新增衝突、空輸出", () => {
  assert.deepEqual(parseUnmerged(U(1, "a.txt") + U(2, "a.txt") + U(3, "a.txt")), [{ path: "a.txt", stages: [1, 2, 3], oids: { 1: A40, 2: A40, 3: A40 }, modes: { 1: M, 2: M, 3: M } }]);
  assert.deepEqual(parseUnmerged(U(1, "b.txt") + U(3, "b.txt")), [{ path: "b.txt", stages: [1, 3], oids: { 1: A40, 3: A40 }, modes: { 1: M, 3: M } }]);
  assert.deepEqual(parseUnmerged(U(1, "c.txt") + U(2, "c.txt")), [{ path: "c.txt", stages: [1, 2], oids: { 1: A40, 2: A40 }, modes: { 1: M, 2: M } }]);
  assert.deepEqual(parseUnmerged(U(2, "d e.txt") + U(3, "d e.txt")), [{ path: "d e.txt", stages: [2, 3], oids: { 2: A40, 3: A40 }, modes: { 2: M, 3: M } }]);
  assert.deepEqual(parseUnmerged(U(3, "x") + U(1, "x") + U(2, "y")), [{ path: "x", stages: [1, 3], oids: { 1: A40, 3: A40 }, modes: { 1: M, 3: M } }, { path: "y", stages: [2], oids: { 2: A40 }, modes: { 2: M } }]);
  assert.deepEqual(parseUnmerged(""), []);
});

test("progressArgs：rebase 兩項分開查", () => {
  const a = progressArgs();
  assert.deepEqual(a.rebaseMerge.slice(-3), ["rev-parse", "--git-path", "rebase-merge"]);
  assert.deepEqual(a.rebaseApply.slice(-3), ["rev-parse", "--git-path", "rebase-apply"]);
  assert.deepEqual(a.mergeHead.slice(-4), ["rev-parse", "-q", "--verify", "MERGE_HEAD"]);
  assert.deepEqual(a.unmerged.slice(-3), ["ls-files", "-u", "-z"]);
  for (const args of Object.values(a)) assert.equal(args[0], "--no-optional-locks");
});

test("progressState：沒有進行中、merge、cherry-pick、revert、rebase", () => {
  assert.deepEqual(progressState(idle), { kind: null, target: null, conflicts: [] });
  const merge = progressState({ ...idle, mergeHead: ok(`${H1}\n`), mergeMsg: ok("Merge branch 'feat'\n\n# Conflicts:\n"), unmerged: ok(U(2, "a") + U(3, "a")) });
  assert.deepEqual(merge, { kind: "merge", target: "feat", conflicts: [{ path: "a", stages: [2, 3], oids: { 2: A40, 3: A40 }, modes: { 2: M, 3: M } }] });
  assert.equal(progressState({ ...idle, mergeHead: ok(`${H1}\n`), mergeMsg: ok("Merge remote-tracking branch 'origin/feat' into dev\n") }).target, "origin/feat");
  assert.equal(progressState({ ...idle, mergeHead: ok(`${H1}\n`) }).target, "1111111");
  assert.equal(progressState({ ...idle, mergeHead: ok(`${H1}\n`), mergeMsg: ok("Merge made by hand\n") }).target, "1111111");
  assert.deepEqual(progressState({ ...idle, cherryPickHead: ok(`${H2}\n`) }), { kind: "cherry-pick", target: "2222222", conflicts: [] });
  assert.deepEqual(progressState({ ...idle, revertHead: ok(`${H3}\n`) }), { kind: "revert", target: "3333333", conflicts: [] });
  assert.equal(progressState({ ...idle, rebaseMerge: ok(".git/rebase-merge\n") }).kind, "rebase");
  assert.equal(progressState({ ...idle, rebaseApply: ok(".git/rebase-apply\n") }).kind, "rebase");
  assert.equal(progressState({ ...idle, rebaseMerge: ok("x"), cherryPickHead: ok(`${H2}\n`) }).kind, "rebase");
});

test("hasConflictMarkers、resolvable", () => {
  const marked = "a\n<<<<<<< HEAD\nx\n=======\ny\n>>>>>>> feat\nb\n";
  assert.equal(hasConflictMarkers(marked), true);
  assert.equal(hasConflictMarkers("Title\n=======\nbody\n"), false);
  assert.equal(hasConflictMarkers("<<<<<<< HEAD\nx\n"), false);
  const both = { path: "a", stages: [1, 2, 3] };
  assert.deepEqual(resolvable(both, "clean\n"), { ok: true });
  assert.deepEqual(resolvable(both, marked), { ok: false, reason: "markers" });
  assert.deepEqual(resolvable(both, "Title\n=======\nbody\n"), { ok: true });
  assert.deepEqual(resolvable(both, `ab\0${"x".repeat(10)}`), { ok: false, reason: "binary" });
  assert.deepEqual(resolvable(both, `${"x".repeat(8000)}\0`), { ok: true });
  assert.deepEqual(resolvable({ path: "a", stages: [1, 3] }, "clean"), { ok: false, reason: "deleted" });
  assert.deepEqual(resolvable({ path: "a", stages: [1, 2] }, "clean"), { ok: false, reason: "deleted" });
  assert.deepEqual(resolvable(both, null), { ok: false, reason: "deleted" });
});

test("acceptSteps：op 與 restore，兩邊，該方有或沒有版本", () => {
  const both = { path: "a b.txt", stages: [1, 2, 3] };
  const noOurs = { path: "a b.txt", stages: [1, 3] };
  const noTheirs = { path: "a b.txt", stages: [1, 2] };
  assert.deepEqual(acceptSteps("ours", both, "op"), [["checkout", "--ours", "--", ":(literal)a b.txt"], ["add", "--", ":(literal)a b.txt"]]);
  assert.deepEqual(acceptSteps("theirs", both, "op"), [["checkout", "--theirs", "--", ":(literal)a b.txt"], ["add", "--", ":(literal)a b.txt"]]);
  assert.deepEqual(acceptSteps("ours", noOurs, "op"), [["rm", "--", ":(literal)a b.txt"]]);
  assert.deepEqual(acceptSteps("theirs", noTheirs, "op"), [["rm", "--", ":(literal)a b.txt"]]);
  assert.deepEqual(acceptSteps("theirs", noOurs, "op"), [["checkout", "--theirs", "--", ":(literal)a b.txt"], ["add", "--", ":(literal)a b.txt"]]);
  assert.deepEqual(acceptSteps("ours", both, "restore"), [["checkout", "--ours", "--", ":(literal)a b.txt"], ["reset", "-q", "--", ":(literal)a b.txt"]]);
  assert.deepEqual(acceptSteps("theirs", both, "restore"), [["checkout", "--theirs", "--", ":(literal)a b.txt"], ["reset", "-q", "--", ":(literal)a b.txt"]]);
  assert.deepEqual(acceptSteps("ours", noOurs, "restore"), [["rm", "-f", "--", ":(literal)a b.txt"], ["reset", "-q", "--", ":(literal)a b.txt"]]);
  assert.deepEqual(acceptSteps("theirs", noTheirs, "restore"), [["rm", "-f", "--", ":(literal)a b.txt"], ["reset", "-q", "--", ":(literal)a b.txt"]]);
});

test("backupRef 與 backupInfo 互為反函式；別的 ref 回傳 null", () => {
  for (const phase of ["saved", "applying", "restoring"]) {
    for (const op of ["merge", "cherry-pick", "revert", "rebase"]) {
      const ref = backupRef(phase, op, "k3-9f");
      assert.equal(ref, `refs/aidea/apply/${phase}/${op}-k3-9f`);
      assert.deepEqual(backupInfo(ref), { phase, op, token: "k3-9f" });
    }
  }
  assert.equal(backupInfo("refs/aidea/smart-checkout/abc"), null);
  assert.equal(backupInfo("refs/heads/main"), null);
  assert.equal(backupInfo("refs/aidea/apply/other/merge-1"), null);
  assert.equal(backupInfo("refs/aidea/apply/saved/pull-1"), null);
});

test("commitMenuState：每個停用條件", () => {
  const plain = { parents: [H2] };
  const free = { ancestor: false, blocked: false, inProgress: false };
  const { cherryPick, revert } = commitMenuState(plain, free);
  assert.deepEqual([cherryPick, revert], [{ disabled: false, reason: null }, { disabled: false, reason: null }]);
  const merge = commitMenuState({ parents: [H2, H3] }, free);
  assert.deepEqual(merge.cherryPick, { disabled: true, reason: "Merge commits cannot be cherry-picked here" });
  assert.deepEqual(merge.revert, { disabled: true, reason: "Merge commits cannot be reverted here" });
  for (const state of [{ ...free, ancestor: true }, { ...free, ancestor: undefined }, { ...free, blocked: true }, { ...free, inProgress: true }]) {
    assert.equal(commitMenuState(plain, state).cherryPick.disabled, true);
    assert.ok(commitMenuState(plain, state).cherryPick.reason);
  }
  assert.equal(commitMenuState(plain, { ...free, ancestor: true }).revert.disabled, false);
  assert.equal(commitMenuState(plain, { ...free, ancestor: undefined }).revert.disabled, false);
  assert.equal(commitMenuState(plain, { ...free, blocked: true }).revert.disabled, true);
  assert.equal(commitMenuState(plain, { ...free, inProgress: true }).revert.disabled, true);
});

test("mergeMenuState：標題與每個停用條件", () => {
  const ref = { kind: "local", short: "feat", current: false };
  const branch = { kind: "branch", branch: "main", hash: H1 };
  assert.deepEqual(mergeMenuState(ref, { head: branch, blocked: false, inProgress: false }), { label: "Merge 'feat' into 'main'", disabled: false });
  assert.equal(mergeMenuState({ ...ref, current: true }, { head: branch }).disabled, true);
  assert.equal(mergeMenuState(ref, { head: branch, blocked: true }).disabled, true);
  assert.equal(mergeMenuState(ref, { head: branch, inProgress: true }).disabled, true);
  assert.deepEqual(mergeMenuState(ref, { head: { kind: "detached", hash: H1 } }), { label: "Merge 'feat' into 'HEAD'", disabled: true });
  assert.equal(mergeMenuState(ref, { head: { kind: "unborn", branch: "main" } }).disabled, true);
});

test("parseScript：conflict 步驟要有 conflict 與 pick", () => {
  const good = { steps: [{ conflict: "a.txt", pick: "Accept Yours" }] };
  assert.deepEqual(parseScript(JSON.stringify(good)), good);
  assert.match(parseScript(JSON.stringify({ steps: [{ conflict: "a.txt" }] })).error, /pick/);
  assert.match(parseScript(JSON.stringify({ steps: [{ pick: "Open" }] })).error, /step 1/);
  assert.match(parseScript(JSON.stringify({ steps: [{ conflict: "", pick: "Open" }] })).error, /conflict/);
});

test("scriptSnapshot：progress 帶操作、衝突、按鈕與備份", () => {
  const repo = { notice: null, log: { commits: [] }, byCommit: new Map(), head: null };
  const base = { repo, rows: [], header: "", status: "", noticeButtons: [] };
  assert.equal(scriptSnapshot(base).progress, null);
  const progress = { kind: "merge", target: "feat", conflicts: [{ path: "a", stages: [2, 3] }], backup: { phase: "saved", ref: "refs/aidea/apply/saved/merge-1", extra: 1 } };
  assert.deepEqual(scriptSnapshot({ ...base, progress, progressButtons: ["Continue", "Abort"] }).progress, {
    kind: "merge", target: "feat", conflicts: [{ path: "a", stages: [2, 3] }], buttons: ["Continue", "Abort"], files: [], backup: { phase: "saved", ref: "refs/aidea/apply/saved/merge-1" },
  });
  assert.equal(scriptSnapshot({ ...base, progress: { ...progress, backup: null } }).progress.backup, null);
  assert.deepEqual(scriptSnapshot({ ...base, progress }).progress.files, []);
  const files = [{ path: "a", buttons: [{ label: "Merge…", disabled: false }] }];
  assert.deepEqual(scriptSnapshot({ ...base, progress, progressFiles: files }).progress.files, files);
});

const entry = { path: "f.txt", stages: [1, 2, 3], oids: { 1: "aaa", 2: "bbb", 3: "ccc" }, modes: { 1: "100644", 2: "100755", 3: "100644" } };
const twoStages = { path: "f.txt", stages: [2, 3], oids: { 2: "bbb", 3: "ccc" }, modes: { 2: "100644", 3: "100644" } };
const symlinkOnOneSide = { ...entry, modes: { 1: "100644", 2: "120000", 3: "100644" } };

test("parseUnmerged carries each stage's blob and mode", () => {
  const out = "100644 aaa 1\tf.txt\x00100755 bbb 2\tf.txt\x00100644 ccc 3\tf.txt\x00";
  assert.deepEqual(parseUnmerged(out), [{ path: "f.txt", stages: [1, 2, 3], oids: { 1: "aaa", 2: "bbb", 3: "ccc" }, modes: { 1: "100644", 2: "100755", 3: "100644" } }]);
});

test("conflictIdentity is in screen order", () => {
  assert.deepEqual(conflictIdentity(entry, "accept"), { oids: ["aaa", "bbb", "ccc"], modes: ["100644", "100755", "100644"] });
  assert.deepEqual(conflictIdentity(entry, "restore"), { oids: ["aaa", "ccc", "bbb"], modes: ["100644", "100644", "100755"] });
  assert.equal(conflictIdentity({ ...entry, stages: [2, 3] }, "accept"), null);
});

test("mergeAvailability", () => {
  assert.deepEqual(mergeAvailability(entry), { ok: true, reason: null });
  assert.deepEqual(mergeAvailability(twoStages), { ok: false, reason: "Merge needs both sides and a common ancestor" });
  assert.deepEqual(mergeAvailability(symlinkOnOneSide), { ok: false, reason: "Only regular files can be merged here" });
});

test("pathspec commands take the path literally, attribute commands take it as is", () => {
  assert.equal(literal("a[1].txt"), ":(literal)a[1].txt");
  assert.deepEqual(unmergedPathArgs("a[1].txt"), ["ls-files", "-u", "-z", "--", ":(literal)a[1].txt"]);
  assert.deepEqual(attrArgs("a[1].txt"), ["check-attr", "-z", "filter", "working-tree-encoding", "ident", "--", "a[1].txt"]);
  assert.deepEqual(filteredBlobArgs("a[1].txt", "abc"), ["cat-file", "--filters", "--path=a[1].txt", "abc"]);
  assert.deepEqual(acceptSteps("ours", entry, "accept"), [["checkout", "--ours", "--", ":(literal)f.txt"], ["add", "--", ":(literal)f.txt"]]);
  assert.deepEqual(resolveArgs("f.txt", "accept"), ["add", "--", ":(literal)f.txt"]);
  assert.deepEqual(resolveArgs("f.txt", "restore"), ["reset", "-q", "--", ":(literal)f.txt"]);
});

test("blob readers", () => {
  assert.deepEqual(blobSizeArgs("abc"), ["cat-file", "-s", "abc"]);
  assert.deepEqual(blobArgs("abc"), ["cat-file", "blob", "abc"]);
  assert.deepEqual(blobDiffArgs("b1", "s1"), [
    "diff", "--no-color", "--no-ext-diff", "--no-textconv", "--text", "--no-indent-heuristic",
    "--inter-hunk-context=0", "-U0", "--diff-algorithm=histogram", "b1", "s1",
  ]);
});

test("parseAttrs", () => {
  const z = (...parts) => parts.join("\x00") + "\x00";
  assert.deepEqual(parseAttrs(z("中: 文.txt", "filter", "unspecified", "中: 文.txt", "working-tree-encoding", "unspecified", "中: 文.txt", "ident", "unset"), "中: 文.txt"), { converted: false });
  assert.deepEqual(parseAttrs(z("f", "filter", "lfs", "f", "working-tree-encoding", "unspecified", "f", "ident", "unspecified"), "f"), { converted: true });
  assert.equal(parseAttrs("", "f"), null);
});

test("backupInfo：rebase", () => {
  assert.deepEqual(backupInfo("refs/aidea/apply/saved/rebase-abc"), { phase: "saved", op: "rebase", token: "abc" });
});

test("conflictIdentity 與 resolveArgs：rebase 的左右同 restore，標成已解決同 accept", () => {
  const entry = { path: "a", stages: [1, 2, 3], oids: { 1: "o1", 2: "o2", 3: "o3" }, modes: { 1: "m1", 2: "m2", 3: "m3" } };
  assert.deepEqual(conflictIdentity(entry, "rebase"), { oids: ["o1", "o3", "o2"], modes: ["m1", "m3", "m2"] });
  assert.deepEqual(conflictIdentity(entry, "rebase"), conflictIdentity(entry, "restore"));
  assert.deepEqual(resolveArgs("a b", "rebase"), ["add", "--", ":(literal)a b"]);
});

test("sequenceArgs：rebase", () => {
  assert.deepEqual(sequenceArgs("rebase", "continue"), ["rebase", "--continue"]);
});

test("upstreamConfigArgs、fetchBranchArgs、fetchIntoArgs、gitPathArgs、changedFilesArgs", () => {
  assert.deepEqual(upstreamConfigArgs("feat/x"), [
    ["--no-optional-locks", "config", "--get", "branch.feat/x.remote"],
    ["--no-optional-locks", "config", "--get", "branch.feat/x.merge"],
  ]);
  assert.deepEqual(fetchBranchArgs("origin", "main"), ["fetch", "--write-fetch-head", "origin", "refs/heads/main"]);
  assert.deepEqual(fetchIntoArgs("origin", "main", "dev"), ["fetch", "--write-fetch-head", "origin", "refs/heads/main:refs/heads/dev"]);
  assert.deepEqual(gitPathArgs("rebase-merge"), ["--no-optional-locks", "rev-parse", "--path-format=absolute", "--git-path", "rebase-merge"]);
  assert.deepEqual(changedFilesArgs(), [["diff", "--cached", "--name-only", "--no-renames", "-z"], ["diff", "--name-only", "--no-renames", "-z"]]);
});

test("parseUpstream", () => {
  assert.deepEqual(parseUpstream({ remote: "origin", merge: "refs/heads/main", tracking: "refs/remotes/origin/main" }), { remote: "origin", name: "main", tracking: "refs/remotes/origin/main" });
  assert.deepEqual(parseUpstream({ remote: "origin", merge: "refs/heads/a/b", tracking: "refs/remotes/origin/a/b" }).name, "a/b");
  assert.deepEqual(parseUpstream({ remote: ".", merge: "refs/heads/main", tracking: "refs/heads/main" }), { local: true });
  assert.equal(parseUpstream({ remote: "origin", merge: "refs/tags/v1", tracking: "" }), null);
  assert.equal(parseUpstream({ remote: "", merge: "refs/heads/main", tracking: "refs/remotes/origin/main" }), null);
  assert.equal(parseUpstream({ remote: "origin", merge: "refs/heads/main", tracking: "" }), null);
});

test("rebaseArgs 與 mergeOidArgs", () => {
  assert.deepEqual(rebaseArgs("abc"), ["rebase", "--merge", "--no-autostash", "abc"]);
  assert.deepEqual(mergeOidArgs("abc", "origin/main", "main"), ["merge", "--no-autostash", "--no-edit", "-m", "Merge remote-tracking branch 'origin/main' into main", "abc"]);
});

test("REBASE_FILES", () => {
  assert.deepEqual(REBASE_FILES, ["head-name", "onto", "msgnum", "end", "stopped-sha", "done", "git-rebase-todo"]);
});

const rebaseFiles = (over = {}) => ({
  "head-name": "refs/heads/feat\n",
  onto: `${H1}\n`,
  msgnum: "2\n",
  end: "5\n",
  "stopped-sha": `${H2}\n`,
  done: "pick aaa # one\n",
  "git-rebase-todo": "pick bbb # two\n",
  ...over,
});
const rebaseRefs = [
  { kind: "local", short: "main", hash: H1 },
  { kind: "remote", short: "origin/main", hash: H1 },
  { kind: "tag", short: "v1", hash: H3 },
];

test("rebaseProgress：一般情形", () => {
  assert.deepEqual(rebaseProgress(rebaseFiles(), rebaseRefs), { branch: "feat", onto: "origin/main", step: 2, total: 5, commit: H2, controls: true });
});

test("rebaseProgress：controls 的條件", () => {
  const controls = (over, opts) => rebaseProgress(rebaseFiles(over), rebaseRefs, opts).controls;
  assert.equal(controls({ "git-rebase-todo": "" }), true);
  assert.equal(controls({ "git-rebase-todo": null }), false);
  assert.equal(controls({ "git-rebase-todo": "pick b\nreword c # x\n" }), false);
  assert.equal(controls({ "git-rebase-todo": "# Rebase abc\n\n# comment\n" }), true);
  assert.equal(controls({ "git-rebase-todo": "pick b\nupdate-ref refs/heads/mid\n" }), true);
  assert.equal(controls({ "git-rebase-todo": "update-ref refs/heads/mid\nreword c\n" }), false);
  assert.equal(controls({ done: "pick a\nupdate-ref refs/heads/mid\n" }), false);
  assert.equal(controls({ done: "pick a\nedit b\n" }), false);
  assert.equal(controls({ done: "pick a\nexec false\n" }), false);
  assert.equal(controls({ done: "pick a\nreword b\n" }), false);
  assert.equal(controls({ done: "pick a\n\n" }), true);
  assert.equal(controls({ done: null }), false);
  assert.equal(controls({ onto: null }), false);
  assert.equal(controls({ "head-name": null }), false);
  assert.equal(controls({ msgnum: null }), false);
  assert.equal(controls({ end: null }), false);
  assert.equal(controls({}, { apply: true }), false);
});

test("rebaseProgress：分支、onto 與讀不到的欄位", () => {
  assert.equal(rebaseProgress(rebaseFiles({ "head-name": "detached HEAD\n" }), rebaseRefs).branch, "detached HEAD");
  assert.equal(rebaseProgress(rebaseFiles(), [{ kind: "local", short: "main", hash: H1 }]).onto, "main");
  assert.equal(rebaseProgress(rebaseFiles(), [{ kind: "tag", short: "v1", hash: H1 }]).onto, H1.slice(0, 7));
  assert.equal(rebaseProgress(rebaseFiles({ "stopped-sha": "  \n" }), rebaseRefs).commit, null);
  assert.deepEqual(
    rebaseProgress({ "head-name": null, onto: null, msgnum: null, end: null, "stopped-sha": null, done: null, "git-rebase-todo": null }, rebaseRefs),
    { branch: null, onto: null, step: null, total: null, commit: null, controls: false },
  );
});

test("rebaseTitle", () => {
  assert.equal(rebaseTitle({ branch: "feat", onto: "origin/main", step: 2, total: 5 }), "Rebasing feat onto origin/main · 2/5");
});

test("progressState：rebase 帶進度欄位，沒有就是 controls: false", () => {
  const idle = { mergeHead: null, cherryPickHead: null, revertHead: null, rebaseMerge: null, rebaseApply: null, mergeMsg: null, unmerged: null };
  const rebase = rebaseProgress(rebaseFiles(), rebaseRefs);
  assert.deepEqual(progressState({ ...idle, rebaseMerge: { code: 0, stdout: "x" }, rebase }), { kind: "rebase", target: null, conflicts: [], ...rebase });
  assert.deepEqual(progressState({ ...idle, rebaseMerge: { code: 0, stdout: "x" } }), {
    kind: "rebase", target: null, conflicts: [], branch: null, onto: null, step: null, total: null, commit: null, controls: false,
  });
  assert.equal(progressState({ ...idle, rebase }).kind, null);
  assert.equal("controls" in progressState({ ...idle, rebase }), false);
});

test("scriptSnapshot：rebase 的 progress 多 step、total、controls", () => {
  const repo = { notice: null, log: { commits: [] }, byCommit: new Map(), head: null };
  const progress = { kind: "rebase", target: null, conflicts: [], step: 2, total: 5, controls: true, branch: "feat", onto: "main", commit: null, backup: null };
  const snap = scriptSnapshot({ repo, rows: [], header: "", status: "", noticeButtons: [], progress }).progress;
  assert.equal(snap.step, 2);
  assert.equal(snap.total, 5);
  assert.equal(snap.controls, true);
});

test("pullLabel", () => {
  assert.equal(pullLabel("main", "Merge"), "Pull into 'main' Using Merge");
  assert.equal(pullLabel("main", "Rebase"), "Pull into 'main' Using Rebase");
  const long = pullLabel("feature/a-very-long-branch-name-for-testing-the-menu-width", "Merge", 40);
  assert.equal(long.length, 40);
  assert.ok(long.endsWith("' Using Merge"));
  assert.ok(long.startsWith("Pull into 'feature"));
  assert.ok(long.includes("…"));
  const rebase = pullLabel("feature/a-very-long-branch-name-for-testing-the-menu-width", "Rebase");
  assert.equal(rebase.length, 62);
  assert.ok(rebase.endsWith("' Using Rebase"));
});

test("menuWidth", () => {
  assert.equal(menuWidth(["Checkout"]), 260);
  assert.equal(menuWidth(["x".repeat(100)]), 480);
  assert.equal(menuWidth(["x".repeat(40)]), 320);
  assert.equal(menuWidth([]), 260);
});

test("syncMenuState：本地分支", () => {
  const local = { kind: "local", short: "feat", tracking: "refs/remotes/origin/feat", current: false };
  const ctx = { head: { kind: "branch", branch: "main", hash: H1 }, blocked: false, inProgress: false, remotes: ["origin"] };
  const ok = { disabled: false, reason: null };
  assert.deepEqual(syncMenuState(local, ctx), { update: ok, push: ok });
  const stop = (reason) => ({ disabled: true, reason });
  assert.deepEqual(syncMenuState(local, { ...ctx, blocked: true }), { update: stop("Another operation is running"), push: stop("Another operation is running") });
  assert.deepEqual(syncMenuState(local, { ...ctx, inProgress: true }), { update: stop("Finish the operation in progress first"), push: stop("Finish the operation in progress first") });
  assert.deepEqual(syncMenuState(local, { ...ctx, blocked: true, inProgress: true }).update, stop("Another operation is running"));
  assert.deepEqual(syncMenuState({ ...local, tracking: "" }, ctx), { update: stop("No tracking branch"), push: ok });
  assert.deepEqual(syncMenuState({ ...local, tracking: "refs/heads/main" }, ctx), { update: stop("Tracks a local branch"), push: stop("Tracks a local branch") });
  assert.deepEqual(syncMenuState(local, { ...ctx, remotes: [] }), { update: ok, push: stop("No remotes") });
  assert.deepEqual(syncMenuState({ ...local, tracking: "refs/heads/main" }, { ...ctx, remotes: [] }).push, stop("No remotes"));
  assert.deepEqual(syncMenuState({ ...local, tracking: "" }, { ...ctx, remotes: [] }).push, stop("No remotes"));
});

test("syncMenuState：遠端分支", () => {
  const remote = { kind: "remote", short: "origin/feat", tracking: "", current: false };
  const ctx = { head: { kind: "branch", branch: "main", hash: H1 }, blocked: false, inProgress: false, remotes: ["origin"] };
  const merge = "Pull into 'main' Using Merge";
  const rebase = "Pull into 'main' Using Rebase";
  const ok = (label) => ({ label, disabled: false, reason: null });
  const stop = (label, reason) => ({ label, disabled: true, reason });
  assert.deepEqual(syncMenuState(remote, ctx), { pullMerge: ok(merge), pullRebase: ok(rebase) });
  assert.deepEqual(syncMenuState(remote, { ...ctx, blocked: true }), { pullMerge: stop(merge, "Another operation is running"), pullRebase: stop(rebase, "Another operation is running") });
  assert.deepEqual(syncMenuState(remote, { ...ctx, inProgress: true }).pullMerge, stop(merge, "Finish the operation in progress first"));
  const detached = syncMenuState(remote, { ...ctx, head: { kind: "detached", hash: H1 } });
  assert.deepEqual(detached, { pullMerge: stop("Pull into 'HEAD' Using Merge", "Check out a branch first"), pullRebase: stop("Pull into 'HEAD' Using Rebase", "Check out a branch first") });
  const unborn = syncMenuState(remote, { ...ctx, head: { kind: "unborn", branch: "main" } });
  assert.equal(unborn.pullMerge.reason, "The current branch has no commits yet");
  assert.equal(unborn.pullRebase.disabled, true);
  assert.deepEqual(syncMenuState({ ...remote, tracking: "" }, { ...ctx, remotes: [] }).pullMerge.disabled, false);
});

test("pushTarget", () => {
  const upstream = { remote: "up", name: "main", tracking: "refs/remotes/up/main" };
  assert.deepEqual(pushTarget({ branch: "feat", upstream, remotes: ["origin", "up"] }), { remote: "up", name: "main", setUpstream: false });
  assert.deepEqual(pushTarget({ branch: "feat", upstream: null, remotes: ["a", "origin"] }), { remote: "origin", name: "feat", setUpstream: true });
  assert.deepEqual(pushTarget({ branch: "feat", upstream: null, remotes: ["a", "b"] }), { remote: "a", name: "feat", setUpstream: true });
  assert.equal(pushTarget({ branch: "feat", upstream: null, remotes: [] }), null);
  assert.deepEqual(pushTarget({ branch: "feat", upstream: { local: true }, remotes: ["origin"] }), { remote: "origin", name: "feat", setUpstream: true });
});

test("推送的參數", () => {
  assert.deepEqual(PROTECTED_BRANCHES, ["main", "master"]);
  assert.deepEqual(trackingQueryArgs("feat", { remote: "origin", name: "topic" }), [
    "-c", "branch.feat.remote=origin", "-c", "branch.feat.merge=refs/heads/topic", "for-each-ref", "--format=%(upstream)", "refs/heads/feat",
  ]);
  assert.deepEqual(pushUrlArgs("origin"), [
    ["--no-optional-locks", "remote", "get-url", "--push", "--all", "origin"],
    ["--no-optional-locks", "remote", "get-url", "origin"],
  ]);
  assert.deepEqual(aheadBehindArgs("t1", "s1"), ["--no-optional-locks", "rev-list", "--left-right", "--count", "t1...s1"]);
  assert.equal(PUSH_LIST_MAX, 500);
  assert.deepEqual(setUpstreamSteps("feat", { remote: "origin", name: "topic" }), [["config", "branch.feat.remote", "origin"], ["config", "branch.feat.merge", "refs/heads/topic"]]);
});

test("parseAheadBehind", () => {
  assert.deepEqual(parseAheadBehind("2\t3\n"), { behind: 2, ahead: 3 });
  assert.deepEqual(parseAheadBehind("0\t0\n"), { behind: 0, ahead: 0 });
});

test("pushLogArgs", () => {
  const fmt = "--format=%H%x00%P%x00%an%x00%at%x00%s%x1e";
  assert.deepEqual(pushLogArgs("src", { trackingOid: "trk", remote: "origin" }), ["--no-optional-locks", "log", fmt, "-n", "501", "trk..src", "--"]);
  assert.deepEqual(pushLogArgs("src", { remote: "origin" }), ["--no-optional-locks", "log", fmt, "-n", "501", "src", "--not", "--remotes=origin/*", "--"]);
});

test("pushArgs", () => {
  assert.deepEqual(pushArgs({ remote: "origin", name: "topic", source: "aaa" }), ["push", "--porcelain", "origin", "aaa:refs/heads/topic"]);
  assert.deepEqual(pushArgs({ remote: "origin", name: "topic", source: "aaa", lease: "bbb" }), ["push", "--porcelain", "--force-with-lease=refs/heads/topic:bbb", "origin", "aaa:refs/heads/topic"]);
});

test("parsePush", () => {
  assert.deepEqual(parsePush("To ../r.git\n*\taaa:refs/heads/topic\t[new branch]\nDone\n", 0, "topic"), { ok: true, flag: "*" });
  assert.deepEqual(parsePush("To ../r.git\n \taaa:refs/heads/topic\tx..y\nDone\n", 0, "topic"), { ok: true, flag: " " });
  assert.deepEqual(parsePush("To ../r.git\n=\taaa:refs/heads/topic\t[up to date]\nDone\n", 0, "topic"), { ok: true, flag: "=" });
  assert.deepEqual(parsePush("To ../r.git\n+\taaa:refs/heads/topic\tx...y (forced update)\nDone\n", 0, "topic"), { ok: true, flag: "+" });
  assert.deepEqual(parsePush("To ../r.git\n!\taaa:refs/heads/topic\t[rejected] (fetch first)\nDone\n", 1, "topic"), { ok: false, reason: "fetch first" });
  assert.deepEqual(parsePush("To ../r.git\n!\taaa:refs/heads/topic\t[rejected] (non-fast-forward)\nDone\n", 1, "topic"), { ok: false, reason: "non-fast-forward" });
  assert.deepEqual(parsePush("To ../r.git\n!\taaa:refs/heads/topic\t[rejected] (stale info)\nDone\n", 1, "topic"), { ok: false, reason: "stale info" });
  assert.deepEqual(parsePush("To ../r.git\n!\taaa:refs/heads/topic\t[remote rejected] (failed to lock)\nDone\n", 1, "topic"), { ok: false, reason: "failed to lock" });
  assert.deepEqual(parsePush("To ../r.git\n!\taaa:refs/heads/topic\t[remote rejected] (pre-receive hook declined)\nDone\n", 1, "topic"), { ok: false, reason: "other" });
  assert.deepEqual(parsePush("To a\n \taaa:refs/heads/topic\tx..y\nDone\nTo b\n!\taaa:refs/heads/topic\t[rejected] (non-fast-forward)\nDone\n", 1, "topic"), { ok: false, reason: "other" });
  assert.deepEqual(parsePush("To a\n \taaa:refs/heads/topic\tx..y\nDone\n", 1, "topic"), { ok: false, reason: "other" });
  assert.deepEqual(parsePush("To a\n \taaa:refs/heads/other\tx..y\nDone\n", 0, "topic"), { ok: false, reason: "other" });
  assert.deepEqual(parsePush("", 128, "topic"), { ok: false, reason: "other" });
});

test("pushState", () => {
  const base = { branch: "feat", remote: "origin", name: "feat", source: "s1", trackingOid: "t1", ahead: 0, behind: 0, isNew: false, separatePush: false };
  const free = { disabled: false, reason: null };
  const no = { disabled: true, reason: null };
  assert.deepEqual(pushState({ ...base, isNew: true, trackingOid: null }), { kind: "new", line: null, push: free, force: no });
  assert.deepEqual(pushState({ ...base, source: "t1" }), { kind: "same", line: "Everything is up to date", push: no, force: no });
  assert.deepEqual(pushState({ ...base, ahead: 2 }), { kind: "ahead", line: null, push: free, force: free });
  assert.deepEqual(pushState({ ...base, ahead: 2, behind: 1 }), { kind: "diverged", line: "origin/feat has 1 commit that are not in feat.", push: free, force: free });
  assert.equal(pushState({ ...base, ahead: 1, behind: 3 }).line, "origin/feat has 3 commits that are not in feat.");
  assert.deepEqual(pushState({ ...base, behind: 2 }), { kind: "behind", line: "Nothing to push. origin/feat has 2 commits that are not in feat.", push: no, force: free });
});

test("pushState：受保護的分支與 push URL 不同", () => {
  const base = { branch: "main", remote: "origin", name: "main", source: "s1", trackingOid: "t1", ahead: 1, behind: 0, isNew: false, separatePush: false };
  const prohibited = { disabled: true, reason: 'Force push to "main" is prohibited.' };
  assert.deepEqual(pushState(base).force, prohibited);
  assert.deepEqual(pushState({ ...base, source: "t1" }).force, prohibited);
  assert.equal(pushState({ ...base, branch: "feat", name: "feat", source: "t1" }).force.disabled, true);
  assert.deepEqual(pushState({ ...base, ahead: 0, behind: 1 }).force, prohibited);
  assert.deepEqual(pushState({ ...base, isNew: true, trackingOid: null }).force, { disabled: true, reason: null });
  assert.equal(pushState({ ...base, name: "master" }).force.reason, 'Force push to "master" is prohibited.');
  const separate = { ...base, separatePush: true };
  assert.equal(pushState({ ...separate, source: "t1" }).push.disabled, false);
  assert.equal(pushState({ ...separate, ahead: 0, behind: 1 }).push.disabled, false);
  assert.equal(pushState({ ...separate, source: "t1" }).kind, "same");
});

test("各種切換計畫的 targets", () => {
  const refs = refsFor();
  const remotes = ["origin", "team/origin"];
  assert.deepEqual(checkoutPlan(byName(refs, "refs/heads/feature/x"), { refs, remotes }).targets, ["refs/heads/feature/x"]);
  assert.deepEqual(checkoutPlan(byName(refs, "refs/remotes/origin/feature/y"), { refs, remotes }).targets, ["refs/remotes/origin/feature/y"]);
  assert.deepEqual(checkoutPlan(byName(refs, "refs/remotes/origin/same"), { refs, remotes }).targets, ["refs/heads/same"]);
  assert.deepEqual(
    checkoutPlan(byName(refs, "refs/remotes/origin/behind"), { refs, remotes, ahead: 0 }).targets,
    ["refs/heads/behind", "refs/remotes/origin/behind"],
  );
  assert.deepEqual(detachPlan(H2).targets, [H2]);
  assert.deepEqual(newBranchPlan("topic", H2).targets, [H2]);
  assert.deepEqual(newBranchPlan("topic", "refs/remotes/origin/main").targets, ["refs/remotes/origin/main"]);
});

test("remoteCheckoutPlan：相同與落後的結果不變", () => {
  const refs = refsFor();
  assert.deepEqual(checkoutPlan(byName(refs, "refs/remotes/origin/same"), { refs, remotes: ["origin"] }).steps, [["switch", "same"]]);
  const behind = checkoutPlan(byName(refs, "refs/remotes/origin/behind"), { refs, remotes: ["origin"], ahead: 0 });
  assert.deepEqual(behind.steps, [["switch", "behind"], ["merge", "--no-autostash", "--ff-only", "refs/remotes/origin/behind"]]);
});

test("foldPath：檔案系統視為相同的名稱折成同一個字串", () => {
  for (const [a, b] of [["s", "ſ"], ["σ", "ς"], ["ß", "ss"], ["ẞ", "ss"], ["ΑΣ", "ας"], ["é", "é"], ["Name", "name"]]) {
    assert.equal(foldPath(a), foldPath(b), `${a} / ${b}`);
  }
  assert.notEqual(foldPath("a"), foldPath("b"));
});

test("outputMayBeCut：以 UTF-8 位元組計，達到上限就算可能被截斷", () => {
  assert.equal(outputMayBeCut("a".repeat(OUTPUT_LIMIT)), true);
  assert.equal(outputMayBeCut("a".repeat(OUTPUT_LIMIT - 1)), false);
  assert.equal(outputMayBeCut("檔".repeat(Math.ceil(OUTPUT_LIMIT / 3))), true);
  assert.equal(outputMayBeCut(""), false);
});

test("pathClashes：確定擋路的各種形狀", () => {
  const none = { paths: [], gitlinks: [] };
  const hit = (untracked, target) => pathClashes(untracked, { ...none, ...target });
  assert.deepEqual(hit(["a.txt"], { paths: ["a.txt"] }), { clashes: ["a.txt"], expand: [] });
  assert.deepEqual(hit(["a"], { paths: ["a/b"] }), { clashes: ["a"], expand: [] });
  assert.deepEqual(hit(["a/b"], { paths: ["a"] }), { clashes: ["a/b"], expand: [] });
  assert.deepEqual(hit(["a/"], { paths: ["a"] }), { clashes: ["a/"], expand: [] });
  assert.deepEqual(hit(["a/b/"], { paths: ["a"] }), { clashes: ["a/b/"], expand: [] });
});

test("pathClashes：資料夾項目底下有目標路徑時要展開，無關的路徑兩邊都空", () => {
  assert.deepEqual(pathClashes(["dir/"], { paths: ["dir/x"], gitlinks: [] }), { clashes: [], expand: ["dir/"] });
  assert.deepEqual(pathClashes(["dir/", "x.txt"], { paths: ["other/y", "z.txt"], gitlinks: [] }), { clashes: [], expand: [] });
  assert.deepEqual(pathClashes(["dirx/"], { paths: ["dir/x"], gitlinks: [] }), { clashes: [], expand: [] });
});

test("pathClashes：只差大小寫、ſ 與組合形式，回傳未追蹤那邊的原始字串", () => {
  assert.deepEqual(pathClashes(["README.md"], { paths: ["readme.md"], gitlinks: [] }), { clashes: ["README.md"], expand: [] });
  assert.deepEqual(pathClashes(["ſrc"], { paths: ["src/a.js"], gitlinks: [] }), { clashes: ["ſrc"], expand: [] });
  assert.deepEqual(pathClashes(["Dir/"], { paths: ["dir/x"], gitlinks: [] }), { clashes: [], expand: ["Dir/"] });
  assert.deepEqual(pathClashes(["caf\u0065\u0301.txt"], { paths: ["caf\u00e9.txt"], gitlinks: [] }), { clashes: ["caf\u0065\u0301.txt"], expand: [] });
});

test("pathClashes：目標的子模組路徑", () => {
  const links = { paths: [], gitlinks: ["sub"] };
  assert.deepEqual(pathClashes(["sub"], links), { clashes: ["sub"], expand: [] });
  assert.deepEqual(pathClashes(["sub/"], links), { clashes: [], expand: [] });
  assert.deepEqual(pathClashes(["a"], { paths: [], gitlinks: ["a/sub"] }), { clashes: ["a"], expand: [] });
  assert.deepEqual(pathClashes(["a/"], { paths: [], gitlinks: ["a/sub"] }), { clashes: [], expand: ["a/"] });
  assert.deepEqual(pathClashes(["a/sub/"], { paths: [], gitlinks: ["a/sub"] }), { clashes: [], expand: [] });
});

test("commitMenuState：reset 只在別的操作執行或進行中時停用", () => {
  const plain = { parents: [H2] };
  const free = { ancestor: false, blocked: false, inProgress: false, head: { kind: "branch", branch: "main", hash: H1 } };
  assert.deepEqual(commitMenuState(plain, free).reset, { disabled: false, reason: null });
  assert.deepEqual(commitMenuState(plain, { ...free, blocked: true }).reset, { disabled: true, reason: "Another operation is running" });
  assert.deepEqual(commitMenuState(plain, { ...free, inProgress: true }).reset, { disabled: true, reason: "Finish the operation in progress first" });
  assert.equal(commitMenuState(plain, { ...free, head: { kind: "detached", hash: H1 } }).reset.disabled, false);
  assert.equal(commitMenuState({ parents: [] }, free).reset.disabled, false);
  assert.equal(commitMenuState({ hash: H1, parents: [H2] }, free).reset.disabled, false);
});

test("commitMenuState：drop 依 design D1 表格由上到下取第一個成立的原因", () => {
  const plain = { parents: [H2] };
  const ok = { ancestor: true, protectedBy: null, mergesAfter: 0 };
  const free = { blocked: false, inProgress: false, head: { kind: "branch", branch: "main", hash: H1 }, drop: ok };
  const drop = (commit, state) => commitMenuState(commit, { ...free, ...state }).drop;
  const stop = (reason) => ({ disabled: true, reason });
  assert.deepEqual(drop(plain, {}), { disabled: false, reason: null });
  assert.deepEqual(drop({ parents: [H2, H3] }, {}), stop("Selected commit has 2 parents"));
  assert.deepEqual(drop({ parents: [] }, {}), stop("The initial commit cannot be dropped here"));
  assert.deepEqual(drop(plain, { blocked: true }), stop("Another operation is running"));
  assert.deepEqual(drop(plain, { inProgress: true }), stop("Finish the operation in progress first"));
  assert.deepEqual(drop(plain, { head: { kind: "detached", hash: H1 } }), stop("Dropping needs a checked-out branch"));
  assert.deepEqual(drop(plain, { drop: undefined }), stop("Checking whether the commit can be dropped"));
  assert.deepEqual(drop(plain, { drop: { ...ok, ancestor: false } }), stop("The commit is not in the current branch"));
  assert.deepEqual(drop(plain, { drop: { ...ok, protectedBy: "origin/main" } }), stop("The commit is already pushed to protected branch 'origin/main'"));
  assert.deepEqual(drop(plain, { drop: { ...ok, mergesAfter: 2 } }), stop("There are merge commits after this commit"));
});

test("commitMenuState：drop 的優先順序與查詢失敗", () => {
  const free = { blocked: false, inProgress: false, head: { kind: "detached", hash: H1 }, drop: { ancestor: true, protectedBy: null, mergesAfter: 0 } };
  assert.equal(commitMenuState({ parents: [H2, H3] }, free).drop.reason, "Selected commit has 2 parents");
  const branch = { ...free, head: { kind: "branch", branch: "main", hash: H1 } };
  assert.deepEqual(commitMenuState({ parents: [H2] }, { ...branch, drop: { failed: true } }).drop, { disabled: true, reason: "Could not check the commit" });
  assert.equal(commitMenuState({ parents: [H2] }, { ...branch, drop: { failed: true }, blocked: true }).drop.reason, "Another operation is running");
});

test("protectedIn：第一個受保護的遠端分支，略過 */HEAD，遠端名稱可含 /", () => {
  assert.equal(protectedIn(["origin/HEAD", "origin/feature", "origin/main"], ["origin"]), "origin/main");
  assert.equal(protectedIn(["team/origin/feature", "team/origin/master"], ["origin", "team/origin"]), "team/origin/master");
  assert.equal(protectedIn(["origin/HEAD", "origin/feature", "origin/main-2"], ["origin"]), null);
  assert.equal(protectedIn([], ["origin"]), null);
  assert.equal(protectedIn(["stray/main"], ["origin"]), null);
});

test("forcePlan：--discard-changes 緊接在第一步的 switch 後面，不改原計畫", () => {
  const cases = [
    [["switch", "x"], ["switch", "--discard-changes", "x"]],
    [["switch", "--detach", H1], ["switch", "--discard-changes", "--detach", H1]],
    [["switch", "-c", "n", "s"], ["switch", "--discard-changes", "-c", "n", "s"]],
    [["switch", "--no-track", "-C", "l", H1], ["switch", "--discard-changes", "--no-track", "-C", "l", H1]],
  ];
  for (const [first, expected] of cases) {
    const plan = { steps: [first], targets: ["t"], note: "n" };
    const forced = forcePlan(plan);
    assert.deepEqual(forced.steps, [expected]);
    assert.deepEqual(plan.steps, [first]);
    assert.deepEqual([forced.targets, forced.note], [["t"], "n"]);
  }
  const two = forcePlan({ steps: [["switch", "b"], ["merge", "--ff-only", "r"]] });
  assert.deepEqual(two.steps, [["switch", "--discard-changes", "b"], ["merge", "--ff-only", "r"]]);
});

test("dropLocalPlan：用確認過的雜湊、--no-track，並帶 moves 與 expect", () => {
  const plan = dropLocalPlan({ local: "feat", remote: "origin/feat", remoteRef: "refs/remotes/origin/feat", localHash: H1, remoteHash: H2 });
  assert.deepEqual(plan.steps, [["switch", "--no-track", "-C", "feat", H2]]);
  assert.deepEqual(plan.targets, [H2]);
  assert.equal(plan.moves, "feat");
  assert.deepEqual(plan.expect, { local: H1, remote: H2, remoteRef: "refs/remotes/origin/feat" });
  assert.match(plan.note, /1111111/);
  assert.match(plan.note, /origin\/feat/);
});

test("clip、resetArgs、dropArgs、rebaseOntoArgs", () => {
  assert.equal(clip("abc", 40), "abc");
  assert.equal(clip("a".repeat(40), 40), "a".repeat(40));
  assert.equal(clip("a".repeat(41), 40), `${"a".repeat(40)}…`);
  assert.deepEqual(resetArgs("hard", H1), ["reset", "--hard", H1]);
  assert.deepEqual(rebaseOntoArgs(H2, "feat"), ["rebase", "--merge", "--no-autostash", H2, "feat"]);
});

test("backupInfo 認得 reset 與 checkout；discardedInfo", () => {
  assert.deepEqual(backupInfo("refs/aidea/apply/applying/reset-x"), { phase: "applying", op: "reset", token: "x" });
  assert.deepEqual(backupInfo("refs/aidea/apply/saved/checkout-k3-9f"), { phase: "saved", op: "checkout", token: "k3-9f" });
  assert.equal(discardedRef("reset", "k3-9f"), "refs/aidea/discarded/reset-k3-9f");
  assert.deepEqual(discardedInfo(discardedRef("checkout", "k3-9f")), { op: "checkout", token: "k3-9f" });
  assert.equal(discardedInfo("refs/aidea/discarded/merge-1"), null);
  assert.equal(discardedInfo("refs/aidea/apply/saved/reset-1"), null);
});

const apply = (op, token, hash, phase = "saved") => ({ ref: `refs/aidea/apply/${phase}/${op}-${token}`, hash, phase, op, token });
const disc = (op, token, hash) => ({ ref: discardedRef(op, token), hash, op, token });

test("classifyBackups：正常、同代號同雜湊、同代號不同雜湊", () => {
  const a1 = apply("merge", "a", H1);
  const a2 = apply("reset", "b", H2, "applying");
  const a3 = apply("reset", "c", H3, "applying");
  const d1 = disc("reset", "z", H4);
  const d2 = disc("reset", "b", H2);
  const d3 = disc("reset", "c", H4);
  assert.deepEqual(classifyBackups([a1], [d1]), { backups: [a1], discarded: [d1], duplicates: [], backupConflicts: [] });
  const mixed = classifyBackups([a1, a2, a3], [d1, d2, d3]);
  assert.deepEqual(mixed.backups, [a1]);
  assert.deepEqual(mixed.discarded, [d1]);
  assert.deepEqual(mixed.duplicates, [{ apply: a2, discarded: d2 }]);
  assert.deepEqual(mixed.backupConflicts, [{ apply: a3, discarded: d3 }]);
});

test("classifyBackups：操作名稱不同的同代號不配對", () => {
  const a = apply("merge", "a", H1);
  const d = disc("reset", "a", H1);
  assert.deepEqual(classifyBackups([a], [d]), { backups: [a], discarded: [d], duplicates: [], backupConflicts: [] });
});

test("backupsBlocked：三種情況為真，全空為假", () => {
  const pair = [{ apply: apply("reset", "a", H1), discarded: disc("reset", "a", H1) }];
  assert.equal(backupsBlocked({ backupsUnknown: true, duplicates: [], backupConflicts: [] }), true);
  assert.equal(backupsBlocked({ duplicates: pair, backupConflicts: [] }), true);
  assert.equal(backupsBlocked({ duplicates: [], backupConflicts: pair }), true);
  assert.equal(backupsBlocked({ backupsUnknown: false, duplicates: [], backupConflicts: [] }), false);
});

test("backupsFingerprint：同一對不分類別相同，backupsUnknown 與清單不同就不同", () => {
  const pair = [{ apply: apply("reset", "a", H1, "applying"), discarded: disc("reset", "a", H1) }];
  const base = { backups: [], discarded: [], duplicates: [], backupConflicts: [], backupsUnknown: false };
  assert.equal(backupsFingerprint({ ...base, duplicates: pair }), backupsFingerprint({ ...base, backupConflicts: pair }));
  assert.notEqual(backupsFingerprint(base), backupsFingerprint({ ...base, backupsUnknown: true }));
  assert.notEqual(backupsFingerprint(base), backupsFingerprint({ ...base, duplicates: pair }));
  assert.notEqual(backupsFingerprint(base), backupsFingerprint({ ...base, discarded: [disc("reset", "q", H2)] }));
  assert.notEqual(backupsFingerprint(base), backupsFingerprint({ ...base, backups: [apply("merge", "m", H2)] }));
  const other = [{ apply: apply("reset", "a", H1, "applying"), discarded: disc("reset", "a", H1) }, { apply: apply("reset", "b", H2, "applying"), discarded: disc("reset", "b", H2) }];
  assert.equal(backupsFingerprint({ ...base, duplicates: other }), backupsFingerprint({ ...base, duplicates: [...other].reverse() }));
});

test("pickAutoRestore：只放回 saved 的一般備份", () => {
  const merge = apply("merge", "m", H1);
  const base = { progress: null, backups: [merge], duplicates: [], backupConflicts: [], backupsUnknown: false };
  assert.equal(pickAutoRestore(base), merge);
  assert.equal(pickAutoRestore({ ...base, progress: { kind: "merge" } }), null);
  assert.equal(pickAutoRestore({ ...base, backupsUnknown: true }), null);
  assert.equal(pickAutoRestore({ ...base, backups: [apply("merge", "m", H1, "applying")] }), null);
  assert.equal(pickAutoRestore({ ...base, backups: [apply("reset", "r", H1)] }), null);
  assert.equal(pickAutoRestore({ ...base, backups: [apply("checkout", "c", H1)] }), null);
  assert.equal(pickAutoRestore({ ...base, backups: [] }), null);
  const pair = [{ apply: apply("reset", "a", H1), discarded: disc("reset", "a", H2) }];
  assert.equal(pickAutoRestore({ ...base, backupConflicts: pair }), null);
});

test("noticeDisabled：safe 只豁免進行中，writes 在備份讀取有問題時一律停用", () => {
  const free = { busy: false, inProgress: false, backupsBlocked: false };
  assert.equal(noticeDisabled({}, free), false);
  assert.equal(noticeDisabled({}, { ...free, inProgress: true }), true);
  assert.equal(noticeDisabled({ safe: true }, { ...free, inProgress: true }), false);
  assert.equal(noticeDisabled({}, { ...free, backupsBlocked: true }), true);
  assert.equal(noticeDisabled({ safe: true }, { ...free, backupsBlocked: true }), false);
  assert.equal(noticeDisabled({ safe: true, writes: true }, { ...free, backupsBlocked: true }), true);
  assert.equal(noticeDisabled({ safe: true, writes: true }, { ...free, inProgress: true }), false);
  assert.equal(noticeDisabled({ safe: true }, { ...free, busy: true }), true);
  assert.equal(noticeDisabled({}, { ...free, busy: true }), true);
});

test("discardedPanel：最新的一份有按鈕，其餘只列出來", () => {
  assert.deepEqual(discardedPanel([]), { current: null, older: [] });
  const [a, b, c] = [disc("reset", "a", H1), disc("checkout", "b", H2), disc("reset", "c", H3)];
  assert.deepEqual(discardedPanel([a, b, c]), { current: a, older: [b, c] });
});

test("parseScript：reset 與 confirm 步驟", () => {
  for (const step of [{ reset: "soft" }, { reset: "mixed" }, { reset: "hard" }, { reset: "keep" }, { reset: null }, { confirm: true }, { confirm: false }]) {
    assert.deepEqual(parseScript(JSON.stringify({ steps: [step] })), { steps: [step] });
  }
  assert.match(parseScript(JSON.stringify({ steps: [{ reset: "bogus" }] })).error, /reset/);
  assert.match(parseScript(JSON.stringify({ steps: [{ confirm: "yes" }] })).error, /confirm/);
});

test("outputMayBeCut：沒有 TextEncoder 的引擎也算得對，各寬度的字元在邊界上", (t) => {
  const saved = globalThis.TextEncoder;
  t.after(() => { globalThis.TextEncoder = saved; });
  delete globalThis.TextEncoder;
  assert.equal(typeof globalThis.TextEncoder, "undefined");

  assert.equal(outputMayBeCut("a".repeat(OUTPUT_LIMIT)), true);
  assert.equal(outputMayBeCut("a".repeat(OUTPUT_LIMIT - 1)), false);

  const cases = [["é", 2], ["檔", 3], ["😀", 4]];
  for (const [char, width] of cases) {
    const count = Math.floor(OUTPUT_LIMIT / width);
    const rest = OUTPUT_LIMIT - count * width;
    const exact = char.repeat(count) + "a".repeat(rest);
    assert.equal(Buffer.byteLength(exact), OUTPUT_LIMIT);
    assert.equal(outputMayBeCut(exact), true, `${char} 剛好達到上限`);
    const under = exact.length > 0 && rest > 0
      ? char.repeat(count) + "a".repeat(rest - 1)
      : char.repeat(count - 1) + "a".repeat(width - 1);
    assert.equal(Buffer.byteLength(under), OUTPUT_LIMIT - 1);
    assert.equal(outputMayBeCut(under), false, `${char} 少一個位元組`);
  }
  assert.equal(outputMayBeCut("\ud800" + "a".repeat(10)), false);
});

const ORDER = ["A", "B", "C", "D", "E"];
const noMods = { platform: false, shift: false };
const cmd = { platform: true, shift: false };
const shift = { platform: false, shift: true };
const cmdShift = { platform: true, shift: true };

test("pickClick：一般點擊只選那一列", () => {
  assert.deepEqual(pickClick({ picked: ["A", "B"], anchor: "A" }, "C", noMods, ORDER), { picked: ["C"], anchor: "C", focus: "C" });
});

test("pickClick：cmd-點加入、移出與移光", () => {
  assert.deepEqual(pickClick({ picked: ["B"], anchor: "B" }, "D", cmd, ORDER), { picked: ["B", "D"], anchor: "D", focus: "D" });
  assert.deepEqual(pickClick({ picked: ["B", "D"], anchor: "D" }, "D", cmd, ORDER), { picked: ["B"], anchor: "D", focus: "B" });
  assert.deepEqual(pickClick({ picked: ["B"], anchor: "B" }, "B", cmd, ORDER), { picked: [], anchor: "B", focus: null });
});

test("pickClick：shift-點選範圍，兩個方向 hash 都排最後，anchor 不變", () => {
  assert.deepEqual(pickClick({ picked: ["B"], anchor: "B" }, "E", shift, ORDER), { picked: ["B", "C", "D", "E"], anchor: "B", focus: "E" });
  assert.deepEqual(pickClick({ picked: ["D"], anchor: "D" }, "B", shift, ORDER), { picked: ["D", "C", "B"], anchor: "D", focus: "B" });
  assert.deepEqual(pickClick({ picked: ["B", "E"], anchor: "B" }, "C", shift, ORDER), { picked: ["B", "C"], anchor: "B", focus: "C" });
});

test("pickClick：anchor 不在清單裡時 shift-點等於一般點擊", () => {
  assert.deepEqual(pickClick({ picked: ["B"], anchor: "Z" }, "D", shift, ORDER), { picked: ["D"], anchor: "D", focus: "D" });
  assert.deepEqual(pickClick({ picked: [], anchor: null }, "D", shift, ORDER), { picked: ["D"], anchor: "D", focus: "D" });
});

test("pickClick：cmd-shift 把範圍加進原本的選取，已有的不重複", () => {
  assert.deepEqual(pickClick({ picked: ["A"], anchor: "C" }, "D", cmdShift, ORDER), { picked: ["A", "C", "D"], anchor: "C", focus: "D" });
  assert.deepEqual(pickClick({ picked: ["A", "C"], anchor: "C" }, "E", cmdShift, ORDER), { picked: ["A", "C", "D", "E"], anchor: "C", focus: "E" });
  assert.deepEqual(pickClick({ picked: ["D", "A"], anchor: "C" }, "D", cmdShift, ORDER), { picked: ["A", "C", "D"], anchor: "C", focus: "D" });
});

test("pickRetain：拿掉不在清單的雜湊，焦點不在了就清空", () => {
  assert.deepEqual(pickRetain({ picked: ["B", "X", "D"], anchor: "B", focus: "D" }, ORDER), { picked: ["B", "D"], anchor: "B", focus: "D" });
  assert.deepEqual(pickRetain({ picked: ["B", "D"], anchor: "B", focus: "X" }, ORDER), { picked: [], anchor: "B", focus: null });
  assert.deepEqual(pickRetain({ picked: ["B", "D"], anchor: "X", focus: "D" }, ORDER), { picked: ["B", "D"], anchor: null, focus: "D" });
});

test("pickedOf：picked 空而有焦點提交時當作只選它", () => {
  assert.deepEqual(pickedOf({ picked: [], commit: "X" }), ["X"]);
  assert.deepEqual(pickedOf({ commit: "X" }), ["X"]);
  assert.deepEqual(pickedOf({ picked: ["A", "B"], commit: "B" }), ["A", "B"]);
  assert.deepEqual(pickedOf({ picked: [], commit: null }), []);
});

const MENU_HEAD = { kind: "branch", branch: "main", hash: H1 };
const rewordFree = { ancestor: false, blocked: false, inProgress: false, head: MENU_HEAD, drop: { ancestor: true, protectedBy: null, mergesAfter: 0 } };
const reword = (commit, state) => commitMenuState(commit, { ...rewordFree, ...state }).reword;

test("commitMenuState：reword 照 D2 表格由上到下取第一個成立的原因", () => {
  const plain = { hash: H2, parents: [H3] };
  assert.deepEqual(reword(plain, {}), { disabled: false, reason: null });
  assert.equal(reword({ hash: H2, parents: [H3, H4] }, {}).reason, "Selected commit has 2 parents");
  assert.equal(reword(plain, { blocked: true }).reason, "Another operation is running");
  assert.equal(reword(plain, { inProgress: true }).reason, "Finish the operation in progress first");
  assert.equal(reword(plain, { head: { kind: "detached", hash: H1 } }).reason, "Editing a commit message needs a checked-out branch");
  assert.equal(reword(plain, { drop: undefined }).reason, "Checking whether the commit can be edited");
  assert.equal(reword(plain, { drop: { failed: true } }).reason, "Could not check the commit");
  assert.equal(reword(plain, { drop: { ancestor: false } }).reason, "The commit is not in the current branch");
  assert.equal(reword(plain, { drop: { ancestor: true, protectedBy: "main" } }).reason, "The commit is already pushed to protected branch 'main'");
  assert.equal(reword(plain, { drop: { ancestor: true, mergesAfter: 1 } }).reason, "There are merge commits after this commit");
  assert.equal(reword(plain, {}).disabled, false);
});

test("commitMenuState：reword 的優先順序，第一個提交與 HEAD 是合併提交可以改", () => {
  const merge = { hash: H2, parents: [H3, H4] };
  const detached = { head: { kind: "detached", hash: H1 } };
  assert.equal(reword(merge, detached).reason, "Selected commit has 2 parents");
  assert.equal(reword({ hash: H2, parents: [H3] }, { ...detached, drop: { failed: true } }).reason, "Editing a commit message needs a checked-out branch");
  assert.equal(reword({ hash: H2, parents: [H3] }, { drop: { failed: true }, blocked: true }).reason, "Another operation is running");
  assert.deepEqual(reword({ hash: H1, parents: [H3, H4] }, {}), { disabled: false, reason: null });
  assert.deepEqual(reword({ hash: H2, parents: [] }, {}), { disabled: false, reason: null });
});

test("commitMenuState：revision 與 newBranch 只在別的操作執行或進行中時停用", () => {
  const plain = { hash: H2, parents: [H3] };
  const state = (extra) => commitMenuState(plain, { ...rewordFree, ...extra });
  assert.deepEqual(state({}).revision, { disabled: false, reason: null });
  assert.deepEqual(state({}).newBranch, { disabled: false, reason: null });
  assert.deepEqual(state({ blocked: true }).revision, { disabled: true, reason: "Another operation is running" });
  assert.deepEqual(state({ inProgress: true }).newBranch, { disabled: true, reason: "Finish the operation in progress first" });
});

test("commitMenuState：many 時五項都是 Select a single commit，many 為假時不變", () => {
  const plain = { hash: H2, parents: [H3] };
  const many = commitMenuState(plain, { ...rewordFree, many: true });
  for (const key of ["reset", "revision", "newBranch", "cherryPick", "revert"]) {
    assert.deepEqual(many[key], { disabled: true, reason: "Select a single commit" }, key);
  }
  const single = commitMenuState(plain, { ...rewordFree, many: false });
  assert.deepEqual(single, commitMenuState(plain, rewordFree));
  assert.deepEqual(single.reset, { disabled: false, reason: null });
  assert.deepEqual(single.cherryPick, { disabled: false, reason: null });
});

const linear = [
  { hash: "e", parents: ["d"] }, { hash: "d", parents: ["c"] }, { hash: "c", parents: ["b"] },
  { hash: "b", parents: ["a"] }, { hash: "a", parents: [] },
];

test("selectionShape：相鄰的選取有 newest 與 oldest", () => {
  const shape = selectionShape(linear, ["b", "c"]);
  assert.equal(shape.adjacent, true);
  assert.equal(shape.newest, "c");
  assert.equal(shape.oldest, "b");
  assert.deepEqual(shape.merges, []);
  assert.deepEqual(shape.roots, []);
  assert.equal(selectionShape(linear, ["d", "c", "b"]).newest, "d");
});

test("selectionShape：不相鄰時 newest 與 oldest 是 null", () => {
  assert.deepEqual(selectionShape(linear, ["b", "d"]), { merges: [], roots: [], adjacent: false, newest: null, oldest: null });
});

test("selectionShape：合併提交、第一個提交", () => {
  const commits = [{ hash: "m", parents: ["x", "y"] }, { hash: "x", parents: ["r"] }, { hash: "r", parents: [] }];
  const shape = selectionShape(commits, ["m", "x"]);
  assert.deepEqual(shape.merges, [{ hash: "m", parents: ["x", "y"] }]);
  assert.equal(shape.adjacent, false);
  const withRoot = selectionShape(commits, ["x", "r"]);
  assert.deepEqual(withRoot.roots, [{ hash: "r", parents: [] }]);
  assert.equal(withRoot.adjacent, false);
});

test("selectionShape：兩個選取的父提交相同（分岔）不相鄰", () => {
  const fork = [{ hash: "p", parents: ["a"] }, { hash: "q", parents: ["a"] }, { hash: "a", parents: [] }];
  assert.equal(selectionShape(fork, ["p", "q"]).adjacent, false);
});

test("selectionShape：單選相鄰，空選取不相鄰", () => {
  assert.deepEqual(selectionShape(linear, ["c"]), { merges: [], roots: [], adjacent: true, newest: "c", oldest: "c" });
  assert.equal(selectionShape(linear, []).adjacent, false);
});

test("parseParents：rev-list --no-walk --parents 的輸出", () => {
  assert.deepEqual(parseParents(`${H1} ${H2}\n${H3}\n${H4} ${H1} ${H2}\n`), [
    { hash: H1, parents: [H2] }, { hash: H3, parents: [] }, { hash: H4, parents: [H1, H2] },
  ]);
  assert.deepEqual(parseParents(""), []);
});

const shapeOf = (picked) => selectionShape(linear, picked);
const SEL_FREE = {
  blocked: false, inProgress: false, head: MENU_HEAD,
};
const sameLine = { ancestor: true, sameLine: true, oldest: "b", protectedBy: null, mergesAfter: 0 };
const selection = (shape, answer, extra) => selectionMenuState(shape, answer, { ...SEL_FREE, ...extra });

test("selectionMenuState：可用時兩項都可以", () => {
  assert.deepEqual(selection(shapeOf(["b", "c"]), sameLine), { drop: { disabled: false, reason: null }, squash: { disabled: false, reason: null } });
});

test("selectionMenuState：D2 第二張表每一列", () => {
  const adjacent = shapeOf(["b", "c"]);
  const both = (shape, answer, extra) => {
    const r = selection(shape, answer, extra);
    return [r.drop.reason, r.squash.reason];
  };
  const mergeShape = selectionShape([{ hash: "m", parents: ["x", "y", "z"] }, { hash: "x", parents: [] }], ["m", "x"]);
  assert.deepEqual(both(mergeShape, undefined), ["Selected commit has 3 parents", "Selected commit has 3 parents"]);
  assert.deepEqual(both(shapeOf(["a", "b"]), undefined), ["The initial commit cannot be dropped here", `Commit ${"a"} has 0 parents`]);
  assert.deepEqual(both(adjacent, sameLine, { blocked: true }), ["Another operation is running", "Another operation is running"]);
  assert.deepEqual(both(adjacent, sameLine, { inProgress: true }), ["Finish the operation in progress first", "Finish the operation in progress first"]);
  assert.deepEqual(both(adjacent, sameLine, { head: { kind: "detached", hash: H1 } }), ["Dropping needs a checked-out branch", "Squashing needs a checked-out branch"]);
  assert.deepEqual(both(adjacent, undefined), ["Checking whether the commits can be edited", "Checking whether the commits can be edited"]);
  assert.deepEqual(both(adjacent, { failed: true }), ["Could not check the commits", "Could not check the commits"]);
  assert.deepEqual(both(adjacent, { ...sameLine, ancestor: false }), ["The commit is not in the current branch", "The commit is not in the current branch"]);
  const pushed = "The commit is already pushed to protected branch 'main'";
  assert.deepEqual(both(adjacent, { ...sameLine, protectedBy: "main" }), [pushed, pushed]);
  const merges = "There are merge commits after this commit";
  assert.deepEqual(both(adjacent, { ...sameLine, sameLine: false }), [merges, merges]);
  assert.deepEqual(both(adjacent, { ...sameLine, mergesAfter: 2 }), [merges, merges]);
});

test("selectionMenuState：不相鄰只影響 squash，前兩列在查詢回來前照樣顯示", () => {
  const apart = shapeOf(["b", "d"]);
  assert.deepEqual(selection(apart, sameLine), { drop: { disabled: false, reason: null }, squash: { disabled: true, reason: "Only adjacent commits can be squashed here" } });
  const root = shapeOf(["a", "b"]);
  assert.equal(selection(root, undefined).drop.reason, "The initial commit cannot be dropped here");
  assert.match(selection(root, undefined).squash.reason, /^Commit a has 0 parents$/);
  assert.equal(selection(apart, undefined).squash.reason, "Checking whether the commits can be edited");
});

const gpgsig = ["-----BEGIN PGP SIGNATURE-----", "", "abc", "-----END PGP SIGNATURE-----"].join("\n ");
const commitText = (extra = "", message = "subject\n\nbody\n") =>
  `tree ${H1}\nparent ${H2}\nauthor Ann Lee <ann@x.org> 1700000000 +0800\ncommitter Bob <bob@x.org> 1700000100 +0000\n${extra}\n${message}`;

test("parseCommitObject：一個父提交與一般訊息", () => {
  const parsed = parseCommitObject(commitText());
  assert.equal(parsed.tree, H1);
  assert.deepEqual(parsed.parents, [H2]);
  assert.deepEqual(parsed.author, { name: "Ann Lee", email: "ann@x.org", when: "1700000000 +0800" });
  assert.equal(parsed.authorLine, "Ann Lee <ann@x.org> 1700000000 +0800");
  assert.deepEqual(parsed.headers.map((h) => h.name), ["tree", "parent", "author", "committer"]);
  assert.equal(parsed.message, "subject\n\nbody\n");
});

test("parseCommitObject：多行 gpgsig 是一個標頭", () => {
  const parsed = parseCommitObject(commitText(`gpgsig ${gpgsig}\n`));
  assert.deepEqual(parsed.headers.map((h) => h.name), ["tree", "parent", "author", "committer", "gpgsig"]);
  assert.equal(parsed.headers.at(-1).value, gpgsig.replace(/\n /g, "\n"));
  assert.equal(parsed.message, "subject\n\nbody\n");
});

test("parseCommitObject：沒有父提交、兩個父提交", () => {
  const root = parseCommitObject(`tree ${H1}\nauthor A <a@b> 1 +0000\ncommitter A <a@b> 1 +0000\n\nroot\n`);
  assert.deepEqual(root.parents, []);
  const merge = parseCommitObject(`tree ${H1}\nparent ${H2}\nparent ${H3}\nauthor A <a@b> 1 +0000\ncommitter A <a@b> 1 +0000\n\nmerge\n`);
  assert.deepEqual(merge.parents, [H2, H3]);
});

test("parseCommitObject：訊息逐字保留空行與結尾空行", () => {
  const message = "a\n\n\nb\n\n\n";
  assert.equal(parseCommitObject(commitText("", message)).message, message);
  assert.equal(parseCommitObject(commitText("", "")).message, "");
});

const short = (hash) => hash.slice(0, 7);
const block = (text, hash = H3) => rewriteBlock(parseCommitObject(text), hash);

test("rewriteBlock：一般提交通過，\\r\\n 不擋", () => {
  assert.equal(block(commitText()), null);
  assert.equal(block(commitText("", "a\r\nb\r\n")), null);
  assert.equal(block(commitText(`gpgsig ${gpgsig}\n`)), null);
});

test("rewriteBlock：多出來的標頭", () => {
  assert.equal(block(commitText("encoding ISO-8859-1\n")), `Commit ${short(H3)} has headers this panel cannot copy (encoding).`);
  assert.equal(block(commitText(`mergetag object ${H1}\n type commit\n`)), `Commit ${short(H3)} has headers this panel cannot copy (mergetag).`);
  assert.equal(block(commitText("encoding x\nmergetag y\n")), `Commit ${short(H3)} has headers this panel cannot copy (encoding, mergetag).`);
  assert.equal(block(commitText("gpgsig-sha256 sig\n")), null);
});

test("rewriteBlock：訊息不是 UTF-8", () => {
  const reason = `The message of commit ${short(H3)} is not UTF-8 text.`;
  assert.equal(block(commitText("", "caf�\n")), reason);
  assert.equal(block(commitText("", "a\0b\n")), reason);
});

test("rewriteBlock：訊息合法而作者行不是 UTF-8", () => {
  const text = commitText().replace("Ann Lee", "Andr�");
  assert.equal(block(text), `The author of commit ${short(H3)} is not UTF-8 text.`);
});

test("rewriteBlock：訊息不以換行結尾", () => {
  assert.equal(block(commitText("", "no newline")), `The message of commit ${short(H3)} does not end with a newline.`);
});

test("rewriteBlock：訊息的上限是 256 KiB 的位元組", () => {
  const reason = `The message of commit ${short(H3)} is longer than 256 KB.`;
  assert.equal(MESSAGE_LIMIT, 256 * 1024);
  assert.equal(block(commitText("", `${"a".repeat(MESSAGE_LIMIT)}\n`)), reason);
  assert.equal(block(commitText("", `${"a".repeat(MESSAGE_LIMIT - 1)}\n`)), null);
  assert.equal(block(commitText("", `${"檔".repeat(100000)}\n`)), reason);
});

test("utf8Length：位元組數、代理對、stopAt", () => {
  assert.equal(utf8Length("abc"), 3);
  assert.equal(utf8Length("é"), 2);
  assert.equal(utf8Length("檔"), 3);
  assert.equal(utf8Length("😀"), 4);
  assert.equal(utf8Length("\ud800"), 3);
  assert.ok(utf8Length("a".repeat(100), 10) >= 10);
  assert.ok(utf8Length("a".repeat(100), 10) < 100);
});

test("cleanMessage：去行尾的空格、tab、\\r，合併空行，去頭尾空行", () => {
  assert.equal(cleanMessage("a  \t\r\n\n\n b\n\n"), "a\n\n b\n");
  assert.equal(cleanMessage("\n\nsubject"), "subject\n");
  assert.equal(cleanMessage("a\r\nb\r\n"), "a\nb\n");
});

test("cleanMessage：行尾的 \\v、\\f 與 # 行保留，全空白回空字串", () => {
  assert.equal(cleanMessage("a\v\nb\f\n"), "a\v\nb\f\n");
  assert.equal(cleanMessage("# keep\nbody\n"), "# keep\nbody\n");
  assert.equal(cleanMessage(" \n\t\n"), "");
  assert.equal(cleanMessage(""), "");
});

test("squashMessage：新到舊的順序、兩個空行、沒有結尾換行", () => {
  assert.equal(squashMessage(["C\n", "B\n"]), "C\n\n\nB");
  assert.equal(squashMessage(["only\n\n"]), "only");
});

test("squashMessage：完全相同的只留一則", () => {
  assert.equal(squashMessage(["same\n", "same\n", "other\n"]), "same\n\n\nother");
});

test("squashMessage：fixup!、squash! 的目標在這批裡就去掉標題", () => {
  assert.equal(squashMessage(["fixup! Add parser\n", "Add parser\n"]), "Add parser");
  assert.equal(squashMessage(["squash! Add parser\n\nmore detail\n", "Add parser\n"]), "more detail\n\n\nAdd parser");
});

test("squashMessage：amend! 去掉標題後內文開頭沒有空行", () => {
  assert.equal(squashMessage(["amend! Add parser\n\nExtra body\n", "Add parser\n"]), "Extra body\n\n\nAdd parser");
});

test("squashMessage：目標不在這批裡原樣保留，去掉後是空的整則略過", () => {
  assert.equal(squashMessage(["fixup! Missing\n", "Add parser\n"]), "fixup! Missing\n\n\nAdd parser");
  assert.equal(squashMessage(["fixup! A\n", "A\n", "B\n"]), "A\n\n\nB");
});

test("messageSweep：正常且 20 秒內不清", () => {
  assert.equal(messageSweep({ token: "a", message: "x", at: 1000 }, 5000), false);
  assert.equal(messageSweep({ token: "a", message: null, at: 1000 }, 5000), false);
  assert.equal(messageSweep(null, 5000), false);
  assert.equal(messageSweep(undefined, 5000), false);
});

test("messageSweep：不是物件、缺欄位、過期就清", () => {
  assert.equal(messageSweep("x", 0), true);
  assert.equal(messageSweep(5, 0), true);
  assert.equal(messageSweep({ message: "x", at: 1 }, 2), true);
  assert.equal(messageSweep({ token: 1, message: "x", at: 1 }, 2), true);
  assert.equal(messageSweep({ token: "a", message: "x" }, 2), true);
  assert.equal(messageSweep({ token: "a", message: "x", at: "1" }, 2), true);
  assert.equal(messageSweep({ token: "a", message: "x", at: 1000 }, 21000), true);
  assert.equal(messageSweep({ token: "a", message: null, at: 1000 }, 21000), true);
  assert.equal(messageSweep({ token: "a", message: "x", at: 1000 }, 20999), false);
});

test("messageSweep：過期清理讀到過期值後再讀到新答案，新答案不清", () => {
  const now = 100000;
  assert.equal(messageSweep({ token: "old", message: "x", at: 1 }, now), true);
  assert.equal(messageSweep({ token: "new", message: "y", at: now - 1 }, now), false);
});

test("clearIfSame：token 與 at 都同才清", () => {
  const received = { token: "a", message: "x", at: 1 };
  assert.equal(clearIfSame({ token: "a", message: "x", at: 1 }, received), true);
  assert.equal(clearIfSame({ token: "a", message: "other", at: 1 }, received), true);
  assert.equal(clearIfSame({ token: "b", message: "x", at: 1 }, received), false);
  assert.equal(clearIfSame({ token: "a", message: "x", at: 2 }, received), false);
  assert.equal(clearIfSame(null, received), false);
  assert.equal(clearIfSame("x", received), false);
});

test("clearIfSame：接到的答案沒有 token 或 at 時不清", () => {
  assert.equal(clearIfSame({ message: "x" }, { message: null }), false);
  assert.equal(clearIfSame({ message: null }, { message: null }), false);
  assert.equal(clearIfSame({}, {}), false);
  assert.equal(clearIfSame({ token: "a", at: 1 }, { token: "a", message: null }), false);
  assert.equal(clearIfSame({ token: "a", at: 1 }, { at: 1, message: null }), false);
  assert.equal(clearIfSame({ token: "a", at: 1 }, null), false);
});

test("clearIfSame：兩份答案交錯時不清別人的", () => {
  const a = { token: "a", message: "x", at: 1 };
  assert.equal(clearIfSame({ token: "b", message: "y", at: 2 }, a), false);
  const cancelA = { token: "a", message: null, at: 1 };
  assert.equal(clearIfSame({ token: "b", message: null, at: 2 }, cancelA), false);
  assert.equal(clearIfSame({ token: "b", message: "y", at: 2 }, cancelA), false);
});

test("orphanAnswer：沒有被蓋掉的問題、答案不是它的、還沒有答案時不做事", () => {
  const orphaned = { kind: "reword", token: "a", at: 1 };
  assert.equal(orphanAnswer(null, { token: "a", message: "x", at: 1000 }, 2000), null);
  assert.equal(orphanAnswer(undefined, { token: "a", message: "x", at: 1000 }, 2000), null);
  assert.equal(orphanAnswer(orphaned, null, 2000), null);
  assert.equal(orphanAnswer(orphaned, { token: "b", message: "x", at: 1000 }, 2000), null);
  assert.equal(orphanAnswer(orphaned, { message: "x", at: 1000 }, 2000), null);
  assert.equal(orphanAnswer(orphaned, { token: "a", message: "x" }, 2000), null);
  assert.equal(orphanAnswer(orphaned, "a", 2000), null);
  assert.equal(orphanAnswer({ kind: "reword", token: "", at: 1 }, { token: "", message: "x", at: 1000 }, 2000), null);
});

test("orphanAnswer：OK 的訊息留成草稿，Cancel 丟掉", () => {
  const orphaned = { kind: "squash", token: "a", at: 1 };
  assert.equal(orphanAnswer(orphaned, { token: "a", message: "fix\n", at: 1000 }, 2000), "draft");
  assert.equal(orphanAnswer(orphaned, { token: "a", message: null, at: 1000 }, 2000), "discard");
});

test("orphanAnswer：不是字串、超過上限的訊息當作沒有答案，丟掉", () => {
  const orphaned = { kind: "reword", token: "a", at: 1 };
  assert.equal(orphanAnswer(orphaned, { token: "a", message: 5, at: 1000 }, 2000), "discard");
  assert.equal(orphanAnswer(orphaned, { token: "a", at: 1000 }, 2000), "discard");
  assert.equal(orphanAnswer(orphaned, { token: "a", message: "x".repeat(MESSAGE_LIMIT + 1), at: 1000 }, 2000), "discard");
  assert.equal(orphanAnswer(orphaned, { token: "a", message: "x".repeat(MESSAGE_LIMIT), at: 1000 }, 2000), "draft");
});

test("orphanAnswer：答案過了 20 秒就不收，被蓋掉的問題一起丟", () => {
  const orphaned = { kind: "reword", token: "a", at: 1 };
  assert.equal(orphanAnswer(orphaned, { token: "a", message: "x", at: 1000 }, 20999), "draft");
  assert.equal(orphanAnswer(orphaned, { token: "a", message: "x", at: 1000 }, 21000), "expire");
  assert.equal(orphanAnswer(orphaned, { token: "a", message: null, at: 1000 }, 21000), "expire");
});

test("withoutAction：null 與沒有該按鈕時原物件", () => {
  assert.equal(withoutAction(null, "reopen"), null);
  const bare = { tone: "error", title: "t", lines: [], closable: true };
  assert.equal(withoutAction(bare, "reopen"), bare);
  const other = { ...bare, actions: [{ id: "undo", label: "Undo" }] };
  assert.equal(withoutAction(other, "reopen"), other);
});

test("withoutAction：只去掉該按鈕，不改傳入的物件", () => {
  const notice = { tone: "error", title: "t", lines: ["a"], closable: false, actions: [{ id: "undo", label: "Undo" }, { id: "reopen", label: "Reopen Message…" }] };
  const copy = structuredClone(notice);
  const next = withoutAction(notice, "reopen");
  assert.deepEqual(next, { tone: "error", title: "t", lines: ["a"], closable: false, actions: [{ id: "undo", label: "Undo" }] });
  assert.deepEqual(notice, copy);
  assert.notEqual(next, notice);
});

test("repoKeep：smart、執行中、pending、draft 各自留", () => {
  const repos = new Map([
    ["/a", { root: "/a", smart: {} }], ["/b", { root: "/b" }], ["/c", { root: "/c" }],
    ["/d", { root: "/d" }], ["/e", { root: "/e", draft: { kind: "reword" } }], ["/f", { root: "/f", draft: null }],
  ]);
  assert.deepEqual([...repoKeep(repos.values(), { busyRoot: "/b", pendingRoot: "/c" })].sort(), ["/a", "/b", "/c", "/e"]);
  assert.deepEqual([...repoKeep(repos, { busyRoot: null, pendingRoot: null })].sort(), ["/a", "/e"]);
});

test("repoKeep：有 draft 的 repo 不被淘汰，draft 清掉後可以", () => {
  const repos = new Map();
  let order = [];
  for (let i = 0; i < 10; i++) {
    const root = `/r${i}`;
    repos.set(root, { root, draft: i === 0 ? { kind: "squash" } : null });
    order = touch(order, root);
  }
  const keep = () => repoKeep(repos.values(), { busyRoot: null, pendingRoot: null });
  assert.equal(pickEviction(order, keep()), "/r1");
  repos.get("/r0").draft = null;
  assert.equal(pickEviction(order, keep()), "/r0");
});

test("rewriteMap：改訊息，chain 空與非空", () => {
  assert.equal(rewriteMap([H1], H2, []), `${H1} ${H2}\n`);
  assert.equal(rewriteMap([H1], H2, [[H3, H4]]), `${H1} ${H2}\n${H3} ${H4}\n`);
});

test("rewriteMap：壓縮兩個與三個，每個舊的都對到同一個新的，再接 chain", () => {
  assert.equal(rewriteMap([H1, H2], H4, []), `${H1} ${H4}\n${H2} ${H4}\n`);
  const chain = [[H3, "5".repeat(40)]];
  assert.equal(rewriteMap([H1, H2, H3], H4, chain), `${H1} ${H4}\n${H2} ${H4}\n${H3} ${H4}\n${H3} ${"5".repeat(40)}\n`);
});

test("parseGitVersion 與 versionAtLeast", () => {
  assert.deepEqual(parseGitVersion("git version 2.50.1 (Apple Git-155)\n"), [2, 50, 1]);
  assert.deepEqual(parseGitVersion("git version 2.39.5"), [2, 39, 5]);
  assert.deepEqual(parseGitVersion("git version 2.40.0.windows.1"), [2, 40, 0]);
  assert.deepEqual(parseGitVersion("git version 2.40"), [2, 40, 0]);
  assert.equal(parseGitVersion("nope"), null);
  assert.equal(versionAtLeast([2, 39, 5], [2, 40, 0]), false);
  assert.equal(versionAtLeast([2, 40, 0], [2, 40, 0]), true);
  assert.equal(versionAtLeast([2, 50, 1], [2, 40, 0]), true);
  assert.equal(versionAtLeast([3, 0, 0], [2, 40, 0]), true);
});

test("dropArgs：四個 -c 加 rebase -i 的參數與三個環境變數", () => {
  const { args, env } = dropArgs([H2, H4], H2);
  assert.deepEqual(args, [
    "-c", "rebase.missingCommitsCheck=ignore", "-c", "rebase.abbreviateCommands=false", "-c", "core.commentChar=#", "-c", "rebase.instructionFormat=%s",
    "rebase", "-i", "--empty=drop", "--no-autosquash", "--no-rebase-merges", "--no-update-refs", "--no-autostash", `${H2}^`,
  ]);
  assert.deepEqual(env, [`AIDEA_DROP=${H2} ${H4}`, "GIT_EDITOR=true", `GIT_SEQUENCE_EDITOR=${DROP_EDITOR}`]);
});

test("DROP_EDITOR 的形狀", () => {
  assert.ok(DROP_EDITOR.startsWith('f() { awk -v drop="$AIDEA_DROP"'));
  assert.ok(DROP_EDITOR.endsWith("; f"));
  assert.ok(!DROP_EDITOR.includes("\n"));
});

test("dropNoticeLines：1、10、11 個與 40 字截斷", () => {
  assert.deepEqual(dropNoticeLines(["one"]), ['"one"']);
  const ten = Array.from({ length: 10 }, (_, i) => `s${i}`);
  assert.deepEqual(dropNoticeLines(ten), ten.map((s) => `"${s}"`));
  assert.deepEqual(dropNoticeLines([...ten, "s10"]), [...ten.map((s) => `"${s}"`), "..."]);
  assert.deepEqual(dropNoticeLines(["x".repeat(41)]), [`"${"x".repeat(40)}…"`]);
  assert.deepEqual(dropNoticeLines(["x".repeat(40)]), [`"${"x".repeat(40)}"`]);
});

test("parseScript：commit 的 with", () => {
  const ok = (step) => parseScript(JSON.stringify({ steps: [step] })).error;
  assert.equal(ok({ commit: "abc1234", with: "cmd-shift" }), undefined);
  assert.equal(ok({ commit: "abc1234", with: "cmd" }), undefined);
  assert.equal(ok({ commit: "abc1234", with: "shift" }), undefined);
  assert.equal(ok({ commit: "abc1234" }), undefined);
  assert.match(ok({ commit: "abc1234", with: "alt" }), /with/);
  assert.match(ok({ commit: "abc1234", with: 1 }), /with/);
  assert.match(ok({ with: "cmd" }), /step 1/);
});

test("parseScript：message 步驟", () => {
  const ok = (step) => parseScript(JSON.stringify({ steps: [step] })).error;
  assert.equal(ok({ message: "x" }), undefined);
  assert.equal(ok({ message: null }), undefined);
  assert.equal(ok({ message: "" }), undefined);
  assert.match(ok({ message: 1 }), /message/);
  assert.match(ok({ message: "x", extra: 1 }), /unknown key/);
});

test("branchMenuState：目前分支隱藏 Delete，停用原因與順序同其他選單", () => {
  const ok = { disabled: false, reason: null };
  assert.deepEqual(branchMenuState({ current: false }, {}), { rename: ok, delete: { hidden: false, ...ok } });
  assert.deepEqual(branchMenuState({ current: true }, {}), { rename: ok, delete: { hidden: true, ...ok } });
  const busy = { disabled: true, reason: "Another operation is running" };
  const progress = { disabled: true, reason: "Finish the operation in progress first" };
  assert.deepEqual(branchMenuState({ current: false }, { blocked: true, inProgress: true }), { rename: busy, delete: { hidden: false, ...busy } });
  assert.deepEqual(branchMenuState({ current: true }, { inProgress: true }), { rename: progress, delete: { hidden: true, ...progress } });
});

test("cleanBranchTyping：第一段與不動點迴圈", () => {
  assert.equal(cleanBranchTyping("a b\tc\x7fd"), "a-b-c-d");
  assert.equal(cleanBranchTyping("a~b:c^d?e*f\"g[h\\i"), "abcdefghi");
  for (const text of ["~-f", ":-f", '"-f"', "-f", ".-/f"]) assert.equal(cleanBranchTyping(text), "f", text);
  assert.equal(cleanBranchTyping("a@@{{b"), "ab");
  assert.equal(cleanBranchTyping("a//b"), "a/b");
  assert.equal(cleanBranchTyping("a/./b"), "a/b");
  assert.equal(cleanBranchTyping("a..b"), "a.b");
  assert.equal(cleanBranchTyping("a...b"), "a.b");
  assert.equal(cleanBranchTyping("a./b"), "a/b");
  assert.equal(cleanBranchTyping("foo "), "foo-");
  for (const clean of ["main", "feature/x-1", "a@b", "v1.2.3"]) assert.equal(cleanBranchTyping(clean), clean);
  const once = cleanBranchTyping("..//-x@{/.y");
  assert.equal(cleanBranchTyping(once), once);
});

test("cleanBranchName：結尾的 . / .lock 重複拿掉，不去頭尾空白", () => {
  assert.equal(cleanBranchName("foo."), "foo");
  assert.equal(cleanBranchName("foo/"), "foo");
  assert.equal(cleanBranchName("foo.lock"), "foo");
  assert.equal(cleanBranchName("foo.lock.lock"), "foo");
  assert.equal(cleanBranchName("foo.lock/"), "foo");
  assert.equal(cleanBranchName("foo/.lock/"), "foo/lock");
  assert.equal(cleanBranchName("foo.lock/bar"), "foo.lock/bar");
  assert.equal(cleanBranchName("foo "), "foo-");
  assert.equal(cleanBranchName("foo "), cleanBranchName(cleanBranchTyping("foo ")));
  assert.equal(cleanBranchName("main"), "main");
  assert.equal(cleanBranchName("..."), "");
});

test("validBranchName：整理規則管不到的情況", () => {
  for (const name of ["main", "a/b", "a@b", "@a", "v1.2", "a.lockx", "日本語"]) assert.equal(validBranchName(name), true, name);
  for (const name of ["", "-f", "a/", "/a", "a//b", "a/.b", ".a", "a.", "foo.lock/bar", "a.lock.lock/b", "a.lock", "a@{b", "a..b", "a b", "a\x01b", "a\x7fb", "a~b", "a^b", "a:b", "a?b", "a*b", "a[b", "a\\b"]) {
    assert.equal(validBranchName(name), false, JSON.stringify(name));
  }
});

test("caseTwin：只差拼法的名稱，用 foldPath 折疊", () => {
  assert.equal(caseTwin("feature", ["Feature", "other"]), "Feature");
  assert.equal(caseTwin("Topic/sub", ["topic"]), "topic");
  assert.equal(caseTwin("topic", ["Topic/sub"]), "Topic/sub");
  assert.equal(caseTwin("ς", ["Σ"]), "Σ");
  assert.equal(caseTwin("caf\u00e9", ["cafe\u0301".replace("e", "E")]), "cafE\u0301");
  assert.equal(caseTwin("feature", ["feature", "other"]), null);
  assert.equal(caseTwin("topic", ["topic/sub"]), null);
  assert.equal(caseTwin("topic/sub", ["topic"]), null);
  assert.equal(caseTwin("topic", ["topic/sub", "Topic/x"]), "Topic/x");
  assert.equal(caseTwin("a", []), null);
});

test("renameError：六條依序", () => {
  const ctx = { old: "old", locals: ["old", "main", "topic/sub", "x/y"], remotes: ["origin/foo", "origin/old"] };
  assert.equal(renameError("", ctx), "Specify name for the new branch");
  assert.equal(renameError("head", ctx), "HEAD is a reserved keyword");
  assert.equal(renameError("Head", ctx), "HEAD is a reserved keyword");
  assert.equal(renameError("origin/foo", ctx), "Branch name origin/foo conflicts with remote branch with the same name");
  assert.equal(renameError("topic", ctx), "Branch name topic conflicts with local branch directory with the same name");
  assert.equal(renameError("x/y/z", ctx), "Branch name x/y/z conflicts with local branch directory with the same name");
  assert.equal(renameError("main", ctx), "Branch name main already exists");
  assert.equal(renameError("old", ctx), "Branch name old already exists");
  assert.equal(renameError("foo.lock/bar", ctx), "Branch name foo.lock/bar is not valid");
  assert.equal(renameError("fresh", ctx), null);
});

test("renameError：條件重疊時取靠前的，舊名稱不算資料夾衝突", () => {
  const ctx = { old: "old", locals: ["old", "main"], remotes: ["main"] };
  assert.equal(renameError("main", ctx), "Branch name main conflicts with remote branch with the same name");
  const own = { old: "topic", locals: ["topic"], remotes: [] };
  assert.equal(renameError("topic/sub", own), null);
  const sub = { old: "topic/sub", locals: ["topic/sub"], remotes: [] };
  assert.equal(renameError("topic", sub), null);
  const taken = { old: "x", locals: ["x", "topic", "topic/sub"], remotes: [] };
  assert.equal(renameError("topic/sub", taken), "Branch name topic/sub conflicts with local branch directory with the same name");
  assert.equal(renameError("topic/other", taken), "Branch name topic/other conflicts with local branch directory with the same name");
  assert.equal(renameError("topic/sub/deep", { old: "o", locals: ["o", "topic/sub"], remotes: [] }), "Branch name topic/sub/deep conflicts with local branch directory with the same name");
});

test("targetClash：exists、twin、dir 依序，except 以原字串扣掉來源", () => {
  assert.deepEqual(targetClash("Feature", ["Feature", "feature"]), { kind: "exists", other: "Feature" });
  assert.deepEqual(targetClash("feature", ["Feature"]), { kind: "twin", other: "Feature" });
  assert.deepEqual(targetClash("topic/sub", ["topic"]), { kind: "dir", other: "topic" });
  assert.deepEqual(targetClash("topic", ["topic/sub"]), { kind: "dir", other: "topic/sub" });
  assert.deepEqual(targetClash("topic", ["Topic/x", "topic/sub"]), { kind: "twin", other: "Topic/x" });
  assert.equal(targetClash("fresh", ["main"]), null);
  assert.equal(targetClash("topic/sub", ["topic"], { except: ["topic"] }), null);
  assert.equal(targetClash("topic", ["topic/sub"], { except: ["topic/sub"] }), null);
  assert.equal(targetClash("mycase", ["MyCase"], { except: ["MyCase"] }), null);
  assert.deepEqual(targetClash("mycase", ["MyCase"], { except: ["mycase"] }), { kind: "twin", other: "MyCase" });
  assert.deepEqual(targetClash("x", ["x"], { except: [] }), { kind: "exists", other: "x" });
});

test("sourceClash：只有 twin", () => {
  assert.deepEqual(sourceClash("Feature", ["feature"]), { kind: "twin", other: "feature" });
  assert.equal(sourceClash("feature", ["feature", "topic"]), null);
  assert.equal(sourceClash("topic", ["topic/sub"]), null);
});

test("parseBranchList：refname、雜湊、symref", () => {
  const out = `refs/heads/main\0${H1}\0\nrefs/heads/alias\0${H1}\0refs/heads/main\nrefs/heads/a/b\0${H2}\0\n`;
  assert.deepEqual(parseBranchList(out), [
    { name: "main", hash: H1, symref: "" },
    { name: "alias", hash: H1, symref: "refs/heads/main" },
    { name: "a/b", hash: H2, symref: "" },
  ]);
  assert.deepEqual(parseBranchList(""), []);
});

test("parseWorktreeHeads：只取 branch 欄位", () => {
  const rec = (...fields) => fields.join("\0") + "\0\0";
  const out = rec("worktree /path/to/main", `HEAD ${H1}`, "branch refs/heads/main")
    + rec("worktree /path/to/bare", "bare")
    + rec("worktree /path/to/detached", `HEAD ${H2}`, "detached")
    + rec("worktree /path/to/new", `HEAD ${"0".repeat(40)}`, "branch refs/heads/Topic/sub")
    + rec("worktree /path/to/line\nbranch refs/heads/fake", `HEAD ${H3}`, "branch refs/heads/real");
  assert.deepEqual(parseWorktreeHeads(out), ["main", "Topic/sub", "real"]);
  assert.deepEqual(parseWorktreeHeads(""), []);
});

test("parseConfigValues：--null 的輸出保留空值與順序", () => {
  assert.deepEqual(parseConfigValues(""), []);
  assert.deepEqual(parseConfigValues("origin\0"), ["origin"]);
  assert.deepEqual(parseConfigValues("\0"), [""]);
  assert.deepEqual(parseConfigValues("refs/heads/a\0refs/heads/b\0"), ["refs/heads/a", "refs/heads/b"]);
  assert.deepEqual(parseConfigValues("\0x\0\0"), ["", "x", ""]);
});

test("baseLabel：基準的短名稱", () => {
  const onBranch = { kind: "branch", branch: "main", hash: H1 };
  assert.equal(baseLabel("refs/remotes/origin/main", onBranch), "origin/main");
  assert.equal(baseLabel("refs/heads/dev", onBranch), "dev");
  assert.equal(baseLabel("HEAD", onBranch), "main");
  assert.equal(baseLabel("HEAD", { kind: "detached", hash: H2 }), "2222222");
  assert.equal(baseLabel("HEAD", { kind: "unborn", branch: "topic" }), "topic");
});

test("unmergedLines：確認視窗的內容", () => {
  const commits = (n) => Array.from({ length: n }, (_, i) => ({ hash: `abc123${i}`, subject: `subject ${i}` }));
  const head = { kind: "branch", branch: "main", hash: H1 };
  const three = unmergedLines({ name: "topic", base: "HEAD", head, count: 3, commits: commits(3) });
  assert.equal(three.detail, "The branch topic is not fully merged to main.\nBelow is the list of unmerged commits.");
  assert.deepEqual(three.lines, ["abc1230 subject 0", "abc1231 subject 1", "abc1232 subject 2"]);
  assert.deepEqual(unmergedLines({ name: "t", base: "HEAD", head, count: 10, commits: commits(10) }).lines.length, 10);
  const many = unmergedLines({ name: "t", base: "refs/remotes/origin/t", head, count: 25, commits: commits(10) });
  assert.equal(many.lines.length, 11);
  assert.equal(many.lines[10], "...");
  assert.match(many.detail, /fully merged to origin\/t\./);
  const long = unmergedLines({ name: "t", base: "HEAD", head, count: 1, commits: [{ hash: "abc1234", subject: "x".repeat(80) }] });
  assert.equal(long.lines[0], `abc1234 ${"x".repeat(60)}…`);
  const unread = unmergedLines({ name: "t", base: "HEAD", head, count: null, commits: null });
  assert.equal(unread.detail, "The branch t is not fully merged to main.\nCould not read the list of unmerged commits.");
  assert.deepEqual(unread.lines, []);
});

test("deletedNotice：完成的訊息", () => {
  assert.deepEqual(deletedNotice({ name: "topic", forced: false }), { title: "Deleted Branch: topic", lines: [] });
  assert.deepEqual(deletedNotice({ name: "topic", forced: true }), { title: "Deleted Branch: topic", lines: ["Unmerged commits were discarded"] });
  assert.deepEqual(deletedNotice({ name: "t", forced: true, warning: ["error: could not lock config file"] }), {
    title: "Deleted Branch: t",
    lines: ["Unmerged commits were discarded", "The branch settings could not be removed:", "error: could not lock config file"],
  });
  assert.deepEqual(deletedNotice({ name: "t", forced: false, warning: [] }).lines, []);
});

test("deleteFailure：每一種 outcome 的標題與文字", () => {
  const title = "Branch topic wasn't deleted";
  assert.deepEqual(deleteFailure("changed", { name: "topic" }), { title, lines: ["Repository has already been changed"] });
  assert.deepEqual(deleteFailure("twin", { name: "topic", other: "Topic" }), {
    title, lines: ["Branch names topic and Topic collide on a case-insensitive file system", "Use the terminal for these branches"],
  });
  assert.deepEqual(deleteFailure("symref", { name: "alias", target: "refs/heads/main" }), {
    title: "Branch alias wasn't deleted", lines: ["Branch alias is a symbolic ref to refs/heads/main", "Use the terminal for these branches"],
  });
  assert.deepEqual(deleteFailure("failed", { name: "topic", extra: ["error: cannot delete"] }), { title, lines: ["error: cannot delete"] });
  assert.equal(deleteFailure("busy", { name: "topic" }), null);
});

test("restoreFailure：建回之前與之後的結果", () => {
  const title = "Could not Restore topic";
  assert.deepEqual(restoreFailure("exists", { name: "topic" }), { title, lines: ["Branch name topic already exists"] });
  assert.deepEqual(restoreFailure("dir", { name: "topic" }), { title, lines: ["Branch name topic conflicts with local branch directory with the same name"] });
  assert.deepEqual(restoreFailure("twin", { name: "topic", other: "Topic" }).lines, [
    "Branch names topic and Topic collide on a case-insensitive file system", "Use the terminal for these branches",
  ]);
  assert.deepEqual(restoreFailure("changed", { name: "topic" }), { title, lines: ["Repository has already been changed"] });
  assert.deepEqual(restoreFailure("failed", { name: "topic", extra: ["fatal: x"] }), { title, lines: ["fatal: x"] });
  assert.deepEqual(restoreFailure("upstream", { name: "topic", extra: ["fatal: y"] }), { title: "Restored topic, but could not set its upstream", lines: ["fatal: y"] });
  assert.deepEqual(restoreFailure("differs", { name: "topic" }), { title: "Restored topic, but its upstream settings are not the same as before", lines: [] });
  assert.deepEqual(restoreFailure("uncertain", { name: "topic", extra: ["fatal: z"] }), { title: "Restored topic, but its upstream settings could not be checked", lines: ["fatal: z"] });
});

test("renameFailure：每一種 outcome 的標題與文字", () => {
  const title = "Could not rename old to new";
  const ctx = { old: "old", name: "new" };
  assert.deepEqual(renameFailure("changed", ctx), { title, lines: ["Repository has already been changed"] });
  assert.deepEqual(renameFailure("exists", ctx), { title, lines: ["Branch name new already exists"] });
  assert.deepEqual(renameFailure("dir", ctx).lines, ["Branch name new conflicts with local branch directory with the same name"]);
  assert.deepEqual(renameFailure("twin", { ...ctx, other: "New" }).lines, [
    "Branch names new and New collide on a case-insensitive file system", "Use the terminal for these branches",
  ]);
  assert.deepEqual(renameFailure("failed", { ...ctx, extra: ["fatal: a"] }), { title, lines: ["fatal: a"] });
  assert.deepEqual(renameFailure("uncertain", { ...ctx, extra: ["fatal: b"] }), { title, lines: ["The result could not be confirmed", "fatal: b"] });
  assert.deepEqual(renameFailure("partial", { ...ctx, extra: ["fatal: c"] }), { title: "Branch old was renamed to new, but its settings could not be moved", lines: ["fatal: c"] });
  assert.deepEqual(renameFailure("unset", { ...ctx, extra: ["fatal: d"] }), { title: "Could not unset upstream of branch new", lines: ["fatal: d"] });
});

test("狀態列文字", () => {
  assert.equal(BUSY_STATUS, "An operation is in progress. Nothing was changed.");
  assert.equal(deletingStatus("t"), "Deleting t");
  assert.equal(renamingStatus("t"), "Renaming t");
  assert.equal(restoringStatus("t"), "Restoring t");
  assert.equal(renamedStatus("a", "b"), "Branch a was renamed to b");
  assert.equal(restoredStatus("t"), "Restored branch t");
});
