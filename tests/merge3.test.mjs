import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import {
  splitLines,
  parseHunks,
  mergeBlocks,
  initialStates,
  applySide,
  ignoreSide,
  resetBlock,
  setEdited,
  applyNonConflicting,
  handled,
  touched,
  counts,
  blockResult,
  eolOf,
  resultText,
  toEditor,
  fromEditor,
  worktreeForm,
  toWorktree,
  utf8Bytes,
  displayRows,
  hitZone,
  mergeKey,
  sameIdentity,
  saveRecord,
  dropRecord,
  usableProgress,
  listItems,
  applyGlyph,
  countsText,
  unprocessedText,
  editorLineCount,
} from "../mods/aidea/merge3.js";

const L = splitLines;
const h = (baseStart, baseEnd, sideStart, sideEnd) => ({ baseStart, baseEnd, sideStart, sideEnd });

const setup = (base, left, right, lh, rh) => {
  const lines = { base: L(base), left: L(left), right: L(right) };
  const blocks = mergeBlocks(lines.base, lines.left, lines.right, lh, rh);
  return { lines, blocks, states: initialStates(blocks) };
};

test("splitLines keeps each line's own ending", () => {
  assert.deepEqual(splitLines(""), []);
  assert.deepEqual(splitLines("a\nb"), ["a\n", "b"]);
  assert.deepEqual(splitLines("a\r\nb\n"), ["a\r\n", "b\n"]);
  assert.deepEqual(splitLines("\n\na"), ["\n", "\n", "a"]);
});

test("parseHunks reads only the @@ lines", () => {
  assert.deepEqual(parseHunks("@@ -2 +2 @@ a\n-b\n+B\n"), [{ baseStart: 1, baseEnd: 2, sideStart: 1, sideEnd: 2 }]);
  assert.deepEqual(parseHunks("@@ -4,0 +5,2 @@\n+x\n+y\n"), [{ baseStart: 4, baseEnd: 4, sideStart: 4, sideEnd: 6 }]);
  assert.deepEqual(parseHunks("@@ -1,2 +0,0 @@\n-a\n-b\n"), [{ baseStart: 0, baseEnd: 2, sideStart: 0, sideEnd: 0 }]);
  assert.deepEqual(parseHunks(""), []);
  assert.equal(parseHunks("Binary files a/x and b/y differ\n"), null);
});

test("parseHunks ignores a literal @@ inside content lines", () => {
  const out = "@@ -1 +1 @@\n-@@ -9 +9 @@\n+@@ -7,3 +7,3 @@\n";
  assert.deepEqual(parseHunks(out), [h(0, 1, 0, 1)]);
});

test("parseHunks reads hunks at the start and the end of the file", () => {
  assert.deepEqual(parseHunks("@@ -0,0 +1,2 @@\n+a\n+b\n@@ -5 +7,0 @@\n-x\n"), [h(0, 0, 0, 2), h(4, 5, 7, 7)]);
});

test("only one side changed", () => {
  const { blocks } = setup("a\nb\nc\n", "a\nB\nc\n", "a\nb\nc\n", [h(1, 2, 1, 2)], []);
  assert.deepEqual(blocks.map((b) => b.kind), ["same", "left", "same"]);
  const r = setup("a\nb\nc\n", "a\nb\nc\n", "a\nb\nC\n", [], [h(2, 3, 2, 3)]);
  assert.deepEqual(r.blocks.map((b) => b.kind), ["same", "right"]);
});

test("changes at different places stay two blocks", () => {
  const { blocks } = setup("a\nb\nc\nd\ne\n", "A\nb\nc\nd\ne\n", "a\nb\nc\nd\nE\n", [h(0, 1, 0, 1)], [h(4, 5, 4, 5)]);
  assert.deepEqual(blocks.map((b) => b.kind), ["left", "same", "right"]);
  assert.deepEqual(blocks[1], { kind: "same", base: [1, 4], left: [1, 4], right: [1, 4] });
});

test("adjacent changes from the two sides are one conflict", () => {
  const blocks = mergeBlocks(L("a\nb\nc\nd\n"), L("a\nB\nc\nd\n"), L("a\nb\nC\nd\n"),
    [{ baseStart: 1, baseEnd: 2, sideStart: 1, sideEnd: 2 }], [{ baseStart: 2, baseEnd: 3, sideStart: 2, sideEnd: 3 }]);
  assert.deepEqual(blocks.map((b) => b.kind), ["same", "conflict", "same"]);
  assert.deepEqual(blocks[1], { kind: "conflict", base: [1, 3], left: [1, 3], right: [1, 3] });
});

test("the same change on both sides is one both block, applied once", () => {
  const { blocks, states, lines } = setup("a\nb\nc\n", "a\nB\nc\n", "a\nB\nc\n", [h(1, 2, 1, 2)], [h(1, 2, 1, 2)]);
  assert.deepEqual(blocks.map((b) => b.kind), ["same", "both", "same"]);
  const viaLeft = applySide(states, 1, "left");
  assert.equal(resultText(blocks, viaLeft, lines), "a\nB\nc\n");
  assert.equal(handled(blocks[1], viaLeft[1]), true);
  const viaRight = applySide(states, 1, "right");
  assert.equal(resultText(blocks, viaRight, lines), "a\nB\nc\n");
  assert.equal(handled(blocks[1], viaRight[1]), true);
  const both = applySide(viaLeft, 1, "right");
  assert.equal(resultText(blocks, both, lines), "a\nB\nc\n");
});

