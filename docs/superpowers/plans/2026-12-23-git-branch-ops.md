# git-branch-ops Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** agita 本地分支的右鍵選單最後多 `Rename…` 與 `Delete`：改名開獨立的改名視窗，刪除在有未合併提交時先開確認視窗列出會丟掉的提交，刪除後可以 `Restore`。四個寫入流程（刪除、強制刪除、復原、改名）動手前都重新確認 repo 乾淨、分支清單、所有 worktree 的 HEAD 與只差大小寫的名稱。

**Architecture:** 名稱的整理與檢查、選單狀態、大小寫的判斷、確認視窗的文字、訊息文字、git-script 的步驟與快照是不匯入任何模組的 `git.js` 純函式。會動 repo 的四個函式放在只匯入 `git.js` 的 `gitflow.js`，用真實暫存 repo 測。`gitactions.js` 只做面板的鎖、問問題、把結果變成訊息；改名視窗是新的 `renameview.js`，答案經 shared 的 `aidea.rename`。

**Tech Stack:** Herdr mod（JavaScript、gpui-kit 的 `InputState`／`Input`、`Checkbox`）、`node --test`、git（`LC_ALL=C`）。

**Spec:** `openspec/changes/git-branch-ops/`（`proposal.md`、`design.md` 的 D0–D7、`specs/git-branch-ops/spec.md`、`tasks.md`）。`specs/` 與 openspec 檔案在執行期間唯讀；實作與情境衝突時停下來問 Kay。design.md 標「實測」的 git 行為照它寫的做，測試裡再驗一次。

## tasks.md 對應

| Task | tasks.md 項目 | 檔案 |
| --- | --- | --- |
| 1 探針 | 1.1–1.2 | 暫時的 `mods/aidea/renameview.js`、暫時改 `mods/aidea/main.js`；控制者與 Kay |
| 2 純邏輯 | 2.1–2.2 | `mods/aidea/git.js`、`tests/git.test.mjs`、`tests/gitscript.test.mjs` |
| 3 寫入流程 | 3.1–3.2 | `mods/aidea/gitflow.js`、`tests/gitflow.test.mjs` |
| 4 面板與視窗 | 4.1–4.6 | 新檔 `mods/aidea/renameview.js`；`mods/aidea/confirmview.js`、`gitactions.js`、`gitview.js`、`gitscript.js`、`main.js` |
| 5 文件 | 5.1–5.3 | `docs/spec.md`、`docs/internals.md`、`RECIPE.md`、`README.md`、`AGENTS.md` |
| 6 實機驗證 | 6.2–6.4 | 控制者與 Kay；開始前停下來問 Kay |

tasks.md 的 6.1（全部測試通過、`herdr-app check`）不是 Task：每個 Task 提交前跑自己的部分，收尾時由 finishing-a-development-branch 的 Step 1 再跑一次全部，到時打勾。Task 1 與 Task 6 由控制者自己做，不派給子代理。整條分支的審查排在 Task 6 之前，讓審查的修正也經過實機驗證。

**偏離（執行時記進 ledger）**

- Task 1 與 Task 4 都碰 `renameview.js`：探針做完整個拿掉，Task 4 從空白建立這個檔案；探針的結果決定 Task 4 的做法，所以不併成一個 Task。
- tasks 1.2 的探針結果先記在 SDD ledger，Task 5 再寫進 `docs/internals.md`。
- Task 4 沒有自己的測試檔：驗收是 `node --check`、暫存 home 的 `herdr-app check` 與 Task 2 的純函式測試；接線由 Task 6 驗證（design D7 最後兩項）。

**依賴 Task 1 的結果**：控制者把 ledger 裡的探針結果原文貼進 Task 4 的 brief（`change` 裡 `set_value` 可不可行、游標位置、`Enter` 是不是 `submit`、`Esc` 由誰收到），Task 4 照 design D5 選主案或備案。

