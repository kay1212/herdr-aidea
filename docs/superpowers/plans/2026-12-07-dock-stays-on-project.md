# dock-stays-on-project Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 停靠面板的專案只由開檔要求的來源（點連結的終端機、搜尋的專案）決定；專案外的檔案開在目前的工作區，專案樹不變。

**Architecture:** 開檔要求 `aidea.open` 多帶 `from`。面板處理要求時，先同步更新情境，讓 `follow()` 不會把面板拉走；查完 git 根目錄後只檢查有沒有更新的要求，再切換並開檔。判斷邏輯（取哪個目錄、新的情境、麵包屑切段）放在不匯入 Herdr 的 `dock.js`，先寫測試。

**Tech Stack:** Herdr mod（JavaScript）、`node --test`。

**Spec:** `openspec/changes/dock-stays-on-project/`（`proposal.md`、`design.md` 的 D1–D3、`specs/aidea-panel-toggle/spec.md`、`tasks.md`）。`specs/` 在執行期間唯讀；實作與情境衝突時停下來問 Kay。

自審建議：等級 1（新的純函式、MODIFIED 與 ADDED 的規格條文）。已由 Kay 送外部審查兩輪並修完，Kay 指示跳過自審。

## tasks.md 對應

| Task | tasks.md 項目 | 檔案 |
| --- | --- | --- |
| 1 純函式 | 1.1–1.3 | `mods/aidea/dock.js`、`tests/dock.test.mjs` |
| 2 要求帶來源、最近檔案的路徑 | 2.1–2.3 | `mods/aidea/lib.js`、`mods/aidea/link.js`、`mods/aidea/search.js` |
| 3 面板處理要求 | 3.1–3.3 | `mods/aidea/editor.js` |
| 4 文件、安裝與實機確認 | 4.1、4.2、5.1（扣掉全套測試）、5.2、5.3 | `docs/spec.md`、`docs/internals.md`；安裝前停下來問 Kay |

§4 與 §5 都改 `docs/spec.md`，併成一個 Task。5.1 的 `node --test` 不另列步驟：實作者每次提交前都會跑，收尾時再跑一次。

## Global Constraints

- 測試指令：`node --test tests/*.test.mjs`（目前是 click、decl、dock、find、fsops、git、gitflow、gitscript、setup、tree 十個）。
- `mods/aidea/dock.js` 不得匯入 Herdr 模組（`herdr`、`gpui-kit`、`gpui-base`）。
- 匯入 Herdr 的檔案（`lib.js`、`link.js`、`search.js`、`editor.js`）無法用 `node --test` 執行，改完至少跑 `node --check <檔案>`。
- 新的匯出名稱與簽章固定：`requestDir(req, currentRoot)`、`contextAfterRequest(focus, activeSpace, dir)`、`crumbParts(root, path)`，都在 `mods/aidea/dock.js`。
- `aidea.open` 的新欄位名稱是 `from`，有值才寫入。
- 註解只寫為什麼，不寫做了什麼，不寫變更紀錄式的註解；程式碼註解用英文，與既有程式一致。
- 不碰 `openspec/changes/dock-stays-on-project/specs/` 與 `openspec/specs/`。
- 不執行 `scripts/install.sh`（不帶 `--dry-run`），除非 Kay 在這個 Task 明確同意：安裝會讓開著的編輯器重載。
- repo 裡任何檔案與提交訊息都不得出現工作專案的名稱、路徑、程式碼；範例路徑寫 `/path/to/project`、`/p/a`、`/tmp/review.md`。
- 文件用繁體中文。

## Review Focus

1. **舊格式的要求（沒有 `from`）**：要開在目前的工作區，不能把面板帶到檔案所屬的專案。→ Task 1 的 `requestDir` 測試。
2. **焦點在沒有工作目錄的窗格、面板從沒顯示過**：開檔之後 `follow()` 不能把面板拉去空間的資料夾。→ Task 1 的 `contextAfterRequest` 加 `nextContext` 穩定性測試。
3. **等待 git 根目錄期間 `follow()` 先切換了一次**：檔案仍然要開。→ Task 3 的程式只檢查 `seen`，由 Task 4 實機確認。
4. **專案外的檔案在最近清單裡**：預覽與開啟都要讀到正確的檔案，資料夾提示要顯示 `/tmp`、`/`。→ Task 2，由 Task 4 實機確認。
5. **兄弟資料夾名稱有共同前綴（`/p/src` 與 `/p/src2`）**：不能被當成在專案底下。→ Task 1 的 `crumbParts` 測試。

