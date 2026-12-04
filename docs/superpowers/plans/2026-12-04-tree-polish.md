# 專案樹的三個小改進 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 刪除成功後顯示訊息；選單上 Delete… 和 Rename… 之間加分隔線；修正資料夾重讀時清單相同就不清理消失的子資料夾。

**Architecture:** 三個互不相干的小改動，各在一個檔案裡：`tree.js` 的 `menuItems` 分組、`treemenu.js` 的 `perform` 成功路徑、`editor.js` 的 `loadDir`。

**Tech Stack:** Herdr mod、`node --test`。

**Spec:** `openspec/changes/tree-polish/`（`proposal.md`、`design.md`、`specs/tree-context-menu/spec.md`、`specs/project-tree-refresh/spec.md`、`tasks.md`）。`specs/` 在執行期間唯讀；實作與情境衝突時停下來問 Kay。

## tasks.md 對應

| Task | tasks.md 項目 | 檔案 |
| --- | --- | --- |
| 1 選單分組 | 1.1 | `mods/aidea/tree.js`、`tests/tree.test.mjs` |
| 2 刪除成功的訊息 | 2.1 | `mods/aidea/treemenu.js` |
| 3 清單相同時仍然清理 | 3.1 | `mods/aidea/editor.js` |
| 4 文件 | 4.1–4.3 | `docs/spec.md`、`docs/internals.md`、`RECIPE.md` |
| 5 安裝與確認 | 5.1–5.3 | 無 |

`tasks.md` 5.1 的「`node --test` 全部通過」不成為步驟，收尾時依 finishing 的結果打勾。

## Global Constraints

- 測試指令：`node --test tests/dock.test.mjs tests/find.test.mjs tests/click.test.mjs tests/decl.test.mjs tests/setup.test.mjs tests/tree.test.mjs tests/fsops.test.mjs`，提交前全部要過。不要設 `AIDEA_TEST_TRASH`，不執行 `/usr/bin/trash`。
- `tree.js` 不得匯入任何模組。
- 不執行 `scripts/install.sh`（Task 5 除外），不碰 `~/.config/herdr-app`。
- repo 的任何檔案與提交訊息都不能出現工作專案的名稱、路徑、程式碼。範例路徑一律 `/path/to/project`。
- 註解只寫為什麼；不寫變更紀錄式的註解。介面文字用英文，文件用繁體中文。
- 不編輯 `openspec/changes/tree-polish/specs/` 與 `openspec/specs/`。
- 新的介面文字只有一則（原文照用）：`Moved <名稱> to the Trash`，`<名稱>` 是被刪項目的檔名（路徑最後一段）。
- 除了這三項，其他行為不得改變：其餘十個選單項目、四種既有的檔案操作、刪除的確認流程、專案樹的監看與重讀。

## Review Focus

1. 根目錄的選單（空白處）沒有 Rename… 與 Delete…，也不能因為分組改變而多出一條結尾的分隔線。→ Task 1 測試。
2. 刪除被未存檔修改擋下、或 `trash` 失敗時，不能顯示成功的訊息。→ Task 2 的位置；Task 5 手動確認。
3. `ls` 逾時而資料夾原本有內容：保留原內容、不清理、不重畫（既有行為）不能被 Task 3 改掉。→ Task 3 的規則。
4. 清單相同而且沒有東西要清時，不重畫（每一輪十幾個資料夾，不能每個都重畫）。→ Task 3 的規則。
5. `perform` 在檔案操作後等待 `loadDir`：`loadDir` 的 promise 在每一條路徑上都要完成，`loading` 都要清掉。→ Task 3 的規則。

---

### Task 1: 選單分組（`tree.js`）

滿足 spec：`tree-context-menu`「選單項目依對象而定」（Delete… 自己一組）。依 design D1。

**Files:**
- Modify: `mods/aidea/tree.js`
- Test: `tests/tree.test.mjs`

**Interfaces:**
- Produces: `menuItems(target, clip)` 的分組改變，簽名不變。沒有其他模組需要跟著改。

- [ ] **Step 1: 改測試（先看它失敗）**

既有斷言裡結尾是 `| rename delete` 的都改成 `| rename | delete`。加上：

```js
assert.equal(ids(menuItems(file("src/Foo.php"), null)), "newFile newDir | cut copy copyPath copyRelPath | usages findInFiles | rename | delete");
assert.equal(ids(menuItems(dir("src"), { path: "a.js", dir: false, cut: true })), "newFile newDir | cut copy copyPath copyRelPath paste | findInFiles | rename | delete");
assert.equal(ids(menuItems(ROOT, null)), "newFile newDir | copyPath copyRelPath | findInFiles");
const fileMenu = menuItems(file("a.js"), null);
assert.deepEqual(fileMenu[fileMenu.length - 1], { id: "delete", label: "Delete…" });
assert.deepEqual(fileMenu[fileMenu.length - 2], { separator: true });
assert.equal(menuSize(fileMenu).height, 8 + 10 * 24 + 4 * 9);   // a.js：usages 有，十個項目、四條分隔線
```

- [ ] **Step 2:** `node --test tests/tree.test.mjs`，預期 FAIL。
- [ ] **Step 3:** `menuItems` 的組：最後一組 `["rename", "delete"]` 拆成 `["rename"]` 與 `["delete"]` 兩組（根目錄兩組都沒有）。
- [ ] **Step 4:** `node --test tests/tree.test.mjs`，預期 PASS。
- [ ] **Step 5:** 提交