**中間狀態**：Task 2、3 只加新的匯出，不改既有函式的簽名（`scriptSnapshot` 的 `question` 只在 `deleteBranch` 多 `lines`）；面板在 Task 4 之前行為不變。

## Global Constraints

- 測試指令：`node --test tests/git.test.mjs tests/gitscript.test.mjs`（Task 2）、`node --test tests/gitflow.test.mjs`（Task 3，約 6 分鐘）；提交前跑 `AGENTS.md` 列的整組。
- 暫存 home 的檢查：`git add` 之後 `HERDR_APP_HOME=<暫存目錄> scripts/install.sh --no-check`，再 `herdr-app check <暫存 home>/mods/aidea`（不碰真正的 Herdr；任何寫入 Kay 的 Herdr 的安裝都要先問 Kay）。
- `git.js` 不匯入任何模組。`gitflow.js` 只匯入 `git.js`。兩者都不能出現 Herdr 的 API。
- 從 `render` 開始的流程一律經 `afterRender`；`render` 裡不寫 shared、不開始流程。
- 流程的 `run(args, opts?)` 回傳 `{ code, stdout, stderr }`、不丟例外（`-1` 是無法執行或逾時）。讀取失敗一律是 `failed`，不當成空的，也不說成「repo 已經改變」。
- 所有帶分支名稱的 git 指令在名稱之前加 `--`（design D2）：`git branch -d -- <名稱>`、`-D --`、`-m -- <舊> <新>`、`--no-track -- <名稱> <hash>`、`--unset-upstream -- <新>`、`git config … -- branch.<名稱>.<鍵> <值>`；`rev-list` 與 `log` 的範圍後面加 `--`。
- 名稱的比對：「拼法相同」與「扣掉來源自己」一律用原字串；折疊只用 `git.js` 既有的 `foldPath`，不用 `toLowerCase()`。
- 測試只在 `os.tmpdir()` 底下的暫存 repo 進行，不碰這個 repo；不讀寫使用者的 git 設定（沿用 `tests/gitflow.test.mjs` 的 `makeRun` 與 `ENV`）。需要大小寫不分的檔案系統才成立的斷言先探測暫存目錄，分大小寫時跳過那幾條（純函式的判斷不跳過）。
- 改名視窗：`openOverlay({ mod: "aidea", kind: "window", key: "aidea-rename", frame: "none", width: 460, height: 200 | 170, props: { view: "rename", token, name, locals, remotes, hasUpstream } })`（可拖曳的獨立視窗，做法照 `MessageView`）。答案：shared `aidea.rename` = `{ token, name, unset, at: Date.now() }`；`Cancel`／`Esc` 不寫答案。
- 刪除確認：`ConfirmView` 的 props `{ view: "confirm", token, title: "Branch Is Not Fully Merged", detail, lines, yes: "Delete", wrap: true, window: true }`，`kind: "window"`、key `aidea-delete-branch`、520 × 320；`pending.kind` 是 `deleteBranch`，改名是 `rename`。
- 結果的種類（`outcome`）：`done`、`unmerged`、`changed`、`busy`、`twin`、`exists`、`dir`、`symref`、`partial`、`uncertain`、`failed`（各自的條件與欄位見 design D2–D4）。
- JetBrains 原文的字串（逐字）：`Rename…`、`Delete`、`Deleted Branch: <名稱>`、`Unmerged commits were discarded`、`Restore`、`Branch <名稱> wasn't deleted`、`Could not Restore <名稱>`、`Rename Branch <名稱>`、`Branch Name:`、`Unset upstream branch`、`Rename`、`Cancel`、`Specify name for the new branch`、`HEAD is a reserved keyword`、`Branch name <名稱> conflicts with remote branch with the same name`、`Branch name <名稱> conflicts with local branch directory with the same name`、`Branch name <名稱> already exists`、`Branch name <名稱> is not valid`、`Branch <舊> was renamed to <新>`、`Could not rename <舊> to <新>`、`Could not unset upstream of branch <名稱>`。
- 自己訂的字串（逐字）：`Branch Is Not Fully Merged`；`The branch <名稱> is not fully merged to <基準>.`；`Below is the list of unmerged commits.`；`Could not read the list of unmerged commits.`；`The branch settings could not be removed:`；`Restored branch <名稱>`；`Restored <名稱>, but could not set its upstream`；`Restored <名稱>, but its upstream settings are not the same as before`；`Restored <名稱>, but its upstream settings could not be checked`；`Branch <舊> was renamed to <新>, but its settings could not be moved`；`The result could not be confirmed`；`Branch names <甲> and <乙> collide on a case-insensitive file system`；`Use the terminal for these branches`；`Branch <名稱> is a symbolic ref to <目標>`；狀態列執行中的 `Deleting <名稱>`、`Renaming <舊>`、`Restoring <名稱>`。沿用既有的：`Repository has already been changed`、`An operation is in progress. Nothing was changed.`、`Another operation is running`、`Finish the operation in progress first`。
- 工作專案的名稱、路徑、程式碼不能進 repo；範例路徑寫 `/path/to/project`。註解只寫為什麼。文件與提交訊息用繁體中文。新行為在 `docs/spec.md` 標〔未驗證〕，實機確認後才改〔已驗證〕。
- 提交一律 `git -c user.email=8220111+kay1212@users.noreply.github.com commit`。

