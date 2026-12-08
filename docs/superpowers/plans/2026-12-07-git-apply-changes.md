# git-apply-changes Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** agita（底部 git 面板）可以 cherry-pick、revert、merge，被未提交的修改擋住時照 JetBrains 處理，repo 停在進行中時顯示並能收尾。

**Architecture:** 參數、解析、判斷放在不匯入任何模組的 `git.js`；會改 repo 的流程放在只匯入 `git.js` 的 `gitflow.js`，用真實暫存 repo 測；畫面與按鈕在 `gitactions.js`、`gitview.js`；`git-script` 能點新按鈕。未提交修改的備份以 `refs/aidea/apply/<階段>/<操作>-<代號>` 保存，ref 的位置就是進度記錄。

**Tech Stack:** Herdr mod（JavaScript）、`node --test`、git（`LC_ALL=C`）。

**Spec:** `openspec/changes/git-apply-changes/`（`proposal.md`、`design.md` 的 D1–D7、`specs/git-apply-changes/spec.md`、`tasks.md`）。`specs/` 在執行期間唯讀；實作與情境衝突時停下來問 Kay。design.md 有每個 git 行為的實測結果（git 2.50.1），實作照它，不要憑記憶改。

自審建議：等級 1（新能力規格、新流程、新的備份 ref 階段）— 已送外部審查三輪並修完，Kay 指示不另跑自審。

## tasks.md 對應

| Task | tasks.md 項目 | 檔案 |
| --- | --- | --- |
| 1 純邏輯 | 1.1–1.2；3.3 的 `scriptSnapshot` 與步驟格式 | `mods/aidea/git.js`、`tests/git.test.mjs` |
| 2 流程 | 2.1–2.2 | `mods/aidea/gitflow.js`、`tests/gitflow.test.mjs` |
| 3 面板 | 3.1、3.2、3.3（`gitscript.js` 部分）、3.4 | `mods/aidea/gitactions.js`、`mods/aidea/gitview.js`、`mods/aidea/gitscript.js`、`tests/gitscript.test.mjs` |
| 4 文件 | 4.1 | `docs/spec.md`、`docs/internals.md`、`RECIPE.md` |
| 5 安裝與實機確認 | 5.1–5.5 | 控制者與 Kay；`docs/spec.md` 只改驗證標記，在 Task 4 之後；開始前停下來問 Kay |

## Global Constraints

- 測試指令：`node --test tests/dock.test.mjs tests/find.test.mjs tests/click.test.mjs tests/decl.test.mjs tests/setup.test.mjs tests/tree.test.mjs tests/fsops.test.mjs tests/git.test.mjs tests/gitflow.test.mjs tests/gitscript.test.mjs` 與 `bash tests/install.test.sh`，提交前全部要過。
- `git.js` 不匯入任何模組；`gitflow.js` 只匯入 `git.js`。`gitflow.js` 的函式第一個參數是 `run(args, opts?)`，回傳 `{ code, stdout, stderr }`、不丟例外（結束碼 -1 表示無法執行或逾時），與現有的 `smartCheckout` 相同。
- 所有 git 指令經 `gitRunner`（`env LC_ALL=C git …`）。`--continue` 要帶 `GIT_EDITOR=true`（用 `gitRunner` 的 `env` 選項）。
- 備份 ref：`refs/aidea/apply/saved/<op>-<token>`、`refs/aidea/apply/applying/<op>-<token>`、`refs/aidea/apply/restoring/<op>-<token>`，`<op>` 是 `merge`、`cherry-pick`、`revert`。搬動 ref 一律先 `git update-ref <新> <快照>` 成功後才 `git update-ref -d <舊> <快照>`。現有的 `refs/aidea/smart-checkout/` 不動。
- 選單文字（原文照用）：`Cherry-Pick`、`Revert Commit`、`Merge '<短名稱>' into '<目前分支>'`。
- 按鈕文字（原文照用）：`Smart Merge`、`Don't Merge`、`Show Files`、`Stash Changes and Retry`、`Continue`、`Skip`、`Abort`、`Open`、`Accept Yours`、`Accept Theirs`、`Keep My Changes`、`Keep Committed`、`Done`、`Restore Changes`、`Move Backup to Stash List`。
- 訊息文字（原文照用，`<…>` 代入）：
  - `Your local changes to the following files would be overwritten by merge.`
  - `Cherry-pick failed. Your local changes would be overwritten by cherry-pick.`／`Revert failed. Your local changes would be overwritten by revert.`
  - `Nothing to cherry-pick: the changes of <短雜湊> are already in <目前位置>.`／`Nothing to revert: the changes of <短雜湊> are already reverted in <目前位置>.`
  - `Nothing left to commit after resolving.`
  - `Your changes conflict with the result.`
  - `Your changes from before <op> are saved in <ref>.`
  - 進行中提示：`Merging <對象> into <目前分支>`、`Cherry-picking <短雜湊>`、`Reverting <短雜湊>`，後面接 ` · <n> conflicted file(s)` 或 ` · no conflicts left`；rebase 是 `Rebase in progress · finish it in the terminal`。
  - `Continue` 拒絕的原因：`still has conflict markers`、`is binary: choose Accept Yours or Accept Theirs`、`was deleted on one side: choose Accept Yours or Accept Theirs`。
