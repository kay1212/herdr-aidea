# 專案樹右鍵選單的 Delete Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 專案樹右鍵選單新增 Delete…：確認後把檔案或資料夾丟進 macOS 的垃圾桶，並且不因此丟掉任何未存檔的編輯內容。

**Architecture:** 判斷邏輯加進不匯入 Herdr 的 `tree.js`；丟進垃圾桶的操作加進 `fsops.js`（`exec` 由外部傳入）；動作、確認後的執行與刪除後的清理加進 `treemenu.js`，沿用現有的 `perform`；`editor.js` 多一種只有訊息與按鈕的指令列模式，並處理 Enter。

**Tech Stack:** Herdr mod（`gpui-kit`、`gpui-base`、`herdr`）、`node --test`、macOS 15 起內建的 `/usr/bin/trash`。

**Spec:** `openspec/changes/tree-delete/`（`proposal.md`、`design.md`、`specs/tree-context-menu/spec.md`、`tasks.md`）。`specs/` 在執行期間唯讀；實作與情境衝突時停下來問 Kay。

## tasks.md 對應

| Task | tasks.md 項目 | 檔案 |
| --- | --- | --- |
| 1 `trash` 行為實測 | 1.1、1.2 | repo 外的暫存資料夾；`design.md` Open Questions |
| 2 純邏輯 | 2.1–2.4 | `mods/aidea/tree.js`、`tests/tree.test.mjs` |
| 3 檔案操作 | 3.1、3.2 | `mods/aidea/fsops.js`、`tests/fsops.test.mjs` |
| 4 動作與同步 | 4.1–4.4 | `mods/aidea/treemenu.js` |
| 5 編輯器接線 | 5.1–5.4 | `mods/aidea/editor.js` |
| 6 文件 | 6.1–6.3 | `docs/spec.md`、`docs/internals.md`、`RECIPE.md` |
| 7 安裝與確認 | 7.1–7.3 | 無 |

`tasks.md` 7.1 的「`node --test` 全部通過」不成為步驟，收尾時依 finishing 的結果打勾。

## Global Constraints

- 測試指令：`node --test tests/dock.test.mjs tests/find.test.mjs tests/click.test.mjs tests/decl.test.mjs tests/setup.test.mjs tests/tree.test.mjs tests/fsops.test.mjs`，提交前全部要過。不要設 `AIDEA_TEST_TRASH`。
- `tree.js` 不得匯入任何模組；`fsops.js` 不得有任何匯入。
- 自動測試不得把任何東西丟進真的垃圾桶（Task 3 的那一個真實測試只在 `AIDEA_TEST_TRASH=1` 時執行）。
- 不執行 `scripts/install.sh`（Task 7 除外），不碰 `~/.config/herdr-app`。
- repo 的任何檔案與提交訊息都不能出現工作專案的名稱、路徑、程式碼。範例路徑一律 `/path/to/project`。
- 註解只寫為什麼；不寫變更紀錄式的註解。介面文字用英文，文件用繁體中文。
- 不編輯 `openspec/changes/tree-delete/specs/` 與 `openspec/specs/`。
- 外部程式的路徑一律以參數陣列傳入。
- 樹上的路徑是相對專案根目錄的字串，根目錄是 `""`；分頁、歷史、鎖用絕對路徑。
- 編輯器絕不永久刪除檔案：不得出現 `rm` 專案檔案的程式路徑（`fsops.js` 現有的 `rm -rf` 只用在自己建立的 `.aidea-paste-…` 暫存資料夾，不動）。

**現有的型別（不變）：**

```js
// Target：選單的對象。根目錄是 { path: "", dir: true }
{ path: string, dir: boolean }
// FsResult
{ ok: true } | { ok: false, code: "exists" | "missing" | "xdev" | "failed", message: string }
```

**新的介面文字（原文照用）：**

| 情況 | 文字 |
| --- | --- |
| 選單項目 | `Delete…`（id `delete`，元素 id `aidea-tm-delete`） |
| 確認訊息，檔案 | `Delete <名稱>?` |
| 確認訊息，資料夾 | `Delete folder <名稱> and everything in it?` |
| 確認列的提示 | `Enter to delete · Esc to cancel` |
| 確認列的按鈕 | `Delete`（id `aidea-confirm-yes`）、`Cancel`（id `aidea-confirm-no`） |
| 有未存檔修改而拒絕 | `Can't delete: <檔名> has unsaved changes` |
| 受影響的分頁正在存檔 | `Try again: a file is still being saved`（現有） |
| `trashPath` 拒絕的路徑 | `refusing to delete <path>`（`FsResult.message`） |
| `trash` 結束碼 0 但路徑還在 | `not moved to the Trash`（`FsResult.message`） |
| 存檔被鎖擋下（取代現有的文字） | `Not saved: a file operation is running` |
| 來源已不存在 | `No longer exists: <名稱>`（現有） |

## Review Focus