## Review Focus

1. 只差大小寫的名稱（含 `Σ` 與 `ς`）出現在分支清單、這個 worktree 的 HEAD、別的 worktree 的 HEAD 任一處時，刪除、強制刪除、改名、復原都不能寫入；拒絕之後每個 worktree 的 HEAD 仍解析到原本的提交。Task 2 的 `caseTwin`，Task 3 的真 repo 測試。
2. 像選項的名稱（`-f`、`~-f`）：整理後不剩開頭的 `-`，直接把 `-f` 交給 `renameBranch`／`deleteBranch` 時 git 拒絕、沒有分支被蓋掉或改名。Task 2 的 `cleanBranchTyping`，Task 3 的測試。
3. 確認視窗開著時 repo 改變（分支移動、換上游、基準移動、切到同一提交上的另一個分支、開始 merge）：`forceDeleteBranch` 一律不刪。Task 3 的測試。
4. git 回報成功或失敗但只做了一半（設定檔被鎖住時的 `-d` 與 `-m`）：`done` 帶 `warning`、`partial`、`uncertain` 照重讀的結果分類，不說成沒改也不說成全好。Task 3 的測試。
5. `Restore` 之後的上游：值與順序與刪除前 repo 自己設定檔裡的相同、不重複；遠端分支已不在、本地有同名分支、同一個鍵另有 `include.path` 的值時各自的結果。Task 3 的測試。

---

### Task 1: 探針——輸入變動時改寫內容（控制者與 Kay）

**Files:**
- Create（暫時）: `mods/aidea/renameview.js`
- Modify（暫時）: `mods/aidea/main.js`

- [ ] **Step 1:** 寫探針版的 `RenameView`：`init` 裡 `InputState.new({ value: p.name })`、`focus()`、`set_selected_range` 全選；`on("change")` 裡內容含空白時 `set_value` 換成 `-` 並把游標放到結尾，計數 `change` 被觸發幾次；`on("submit")` 記一筆；根節點 `on_key_down` 記 `escape` 與 `enter`。把這些計數與最後的 `value()`、`selected_range()` 畫在視窗裡。`main.js` 在 `view: "rename"` 時用它。
- [ ] **Step 2:** `git add`、暫存 home 的 `herdr-app check` 通過；`scripts/install.sh --dry-run` 之後停下來問 Kay 能不能安裝。
- [ ] **Step 3:** 安裝後以 `herdr-app do mod.open` 或一段暫時的命令開這個彈窗（丟棄式 repo 旁），請 Kay 打字、打空格、貼上含空格的文字、按 `Enter`、按 `Esc`，回報或截圖視窗裡的數字。
- [ ] **Step 4:** 依結果選定 design D5 的主案或備案，寫進 ledger（`change` 有沒有再被觸發、游標位置、`Enter`、`Esc`、選定的做法）。
- [ ] **Step 5:** 拿掉探針（刪掉 `renameview.js`、還原 `main.js`），工作目錄回到乾淨；不提交探針。

