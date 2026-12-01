# 尋找符合處面板 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 檔案內尋找時，下方面板列出所有符合處並標出符合的字；⌘G／⇧⌘G 把焦點移到程式編輯區，讓選取反白畫在程式碼上。

**Architecture:** 找符合處、把符合處轉成面板的列、欄寬與索引計算這些純邏輯放進不匯入 Herdr 的 `mods/ide/find.js`，用 `node --test` 測。`mods/ide/editor.js` 的尋找流程（`findOpen`、`findUpdate`、`findStep`）改用它們，並在結尾統一呼叫 `syncMatchPanel()` 更新面板。面板沿用現有的結果面板位置，以 `kind: "matches"` 區分。

**Tech Stack:** Herdr 0.1.18 mod（QuickJS、`gpui-kit`、`gpui-base`）、Node 26 `node:test`、bash。

**Spec:** `openspec/changes/find-match-visibility/`：`specs/find-in-file/spec.md`（有約束力）、`design.md`（D1–D8）、`tasks.md`、`proposal.md`。

## Global Constraints

- `openspec/changes/find-match-visibility/specs/` 與 `openspec/specs/` 執行期間唯讀。實作與某個 Scenario 衝突時：程式錯就修程式；規格錯就停下來問 Kay。
- 每完成一個 Task，在同一則訊息裡把 `openspec/changes/find-match-visibility/tasks.md` 對應的項目從 `- [ ]` 改成 `- [x]`。
- 凡是改變 `design.md` 寫的任何事（檔案配置、決策、限制），在 ledger 記 `Deviation: <Dn> — was <原文> → now <實際> — why`。
- Task 4 之前不寫入 `~/.config/herdr-app/`。安裝會重載開著的編輯器並丟掉未存檔內容，Task 4 安裝前要先問 Kay。
- 測試指令：`node --test tests/find.test.mjs tests/dock.test.mjs` 與 `bash tests/install.test.sh`。
- 新檔案要 `git add`，安裝腳本只裝 git 追蹤的檔案。
- 註解只寫為什麼，不寫做了什麼，不寫變更紀錄式的註解。
- repo 內任何檔案與提交訊息不得出現工作專案的名稱、路徑、程式碼；截圖存到 repo 外；範例路徑寫 `/path/to/project`。
- 說明文件用繁體中文。畫面上的字沿用現有的英文風格：面板標題 `Matches of "<搜尋字>"`，副標 `N matches`（單數 `1 match`），達上限 `5000+ matches`。
- `find.js` 不匯入任何 Herdr 模組（`herdr`、`gpui-kit`、`gpui-base`）。
- 介面契約（後面的 Task 依賴這些名稱）：
  - `find.js` 匯出：`MATCH_LIMIT = 5000`、`PANEL_ROWS = 600`、`BEFORE_WIDTH = 20`、`HIT_WIDTH = 120`、`ROW_WIDTH = 240`、`findMatches`、`displayWidth`、`matchRows`、`windowStart`、`stepIndex`、`keepsQuery`。
  - 面板：`this.panel = { kind: "matches", title, items, start, total, capped, at }`。
  - `bar` 新欄位：`state`、`text`、`unvisited`（既有：`mode`、`replace`、`matches`、`at`、`origin`、`caseSensitive`、`query`）。
  - 分頁新欄位：`tab.focusOnLand`。
  - 元素 id：符合處的列沿用 `ide-pi-${i}`（`i` 是畫出來的第幾列）。

## Review Focus

1. 符合處在檔案最後一行而且該行沒有換行結尾：列的文字與行號仍正確。（Task 1 `matchRows` 測試）
2. 符合處之前是表情符號這類在字串裡佔兩個位置的字：截斷不把它切成兩半。（Task 1 `matchRows` 測試）
3. `matchRows` 的 `start` 超過符合處數量，或符合處是空的：回傳空陣列，不丟錯誤。（Task 1 `matchRows` 測試）
4. Windows 換行（`\r\n`）的檔案：列的文字結尾沒有 `\r`。（Task 1 `matchRows` 測試）
5. 不分大小寫搜尋時，檔案裡有轉小寫後長度會改變的字元（例如 `İ`）：符合處的位移會偏掉。這是現有程式就有的行為，`design.md` D7 規定 `findMatches` 行為與現有相同，所以這次不修、沒有測試，請最終審查判斷要不要另開問題。

