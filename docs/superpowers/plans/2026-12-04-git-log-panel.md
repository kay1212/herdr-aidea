# git-log-panel Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 在視窗底部加一個 git 面板：分支樹、提交清單、提交詳情；能切分支、checkout 某個提交、建新分支、fetch；被未提交的修改擋住時提供 Smart Checkout。

**Architecture:** 判斷邏輯與會改動 repo 的流程都放在不匯入 Herdr 的模組（`git.js`、`gitflow.js`），先寫測試；流程的測試在暫存目錄的真 repo 上跑。畫面（`gitview.js`、`gitactions.js`）只負責狀態、繪製，以及把 Herdr 的 `exec` 接給流程。layout 節點由現有的 `Add to This Layout` 命令多放一個。

**Tech Stack:** Herdr mod（JavaScript）、`node --test`、git 2.50。

**Spec:** `openspec/changes/git-log-panel/`（`proposal.md`、`design.md` 的 D0–D10、`specs/git-panel/spec.md`、`specs/git-checkout/spec.md`、`specs/layout-setup/spec.md`、`tasks.md`）。`specs/` 在執行期間唯讀；實作與情境衝突時停下來問 Kay。

自審建議：等級 1（新的規格條文、新的做法、會改動使用者 repo 的狀態）— 已由 Kay 送外部審查四輪並修完，最後一輪兩位都判定可以實作，不再另跑自審。

## tasks.md 對應

| Task | tasks.md 項目 | 檔案 |
| --- | --- | --- |
| 1 解析與計畫 | 1.1–1.4、1.4a、1.5 的一部分 | `mods/aidea/git.js`、`tests/git.test.mjs` |
| 2 會改動 repo 的流程 | 1.4b、1.5 的其餘部分 | `mods/aidea/gitflow.js`、`tests/gitflow.test.mjs` |
| 3 `Add to This Layout` 多放底部面板 | 2.1–2.3 | `mods/aidea/setup.js`、`mods/aidea/setupview.js`、`tests/setup.test.mjs` |
| 4 面板畫面 | 3.1–3.8 | `mods/aidea/gitview.js`、`mods/aidea/gitactions.js`、`mods/aidea/main.js` |
| 5 命令與按鍵 | 4.1–4.2 | `mods/aidea/mod.json`、`keys.json`、`tests/install.test.sh` |
| 6 文件 | 5.1–5.4 | `RECIPE.md`、`docs/spec.md`、`docs/internals.md`、`AGENTS.md` |
| 7 安裝到 Herdr | 6.1–6.2 | 無（開始前停下來問 Kay） |
| 8 實機確認 | 7.1–7.6 | `docs/spec.md`（只改驗證狀態） |

Deviation: D1 — was「`git.js` 同時放解析、計畫與四個流程，`tests/git.test.mjs` 一個測試檔」→ now「流程（`runPlan`、`smartCheckout`、`keepChanges`、`rollBack`）放 `mods/aidea/gitflow.js`，測試在 `tests/gitflow.test.mjs`」— 兩種測試性質不同（一種是純函式，一種要建暫存 repo 跑真的 git），放一個檔案會讓單一 Task 過大。

Deviation: D1 — was「畫面全部在 `gitview.js`」→ now「右鍵選單、新分支輸入列、訊息區、執行操作放 `mods/aidea/gitactions.js`」— 做法同 `editor.js` 與 `treemenu.js` 的分工；兩個檔案同屬 Task 4，由同一位實作者完成。

## Global Constraints