---

### Task 1: `dock.js` 的三個純函式

**Spec:** 「開檔要求優先送到面板」（工作區由來源決定、開檔之後面板不被拉回、面板隱藏期間換了終端機）、「專案外的檔案」（麵包屑）。**Design:** D1、D2。

**Files:**
- Modify: `mods/aidea/dock.js`
- Test: `tests/dock.test.mjs`

**Interfaces:**
- Consumes: 既有的 `nextContext(prev, focus, activeSpace)`。
- Produces:
  - `requestDir(req, currentRoot) -> string | null`：依序取 `req.from`、`currentRoot`、`req.root`，第一個非空字串。
  - `contextAfterRequest(focus, activeSpace, dir) -> { space, dir }`：`focus` 是 `{ space, cwd } | null`，`activeSpace` 是 `{ id, folder } | null`。`space = focus?.space ?? activeSpace?.id ?? null`；`dir` 依序取 `focus?.cwd`、`dir`、`activeSpace?.folder`，第一個非空字串，都沒有是 `null`。
  - `crumbParts(root, path) -> string[]`：`root` 結尾的 `/` 先去掉（`root` 本身是 `/` 時不處理）。`path` 在 `root` 底下時回傳相對路徑各段；否則（含 `root` 是 `null`）回傳絕對路徑各段，第一段帶 `/`。

- [ ] **Step 1: 寫失敗的測試**（加在 `tests/dock.test.mjs`，匯入三個新名稱）

```js
test("requestDir prefers the source, then the panel's project, then the file's project", () => {
  assert.equal(requestDir({ from: "/p/b", root: "/p/c" }, "/p/a"), "/p/b");
  assert.equal(requestDir({ root: "/p/c" }, "/p/a"), "/p/a");
  assert.equal(requestDir({ from: "", root: "/p/c" }, null), "/p/c");
  assert.equal(requestDir({}, null), null);
});

test("contextAfterRequest uses the focused terminal, then the request, then the space", () => {
  const space = { id: "s1", folder: "/p/space" };
  assert.deepEqual(contextAfterRequest({ space: "s1", cwd: "/p/b" }, space, "/p/a"), { space: "s1", dir: "/p/b" });
  assert.deepEqual(contextAfterRequest({ space: "s1", cwd: null }, space, "/p/a"), { space: "s1", dir: "/p/a" });
  assert.deepEqual(contextAfterRequest(null, { id: "s2", folder: "/p/space" }, null), { space: "s2", dir: "/p/space" });
  assert.deepEqual(contextAfterRequest(null, null, null), { space: null, dir: null });
});

test("follow() sees no change right after a request", () => {
  const space = { id: "s1", folder: "/p/space" };
  for (const focus of [{ space: "s1", cwd: "/p/b" }, { space: "s1", cwd: null }]) {
    const c = contextAfterRequest(focus, space, "/p/a");
    assert.equal(nextContext(c, focus, space), c);
  }
});

test("crumbParts splits inside the project and keeps a leading slash outside it", () => {
  assert.deepEqual(crumbParts("/p/a", "/p/a/src/x.js"), ["src", "x.js"]);
  assert.deepEqual(crumbParts("/p/a/", "/p/a/src/x.js"), ["src", "x.js"]);
  assert.deepEqual(crumbParts("/p/a", "/tmp/review.md"), ["/tmp", "review.md"]);
  assert.deepEqual(crumbParts(null, "/tmp/review.md"), ["/tmp", "review.md"]);
  assert.deepEqual(crumbParts("/p/a", "/review.md"), ["/review.md"]);
  assert.deepEqual(crumbParts("/p/src", "/p/src2/x.js"), ["/p", "src2", "x.js"]);
});
```

- [ ] **Step 2: 執行，確認失敗**

Run: `node --test tests/dock.test.mjs`
Expected: FAIL，三個名稱沒有匯出（`SyntaxError` 或 `not a function`）。

- [ ] **Step 3: 在 `mods/aidea/dock.js` 實作三個函式**，簽章與規則照上面的 Interfaces。

- [ ] **Step 4: 執行，確認通過**

Run: 全套測試指令（Global Constraints）
Expected: 全部 PASS。

- [ ] **Step 5: Commit**

```bash
git add mods/aidea/dock.js tests/dock.test.mjs
git commit -m "feat: 面板依開檔要求來源決定專案的判斷函式"
```

---

### Task 2: 開檔要求帶來源、最近檔案接受絕對路徑