---

### Task 1: 純邏輯 `mods/ide/find.js`

滿足：design D2、D3、D6、D7；規格「符合處面板」的各 Scenario（很長的一行、搜尋字是空白、窄面板裡符合處之前是中文或 tab、同一行有兩個符合處）、「符合處超過面板一次能畫的數量」、「改完字再按 ⌘G」、「不分大小寫時 ⌘G 之後回到搜尋列」的判斷部分。對應 `tasks.md` 1.1–1.6。

**Files:**
- Create: `mods/ide/find.js`
- Test: `tests/find.test.mjs`

**Interfaces:**
- Consumes: 無。
- Produces:
  - `findMatches(text: string, query: string, caseSensitive: boolean, limit: number): number[]`
  - `displayWidth(text: string): number`
  - `matchRows(text: string, matches: number[], length: number, start: number, count: number): { line: number, before: string, hit: string, after: string }[]`
  - `windowStart(at: number, total: number, size: number): number`
  - `stepIndex(at: number, by: number, total: number, unvisited: boolean): number`
  - `keepsQuery(selection: { start: number, end: number }, match: { start: number, end: number } | null): boolean`
  - 常數 `MATCH_LIMIT`、`PANEL_ROWS`、`BEFORE_WIDTH`、`HIT_WIDTH`、`ROW_WIDTH`

每個函式各走一次「寫測試 → 看它失敗 → 實作 → 看它通過」，依下面的順序。測試檔開頭：

```js
import { test } from "node:test";
import assert from "node:assert/strict";
import { findMatches, displayWidth, matchRows, windowStart, stepIndex, keepsQuery } from "../mods/ide/find.js";
```

- [ ] **Step 1: `findMatches` 的失敗測試**

```js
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
```

- [ ] **Step 2: 執行，確認失敗**

Run: `node --test tests/find.test.mjs`
Expected: FAIL，找不到 `../mods/ide/find.js`。

- [ ] **Step 3: 實作 `findMatches` 與五個常數**

做法與 `editor.js` 現有 `findUpdate` 內的迴圈相同：不分大小寫時把 `text` 與 `query` 都 `toLowerCase()`，用 `indexOf` 由前往後找，下一次從「位移加搜尋字長度」開始。

- [ ] **Step 4: 執行，確認通過**

Run: `node --test tests/find.test.mjs`
Expected: 4 個測試 pass。

- [ ] **Step 5: `displayWidth` 的失敗測試**

```js
test("displayWidth: 半形算 1、全形算 2", () => {
  assert.equal(displayWidth(""), 0);
  assert.equal(displayWidth("abc"), 3);
  assert.equal(displayWidth("中文"), 4);
  assert.equal(displayWidth("ａ！"), 4);
  assert.equal(displayWidth("a中b"), 4);
  assert.equal(displayWidth("😀"), 2);
});
```

- [ ] **Step 6: 執行確認失敗，實作 `displayWidth`，再執行確認通過**

以 `for (const ch of text)` 逐字元走（一個表情符號算一個字元）。字碼落在下列範圍算 2 欄，其餘算 1 欄：`0x1100–0x115F`、`0x2E80–0xA4CF`、`0xAC00–0xD7A3`、`0xF900–0xFAFF`、`0xFE30–0xFE4F`、`0xFF00–0xFF60`、`0xFFE0–0xFFE6`、`0x1F300–0x1FAFF`、`0x20000–0x3FFFD`。

Run: `node --test tests/find.test.mjs`
Expected: 先 FAIL（`displayWidth is not a function` 或匯入錯誤），實作後全部 pass。

- [ ] **Step 7: `matchRows` 的失敗測試**

```js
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
```

- [ ] **Step 8: 執行確認失敗，實作 `matchRows`，再執行確認通過**

規則（design D2），對 `matches[start]` 起最多 `count` 個符合處 `m`：