- 測試指令：`node --test tests/dock.test.mjs tests/find.test.mjs tests/click.test.mjs tests/decl.test.mjs tests/setup.test.mjs tests/tree.test.mjs tests/fsops.test.mjs tests/git.test.mjs tests/gitflow.test.mjs` 與 `bash tests/install.test.sh`，提交前全部要過。
- `git.js` 不得匯入任何模組。`gitflow.js` 只能匯入 `git.js`。兩者都不匯入 Herdr。
- **執行函式的形狀**（`gitflow.js` 與畫面之間的約定）：`run(args, opts?) => Promise<{ code, stdout, stderr }>`，`args` 是 `git` 後面的參數陣列。啟動不了或逾時時回傳 `{ code: -1, stdout: "", stderr: <說明> }`，不丟例外。會改動 repo 的指令由呼叫端負責加上 `LC_ALL=C`（畫面用 `exec("env", ["LC_ALL=C", "git", ...args])`，測試用 `child_process` 的 `env`）。
- `gitflow.js` 的測試只在 `os.tmpdir()` 底下建的 repo 上跑，建 repo 時設 `GIT_CONFIG_GLOBAL=/dev/null` 並用 `-c user.name`、`-c user.email`，不讀也不寫使用者的 git 設定；結束時刪掉暫存目錄。不對這個 repo 或任何既有 repo 執行會改動狀態的 git 指令。
- layout 的識別碼：節點 `aidea-git-panel`、區塊 `aidea-git`、`props: { role: "git" }`。備份的 ref：`refs/aidea/smart-checkout/<代號>`。`localStorage` 的鍵：`aidea.git.cols`、`aidea.git:<root>`。
- 介面文字用英文，選單用詞照 design D7（`Checkout`、`New Branch from '<name>'…`、`Checkout Revision`、`Smart Checkout`、`Don't Checkout`、`Keep Changes`、`Roll Back`）。行為拿不準時以 JetBrains 的 Git 視窗為準（design D0），並回報給控制者，不自己發明。
- 不執行 `scripts/install.sh`（Task 7 除外），不碰 `~/.config/herdr-app`（Task 4 的 `herdr-app check` 用複製到 repo 外的暫存 Herdr home）。
- repo 的任何檔案與提交訊息都不能出現工作專案的名稱、路徑、程式碼。範例路徑一律 `/path/to/project`。
- 註解只寫為什麼；不寫變更紀錄式的註解。文件用繁體中文。
- 不編輯 `openspec/changes/git-log-panel/specs/` 與 `openspec/specs/`。
- 不做 design「Non-Goals」列的任何一項（線圖、篩選、cherry-pick、merge、revert、reset、squash、pull、push、Force Checkout、鍵盤上下鍵選取、遠端機器）。

## Review Focus

1. Smart Checkout 的任何結局都不能讓使用者的內容消失：工作目錄的修改、已暫存的版本（含與工作目錄不同的）、既有的 stash。→ Task 2 的真 repo 測試，每一種情況都比對前後的 `git status`、`git diff`、`git diff --cached` 與 stash 清單。
2. `git switch --merge` 有衝突時結束碼是 0；`git stash create` 失敗時 stdout 仍有文字；`git diff --cached --quiet` 的結束碼有三種意思。→ Task 2。
3. 面板隱藏時不執行任何 git；`herdr-app check` 時不啟動計時器。→ Task 4。
4. 遠端名稱含 `/`、分支與標籤同名、附註標籤、還沒有提交的 repo。→ Task 1 的測試。
5. `Add to This Layout` 同一次先把工作區包進 `row` 再放底部面板時，位置要對；已經加過的 layout 只補底部面板。→ Task 3 的測試。
6. 訊息不能說錯 repo 所在的位置（已切換卻說還在原分支）。→ Task 2 回傳的結果要帶實際位置，Task 4 依它組訊息。

---

### Task 1: 解析與計畫

**Files:** Create `mods/aidea/git.js`、`tests/git.test.mjs`。依 design D4（`headState`）、D5、D6、D6a（`blockedBy`、`indexOnly`）、D7（`diffRows`）、D10；規格 `git-panel` 的「分支樹」「提交清單」「提交詳情與 diff」，`git-checkout` 的「切換分支」「checkout 某個提交」「建立新分支」。

**匯出（Task 2、4 依賴這些名稱）：**

- 讀取用的參數：`refsArgs()`、`remotesArgs()`、`headArgs()`（回傳兩組）、`logArgs(ref, skip)`、`showArgs(hash)`、`filesArgs(hash)`、`fileDiffArgs(hash, path)`；常數 `PAGE = 200`。
- 解析：`parseRefs(stdout)`、`splitRemote(shortName, remotes)`、`refsByCommit(refs)`、`headState(symref, revparse)`、`parseLog(stdout)`、`parseShow(stdout)`、`parseNumstat(stdout)`、`diffRows(lines)`、`formatDate(seconds)`。
- 分支樹：`buildTree(refs, remotes)`、`flattenTree(tree, { collapsed, query })`。
- 分頁：`nextPage({ loaded, visibleEnd, done, loading })`。
- 切換計畫：`checkoutPlan(target, { refs, remotes, ahead })` 回傳 `{ steps: [args…], note }` 或 `{ disabled: true }`；`aheadArgs(remoteRef, localRef)`；`newBranchPlan(name, start)`；`detachPlan(hash)`；`fetchArgs()`。
- Smart Checkout 用的判斷：`blockedBy(stderr)` 回傳 `"tracked" | "untracked" | "other"`；`indexOnly(cachedNames, worktreeNames)` 回傳檔名陣列。