### Task 2: 純邏輯（`git.js`）

**Files:**
- Modify: `mods/aidea/git.js`
- Test: `tests/git.test.mjs`、`tests/gitscript.test.mjs`

**Interfaces（Produces，全部從 `git.js` 匯出）:**
- `branchMenuState(ref, { blocked, inProgress })` → `{ rename: { disabled, reason }, delete: { hidden, disabled, reason } }`（D1）
- `cleanBranchTyping(text)`、`cleanBranchName(text)` → 字串；`validBranchName(name)` → 布林（D5）
- `renameError(name, { old, locals, remotes })` → 錯誤字串或 `null`，六條依序（D5）
- `caseTwin(name, names)` → 名稱或 `null`（D2 第 3 項；用 `foldPath`）
- `targetClash(name, used, { except = [] })` → `{ kind: "exists" | "twin" | "dir", other }` 或 `null`（D2 目標的三條依序；`except` 是原字串比對要扣掉的名稱）
- `sourceClash(name, used)` → `{ kind: "twin", other }` 或 `null`
- `parseBranchList(stdout)` → `[{ name, hash, symref }]`；`parseWorktreeHeads(stdout)` → 分支名稱陣列（`git worktree list --porcelain -z`：以 NUL 切欄、空欄分記錄，只取 `branch refs/heads/<名稱>`）
- `parseConfigValues(stdout)` → 字串陣列（`--null` 的輸出，保留空值與順序）
- `baseLabel(base, head)` → 確認視窗用的基準短名稱；`unmergedLines({ name, base, head, count, commits })` → `{ detail, lines }`（D2a）
- `deletedNotice({ name, forced, warning })`、`branchRefusal(outcome, { title, … })` 之類把結果變成 `{ title, lines }` 的函式：每一種 `outcome` 的訊息文字照 design D2–D4 與 Global Constraints 的字串
- `scriptStep` 的解析多認 `{ "rename": <字串|null>, "unset"?: <布林> }`；`scriptSnapshot` 的 `question` 在 `kind === "deleteBranch"` 時多 `lines`（D6）

- [ ] **Step 1:** 先寫測試，涵蓋 design D7「`tests/git.test.mjs`」那一條列的每一項，加上 `targetClash` 的三條順序（拼法相同先於 `twin`、`twin` 先於 `dir`、`except` 扣掉來源、`topic`↔`topic/sub` 在只有來源時不算）、`parseWorktreeHeads`（bare、分離、還沒有提交、路徑含換行的記錄）、`parseConfigValues`（空值、兩個值）、`rename` 步驟（字串、`null`、`unset` 不是布林時腳本不執行）與 `question.lines` 只在 `deleteBranch` 出現（既有的 `deepEqual` 不變）。
- [ ] **Step 2:** `node --test tests/git.test.mjs tests/gitscript.test.mjs`，新測試失敗（函式不存在）。
- [ ] **Step 3:** 實作。
- [ ] **Step 4:** 同一個指令全過。
- [ ] **Step 5:** 提交：`feat(agita): 分支改名與刪除的名稱規則、選單狀態與訊息文字`。

### Task 3: 寫入流程（`gitflow.js`）

**Files:**
- Modify: `mods/aidea/gitflow.js`
- Test: `tests/gitflow.test.mjs`