test("a conflict keeps identical neighbouring lines inside it", () => {
  const { blocks } = setup("a\nb\nc\n", "A\nB\nc\n", "a\nB\nc\n", [h(0, 2, 0, 2)], [h(1, 2, 1, 2)]);
  assert.deepEqual(blocks.map((b) => b.kind), ["conflict", "same"]);
  assert.deepEqual(blocks[0], { kind: "conflict", base: [0, 2], left: [0, 2], right: [0, 2] });
});

test("two conflicts three lines apart are two blocks", () => {
  const { blocks } = setup(
    "a\nx\ny\nz\nb\n",
    "A\nx\ny\nz\nb\n",
    "Q\nx\ny\nz\nb\n",
    [h(0, 1, 0, 1)],
    [h(0, 1, 0, 1)],
  );
  assert.deepEqual(blocks.map((b) => b.kind), ["conflict", "same"]);
  const two = setup(
    "a\nx\ny\nz\nb\n",
    "A\nx\ny\nz\nB\n",
    "Q\nx\ny\nz\nR\n",
    [h(0, 1, 0, 1), h(4, 5, 4, 5)],
    [h(0, 1, 0, 1), h(4, 5, 4, 5)],
  );
  assert.deepEqual(two.blocks.map((b) => b.kind), ["conflict", "same", "conflict"]);
});

test("insertions at the same position conflict unless they are equal", () => {
  const diff = setup("a\nb\n", "a\nx\nb\n", "a\ny\nb\n", [h(1, 1, 1, 2)], [h(1, 1, 1, 2)]);
  assert.deepEqual(diff.blocks.map((b) => b.kind), ["same", "conflict", "same"]);
  assert.deepEqual(diff.blocks[1], { kind: "conflict", base: [1, 1], left: [1, 2], right: [1, 2] });
  const same = setup("a\nb\n", "a\nx\nb\n", "a\nx\nb\n", [h(1, 1, 1, 2)], [h(1, 1, 1, 2)]);
  assert.equal(same.blocks[1].kind, "both");
});

test("one side deletes while the other edits", () => {
  const { blocks, lines, states } = setup("a\nb\nc\n", "a\nc\n", "a\nB\nc\n", [h(1, 2, 1, 1)], [h(1, 2, 1, 2)]);
  assert.equal(blocks[1].kind, "conflict");
  assert.deepEqual(blocks[1].left, [1, 1]);
  assert.equal(resultText(blocks, applySide(states, 1, "left"), lines), "a\nc\n");
  assert.equal(resultText(blocks, applySide(states, 1, "right"), lines), "a\nB\nc\n");
});

test("a side that grows shifts the following blocks", () => {
  const { blocks } = setup("a\nb\nc\n", "x\ny\na\nb\nc\n", "a\nb\nC\n", [h(0, 0, 0, 2)], [h(2, 3, 2, 3)]);
  assert.deepEqual(blocks.map((b) => b.kind), ["left", "same", "right"]);
  assert.deepEqual(blocks[1], { kind: "same", base: [0, 2], left: [2, 4], right: [0, 2] });
  assert.deepEqual(blocks[2], { kind: "right", base: [2, 3], left: [4, 5], right: [2, 3] });
});

test("an empty common ancestor", () => {
  const both = setup("", "x\n", "y\n", [h(0, 0, 0, 1)], [h(0, 0, 0, 1)]);
  assert.deepEqual(both.blocks.map((b) => b.kind), ["conflict"]);
  const one = setup("", "x\n", "", [h(0, 0, 0, 1)], []);
  assert.deepEqual(one.blocks.map((b) => b.kind), ["left"]);
  assert.equal(mergeBlocks([], [], [], [], []).length, 0);
});

test("a final line without newline differs from one with it", () => {
  const { blocks, lines, states } = setup("a\nb", "a\nb\n", "a\nb", [h(1, 2, 1, 2)], []);
  assert.deepEqual(blocks.map((b) => b.kind), ["same", "left"]);
  assert.equal(resultText(blocks, applySide(states, 1, "left"), lines), "a\nb\n");
  assert.equal(resultText(blocks, states, lines), "a\nb");
});

test("both sides in click order", () => {
  const { blocks, states, lines } = setup("a\nb\nc\n", "a\nL\nc\n", "a\nR\nc\n", [h(1, 2, 1, 2)], [h(1, 2, 1, 2)]);
  const rightFirst = applySide(applySide(states, 1, "right"), 1, "left");
  assert.equal(resultText(blocks, rightFirst, lines), "a\nR\nL\nc\n");
  const leftFirst = applySide(applySide(states, 1, "left"), 1, "right");
  assert.equal(resultText(blocks, leftFirst, lines), "a\nL\nR\nc\n");
});

test("a side without a final newline does not glue to the next piece", () => {
  const { blocks, states, lines } = setup("a\n", "foo", "bar\n", [h(0, 1, 0, 1)], [h(0, 1, 0, 1)]);
  const done = applySide(applySide(states, 0, "left"), 0, "right");
  assert.equal(resultText(blocks, done, lines), "foo\nbar\n");
});

test("an edit without a final newline in the middle does not glue to the next line", () => {
  const { blocks, states, lines } = setup("a\nb\nc\n", "a\nB\nc\n", "a\nb\nc\n", [h(1, 2, 1, 2)], []);
  assert.equal(resultText(blocks, setEdited(states, 1, "typed"), lines), "a\ntyped\nc\n");
});