1. 確認訊息開著時在另一個檔案的程式碼區按 Enter：那個檔案正常換行，確認的對象不被刪除。→ Task 5 的條件；Task 7 手動確認。
2. 按下確認之後、`trash` 回報之前又改了受影響的分頁：分頁留著、內容還在、標成已刪除。→ Task 2 `afterRemoval` 測試（`dirty` 的分頁留在 `keep`）；Task 7 手動確認。
3. 受影響的分頁還在讀取或開啟失敗（`tab.state` 是 `null`）：不出錯，視為沒有修改，被關掉。→ Task 4 的規則；Task 2 測試涵蓋 `dirty: false`。
4. 路徑是專案根目錄、空字串、`/`、相對路徑：`trashPath` 拒絕且不執行任何程式。→ Task 3 測試。
5. 刪除 `src` 時，`src2` 底下開著的分頁、展開狀態、剪貼記錄都不受影響。→ Task 2 `removedBy`、`afterRemoval`、`deleteBlocker` 測試。

---

### Task 1: `trash` 行為實測

由主控者做，不派子代理。測試檔會進到 Kay 的垃圾桶，Kay 已同意；做完把檔名告訴 Kay。

**Files:**
- Modify: `openspec/changes/tree-delete/design.md`（Open Questions）

- [ ] **Step 1: 在 scratchpad 建一個名稱帶隨機字串的資料夾**，裡面放：一般檔案、含內容的資料夾、指向檔案的符號連結與它的目標、指向資料夾的符號連結與它的目標、壞掉的符號連結、一個唯讀資料夾裡的檔案。所有名稱都以 `aidea-trash-probe-` 開頭，方便在垃圾桶辨認。

- [ ] **Step 2: 逐項執行 `/usr/bin/trash -s <絕對路徑>`**，每項記下結束碼、stderr、原處是否還在；符號連結兩項另外確認目標還在且內容不變。另外對一個不存在的路徑執行一次。

- [ ] **Step 3: 把結果寫進 `design.md` 的 Open Questions**（改成已確認的敘述）。停下來找 Kay 的條件：符號連結不是只移走連結本身；壞掉的符號連結刪不掉。

- [ ] **Step 4:** `openspec validate tree-delete --strict`，提交：

```bash
git add openspec/changes/tree-delete/design.md
git commit -m "docs: tree-delete 的 trash 行為實測結果"
```

---

### Task 2: 純邏輯 `tree.js`

滿足 spec：「選單項目依對象而定」「有未存檔修改時不刪除」「刪除後清理編輯器狀態」的判斷部分。依 design D3、D5、D6。

**Files:**
- Modify: `mods/aidea/tree.js`
- Test: `tests/tree.test.mjs`

**Interfaces:**
- Consumes: 無
- Produces（named export）:
  - `menuItems(target, clip)`：最後一組變成 `rename`、`delete`；`LABELS.delete === "Delete…"`。
  - `removedBy(path: string, gone: string): boolean`
  - `deleteBlocker(tabs: Array<{ path: string, dirty: boolean, saving: boolean }>, path: string): string | null`
  - `afterRemoval(tabs: Array<{ path: string, dirty: boolean }>, active: number, gone: string): { keep: number[], active: number }`

- [ ] **Step 1: 寫失敗的測試**（加進 `tests/tree.test.mjs`，沿用檔案裡的 `ids`、`file`、`dir`、`ROOT` 輔助函式與中文測試名稱；既有斷言裡結尾是 `| rename` 的都改成 `| rename delete`）