```bash
git add mods/aidea/tree.js tests/tree.test.mjs
git commit -m "feat: 選單的 Delete… 自成一組，和 Rename… 分開"
```

---

### Task 2: 刪除成功的訊息（`treemenu.js`）

滿足 spec：`tree-context-menu`「刪除成功後顯示訊息」。依 design D2。

**Files:**
- Modify: `mods/aidea/treemenu.js`

- [ ] **Step 1:** 在 `perform` 的成功路徑、`return true` 之前（`view.persist(ws)` 之後）加：

```js
if (plan.kind === "trash") view.say(`Moved ${L.basename(plan.from)} to the Trash`);
```

失敗的路徑（`!result.ok`）與 `runDelete` 裡被 `deleteBlocker` 擋下的路徑都不經過這裡，不用另外處理。其他四種操作不加訊息。

- [ ] **Step 2:** `node --check mods/aidea/treemenu.js`，預期無輸出。`grep -c "to the Trash" mods/aidea/treemenu.js` 預期 `2`（彈窗的說明文字一處、這則訊息一處）。
- [ ] **Step 3:** 提交

```bash
git add mods/aidea/treemenu.js
git commit -m "feat: 刪除成功後在狀態列顯示訊息"
```

---

### Task 3: 清單相同時仍然清理（`editor.js`）

滿足 spec：`project-tree-refresh`「清掉已經不存在的資料夾」（內容相同時也清理）。依 design D3。

**Files:**
- Modify: `mods/aidea/editor.js`（只動 `loadDir`）

- [ ] **Step 1:** `loadDir` 裡序號檢查與「`r === null` 而且已有內容就保留」之後的部分改成：

```js
const ok = r !== null && r.code === 0;
// Every round re-reads every visible folder; an unchanged listing is not rewritten, and the tree is
// repainted only when something actually changed, so a round does not redraw while the user types.
const same = ok && sameRows(tree.entries.get(dir), rows);
if (!same) tree.entries.set(dir, rows);
let pruned = false;
if (ok) {
  const names = rows.filter((e) => e.dir).map((e) => e.name);
  for (const gone of goneDirs(dir, names, tree.expanded, tree.entries.keys())) {
    tree.expanded.delete(gone);
    tree.entries.delete(gone);
    pruned = true;
  }
}
tree.loading.delete(dir);
if (!same || pruned) cx.notify();
```

不變的部分：序號過期直接返回；`r === null` 而且資料夾已有內容時清掉 `loading` 就返回（不寫入、不清理、不重畫）；`r === null` 而且沒有內容、或結束碼不是 0 時寫入空清單、不清理、重畫；promise 在 `finally` 裡完成。原本說明「相同就不重畫」的註解換成上面這一則。

- [ ] **Step 2:** `node --check mods/aidea/editor.js`，預期無輸出。
- [ ] **Step 3:** 提交

```bash
git add mods/aidea/editor.js
git commit -m "fix: 資料夾重讀時清單相同也清掉已經不存在的子資料夾"
```

---

### Task 4: 文件

**Files:**
- Modify: `docs/spec.md`、`docs/internals.md`、`RECIPE.md`

- [ ] **Step 1: `docs/spec.md`**：UI-27 開頭的分組說明改成五組（新增；剪貼與路徑；搜尋；改名；刪除），表格下方或說明文字寫明 Delete… 自己一組、排在最後；選單高度的數字如果有寫要跟著對。刪除成功的訊息：在描述刪除結果的條目（UI-41 或最接近的一條）加一句 `Moved <名稱> to the Trash`，並註明這一句還沒驗證（不要動整條的驗證標記）。UI-46 補上「重新讀取到的內容和原本相同時也照樣清理，只是不重畫」，同樣註明這一句還沒驗證。
- [ ] **Step 2: `docs/internals.md`**：`loadDir` 三種結果的說明改成：成功時一律清理；清單相同時不寫入；有寫入或有清掉東西才重畫，並說明為什麼（讀取失敗時記下空清單而且不清理，之後成功讀到空的內容如果因為相同而跳過，底下的展開狀態就永遠清不掉）。刪除的流程加上成功訊息與它為什麼只加在刪除。選單分組的說明更新。
- [ ] **Step 3: `RECIPE.md`**：選單的說明反映 Delete… 自成一組；刪除的說明加上成功後狀態列的訊息。
- [ ] **Step 4:** 檢查並提交

Run: `grep -rn -E "/Users/|coding/" docs/spec.md docs/internals.md RECIPE.md | grep -v "/path/to/project" | grep -v "~/.config/herdr-app"`
Expected: 沒有新增的工作專案路徑（與 `git diff` 對照）

```bash
git add docs/spec.md docs/internals.md RECIPE.md
git commit -m "docs: 選單分組、刪除成功的訊息與重讀清理的說明"
```

---

### Task 5: 安裝與確認

由主控者與 Kay 一起做。對暫存副本跑 `herdr-app check`；`scripts/install.sh --dry-run`；問過 Kay 後安裝；`herdr-app status` 無錯誤；把 `tasks.md` 5.2 的清單給 Kay；確認過的條目改成已驗證並提交。