**Spec:** 「開檔要求優先送到面板」（來源）、「專案外的檔案」（從最近檔案清單再開）。**Design:** D1、D3。

**Files:**
- Modify: `mods/aidea/lib.js`（`openFile`）
- Modify: `mods/aidea/link.js`（`handleLink`）
- Modify: `mods/aidea/search.js`（`query` 的 `recent` 分支、`loadPreview`、`pick`）

**Interfaces:**
- Produces: `openFile(root, file, line, column, from)`；`from` 有值（非空字串）時寫進 `aidea.open` 的 `from` 欄位，沒有就不寫。其他欄位與行為不變。

- [ ] **Step 1: `lib.js`**：`openFile` 加第五個參數 `from`，照上面的規則寫入。

- [ ] **Step 2: `link.js`**：呼叫 `openFile` 時第五個參數傳 `source.cwd`。

- [ ] **Step 3: `search.js`**：
  - 新增方法 `pathOf(file)`：`file` 以 `/` 開頭時原樣回傳，否則回傳 `` `${this.root}/${file}` ``。`loadPreview` 讀檔與 `pick` 開檔都改用它。
  - `pick` 呼叫 `openFile` 時第五個參數傳 `this.root`。
  - `recent` 分支的 `hint`：`item` 以 `/` 開頭時一律是 `L.dirname(item)`；否則照舊（`L.dirname(item) === "/"` 時是空字串）。`files` 分支不動。

- [ ] **Step 4: 語法檢查**

Run: `node --check mods/aidea/lib.js && node --check mods/aidea/link.js && node --check mods/aidea/search.js`
Expected: 沒有輸出，結束碼 0。

- [ ] **Step 5: Commit**

```bash
git add mods/aidea/lib.js mods/aidea/link.js mods/aidea/search.js
git commit -m "feat: 開檔要求帶來源目錄，最近檔案接受專案外的絕對路徑"
```

---

### Task 3: 面板處理開檔要求、麵包屑

**Spec:** 「開檔要求優先送到面板」全部情境、「專案外的檔案」（麵包屑、最近清單）。**Design:** D1、D2、D3。

**Files:**
- Modify: `mods/aidea/editor.js`（`dock.js` 的匯入、`render` 開頭處理 `aidea.open` 的區塊、`open` 的 `pushRecent`、`renderCrumbs`）

**Interfaces:**
- Consumes: Task 1 的 `requestDir`、`contextAfterRequest`、`crumbParts`；Task 2 的 `from` 欄位。既有的 `focused()`、`spaces()`（`follow()` 已經在用）、`this.roots`、`L.gitRoot`、`switchTo`、`open`。

- [ ] **Step 1: `render` 處理 `aidea.open`**。編輯窗格（`!this.dock`）的流程完全不變；`aidea.diff` 的區塊不動。面板的順序如下（順序是重點，詳見 design D1）：

```js
this.seen = req.n;
let dir = null;
if (this.dock) {
  dir = requestDir(req, this.root);
  // Set the context before waiting, or follow() compares a stale one with the focus and drags the panel away.
  const f = focused(), space = spaces().find((s) => s.active);
  this.context = contextAfterRequest(f ? { space: f.space, cwd: f.cwd } : null, space ? { id: space.id, folder: space.folder } : null, dir);
}
cx.spawn(async (cx) => {
  await cx.sleep(1);
  if (this.dock && dir) {
    const root = this.roots.get(dir) ?? (await L.gitRoot(dir)) ?? dir;
    this.roots.set(dir, root);
    // Not this.moves: switchTo bumps it even for the same root, which would drop a request that still stands.
    if (this.seen !== req.n) return;
    this.switchTo(root, cx);
  }
  this.open(req.file, req.line, req.column, cx);
  cx.notify();
});
```

保留既有那行說明為什麼要 `cx.sleep(1)` 的註解。上面兩行註解說明的是為什麼，用詞可以改，但要保留，而且用英文（與這個檔案既有的註解一致）。

- [ ] **Step 2: `open`**：`L.pushRecent(this.root, path)` 只在 `this.root` 有值時呼叫。

- [ ] **Step 3: `renderCrumbs`**：`const parts = this.rel(tab.path).split("/")` 改成 `const parts = crumbParts(this.root, tab.path)`；後面推入類別與函式名稱的部分不變。

- [ ] **Step 4: 語法檢查與全套測試**

Run: `node --check mods/aidea/editor.js`，再跑全套測試指令。
Expected: `node --check` 沒有輸出；測試全部 PASS。

