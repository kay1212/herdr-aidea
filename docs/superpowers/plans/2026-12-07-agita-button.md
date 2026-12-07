# agita-button Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** `aidea` 按鈕換上 `aidea.svg`；分頁列加一顆切換底部 git 面板的 `agita` 按鈕，`aidea: Add to This Layout` 會加它；git 面板對使用者改名 agita。

**Architecture:** 放置判斷全在不匯入 Herdr 的 `setup.js`（先寫測試）；按鈕沿用 `toggle.js` 的 `ToggleView`，依 `props.role` 取兩種設定；改名只動使用者看得到的文字與文件，節點 id、role、檔名不動。

**Tech Stack:** Herdr mod（JavaScript）、`node --test`。

**Spec:** `openspec/changes/agita-button/`（`proposal.md`、`design.md` 的 D1–D7、`specs/aidea-panel-toggle/spec.md`、`specs/git-panel/spec.md`、`specs/layout-setup/spec.md`、`tasks.md`）。`specs/` 在執行期間唯讀；實作與情境衝突時停下來問 Kay。

自審建議：等級 1（新節點、新放置判斷、ADDED／MODIFIED 規格）— Kay 已送外部審查一輪並修完，指示直接開始，不另跑自審。

## tasks.md 對應

| Task | tasks.md 項目 | 檔案 |
| --- | --- | --- |
| 1 放置規則 | 1.1–1.3 | `mods/aidea/setup.js`、`tests/setup.test.mjs` |
| 2 按鈕與改名 | 2.1–2.4 | `mods/aidea/toggle.js`、`main.js`、`gitview.js`、`setupview.js`、`mod.json`、`aidea.svg`、`agita.svg`、`open-aidea.svg`（刪除） |
| 3 文件 | 3.1–3.4 | `RECIPE.md`、`docs/spec.md`、`docs/internals.md`、`AGENTS.md` |
| 4 安裝與實機確認 | 4.1–4.7 | 控制者與 Kay 進行；`docs/spec.md` 只改驗證標記，在 Task 3 完成之後；開始前停下來問 Kay |

## Global Constraints

- 測試指令：`node --test tests/dock.test.mjs tests/find.test.mjs tests/click.test.mjs tests/decl.test.mjs tests/setup.test.mjs tests/tree.test.mjs tests/fsops.test.mjs tests/git.test.mjs tests/gitflow.test.mjs tests/gitscript.test.mjs` 與 `bash tests/install.test.sh`，提交前全部要過。
- `setup.js` 不得匯入任何模組。
- 新節點（原文照用）：`{ id: "agita-toggle", type: "block", size: { px: 84 }, content: { mod: "aidea", props: { role: "git-toggle" } } }`。
- `planSetup` 結果：`added` 與 `missing` 新增欄位 `gitButton`。`added` 的鍵依序為 `button, gitButton, panel, git, gitSplit, links`；`missing` 為 `button, gitButton, panel, git`（測試用 `deepEqual`，順序不影響結果，但所有回傳路徑都要有這個鍵）。
- 不改的名稱：`aidea-toggle`、`aidea-panel`、`aidea-git-panel`、`aidea-git-split`、`aidea-tabs-row`、`role: "toggle"`、`role: "git"`、`GitView`、`git*.js` 檔名、`git-script`、`keys.json` 的 ⌥⌘G、命令 `aidea: Add to This Layout`、程式註解。
- 使用者看得到的文字（原文照用）：
  - 命令面板：`agita: Toggle Git Panel`（`words` 加上 `agita`）
  - 面板標題：`agita`
  - 按鈕：`aidea.svg` + `aidea`；`agita.svg` + `agita`；元素 id `aidea-toggle-button`、`agita-toggle-button`
  - `gaps`：`No place for the aidea button: use ⌥⌘E.`、`No place for the agita button: use ⌥⌘G.`、`No place for agita.`（依序，空白分隔）
  - 只補容器的通知標題：`agita can now be resized in <where>`