test("an edit in an empty block", () => {
  const { blocks, states, lines } = setup("a\nb\n", "a\nx\nb\n", "a\nb\n", [h(1, 1, 1, 2)], []);
  assert.equal(resultText(blocks, setEdited(states, 1, "typed"), lines), "a\ntyped\nb\n");
});

test("a file that ends without a newline stays that way", () => {
  const { blocks, states, lines } = setup("a\nb", "a\nB", "a\nb", [h(1, 2, 1, 2)], []);
  assert.equal(resultText(blocks, applySide(states, 1, "left"), lines), "a\nB");
  assert.equal(resultText(blocks, setEdited(states, 1, "typed"), lines), "a\ntyped");
});

test("the filler follows the file's line ending", () => {
  const { blocks, states, lines } = setup("a\r\nb\r\n", "a\r\nL", "a\r\nR\r\n", [h(1, 2, 1, 2)], [h(1, 2, 1, 2)]);
  const done = applySide(applySide(states, 1, "left"), 1, "right");
  assert.equal(resultText(blocks, done, lines), "a\r\nL\r\nR\r\n");
});

test("eolOf looks for the first line that has an ending", () => {
  assert.equal(eolOf({ left: ["only-one-line"], base: ["a\r\n", "b\r\n"], right: ["a\r\n"] }), "\r\n");
  assert.equal(eolOf({ left: ["x"], base: [], right: ["y"] }), "\n");
});

test("an empty edit is a result, not the absence of one", () => {
  const { blocks, states, lines } = setup("a\nb\nc\n", "a\nB\nc\n", "a\nb\nc\n", [h(1, 2, 1, 2)], []);
  assert.equal(handled(blocks[1], states[1]), false);
  const edited = setEdited(states, 1, "");
  assert.equal(handled(blocks[1], edited[1]), true);
  assert.equal(blockResult(blocks[1], edited[1], lines), "");
  assert.equal(resultText(blocks, edited, lines), "a\nc\n");
  assert.equal(touched(edited, null), true);
});

test("an edit that is only a blank line is kept", () => {
  const { blocks, states, lines } = setup("a\nb\nc\n", "a\nB\nc\n", "a\nb\nc\n", [h(1, 2, 1, 2)], []);
  assert.equal(resultText(blocks, setEdited(states, 1, "\n"), lines), "a\n\nc\n");
});

test("states are never changed in place", () => {
  const { blocks, states } = setup("a\nb\nc\n", "a\nB\nc\n", "a\nb\nc\n", [h(1, 2, 1, 2)], []);
  const snapshot = JSON.stringify(states);
  applySide(states, 1, "left");
  ignoreSide(states, 1, "left");
  setEdited(states, 1, "x");
  applyNonConflicting(blocks, states, "all");
  assert.equal(JSON.stringify(states), snapshot);
  assert.equal(states[0], null);
});

test("ignore, reset and re-apply", () => {
  const { blocks, states, lines } = setup("a\nb\nc\n", "a\nL\nc\n", "a\nR\nc\n", [h(1, 2, 1, 2)], [h(1, 2, 1, 2)]);
  const ignored = ignoreSide(states, 1, "left");
  assert.equal(handled(blocks[1], ignored[1]), false);
  assert.equal(resultText(blocks, ignored, lines), "a\nb\nc\n");
  const both = ignoreSide(ignored, 1, "right");
  assert.equal(handled(blocks[1], both[1]), true);
  assert.equal(resultText(blocks, both, lines), "a\nb\nc\n");
  const reapplied = applySide(both, 1, "left");
  assert.equal(resultText(blocks, reapplied, lines), "a\nL\nc\n");
  const edited = setEdited(applySide(states, 1, "left"), 1, "mine\n");
  assert.equal(resultText(blocks, edited, lines), "a\nmine\nc\n");
  const back = resetBlock(edited, 1);
  assert.deepEqual(back[1], { left: "none", right: "none", order: [], edited: null });
  assert.equal(resultText(blocks, back, lines), "a\nb\nc\n");
});

test("a conflict handled on one side only is still unprocessed", () => {
  const { blocks, states, lines } = setup("a\nb\nc\n", "a\nL\nc\n", "a\nR\nc\n", [h(1, 2, 1, 2)], [h(1, 2, 1, 2)]);
  assert.deepEqual(counts(blocks, states), { changes: 1, conflicts: 1 });
  const applied = applySide(states, 1, "left");
  assert.deepEqual(counts(blocks, applied), { changes: 1, conflicts: 1 });
  assert.equal(blockResult(blocks[1], applied[1], lines), "L\n");
  const ignored = ignoreSide(states, 1, "right");
  assert.deepEqual(counts(blocks, ignored), { changes: 1, conflicts: 1 });
  assert.equal(blockResult(blocks[1], ignored[1], lines), "b\n");
  const done = ignoreSide(applied, 1, "right");
  assert.deepEqual(counts(blocks, done), { changes: 0, conflicts: 0 });
});