```js
// menuItems
assert.equal(ids(menuItems(file("src/Foo.php"), null)), "newFile newDir | cut copy copyPath copyRelPath | usages findInFiles | rename delete");
assert.equal(ids(menuItems(dir("src"), null)), "newFile newDir | cut copy copyPath copyRelPath | findInFiles | rename delete");
assert.equal(ids(menuItems(ROOT, null)), "newFile newDir | copyPath copyRelPath | findInFiles");
assert.equal(menuItems(file("a.js"), null).find((i) => i.id === "delete").label, "Delete…");

// removedBy
assert.equal(removedBy("/p/src/a.js", "/p/src/a.js"), true);
assert.equal(removedBy("/p/src/lib/a.js", "/p/src"), true);
assert.equal(removedBy("/p/src2/a.js", "/p/src"), false);
assert.equal(removedBy("/p/docs/a.md", "/p/src"), false);
assert.equal(removedBy("src/lib", "src"), true);
assert.equal(removedBy("src2", "src"), false);
assert.equal(removedBy("a.js", ""), false);
assert.equal(removedBy("", ""), false);

// deleteBlocker
const T = (path, over = {}) => ({ path, dirty: false, saving: false, ...over });
assert.equal(deleteBlocker([], "/p/src"), null);
assert.equal(deleteBlocker([T("/p/src/a.js")], "/p/src/a.js"), null);
assert.equal(deleteBlocker([T("/p/src/a.js", { dirty: true })], "/p/src/a.js"), "Can't delete: a.js has unsaved changes");
assert.equal(deleteBlocker([T("/p/docs/x.md"), T("/p/src/lib/b.js", { dirty: true })], "/p/src"), "Can't delete: b.js has unsaved changes");
assert.equal(deleteBlocker([T("/p/src/a.js", { dirty: true }), T("/p/src/b.js", { dirty: true })], "/p/src"), "Can't delete: a.js has unsaved changes");
assert.equal(deleteBlocker([T("/p/src/a.js", { saving: true })], "/p/src"), "Try again: a file is still being saved");
assert.equal(deleteBlocker([T("/p/src/a.js", { saving: true }), T("/p/src/b.js", { dirty: true })], "/p/src"), "Can't delete: b.js has unsaved changes");
assert.equal(deleteBlocker([T("/p/src2/a.js", { dirty: true, saving: true })], "/p/src"), null);

// afterRemoval
const R = (path, dirty = false) => ({ path, dirty });
const tabs = [R("/p/a.js"), R("/p/src/b.js"), R("/p/c.js"), R("/p/src/d.js")];
assert.deepEqual(afterRemoval(tabs, 2, "/p/a.js"), { keep: [1, 2, 3], active: 1 });        // 關掉目前分頁之前的
assert.deepEqual(afterRemoval(tabs, 0, "/p/src/d.js"), { keep: [0, 1, 2], active: 0 });    // 之後的
assert.deepEqual(afterRemoval(tabs, 1, "/p/src/b.js"), { keep: [0, 2, 3], active: 0 });    // 目前分頁本身，落在前一個
assert.deepEqual(afterRemoval(tabs, 0, "/p/a.js"), { keep: [1, 2, 3], active: 0 });        // 目前分頁本身且前面沒有，落在後面第一個
assert.deepEqual(afterRemoval(tabs, 3, "/p/src"), { keep: [0, 2], active: 1 });            // 資料夾：關兩個，目前分頁被關，落在前面最近的 c.js
assert.deepEqual(afterRemoval([R("/p/src/a.js"), R("/p/src/b.js")], 1, "/p/src"), { keep: [], active: -1 });
assert.deepEqual(afterRemoval(tabs, 2, "/p/none"), { keep: [0, 1, 2, 3], active: 2 });
assert.deepEqual(afterRemoval([], -1, "/p/src"), { keep: [], active: -1 });
assert.deepEqual(afterRemoval([R("/p/src/a.js", true)], 0, "/p/src/a.js"), { keep: [0], active: 0 });   // 有修改的留著
assert.deepEqual(afterRemoval([R("/p/src/a.js"), R("/p/src/b.js", true)], 0, "/p/src"), { keep: [1], active: 0 });  // 只關乾淨的
assert.deepEqual(afterRemoval([R("/p/src/a.js"), R("/p/src2/a.js", true)], 1, "/p/src"), { keep: [1], active: 0 }); // 鄰居不受影響
```

- [ ] **Step 2: 跑測試確認失敗**

Run: `node --test tests/tree.test.mjs`
Expected: FAIL（`removedBy` 等不存在；`menuItems` 的斷言不符）

- [ ] **Step 3: 實作**

`deleteBlocker`：只看 `removedBy(tab.path, path)` 的分頁；其中有 `dirty` 的，回傳第一個 `dirty` 分頁的訊息（檔名是路徑最後一段）；否則其中有 `saving` 的，回傳存檔的訊息；否則 `null`。

`afterRemoval`：`keep` 是「不受影響」或「受影響但 `dirty`」的索引，由小到大。新的 `active`：原本的分頁在 `keep` 裡就是它在 `keep` 裡的位置；否則是 `keep` 裡小於原索引的最大者的位置；沒有就是 `keep` 裡大於原索引的最小者的位置；`keep` 是空的就是 `-1`。

- [ ] **Step 4: 跑測試確認通過**

Run: `node --test tests/tree.test.mjs`
Expected: PASS

- [ ] **Step 5: 提交**

```bash
git add mods/aidea/tree.js tests/tree.test.mjs
git commit -m "feat: Delete 的選單項目與刪除判斷的純邏輯"
```

---

### Task 3: 檔案操作 `trashPath`

滿足 spec：「刪除是丟進垃圾桶」。依 design D1。

**Files:**
- Modify: `mods/aidea/fsops.js`
- Test: `tests/fsops.test.mjs`

**Interfaces:**
- Consumes: 檔案裡現有的 `run`、`present`、`fail`、`ok`、`exitedWith`、`errorMessage`
- Produces: `trashPath(exec, path: string): Promise<FsResult>`（named export，不 throw）

- [ ] **Step 1: 寫失敗的測試**

用假的 `exec`（一個記錄每次呼叫 `[cmd, args]` 的函式，依情境回傳或 reject）。`present` 用的是 `sh -c '[ -e "$1" ] || [ -L "$1" ]' sh <path>`，假的 `exec` 對 `cmd === "sh"` 依一個可變的旗標回傳 `{ code: 0 }`（存在）或 `{ code: 1 }`（不存在）。每條一個 `test`：

- 路徑存在，`trash` 回傳 `{ code: 0 }` 之後路徑不存在：結果 `{ ok: true }`；對 `/usr/bin/trash` 的呼叫正好一次，參數是 `["-s", "/path/to/project/a.js"]`。
- `trash` 回傳 `{ code: 0 }` 但路徑仍存在：`{ ok: false, code: "failed", message: "not moved to the Trash" }`。
- `trash` 回傳 `{ code: 1, stderr: "some reason\nmore" }`：`code: "failed"`，`message: "some reason"`。
- `trash` 回傳 `{ code: 1, stderr: "" }`：`code: "failed"`，`message` 非空。
- 路徑一開始就不存在：`code: "missing"`；沒有任何對 `/usr/bin/trash` 的呼叫。
- `exec` 對 `/usr/bin/trash` reject（沒有訊息的錯誤）：`code: "failed"`，`message` 非空。
- 拒絕的路徑，每一個都回傳 `{ ok: false, code: "failed", message: "refusing to delete <path>" }`（`<path>` 用 `String(path)`），而且 `exec` 完全沒被呼叫：`""`、`"/"`、`"src/a.js"`、`"/path/to/project/"`、`undefined`、`null`、`42`。