- 不執行 `scripts/install.sh`（Task 4 除外），不碰 `~/.config/herdr-app`，不送 `herdr-app do …`。`herdr-app check` 只對暫存副本跑。
- repo 的任何檔案與提交訊息都不能出現工作專案的名稱、路徑、程式碼。
- 註解只寫為什麼；不寫變更紀錄式的註解。文件用繁體中文。
- 不編輯 `openspec/changes/agita-button/specs/` 與 `openspec/specs/`。

## Review Focus

1. 同一次加兩顆按鈕時 agita 必須在 aidea 右邊、同一個 `row`；錨點若沿用放 aidea 之前找到的 `tabs`，在 `pixel-hq`／`main` 的形狀上會排成 `tabs, agita, aidea`。→ Task 1 的測試。
2. 右側面板放不進去（整批不加）時 `missing.gitButton` 必須是假，通知不能多一句。→ Task 1 的測試。
3. git 面板沒有地方放時不加 agita 按鈕，也不報缺。→ Task 1 的測試。
4. 已經有兩顆按鈕的 layout 重複執行不寫入。→ Task 1 的測試。
5. 面板標題改名不能影響 `git-script` 的 `header` 快照（它讀的是 `headerText()`）。→ Task 2 跑 `tests/gitscript.test.mjs`。

---

### Task 1: 放置規則（`setup.js`）

**Files:**
- Modify: `mods/aidea/setup.js`（節點區、`planSetup`、`landed`）
- Test: `tests/setup.test.mjs`

**Interfaces:**
- Produces: `planSetup(tree)` 回傳的 `added.gitButton: boolean`、`missing.gitButton: boolean`；`complete` 多要求 `agita-toggle`；`landed(tree, added)` 在 `added.gitButton` 為真時要求樹裡有 `agita-toggle`。Task 2 的 `setupview.js` 讀 `missing.gitButton`。

- [ ] **Step 1: 更新現有測試的斷言**

現有案例對 `added`、`missing` 用 `deepEqual`，全部補上 `gitButton`；會因為多了 agita 按鈕而改變的 `ids(...)` 斷言照新規則更新（例如 `rows()` 的 `tabs-row` 變成 `["tabs", "aidea-toggle", "agita-toggle", "other"]`）。「加進去的節點內容與 RECIPE.md 相同」加上 `agita-toggle` 的斷言（內容見 Global Constraints）。「四項都已存在」改成五項（樹裡要有 `agita-toggle` 才是 `complete`、沒有變動）。

- [ ] **Step 2: 寫新測試（design D4）**

沿用檔案裡已有的 `main`、`pixel-hq`、`terminals`、`win98`、`herdr-skillshare` 形狀建構函式（沒有的就照 `~/.config/herdr-app/layouts/` 的結構新增，唯讀參考）：

- `pixel-hq`、`main`、`terminals` 的形狀：`aidea-tabs-row` 的子節點依序是 `["tabs", "aidea-toggle", "agita-toggle"]`，`resizable: false`；`added.gitButton === true`。
- `win98` 的形狀（沒有 `tabs`）：樹裡沒有 `agita-toggle`，`missing.gitButton === true`，`missing.button === true`。
- `herdr-skillshare` 的形狀（`tabs-row` 是 `tabs, aidea-toggle, skillshare-toggle`，已有面板、git 面板與連結）：只加 agita，`tabs-row` 子節點是 `["tabs", "aidea-toggle", "agita-toggle", "skillshare-toggle"]`，`added` 只有 `gitButton` 為真，`skillshare-toggle` 節點不變。
- 沒有任何 `column`（git 面板放不進去）：`agita-toggle` 不在樹裡，`added.gitButton === false`，`missing.gitButton === false`，`missing.git === true`。
- 沒有工作區（右側面板放不進去）：`missing.gitButton === false`，`changed === false`。
- 已有 `aidea-toggle` 但它的上一層是 `column`：agita 與 `aidea-toggle` 被包進新的 `row`，順序 `aidea-toggle, agita-toggle`。
- 補容器（舊版 git 面板不能拖）與補 agita 同時發生：`added.gitSplit` 與 `added.gitButton` 都為真，其他為假。
- 五項都在、git 面板可拖：重複執行 `changed === false`、`complete === true`。
- `landed`：`added.gitButton` 為真而樹裡沒有 `agita-toggle` 時為 `false`，有時為 `true`。
- 不是物件的輸入：`missing.gitButton === false`、`added.gitButton === false`。