1. 行號由一趟遞增掃描算出：記住上一個符合處算到的位置與行號，從那裡繼續數 `\n`，不從檔案開頭重數。`start` 之前的符合處不建立列，但行號要從檔案開頭數到 `matches[start]`。
2. 行的起點 `ls` 是 `m` 之前最後一個 `\n` 的下一個位置；終點 `le` 是 `m` 之後第一個 `\n`（沒有就是檔尾）。`le` 前一個字元是 `\r` 時 `le` 減一。
3. 符合處的終點 `he = max(m, min(m + length, le))`。
4. 行首空白（空白與 tab）的數量與 `m - ls` 取小的，從 `ls` 起跳過這麼多。
5. 先切三段：`before = [跳過後的位置, m)`、`hit = [m, he)`、`after = [he, le)`；再把每一段的 `\t` 換成 4 個空白。
6. `before` 欄寬超過 `BEFORE_WIDTH`：從前面一個字元一個字元丟掉，直到欄寬不超過，然後前面加 `…`。
7. `hit` 欄寬超過 `HIT_WIDTH`：從前面保留到欄寬不超過為止，後面加 `…`。
8. `after` 保留到「`before`、`hit`、`after` 三段欄寬合計不超過 `ROW_WIDTH`」為止，不加 `…`。`…` 不計入欄寬。
9. 丟與留都以 `for (const ch of text)` 的字元為單位。

Run: `node --test tests/find.test.mjs`
Expected: 先 FAIL（`matchRows is not a function`），實作後全部 pass。

- [ ] **Step 9: `windowStart`、`stepIndex`、`keepsQuery` 的失敗測試**

```js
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
```

- [ ] **Step 10: 執行確認失敗，實作三個函式，再執行確認通過**

- `windowStart`：`total <= size` 回傳 0；否則 `at - size / 2` 夾在 0 與 `total - size` 之間。
- `stepIndex`：`total` 為 0 回傳 -1；`unvisited` 而且 `by > 0` 回傳 `at`；其餘 `(at + by + total) % total`。
- `keepsQuery`：選取是空的（`start === end`）回傳真；否則選取範圍與 `match` 範圍相同才是真。

Run: `node --test tests/find.test.mjs tests/dock.test.mjs`
Expected: `find.test.mjs` 全部 pass；`dock.test.mjs` 20 個 pass；fail 0。

- [ ] **Step 11: Commit**

```bash
git add mods/ide/find.js tests/find.test.mjs
git commit -m "feat: 尋找的純邏輯 find.js（符合處、面板列、欄寬、索引）"
```

---

### Task 2: 編輯器接線 `mods/ide/editor.js`

滿足：design D1–D6；規格全部七條需求的畫面與互動部分。對應 `tasks.md` 2.1–2.11。

這個檔案匯入 Herdr 模組，沒有自動測試的環境。每一步改完用語法檢查把關，整個 Task 結束時用 Herdr 的檢查指令在 repo 外的副本上檢查。畫面與互動在 Task 4 由 Kay 手動確認。

**Files:**
- Modify: `mods/ide/editor.js`

**Interfaces:**
- Consumes: Task 1 的全部匯出。
- Produces（同一個檔案內使用）：
  - `closeMatchPanel(): void`
  - `setBar(next: object | null): void`
  - `syncMatchPanel(): void`
  - `findSync(): void`
  - `handFocus(tab): void`
  - `pickMatch(index: number): void`

- [ ] **Step 1: 匯入與兩個小函式**

檔案開頭加 `import { MATCH_LIMIT, PANEL_ROWS, findMatches, matchRows, windowStart, stepIndex, keepsQuery } from "./find.js";`（比照現有 `./dock.js` 的匯入寫法）。

- `closeMatchPanel()`：`this.panel?.kind === "matches"` 時把 `this.panel` 設成 `null`，其他情況不動。
- `setBar(next)`：設定 `this.bar = next`；`next?.mode !== "find"` 時呼叫 `closeMatchPanel()`。
- `closeBar()` 改成 `this.setBar(null)` 加原本的 `focusEditor()`。`command` 的 `goto`、`structureOpen`、`completeOpen` 三處 `this.bar = …` 改用 `this.setBar(…)`。`listPick` 裡的 `this.bar = null` 不動（那是清單列，不是尋找列）。

