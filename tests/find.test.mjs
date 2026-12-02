import { test } from "node:test";
import assert from "node:assert/strict";
import { findMatches, displayWidth, matchRows, windowStart, stepIndex, keepsQuery, landingStart, firstFrom } from "../mods/aidea/find.js";

test("findMatches: 不重疊、由前往後", () => {
  assert.deepEqual(findMatches("aaaa", "aa", true, 5000), [0, 2]);
});
test("findMatches: 不分大小寫與區分大小寫", () => {
  assert.deepEqual(findMatches("Foo foo FOO", "foo", false, 5000), [0, 4, 8]);
  assert.deepEqual(findMatches("Foo foo FOO", "foo", true, 5000), [4]);
});
test("findMatches: 空搜尋字與沒有符合處", () => {
  assert.deepEqual(findMatches("abc", "", false, 5000), []);
  assert.deepEqual(findMatches("abc", "zz", false, 5000), []);
});
test("findMatches: 到上限為止", () => {
  assert.deepEqual(findMatches("x".repeat(10), "x", true, 3), [0, 1, 2]);
});

test("displayWidth: 半形算 1、全形算 2", () => {
  assert.equal(displayWidth(""), 0);
  assert.equal(displayWidth("abc"), 3);
  assert.equal(displayWidth("中文"), 4);
  assert.equal(displayWidth("ａ！"), 4);
  assert.equal(displayWidth("a中b"), 4);
  assert.equal(displayWidth("😀"), 2);
});

const SAMPLE = "ab\n    foo bar foo\nxfoo";

test("matchRows: 行號、去掉符合處之前的縮排、同一行兩個符合處、最後一行沒有換行", () => {
  assert.deepEqual(matchRows(SAMPLE, [7, 15, 20], 3, 0, 3), [
    { line: 2, before: "", hit: "foo", after: " bar foo" },
    { line: 2, before: "foo bar ", hit: "foo", after: "" },
    { line: 3, before: "x", hit: "foo", after: "" },
  ]);
});
test("matchRows: 只回傳 start 起 count 個，行號仍正確", () => {
  assert.deepEqual(matchRows(SAMPLE, [7, 15, 20], 3, 2, 5), [{ line: 3, before: "x", hit: "foo", after: "" }]);
  assert.deepEqual(matchRows(SAMPLE, [7, 15, 20], 3, 1, 1), [{ line: 2, before: "foo bar ", hit: "foo", after: "" }]);
});
test("matchRows: 空的符合處與超出範圍的 start", () => {
  assert.deepEqual(matchRows(SAMPLE, [], 3, 0, 600), []);
  assert.deepEqual(matchRows(SAMPLE, [7], 3, 5, 600), []);
});
test("matchRows: 搜尋字是空白而且符合處在行首縮排內", () => {
  assert.deepEqual(matchRows("    const x = 1;", [0, 2], 2, 0, 2), [
    { line: 1, before: "", hit: "  ", after: "  const x = 1;" },
    { line: 1, before: "", hit: "  ", after: "const x = 1;" },
  ]);
});
test("matchRows: 去掉行尾的 \\r", () => {
  assert.deepEqual(matchRows("a foo\r\nb", [2], 3, 0, 1), [{ line: 1, before: "a ", hit: "foo", after: "" }]);
});
test("matchRows: tab 先切段再換成 4 個空白", () => {
  assert.deepEqual(matchRows("x\t\tfoo\ty", [3], 3, 0, 1), [{ line: 1, before: "x        ", hit: "foo", after: "    y" }]);
});
test("matchRows: 符合處之前超過 20 欄寬時從前面截掉並加 …", () => {
  assert.equal(matchRows("a".repeat(50) + "foo", [50], 3, 0, 1)[0].before, "…" + "a".repeat(20));
  assert.equal(matchRows("中".repeat(40) + "foo", [40], 3, 0, 1)[0].before, "…" + "中".repeat(10));
  assert.equal(matchRows("x" + "\t".repeat(10) + "foo", [11], 3, 0, 1)[0].before, "…" + " ".repeat(20));
});
test("matchRows: 截斷不把表情符號切成兩半", () => {
  assert.equal(matchRows("😀".repeat(15) + "foo", [30], 3, 0, 1)[0].before, "…" + "😀".repeat(10));
});
test("matchRows: 符合處超過 120 欄寬", () => {
  const row = matchRows("y".repeat(200), [0], 200, 0, 1)[0];
  assert.equal(row.hit, "y".repeat(120) + "…");
  assert.equal(row.after, "");
});
test("matchRows: 三段合計不超過 240 欄寬", () => {
  const row = matchRows("ab foo " + "z".repeat(500), [3], 3, 0, 1)[0];
  assert.equal(row.before, "ab ");
  assert.equal(row.after, " " + "z".repeat(233));
});

test("windowStart", () => {
  assert.equal(windowStart(0, 10, 600), 0);
  assert.equal(windowStart(5, 600, 600), 0);
  assert.equal(windowStart(100, 2000, 600), 0);
  assert.equal(windowStart(1500, 2000, 600), 1200);
  assert.equal(windowStart(1990, 2000, 600), 1400);
  assert.equal(windowStart(-1, 2000, 600), 0);
});
test("stepIndex", () => {
  assert.equal(stepIndex(0, 1, 3, false), 1);
  assert.equal(stepIndex(2, 1, 3, false), 0);
  assert.equal(stepIndex(0, -1, 3, false), 2);
  assert.equal(stepIndex(1, 1, 3, true), 1);
  assert.equal(stepIndex(1, -1, 3, true), 0);
  assert.equal(stepIndex(-1, 1, 0, false), -1);
});
test("keepsQuery", () => {
  assert.equal(keepsQuery({ start: 5, end: 5 }, { start: 1, end: 4 }), true);
  assert.equal(keepsQuery({ start: 1, end: 4 }, { start: 1, end: 4 }), true);
  assert.equal(keepsQuery({ start: 6, end: 9 }, { start: 1, end: 4 }), false);
  assert.equal(keepsQuery({ start: 6, end: 9 }, null), false);
  assert.equal(keepsQuery({ start: 5, end: 5 }, null), true);
});

test("findMatches: 轉小寫後長度會變的字元不讓位移偏掉", () => {
  assert.deepEqual(findMatches("İ foo İ FOO", "foo", false, 5000), [2, 8]);
});
test("landingStart: 跳轉還在定位時用目標位置，否則用游標", () => {
  assert.equal(landingStart([{ start: 40, end: 40 }, { start: 90, end: 93 }], 400), 90);
  assert.equal(landingStart([{ start: 90, end: 93 }], 400), 90);
  assert.equal(landingStart([], 400), 400);
  assert.equal(landingStart(null, 400), 400);
  assert.equal(landingStart(undefined, 7), 7);
});

test("firstFrom: 游標之後的第一個符合處，沒有就繞回第一個", () => {
  assert.equal(firstFrom([10, 50, 90], 0), 0);
  assert.equal(firstFrom([10, 50, 90], 50), 1);
  assert.equal(firstFrom([10, 50, 90], 51), 2);
  assert.equal(firstFrom([10, 50, 90], 91), 0);
  assert.equal(firstFrom([], 5), -1);
});
