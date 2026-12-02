import { test } from "node:test";
import assert from "node:assert/strict";
import { clickTarget, clickedEnd, pressCollapse, atLineStart, DRAG_PX } from "../mods/aidea/click.js";

const cmd = { platform: true, shift: false, alt: false, control: false };
const shiftCmd = { ...cmd, shift: true };
const at = (n) => ({ start: n, end: n });
const span = (a, b) => ({ start: a, end: b });
const press = (over = {}) => ({ mods: cmd, clicks: 1, moved: 0, before: at(50), down: at(80), up: at(80), ...over });

test("⌘ 點一下：回傳游標位置", () => {
  assert.deepEqual(clickTarget(press()), { action: "definition", offset: 80 });
});
test("欄位缺漏回傳 null", () => {
  assert.equal(clickTarget(press({ mods: undefined })), null);
  assert.equal(clickTarget(press({ down: null })), null);
  assert.equal(clickTarget(press({ up: undefined })), null);
});
test("沒有按 ⌘，或同時按 ⌥、⌃", () => {
  assert.equal(clickTarget(press({ mods: { ...cmd, platform: false } })), null);
  assert.equal(clickTarget(press({ mods: { ...cmd, alt: true } })), null);
  assert.equal(clickTarget(press({ mods: { ...cmd, control: true } })), null);
  assert.equal(clickTarget(press({ mods: { platform: false, shift: true, alt: false, control: false } })), null);
});
test("雙擊的第一下觸發，第二下不觸發", () => {
  assert.deepEqual(clickTarget(press({ clicks: 1 })), { action: "definition", offset: 80 });
  assert.equal(clickTarget(press({ clicks: 2 })), null);
  assert.equal(clickTarget(press({ clicks: 3 })), null);
});
test("移動距離：缺漏或不是數字不通過，門檻以內通過", () => {
  assert.equal(clickTarget(press({ moved: undefined })), null);
  assert.equal(clickTarget(press({ moved: NaN })), null);
  assert.deepEqual(clickTarget(press({ moved: DRAG_PX })), { action: "definition", offset: 80 });
  assert.equal(clickTarget(press({ moved: DRAG_PX + 0.1 })), null);
});
test("按下與放開的選取不同是拖曳", () => {
  assert.equal(clickTarget(press({ down: at(80), up: span(80, 95) })), null);
});
test("⌘ 點擊卻留下一段選取：不猜", () => {
  assert.equal(clickTarget(press({ down: span(80, 83), up: span(80, 83) })), null);
});
test("⇧⌘ 點擊：不是錨點的那一端是點擊處", () => {
  const up = span(51, 145);
  assert.deepEqual(clickTarget(press({ mods: shiftCmd, before: at(145), down: up, up })), { action: "usages", offset: 51 });
  assert.deepEqual(clickTarget(press({ mods: shiftCmd, before: at(51), down: up, up })), { action: "usages", offset: 145 });
});
test("⇧⌘ 點在原本游標的位置", () => {
  assert.deepEqual(clickTarget(press({ mods: shiftCmd, before: undefined, down: at(60), up: at(60) })), { action: "usages", offset: 60 });
});
test("⇧⌘ 點擊判斷不出端點", () => {
  const up = span(51, 145);
  assert.equal(clickTarget(press({ mods: shiftCmd, before: undefined, down: up, up })), null);
  assert.equal(clickTarget(press({ mods: shiftCmd, before: span(51, 145), down: up, up })), null);
  assert.equal(clickTarget(press({ mods: shiftCmd, before: at(10), down: up, up })), null);
});
test("⇧⌘ 點擊而原本就有一段選取", () => {
  const left = span(51, 145), right = span(100, 200);
  assert.deepEqual(clickTarget(press({ mods: shiftCmd, before: span(100, 145), down: left, up: left })), { action: "usages", offset: 51 });
  assert.deepEqual(clickTarget(press({ mods: shiftCmd, before: span(100, 145), down: right, up: right })), { action: "usages", offset: 200 });
});
test("已知限制：before 過期時會選到另一端", () => {
  const up = span(51, 145);
  assert.deepEqual(clickTarget(press({ mods: shiftCmd, before: at(51), down: up, up })), { action: "usages", offset: 145 });
});

test("clickedEnd：不是錨點的那一端", () => {
  assert.equal(clickedEnd(span(51, 145), at(145)), 51);
  assert.equal(clickedEnd(span(51, 145), at(51)), 145);
  assert.equal(clickedEnd(at(60), undefined), 60);
  assert.equal(clickedEnd(span(51, 145), undefined), null);
  assert.equal(clickedEnd(span(51, 145), at(10)), null);
  assert.equal(clickedEnd(span(51, 145), span(51, 145)), null);
});
test("pressCollapse：⇧⌘ 單擊而且分得出端點時，按下就回傳要收到的位置", () => {
  assert.equal(pressCollapse({ mods: shiftCmd, clicks: 1, before: at(145), down: span(51, 145) }), 51);
  assert.equal(pressCollapse({ mods: shiftCmd, clicks: 1, before: at(145), down: at(145) }), null);
  assert.equal(pressCollapse({ mods: cmd, clicks: 1, before: at(145), down: span(51, 145) }), null);
  assert.equal(pressCollapse({ mods: shiftCmd, clicks: 2, before: at(145), down: span(51, 145) }), null);
  assert.equal(pressCollapse({ mods: { ...shiftCmd, alt: true }, clicks: 1, before: at(145), down: span(51, 145) }), null);
  assert.equal(pressCollapse({ mods: { ...shiftCmd, platform: false }, clicks: 1, before: at(145), down: span(51, 145) }), null);
  assert.equal(pressCollapse({ mods: shiftCmd, clicks: 1, before: at(10), down: span(51, 145) }), null);
  assert.equal(pressCollapse({ mods: undefined, clicks: 1, before: at(145), down: span(51, 145) }), null);
});
test("按下時收掉之後，放開照樣判定為找引用", () => {
  assert.deepEqual(clickTarget(press({ mods: shiftCmd, before: at(145), down: at(51), up: at(51) })), { action: "usages", offset: 51 });
});

test("atLineStart：檔案開頭與每一行的最前面", () => {
  const text = "function a() {\n  return b;\n}\n";
  assert.equal(atLineStart(text, 0), true);
  assert.equal(atLineStart(text, 15), true);
  assert.equal(atLineStart(text, 27), true);
  assert.equal(atLineStart(text, 1), false);
  assert.equal(atLineStart(text, 17), false);
  assert.equal(atLineStart(text, 14), false);
});