- [ ] **Step 1：** 依 design D10 的清單寫 `tests/git.test.mjs`，每一項至少一個案例，含 Review Focus 第 4 點的四種情況。
- [ ] **Step 2：** 執行 `node --test tests/git.test.mjs`，確認是因為 `git.js` 不存在而失敗。
- [ ] **Step 3：** 實作 `mods/aidea/git.js`。
- [ ] **Step 4：** 全部測試通過。
- [ ] **Step 5：** 提交 `feat: git 面板的解析與切換計畫`；`tasks.md` 1.1–1.4、1.4a 打勾。

### Task 2: 會改動 repo 的流程

**Files:** Create `mods/aidea/gitflow.js`、`tests/gitflow.test.mjs`。依 design D6、D6a、D10；規格 `git-checkout` 的「git 拒絕時原樣回報」「Smart Checkout」「Smart Checkout 帶過去的修改有衝突時」。

**匯出：**

- `runPlan(run, plan)` → `{ ok, failedAt, result, switched }`。
- `smartCheckout(run, plan, { target, token })` → `{ outcome, head, conflicts, backup, storedAs, indexOnly, failed }`，`outcome` 是 `"done" | "not-switched" | "switched-update-failed" | "conflicts" | "nothing-to-carry" | "aborted"`。
- `keepChanges(run, backup, { target })` → `{ ok, storedAs, ref }`。
- `rollBack(run, backup, origin)` → `{ ok, failedAt, result }`。
- 每個結果都帶實際的 `head`（分支名稱可為空、雜湊），由流程自己重新讀取，不沿用呼叫前的值。

- [ ] **Step 1：** 寫 `tests/gitflow.test.mjs`：一個在暫存目錄建 repo 的輔助函式（含一個本地的 bare repo 當遠端）、一個用 `child_process` 實作的 `run`、一個可以在指定的第幾個指令之前插入動作的包裝（用來模擬終端機同時新增 stash）。依 design D10 的清單每種情況一個測試；每個測試結束前都比對既有的兩筆 stash 沒有變動。
- [ ] **Step 2：** 執行，確認是因為 `gitflow.js` 不存在而失敗。
- [ ] **Step 3：** 實作 `mods/aidea/gitflow.js`，步驟與每一種結局照 design D6a 的表，含兩條實作提醒（`git stash create` 先看結束碼；`git diff --cached --quiet` 的結束碼分三種）。
- [ ] **Step 4：** 全部測試通過；確認暫存目錄有被清掉。
- [ ] **Step 5：** 提交 `feat: 切換、Smart Checkout、Keep Changes 與 Roll Back 的流程`；`tasks.md` 1.4b、1.5 打勾。

### Task 3: `Add to This Layout` 多放底部面板

**Files:** Modify `mods/aidea/setup.js`、`mods/aidea/setupview.js`、`tests/setup.test.mjs`。依 design D2、D9；規格 `layout-setup` 的三條 MODIFIED。

- [ ] **Step 1：** 在 `tests/setup.test.mjs` 加案例：Kay 的 layout 形狀（插在 `work-body` 與 `status` 之間）、同一次先包 `row` 再放底部面板、沒有任何 `column`（其他照加、`missing.git`）、只缺底部面板、四項都在、`landed` 含 `aidea-git-panel`。既有案例裡受 `complete` 定義改變影響的要一併更新。
- [ ] **Step 2：** 執行，新案例失敗。
- [ ] **Step 3：** 實作 `setup.js`：新節點（內容照 design D2）、`added.git`／`missing.git`、放完右側面板後重新從根節點找路徑、`complete` 與 `landed`。
- [ ] **Step 4：** `setupview.js` 的通知改成 design D9 的表（標題統一、缺的項目寫在內文）。
- [ ] **Step 5：** 測試全過；提交 `feat: Add to This Layout 多放底部的 git 面板`；`tasks.md` 2.1–2.3 打勾。