test("applyNonConflicting in its three forms", () => {
  const { blocks, states, lines } = setup(
    "a\nb\nc\nd\ne\nf\ng\nh\ni\n",
    "A\nb\nc\nd\nE\nf\nL\nh\ni\n",
    "a\nb\nC\nd\nE\nf\nR\nh\ni\n",
    [h(0, 1, 0, 1), h(4, 5, 4, 5), h(6, 7, 6, 7)],
    [h(2, 3, 2, 3), h(4, 5, 4, 5), h(6, 7, 6, 7)],
  );
  assert.deepEqual(blocks.map((b) => b.kind), ["left", "same", "right", "same", "both", "same", "conflict", "same"]);
  assert.equal(resultText(blocks, applyNonConflicting(blocks, states, "left"), lines), "A\nb\nc\nd\nE\nf\ng\nh\ni\n");
  assert.equal(resultText(blocks, applyNonConflicting(blocks, states, "right"), lines), "a\nb\nC\nd\nE\nf\ng\nh\ni\n");
  const all = applyNonConflicting(blocks, states, "all");
  assert.equal(resultText(blocks, all, lines), "A\nb\nC\nd\nE\nf\ng\nh\ni\n");
  assert.deepEqual(counts(blocks, all), { changes: 1, conflicts: 1 });
  assert.deepEqual(counts(blocks, states), { changes: 4, conflicts: 1 });
});

test("applyNonConflicting leaves processed blocks alone", () => {
  const { blocks, states, lines } = setup("a\nb\nc\n", "a\nB\nc\n", "a\nb\nc\n", [h(1, 2, 1, 2)], []);
  const ignored = ignoreSide(states, 1, "left");
  assert.equal(resultText(blocks, applyNonConflicting(blocks, ignored, "all"), lines), "a\nb\nc\n");
  const edited = setEdited(states, 1, "mine\n");
  assert.equal(resultText(blocks, applyNonConflicting(blocks, edited, "all"), lines), "a\nmine\nc\n");
});

test("touched", () => {
  const { states } = setup("a\nb\nc\n", "a\nB\nc\n", "a\nb\nc\n", [h(1, 2, 1, 2)], []);
  assert.equal(touched(states, null), false);
  assert.equal(touched(states, { block: 1 }), true);
  assert.equal(touched(applySide(states, 1, "left"), null), true);
  assert.equal(touched(ignoreSide(states, 1, "left"), null), true);
  assert.equal(touched(resetBlock(applySide(states, 1, "left"), 1), null), false);
});

test("editor text and line endings", () => {
  assert.equal(toEditor("a\r\nb\r\n"), "a\nb\n");
  assert.equal(fromEditor("a\nb\n", "\r\n"), "a\r\nb\r\n");
  assert.equal(fromEditor("a\nb\n", "\n"), "a\nb\n");
  assert.equal(fromEditor("a\r\nb\n", "\r\n"), "a\r\nb\r\n");
});

test("a block with mixed endings does not survive the editor round trip, so Done compares the editor text", () => {
  const base = "b\r\n";
  assert.notEqual(fromEditor(toEditor(base), "\n"), base);
});

test("an edit in a CRLF file keeps CRLF", () => {
  const { blocks, states, lines } = setup("a\r\nb\r\nc\r\n", "a\r\nB\r\nc\r\n", "a\r\nb\r\nc\r\n", [h(1, 2, 1, 2)], []);
  const typed = fromEditor(toEditor("x\ny"), eolOf(lines));
  assert.equal(resultText(blocks, setEdited(states, 1, typed), lines), "a\r\nx\r\ny\r\nc\r\n");
});

test("toWorktree does not double an existing CR", () => {
  assert.equal(toWorktree("a\r\nb\n", "crlf"), "a\r\nb\r\n");
  assert.equal(toWorktree("a\nb\n", "same"), "a\nb\n");
});

test("worktreeForm", () => {
  assert.equal(worktreeForm(["a\n", "b\n", "c\n"], ["a\n", "b\n", "c\n"]), "same");
  assert.equal(worktreeForm(["a\n", "b\n", "c\n"], ["a\r\n", "b\r\n", "c\r\n"]), "crlf");
  assert.equal(worktreeForm(["a\n", "b\n", "c\n"], ["a\r\n", "b\n", "c\r\n"]), "other");
  assert.equal(worktreeForm(["a\n", "b\n", "c\n"], ["A\n", "b\n", "c\n"]), "other");
  assert.equal(worktreeForm(["a\n", "b"], ["a\r\n", "b"]), "crlf");
  assert.equal(worktreeForm(["a\r\n", "b\n"], ["a\r\r\n", "b\r\n"]), "other");
  assert.equal(worktreeForm([], []), "same");
});

test("worktreeForm compares whole texts", () => {
  const raw = ["a\nb\n", "a\nB\n", "a\nb\nc\n"];
  assert.equal(worktreeForm(raw, ["a\r\nb\r\n", "a\r\nB\r\n", "a\r\nb\r\nc\r\n"]), "crlf");
  assert.equal(worktreeForm(raw, ["a\r\nb\n", "a\r\nB\r\n", "a\r\nb\r\nc\r\n"]), "other");
  assert.equal(worktreeForm(["a\r\nb\n"], ["a\r\nb\n"]), "same");
  assert.equal(worktreeForm(["a\r\nb\n"], ["a\r\r\nb\r\n"]), "other");
  assert.equal(worktreeForm(["abc", "abd", "abe"], ["abc", "abd", "abe"]), "same");
});

test("utf8Bytes counts every width", () => {
  for (const [s, n] of [["", 0], ["a", 1], ["é", 2], ["中", 3], ["😀", 4], ["中a", 4], ["\ud800", 3]]) assert.equal(utf8Bytes(s), n);
});