- 「可以自動標記為已解決」：同時有 stage 2 與 3、前 8000 位元組沒有 NUL、沒有成對的衝突標記區塊（行首 `<<<<<<< ` 之後有行首 `=======` 再之後有行首 `>>>>>>> `）。
- 不執行 `scripts/install.sh`（Task 5 除外），不送 `herdr-app do …`，不碰 `~/.config/herdr-app`。`herdr-app check` 只對暫存副本跑。
- repo 的任何檔案與提交訊息都不能出現工作專案的名稱、路徑、程式碼；範例路徑寫 `/path/to/project`。
- 註解只寫為什麼；不寫變更紀錄式的註解。文件用繁體中文。
- 不編輯 `openspec/changes/git-apply-changes/specs/` 與 `openspec/specs/`。

## Review Focus

1. 放回修改的任何失敗路徑都不能讓備份只剩一個會被刪掉的 ref：`applying/` 結果不明時沒有 `Done`。→ Task 2 的「applying 重讀」測試。
2. 刪除類與二進位衝突不能被 `Continue` 默默加入。→ Task 2 的三個直接 Continue 測試。
3. 空的 cherry-pick／revert 不能卡在進行中。→ Task 2 的兩個測試（開始就空、解完才空）。
4. 終端機開始的操作，面板要在輪詢時跟上；ref、HEAD 沒變時也要。→ Task 3 把進行中狀態放進輪詢的比對字串，Task 1 測比對字串會因進行中狀態不同而不同。
5. `git-script` 點 `Cherry-Pick` 不能因為祖先查詢還沒回來而失敗。→ Task 3 的 gitscript 測試。

---

### Task 1: 純邏輯（`git.js`）

**Files:**
- Modify: `mods/aidea/git.js`
- Test: `tests/git.test.mjs`

