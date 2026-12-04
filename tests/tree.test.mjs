import { test } from "node:test";
import assert from "node:assert/strict";
import {
  usageName,
  menuItems,
  menuSize,
  menuPosition,
  copyPaths,
  containerOf,
  joinPath,
  checkName,
  renameSelection,
  pasteDestination,
  rewritePath,
  rewriteAll,
  lockedBy,
  removedBy,
  deleteBlocker,
  afterRemoval,
  answersDelete,
  CONFIRM_TTL,
  REFRESH_DELAY,
  REFRESH_DELAY_MAX,
  worthRefresh,
  visibleDirs,
  goneDirs,
  nextDelay,
} from "../mods/aidea/tree.js";

const ids = (items) => items.map((i) => (i.separator ? "|" : i.id)).join(" ");
const file = (path) => ({ path, dir: false });
const dir = (path) => ({ path, dir: true });
const ROOT = dir("");

test("usageName：取第一個點之前，要是合法識別字", () => {
  assert.equal(usageName("Foo.php"), "Foo");
  assert.equal(usageName("a.test.js"), "a");
  assert.equal(usageName("Makefile"), "Makefile");
});
test("usageName：不是識別字回傳 null", () => {
  assert.equal(usageName("docker-compose.yml"), null);
  assert.equal(usageName(".env"), null);
  assert.equal(usageName("9lives.js"), null);
});

test("menuItems：檔案、資料夾、根目錄的項目與分隔線", () => {
  assert.equal(ids(menuItems(file("src/Foo.php"), null)), "newFile newDir | cut copy copyPath copyRelPath | usages findInFiles | rename | delete");
  assert.equal(ids(menuItems(file("docker-compose.yml"), null)), "newFile newDir | cut copy copyPath copyRelPath | findInFiles | rename | delete");
  assert.equal(ids(menuItems(dir("src"), { path: "a.js", dir: false, cut: true })), "newFile newDir | cut copy copyPath copyRelPath paste | findInFiles | rename | delete");
  assert.equal(ids(menuItems(ROOT, null)), "newFile newDir | copyPath copyRelPath | findInFiles");
  assert.equal(ids(menuItems(ROOT, { path: "a.js", dir: false, cut: false })), "newFile newDir | copyPath copyRelPath paste | findInFiles");
});
test("menuItems：資料夾結尾是 rename、delete 兩組，根目錄沒有", () => {
  assert.equal(ids(menuItems(dir("src"), null)), "newFile newDir | cut copy copyPath copyRelPath | findInFiles | rename | delete");
  assert.equal(ids(menuItems(ROOT, null)), "newFile newDir | copyPath copyRelPath | findInFiles");
});
test("menuItems：Delete 自成最後一組", () => {
  const fileMenu = menuItems(file("a.js"), null);
  assert.deepEqual(fileMenu[fileMenu.length - 1], { id: "delete", label: "Delete…" });
  assert.deepEqual(fileMenu[fileMenu.length - 2], { separator: true });
  assert.equal(menuSize(fileMenu).height, 8 + 10 * 24 + 4 * 9);
});
test("menuItems：Delete 的文字", () => {
  assert.equal(menuItems(file("a.js"), null).find((i) => i.id === "delete").label, "Delete…");
});
test("menuItems：項目文字", () => {
  assert.equal(menuItems(file("a.js"), null).find((i) => i.id === "newFile").label, "New File…");
});

test("menuSize：寬 200，高度含內距與分隔線", () => {
  assert.deepEqual(menuSize(menuItems(ROOT, null)), { width: 200, height: 8 + 5 * 24 + 2 * 9 });
});

test("menuPosition：放得下就不動", () => {
  assert.deepEqual(menuPosition({ x: 10, y: 10 }, { width: 200, height: 100 }, { width: 800, height: 600 }), { x: 10, y: 10, height: 100 });
});
test("menuPosition：超出下緣往上翻，超出右緣往左翻", () => {
  assert.deepEqual(menuPosition({ x: 10, y: 580 }, { width: 200, height: 100 }, { width: 800, height: 600 }), { x: 10, y: 480, height: 100 });
  assert.deepEqual(menuPosition({ x: 700, y: 10 }, { width: 200, height: 100 }, { width: 800, height: 600 }), { x: 500, y: 10, height: 100 });
});
test("menuPosition：比視窗大時高度縮小，下限 0 優先", () => {
  assert.deepEqual(menuPosition({ x: 50, y: 50 }, { width: 200, height: 300 }, { width: 150, height: 120 }), { x: 0, y: 0, height: 120 });
});