test("utf8Bytes counts bytes, not characters", () => {
  assert.equal(utf8Bytes("中a"), 4);
  const text = "x\n".repeat(400 * 1024);
  assert.equal(utf8Bytes(text) < 1024 * 1024, true);
  assert.equal(utf8Bytes(toWorktree(text, "crlf")) > 1024 * 1024, true);
});

test("displayRows pads the columns and gives every change a row", () => {
  const { blocks, states, lines } = setup("a\nb\nc\n", "a\nL1\nL2\nL3\nc\n", "a\nc\n", [h(1, 2, 1, 4)], [h(1, 2, 1, 1)]);
  const rows = displayRows(blocks, states, lines, { showBase: false });
  assert.deepEqual(rows.map((r) => [r.block, r.first]), [[0, true], [1, true], [1, false], [1, false], [2, true]]);
  assert.deepEqual(rows[1].left, { n: 2, text: "L1" });
  assert.deepEqual(rows[1].mid, { n: 2, text: "b" });
  assert.equal(rows[1].right, null);
  assert.deepEqual(rows[3].left, { n: 4, text: "L3" });
  assert.equal(rows[3].mid, null);
  assert.deepEqual(rows[4].left, { n: 5, text: "c" });
  assert.deepEqual(rows[4].right, { n: 2, text: "c" });
  assert.equal(rows[1].kind, "conflict");
  assert.equal(rows[1].handled, false);
  assert.equal(rows[1].edited, false);
});

test("displayRows gives an empty block one row", () => {
  const { blocks, states, lines } = setup("a\nb\n", "a\nx\nb\n", "a\nb\n", [h(1, 1, 1, 2)], []);
  const rows = displayRows(blocks, states, lines, { showBase: false });
  const block = rows.filter((r) => r.block === 1);
  assert.equal(block.length, 1);
  assert.deepEqual(block[0].left, { n: 2, text: "x" });
  assert.equal(block[0].mid, null);
  assert.equal(block[0].right, null);
  const gone = setup("a\nb\nc\n", "a\nc\n", "a\nb\nc\n", [h(1, 2, 1, 1)], []);
  const goneRows = displayRows(gone.blocks, gone.states, gone.lines, { showBase: false }).filter((r) => r.block === 1);
  assert.equal(goneRows.length, 1);
  assert.equal(goneRows[0].left, null);
  assert.deepEqual(goneRows[0].mid, { n: 2, text: "b" });
});

test("displayRows follows the result and numbers its lines", () => {
  const { blocks, states, lines } = setup("a\nb\nc\n", "a\nL1\nL2\nc\n", "a\nb\nc\n", [h(1, 2, 1, 3)], []);
  const applied = applySide(states, 1, "left");
  const rows = displayRows(blocks, applied, lines, { showBase: false });
  assert.deepEqual(rows.map((r) => r.mid && [r.mid.n, r.mid.text]), [[1, "a"], [2, "L1"], [3, "L2"], [4, "c"]]);
  assert.equal(rows[1].handled, true);
  const edited = displayRows(blocks, setEdited(states, 1, "x\n"), lines, { showBase: false });
  assert.equal(edited[1].edited, true);
  assert.deepEqual(edited.map((r) => r.mid && r.mid.text), ["a", "x", null, "c"]);
});

test("displayRows with showBase shows the common ancestor in the middle", () => {
  const { blocks, states, lines } = setup("a\nb\nc\n", "a\nL\nc\n", "a\nb\nc\n", [h(1, 2, 1, 2)], []);
  const base = displayRows(blocks, applySide(states, 1, "left"), lines, { showBase: true });
  assert.deepEqual(base[1].mid, { n: 2, text: "b" });
  assert.deepEqual(base[1].left, { n: 2, text: "L" });
});

test("displayRows strips CRLF endings", () => {
  const { blocks, states, lines } = setup("a\r\nb\r\n", "a\r\nB\r\n", "a\r\nb\r\n", [h(1, 2, 1, 2)], []);
  const rows = displayRows(blocks, states, lines, { showBase: false });
  assert.equal(rows[1].left.text, "B");
});

test("hitZone", () => {
  const layout = { gutter: 56, reset: 24 };
  assert.equal(hitZone(10, 1000, layout), "left-text");
  assert.equal(hitZone(300, 1000, layout), "left-apply");
  assert.equal(hitZone(340, 1000, layout), "left-ignore");
  assert.equal(hitZone(400, 1000, layout), "middle");
  assert.equal(hitZone(640, 1000, layout), "reset");
  assert.equal(hitZone(660, 1000, layout), "right-ignore");
  assert.equal(hitZone(690, 1000, layout), "right-apply");
  assert.equal(hitZone(900, 1000, layout), "right-text");
});

test("hitZone boundaries move with the width", () => {
  const layout = { gutter: 56, reset: 24 };
  assert.equal(hitZone(295.9, 1000, layout), "left-text");
  assert.equal(hitZone(296, 1000, layout), "left-apply");
  assert.equal(hitZone(323.9, 1000, layout), "left-apply");
  assert.equal(hitZone(324, 1000, layout), "left-ignore");
  assert.equal(hitZone(351.9, 1000, layout), "left-ignore");
  assert.equal(hitZone(352, 1000, layout), "middle");
  assert.equal(hitZone(623.9, 1000, layout), "middle");
  assert.equal(hitZone(624, 1000, layout), "reset");
  assert.equal(hitZone(648, 1000, layout), "right-ignore");
  assert.equal(hitZone(676, 1000, layout), "right-apply");
  assert.equal(hitZone(704, 1000, layout), "right-text");
  assert.equal(hitZone(700, 800, layout), "right-text");
  assert.equal(hitZone(250, 800, layout), "left-apply");
});