再加一個真實的測試：`test("真的丟進垃圾桶", { skip: process.env.AIDEA_TEST_TRASH !== "1" }, …)`，用檔案裡現有的真實 `exec` 與暫存資料夾，建一個 `aidea-trash-test-<隨機字串>.txt`，`trashPath` 後斷言 `{ ok: true }` 且原處不存在。

- [ ] **Step 2: 跑測試確認失敗**

Run: `node --test tests/fsops.test.mjs`
Expected: FAIL（`trashPath` 不存在）；真實的那一個顯示 skipped

- [ ] **Step 3: 實作 `trashPath`**

順序：路徑檢查（不是字串、不以 `/` 開頭、等於 `/`、以 `/` 結尾 → 拒絕，不呼叫 `exec`）；`present` 為假 → `missing`；`run(exec, "/usr/bin/trash", ["-s", path], { timeout: 30000 })`；結束碼非 0 → `failed` 加 `exitedWith`；`present` 仍為真 → `failed` 加 `not moved to the Trash`；否則 `ok()`。整段包在 `try/catch`，例外 → `failed` 加 `errorMessage(e)`。檔案仍然沒有任何 `import`。

- [ ] **Step 4: 跑測試確認通過**

Run: `node --test tests/fsops.test.mjs`
Expected: PASS，2 個 skipped（既有的一個加上真實垃圾桶那一個）

- [ ] **Step 5: 提交**

```bash
git add mods/aidea/fsops.js tests/fsops.test.mjs
git commit -m "feat: 把檔案丟進垃圾桶的操作"
```

---

### Task 4: 動作與同步 `treemenu.js`

滿足 spec：「刪除前要確認」（開啟確認、確認當下檢查）「有未存檔修改時不刪除」「刪除後清理編輯器狀態」。依 design D2–D5。這個檔案匯入 Herdr，沒有單元測試。

**Files:**
- Modify: `mods/aidea/treemenu.js`

**Interfaces:**
- Consumes: Task 2 的 `removedBy`、`deleteBlocker`、`afterRemoval`；Task 3 的 `trashPath`；檔案裡現有的 `perform`、`runPlan`、`failureText`、`applyMove` 的工作區選取方式、`parentOf`。
- Produces:
  - `act` 處理 id `delete`。
  - `confirmBar(view, cx)`（named export）：指令列是 `confirm` 模式時，由 Enter 或 `Delete` 按鈕呼叫。
  - `ws.bar` 的新形狀：`{ mode: "confirm", action: "delete", target: Target, title: string }`。

- [ ] **Step 1: `act` 的 `delete`**

`view.setBar({ mode: "confirm", action: "delete", target, title })`，`title` 依 Global Constraints 的文字（資料夾與檔案不同），然後 `view.handle.focus()`。

- [ ] **Step 2: 一個算「有沒有修改」的內部函式**

`isDirty(tab)`：`tab.state` 是 `null` 或 `undefined` → `false`；否則 `tab.dirty || tab.state.value() !== tab.disk`。Step 3 與 Step 5 都用它。

- [ ] **Step 3: `confirmBar(view, cx)`**

1. `const ws = view.ws, bar = ws.bar`；`bar?.mode !== "confirm"` 就返回。
2. `const blocker = deleteBlocker(ws.tabs.map((t) => ({ path: t.path, dirty: isDirty(t), saving: Boolean(t.saving) })), 絕對路徑)`；有值就 `view.say(blocker)` 並返回，指令列留著。
3. `cx.spawn`：`await perform(view, cx, { kind: "trash", from: bar.target.path })`；成功後依 `submitName` 現有的寫法關閉指令列（`ws.bar === bar` 才關；`view.ws === ws` 用 `view.closeBar()`，否則 `ws.bar = null`）。失敗時指令列留著。

- [ ] **Step 4: `perform` 與 `runPlan` 支援 `trash`**

- `plan.kind === "trash"` 而 `plan.from` 是 `""` 或 `undefined`：`return false`，不設定鎖。
- `reload` 的資料夾集合只收集有值的 `plan.to` 與 `plan.from` 的 `parentOf`。
- 展開目的資料夾只在 `plan.to !== undefined` 時做。
- `runPlan` 加 `case "trash": return trashPath(exec, absFrom);`。
- 成功路徑：`plan.kind === "trash"` 時呼叫 `applyRemoval(view, root, plan.from)`（在 `L.forgetFiles(root)` 之前，與 `move` 呼叫 `applyMove` 同一個位置）。
- `newFile`、`newDir`、`move`、`copy` 四種的行為不得改變。

- [ ] **Step 5: `applyRemoval(view, root, from)`**

工作區的選取與 `applyMove` 相同（`view.workspaces` 裡根目錄相符的，加上 `view.ws`）。對每一個：