Run: `node --check mods/ide/editor.js`
Expected: 沒有輸出，結束碼 0。

- [ ] **Step 2: `syncMatchPanel()`**

```
尋找列沒開、目前分頁沒有編輯元件、或 bar.at < 0：closeMatchPanel() 後返回。
total = bar.matches.length
start = windowStart(bar.at, total, PANEL_ROWS)
this.panel = { kind: "matches", title: `Matches of "${bar.query}"`,
               items: matchRows(bar.text, bar.matches, bar.query.length, start, PANEL_ROWS),
               start, total, capped: total >= MATCH_LIMIT, at: bar.at }
this.panelScroll.scroll_to_item(bar.at - start)
```

不呼叫 `showPanel`、不改 `focusOn`、不移動焦點。

- [ ] **Step 3: 改寫 `findUpdate(select)`**

沒有任何提早返回會跳過收尾。順序：

1. 尋找列沒開就返回（唯一的提早返回）。
2. `state = this.tab?.state ?? null`；寫入 `bar.state = state`、`bar.text = state ? state.value() : null`、`bar.query = 輸入框內容`、`bar.matches = []`、`bar.at = -1`、`bar.unvisited = false`。
3. `state` 存在而且搜尋字不是空的：`bar.matches = findMatches(bar.text, bar.query, bar.caseSensitive, MATCH_LIMIT)`。
4. 有符合處：`bar.at` 取第一個 `>= bar.origin` 的索引，沒有就 0。`select` 為真就 `jumpOffset` 選取它；為假就 `bar.unvisited = true`。
5. 最後一律 `syncMatchPanel()`。

- [ ] **Step 4: 改寫 `findStep(by)`**

- 搜尋字與 `bar.query` 不同時仍然轉給 `findUpdate(true)`。
- 沒有符合處就返回。
- `bar.at = stepIndex(bar.at, by, bar.matches.length, bar.unvisited)`，`bar.unvisited = false`，`bar.origin = bar.matches[bar.at]`，`jumpOffset`，最後 `syncMatchPanel()`。

Run: `node --check mods/ide/editor.js`
Expected: 沒有輸出，結束碼 0。

- [ ] **Step 5: 焦點等落地完成才給**

- `jumpOffset` 開頭：`tab.focusOnLand = false`。
- `handFocus(tab)`：`this.focusOn = "editor"`、`this.handle.focus()`、`tab.focusOnLand = true`。要在 `jumpOffset` 之後呼叫。
- `settle` 的迴圈結束後（現有 `tab.land = null; tab.landing = false;` 那裡）：先把 `tab.focusOnLand` 讀出來並設回 `false`；讀到的是真、`this.tab === tab`、而且 `this.handle.is_focused()` 為真，才呼叫 `this.focusEditor()`。

`this.handle.is_focused()` 在 `gpui-kit.d.ts` 有宣告但這個編輯器沒用過。Task 4 安裝後若 `herdr-app status` 出現與它有關的錯誤，或 Kay 回報 ⌘G 之後焦點沒有進程式碼，停下來回報，不自行換做法。

- [ ] **Step 6: `findNext`、`findPrev` 指令與點擊面板列**

`command` 的兩個 case 合併：

```
尋找列沒開：findOpen(false)（現有行為）。
否則：findStep(findNext ? 1 : -1)；之後 this.bar.at >= 0 才 handFocus(this.tab)。
```

搜尋輸入框的 `submit`、尋找列的 `↑` `↓` 按鈕不動（它們直接呼叫 `findStep`，不給焦點）。

`pickMatch(index)`：尋找列開著、目前分頁有編輯元件、`bar.matches[index]` 存在時：`this.record()`、`bar.at = index`、`bar.origin = bar.matches[index]`、`bar.unvisited = false`、`jumpOffset(tab, origin, origin + bar.query.length)`、`syncMatchPanel()`、`handFocus(tab)`。位移一律從 `bar.matches[index]` 取，不經過 `panelPick`。

- [ ] **Step 7: 改寫 `findOpen(withReplace)`**