test("progress records are saved per file and trimmed", () => {
  const DAY = 24 * 60 * 60 * 1000;
  const now = 100 * DAY;
  assert.equal(mergeKey("/r", "a/b.txt"), "/r\na/b.txt");
  let map = {};
  for (let i = 0; i < 22; i += 1) map = saveRecord(map, mergeKey("/r", `f${i}`), { mode: "accept" }, now + i);
  assert.equal(Object.keys(map).length, 20);
  assert.equal(map[mergeKey("/r", "f0")], undefined);
  assert.equal(map[mergeKey("/r", "f1")], undefined);
  assert.deepEqual(map[mergeKey("/r", "f21")], { mode: "accept", at: now + 21 });
  const aged = saveRecord({ old: { at: now - 31 * DAY }, fresh: { at: now - 29 * DAY } }, "k", { mode: "accept" }, now);
  assert.deepEqual(Object.keys(aged).sort(), ["fresh", "k"]);
});

test("saving does not change the old map and dropping removes only its own key", () => {
  const map = { a: { at: 1 }, b: { at: 2 } };
  const saved = saveRecord(map, "c", { x: 1 }, 3);
  assert.deepEqual(Object.keys(map), ["a", "b"]);
  assert.deepEqual(Object.keys(saved).sort(), ["a", "b", "c"]);
  const dropped = dropRecord(saved, "b");
  assert.deepEqual(Object.keys(dropped).sort(), ["a", "c"]);
  assert.deepEqual(Object.keys(saved).sort(), ["a", "b", "c"]);
  assert.deepEqual(dropRecord({}, "x"), {});
});

test("usableProgress needs the same mode, identity and block count", () => {
  const identity = ["b", "l", "r", "100644", "100644", "100644"];
  const record = { mode: "accept", identity, states: [null, {}, null] };
  const want = { mode: "accept", identity: [...identity], blockCount: 3 };
  assert.equal(usableProgress(record, want), true);
  assert.equal(usableProgress(record, { ...want, mode: "restore" }), false);
  assert.equal(usableProgress(record, { ...want, blockCount: 4 }), false);
  assert.equal(usableProgress(record, { ...want, identity: ["b", "l", "r", "100644", "100755", "100644"] }), false);
  assert.equal(usableProgress(undefined, want), false);
  assert.equal(sameIdentity(identity, [...identity]), true);
  assert.equal(sameIdentity(identity, null), false);
});

const ENV = {
  ...process.env,
  GIT_CONFIG_GLOBAL: "/dev/null",
  GIT_CONFIG_NOSYSTEM: "1",
  LC_ALL: "C",
  GIT_TERMINAL_PROMPT: "0",
};
for (const name of ["GIT_DIR", "GIT_WORK_TREE", "GIT_INDEX_FILE"]) delete ENV[name];

const git = (cwd, ...args) => execFileSync("git", args, { cwd, env: ENV, encoding: "utf8", maxBuffer: 16 * 1024 * 1024 });

const mergeFile = (cwd, extra, files) => {
  const r = spawnSync("git", ["merge-file", "-p", "--diff-algorithm=histogram", ...extra, ...files], { cwd, env: ENV });
  return { code: r.status, out: r.stdout.toString("latin1"), err: r.stderr.toString() };
};

const VOCAB = ["", "}", "a", "  a", "b", "return x;"];

const lcg = (seed) => {
  let s = seed >>> 0;
  return (n) => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return Math.floor((s / 4294967296) * n);
  };
};

const mutate = (lines, rnd) => {
  const out = [...lines];
  const ops = 1 + rnd(4);
  for (let i = 0; i < ops; i += 1) {
    const at = rnd(out.length + 1);
    const kind = rnd(3);
    if (kind === 0 || out.length === 0) out.splice(at, 0, VOCAB[rnd(VOCAB.length)], ...(rnd(2) ? [VOCAB[rnd(VOCAB.length)]] : []));
    else if (kind === 1) out.splice(Math.min(at, out.length - 1), 1 + rnd(2));
    else out[Math.min(at, out.length - 1)] = VOCAB[rnd(VOCAB.length)];
  }
  return out;
};

const text = (lines, endsWithNewline) => lines.map((l, i) => (i === lines.length - 1 && !endsWithNewline ? l : `${l}\n`)).join("");

const randomCases = (count) => {
  const rnd = lcg(20261209);
  const cases = [];
  for (let i = 0; i < count; i += 1) {
    const base = Array.from({ length: rnd(13) }, () => VOCAB[rnd(VOCAB.length)]);
    const ends = () => rnd(5) !== 0;
    let c = { name: `random ${i}`, base: text(base, ends()), left: text(mutate(base, rnd), ends()), right: text(mutate(base, rnd), ends()) };
    if (i % 7 === 0) c = { ...c, base: c.base.replace(/\n/g, "\r\n"), left: c.left.replace(/\n/g, "\r\n"), right: c.right.replace(/\n/g, "\r\n") };
    cases.push(c);
  }
  return cases;
};