test("copyPaths：絕對與相對路徑", () => {
  assert.deepEqual(copyPaths("/path/to/project", file("src/a.js")), { absolute: "/path/to/project/src/a.js", relative: "src/a.js" });
  assert.deepEqual(copyPaths("/path/to/project", ROOT), { absolute: "/path/to/project", relative: "." });
});

test("containerOf 與 joinPath", () => {
  assert.equal(containerOf(dir("src/lib")), "src/lib");
  assert.equal(containerOf(file("src/a.js")), "src");
  assert.equal(containerOf(file("a.js")), "");
  assert.equal(containerOf(ROOT), "");
  assert.equal(joinPath("", "a.js"), "a.js");
  assert.equal(joinPath("src", "a.js"), "src/a.js");
});

test("checkName：各種錯誤", () => {
  assert.equal(checkName(""), "Name can't be empty");
  assert.equal(checkName("."), "Name can't be . or ..");
  assert.equal(checkName(".."), "Name can't be . or ..");
  assert.equal(checkName("a/b.js"), "Name can't contain /");
  assert.equal(checkName("a\nb"), "Name can't contain control characters");
  assert.equal(checkName(" a.js"), "Name can't start or end with a space");
  assert.equal(checkName("a.js "), "Name can't start or end with a space");
});
test("checkName：合法名稱", () => {
  for (const ok of ["a.js", "-tmp", "我的 檔案.md", ".gitignore"]) assert.equal(checkName(ok), null);
});

test("renameSelection：資料夾與沒有副檔名選全部", () => {
  assert.deepEqual(renameSelection("src", true), { start: 0, end: 3 });
  assert.deepEqual(renameSelection("Makefile", false), { start: 0, end: 8 });
  assert.deepEqual(renameSelection(".gitignore", false), { start: 0, end: 10 });
});
test("renameSelection：有副檔名只選到最後一個點之前", () => {
  assert.deepEqual(renameSelection("a.js", false), { start: 0, end: 1 });
  assert.deepEqual(renameSelection("a.test.js", false), { start: 0, end: 6 });
  assert.deepEqual(renameSelection(".env.sample", false), { start: 0, end: 4 });
});

const cutFile = { path: "src/a.js", dir: false, cut: true };
const copyFile = { ...cutFile, cut: false };
const cutDir = { path: "src", dir: true, cut: true };

test("pasteDestination：貼到資料夾、檔案旁、根目錄", () => {
  assert.deepEqual(pasteDestination(cutFile, dir("lib")), { from: "src/a.js", to: "lib/a.js" });
  assert.deepEqual(pasteDestination(cutFile, file("lib/b.js")), { from: "src/a.js", to: "lib/a.js" });
  assert.deepEqual(pasteDestination(cutFile, ROOT), { from: "src/a.js", to: "a.js" });
});
test("pasteDestination：剪下貼回原處是 same，複製貼回原處交給呼叫端", () => {
  assert.deepEqual(pasteDestination(cutFile, dir("src")), { same: true });
  assert.deepEqual(pasteDestination(copyFile, dir("src")), { from: "src/a.js", to: "src/a.js" });
});
test("pasteDestination：資料夾貼進自己或子孫", () => {
  assert.deepEqual(pasteDestination(cutDir, dir("src")), { error: "Can't paste a folder into itself" });
  assert.deepEqual(pasteDestination(cutDir, dir("src/lib")), { error: "Can't paste a folder into itself" });
  assert.deepEqual(pasteDestination({ ...cutDir, cut: false }, file("src/lib/a.js")), { error: "Can't paste a folder into itself" });
  assert.deepEqual(pasteDestination(cutDir, dir("src2")), { from: "src", to: "src2/src" });
});

test("rewritePath：本身、子孫、同前綴的兄弟、絕對路徑、空的 from", () => {
  assert.equal(rewritePath("src/a.js", "src/a.js", "src/b.js"), "src/b.js");
  assert.equal(rewritePath("src/lib/a.js", "src", "source"), "source/lib/a.js");
  assert.equal(rewritePath("src2/a.js", "src", "source"), "src2/a.js");
  assert.equal(rewritePath("/path/to/project/src/a.js", "/path/to/project/src", "/path/to/project/lib"), "/path/to/project/lib/a.js");
  assert.equal(rewritePath("a.js", "", "x"), "a.js");
});
test("rewriteAll：保持順序，吃任何 iterable", () => {
  assert.deepEqual(rewriteAll(new Set(["src", "src/lib", "src2", "docs"]), "src", "source"), ["source", "source/lib", "src2", "docs"]);
});

