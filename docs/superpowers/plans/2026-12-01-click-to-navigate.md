# 點擊跳轉 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 在程式編輯區按著 ⌘ 點一下名稱跳到定義，按著 ⇧⌘ 點一下找引用。

**Architecture:** 「這次點擊要不要觸發、觸發哪個動作、用哪個位置」是純函式 `clickTarget`，放在不匯入 Herdr 的 `mods/ide/click.js`，用 `node --test` 測。`mods/ide/editor.js` 在程式編輯區外層接滑鼠事件：按下時記錄、放開時交給 `clickTarget` 判斷，再呼叫現有的 `definition`、`usages`。

**Tech Stack:** Herdr 0.1.18 mod（QuickJS、`gpui-kit`、`gpui-base`）、Node 26 `node:test`。

**Spec:** `openspec/changes/click-to-navigate/`：`specs/click-navigation/spec.md`（有約束力）、`design.md`（D1–D6）、`tasks.md`、`proposal.md`。

## Global Constraints

- `openspec/changes/click-to-navigate/specs/` 與 `openspec/specs/` 執行期間唯讀。實作與某個 Scenario 衝突：程式錯就修程式；規格錯就停下來問 Kay。
- 每完成一個 Task，在同一則訊息裡把 `openspec/changes/click-to-navigate/tasks.md` 對應的項目打勾。
- 凡是改變 `design.md` 寫的任何事，在 ledger 記 `Deviation: <Dn> — was … → now … — why`。
- Task 4 之前不寫入 `~/.config/herdr-app/`。安裝會重載開著的編輯器，Task 4 安裝前先問 Kay。
- 測試指令：`node --test tests/click.test.mjs tests/find.test.mjs tests/dock.test.mjs` 與 `bash tests/install.test.sh`。
- 新檔案要 `git add`，安裝腳本只裝 git 追蹤的檔案。
- 註解只寫為什麼。repo 內不得出現工作專案的名稱、路徑、程式碼。說明文件用繁體中文。
- `click.js` 不匯入任何 Herdr 模組。`L.wordAt`、`definition`、`usages` 本身不改。
- 不改 `KEYS`、`keys.json`、layout。
- `on_mouse_move`、`on_modifiers_changed`、`on_mouse_down_out` 在這個編輯器沒用過：行為與 `gpui-kit.d.ts` 的描述不同時停下來回報，不自行換做法。
- 介面契約：
  - `click.js` 匯出 `DRAG_PX = 4` 與 `clickTarget`。
  - 選取範圍一律是 `{ start: number, end: number }`；修飾鍵是 `{ platform, shift, alt, control }`（布林）。
  - 分頁新欄位 `tab.before`；編輯器新欄位 `this.press`（不是工作區欄位）。

## Review Focus

1. `clickTarget` 收到缺漏或不是數字的 `moved`：回傳 null，不當成沒移動。（Task 1 測試）
2. ⇧⌘ 點擊時 `before` 是一段選取而不是游標：兩端各自可能是錨點，仍要選出不是錨點的那一端。（Task 1 測試）
3. 在編輯區按下、拖到外面放開之後留下的按下記錄：下一次不相干的放開不得觸發。沒有自動測試，靠 `press.state` 比對、`on_mouse_down_out` 與 `switchTo` 清除；請審查者靜態追一次。
4. 觸發的跳轉把游標暫時放到輔助行時，`tab.before` 不得記到那個位置。沒有自動測試；請審查者靜態追 `noteBefore` 與 `settle`。
5. `on_mouse_move` 每次移動都讀選取範圍：不得寫入任何狀態以外的東西、不得要求重畫。

---

### Task 1: 純邏輯 `mods/ide/click.js`

滿足 design D3；規格「不觸發的情況」各情境的判斷部分、「⇧⌘ 點擊找引用」的端點判斷。對應 `tasks.md` 1.1。

**Files:**
- Create: `mods/ide/click.js`
- Test: `tests/click.test.mjs`

**Interfaces:**
- Consumes: 無。
- Produces: `DRAG_PX: number`；`clickTarget({ mods, clicks, moved, before, down, up }): null | { action: "definition" | "usages", offset: number }`

