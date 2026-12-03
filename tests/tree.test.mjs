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
  assert.equal(ids(menuItems(file("src/Foo.php"), null)), "newFile newDir | cut copy copyPath copyRelPath | usages findInFiles | rename");
  assert.equal(ids(menuItems(file("docker-compose.yml"), null)), "newFile newDir | cut copy copyPath copyRelPath | findInFiles | rename");
  assert.equal(ids(menuItems(dir("src"), { path: "a.js", dir: false, cut: true })), "newFile newDir | cut copy copyPath copyRelPath paste | findInFiles | rename");
  assert.equal(ids(menuItems(ROOT, null)), "newFile newDir | copyPath copyRelPath | findInFiles");
  assert.equal(ids(menuItems(ROOT, { path: "a.js", dir: false, cut: false })), "newFile newDir | copyPath copyRelPath paste | findInFiles");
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