test("lockedBy：沒有鎖、路徑在鎖內、同前綴的兄弟", () => {
  assert.equal(lockedBy("/p/src/a.js", null), false);
  assert.equal(lockedBy("/p/src/a.js", { paths: ["/p/src"] }), true);
  assert.equal(lockedBy("/p/src", { paths: ["/p/lib", "/p/src"] }), true);
  assert.equal(lockedBy("/p/src2/a.js", { paths: ["/p/src"] }), false);
});

test("removedBy：本身與子孫，不含同前綴的兄弟", () => {
  assert.equal(removedBy("/p/src/a.js", "/p/src/a.js"), true);
  assert.equal(removedBy("/p/src/lib/a.js", "/p/src"), true);
  assert.equal(removedBy("/p/src2/a.js", "/p/src"), false);
  assert.equal(removedBy("/p/docs/a.md", "/p/src"), false);
  assert.equal(removedBy("src/lib", "src"), true);
  assert.equal(removedBy("src2", "src"), false);
});
test("removedBy：空的 gone 什麼都不刪", () => {
  assert.equal(removedBy("a.js", ""), false);
  assert.equal(removedBy("", ""), false);
});

const T = (path, over = {}) => ({ path, dirty: false, saving: false, ...over });

test("deleteBlocker：沒有受影響的分頁或都乾淨就放行", () => {
  assert.equal(deleteBlocker([], "/p/src"), null);
  assert.equal(deleteBlocker([T("/p/src/a.js")], "/p/src/a.js"), null);
  assert.equal(deleteBlocker([T("/p/src2/a.js", { dirty: true, saving: true })], "/p/src"), null);
});
test("deleteBlocker：有未存檔修改，回報第一個", () => {
  assert.equal(deleteBlocker([T("/p/src/a.js", { dirty: true })], "/p/src/a.js"), "Can't delete: a.js has unsaved changes");
  assert.equal(deleteBlocker([T("/p/docs/x.md"), T("/p/src/lib/b.js", { dirty: true })], "/p/src"), "Can't delete: b.js has unsaved changes");
  assert.equal(deleteBlocker([T("/p/src/a.js", { dirty: true }), T("/p/src/b.js", { dirty: true })], "/p/src"), "Can't delete: a.js has unsaved changes");
});
test("deleteBlocker：正在存檔，但未存檔修改優先", () => {
  assert.equal(deleteBlocker([T("/p/src/a.js", { saving: true })], "/p/src"), "Try again: a file is still being saved");
  assert.equal(deleteBlocker([T("/p/src/a.js", { saving: true }), T("/p/src/b.js", { dirty: true })], "/p/src"), "Can't delete: b.js has unsaved changes");
});

const R = (path, dirty = false) => ({ path, dirty });
const tabs = [R("/p/a.js"), R("/p/src/b.js"), R("/p/c.js"), R("/p/src/d.js")];

test("afterRemoval：關掉的不是目前分頁，目前分頁跟著移動", () => {
  assert.deepEqual(afterRemoval(tabs, 2, "/p/a.js"), { keep: [1, 2, 3], active: 1 });
  assert.deepEqual(afterRemoval(tabs, 0, "/p/src/d.js"), { keep: [0, 1, 2], active: 0 });
});
test("afterRemoval：目前分頁被關，落在前一個，沒有就落在後面第一個", () => {
  assert.deepEqual(afterRemoval(tabs, 1, "/p/src/b.js"), { keep: [0, 2, 3], active: 0 });
  assert.deepEqual(afterRemoval(tabs, 0, "/p/a.js"), { keep: [1, 2, 3], active: 0 });
  assert.deepEqual(afterRemoval(tabs, 3, "/p/src"), { keep: [0, 2], active: 1 });
});
test("afterRemoval：全關、沒有受影響、沒有分頁", () => {
  assert.deepEqual(afterRemoval([R("/p/src/a.js"), R("/p/src/b.js")], 1, "/p/src"), { keep: [], active: -1 });
  assert.deepEqual(afterRemoval(tabs, 2, "/p/none"), { keep: [0, 1, 2, 3], active: 2 });
  assert.deepEqual(afterRemoval([], -1, "/p/src"), { keep: [], active: -1 });
});
test("afterRemoval：有修改的分頁留著，鄰居不受影響", () => {
  assert.deepEqual(afterRemoval([R("/p/src/a.js", true)], 0, "/p/src/a.js"), { keep: [0], active: 0 });
  assert.deepEqual(afterRemoval([R("/p/src/a.js"), R("/p/src/b.js", true)], 0, "/p/src"), { keep: [1], active: 0 });
  assert.deepEqual(afterRemoval([R("/p/src/a.js"), R("/p/src2/a.js", true)], 1, "/p/src"), { keep: [1], active: 0 });
});