**Interfaces:**
- Produces（全部由 `git.js` 匯出，Task 2、3 使用）：
  - `applyArgs(op, hash) -> string[]`：`["cherry-pick", hash]`、`["revert", "--no-edit", hash]`。
  - `mergeArgs(ref, { refs, current }) -> string[]`：`ref` 是 `parseRefs` 的分支項目；一般是 `["merge", "--no-edit", ref.short]`；與標籤同名時 `["merge", "--no-edit", "-m", <訊息>, ref.name]`，訊息照 design D1。
  - `sequenceArgs(op, action) -> string[]`：`action` 是 `"continue"`、`"skip"`、`"abort"`，回傳 `[op, "--" + action]`。
  - `acceptSteps(side, entry, mode) -> string[][]`：`side` 是 `"ours"`、`"theirs"`；`entry` 是 `{ path, stages }`；`mode` 是 `"op"`（D5：`checkout --<side> -- <path>` 然後 `add -- <path>`；該 stage 不存在時 `rm -- <path>`）或 `"restore"`（D3a：`checkout --<side>` 或 `rm -f`，之後一律 `reset -q -- <path>`）。
  - `blockedBy(stderr) -> "untracked" | "tracked" | "other"`：擴充成涵蓋 checkout 原有兩種訊息與 design D3 表格的六種；未追蹤優先。
  - `blockedFiles(stderr) -> string[]`：取訊息裡 `\t` 或兩個空白縮排的檔名；沒有列檔案時回傳 `[]`（呼叫端改用 `git diff --cached --name-only -z`）。
  - `parseUnmerged(stdout) -> { path, stages: number[] }[]`：`git ls-files -u -z` 的輸出，依路徑合併、stages 由小到大。
  - `progressState({ mergeHead, cherryPickHead, revertHead, rebaseMerge, rebaseApply, mergeMsg, unmerged }) -> { kind: "merge"|"cherry-pick"|"revert"|"rebase"|null, target, conflicts }`：輸入是各讀取指令的 `{ code, stdout }`（rebase 兩項是 `test -d` 的結果）；`target` 依 design D4（merge 取 `MERGE_MSG` 第一行引號內的名稱，取不到用短雜湊）。
  - `progressArgs() -> { mergeHead, cherryPickHead, revertHead, rebaseMerge, rebaseApply, unmerged }`：每項是 git 參數陣列；rebase 兩項是 `["rev-parse", "--git-path", "rebase-merge"]` 與 `rebase-apply` 分開。
  - `resolvable(entry, content) -> { ok: true } | { ok: false, reason: "markers"|"binary"|"deleted" }`：`content` 是檔案內容（字串或 `null` 表示檔案不存在）；規則見 Global Constraints。
  - `hasConflictMarkers(text) -> boolean`。
  - `backupInfo(refname) -> { phase: "saved"|"applying"|"restoring", op, token } | null` 與 `backupRef(phase, op, token) -> string`。
  - `commitMenuState(commit, { ancestor, blocked, inProgress }) -> { cherryPick: { disabled, reason }, revert: { disabled, reason } }`：`ancestor` 是 `true`／`false`／`undefined`（查詢中，視為停用）；merge 提交兩者停用，`reason` 用 `"Merge commits cannot be cherry-picked here"`／`"Merge commits cannot be reverted here"`。
  - `mergeMenuState(ref, { head, blocked, inProgress }) -> { label, disabled }`：`label` 是 `Merge '<短名稱>' into '<目前分支>'`；分離 HEAD 時 `<目前分支>` 寫 `HEAD`。
  - `scriptSnapshot` 多一個欄位 `progress: { kind, target, conflicts: [{ path, stages }], buttons: string[], backup: { phase, ref } | null } | null`，由呼叫端傳入 `progress` 與 `progressButtons`；`STEP_KINDS` 加 `{ "conflict": <path>, "pick": <按鈕文字> }`（點某個衝突檔案的按鈕）。

- [ ] **Step 1: 寫失敗的測試**

`tests/git.test.mjs` 加：
- 各參數函式的輸出（含 `mergeArgs` 的本地、遠端、與標籤同名三種，訊息照 design D1）。
- `blockedBy` 對 design D3 表格六種訊息與 checkout 原有兩種訊息的結果（逐字用 design 裡的實測訊息）；同一段 stderr 同時有未追蹤與已追蹤時回傳 `"untracked"`。
- `blockedFiles` 對 `\t` 縮排、兩個空白縮排、沒有列檔案三種。
- `parseUnmerged` 對一般衝突（1、2、3）、我刪對方改（1、3）、我改對方刪（1、2）、新增衝突（2、3）。
- `progressState`：沒有進行中、merge（有 `MERGE_MSG`、沒有）、cherry-pick、revert、rebase（`rebase-merge` 存在、`rebase-apply` 存在）。
- `resolvable`：無標記的文字檔 ok；有成對標記 `markers`；只有一行 `=======`（Markdown 標題底線）ok；前 8000 位元組有 NUL `binary`；缺 stage 2 或 3 `deleted`。
- `acceptSteps` 兩種 mode × 兩邊 × 該方有／沒有版本。
- `backupInfo`／`backupRef` 互為反函式；不是 `refs/aidea/apply/` 底下的 ref 回傳 `null`。
- `commitMenuState`、`mergeMenuState` 的每個停用條件。
- `parseScript` 接受新的 `conflict`／`pick` 步驟、拒絕缺鍵；`scriptSnapshot` 帶 `progress`。

