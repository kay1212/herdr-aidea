import { test } from "node:test";
import assert from "node:assert/strict";
import { declarationPattern } from "../mods/aidea/decl.js";

const finds = (name, line) => new RegExp(declarationPattern(name), "m").test(line);

test("有關鍵字的宣告", () => {
  assert.ok(finds("wordAt", "export function wordAt(text, offset) {"));
  assert.ok(finds("EditorView", "export class EditorView {"));
  assert.ok(finds("LIMIT", "const LIMIT = 5;"));
  assert.ok(finds("run", "    public function run(): void"));
});
test("指定給名稱的函式", () => {
  assert.ok(finds("untab", "const untab = (s) => s.replace(/\\t/g, ' ');"));
  assert.ok(finds("save", "  save: function (cx) {"));
  assert.ok(finds("load", "  load = async (path) => {"));
});
test("沒有 function 關鍵字的類別方法", () => {
  assert.ok(finds("findUpdate", "  findUpdate(select) {"));
  assert.ok(finds("save", "  async save(cx, overwrite) {"));
  assert.ok(finds("create", "  static create() {"));
  assert.ok(finds("tab", "  get tab() { return this.tabs[this.active] ?? null; }"));
  assert.ok(finds("items", "  *items() {"));
});
test("呼叫與相似的名稱不算", () => {
  assert.equal(finds("findUpdate", "    this.findUpdate(true);"), false);
  assert.equal(finds("findUpdate", "    findUpdate(a, b);"), false);
  assert.equal(finds("findUpdate", "    if (x) return findUpdate(select);"), false);
  assert.equal(finds("find", "  findUpdate(select) {"), false);
  assert.equal(finds("Update", "  findUpdate(select) {"), false);
});
test("名稱裡的特殊字元", () => {
  assert.ok(finds("$el", "  $el(name) {"));
  assert.equal(declarationPattern("()"), null);
  assert.equal(declarationPattern(""), null);
});