- [ ] **Step 5: Commit**

```bash
git add mods/aidea/editor.js
git commit -m "feat: 面板依要求來源切換工作區，專案外的檔案開在目前專案"
```

---

### Task 4: 文件、安裝與實機確認

**Spec:** 全部。**Design:** D1–D3。

**Files:**
- Modify: `docs/spec.md`
- Modify: `docs/internals.md`

- [ ] **Step 1: `docs/spec.md`**
  - DK-17：「切到該檔所屬專案的工作區」改成「切到要求來源的專案的工作區（終端機連結是點連結的終端機的工作目錄，搜尋彈窗是它搜尋的專案）；來源取不到時用面板目前的專案，面板也沒有專案時才用檔案所屬的專案」，標〔未驗證〕。
  - 移除 DK-18。
  - 新增 DK-25（專案外的檔案）：檔案不在面板專案底下時，開在目前的工作區，專案樹不變；麵包屑從 `/` 開始顯示完整路徑；記進目前專案的最近檔案清單，清單顯示完整資料夾，預覽與開啟都讀同一個檔案。〔未驗證〕
  - 新增 DK-26（開檔之後不被拉回）：開檔之後，焦點沒有再換到別的終端機或空間之前，面板留在來源的專案；點的是沒有焦點的終端機裡的連結時也一樣。〔未驗證〕
  - DK-22：補上「隱藏期間點連結時，面板顯示連結所在終端機的專案」。
  - PN-04：欄位補上 `from`（來源目錄，停靠面板用）。
  - UI-06：補上「專案外的檔案從 `/` 開始顯示完整路徑（見 DK-25）」。
  - LK-04：補上「要求同時帶終端機的工作目錄，停靠面板依 DK-17 用它決定工作區」。
  - SR-11：補上「也列出在該工作區開過的專案外檔案，顯示完整資料夾（見 DK-25）」。
  - 已驗證的條目，改動的部分在條目後註明尚未驗證，不整條改成未驗證。

- [ ] **Step 2: `docs/internals.md`**
  - 第 55 行附近（開檔要求的 `target`）與第 389 行附近（`aidea.open` 的欄位）補上 `from`。
  - 停靠面板一節補一段：面板處理要求的順序（`requestDir` → 同步更新 `this.context` → 查 git 根目錄 → 只檢查 `seen` → `switchTo` → `open`），以及為什麼不檢查 `moves`、為什麼要同步更新情境（照 design D1 的理由）。
  - `dock.js` 的說明（第 54 行附近）補上三個新函式。

- [ ] **Step 3: Commit**

```bash
git add docs/spec.md docs/internals.md
git commit -m "docs: 面板依開檔要求來源決定專案"
```

- [ ] **Step 4: 檢查與預演**：把 `mods/aidea` 複製到 repo 外的暫存資料夾，執行 `herdr-app check <暫存資料夾>`，預期沒有錯誤；再跑 `scripts/install.sh --dry-run`，預期列出 `mods/aidea` 裡改過的檔案、不動 `keys.json`。

- [ ] **Step 5: 停下來問 Kay 能不能安裝**（會重載開著的編輯器）。同意之後執行 `scripts/install.sh`，預期結束碼 0，`herdr-app status` 的 `errors` 是空的。

- [ ] **Step 6: 交給 Kay 實機確認**，逐項記錄結果：
  1. 在專案的終端機點 `/tmp` 底下某個檔案的連結：檔案開成分頁，專案樹不變，麵包屑從 `/tmp` 開始。再點另一個專案裡某個檔案的連結（例如用 `echo` 印出它的絕對路徑）：一樣開在目前的專案，樹不變。
  2. 面板隱藏時，在另一個專案的終端機點連結：面板顯示那個專案的工作區並開啟檔案。
  3. ⌘E：剛才的 `/tmp` 檔案出現在清單，右側顯示 `/tmp`，預覽區顯示檔案內容（不是 `No text preview`），選它之後開啟。
  4. 焦點留在 A 專案的終端機，直接點 B 專案終端機裡的連結：檔案開在 B，之後一秒內面板沒有被拉回 A。
  5. 在 pixel-hq 的複製品上重做第 1 項。切 layout 之前先問 Kay，測完切回原 layout 並刪除複製品。

- [ ] **Step 7: 把 Kay 確認過的條目改成〔已驗證〕**（註明日期與確認方式，沒試的部分照實寫），commit。

```bash
git add docs/spec.md
git commit -m "docs: dock-stays-on-project 實機確認的條目改成已驗證"
```