const handCases = [
  { name: "adjacent lines", base: "a\nb\nc\nd\n", left: "a\nB\nc\nd\n", right: "a\nb\nC\nd\n" },
  { name: "insertions at one position", base: "a\nb\n", left: "a\nx\nb\n", right: "a\ny\nb\n" },
  { name: "equal insertions", base: "a\nb\n", left: "a\nx\nb\n", right: "a\nx\nb\n" },
  { name: "delete against edit", base: "a\nb\nc\n", left: "a\nc\n", right: "a\nB\nc\n" },
  { name: "no final newline on one side", base: "a\nb\n", left: "a\nB", right: "a\nb\nc\n" },
  { name: "no final newline anywhere", base: "a\nb", left: "A\nb", right: "a\nB" },
  { name: "crlf", base: "a\r\nb\r\nc\r\n", left: "a\r\nB\r\nc\r\n", right: "a\r\nb\r\nC\r\n" },
  { name: "empty ancestor", base: "", left: "x\n", right: "y\n" },
  { name: "empty ancestor, equal", base: "", left: "x\n", right: "x\n" },
  { name: "left a b, right a B", base: "a\nb\nc\n", left: "A\nB\nc\n", right: "a\nB\nc\n" },
  { name: "conflicts three lines apart", base: "a\nx\ny\nz\nb\n", left: "A\nx\ny\nz\nB\n", right: "Q\nx\ny\nz\nR\n" },
  { name: "everything deleted", base: "a\nb\n", left: "", right: "a\nB\n" },
];

const hunksOf = (cwd, baseOid, sideOid) =>
  parseHunks(git(cwd, "diff", "--no-color", "--no-ext-diff", "--no-textconv", "--text", "--no-indent-heuristic", "--inter-hunk-context=0", "-U0", "--diff-algorithm=histogram", baseOid, sideOid));

const compare = (repo, files, c) => {
  const oids = ["base", "left", "right"].map((k) => {
    fs.writeFileSync(path.join(files, k), c[k]);
    return git(repo, "hash-object", "-w", path.join(files, k)).trim();
  });
  const lines = { base: L(c.base), left: L(c.left), right: L(c.right) };
  const blocks = mergeBlocks(lines.base, lines.left, lines.right, hunksOf(repo, oids[0], oids[1]), hunksOf(repo, oids[0], oids[2]));
  const ref = ["left", "base", "right"].map((k) => path.join(files, k));
  const plain = mergeFile(files, [], ref);
  assert.ok(Number.isInteger(plain.code) && plain.code >= 0 && plain.code < 128, `${c.name}: git merge-file failed: ${plain.err}`);
  const pick = (which, side) => {
    const flag = mergeFile(files, [which], ref);
    assert.ok(Number.isInteger(flag.code) && flag.code >= 0 && flag.code < 128, `${c.name}: git merge-file ${which} failed: ${flag.err}`);
    let states = applyNonConflicting(blocks, initialStates(blocks), "all");
    const other = side === "left" ? "right" : "left";
    blocks.forEach((b, i) => {
      if (b.kind !== "conflict") return;
      states = ignoreSide(applySide(states, i, side), i, other);
    });
    assert.equal(resultText(blocks, states, lines), flag.out, `${c.name}: ${which}`);
  };
  pick("--ours", "left");
  pick("--theirs", "right");
  const hasConflict = blocks.some((b) => b.kind === "conflict");
  if (plain.code === 0) {
    assert.equal(hasConflict, false, `${c.name}: git merged cleanly`);
    const all = applyNonConflicting(blocks, initialStates(blocks), "all");
    assert.equal(resultText(blocks, all, lines), plain.out, `${c.name}: clean merge`);
  } else {
    assert.equal(hasConflict, true, `${c.name}: git reported ${plain.code} conflicts`);
  }
  return { kinds: new Set(blocks.map((b) => b.kind)), repeated: new Set(lines.base).size < lines.base.length };
};

const probe = (dir) => {
  for (const [k, v] of [["base", "a\nb\nc\n"], ["left", "a\nB\nc\n"], ["right", "a\nb\nC\n"]]) fs.writeFileSync(path.join(dir, k), v);
  return mergeFile(dir, [], ["left", "base", "right"].map((k) => path.join(dir, k)));
};

for (const variant of ["plain", "inter-hunk context and binary attribute"]) {
  test(`blocks agree with git merge-file (${variant})`, (t) => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), "aidea-merge3-"));
    t.after(() => fs.rmSync(root, { recursive: true, force: true }));
    const repo = path.join(root, "repo");
    const files = path.join(root, "files");
    fs.mkdirSync(repo);
    fs.mkdirSync(files);
    git(repo, "init", "-q");
    if (variant !== "plain") {
      git(repo, "config", "diff.interHunkContext", "20");
      fs.writeFileSync(path.join(repo, ".gitattributes"), "* binary\n");
    }
    const known = probe(files);
    if (known.code === 129) return t.skip("git merge-file does not know --diff-algorithm");
    assert.equal(known.code, 1, `merge-file probe failed: ${known.err}`);
    const cases = [...handCases, ...randomCases(420)];
    const seen = { kinds: new Set(), repeated: 0 };
    for (const c of cases) {
      const result = compare(repo, files, c);
      result.kinds.forEach((kind) => seen.kinds.add(kind));
      if (result.repeated) seen.repeated += 1;
    }
    assert.ok(cases.length >= 400);
    assert.ok(seen.kinds.has("conflict") && seen.kinds.has("both"), `cases lack block kinds: ${[...seen.kinds]}`);
    assert.ok(seen.repeated > 0, "no case has repeated lines");
    t.diagnostic(`${git(root, "--version").trim()}; ${cases.length} cases compared against git merge-file (${variant})`);
  });
}