**Interfaces:**
- Consumes（Task 2）：`parseBranchList`、`parseWorktreeHeads`、`parseConfigValues`、`sourceClash`、`targetClash`；既有的 `cleanStart`、`readBackupRefs`、`failure`。
- Produces（從 `gitflow.js` 匯出）：
  - `readBranches(run)` → `{ ok: true, items }` 或 `{ ok: false, failed }`；`readWorktreeHeads(run)` → `{ ok: true, names, own }`（`own` 是這個 worktree 的 HEAD 分支名稱，分離時 `null`）或 `{ ok: false, failed }`
  - `deleteBranch(run, { name, hash }, isDir)` → `done`（`forced: false`、`upstream`、`effective`、`warning?`）｜`unmerged`（`base`、`baseHash`、`baseHead`、`upstream`、`effective`、`count`、`commits`）｜`changed`｜`busy`｜`twin`｜`symref`｜`failed`
  - `forceDeleteBranch(run, { name, hash, upstream, effective, base, baseHash, baseHead }, isDir)` → `done`（`forced: true`…）｜`changed`｜`busy`｜`twin`｜`symref`｜`failed`
  - `restoreBranch(run, { name, hash, upstream, effective }, isDir)` → `done`｜`busy`｜`exists`｜`twin`｜`dir`｜`upstream`（分支建回、設定寫不回去）｜`differs`（有效值不同或讀不到，帶 `unchecked`）｜`failed`
  - `renameBranch(run, { old, name, unset, hash }, isDir)` → `done`｜`changed`｜`busy`｜`exists`｜`twin`｜`dir`｜`partial`｜`uncertain`｜`unset`（已改名、取消上游失敗）｜`failed`
  - 每個結果帶 `failed: { command, result }`（有 git 的原文時）與 `other`（`twin`／`exists`／`dir`／`symref` 的另一個名稱或目標）。

- [ ] **Step 1:** 先寫真 repo 的測試，涵蓋 design D7「`tests/gitflow.test.mjs`（真 repo）」底下每一項；需要在兩個指令之間插入動作的案例用包裝的 `run`（照既有測試的做法）。
- [ ] **Step 2:** `node --test tests/gitflow.test.mjs`，新測試失敗。
- [ ] **Step 3:** 實作，順序照 design：D2 第 2 項（`cleanStart` 加備份的階段）→ 讀設定與基準 → D2 第 3 項（來源或目標的檢查）緊貼在寫入之前。
- [ ] **Step 4:** `node --test tests/gitflow.test.mjs` 全過；再跑整組確認沒有壞掉別的。
- [ ] **Step 5:** 提交：`feat(agita): 刪除、復原與改名分支的流程`。

### Task 4: 面板與視窗

**Files:**
- Create: `mods/aidea/renameview.js`
- Modify: `mods/aidea/confirmview.js`、`mods/aidea/gitactions.js`、`mods/aidea/gitview.js`、`mods/aidea/gitscript.js`、`mods/aidea/main.js`

**Interfaces:**
- Consumes：Task 2、3 的全部匯出；既有的 `ask`、`answerPending`、`afterRender`、`guarded`、`begin`、`locked`、`notice`、`outputLines`、`token`、`answersDelete`。
- Produces：`RenameView`（`renameview.js`）；`menuItems` 的本地分支多 `{ id: "rename", label: "Rename…" }`、`{ id: "delete", label: "Delete" }`（目前分支沒有 `delete`）；`act` 的 `rename`／`delete`；`answerPending` 的 `deleteBranch`／`rename`；`takeAnswers` 在 `rename` 讀 `aidea.rename`；git-script 的 `rename` 步驟與 `confirm` 多認 `deleteBranch`。

