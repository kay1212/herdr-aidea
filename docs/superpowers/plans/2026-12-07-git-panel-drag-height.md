# git-panel-drag-height Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 讓底部 git 面板的高度在標準型的 layout（`pixel-hq`、`main`、`herdr-skillshare`）上可以用滑鼠拖曳，並在 `pixel-hq` 上實機確認。

**Architecture:** 只改 `Add to This Layout` 的放置規則：放 git 面板的那一層不能拖曳時，把持有者與 git 面板包進一個可拖曳的 `column`；已經加過而不能拖的面板，再執行一次命令時補上同一個容器。判斷邏輯全在不匯入 Herdr 的 `setup.js`，先寫測試。

**Tech Stack:** Herdr mod（JavaScript）、`node --test`。

**Spec:** `openspec/changes/git-panel-drag-height/`（`proposal.md`、`design.md` 的 D1–D6、`specs/layout-setup/spec.md`、`tasks.md`）。`specs/` 在執行期間唯讀；實作與情境衝突時停下來問 Kay。

自審建議：等級 1（有 MODIFIED 的規格條文、新的放置與補救規則）— 已由 Kay 送外部審查一輪並修完，Kay 指示直接開始，不另跑自審。

## tasks.md 對應

| Task | tasks.md 項目 | 檔案 |
| --- | --- | --- |
| 1 放置規則與通知 | 1.1–1.3、2.1 | `mods/aidea/setup.js`、`mods/aidea/setupview.js`、`tests/setup.test.mjs` |
| 2 文件 | 3.1–3.4 | `RECIPE.md`、`docs/spec.md`、`docs/internals.md`、`AGENTS.md` |
| 3 安裝與實機確認 | 4.1–4.7 | `docs/spec.md`（只改驗證狀態）；開始前停下來問 Kay |

`tasks.md` 第 1 組與第 2 組併成一個 Task：`setupview.js` 的改動只有幾行，而且依賴 `setup.js` 新增的 `added.gitSplit`。

## Global Constraints

- 測試指令：`node --test tests/dock.test.mjs tests/find.test.mjs tests/click.test.mjs tests/decl.test.mjs tests/setup.test.mjs tests/tree.test.mjs tests/fsops.test.mjs tests/git.test.mjs tests/gitflow.test.mjs tests/gitscript.test.mjs` 與 `bash tests/install.test.sh`，提交前全部要過。
- `setup.js` 不得匯入任何模組。
- 識別碼：容器 id `aidea-git-split`（被占用時用現有的 `freshId` 加數字），`type: "column"`，不寫 `resizable`。git 面板節點的內容不變。`planSetup` 結果的新欄位名稱是 `added.gitSplit`。
- 補救成功而且沒有新增其他項目時的通知標題（原文照用）：`aidea git panel can now be resized in "<layout>"`，`<layout>` 的寫法沿用現有通知的 `where`（含複製品的說明）。內文與等級沿用現有的 `gaps(plan.missing)` 規則。
- 現有行為不得改變：按鈕、右側面板、連結登記的放置；外層可以拖曳時 git 面板的放置（直接插入、不包容器）；內建 layout 先複製；「找不到位置時不亂插」的每一條；`setup.test.mjs` 現有案例除了因為新欄位 `gitSplit` 而必須更新的斷言以外都要照過。
- 不執行 `scripts/install.sh`（Task 3 除外），不碰 `~/.config/herdr-app`，不送 `herdr-app do …`。
- repo 的任何檔案與提交訊息都不能出現工作專案的名稱、路徑、程式碼。
- 註解只寫為什麼；不寫變更紀錄式的註解。文件用繁體中文。
- 不編輯 `openspec/changes/git-panel-drag-height/specs/` 與 `openspec/specs/`。

## Review Focus

1. 補救不能動到使用者搬過的面板：面板在更外層的 `column`、緊接在整個工作區塊後面時不處理。→ Task 1 的測試。
2. 補救與全新加入的結果要相同（含沿用外層的 `gap`、持有者的尺寸搬到容器）。→ Task 1 的測試直接比較兩條路徑的樹。
3. 同一次執行先包 `aidea-work` 再處理 git 面板時，定位要用更新後的樹。→ Task 1 的測試。
4. 右側面板沒有地方放時什麼都不加，也不補救。→ Task 1 的測試。
5. 外層其他子節點與外層的 `resizable` 不能改變。→ Task 1 的測試。