// Rows stand in for displayRows output: only `block` matters to listItems.
const fakeRows = (blocksPerRow) => blocksPerRow.map((block, i) => ({ block, first: i === 0 || blocksPerRow[i - 1] !== block, n: i }));

test("listItems without an edit gives one row item per row", () => {
  const rows = fakeRows([0, 1, 1, 2]);
  const { items, lines } = listItems(rows, null);
  assert.deepEqual(items, rows.map((row) => ({ kind: "row", row })));
  assert.deepEqual(lines, [1, 1, 1, 1]);
});

test("listItems collapses the edited block in the middle into one item", () => {
  const rows = fakeRows([0, 0, 1, 1, 1, 1, 2]);
  const { items, lines } = listItems(rows, { block: 1, editorLines: 3 });
  assert.deepEqual(items, [
    { kind: "row", row: rows[0] },
    { kind: "row", row: rows[1] },
    { kind: "edit", block: 1, rows: rows.slice(2, 6), lines: 4 },
    { kind: "row", row: rows[6] },
  ]);
  assert.deepEqual(lines, [1, 1, 4, 1]);
});

test("listItems sizes the edit item to the larger of the block's rows and the editor's lines", () => {
  const rows = fakeRows([0, 1, 1, 2]);
  assert.equal(listItems(rows, { block: 1, editorLines: 4 }).items[1].lines, 4);
  assert.equal(listItems(rows, { block: 1, editorLines: 1 }).items[1].lines, 2);
  assert.equal(listItems(fakeRows([0, 1, 2]), { block: 1, editorLines: 2 }).items[1].lines, 2);
  assert.equal(listItems(fakeRows([0, 1, 2]), { block: 1, editorLines: 1 }).items[1].lines, 1);
});

test("listItems for the first and the last block", () => {
  const rows = fakeRows([0, 0, 1, 2, 2]);
  const first = listItems(rows, { block: 0, editorLines: 1 });
  assert.deepEqual(first.items[0], { kind: "edit", block: 0, rows: rows.slice(0, 2), lines: 2 });
  assert.deepEqual(first.lines, [2, 1, 1, 1]);
  const last = listItems(rows, { block: 2, editorLines: 1 });
  assert.deepEqual(last.items.at(-1), { kind: "edit", block: 2, rows: rows.slice(3), lines: 2 });
  assert.deepEqual(last.lines, [1, 1, 1, 2]);
});

test("listItems for a one-row block with a ten-line editor value", () => {
  const rows = fakeRows([0, 1, 2]);
  const { items, lines } = listItems(rows, { block: 1, editorLines: 10 });
  assert.deepEqual(items[1], { kind: "edit", block: 1, rows: [rows[1]], lines: 10 });
  assert.deepEqual(lines, [1, 10, 1]);
});

test("applyGlyph: an undecided conflict has plain arrows", () => {
  const block = { kind: "conflict" };
  const state = { left: "none", right: "none", order: [], edited: null };
  assert.equal(applyGlyph(block, state, "left"), ">>");
  assert.equal(applyGlyph(block, state, "right"), "<<");
});

test("applyGlyph: the undecided side of a half-applied conflict appends below", () => {
  const block = { kind: "conflict" };
  assert.equal(applyGlyph(block, { left: "applied", right: "none", order: ["left"], edited: null }, "right"), "↙");
  assert.equal(applyGlyph(block, { left: "none", right: "applied", order: ["right"], edited: null }, "left"), "↘");
});

test("applyGlyph: an ignored side leaves the other arrow plain", () => {
  const block = { kind: "conflict" };
  assert.equal(applyGlyph(block, { left: "ignored", right: "none", order: [], edited: null }, "right"), "<<");
  assert.equal(applyGlyph(block, { left: "none", right: "ignored", order: [], edited: null }, "left"), ">>");
});

test("applyGlyph: non-conflict kinds always use plain arrows", () => {
  for (const kind of ["left", "right", "both"]) {
    const state = { left: "applied", right: "none", order: ["left"], edited: null };
    assert.equal(applyGlyph({ kind }, state, "right"), "<<");
    assert.equal(applyGlyph({ kind }, { ...state, left: "none", right: "applied", order: ["right"] }, "left"), ">>");
  }
});

test("countsText uses singular forms for one", () => {
  assert.equal(countsText({ changes: 5, conflicts: 1 }), "5 changes · 1 conflict");
  assert.equal(countsText({ changes: 1, conflicts: 0 }), "1 change · 0 conflicts");
  assert.equal(countsText({ changes: 3, conflicts: 2 }), "3 changes · 2 conflicts");
  assert.equal(countsText({ changes: 0, conflicts: 0 }), "All changes processed");
});

test("unprocessedText uses singular forms for one", () => {
  assert.equal(unprocessedText({ changes: 1, conflicts: 1 }), "1 change is not processed (1 conflict).");
  assert.equal(unprocessedText({ changes: 4, conflicts: 2 }), "4 changes are not processed (2 conflicts).");
  assert.equal(unprocessedText({ changes: 2, conflicts: 0 }), "2 changes are not processed (0 conflicts).");
});

test("editorLineCount counts the lines the editor shows, including an empty last one", () => {
  assert.equal(editorLineCount(""), 1);
  assert.equal(editorLineCount("a"), 1);
  assert.equal(editorLineCount("a\n"), 2);
  assert.equal(editorLineCount("a\nb"), 2);
  assert.equal(editorLineCount("\n\n"), 3);
});