const pending = { token: "t1" };
test("answersDelete：同一個對象的回覆在時限內才算確認", () => {
  assert.equal(answersDelete(pending, { token: "t1", at: 1000 }, 1500), true);
  assert.equal(answersDelete(pending, { token: "t1", at: 1000 }, 1000 + CONFIRM_TTL - 1), true);
  assert.equal(answersDelete(pending, { token: "t1", at: 1000 }, 1000 + CONFIRM_TTL), false);
});
test("answersDelete：token 不同或沒有等待中的確認時不算", () => {
  assert.equal(answersDelete(pending, { token: "t2", at: 1000 }, 1500), false);
  assert.equal(answersDelete(null, { token: "t1", at: 1000 }, 1500), false);
  assert.equal(answersDelete(undefined, { token: "t1", at: 1000 }, 1500), false);
});
test("answersDelete：回覆缺漏或格式不對時不算", () => {
  assert.equal(answersDelete(pending, null, 1500), false);
  assert.equal(answersDelete(pending, undefined, 1500), false);
  assert.equal(answersDelete(pending, "t1", 1500), false);
  assert.equal(answersDelete(pending, { token: "t1" }, 1500), false);
  assert.equal(answersDelete(pending, { token: "t1", at: "1000" }, 1500), false);
});
test("answersDelete：沒有 token 時兩邊相等也不算", () => {
  assert.equal(answersDelete({ token: undefined }, { token: undefined, at: 1000 }, 1500), false);
  assert.equal(answersDelete({}, { at: 1000 }, 1500), false);
});

const PROJECT = "/path/to/project";

test("worthRefresh：根目錄與一般檔案的變動要重讀", () => {
  assert.equal(worthRefresh(PROJECT, [PROJECT]), true);
  assert.equal(worthRefresh(PROJECT, [`${PROJECT}/src/a.js`]), true);
  assert.equal(worthRefresh(PROJECT, [`${PROJECT}/a.js`]), true);
});
test("worthRefresh：專案頂層 .git 底下的變動不重讀", () => {
  assert.equal(worthRefresh(PROJECT, [`${PROJECT}/.git`]), false);
  assert.equal(worthRefresh(PROJECT, [`${PROJECT}/.git/index`, `${PROJECT}/.git/objects/ab/cd`]), false);
});
test("worthRefresh：名稱像 .git 的檔案與子模組的 .git 不忽略", () => {
  assert.equal(worthRefresh(PROJECT, [`${PROJECT}/.gitignore`]), true);
  assert.equal(worthRefresh(PROJECT, [`${PROJECT}/.github/workflows/ci.yml`]), true);
  assert.equal(worthRefresh(PROJECT, [`${PROJECT}/.gitlab-ci.yml`]), true);
  assert.equal(worthRefresh(PROJECT, [`${PROJECT}/vendor/lib/.git/index`]), true);
});
test("worthRefresh：只要有一個算數就重讀，非字串項目略過", () => {
  assert.equal(worthRefresh(PROJECT, [`${PROJECT}/.git/index`, `${PROJECT}/src/a.js`]), true);
  assert.equal(worthRefresh(PROJECT, [null, 42, `${PROJECT}/a.js`]), true);
});
test("worthRefresh：專案外的路徑不算", () => {
  assert.equal(worthRefresh(PROJECT, ["/path/to/other/a.js"]), false);
  assert.equal(worthRefresh(PROJECT, ["/path/to/project2/a.js"]), false);
});
test("worthRefresh：沒有根目錄或 paths 不是陣列時不算", () => {
  assert.equal(worthRefresh(PROJECT, []), false);
  assert.equal(worthRefresh(PROJECT, null), false);
  assert.equal(worthRefresh(PROJECT, undefined), false);
  assert.equal(worthRefresh(PROJECT, "x"), false);
  assert.equal(worthRefresh("", ["/a.js"]), false);
});

