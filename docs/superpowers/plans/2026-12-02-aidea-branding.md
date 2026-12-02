# aidea 名稱、圖示與面板熱鍵 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 分頁列按鈕換新圖示並顯示 `aidea`，編輯窗格標題與開檔新分頁改叫 `aidea`，⌥⌘E 開關停靠面板。

**Architecture:** 「哪些窗格要命名」是純函式 `namingPlan`，放在不匯入 Herdr 的 `mods/ide/dock.js`，用 `node --test` 測；`mods/ide/editor.js` 的 `tick()` 依它執行 `pane.rename`，判斷過的窗格 id 記在 shared 的 `ide.named`。按鈕、分頁名稱與按鍵都是單點修改。

**Tech Stack:** Herdr mod（QuickJS、`gpui-kit`、`gpui-base`）、Node `node:test`、bash 與 `jq`（安裝腳本的測試）。

**Spec:** `openspec/changes/aidea-branding/`：`specs/editor-naming/spec.md` 與 `specs/ide-panel-toggle/spec.md`（有約束力）、`design.md`（D1–D6）、`tasks.md`、`proposal.md`。

## tasks.md 分組 → Task

自審建議：等級 1（新的純函式、新的 shared 鍵、規格有 ADDED 與 MODIFIED），但 2026-12-02 已經由兩位外部審查者看過並修正，Kay 表示不必再審 — 略過。

| tasks.md | Task | 檔案 |
| --- | --- | --- |
| §1 圖檔與按鈕 | Task 1 | `mods/ide/open-ide-bright.svg`、`mods/ide/open-ide.svg`、`mods/ide/toggle.js` |
| §2 窗格標題與分頁名稱 | Task 2 | `tests/dock.test.mjs`、`mods/ide/dock.js`、`mods/ide/lib.js`、`mods/ide/editor.js` |
| §3 按鍵 | Task 3 | `keys.json`、`tests/install.test.sh` |
| §4 文件 | Task 4 | `docs/spec.md`、`docs/internals.md`、`RECIPE.md` |
| §5 安裝與確認 | Task 5 | Herdr 那邊的安裝、layout 檔、`AGENTS.local.md`；`docs/spec.md` 只改驗證標記 |

`tasks.md` 5.1 的整套測試不另列步驟（每次提交前本來就跑）；5.1 剩下的 `--dry-run` 併入 Task 5。`tasks.md` 5.3 會改 `RECIPE.md` 的節點寬度，與 §4 是同一個檔案，所以寬度在 Task 4 就先寫成 84px，Task 5 只做確認（Deviation，見 Global Constraints）。

## Global Constraints

- `openspec/changes/aidea-branding/specs/` 與 `openspec/specs/` 執行期間唯讀。實作與某個 Scenario 衝突：程式錯就修程式；規格錯就停下來問 Kay。
- 每完成一個 Task，在同一則訊息裡把 `openspec/changes/aidea-branding/tasks.md` 對應的項目打勾。
- 凡是改變 `design.md` 寫的任何事，在 ledger 記 `Deviation: <Dn> — was … → now … — why`。已知一條：`Deviation: D2 — was 「實際數字安裝後截圖決定」 → now RECIPE.md 先寫 84px，安裝後截圖確認，不合再改 — why: RECIPE.md 不能分在兩個 Task 裡改`。
- Task 5 之前不寫入 `~/.config/herdr-app/`。安裝會重載開著的編輯器，Task 5 安裝前先問 Kay。
- 測試指令：`node --test tests/dock.test.mjs tests/find.test.mjs tests/click.test.mjs tests/decl.test.mjs` 與 `bash tests/install.test.sh`。
- 新檔案要 `git add`，安裝腳本只裝 git 追蹤的檔案。
- 註解只寫為什麼。repo 內不得出現工作專案的名稱、路徑、程式碼。說明文件用繁體中文。
- `dock.js` 不匯入任何 Herdr 模組。
- 不改：mod 資料夾名稱、`ide.<指令>`、`editor.js` 的 `KEYS`、`keys.json` 的 `mod:ide`、`claim()`、節點 id `ide-panel` 與 `ide-toggle`、指令面板的 `IDE:` 前綴、`cmd-shift-e` 的綁定。
- 介面契約：
  - `dock.js` 匯出 `PANE_NAME = "aidea"` 與 `namingPlan(panes, decided) → { rename: string[], decided: string[], changed: boolean }`。
  - `lib.js` 匯出 `NAMED_KEY = "ide.named"`。
  - 窗格資料的形狀照 Herdr 的 `PaneInfo`：`{ pane: string, mod?: string, name: string | null, … }`。
  - 圖檔路徑字串是 `"mods/ide/open-ide-bright.svg"`；按鈕文字是 `"aidea"`；新分頁名稱是 `` `aidea · ${basename(root)}` ``。
  - 全域鍵：`"cmd-alt-e": "layout.toggle:ide-panel"`。