- [ ] **Step 1:** `renameview.js`（design D5，照 brief 裡貼的探針結果選主案或備案）：`touched`、六條錯誤立刻顯示、`Rename` 的停用、`Enter`／`Esc`、勾選框只在 `hasUpstream`、`confirm()`／`cancel()`／`close()` 都 `release()`、結束後 `render` 回空的 `div()`。`main.js` 接上。
- [ ] **Step 2:** `confirmview.js` 的 `lines`（design D2a：`detail` 改 `flex_none`，`lines` 區塊可捲動、一行一個不折行）。沒有 `lines` 時畫面與現在完全相同。
- [ ] **Step 3:** `gitactions.js`：選單項目；`deleteBranchFlow`（記下原本的 `repo.notice`，`busy` 時放回去只寫狀態列）、確認的問題、`forceDeleteFlow`、`Restore` 的動作、`askRename`、`renameFlow`；鎖住時只寫狀態列（design D2 第 1 項，不用 `refusedWhileLocked`）；每種 `outcome` 用 Task 2 的函式變成訊息。
- [ ] **Step 4:** `gitview.js` 的 `takeAnswers`；`gitscript.js` 的 `rename` 步驟（先 `cleanBranchName` 與 `renameError`，有錯就回報那句）、`confirm`、快照。
- [ ] **Step 5:** `node --check` 六個檔；`node --test tests/git.test.mjs tests/gitscript.test.mjs`；`git add` 後暫存 home 的 `herdr-app check` 通過。
- [ ] **Step 6:** 提交：`feat(agita): 分支選單的 Rename… 與 Delete`。

### Task 5: 文件

**Files:**
- Modify: `docs/spec.md`、`docs/internals.md`、`RECIPE.md`、`README.md`、`AGENTS.md`

- [ ] **Step 1:** `docs/spec.md`：新條目（選單、刪除與確認視窗、復原、改名、改名視窗、四個流程共用的檢查、git-script）標〔未驗證〕並寫明由哪些測試涵蓋；改寫 GP-35（分支選單的項目）、KI-58（拿掉「刪除、改名分支」，加上這次不做的：刪除遠端分支、`Delete Tracked Branch`、`View Commits`、一次刪多個、改名後的復原）、SC-02（`"rename"`）；已知問題：來源檢查與刪除之間的空窗、分大小寫的檔案系統上多擋、symbolic ref 與只差大小寫的分支要回終端機、`Restore` 不恢復上游以外的設定與 reflog。
- [ ] **Step 2:** `docs/internals.md`：新的小節（四個流程共用的檢查與每一項的原因、刪除與確認、復原、改名、改名視窗與名稱規則、brief 裡貼的探針結果）、12.12 的新步驟與快照欄位、與 JetBrains 的差異表（design D0）、12.2 的檔案清單。
- [ ] **Step 3:** `RECIPE.md`（模組清單、`view: "rename"` 的 props 與 overlay 呼叫、`ConfirmView` 的 `lines`、分支選單的表）、`README.md`（功能說明）、`AGENTS.md`（`gitflow.js` 涵蓋的流程；`tests/gitflow.test.mjs` 的時間以實測更新）。
- [ ] **Step 4:** 對照程式逐條核對文件寫的字串、函式名稱與行為；`openspec validate git-branch-ops --strict` 仍通過（openspec 沒動）。
- [ ] **Step 5:** 提交：`docs: git-branch-ops 的規格、內部說明與使用說明`。

### Task 6: 實機驗證（控制者與 Kay）

- [ ] **Step 1:** `scripts/install.sh --dry-run`，停下來問 Kay 能不能安裝；安裝後 `herdr-app status` 的 errors 是空的。
- [ ] **Step 2:** 丟棄式 repo（含一個 bare 遠端）上用 git-script 走 tasks 6.2 列的每一項，結果記進 ledger。
- [ ] **Step 3:** 給 Kay 手動清單（tasks 6.3、6.4），收回結果。
- [ ] **Step 4:** 把確認過的寫回 `docs/spec.md`（〔未驗證〕→〔已驗證〕或補註記），tasks.md 打勾，提交；關掉測試窗格、把焦點還給 Kay、刪掉丟棄式 repo。