test("visibleDirs：根目錄還沒讀過就沒有可見的資料夾", () => {
  assert.deepEqual(visibleDirs(new Set(), [""]), [""]);
  assert.deepEqual(visibleDirs(new Set(["src"]), []), []);
  assert.deepEqual(visibleDirs(new Set(["src"]), [""]), [""]);
});
test("visibleDirs：展開且讀過的資料夾都列出，根目錄排最前面", () => {
  assert.deepEqual(visibleDirs(new Set(["src"]), ["", "src"]), ["", "src"]);
  assert.deepEqual(
    visibleDirs(new Set(["src", "src/lib", "docs"]), ["", "src", "src/lib", "docs"]),
    ["", "docs", "src", "src/lib"],
  );
});
test("visibleDirs：任何一層上層收合就看不到", () => {
  assert.deepEqual(visibleDirs(new Set(["src/lib"]), ["", "src", "src/lib"]), [""]);
  assert.deepEqual(
    visibleDirs(new Set(["src", "src/lib/deep"]), ["", "src", "src/lib", "src/lib/deep"]),
    ["", "src"],
  );
});
test("visibleDirs：只能走一遍的迭代器也能用", () => {
  const expanded = new Set(["src"]);
  const loaded = new Set(["", "src"]);
  assert.deepEqual(visibleDirs(expanded.values(), loaded.values()), ["", "src"]);
});

const exp = new Set(["src", "src/lib", "src/lib/deep", "src2", "docs"]);
const ld = ["", "src", "src/lib", "src/lib/deep", "src2", "docs"];

test("goneDirs：子資料夾都還在就沒有要清的", () => {
  assert.deepEqual(goneDirs("", ["src", "src2", "docs"], exp, ld), []);
  assert.deepEqual(goneDirs("src", ["lib"], exp, ld), []);
});
test("goneDirs：消失的資料夾連同底下的一起回傳，名稱開頭相同的不受影響", () => {
  assert.deepEqual(goneDirs("", ["src2", "docs"], exp, ld).sort(), ["src", "src/lib", "src/lib/deep"]);
  assert.deepEqual(goneDirs("src", [], exp, ld).sort(), ["src/lib", "src/lib/deep"]);
  assert.deepEqual(goneDirs("src", ["other"], exp, ld).sort(), ["src/lib", "src/lib/deep"]);
});
test("goneDirs：底下本來就沒有東西、根目錄自己都不會被回傳", () => {
  assert.deepEqual(goneDirs("docs", [], exp, ld), []);
  assert.deepEqual(goneDirs("", [], new Set(), [""]), []);
});
test("goneDirs：只在 expanded 或只在 loaded 的都算，兩邊都有只回傳一次", () => {
  assert.deepEqual(goneDirs("", ["src"], new Set(["src2"]), ["", "src2"]), ["src2"]);
  assert.deepEqual(goneDirs("", [], new Set(["a"]), ["a"]), ["a"]);
  assert.deepEqual(goneDirs("", [], ["a"], new Set()), ["a"]);
});
test("goneDirs：只能走一遍的迭代器也能用", () => {
  assert.deepEqual(
    goneDirs("", [], new Set(["a"]).values(), new Set(["", "a"]).values()),
    ["a"],
  );
});

test("nextDelay：持續有變動就加倍到上限，沒有就回到基本值", () => {
  assert.equal(REFRESH_DELAY, 500);
  assert.equal(REFRESH_DELAY_MAX, 2000);
  assert.equal(nextDelay(500, true), 1000);
  assert.equal(nextDelay(1000, true), 2000);
  assert.equal(nextDelay(2000, true), 2000);
  assert.equal(nextDelay(500, false), 500);
  assert.equal(nextDelay(2000, false), 500);
});

test("沒有路徑的分頁（diff 分頁以空字串代表）不受刪除影響", () => {
  const tabs = [{ path: "", dirty: false, saving: false }, { path: "/path/to/project/src/a.js", dirty: false, saving: false }];
  assert.equal(deleteBlocker(tabs, "/path/to/project/src"), null);
  assert.deepEqual(afterRemoval(tabs, 0, "/path/to/project/src"), { keep: [0], active: 0 });
  assert.deepEqual(afterRemoval(tabs, 1, "/path/to/project"), { keep: [0], active: 0 });
});