- `const gone = root + "/" + from`；`const before = ws.tabs[ws.active] ?? null`。
- `const plan = afterRemoval(ws.tabs.map((t) => ({ path: t.path, dirty: isDirty(t) })), ws.active, gone)`。
- 不在 `plan.keep` 裡的分頁：`tab.state?.release()`。
- 在 `plan.keep` 裡而且 `removedBy(tab.path, gone)` 的分頁：`tab.missing = true`。其他分頁不動。
- `ws.tabs = plan.keep.map((i) => ws.tabs[i])`；`ws.active = plan.active`；新的目前分頁物件和 `before` 不同就 `ws.cursor = null`。
- `ws.back`、`ws.forward`：濾掉 `removedBy(entry.path, gone)` 的項目。
- `ws.tree.expanded`、`ws.tree.entries`：移除 `removedBy(鍵, from)` 的鍵（相對路徑），重建成新的 `Set` 與 `Map`。
- `ws.clip` 存在且 `removedBy(ws.clip.path, from)`：`ws.clip = null`。

- [ ] **Step 6: 驗證**

Run: `node --check mods/aidea/treemenu.js`
Expected: 無輸出

- [ ] **Step 7: 提交**

```bash
git add mods/aidea/treemenu.js
git commit -m "feat: Delete 的確認、執行與刪除後的清理"
```

---

### Task 5: 編輯器接線 `editor.js`

滿足 spec：「刪除前要確認」（畫面、Enter 的條件、切換專案時關閉）「刪除後清理編輯器狀態」（不出現橫幅）。依 design D2、D5。

**Files:**
- Modify: `mods/aidea/editor.js`

**Interfaces:**
- Consumes: Task 4 的 `confirmBar(view, cx)` 與 `ws.bar` 的 `confirm` 形狀；現有的 `this.button(t, id, label, onClick)`、`this.closeBar()`、`lockedBy`、`this.fsBusy`、`this.handle.is_focused()`。
- Produces: 無（Task 4 用到的 view 成員都已存在）

- [ ] **Step 1: `renderBar` 的 `confirm` 模式**

在 `name` 模式的分支旁加一個分支，回傳：`frame(h_flex().items_center())`，依序是 `bar.title`、按鈕 `this.button(t, "aidea-confirm-yes", "Delete", (cx) => confirmBar(this, cx))`、按鈕 `this.button(t, "aidea-confirm-no", "Cancel", () => this.closeBar())`、`div().text_color(t.dim).child("Enter to delete · Esc to cancel")`。

- [ ] **Step 2: `onKey`**

在 `escape` 的分支之後加一個分支：`this.bar?.mode === "confirm" && k === "enter" && !this.menu && this.handle.is_focused()` 時呼叫 `confirmBar(this, cx)`。它落到函式結尾現有的 `cx.stop_propagation(); cx.notify();`。四個條件缺一不可：按鍵會從有焦點的程式碼區冒泡到這裡，少了焦點的條件，在別的檔案按 Enter 換行會刪掉確認的對象。在這個分支上寫一行說明這個原因的註解。

- [ ] **Step 3: `switchTo`**

現有的「離開的工作區開著 `name` 模式的指令列就關掉」改成 `name` 或 `confirm` 都關。

- [ ] **Step 4: `pollDisk` 與 `save`**

- `pollDisk` 開頭的提早返回條件加上 `lockedBy(tab.path, this.fsBusy)`。
- `save()` 被鎖擋下的訊息改成 `Not saved: a file operation is running`。

- [ ] **Step 5: 驗證**

Run: `node --check mods/aidea/editor.js`
Expected: 無輸出

Run: `grep -c "Not saved: the file is being moved or copied" mods/aidea/editor.js`
Expected: `0`

- [ ] **Step 6: 提交**

```bash
git add mods/aidea/editor.js
git commit -m "feat: 指令列的刪除確認與 Enter 的處理"
```

---

### Task 6: 文件

**Files:**
- Modify: `docs/spec.md`、`docs/internals.md`、`RECIPE.md`

**Interfaces:**
- Consumes: 前五個 Task 的實際結果；`design.md`（含 Open Questions 的實測結果）。

- [ ] **Step 1: `docs/spec.md`**

- UI-27 的表加上 `Delete…` 一列（檔案有、資料夾有、根目錄無），說明文字的四組改成最後一組是「改名與刪除」。
- 「專案樹」一節在最後一個 UI 條目之後新增四條，編號接續（先 `grep -n "UI-3" docs/spec.md`），每條標〔未驗證〕，對應 spec.md 的四個新 Requirement：刪除前要確認；刪除是丟進垃圾桶；有未存檔修改時不刪除；刪除後清理編輯器狀態。
- UI-34 的存檔訊息改成 `Not saved: a file operation is running`，並把 Delete 列為會佔用鎖的操作。
- SC-05 的寫入範圍加上「丟進垃圾桶的檔案與資料夾」；SC-06 的外部程式加上 `/usr/bin/trash`（macOS 15 起）。
- 已知問題：KI-22 補上刪除（另一個編輯器的分頁不會跟著關）；新增一條「外接磁碟上的刪除沒有驗證過」；依 Task 1 的結果補上其他沒有驗證的情況。

- [ ] **Step 2: `docs/internals.md`**