- [ ] **Step 1: 寫失敗的測試**

```js
import { test } from "node:test";
import assert from "node:assert/strict";
import { clickTarget, DRAG_PX } from "../mods/ide/click.js";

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
```

- [ ] **Step 2: 執行，確認失敗**

先建立只有匯出、沒有邏輯的 `mods/ide/click.js`（`export const DRAG_PX = 4; export function clickTarget() {}`），讓每個測試都因為斷言而失敗，不是因為匯入錯誤。

Run: `node --test tests/click.test.mjs`
Expected: 回傳動作的測試全部 FAIL（實際值 `undefined`）。只斷言 null 的測試在空殼下不會失敗，因為 `undefined == null` 不成立但 `assert.equal(undefined, null)` 在 strict 模式會失敗；確認它們也是 FAIL。

- [ ] **Step 3: 實作 `clickTarget`**

依 design D3 的順序判斷。`moved` 的判斷寫成「`typeof moved === "number"` 而且 `moved <= DRAG_PX` 才通過」。

- [ ] **Step 4: 執行，確認通過**

Run: `node --test tests/click.test.mjs tests/find.test.mjs tests/dock.test.mjs`
Expected: fail 0。

- [ ] **Step 5: Commit**

```bash
git add mods/ide/click.js tests/click.test.mjs
git commit -m "feat: 點擊跳轉的判斷邏輯 click.js"
```

---

### Task 2: 編輯器接線 `mods/ide/editor.js`

滿足 design D1、D2、D4；規格四條需求的互動部分。對應 `tasks.md` 2.1–2.3。沒有自動測試的環境，用語法檢查與 Herdr 的檢查把關，互動在 Task 4 由 Kay 手動確認。

**Files:**
- Modify: `mods/ide/editor.js`

**Interfaces:**
- Consumes: `clickTarget`（Task 1）；現有的 `L.wordAt(text, offset)`、`this.definition(cx)`、`this.usages(cx)`。
- Produces（同檔內）：`noteBefore(tab): void`、`clickUp(tab, event, cx): void`。

- [ ] **Step 1: 匯入與 `tab.before`**

- 匯入 `clickTarget`（比照 `./find.js` 的匯入寫法）。`init()` 加 `this.press = null`。
- `noteBefore(tab)`：`tab?.state` 存在而且 `tab.land` 不存在時，`tab.before = tab.state.selected_range()`。只做這件事。
- `tick`：在現有「目前分頁有編輯元件而且視窗作用中」的區塊裡呼叫 `this.noteBefore(tab)`。不改 `tab.at` 的邏輯。
- `settle`：迴圈結束、`tab.land = null` 之後，`tab.state` 存在就 `tab.before = tab.state.selected_range()`。

- [ ] **Step 2: 外層的滑鼠事件**

在 `div().id("ide-editor")` 上：

- `on_mouse_down("left", (e) => …)`：保留 `this.focusOn = "editor"`，並設定 `this.press = { state: tab.state, mods: e.modifiers, clicks: e.click_count, pos: e.position, before: tab.before, down: tab.state.selected_range() }`。
- `on_mouse_up("left", (e, cx) => this.clickUp(tab, e, cx))`。
- `on_mouse_down_out(() => { this.press = null; })`。
- `on_mouse_move((e) => { if (!e.pressed_button) this.noteBefore(tab); })`。
- `on_modifiers_changed(() => this.noteBefore(tab))`。

`switchTo`：一進函式就 `this.press = null`。

- [ ] **Step 3: `clickUp(tab, e, cx)`**

```
press = this.press；this.press = null
press 存在而且 press.state === tab.state：
  up = tab.state.selected_range()
  moved = 放開與按下兩個 position 的直線距離
  hit = clickTarget({ mods: press.mods, clicks: press.clicks, moved, before: press.before, down: press.down, up })
  hit 存在而且 L.wordAt(tab.state.value(), hit.offset) 有結果：
    usages：先 set_selected_range({ start: hit.offset, end: hit.offset })，再 this.usages(cx)
    definition：this.definition(cx)
    cx.notify()
this.noteBefore(tab)
```