## Review Focus

1. 重載後第一次看到的窗格已經叫 `aidea`，之後使用者清掉名字：不得再命名。（Task 2 測試）
2. `decided` 裡有、但 `panes` 裡已經沒有的窗格 id：要被去掉，否則 `ide.named` 只增不減。（Task 2 測試）
3. `pane.name` 是空字串或 undefined：當成沒有名字，與 null 相同。（Task 2 測試）
4. `changed` 為假時不得呼叫 `setShared`：它會讓所有 mod 重畫，每 400ms 一次會拖慢整個視窗。沒有自動測試；請審查者靜態看 `tick()` 裡的呼叫。
5. 停靠面板形式不得執行命名；沒有專案根目錄的編輯窗格必須執行。沒有自動測試；請審查者確認呼叫點在 `claim()` 之前、不在 `!this.root` 的判斷之後。

---

### Task 1: 圖檔與按鈕

**Files:**
- Create（加入 git）: `mods/ide/open-ide-bright.svg`
- Delete（從 git）: `mods/ide/open-ide.svg`
- Modify: `mods/ide/toggle.js:20-21`

- [ ] **Step 1: 確認現況是紅的**

Run: `bash tests/install.test.sh 2>&1 | tail -1`
Expected: `4 passed, 14 failed`（被追蹤的 `open-ide.svg` 不在工作目錄）

- [ ] **Step 2: 更新 git 的追蹤狀態**

```bash
git add mods/ide/open-ide-bright.svg
git rm --cached mods/ide/open-ide.svg
```

- [ ] **Step 3: `toggle.js` 改讀 `"mods/ide/open-ide-bright.svg"`，文字子節點改成 `"aidea"`**

- [ ] **Step 4: 驗證**

Run: `node --check mods/ide/toggle.js && bash tests/install.test.sh 2>&1 | tail -1`
Expected: `18 passed, 0 failed`

- [ ] **Step 5: Commit**

```bash
git add mods/ide/toggle.js
git commit -m "feat: 分頁列按鈕換新圖示，文字改成 aidea"
```

### Task 2: 窗格標題與分頁名稱

**Files:**
- Test: `tests/dock.test.mjs`
- Modify: `mods/ide/dock.js`、`mods/ide/lib.js:6` 附近與 `:73`、`mods/ide/editor.js`（`tick()` 與一個新方法）

**Interfaces:**
- Produces: `PANE_NAME`、`namingPlan(panes, decided)`（`dock.js`）；`NAMED_KEY`（`lib.js`）

- [ ] **Step 1: 寫失敗的測試**（加在 `tests/dock.test.mjs`，import 補上 `PANE_NAME, namingPlan`）

```js
const ide = (pane, name = null) => ({ pane, mod: "ide", name });

test("PANE_NAME 是 aidea", () => assert.equal(PANE_NAME, "aidea"));

test("namingPlan: 沒有名字的新編輯窗格要命名", () => {
  assert.deepEqual(namingPlan([ide("p1")], []), { rename: ["p1"], decided: ["p1"], changed: true });
});

test("namingPlan: 出現時已經有名字的不命名，但記成判斷過", () => {
  assert.deepEqual(namingPlan([ide("p1", "custom"), ide("p2", "aidea")], []), { rename: [], decided: ["p1", "p2"], changed: true });
});

test("namingPlan: 判斷過的窗格名字被清掉也不再命名", () => {
  assert.deepEqual(namingPlan([ide("p1"), ide("p2")], ["p1", "p2"]), { rename: [], decided: ["p1", "p2"], changed: false });
});

test("namingPlan: 空字串與 undefined 當成沒有名字", () => {
  assert.deepEqual(namingPlan([ide("p1", ""), { pane: "p2", mod: "ide" }], []).rename, ["p1", "p2"]);
});

test("namingPlan: 只看 ide 窗格", () => {
  const panes = [{ pane: "t1", terminal: "t1", name: null }, { pane: "m1", mod: "files", name: null }, ide("p1")];
  assert.deepEqual(namingPlan(panes, []), { rename: ["p1"], decided: ["p1"], changed: true });
});

test("namingPlan: 關掉的窗格從 decided 去掉", () => {
  assert.deepEqual(namingPlan([ide("p2", "aidea")], ["p1", "p2"]), { rename: [], decided: ["p2"], changed: true });
});

test("namingPlan: 沒有任何 ide 窗格、紀錄也是空的時不算改變", () => {
  assert.deepEqual(namingPlan([], []), { rename: [], decided: [], changed: false });
});

test("namingPlan: 參數缺漏時當成空的", () => {
  assert.deepEqual(namingPlan(undefined, undefined), { rename: [], decided: [], changed: false });
  assert.deepEqual(namingPlan([ide("p1")], null), { rename: ["p1"], decided: ["p1"], changed: true });
});
```