- [ ] **Step 3: 跑測試確認新案例失敗**

Run: `node --test tests/setup.test.mjs`
Expected: 新案例與更新過的斷言失敗（缺 `gitButton`、沒有 `agita-toggle`）。

- [ ] **Step 4: 實作**

在 `setup.js`：
- 節點區加 `const gitButton = () => (...)`（內容見 Global Constraints），並把「Keep these three in step」的註解改成四個。
- `planSetup`：`hasGitButton = has(tree, "agita-toggle")`；`missing.gitButton` 依 design D4：要加的前提是 `!hasGitButton && (hasGit || (!missing.panel && !missing.git))`，放得下的判斷是「`aidea` 按鈕這次會加」或「現有 `aidea-toggle` 可放（`placeable`）」或「沒有 `aidea-toggle` 而 `tabs` 可放」。`added.gitButton` 在 `missing.panel` 時為假。
- 放置：在放完 `aidea` 按鈕之後才找錨點 `locate(tree, n => n.id === "aidea-toggle") ?? locate(tree, n => n.id === "tabs")`，用 `putBeside(錨點, gitButton(), { id: "aidea-tabs-row", fixed: true }, taken)`。
- `none` 與非物件輸入的回傳都帶 `gitButton: false`；`changed`、`complete`、`landed` 算進 agita。

- [ ] **Step 5: 跑全部測試**

Run: Global Constraints 的測試指令
Expected: 全部通過。

- [ ] **Step 6: Commit**

```bash
git add mods/aidea/setup.js tests/setup.test.mjs
git commit -m "feat: Add to This Layout 加入 agita 按鈕"
```

### Task 2: 按鈕、圖檔與改名

**Files:**
- Modify: `mods/aidea/toggle.js`、`mods/aidea/main.js`、`mods/aidea/gitview.js`（面板標題那一行，現為 `div().font_semibold().child("Git")`）、`mods/aidea/setupview.js`（`gaps`、補救標題）、`mods/aidea/mod.json`
- Add: `mods/aidea/aidea.svg`、`mods/aidea/agita.svg`（已在工作目錄，未追蹤；內容不改）
- Delete: `mods/aidea/open-aidea.svg`（工作目錄已刪，用 `git rm` 記錄）

**Interfaces:**
- Consumes: Task 1 的 `missing.gitButton`。

- [ ] **Step 1: `toggle.js`**

`ToggleView` 依 `props().role` 取設定（design D2 的表）：`toggle` → `aidea-toggle-button`、`mods/aidea/aidea.svg`、`aidea`、`PANEL_ID`；`git-toggle` → `agita-toggle-button`、`mods/aidea/agita.svg`、`agita`、`"aidea-git-panel"`。外觀與點擊邏輯不變，只是把寫死的值換成設定；`panelState(layout(), id)` 已支援第二個參數。`props` 從 `"herdr"` 匯入（`init` 的第一個參數在這版 Herdr 是 `undefined`）。

- [ ] **Step 2: `main.js`**

`p.role === "toggle" || p.role === "git-toggle"` 都交給 `ToggleView`。

- [ ] **Step 3: 改名與通知**

- `gitview.js` 面板標題 `Git` → `agita`。
- `mod.json`：`aidea: Toggle Git Panel` → `agita: Toggle Git Panel`，`words` 前面加 `agita `。
- `setupview.js` 的 `gaps` 依序輸出 Global Constraints 的三句（`missing.button`、`missing.gitButton`、`missing.git`）；補救標題改成 `agita can now be resized in ${where}`。「只補了容器」的判斷不變（`gitSplit` 以外沒有新增項目；`gitButton` 算新增項目）。

- [ ] **Step 4: 圖檔**

```bash
git add mods/aidea/aidea.svg mods/aidea/agita.svg
git rm --cached mods/aidea/open-aidea.svg
```

- [ ] **Step 5: 檢查**