- [ ] **Step 2: 跑 `node --test tests/git.test.mjs`，新測試失敗（函式不存在）**

- [ ] **Step 3: 實作上面列出的函式**

- [ ] **Step 4: 跑 Global Constraints 的測試指令，全部通過**

- [ ] **Step 5: Commit**

```bash
git add mods/aidea/git.js tests/git.test.mjs
git commit -m "feat: cherry-pick、revert、merge 的參數、解析與判斷"
```

### Task 2: 流程（`gitflow.js`）

**Files:**
- Modify: `mods/aidea/gitflow.js`
- Test: `tests/gitflow.test.mjs`

**Interfaces:**
- Consumes: Task 1 的函式。
- Produces（`gitflow.js` 匯出，Task 3 使用；每個都回傳含 `outcome` 的物件，另帶 `head: await readHead(run)`）：
  - `applyChange(run, { op, args, label }) -> outcome`：`"done"`；`"conflicts"`（`conflicts`）；`"already-applied"`（自動 `--skip` 之後）；`"blocked"`（`kind: "tracked"|"untracked"`、`files`）；`"failed"`（`failed: { command, result }`）。`label` 是給訊息用的短雜湊或分支名稱。
  - `applyWithChangesSaved(run, { op, args, label, token }) -> outcome`：design D3 第 1–6 步；`outcome` 多出 `"done-restored"`、`"restore-conflicts"`、`"waiting"`（操作停在衝突、備份在 `saved/`）、`"uncertain"`，並帶 `backup: { ref, hash, phase }`、`storedAs`。
  - `restoreChanges(run, backup) -> outcome`：design D3a 第 1–7 步：`"done"`（含 `storedAs`）、`"restore-conflicts"`（`conflicts`）、`"saved"`（apply 失敗但工作目錄沒變，ref 搬回 `saved/`）、`"uncertain"`。
  - `finishRestore(run, backup, entries) -> outcome`：`Done`；`"refused"`（`refused: [{ path, reason }]`）或 `"done"`。
  - `keepSide(run, entry, side, mode)`：照 `acceptSteps` 執行；回傳 `{ ok, failed }`。
  - `continueOp(run, op, { readFile }) -> outcome`：`readFile(path) -> Promise<string|null>` 由呼叫端傳入（測試用 `fs`，面板用 Herdr 的 `readTextFile`）；`"refused"`、`"empty"`（解完沒有差異，沒有執行 `--continue`）、`"done"`、`"conflicts"`（sequencer 停在下一個提交）、`"failed"`。
  - `endOp(run, op, action) -> outcome`：`action` 是 `"skip"` 或 `"abort"`。
  - `readBackups(run) -> backup[]`：`git for-each-ref --format=%(refname)%00%(objectname) refs/aidea/apply/`，配上 `backupInfo`，最新的在前。
  - `settleApplying(run, backup) -> { outcome: "saved", backup } | { outcome: "uncertain", backup }`：design D3a 第 7 步。
  - `stashBackup(run, backup, op) -> outcome`：`Move Backup to Stash List`。
  - 放回成功與 `Done` 共用一個內部的保存規則函式（design D3a 第 8 步）。