- [ ] **Step 2: 確認失敗**

Run: `node --test tests/dock.test.mjs 2>&1 | tail -12`
Expected: 失敗，原因是 `dock.js` 沒有匯出 `namingPlan`

- [ ] **Step 3: 在 `mods/ide/dock.js` 實作 `PANE_NAME` 與 `namingPlan(panes, decided)`**

`decided` 的順序照 `panes` 裡 `ide` 窗格出現的順序。`changed` 比的是內容（長度與每個位置的 id），不是陣列的身分。

- [ ] **Step 4: 確認通過**

Run: `node --test tests/dock.test.mjs 2>&1 | grep -E '^ℹ (pass|fail)'`
Expected: `pass 29`、`fail 0`

- [ ] **Step 5: `mods/ide/lib.js` 加 `export const NAMED_KEY = "ide.named";`（放在 `PANES_KEY` 旁邊），第 73 行的分頁名稱改成 `` `aidea · ${basename(root)}` ``**

- [ ] **Step 6: `mods/ide/editor.js` 加方法 `nameTitles()`，並在 `tick()` 裡呼叫**

`tick()` 的第一行改成：停靠面板走 `this.follow(cx)`；否則先 `this.nameTitles()` 再 `this.claim()`。`nameTitles()`：`namingPlan(panes(), shared(L.NAMED_KEY))`，對 `rename` 的每個 id 執行 `run("pane.rename", { pane, name: PANE_NAME })`，`changed` 為真才 `setShared(L.NAMED_KEY, plan.decided)`。方法上方留一行註解說明為什麼不靠 `claim()`（沒有專案根目錄的窗格不會被認領）。

- [ ] **Step 7: 驗證**

Run: `node --check mods/ide/editor.js && node --check mods/ide/lib.js && node --test tests/dock.test.mjs tests/find.test.mjs tests/click.test.mjs tests/decl.test.mjs 2>&1 | grep -E '^ℹ (pass|fail)'`
Expected: `pass 71`、`fail 0`

- [ ] **Step 8: Commit**

```bash
git add tests/dock.test.mjs mods/ide/dock.js mods/ide/lib.js mods/ide/editor.js
git commit -m "feat: 編輯窗格標題與開檔新分頁改叫 aidea"
```

### Task 3: 全域鍵 ⌥⌘E

**Files:**
- Modify: `keys.json`（`global`）、`tests/install.test.sh:203`

- [ ] **Step 1: `tests/install.test.sh` 的 `check "5 global keys" key_is '.global | length' 5` 改成 `check "6 global keys" key_is '.global | length' 6`**

- [ ] **Step 2: 確認失敗**

Run: `bash tests/install.test.sh 2>&1 | grep -E 'FAIL|passed'`
Expected: `FAIL no_sections`，`17 passed, 1 failed`

- [ ] **Step 3: `keys.json` 的 `global` 在 `cmd-shift-e` 之後加 `"cmd-alt-e": "layout.toggle:ide-panel"`**

- [ ] **Step 4: 確認通過**

Run: `jq -e '.global."cmd-alt-e" == "layout.toggle:ide-panel"' keys.json && bash tests/install.test.sh 2>&1 | tail -1`
Expected: `true`、`18 passed, 0 failed`

- [ ] **Step 5: Commit**

```bash
git add keys.json tests/install.test.sh
git commit -m "feat: ⌥⌘E 開關停靠面板"
```

### Task 4: 文件

**Files:**
- Modify: `docs/spec.md`、`docs/internals.md`、`RECIPE.md`

- [ ] **Step 1: `docs/spec.md`**

- DK-01：圖檔 `mods/ide/open-ide-bright.svg`，文字 `aidea`，改標〔未驗證〕。
- PN-09：名稱 `aidea · <根目錄名稱>`。
- KY-01：6 個鍵，表格在 ⇧⌘E 下面加一列「⌥⌘E｜顯示或隱藏停靠面板，與點分頁列按鈕相同」。
- KI-15：「分頁列的 `ide` 按鈕區塊」改成 `aidea`。
- PN 章新增三條（接在 PN 章現有最大編號之後），都標〔未驗證〕：編輯窗格出現後 400ms 內被命名為 `aidea`，有沒有專案根目錄都一樣；出現時已經有名字的不動；每個窗格只命名一次，之後改名或清掉名字不會被改回去，停靠面板不替窗格命名。
- DK 章新增兩條（接在 DK 章現有最大編號之後），都標〔未驗證〕：⌥⌘E 切換面板，焦點在終端機、編輯窗格、停靠面板都有效；目前的 layout 沒有 `ide-panel` 節點時按 ⌥⌘E 不改變 layout、不開窗格，Herdr 可能顯示找不到節點的通知。