在右鍵選單那一節補上：`confirm` 模式與 Enter 的四個條件（附為什麼）；為什麼用 `trash` 而不是 `rm` 或自己搬進 `~/.Trash`；`trashPath` 自己拒絕的路徑；`perform` 的 `trash` 分支與沒有 `to` 的處理；`applyRemoval` 清哪些狀態、為什麼有修改的分頁留著並標成 `missing`、`tab.state` 是 `null` 的處理；`pollDisk` 在鎖住時略過；真實的垃圾桶測試要設 `AIDEA_TEST_TRASH=1`。Task 1 的實測結果寫進限制清單。

- [ ] **Step 3: `RECIPE.md`**

右鍵選單的項目加上 Delete…（確認、垃圾桶、未存檔修改的規則）；外部程式清單加上 `trash`。

- [ ] **Step 4: 檢查並提交**

Run: `grep -rn -E "/Users/|coding/" docs/spec.md docs/internals.md RECIPE.md | grep -v "/path/to/project" | grep -v "~/.config/herdr-app"`
Expected: 沒有新增的工作專案路徑（與 `git diff` 對照）

```bash
git add docs/spec.md docs/internals.md RECIPE.md
git commit -m "docs: Delete 的規格條目、內部說明與使用說明"
```

---

### Task 7: 安裝與確認

由主控者與 Kay 一起做，不派子代理。

- [ ] **Step 1:** `scripts/install.sh --dry-run`，確認清單只有預期的四個 mod 檔案，沒有結束碼 2。
- [ ] **Step 2:** 問過 Kay 後 `scripts/install.sh`；`herdr-app status` 的 errors 是空的；`herdr-app check ~/.config/herdr-app/mods/aidea` 通過。
- [ ] **Step 3:** 還原沙盒專案並開沙盒窗格（另外在沙盒裡放一個壞掉的符號連結），把 `tasks.md` 7.2 的清單原樣給 Kay。
- [ ] **Step 4:** 依 Kay 回報修正。按鍵兩項的結果寫回 `design.md` Open Questions。確認過的 `docs/spec.md` 條目改成〔已驗證〕並提交。

---

## 改成彈窗確認（tasks.md 第 8、9 組；design D2 已改寫）

實機確認途中 Kay 決定把確認從指令列改成置中的彈窗。丟進垃圾桶、未存檔修改的保護、刪除後的清理都不變。下面的 Task 8–12 取代 Task 4、5 裡關於「確認」的部分。

**追加的 Global Constraints（與前面的一起適用）：**

- 編輯器的按鍵處理器（`editor.js` 的 `onKey`）裡不得有任何會執行刪除的分支。刪除只能由 `takeConfirm` 收到相符的回覆後觸發。
- 指令列不再有 `confirm` 模式；`focusOn` 不再有 `"confirm"` 這個值。
- shared 狀態的鍵：`aidea.confirm`，值 `{ token: string, at: number }`。
- 彈窗的文字：標題同前（`Delete <名稱>?`、`Delete folder <名稱> and everything in it?`）；說明 `It will be moved to the Trash.`；按鈕 `Cancel`（id `aidea-confirm-no`）與 `Delete`（id `aidea-confirm-yes`）；右上角提示 `Esc`。
- 彈窗的開法：`openOverlay({ mod: "aidea", kind: "dialog", frame: "none", width: 420, height: 170, props: { view: "confirm", token, title, detail, yes } })`。
- 不再使用的文字：`Enter to delete · Esc to cancel`。

### Task 8: `answersDelete`（`tree.js`）

滿足 spec「刪除前要確認」：一次確認只對應一個對象、只執行一次。依 design D2。

**Files:**
- Modify: `mods/aidea/tree.js`
- Test: `tests/tree.test.mjs`

**Interfaces:**
- Produces: `answersDelete(pending: { token: string } | null, answer: { token: string, at: number } | null | undefined, now: number): boolean`，以及常數 `CONFIRM_TTL = 20000`（named export）。
- Removes: `confirmsDelete` 與它的測試。

- [ ] **Step 1: 寫失敗的測試**

```js
const pending = { token: "t1" };
assert.equal(answersDelete(pending, { token: "t1", at: 1000 }, 1500), true);
assert.equal(answersDelete(pending, { token: "t1", at: 1000 }, 1000 + CONFIRM_TTL - 1), true);
assert.equal(answersDelete(pending, { token: "t1", at: 1000 }, 1000 + CONFIRM_TTL), false);
assert.equal(answersDelete(pending, { token: "t2", at: 1000 }, 1500), false);
assert.equal(answersDelete(null, { token: "t1", at: 1000 }, 1500), false);
assert.equal(answersDelete(undefined, { token: "t1", at: 1000 }, 1500), false);
assert.equal(answersDelete(pending, null, 1500), false);
assert.equal(answersDelete(pending, undefined, 1500), false);
assert.equal(answersDelete(pending, "t1", 1500), false);
assert.equal(answersDelete(pending, { token: "t1" }, 1500), false);
assert.equal(answersDelete(pending, { token: "t1", at: "1000" }, 1500), false);
assert.equal(answersDelete({ token: undefined }, { token: undefined, at: 1000 }, 1500), false);
assert.equal(answersDelete({}, { at: 1000 }, 1500), false);
```