- [ ] **Step 1: 寫失敗的測試（真實暫存 repo，沿用檔案裡的 `git`、`makeRun`、`before` 輔助函式）**

涵蓋 design D6 列出的每一項。另外這幾個要有明確斷言：
- `applyChange` cherry-pick 修改已在 HEAD：`outcome === "already-applied"`，`CHERRY_PICK_HEAD` 不存在。
- 衝突後對唯一檔案 `keepSide(…, "ours", "op")` 再 `continueOp`：cherry-pick 與 revert 各一，`outcome === "empty"`，之後 `endOp(…, "skip")` 讓 `CHERRY_PICK_HEAD`／`REVERT_HEAD` 消失。
- 二進位檔雙方都改、我改對方刪、我刪對方改：直接 `continueOp` 都是 `"refused"`，`reason` 分別是 `"binary"`、`"deleted"`、`"deleted"`，repo 仍在進行中。
- `restoreChanges` 在 `.git/index.lock` 存在時：`outcome === "saved"`，ref 在 `saved/`。
- 直接建立 `applying/` 的 ref、工作目錄乾淨：`settleApplying` 回傳 `"saved"`；工作目錄已改：`"uncertain"`，之後 `stashBackup` 讓快照出現在 `git stash list`、ref 才消失。
- 放回衝突：`keepSide(…, "theirs", "restore")` 之後 `git status --porcelain` 是 ` M a.txt`；結果刪除了檔案時是 `?? a.txt`；`Done` 之後沒有已暫存的項目。
- a.txt 暫存後改回原文、b.txt 放回衝突：`finishRestore` 之後 `git stash list` 有該快照，ref 被刪除。

- [ ] **Step 2: 跑 `node --test tests/gitflow.test.mjs`，新測試失敗**

- [ ] **Step 3: 實作上面列出的函式**

- [ ] **Step 4: 跑 Global Constraints 的測試指令，全部通過**

- [ ] **Step 5: Commit**

```bash
git add mods/aidea/gitflow.js tests/gitflow.test.mjs
git commit -m "feat: cherry-pick、revert、merge 與放回修改的流程"
```

### Task 3: 面板

**Files:**
- Modify: `mods/aidea/gitactions.js`、`mods/aidea/gitview.js`、`mods/aidea/gitscript.js`
- Test: `tests/gitscript.test.mjs`

**Interfaces:**
- Consumes: Task 1、Task 2 的匯出；`lib.js` 的 `openFile(root, file, line, column, from)`（`Open` 用）；Herdr 的 `readTextFile`（`continueOp` 與 `finishRestore` 讀檔）。

- [ ] **Step 1: 選單（design D1）**

`menuItems` 依 `commitMenuState`／`mergeMenuState` 加三個項目；`repo.progress` 有值或 `blocked()` 時現有的 Checkout、Checkout Revision、New Branch 也停用。右鍵提交時開始查 `git merge-base --is-ancestor <hash> HEAD`，結果記在 `repo.ancestry`（鍵是 HEAD 雜湊加提交雜湊）；結果回來時只有 `view.menu` 仍是同一次開的選單才 `cx.notify()`。停用項目的 `reason` 用 tooltip 顯示。

- [ ] **Step 2: 訊息區（design D2、D3、D3a、D3b）**

依 Task 2 的 `outcome` 顯示 Global Constraints 的訊息與按鈕；所有會改 repo 的按鈕經現有的 `begin`／`guarded`／`finish`。帶備份的失敗訊息沿用 `backupLines` 的寫法（ref、雜湊、`git stash apply <雜湊>`）。

- [ ] **Step 3: 進行中提示（design D3b、D4、D5）**

`gitview.js` 讀取 repo 時一併執行 `progressArgs()` 的指令（rebase 兩項接 `test -d`）、讀 `MERGE_MSG`、`readBackups`；`applying/` 的備份在讀取時呼叫 `settleApplying`（只在沒有操作進行中時）。結果存在 `repo.progress` 與 `repo.backup`，並且加進 `fingerprint` 的比對字串。面板頂端顯示提示列與衝突檔案列；按鈕照 design D4、D5、D3b 的表。