- [ ] **Step 2: `docs/internals.md`**

- 「窗格登記」一節之後加一小節「窗格標題」：`namingPlan`、`ide.named`、為什麼不靠 `claim()`、為什麼記在 shared 而不是每個編輯器的旗標、`changed` 才寫回的理由、Herdr 重啟後可能再命名一次的例外。
- 「6. keys.json」的 `global` 一行加上 `cmd-alt-e` → `layout.toggle:ide-panel`，並寫明沒有面板節點時 Herdr 會回報找不到節點。
- 「1. 檔案結構」若列出 `open-ide.svg`，改成新檔名。

- [ ] **Step 3: `RECIPE.md`**

- 停靠面板一節：按鈕叫 `aidea`；`ide-toggle` 節點的 `"px": 70` 改成 `84`。
- 全域鍵那一段加上 cmd-alt-e 顯示或隱藏停靠面板。
- 「沒有就開一個名為 `IDE · <資料夾>` 的新分頁」改成 `aidea · <資料夾>`；補一句編輯窗格的標題會被命名為 `aidea`。
- 「用什麼做的」：app 指令加 `pane.rename`；shared 狀態加 `ide.named`（已判斷過要不要命名的窗格 id）；`global` 五個鍵改成六個；圖檔改成 `mods/ide/open-ide-bright.svg`。

- [ ] **Step 4: 驗證**

Run: `grep -n 'open-ide\.svg\|IDE · \|五個鍵\|5 個鍵\|"px": 70' docs/spec.md docs/internals.md RECIPE.md; openspec validate aidea-branding --strict`
Expected: grep 沒有輸出；`Change 'aidea-branding' is valid`

- [ ] **Step 5: Commit**

```bash
git add docs/spec.md docs/internals.md RECIPE.md
git commit -m "docs: aidea 名稱、圖示與 ⌥⌘E 的規格、內部說明與使用說明"
```

### Task 5: 安裝與確認

**Files:**
- Herdr 那邊：`scripts/install.sh` 寫入的檔案與 `keys.json`；`layouts/herdr-skillshare.json` 的 `ide-toggle` 節點寬度；`AGENTS.local.md`
- Modify: `docs/spec.md`（只改驗證標記與 ⌥⌘E 在沒有面板時的實際表現）

- [ ] **Step 1: `scripts/install.sh --dry-run`**

Expected: 清單裡有 `mods/ide/open-ide-bright.svg`，有一行移除 `mods/ide/open-ide.svg`，有 `keys`；結束碼 0。結束碼 2 就停下來看 Herdr 那邊改了什麼。

- [ ] **Step 2: 問 Kay 能不能安裝（會重載開著的編輯器）。同意後 `scripts/install.sh`，`herdr-app status` 的 `errors` 是空的**

- [ ] **Step 3: 按鈕寬度**

把 `~/.config/herdr-app/layouts/herdr-skillshare.json` 備份到 repo 外，`ide-toggle` 節點的 `size.px` 由 70 改成 84（只改這個數字），在 `~/.config/herdr-app/AGENTS.local.md` 記一筆。`herdr-app shot` 截圖確認圖示與 `aidea` 完整顯示、沒有貼到左邊的分頁；不合就調整數字並同步 `RECIPE.md`（另外提交）。截圖看完刪掉。

- [ ] **Step 4: 窗格標題**（照 `tasks.md` 5.4、5.5）

臨時窗格依序確認：等 1 秒後標題是 `aidea`；`pane.rename` 改成別的名字，等 1 秒以上不變；`pane.rename` 清成空字串，等 1 秒以上標題是 `ide`、沒有變回 `aidea`。再把焦點放在這個編輯窗格上分割出第二個（`No project folder`），確認它的標題也是 `aidea`。測完關掉兩個窗格、把焦點還給 Kay、刪掉截圖。

- [ ] **Step 5: `herdr-app do layout.toggle '{"id":"ide-panel"}'` 開關一次面板，還原成原本的顯示狀態**

- [ ] **Step 6: 把 `tasks.md` 5.7 的手動清單交給 Kay**

- [ ] **Step 7: 依 Kay 的回報修正；確認過的條目改〔已驗證〕，把沒有面板時按 ⌥⌘E 的實際表現寫進對應條目；提交**