### Task 4: 面板畫面

**Files:** Create `mods/aidea/gitview.js`、`mods/aidea/gitactions.js`；Modify `mods/aidea/main.js`。依 design D3、D4、D5、D6、D6a、D7、D8；規格 `git-panel` 全部、`git-checkout` 全部。

- [ ] **Step 1：** `main.js` 加 `p.role === "git"` → `GitView`。`gitview.js` 骨架：`init` 開頭 `if (checking()) return;`、顯示中才做事、`nextContext` 加 `L.gitRoot`、不是 repo 的畫面、每個 repo 的狀態與上限（design D4、D8）。
- [ ] **Step 2：** 讀取與重新整理：分支、目前位置（三種狀態）、每 3 秒比對、序號（design D4、D5）。
- [ ] **Step 3：** 三欄（`h_resizable`，只存左右欄寬）、分支樹（收合、搜尋、目前分支、領先落後）。
- [ ] **Step 4：** 提交清單：欄位、分支標籤、每個 repo 各自的捲動 handle 與釋放、列產生函式記範圍加 250 毫秒計時器觸發分批載入、還沒有提交時的畫面。
- [ ] **Step 5：** 提交詳情：訊息、檔案清單、檔案 diff（上限與二進位）、`← Files`、`Open`（`exec("test", ["-f", …])` 判斷能不能按）。
- [ ] **Step 6：** `gitactions.js`：右鍵選單（非分支列不開）、新分支名稱輸入列、把 `exec` 包成執行函式接給 `gitflow.js`、同一時間只跑一個操作、成功與失敗的呈現（stderr 與 stdout 都顯示）、`Smart Checkout`／`Don't Checkout`、衝突時的 `Keep Changes`／`Roll Back`、每一種結局的訊息（依流程回傳的實際位置組字）、Fetch 與重新整理按鈕。
- [ ] **Step 7：** 把 `mods/aidea` 複製到 repo 外的暫存 Herdr home，`herdr-app check` 通過。
- [ ] **Step 8：** 提交 `feat: 底部的 git 面板`；`tasks.md` 3.1–3.8 打勾。

### Task 5: 命令與按鍵

**Files:** Modify `mods/aidea/mod.json`、`keys.json`、`tests/install.test.sh`。依 design D3。

- [ ] **Step 1：** `mod.json` 的 `palette` 加 `aidea: Toggle Git Panel`（`layout.toggle`、`{ "id": "aidea-git-panel" }`、`words` 照 design D3）。
- [ ] **Step 2：** `keys.json` 的 `global` 加 `"cmd-alt-g": "layout.toggle:aidea-git-panel"`；`tests/install.test.sh` 裡 `6 global keys` 改成 7。
- [ ] **Step 3：** `bash tests/install.test.sh` 全過；提交；`tasks.md` 4.1–4.2 打勾。

### Task 6: 文件

**Files:** Modify `RECIPE.md`、`docs/spec.md`、`docs/internals.md`、`AGENTS.md`。照 `tasks.md` 5.1–5.4。

- [ ] **Step 1：** 逐份改完。`docs/spec.md` 的新條目一律標〔未驗證〕，已知限制照 `tasks.md` 5.2 列的四項。
- [ ] **Step 2：** 四份文件裡沒有工作專案的名稱或路徑；`RECIPE.md` 的第三個節點與 `setup.js` 的一致。
- [ ] **Step 3：** 提交；`tasks.md` 5.1–5.4 打勾。

### Task 7: 安裝到 Herdr

開始前停下來問 Kay（安裝會重載開著的編輯器）。步驟照 `tasks.md` 6.1–6.2 與 design 的 Migration Plan，不在這裡重寫。

### Task 8: 實機確認

照 `tasks.md` 7.1–7.6。暫存 repo 建在 repo 外；截圖存到 repo 外、用完刪掉；測試窗格用 `pane.close` 關掉並用 `pane.focus` 把焦點還給 Kay。