- 目前分頁沒有編輯元件就返回（現有行為）。
- 尋找列沒開：維持現有流程（建立 `bar`、帶入選取的單行文字、`findUpdate(true)`、焦點到搜尋輸入框），但 `this.bar = …` 改用 `this.setBar(…)`。
- 尋找列已開：`bar.replace = withReplace`，焦點到搜尋輸入框。然後只有在 `seed = this.selectionText()` 不是空的，而且 `keepsQuery(選取範圍, 目前符合處範圍)` 為假時：`bar.origin = 選取起點`、`this.inputs.find.set_value(seed)`、`this.findUpdate(true)`。目前符合處範圍是 `bar.at >= 0 ? { start: bar.matches[bar.at], end: bar.matches[bar.at] + bar.query.length } : null`。其他情況不重算、不跳轉。

- [ ] **Step 8: 換檔、重新載入、改內容、切工作區**

- `findSync()`，在 `render` 開頭（處理開檔請求之後、`this.settle` 之前）呼叫：
  - 尋找列沒開：返回。
  - `this.tabs.length === 0`：`this.bar = null`、`closeMatchPanel()`，返回。不呼叫 `closeBar`，`render` 裡不動焦點。
  - `(bar.state ?? null) === (this.tab?.state ?? null)`：返回。
  - 目前分頁有編輯元件：`bar.origin = 它的 selected_range().start`。
  - `findUpdate(false)`（分頁沒有編輯元件時，Step 3 的流程會清空符合處並關面板）。
- `replaceBuffer(tab, text)` 結尾：`tab === this.tab` 而且尋找列開著時 `this.findUpdate(false)`。
- `open()` 裡編輯元件的 `change` 處理，在現有內容之後加：尋找列開著、`this.tab === tab`、`tab.state.value() !== this.bar.text` 時，`this.bar.origin = tab.state.selected_range().start`、`this.findUpdate(false)`、`cx.notify()`。
- `init()` 裡搜尋輸入框的 `change` 處理：`this.inputs.find.value() === this.bar?.query` 時不做事。
- `switchTo(root, cx)`：凡是換了 `this.ws` 的路徑，換完之後若 `this.bar?.mode === "find"` 而且輸入框內容不等於 `bar.query`，`this.inputs.find.set_value(bar.query ?? "")`。

Run: `node --check mods/ide/editor.js`
Expected: 沒有輸出，結束碼 0。

- [ ] **Step 9: `renderPanel` 分兩種畫法**

`panel.kind === "matches"` 時：

- 副標：`${panel.total}${panel.capped ? "+" : ""} match${panel.total === 1 ? "" : "es"}`，不顯示 `↑↓ Enter · Esc`。
- 列：`panel.items.map((row, i) => …)`，`id` 是 `ide-pi-${i}`，高 22、`px(10)`、`gap(10)`，與現有列相同。
  - 選取狀態：`panel.start + i === panel.at`。
  - 點擊：`this.pickMatch(panel.start + i); cx.notify();`。
  - 行號：`div().w(44).flex_none().text_right().text_size(11.5).text_color(t.dim).child(String(row.line))`。
  - 文字：`h_flex().flex_1().min_w(0).overflow_hidden().whitespace_nowrap().text_size(11.5).text_color(t.muted)`，子元素依序是 `row.before`、`div().bg("#32593D").text_color("#ffffff").child(row.hit)`、`row.after`。

其他面板（引用、定義候選）的副標與列完全不變。

- [ ] **Step 10: 檢查**

```bash
node --check mods/ide/editor.js
node --test tests/find.test.mjs tests/dock.test.mjs
bash tests/install.test.sh
CHECK="$(mktemp -d)/ide" && cp -R mods/ide "$CHECK" && herdr-app check "$CHECK"
```

Expected: `node --check` 沒有輸出；兩組 node 測試 fail 0；安裝腳本測試 `18 passed, 0 failed`；`herdr-app check` 沒有回報錯誤。暫存目錄在 repo 與 Herdr home 之外，不會影響 Kay 開著的編輯器。

- [ ] **Step 11: Commit**