---

### Task 1: 放置規則與通知

**Files:** Modify `mods/aidea/setup.js`、`mods/aidea/setupview.js`、`tests/setup.test.mjs`。依 design D1–D4、D6；規格 `layout-setup` 的兩條 MODIFIED（每個情境）。

- [ ] **Step 1：** 在 `tests/setup.test.mjs` 加案例（design D6 的清單逐項一個）：
  - 外層不可拖：`main` 的形狀（`work` fixed：`tabs` 46px、`work-body`、`work-bottom` 8px）與 `pixel-hq` 的形狀（`work` fixed、`gap: 8`：`tabs` 42px、`work-body`、`status` 28px）——容器的位置、子節點順序、容器沿用 `gap`、外層仍是 `resizable: false`、其他子節點不變。
  - 持有者有 `size`／`min`／`max` 時搬到容器，持有者上不再有。
  - 外層可拖（根節點是沒有 `resizable: false` 的 `column`，`terminals` 與 `win98` 的形狀）：不包容器，結果與現在相同。
  - 同一次先把工作區包進 `aidea-work` 再放 git 面板、外層不可拖：容器包的是 `aidea-work`；工作區原本的尺寸最後落在容器上。
  - 補救：`herdr-skillshare` 現在的形狀（`work` fixed：`tabs-row`、`work-body`、`aidea-git-panel`、`status`，其餘三項都在）→ `added` 只有 `gitSplit`，git 面板的 `size` 與 `hidden` 保留；結果的樹與「同一個 layout 沒有 git 面板時全新加入」的樹相同（git 面板節點的高度與 `hidden` 除外）。
  - 補救與右側面板同時發生。
  - 不補救：面板在更外層的不可拖 `column`、前一個子節點是整個工作區塊；面板前一個子節點不是持有者；面板的上一層可以拖；右側面板沒有地方放（`added.gitSplit` 為假、`changed` 為假）。
  - 容器 id 已被占用；重複執行（已經包過）沒有變動。
  - `landed`：`added.gitSplit` 為真而面板的上一層仍不可拖時回傳 `false`，可拖時 `true`。
- [ ] **Step 2：** 執行 `node --test tests/setup.test.mjs`，新案例失敗、既有案例照過。
- [ ] **Step 3：** 實作 `setup.js`：包裝邏輯一份、放置與補救共用；`added.gitSplit`；`none` 含 `gitSplit: false`；`changed` 與 `landed` 更新；`complete` 不變。
- [ ] **Step 4：** `setupview.js`：`added` 只有 `gitSplit` 為真時用新的通知標題，內文與等級沿用 `gaps(plan.missing)`；其餘情況不變。
- [ ] **Step 5：** 兩組測試全過；`node --check mods/aidea/setupview.js`；提交 `feat: git 面板所在的層不能拖曳時包進可拖曳的容器，並補救已經加過的 layout`。

### Task 2: 文件

**Files:** Modify `RECIPE.md`、`docs/spec.md`、`docs/internals.md`、`AGENTS.md`。照 `tasks.md` 3.1–3.4 與 design D5（列出的每一處舊敘述都要改寫）。

- [ ] **Step 1：** 逐份改完。`docs/spec.md` 新增與改寫的條目標〔未驗證〕；LS-02 改過的部分退回〔未驗證〕；KI-36 先保留，等 Task 3 實機確認後才移除。
- [ ] **Step 2：** `grep -n "不包任何節點\|不新增包裝節點\|另外包一層\|還沒有驗證" RECIPE.md docs/spec.md` 沒有殘留的舊敘述；`RECIPE.md` 的容器節點範例與 `setup.js` 一致。
- [ ] **Step 3：** 提交 `docs: git 面板高度拖曳的使用說明、規格條目與內部說明`。

### Task 3: 安裝與實機確認

開始前停下來問 Kay（安裝會重載編輯器；確認時會暫時切換 layout）。步驟照 `tasks.md` 4.1–4.7 與 design D6，不在這裡重寫。