- [ ] **Step 2:** `node --test tests/tree.test.mjs`，預期 FAIL（`answersDelete` 不存在）。
- [ ] **Step 3:** 實作：兩者都是物件、`pending.token` 是非空字串、`answer.token === pending.token`、`answer.at` 是數字、`now - answer.at < CONFIRM_TTL`。移除 `confirmsDelete` 與它的測試。
- [ ] **Step 4:** `node --test tests/tree.test.mjs`，預期 PASS。注意：這一步之後 `editor.js` 仍匯入 `confirmsDelete`，整個 mod 暫時載不起來，Task 10 會拿掉那個匯入；這段期間不安裝。
- [ ] **Step 5:** 提交

```bash
git add mods/aidea/tree.js tests/tree.test.mjs
git commit -m "feat: 刪除確認的配對判斷，移除指令列版本的判斷"
```

### Task 9: 確認彈窗的畫面（`confirmview.js`、`main.js`）

滿足 spec「刪除前要確認」：彈窗的內容、按鈕、Enter 與 Esc。依 design D2。

**Files:**
- Create: `mods/aidea/confirmview.js`
- Modify: `mods/aidea/main.js`

**Interfaces:**
- Consumes: `props()` = `{ view: "confirm", token, title, detail, yes, overlay }`；`herdr` 的 `setShared`、`closeOverlay`、`theme`。
- Produces: `export class ConfirmView`，有 `init(p, cx)` 與 `render(cx)`（和 `SearchView`、`SetupView` 相同的形狀）；`main.js` 在 `p.view === "confirm"` 時選用它。

- [ ] **Step 1: `confirmview.js`**

`init(p, cx)`：記下 `p`；`this.handle = cx.focus_handle(); this.handle.focus();`。

`render()`：最外層 `v_flex().id("aidea-confirm").track_focus(this.handle).size_full().min_h(0).overflow_hidden().rounded(10).border_1().border_color(t.border).bg(t.popover).p(18).gap(12).text_size(13)`（外框的寫法照 `search.js` 的最外層），加 `on_key_down`：`enter` → 確認；`escape` → 取消；其他按鍵直接返回。處理過的按鍵 `cx.stop_propagation()`。按鍵的名稱先看 `search.js` 怎麼讀（`e.keystroke`），用同一個欄位。

內容由上到下：
1. 一列：標題（`flex_1`、`text_size(15)`、`font_semibold`、`t.foreground`，內容 `p.title`），右邊 `Esc`（`text_size(11)`、`t.dim`）。
2. 說明（`flex_1`、`min_h(0)`、`t.muted`，內容 `p.detail`）。
3. 一列靠右、`gap(8)`：按鈕 `Cancel`（id `aidea-confirm-no`，背景 `t.raised`、文字 `t.foreground`）與按鈕 `p.yes`（id `aidea-confirm-yes`，背景 `t.solid`、文字 `t.solid_foreground`）。按鈕高 32、`px(14)`、`rounded(8)`、`cursor_pointer()`。

確認：`setShared("aidea.confirm", { token: p.token, at: Date.now() })`，然後 `closeOverlay(p.overlay)`。`p.token` 不是非空字串時不寫入，只關閉。取消：只 `closeOverlay(p.overlay)`。這個檔案不匯入 `fsops.js`、`treemenu.js`、`editor.js`，不執行任何外部程式。

- [ ] **Step 2: `main.js`**：匯入 `ConfirmView`，在選擇畫面的那一行加上 `p.view === "confirm" ? new ConfirmView()`。
- [ ] **Step 3:** `node --check mods/aidea/confirmview.js && node --check mods/aidea/main.js`，預期無輸出。
- [ ] **Step 4:** 提交

```bash
git add mods/aidea/confirmview.js mods/aidea/main.js
git commit -m "feat: 刪除的確認彈窗"
```

### Task 10: 接上彈窗，拿掉指令列的確認（`treemenu.js`、`editor.js`）

滿足 spec「刪除前要確認」「有未存檔修改時不刪除」。依 design D2、D3、D4。兩個檔案一起改，因為拿掉與接上要同時完成，mod 才載得起來。

**Files:**
- Modify: `mods/aidea/treemenu.js`、`mods/aidea/editor.js`

**Interfaces:**
- Consumes: Task 8 的 `answersDelete`；Task 9 的彈窗（只透過 `openOverlay` 與 `aidea.confirm`）；現有的 `deleteBlocker`、`isDirty`、`perform`、`applyRemoval`。
- Produces: `treemenu.js` 匯出 `takeConfirm(view, cx)`；不再匯出 `confirmBar`。

- [ ] **Step 1: `treemenu.js` 的 `act` `delete`**

```js
case "delete": {
  const token = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
  view.pendingDelete = { token, ws, target };
  openOverlay({
    mod: "aidea", kind: "dialog", frame: "none", width: 420, height: 170,
    props: {
      view: "confirm", token, yes: "Delete",
      title: target.dir ? `Delete folder ${name} and everything in it?` : `Delete ${name}?`,
      detail: "It will be moved to the Trash.",
    },
  });
  return;
}
```

`openOverlay`、`shared` 從 `herdr` 匯入。不設定指令列，不改 `focusOn`，不呼叫 `view.handle.focus()`。