Run: `node --check mods/aidea/toggle.js mods/aidea/main.js mods/aidea/gitview.js mods/aidea/setupview.js`、`jq . mods/aidea/mod.json >/dev/null`、Global Constraints 的測試指令，以及對副本跑 check：
```bash
tmp=$(mktemp -d) && cp -R mods/aidea "$tmp/aidea" && herdr-app check "$tmp/aidea"; rm -rf "$tmp"
```
Expected: 都沒有錯誤；`grep -rn "open-aidea" mods tests scripts` 沒有結果。

- [ ] **Step 6: Commit**

```bash
git add mods/aidea/toggle.js mods/aidea/main.js mods/aidea/gitview.js mods/aidea/setupview.js mods/aidea/mod.json
git commit -m "feat: agita 按鈕、aidea 新圖示、git 面板改名 agita"
```

### Task 3: 文件

**Files:**
- Modify: `RECIPE.md`、`docs/spec.md`、`docs/internals.md`、`AGENTS.md`

- [ ] **Step 1: `RECIPE.md`**

節點清單加 `agita-toggle`（與 Global Constraints 的節點相同）與手動放置步驟（放在 `aidea-toggle` 右邊）；圖檔清單改成 `aidea.svg`、`agita.svg`；命令面板項目名稱；`role: "git-toggle"`；指這個功能的「git 面板」改成 agita（第一次出現寫「agita（底部 git 面板）」），指 git 本身的不改。

- [ ] **Step 2: `docs/spec.md`**

- DK-01 改圖檔為 `mods/aidea/aidea.svg`，標記退回〔未驗證〕。
- GP 章：新增 agita 按鈕條目（〔未驗證〕，內容照 `specs/git-panel/spec.md` 的「分頁列的 agita 按鈕」）；命令面板名稱與面板標題 `agita`。
- KY-04 改 `agita: Toggle Git Panel`。
- KI-15 補一句：agita 按鈕區塊有同樣的限制。
- LS 章：開頭「共四項」改五項並列出 `agita-toggle`；LS-01、LS-05、LS-07、LS-12、LS-13 等有變的條目照 `specs/layout-setup/spec.md` 改寫，改過的部分退回〔未驗證〕並寫明以前驗證的是哪個版本；通知原文照 Global Constraints。
- 其餘指這個功能的「git 面板」改用 agita。

- [ ] **Step 3: `docs/internals.md`**

`ToggleView` 的兩種設定、agita 按鈕的放置規則（錨點、放完 aidea 才找、git 面板放不進就不加）；用詞改 agita。

- [ ] **Step 4: `AGENTS.md`**

「改按鈕或面板的節點內容」那條改成四個節點（加 agita 按鈕）加容器；用詞改 agita。

- [ ] **Step 5: 檢查與 Commit**

Run: `grep -n "open-aidea\|aidea: Toggle Git Panel\|No place for the button\|No place for the git panel\|aidea git panel can now" RECIPE.md docs/spec.md docs/internals.md AGENTS.md`
Expected: 沒有結果（若有，確認是描述歷史版本的文字）。

```bash
git add RECIPE.md docs/spec.md docs/internals.md AGENTS.md
git commit -m "docs: agita 按鈕與改名"
```

### Task 4: 安裝與實機確認（控制者與 Kay；開始前停下來問 Kay）

- [ ] **Step 1:** `scripts/install.sh --dry-run` 給 Kay 看，Kay 存檔後安裝。
- [ ] **Step 2:** 複製 `pixel-hq`（`layout.clone`）並執行 `aidea: Add to This Layout`；讀 layout 確認節點結構；截圖（存 repo 外）確認兩顆按鈕的圖示與文字都完整。
- [ ] **Step 3:** Kay 點 agita 按鈕開關面板，按 ⌥⌘G 看按鈕外觀跟著變，命令面板搜 `agita`。
- [ ] **Step 4:** 切回 `herdr-skillshare`，刪掉複製品與它的 `.state` 檔。
- [ ] **Step 5:** 備份 `herdr-skillshare` 到 `~/herdr-layout-backups/`，執行命令，確認只多了 `agita-toggle`，在 `~/.config/herdr-app/AGENTS.local.md` 記一筆。
- [ ] **Step 6:** `docs/spec.md` 把確認過的條目改成〔已驗證〕（含 DK-01），提交。
- [ ] **Step 7:** 清掉截圖與暫存檔。