- [ ] **Step 4: 檢查**

```bash
node --check mods/ide/editor.js
node --test tests/click.test.mjs tests/find.test.mjs tests/dock.test.mjs
bash tests/install.test.sh
CHECK="$(mktemp -d)/ide" && cp -R mods/ide "$CHECK" && herdr-app check "$CHECK"
```

Expected: `node --check` 沒有輸出；node 測試 fail 0；`18 passed, 0 failed`；`check passed`。暫存目錄在 repo 與 Herdr home 之外。

- [ ] **Step 5: Commit**

```bash
git add mods/ide/editor.js
git commit -m "feat: ⌘ 點擊跳到定義、⇧⌘ 點擊找引用"
```

---

### Task 3: 文件

對應 `tasks.md` 3.1–3.4。

**Files:**
- Modify: `docs/spec.md`、`docs/internals.md`、`RECIPE.md`、`AGENTS.md`

**Interfaces:**
- Consumes: Task 1、Task 2 的實際做法。
- Produces: 無。

- [ ] **Step 1: `docs/spec.md`**

- DF（跳到定義）與 US（找引用）兩章各新增一條點擊觸發的條目，另在 CM 章新增一條「不觸發的情況」，全部標〔未驗證〕。
- 元件限制一章拿掉「在程式碼上 cmd-click 跳轉」，補一段說明：元件不回報點擊位置，但點擊會移動游標，外層收得到滑鼠事件與修飾鍵，所以用游標位置執行。
- 已知問題新增：一行以名稱結尾時 ⌘ 點行尾空白會對最後一個名稱跳轉；按著 ⌘ 點摺疊箭頭或捲軸軌道時會對游標所在的名稱跳轉；⇧⌘ 點擊在「按著修飾鍵用鍵盤移動游標、滑鼠沒動、0.4 秒內點擊」時可能對原本游標所在的名稱找引用。

- [ ] **Step 2: `docs/internals.md`**

檔案結構加上 `click.js`；限制清單拿掉 cmd-click；新增一節說明：按下記錄 `this.press` 與三個作廢條件、`tab.before` 與 `tab.at` 的分工與五個更新時機、`noteBefore` 在跳轉定位中不寫入的原因、`clickUp` 觸發後要 `cx.notify()` 的原因。

- [ ] **Step 3: `RECIPE.md` 與 `AGENTS.md`**

- `RECIPE.md`：開頭「跳到定義與找引用用鍵盤操作」改成鍵盤或 ⌘ 點擊；限制清單拿掉 cmd-click；跳到定義與找引用的說明各補一句點擊的用法。
- `AGENTS.md`：測試指令加上 `tests/click.test.mjs`，純邏輯模組的清單加上 `mods/ide/click.js`。

- [ ] **Step 4: 檢查後 Commit**

```bash
git grep -n '/Users/' -- docs RECIPE.md AGENTS.md | grep -v '/Users/kay/coding/kay/' ; echo "exit $?"
openspec validate click-to-navigate --strict
git add docs/spec.md docs/internals.md RECIPE.md AGENTS.md
git commit -m "docs: 點擊跳轉的規格、內部說明與使用說明"
```

Expected: grep 沒有輸出（`exit 1`）；`Change 'click-to-navigate' is valid`。

---

### Task 4: 安裝與確認

對應 `tasks.md` 4.1、4.2。4.3 要等 Kay 試過才能做。

**Files:** 不改 repo 檔案。

- [ ] **Step 1: 試跑並問 Kay**

Run: `scripts/install.sh --dry-run`
Expected: 列出會寫入 `mods/ide/editor.js` 與新增 `mods/ide/click.js`，結束碼 0。

問 Kay 有沒有未存檔的內容、可不可以安裝。**得到同意才做 Step 2。**

- [ ] **Step 2: 安裝與檢查**

Run: `scripts/install.sh` 然後 `herdr-app status`
Expected: 安裝結束碼 0；`errors` 是空的。

- [ ] **Step 3: 交給 Kay 手動確認清單**

把 `tasks.md` 4.2 的清單交給 Kay，窗格形式與停靠面板形式各試一次。