- [ ] **Step 4: `git-script`（design D7）**

`menu: "commit"` 步驟在 `pickLabel` 之前等祖先查詢完成（最多等 `SETTLE_TIMEOUT`）；新步驟 `{ conflict, pick }` 點衝突檔案的按鈕；`button` 步驟也找得到進行中提示的整體按鈕；`snapshot` 傳入 `progress`。`tests/gitscript.test.mjs` 補上新步驟的解析與快照。

- [ ] **Step 5: 檢查**

Run: `node --check mods/aidea/gitactions.js mods/aidea/gitview.js mods/aidea/gitscript.js`、Global Constraints 的測試指令，以及：
```bash
tmp=$(mktemp -d) && cp -R mods/aidea "$tmp/aidea" && herdr-app check "$tmp/aidea"; rm -rf "$tmp"
```
Expected: 都沒有錯誤（`herdr-app check` 的 `stranded script tasks` WARN 原本就有）。

- [ ] **Step 6: Commit**

```bash
git add mods/aidea/gitactions.js mods/aidea/gitview.js mods/aidea/gitscript.js tests/gitscript.test.mjs
git commit -m "feat: agita 的 cherry-pick、revert、merge 與進行中提示"
```

### Task 4: 文件

**Files:**
- Modify: `docs/spec.md`、`docs/internals.md`、`RECIPE.md`

- [ ] **Step 1: `docs/spec.md`**

GP 章新增條目（〔未驗證〕），內容照 `specs/git-apply-changes/spec.md` 的五條要求；現有的 Checkout、Checkout Revision、New Branch 條目補上「進行中時停用」，改過的部分退回〔未驗證〕並寫明以前驗證的版本。

- [ ] **Step 2: `docs/internals.md` 第 12 節**

新流程、備份 ref 的三個階段與 D3b 的表、進行中狀態的讀法（含 rebase 要分兩次查與 `test -d`）、design 裡的實測結果（空的 cherry-pick、`stash apply` 衝突的方向、`restore --staged` 對刪除類衝突失敗、`blockedBy` 的六種訊息）。

- [ ] **Step 3: `RECIPE.md`**

執行的 git 指令清單補上 `cherry-pick`、`revert`、`merge`、`ls-files -u`、`merge-base --is-ancestor`、`stash apply`、`reset -q --`、`rm`、`for-each-ref refs/aidea/apply/`；外部程式補上 `test -d`；說明 `refs/aidea/apply/` 的備份與取回方式。

- [ ] **Step 4: Commit**

```bash
git add docs/spec.md docs/internals.md RECIPE.md
git commit -m "docs: agita 的 cherry-pick、revert、merge"
```

### Task 5: 安裝與實機確認（控制者與 Kay；開始前停下來問 Kay）

- [ ] **Step 1:** `scripts/install.sh --dry-run` 給 Kay 看，Kay 存檔後安裝。
- [ ] **Step 2:** 在 repo 外建立丟棄式 repo，讓面板顯示它，用 `git-script` 跑：cherry-pick、revert、merge 的成功；merge 衝突後 `Accept Theirs` 與 `Continue`；`Abort`；被修改擋住後 `Smart Merge` 與 `Stash Changes and Retry`；放回衝突的 `Keep My Changes` 與 `Done`。
- [ ] **Step 3:** 在終端機對丟棄式 repo 開始一個有衝突的 merge，確認面板在幾秒內顯示進行中提示；Kay 用滑鼠點一次右鍵選單與進行中提示的按鈕。
- [ ] **Step 4:** 在 `pixel-hq` 的複製品上確認 agita 的進行中提示顯示正常，複製品與它的 `.state` 檔用完刪掉。
- [ ] **Step 5:** `docs/spec.md` 把確認過的條目改成〔已驗證〕，提交；清掉丟棄式 repo、截圖與暫存檔。