- [ ] **Step 2: `takeConfirm(view, cx)`**

```js
export function takeConfirm(view, cx) {
  const pending = view.pendingDelete;
  if (!answersDelete(pending, shared("aidea.confirm"), Date.now())) return;
  view.pendingDelete = null;
  cx.spawn(async (cx) => {
    await cx.sleep(1);
    await runDelete(view, cx, pending);
    cx.notify();
  });
}
```

先清 `pendingDelete` 再排工作：同一個回覆在下一次 `render` 或 `tick` 不會再成立。

- [ ] **Step 3: `runDelete(view, cx, pending)`**（內部函式）

1. `view.ws !== pending.ws` → 直接返回（編輯器已經換到另一個專案）。
2. `deleteBlocker(ws.tabs.map(...isDirty...), ws.root + "/" + pending.target.path)` 有值 → `view.say(blocker)`，返回。
3. `await perform(view, cx, { kind: "trash", from: pending.target.path })`。成功與失敗的訊息由 `perform` 現有的路徑處理。

- [ ] **Step 4: 移除指令列版本**

`treemenu.js`：刪掉 `confirmBar`；刪掉 `openTreeMenu` 裡關閉 `confirm` 指令列的那一行與它的註解。
`editor.js`：`renderBar` 的 `confirm` 分支；`onKey` 的確認分支與它的註解；`switchTo` 的條件改回只有 `name`；`showPanel` 的條件改回只有 `find` 並刪掉對應的註解；匯入裡的 `confirmsDelete` 與 `confirmBar`。`pollDisk` 的鎖檢查與 `save()` 的訊息 `Not saved: a file operation is running` 保留不動。

- [ ] **Step 5: `editor.js` 接上 `takeConfirm`**

`init` 加 `this.pendingDelete = null;`。匯入 `takeConfirm`。在 `render(cx)` 處理開檔請求的那一段旁邊呼叫 `takeConfirm(this, cx)`；在 `tick(cx)` 開頭也呼叫一次（停靠面板被擋住沒有重畫時也收得到）。

- [ ] **Step 6: 驗證**

Run: `node --check mods/aidea/treemenu.js && node --check mods/aidea/editor.js`
Expected: 無輸出

Run: `grep -n -E "confirmBar|confirmsDelete|mode === \"confirm\"|\"confirm\"" mods/aidea/editor.js mods/aidea/treemenu.js mods/aidea/tree.js`
Expected: 只剩 `treemenu.js` 裡 `view: "confirm"` 那一行

Run: `grep -n "enter" mods/aidea/editor.js`
Expected: 沒有任何一行和刪除有關

- [ ] **Step 7:** 提交

```bash
git add mods/aidea/treemenu.js mods/aidea/editor.js
git commit -m "feat: 刪除改用彈窗確認，移除指令列的確認"
```

### Task 11: 文件（`docs/spec.md`、`docs/internals.md`、`RECIPE.md`）

**Files:**
- Modify: `docs/spec.md`、`docs/internals.md`、`RECIPE.md`

- [ ] **Step 1: `docs/spec.md`**：UI-38 改寫成彈窗（內容、按鈕、Enter 與 Esc、彈窗開著時鍵盤只歸它、關閉後編輯器的 Enter 與刪除無關、一次確認只對應一個對象且只執行一次、換了專案就不刪）；UI-39 到 UI-41 裡提到「確認列」「指令列」的地方跟著改（被拒絕或失敗的訊息顯示在狀態列）；KI-26 改成彈窗版本還沒驗證的兩點（點彈窗外面會怎樣；出現時焦點是否在彈窗上）；SC 章如果列了 shared 狀態，加上 `aidea.confirm`。新條目與改寫的條目維持〔未驗證〕。
- [ ] **Step 2: `docs/internals.md`**：刪除那一節的「確認列」段落改寫成彈窗：`pendingDelete`、`token`、`aidea.confirm`、`answersDelete`、`takeConfirm` 在 `render` 與 `tick` 呼叫、先清再執行所以只做一次、換了工作區就不做；為什麼不放在編輯器裡（Enter 與結果面板、程式碼區共用，只能推斷）；為什麼不用 Herdr 內建的 `confirm` mod。檔案結構加上 `confirmview.js`；`main.js` 的畫面清單加上 `confirm`。移除 `confirmsDelete`、`focusOn === "confirm"`、指令列 `confirm` 模式的所有描述。
- [ ] **Step 3: `RECIPE.md`**：Delete… 的說明改成彈窗；檔案清單加上 `confirmview.js`；props 的說明加上確認彈窗的 props。
- [ ] **Step 4:** 檢查並提交

Run: `grep -n -E "confirmsDelete|confirmBar|Enter to delete|確認列" docs/spec.md docs/internals.md RECIPE.md`
Expected: 無輸出

```bash
git add docs/spec.md docs/internals.md RECIPE.md
git commit -m "docs: 刪除的確認改成彈窗"
```

### Task 12: 重新安裝與確認

由主控者與 Kay 一起做。`scripts/install.sh --dry-run`；Kay 同意後安裝；截圖確認彈窗外觀（用指令開彈窗）；把 `tasks.md` 9.3 的清單給 Kay；依回報修正並把確認過的條目改成已驗證。