```bash
git add mods/ide/editor.js
git commit -m "feat: 尋找時列出符合處，⌘G 把焦點移到程式編輯區"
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

- 更新 CM-25 到 CM-30 與 CM-06，讓它們與 `openspec/changes/find-match-visibility/specs/find-in-file/spec.md` 一致：尋找列已開著時再按 ⌘F 的行為、⌘G／⇧⌘G 移動焦點、換檔與改內容時重新計算。行為改了的既有條目改標〔未驗證〕。
- 新增符合處面板的條目（內容、同步、點擊、隨尋找列關閉、窄面板、切工作區時搜尋字跟著專案），全部標〔未驗證〕。
- 元件限制一章補一條：焦點不在編輯元件上時不畫選取反白，只標出行號〔已驗證〕（Kay 2026-12-01 實測）。
- 已知問題一章補一條：窗格比 380px 更窄時，符合處可能被裁到看不見。

- [ ] **Step 2: `docs/internals.md`**

新增或更新：`find.js` 的六個函式與常數；符合處面板與結果面板共用位置、以 `kind` 區分；`syncMatchPanel` 只由 `findUpdate`、`findStep`、`pickMatch` 呼叫；`bar.state` 與 `bar.text` 的用途（換檔偵測、避免重複重算）；`bar.unvisited`；焦點等落地完成才給（`handFocus`、`tab.focusOnLand`、`settle`）；搜尋輸入框是所有工作區共用的。

- [ ] **Step 3: `RECIPE.md` 與 `AGENTS.md`**

- `RECIPE.md`：尋找一節補上符合處面板、⌘G 的焦點行為，以及「尋找會蓋掉引用清單、關掉後不還原」。
- `AGENTS.md`：測試一節加上 `node --test tests/find.test.mjs`，並在「改動時要同步的地方」把 `mods/ide/find.js` 列為與 `dock.js` 同類的純邏輯模組。

- [ ] **Step 4: 檢查隱私與格式後 Commit**

```bash
git grep -n '/Users/' -- docs RECIPE.md AGENTS.md | grep -v '/Users/kay/coding/kay/' ; echo "exit $?"
openspec validate find-match-visibility --strict
git add docs/spec.md docs/internals.md RECIPE.md AGENTS.md
git commit -m "docs: 尋找符合處面板的規格、內部說明與使用說明"
```

Expected: grep 沒有輸出（`exit 1`）；`Change 'find-match-visibility' is valid`。

---

### Task 4: 安裝與確認

對應 `tasks.md` 4.1、4.2。4.3（依 Kay 回報的結果修正並把確認過的條目改成已驗證）要等 Kay 試過才能做，不在這份計畫的執行範圍內完成。

**Files:** 不改 repo 檔案。

**Interfaces:**
- Consumes: Task 1–3 的提交。
- Produces: 交給 Kay 的手動確認清單。

- [ ] **Step 1: 試跑並問 Kay**

Run: `scripts/install.sh --dry-run`
Expected: 列出會寫入 `mods/ide/editor.js` 與新增 `mods/ide/find.js`，結束碼 0。

把會寫入的檔案告訴 Kay，問有沒有未存檔的編輯器內容、可不可以安裝。**得到同意才做 Step 2。**

- [ ] **Step 2: 安裝與檢查**

```bash
scripts/install.sh
herdr-app status
```

Expected: 安裝結束碼 0；`herdr-app status` 的 `errors` 是空的。

- [ ] **Step 3: 截圖確認尋找列仍會出現**

先用 `herdr-app status` 記下 `focused_pane`。對停靠面板（或一個開在 repo 外暫存專案的測試窗格）執行 `herdr-app do ide.find`，用 `herdr-app shot` 把截圖存到 repo 外，確認尋找列出現。測完關掉測試窗格，用 `herdr-app do pane.focus` 把焦點還給 Kay。

Expected: 截圖裡看得到尋找列；`herdr-app status` 的 `errors` 仍是空的。

- [ ] **Step 4: 交給 Kay 手動確認清單**

把 `tasks.md` 4.2 的清單原樣交給 Kay，窗格形式與停靠面板形式各試一次，並請 Kay 回報每一項的結果。
