## Context

agita 目前會改 repo 的操作：切換、新分支、Smart Checkout、cherry-pick、revert、merge、`Update`、`Pull into Current`（merge 與 rebase）、推送。沒有任何一個會在使用者不知情的情況下丟東西；被未提交的修改擋住時一律停下來問。這一批補上會丟東西的四個操作。

現有、這次會沿用的東西：

- **備份 ref**（`docs/spec.md` GP-78～GP-80）：`git stash create` 做快照，存成 `refs/aidea/apply/saved/<操作>-<代號>`。面板讀 repo 時會讀出來，`saved/` 且沒有進行中的操作時提示列顯示 `Your changes from before <操作> are saved in <ref>.` 與 `Restore Changes`；放回時有衝突走 `Keep My Changes`／`Keep Committed`／`Done`。`<操作>` 目前只認 `merge`、`cherry-pick`、`revert`、`rebase`（`git.js` 的 `BACKUP_REF`）。這個位置的備份是「等一下要放回去」的：進行中的操作 `Continue`、`Skip`、`Abort` 結束時 `afterSequence` 會自動把 `saved/` 的備份放回（`gitactions.js` 851–856），提示列也沒有丟掉備份的按鈕。所以使用者決定丟掉的修改不能放在這裡（D3a）。
- **rebase 流程**（GP-101～GP-107）：`runApply(view, repo, run, { op: "rebase", args, label }, { saved })`，指令一律帶 `--merge --no-autostash`；被修改擋住時 `Show Files`／`Stash Changes and Retry`；停在衝突時提示列有 `Continue`、`Skip`、`Abort`。
- **切換計畫**（`git.js` 的 `checkoutPlan`）：回傳 `{ steps, note }`，第一步被已追蹤檔案的修改擋住時 `runSteps` 顯示 `Smart Checkout`／`Don't Checkout`（GP-48）。遠端分支而同名本地分支存在時先問 `git rev-list --count <遠端>..<本地>`（`needsAhead`），領先數大於 0 時現在只切過去並說明（GP-39）。
- **確認視窗**（`confirmview.js`，`view: "confirm"`）：以 `openOverlay({ kind: "dialog", frame: "none", … })` 開出，答案寫進 shared 的 `aidea.confirm`（`{ token, at }`），開視窗的一方在 `render` 裡用 `answersDelete` 比對代號與時間（`pushview.js` 的 `takeAnswer`）。`GitView` 原本沒有接這種答案的程式，這次加上（D2 的 `takeAnswers`）。shared 的值會跨 Herdr 重啟保留。
- **提交選單的判斷**：`commitMenuState(commit, { ancestor, blocked, inProgress })`；`ancestor`（提交是否在 HEAD 的歷史裡）是選單打開時才問 git 的，結果以 `<HEAD 雜湊>:<提交雜湊>` 為鍵快取在 `repo.ancestry`，還沒回來時項目停用並顯示 `Checking…` 類的原因。

JetBrains 的行為由 intellij-community 的原始碼核對（2026-12-11，`plugins/git4idea`：`GitResetAction`、`GitNewResetDialog`、`GitResetOperation`、`GitSmartOperationDialog`、`GitCheckoutOperation`、`GitDropLogAction`、`GitCommitEditingActionBase`、`GitRemoteBranchCheckoutUtil`，字串在 `GitBundle.properties`）。沒有查官方說明頁。

這份設計由同一個 Space 的兩個 Agent（Antigravity、Codex）審過，歷輪審查的結果都已改進 D1～D9；結論記在 Open Questions。

## Goals / Non-Goals

**Goals:**

- 四個操作都能在面板裡完成，用詞與 JetBrains 相同。
- 會丟掉未提交修改的兩個操作（`Hard` 重設、`Force Checkout`）先留備份，之後可以 `Restore Changes` 放回或 `Delete Backup` 丟掉；備份不會被別的操作自動放回。
- `Hard` 重設與 `Force Checkout` 動手前檢查未追蹤的檔案（含被忽略的、巢狀 repo 裡的）：會被覆蓋或刪除就拒絕；目標要把子模組的位置換成別的東西時也拒絕（範圍見 D3b）。其餘會改工作目錄的操作（`Keep` 重設、`Undo`、沒有走到 `Force Checkout` 的 `Drop Local Commits`、`Drop Commit`、`Rebase onto Remote`、一般的 `Checkout`）照 git 的行為，與 JetBrains 相同（D0）。這批會改工作目錄的 `reset` 與強制的 `switch` 一律不遞迴子模組（D3b）。
- 指令失敗不等於沒有改動：只有確認工作目錄與索引都沒變才移除備份。
- `Drop Local Commits` 在訊息裡寫出本地分支原本的提交雜湊（`It was at <短雜湊>`）。`Drop Commit` 完成時的訊息與 JetBrains 的通知相同：`Dropped 1 commit`、引號裡的主旨與 `Undo`，不寫雜湊。
- 新的判斷放進 `git.js`（純函式）與 `gitflow.js`（真 repo 測試），先寫測試。

**Non-Goals:**

- `Squash Commits…`、多選、改提交訊息、互動式 rebase（3c）。
- `Smart Reset`、HEAD 分離時的 `Drop Commit`、丟掉第一個提交、丟掉之後還有合併提交的提交。
- reset 模式跨 Herdr 重啟記住。
- 刪除、改名分支；`Undo Commit…`。
- 新的 layout 節點或快捷鍵。

## Decisions

### D0 與 JetBrains 的差異

| JetBrains | 這裡 | 原因 |
| --- | --- | --- |
| `Hard` 重設、`Force Checkout` 直接丟掉修改 | 先 `git stash create` 留備份，之後有 `Restore Changes` 與 `Delete Backup` | 面板沒有 Local History 可以救回來 |
| `Hard` 重設會覆蓋擋路的未追蹤檔案 | 會覆蓋就拒絕並列出檔案 | 未追蹤的檔案不在備份裡，覆蓋了救不回來 |
| `Keep` 重設、`Undo`、`Drop Local Commits`、`Drop Commit`、`Rebase onto Remote`、一般的 `Checkout` 照 git：工作目錄裡被忽略、而目標有追蹤的檔案會被覆蓋，沒有備份 | 相同，只有 `Hard` 重設與 `Force Checkout` 先檢查未追蹤的檔案 | Kay 2026-12-14 決定照 JetBrains（`GitResetOperation`、`GitDropLogAction` 都不另外檢查） |
| `Keep` 被擋住：`Smart Reset`、`Hard Reset`、`Don't Reset` | 只有 `Hard Reset`、`Don't Reset` | `Hard Reset` 之後按 `Restore Changes` 就是 Smart 的結果，不另做一條流程 |
| `Drop Local Commits` 被修改擋住：Smart／Force／Don't | 只有 `Force Checkout` 與 `Don't Checkout` | `Smart Checkout` 衝突後的 `Roll Back` 只切回分支名稱，不會把已經被改指向的分支放回去（`gitflow.js` `rollBack`） |
| reset 視窗的預設模式存在設定裡 | 只在這次 Herdr 執行期間記住 | 記在面板的記憶體裡；shared 會跨重啟保留，不用它 |
| reset 有操作進行中時不擋 | 停用 | 與面板其他操作一致；merge 進行中 reset 會直接放棄那次 merge |
| `Force Checkout` 是對話框左下角分開的按鈕 | 訊息區第三個按鈕，排在 `Don't Checkout` 後面 | 訊息區只有一排按鈕 |
| `Drop Commits` 可多選 | 一次一個，標籤固定 `Drop Commit` | 還沒有多選（3c） |
| `Drop Commit` 在 HEAD 分離、第一個提交（先確認）時可用；rebase 進行中不擋 | 都停用 | 面板的 rebase 提示列以分支為準；`--root` 是另一條路；進行中不能再起一個 rebase |
| 之後有合併提交時在執行時報錯 | 選單上就停用 | 不讓使用者按了才知道 |
| 確認視窗的按鈕是 OK／Cancel，可勾「不再詢問」 | `Drop`／`Cancel`，每次都問 | 沿用既有的確認視窗 |
| 丟提交時自動收起未提交的修改再放回 | 被擋住時問 `Stash Changes and Retry` | 與 3a 的 rebase 相同：不在使用者沒選的情況下暫存修改 |
| `Undo` 在通知上，repo 一變就消失 | 在訊息區，訊息關掉就沒有；按下去時才檢查 | 訊息區不會自己更新 |
| `Undo` 是 `git reset --keep`，不管索引 | 有已暫存的修改時拒絕 | `--keep` 會把索引改回提交的內容，只存在索引裡的版本會消失 |
| 遠端分支切換的三選一是對話框 | 訊息區 | 與 `Smart Checkout` 的詢問相同的位置 |
| `Rebase onto Remote` 自動收起修改 | 被擋住時問 `Stash Changes and Retry` | 同上 |

### D1 選單

提交的右鍵選單，順序（JetBrains 把 reset 放第一個）：

1. `Reset Current Branch to Here…`
2. `Checkout Revision`
3. `New Branch from <短雜湊>…`
4. `Cherry-Pick`
5. `Revert Commit`
6. `Drop Commit`

`commitMenuState` 多回傳 `reset` 與 `drop`，並多吃 `head`（`repo.head`）與 `drop`（下面的查詢結果）。

`reset` 停用的原因：面板在執行別的操作 `Another operation is running`；有操作進行中 `Finish the operation in progress first`。其餘情況（含 HEAD 分離、選的就是 HEAD）都可用。

`drop` 停用的原因，依序取第一個成立的：

| 條件 | 原因 |
| --- | --- |
| 合併提交 | `Selected commit has <n> parents` |
| 沒有父提交 | `The initial commit cannot be dropped here` |
| 面板在執行別的操作／有操作進行中 | 同上兩句 |
| HEAD 分離 | `Dropping needs a checked-out branch` |
| 查詢還沒回來 | `Checking whether the commit can be dropped` |
| 不在 HEAD 的歷史裡 | `The commit is not in the current branch` |
| 在受保護的遠端分支裡 | `The commit is already pushed to protected branch '<遠端分支短名稱>'` |
| 它之後到 HEAD 之間有合併提交 | `There are merge commits after this commit` |

第 1、6、7 句是 JetBrains 的原文；其餘是這裡自己訂的。

**丟提交的查詢**（`queryAncestry` 擴充，選單打開時跑）：

- `git merge-base --is-ancestor <雜湊> <HEAD 的雜湊>`（既有；一律用讀到的雜湊，不用字面的 `HEAD`）。
- 是祖先時再問：`git for-each-ref --format=%(refname:lstrip=2) --contains <雜湊> refs/remotes`（短名稱，例如 `origin/main`），略過結尾是 `/HEAD` 的，其餘用 `splitRemote` 拆開，分支名稱在 `PROTECTED_BRANCHES`（`main`、`master`）裡的第一個就是受保護分支（這段挑選是 `git.js` 的純函式 `protectedIn(names, remotes)`）；`git rev-list --count --merges <雜湊>..<HEAD 的雜湊>`。
- 三個結果都回來才一次寫進 `repo.ancestry[鍵]`，值從布林改成 `{ ancestor, protectedBy, mergesAfter }`；`ancestryOf` 的呼叫端（cherry-pick 的判斷、git-script 的等待）跟著改讀 `.ancestor`。
- 任何一個指令失敗：結果（`{ failed: true, ancestor }`）記在 `repo.ancestryMiss[鍵]`，不寫進 `repo.ancestry`。`ancestryOf` 兩處都讀，所以這一次 `drop` 停用，原因 `Could not check the commit`；下一次 `queryAncestry` 先刪掉這一筆再重問。cherry-pick 的判斷照原本的失敗處理（`--is-ancestor` 本身失敗時 `ancestor` 是假，交給 git 自己說）。
- 面板重讀 repo、發現 refs 有變時（`gitview.js` 的 `refresh`）清掉 `repo.ancestry` 與 `repo.ancestryMiss`，並把 `repo.ancestryGen` 加一：推送或 fetch 之後 HEAD 沒動，但受保護分支可能已經包含那個提交。查詢開始時記下當時的 `ancestryGen`，回來時不同就不寫入，重新查一次，所以 refs 變動時還在跑的查詢不會把舊答案寫進剛清掉的快取。

### D2 `Git Reset` 視窗（`mods/aidea/resetview.js`，`view: "reset"`）

獨立視窗，與推送視窗同一種開法：`openOverlay({ mod: "aidea", kind: "window", key: "aidea-reset", frame: "none", width: 560, height: 520, props })`。只有標題列（`Git Reset` 與 `Esc` 那一行）能拖動視窗：標題列以下的內容包在一個 `on_mouse_down("left")` 裡，取焦點後 `stop_propagation()`。拖過之後 Herdr 依 key 記住位置（KI-57 同樣適用）。高 520 是因為 380 時實機上 `Keep` 那一列被切掉。內容由上到下：

- 標題 `Git Reset`，右上 `Esc`。
- 一行 `<分支> -> <短雜湊> "<主旨>" by <作者>`；HEAD 分離時開頭是 `HEAD (<目前的短雜湊>)`。主旨超過 40 字截斷加 `…`（`git.js` 的 `clip(text, 40)`，D5 的完成訊息共用）。
- 說明 `This will reset the current branch head to the selected commit, and update the working tree and the index according to the selected mode:`
- 四列可點的選項，各有名稱與說明（JetBrains 原文）：
  - `Soft`：`Files won't change, differences will be staged for commit.`
  - `Mixed`：`Files won't change, differences won't be staged.`
  - `Hard`：`Files will be reverted to the state of the selected commit. Warning: any local changes will be lost.`
  - `Keep`：`Files will be reverted to the state of the selected commit, but local changes will be kept intact.`
- 右下 `Cancel` 與 `Reset`。

鍵盤：上下鍵換選項，`s`／`m`／`h`／`k` 直接選，Enter 等於 `Reset`，Esc 等於 `Cancel`；按鍵處理後 `stop_propagation()`，開啟時把焦點放到視窗（同 `ConfirmView`）。選項列用 `.id()`，選到的那列用與面板相同的選取底色，其餘滑過有 hover 底色。

視窗不執行 git。props：`{ view: "reset", token, branch, head, hash, subject, author, mode }`。按 `Reset` 時 `setShared("aidea.reset", { token, mode, at })` 並關閉；`Cancel` 只關閉。`Hard` 沒有額外的確認（JetBrains 也沒有；這裡還有備份）。

面板這邊：

- 點選單項目時記下 `view.pending = { kind: "reset", token, root, hash, head: { kind, branch, hash }, at }`（`head` 是完整的 HEAD 身分，不只雜湊）並開視窗，初始模式取 `view.resetMode ?? "mixed"`。
- `GitView` 的 `render` 與 `tick` 都呼叫 `takeAnswers(cx)`（`gitview.js`）：只讀與 `pending.kind` 對應的那一個 shared 鍵（`reset` 讀 `aidea.reset`，其餘讀 `aidea.confirm`），用 `answersDelete` 比對 `view.pending` 的代號與時限；相符就先清掉 `view.pending`（`render` 與 `tick` 不會重複處理同一個答案），用 `pending.root` 找回那個 repo（不是畫面上目前的 repo），交給 `answerPending`。reset 的答案另外記 `view.resetMode = mode`。
- `answerPending` 不在 `render` 裡直接開始流程：`cx.spawn` 之後先 `await cx.sleep(1)` 再跑 D3、D5 或 `Delete Backup` 的流程（實機發現：在 render 裡開始的流程會讓面板一直鎖在 `Running: …`）。這次新增的流程都在 `guarded(view, repo, cx, body, label)` 的 `try` 裡取鎖（傳 `label` 時由它呼叫 `begin`），所以 `begin` 本身出錯也一定會在 `finally` 解鎖。
- `Drop Commit` 與 `Delete Backup` 的確認視窗是既有的 `view: "confirm"`，420×200。
- `view.pending` 存在時，它的 repo 不會被面板的 repo 快取淘汰（`refresh` 裡保留清單加上 `pending.root`）。同時只有一個 `pending`；再點一次選單項目會蓋掉舊的，舊視窗的答案因為代號不符而作廢。
- git-script 執行期間（`view.scripting`）點這兩個選單項目只記 `view.pending`，不開視窗（D8）。

### D3 重設的流程（`gitflow.js` 的 `resetTo(run, { hash, mode, head, token }, isDir)`）

1. **起點檢查**（D7 的 `freshStart`）：HEAD 的身分（分支或分離、分支名稱、雜湊）與 `head` 完全相同，而且沒有進行中的操作。不同：`{ outcome: "moved" }`；有操作進行中：`{ outcome: "not-clean" }`；`freshStart` 自己的讀取失敗：`failed`，帶失敗的指令與 git 的輸出。都不動 repo。
2. `mode` 是 `hard`：
   1. **未追蹤檔案檢查**（D3b）。有會被覆蓋的：`{ outcome: "untracked", paths }`，不重設。
   2. `git stash create`。失敗：`failed`，不重設。輸出不是空的：`git update-ref refs/aidea/discarded/reset-<代號> <oid>`（D3a），失敗同樣不重設。
3. `git -c submodule.recurse=false reset --<mode> <雜湊>`（四種模式都帶，見 D3b）。
4. 失敗：
   - `mode` 是 `keep`，stderr 有 `Untracked working tree file`：`failed`（不提供 `Hard Reset`）。否則 stderr 符合 `not uptodate|would be overwritten`：`{ outcome: "blocked" }`。其餘 `failed`。
   - 第 2 步建了備份時，照 **D3c** 決定備份留不留。
5. 成功：`{ outcome: "done", was: <原本的 HEAD>, backup }`。

面板的訊息：

- 完成：狀態列 `Reset successful. <位置> was at <原本的短雜湊>.`（`<位置>` 是分支名稱或 `HEAD`）。有備份時由 D3a 的提示列顯示。
- `moved`：訊息區 `HEAD has changed since the window was opened. Nothing was changed.`
- `not-clean`：訊息區 `An operation is in progress. Nothing was changed.`
- `untracked`：訊息區 `Reset blocked by untracked files. On <位置>.`，內容列出檔案，下一行 `Move or remove them, then reset again.`
- `blocked`：訊息區 `Reset blocked by local changes. On <位置>.`，內容是指令與 git 的原文，按鈕 `Hard Reset`（以 `hard` 重跑整個流程，`head` 用同一個，所以起點檢查與未追蹤檔案檢查都會再做）與 `Don't Reset`（關掉訊息）。
- `failed`（含起點檢查的讀取失敗）：訊息區 `Reset failed. On <位置>.` 加指令與 git 的原文；備份保留時加上 ref 與雜湊（既有的 `backupLines`）。
- 答案回來時面板正被鎖住：見 D7 的拒絕。

### D3a 被丟掉的修改的備份（`refs/aidea/discarded/`）

`Hard` 重設與 `Force Checkout` 的備份存成 `refs/aidea/discarded/<reset|checkout>-<代號>`，不放在 `refs/aidea/apply/saved/`：那裡的備份會被 `afterSequence` 自動放回，提示列也會說「操作結束後放回」，對使用者自己決定丟掉的修改都不對。這種備份**任何時候都不會停在 `apply/saved/`**。

讀取與顯示：

- `gitactions.js` 的 `loadState` 多讀 `git for-each-ref --sort=-committerdate --format=%(refname)%00%(objectname) refs/aidea/discarded/`（只讀，見下面第 5 點），放進 `repo.discarded`（`git.js` 的 `discardedInfo(refname)` 解析），並編進 `withText` 的輪詢指紋，終端機裡刪掉備份面板也會跟上。
- 沒有進行中的操作、也沒有 `apply/` 的備份要處理時，提示列顯示最新的一份：`Changes discarded by <Hard Reset|Force Checkout> are kept in <ref>.`，按鈕 `Restore Changes` 與 `Delete Backup`；其餘的列成一行 `Older discarded changes: <ref>, <ref>`，最新的那份處理掉之後才輪到下一份。分法是 `git.js` 的純函式 `discardedPanel(discarded)`，回傳 `{ current, older }`，只有 `current` 有按鈕（同時只有一組按鈕，git-script 用標籤點按鈕才不會有兩個同名的）。
- 有進行中的操作或 `apply/` 的備份時，全部併進既有 `Other backups:` 那一行，不提供按鈕。

`Restore Changes`（`gitflow.js` 的 `restoreDiscarded(run, backup, isDir)`，面板用自己的一層 `begin`／`guarded` 呼叫它再交給既有的 `showRestored`；不經過讀 `repo.backup` 快取的 `restoreFlow`）：

面板的入口（`restoreDiscardedFlow`）只認這一次讀取成功、而且 ref 與雜湊仍在 `repo.discarded` 裡的備份（`backupsBlocked` 時不做）。

1. `cleanStart`；不乾淨：不動，訊息同既有的 `not-clean`。`cleanStart` 的讀取失敗：不動，回 `{ outcome: "discarded", backup, failed }`。
2. 把 ref 從 `discarded/` 搬到 `refs/aidea/apply/applying/<操作>-<代號>`（`moveToApplying`：`update-ref <新> <oid> ""` 建立，成功後 `update-ref -d <舊> <oid>`）。任一步失敗就停、不放回，同樣回 `discarded`（帶 `failed`）；刪舊的失敗時兩處並存，讀取時怎麼收拾見第 5、6 點。只有這個方向帶 `""`（目的地必須還不存在，防止重複進入）；退回 `discarded/` 的方向（`moveToDiscarded`）用 `update-ref <discarded 的 ref> <oid>`（不帶舊值）再 `update-ref -d <applying 的 ref> <oid>`，這樣兩處並存的殘留也能收斂回單一一個 `discarded/` 的 ref。
   回 `discarded` 時面板訊息區是 `Putting your changes back failed.`，下一行 `They are still kept in <ref>.`，再加指令與 git 的原文；提示列仍提供 `Restore Changes` 與 `Delete Backup`。
3. `git stash apply <oid>`，之後照既有 `restoreChanges` 的分支處理，只有「退回等待」的去處不同：
   - 成功：既有的 `settleBackup`（只存在索引裡的內容另存一筆 stash，再移除備份）。這是使用者按了 `Restore Changes` 之後的事，與「丟掉的修改不寫進 stash 清單」不衝突。
   - git 在動手前就拒絕（被現有的修改或未追蹤檔案擋住），或 `settleApplying` 確認工作目錄沒有變：用 `moveToDiscarded` 搬回 `discarded/`（不是 `saved/`），`Delete Backup` 還在。
   - 有衝突：搬到 `restoring/`，走既有的 `Keep My Changes`／`Keep Committed`／`Done`。
   - 不確定：留在 `applying/`，走既有的 `Move Backup to Stash List`。
4. `BACKUP_REF` 的操作名稱加上 `reset` 與 `checkout`，`applying/`、`restoring/` 的既有畫面才認得。`afterSequence` 選哪一份自動放回由 `git.js` 的純函式 `pickAutoRestore(state)` 決定：有進行中的操作、`backupsBlocked(state)`、最前面的備份不是 `saved/`、或操作名稱是 `reset`、`checkout` 時回 `null`（不放回）。`afterSequence` 在操作的鎖裡面自己呼叫 `loadState`，不經過 `inProgress` 與 `settleLoaded`，所以靠它擋住：這一次讀到 `backupsUnknown`、或有 `duplicates`、`backupConflicts` 時不自動放回，所有 ref 不動，訊息是原本的結束訊息加一行 `Could not read the backups. Your changes have not been put back.`（讀取失敗）或 `Your changes have not been put back.`（有同名的備份）；之後讀取成功，提示列照原本的規則提供 `Restore Changes`。
5. `loadState` 只讀不寫：讀 `apply/` 與 `discarded/`，依 `<操作>-<代號>` 分成三類回傳。`loadState` 與 `settleLoaded` 在匯入 Herdr 的 `gitactions.js` 裡，測試匯入不了，所以邏輯放在三個可以直接測的函式，`gitactions.js` 只負責串接：`git.js` 的 `classifyBackups(apply, discarded)`（純分類，回傳 `{ backups, discarded, duplicates, backupConflicts }`）；`gitflow.js` 的 `readBackupRefs(run)` 與 `readDiscarded(run)`（成功回 `{ ok: true, items }`，失敗回 `{ ok: false, failed }`，不回空陣列）、`reconcileDuplicates(run, duplicates)`（做第 6 點第 1 步，回傳 `{ settled, conflicts }`）。三類是：正常的項目；同代號、雜湊相同的一對（`duplicates`，搬移被打斷）；同代號、雜湊不同的一對（`backupConflicts`）。後兩類都不放進可以操作的 `backups` 與 `discarded`。兩邊的讀取任何一邊失敗（含逾時）都不能當成「沒有備份」，也不能只拿成功的那一邊去分類（否則 `apply/` 讀不到時，同代號、雜湊不同的 `discarded/` 會被當成普通備份而出現按鈕）：這一次的備份狀態算讀取失敗：`loadState`（只拿到 `root`，不碰面板）回傳 `backupsUnknown: true`、`backupsError`（失敗的指令與輸出）與空的四個清單；`applyState` 把 `repo.backupsUnknown` 與 `repo.backupsError` 寫進面板，四個清單保留面板上一次完整讀到的（第一次就失敗則是空的）。保留下來的清單只用來顯示，不能拿來寫入：任何會改 ref 或工作目錄的流程都只認「這一次讀取成功」的結果。`backupsUnknown` 編進輪詢指紋（`withText`），成功與失敗的指紋一定不同，所以「成功→失敗」與「失敗→成功」各重新整理一次；持續失敗時指紋不變，不會反覆重新整理。`settleLoaded` 不做任何收尾，提示列不提供任何備份的按鈕並顯示 `Could not read the backups.` 與 git 的原文，`inProgress(repo)` 為真；下一次讀取成功就恢復。`loadState` 與 `freshStart`（D7）都用嚴格的 `readBackupRefs` 讀 `apply/`，模組裡沒有把讀取失敗當成空清單的讀法。提示列（`progressPanel`）在看快取的 `repo.backup` 是哪個階段之前，先看 `backupsBlocked(repo)`：成立時顯示警告（讀取失敗是 `Could not read the backups.` 加 git 的原文，同名的備份是第 7 點的說明），不畫 `Restore Changes`、`Move Backup to Stash List`、`Done`、`Delete Backup` 這些按鈕，也不顯示快取的備份說明（它的階段可能已經過期）。這時如果 git 回報有真的操作在進行（`repo.progress`），警告下面照常顯示那個操作的標題、`Continue`／`Skip`／`Abort` 與衝突檔案列：Kay 照 JetBrains 決定，進行中的 rebase、merge 一律可以繼續或放棄。這幾處共用 `git.js` 的兩個純函式：`backupsBlocked(state)`（`backupsUnknown`、有 `duplicates` 或有 `backupConflicts` 時為真；`inProgress`、`progressPanel`、`afterSequence` 都用它，`doneFlow` 與 `stashFlow` 開頭也用它擋一次）與 `backupsFingerprint(state)`（指紋裡備份的那一段）。
6. 被打斷後的收尾都在既有的 `settleLoaded` 裡、同一把 `view.busy` 鎖底下做（輪詢本身不改任何 ref）；進入的條件從「有 `applying/` 的備份」放寬成「有 `duplicates` 或有 `applying/` 的備份」。依序：
   1. 對每一對 `duplicates`（`reconcileDuplicates`）：先用 `rev-parse -q --verify` 確認 `apply/` 那個 ref 仍指向同一個雜湊（讀取之後可能有操作把它移走，那時 `discarded/` 是唯一的一份），不是或讀不到就把這一對列進 `backupConflicts`、不刪；是的話 `update-ref -d <discarded 的 ref> <oid>` 把搬移做完。成功：只剩 `apply/` 那一份，回到 `backups`（照原本的排序放回去）。失敗：這一對改列進 `backupConflicts`，不當成普通的 `applying/`（否則 `Move Backup to Stash List` 只會處理 `apply/` 那一份，`discarded/` 的又會冒出來）。
   2. 對 `applying/` 的備份跑既有的 `settleApplying`；要看的是 `backups` 裡所有 `applying/` 的項目，不只是排在最前面的 `state.backup`（同時有一份較新的 `saved/` 時，`applying/` 會排在後面）。操作名稱是 `reset`、`checkout` 而且確認工作目錄沒有變時，它把備份搬回 `discarded/`（不是 `saved/`），回報 `outcome: "discarded"`；`settleLoaded` 這時把它從 `state.backups` 拿掉（`backup` 換成下一份或 `null`）、併進 `state.discarded`，並與 `saved` 一樣清掉 `uncertainHash` 相符的訊息。搬回去的 `update-ref <discarded 的 ref> <oid>` 不帶舊值，但走到這裡時同代號的 `discarded/` 要嘛不存在、要嘛已經在上一步被刪掉，雜湊不同的那種在第 5 點就被排除了，不會到這一步，所以不會蓋掉另一份。
7. 輪詢指紋把 `duplicates` 與 `backupConflicts` 合在一起算，只看底下那一對 ref 與雜湊（`[apply 的 ref, 雜湊, discarded 的 ref, 雜湊]` 排序後編碼），不分這一對當下被歸在哪一類。否則刪除一直失敗時，`settleLoaded` 存下的是「在 `backupConflicts`」，三秒後只讀的 `loadState` 又回報「在 `duplicates`」，指紋永遠不同，`poll()` 會每三秒重新整理一次、反覆搶 `view.busy`。使用者在終端機刪掉其中一個 ref 後指紋會變，畫面自動更新。
   有 `backupConflicts` 時 `inProgress(repo)` 為真（與直接查 `refs/aidea/apply/` 的 `freshStart` 一致，選單項目直接停用，不是點了才被拒絕），其他正常的 `discarded/` 備份也不提供 `Restore Changes`／`Delete Backup`，只列出來。
   `backupConflicts` 顯示在提示列：`Two backups share the name <操作>-<代號>.`，下面列出兩個 ref 與各自的雜湊，以及 `Remove one of them from a terminal: git update-ref -d <ref>`；不提供任何按鈕。兩個 ref 都原封不動。

`Delete Backup`：確認視窗（標題 `Delete Backup`，內容 `The discarded changes in <ref> cannot be recovered after this.`，按鈕 `Delete`），確認後 `gitflow.js` 的 `deleteDiscarded(run, backup)` 跑 `git update-ref -d <ref> <雜湊>`（帶雜湊，備份已經被換掉就不刪）。面板只刪這一次讀取成功、仍在 `repo.discarded` 裡的那一份；失敗時訊息區 `Delete Backup failed.` 加指令與 git 的原文。

同時可以有好幾份，互不影響。

### D3b 未追蹤檔案檢查（`gitflow.js` 的 `untrackedInTheWay(run, target)`）

`git reset --hard` 會直接覆蓋目標提交裡有、而工作目錄裡是未追蹤的同名檔案；實測 `git switch --discard-changes` 會覆蓋被忽略的檔案。`git stash create` 不收未追蹤的檔案，所以動手前自己擋。原則：不確定就拒絕。

1. `git ls-files --others --directory --no-empty-directory -z`（不帶排除規則，被忽略的也算；整個都未追蹤的資料夾只輸出一項，結尾帶 `/`，所以 `node_modules/` 不會被展開成幾萬行）。
   另外 `git ls-files --stage -z` 取出目前索引裡模式是 `160000` 的路徑（子模組），每個都當作一個巢狀 repo 的資料夾項目（`<路徑>/`）加進清單：上層的未追蹤清單與 `git stash create` 都看不到子模組裡的修改。
   清單是空的就通過。
2. `git ls-tree -r -z <目標>` 列出目標的路徑與模式，分成兩類：一般路徑；模式是 `160000` 的路徑（目標在那裡是子模組）。不遞迴時 git 對目標的子模組 `P` 只會確保 `P` 是一個資料夾，不往裡面寫；但 `P` 或它的上層如果現在是未追蹤的普通檔案，git 會把那個檔案刪掉（實測）。
3. `git.js` 的純函式 `pathClashes(untracked, targetPaths)`。比對前兩邊都先過 `git.js` 的 `foldPath(text)`（macOS 預設的檔案系統不分大小寫，未追蹤的 `name` 與目標的 `Name` 是同一個檔案；在分大小寫的系統上會多擋，可以接受）。只做 NFC 加轉小寫不夠：檔案系統把 `s` 與 `ſ`、`σ` 與 `ς`、`ß` 與 `ss` 也當成同一個路徑（實測 `reset --hard` 會覆蓋），而 JavaScript 的 `toLowerCase` 不會把它們變成一樣。JavaScript 沒有內建的 Unicode case folding，`foldPath` 用這個組合逼近完整的 case folding：`normalize("NFD")` → `toLowerCase()` → `toUpperCase()` → `toLowerCase()` → 把 `ς` 換成 `σ` → `normalize("NFC")`（中間轉大寫會把 `ſ` 變成 `S`、`ß` 變成 `SS`；最後一步是因為 `toLowerCase` 會依位置把字尾的 `Σ` 轉成 `ς`）。它與檔案系統實際用的對照表不保證逐字相同，方向是寧可多擋；已知的落差列為限制（Risks）。檔名與上層資料夾的比對都用它；交回 git 的路徑一律用原始字串。回傳兩類：
   - **確定擋路**：未追蹤的檔案等於目標的某個路徑；未追蹤的檔案是目標某個路徑的上層（目標要在那裡放資料夾）；目標的某個路徑是未追蹤項目的上層（目標要在那裡放檔案）。
   - **要展開的資料夾**：未追蹤的資料夾項目（結尾 `/`）底下有目標的路徑。
   - 資料夾項目去掉結尾的 `/` 之後等於目標的一般路徑（目標要在那裡放檔案）：確定擋路。
   - 對目標的子模組路徑 `P` 規則不同：未追蹤的**檔案**等於 `P` 或是 `P` 的上層：確定擋路。未追蹤的**資料夾**是 `P` 的嚴格上層：要展開。資料夾項目等於 `P`（包含目前索引裡的同一個子模組、或那裡本來就有的未追蹤資料夾）：不擋，git 不會動裡面的東西。
4. 對每個要展開的資料夾再跑 `git ls-files --others -z -- :(literal)<資料夾>`（資料夾名稱可能含 `[`、`*` 等 pathspec 的特殊字元，沿用 `git.js` 的 `literal`）並重做第 3 步。這個指令不帶 `--directory`，一般的子資料夾會完全展開成檔案，只有巢狀的 git repo 會以結尾 `/` 的項目回來（可能是原本那個資料夾本身，也可能是它裡面的某一層，例如展開 `a/` 得到 `a/nest/`；實測）。所以展開之後只做一輪：重做第 3 步時任何落進「要展開的資料夾」的結尾 `/` 項目都不再展開，一律算確定擋路。（目標在 `a/nest` 是子模組時，`a/nest/` 等於 `P`，依第 3 步不擋，不會誤擋。）子模組的項目不展開，直接算確定擋路（目標要把子模組的位置換成檔案，或要往裡面寫）。展開時把 git 給的原始路徑交回 git，正規化後的字串只用來比對。
5. 任一指令失敗，或輸出可能不完整：當作擋路（`failed`，不動 repo）。Herdr 的 `exec` 只回 `code`、`stdout`、`stderr`，沒有截斷標記，所以不靠它回報：`git.js` 的 `outputMayBeCut(stdout)` 自己算 `stdout` 的 UTF-8 位元組數，達到 7 MiB（`OUTPUT_LIMIT`）就當成可能不完整。位元組數只用字串方法逐字算（Herdr 跑 mod 的引擎沒有 `TextEncoder`，實機發現）。`exec` 拒絕時 `gitRunner` 本來就回 `code: -1`，同樣走失敗。實機用 15,340,000 位元組的輸出試過：`exec` 沒有拒絕，回結束碼 0，由 7 MiB 的檢查擋下；輸出是不是在 8 MiB 被截斷，從外面看不出來。這些讀取都經過 `readListing`：`ls-files --others`、`ls-files --stage -z`（一律讀、一律檢查大小，所以沒有未追蹤項目而索引極大時也會拒絕）、`ls-tree` 與展開資料夾的 `ls-files`。

`Force Checkout` 也先跑同一個檢查，對計畫的每一個 `targets` 各做一次（D4）。

**子模組**：`gitflow.js` 自己在呼叫執行函式時把 `-c submodule.recurse=false` 加在參數最前面：`resetTo` 的 `reset`（四種模式都加）、`undoDrop` 的 `reset --keep`，以及 `runPlan` 裡含 `-C` 或 `--discard-changes` 的 `switch` 步驟（`Force Checkout` 與 `Drop Local Commits`）；一般的切換、新分支、分離 HEAD 的步驟照原樣跑。不寫進計畫的 `steps`（`forcePlan` 找 `switch` 的位置不受影響），也不靠 `gitRunner` 的選項（測試用的執行函式沒有那個選項，保護就測不到）。`submodule.recurse=true` 時 git 會連子模組的工作目錄一起重設，而上層的 `git stash create` 不含子模組裡的修改。關掉遞迴只保住「目標在那個位置仍是子模組」的情況；目標要把子模組的位置換成普通檔案時，git 不遞迴也會把那個資料夾清掉（實測），這由上面第 1 點把子模組當成擋路項目來擋。

範圍：不遞迴只適用上面這些指令；`Drop Commit` 與 `Rebase onto Remote` 的 rebase、`applyWithChangesSaved` 照使用者的 `submodule.recurse` 跑。未追蹤檔案與「目標要替換子模組的位置」的檢查只在 `Hard` 重設與 `Force Checkout` 做。`Keep` 重設、`Undo`、沒有走到 `Force Checkout` 的 `Drop Local Commits`、`Drop Commit`、`Rebase onto Remote` 不跑 D3b，照 git 的行為，與既有的一般 `Checkout` 和 JetBrains 相同（D0；列為已知限制）。

### D3c 失敗之後備份留不留（`gitflow.js` 的 `settleDiscard(run, backup, head)`）

指令回報失敗不代表沒有改動：`post-checkout` hook 失敗、逾時或被中斷（結束碼 `-1`）時，工作目錄可能已經被改寫。規則：

- 只有三件事都確認了才移除備份：HEAD 的身分與動手前相同；再做一次 `git stash create`，它的工作目錄樹與索引樹和備份的兩棵樹相同（既有 `smartCheckout` 裡 `sameAsBackup` 的做法，抽成共用函式）。
- 其餘情況（不同、查不出來）一律保留備份，訊息裡寫出 ref 與雜湊；它會照 D3a 出現在提示列。
- 指令的結束碼是 `-1`（逾時或被中斷）時呼叫端直接保留備份，不做比對。

### D4 `Force Checkout`

`runSteps` 在第一步被已追蹤檔案的修改擋住時，訊息區的按鈕是 `Smart Checkout`、`Don't Checkout`、`Force Checkout`；`Force Checkout` 的說明文字 `Checkout and overwrite local changes`（JetBrains 原文）。計畫會移動既有分支（D6 的 `Drop Local Commits`，計畫帶 `moves`）時不提供 `Smart Checkout`。被未追蹤的檔案擋住時維持現狀，三個按鈕都沒有。

流程（`gitflow.js` 的 `forceCheckout(run, plan, { head, token }, isDir)`）：

1. 起點檢查（同 D3 第 1 步；`head` 是訊息出現時的 HEAD 身分；`freshStart` 自己的讀取失敗時回 `failed`，帶 git 的輸出）。計畫帶 `expect` 時（D6）另外用 `gitflow.js` 的 `refsUnchanged(run, { local, remote, localHash, remoteHash })` 確認 `refs/heads/<moves>` 與 `expect.remoteRef` 的雜湊沒變（讀取失敗算「變了」），變了回 `{ outcome: "changed" }`。`expect` 缺 `remoteRef` 或計畫缺 `moves` 時直接回 `failed`：不備份、不切換（只確認一半的話，遠端分支被移動了也看不出來）。
2. 未追蹤檔案檢查（D3b），對計畫的每一個 `targets` 各做一次：`checkoutPlan` 的每種計畫都多帶 `targets`，列出每一步會把工作目錄寫成的那棵樹（本地分支是 `refs/heads/<名稱>`、遠端分支與標籤是完整 ref、提交與 D6 是雜湊；不用短名稱，避免同名的標籤）。`detachPlan` 是 `[雜湊]`，`newBranchPlan` 是 `[起點]`（呼叫端傳的是提交雜湊或完整 ref）。`forceCheckout` 一開始就檢查 `plan.steps` 的第一步與 `plan.targets` 都是非空陣列（`validForcePlan`），缺了直接回失敗，絕不跳過未追蹤檔案檢查。「同名本地分支落後遠端」的計畫有兩步（先切到本地分支、再快轉到遠端），所以是兩個：只檢查最後的遠端那棵樹會漏掉只存在於本地分支那棵樹裡的檔案（實測：被忽略的同名檔案在第一步就被覆蓋）。
3. `git stash create`；失敗就停。輸出不是空的：存成 `refs/aidea/discarded/checkout-<代號>`。
4. 第一步改成強制：`forcePlan(plan)`（`git.js`）在 `steps[0]` 的 `switch` 後面插入 `--discard-changes`，其餘步驟不變；用既有的 `runPlan` 跑（第一步因此帶 `-c submodule.recurse=false`，D3b）。
5. 第一步回報失敗：照 D3c 決定備份留不留。之後的步驟失敗（已經切過去）：備份保留。

沒有額外的確認：JetBrains 沒有，而且這裡有備份。結果訊息與一般切換相同（`plan.note`），備份由 D3a 的提示列顯示。其餘結果的訊息區：

- `moved`：`HEAD has changed since the message was shown. Nothing was changed.`
- `not-clean`：`An operation is in progress. Nothing was changed.`
- `changed`（D6）：`<本地> or <遠端分支短名稱> has changed. Nothing was changed.`
- `untracked`：`Checkout blocked by untracked files. On <位置>.`，內容列出檔案，下一行 `Move or remove them, then checkout again.`
- 失敗：照現有的 `Failed. On <位置>.`／`Switched to <位置>, but the next step failed.`，加指令與 git 的原文，備份保留時加上 ref 與雜湊。

`Checkout Revision`、新分支被擋住時走的是同一個 `runSteps`，所以都有 `Force Checkout`。

### D5 `Drop Commit`

確認：既有的確認視窗，標題 `Drop Commit`，內容 `Do you want to drop 1 commit from the <分支> branch?`（JetBrains 原文的單數形），按鈕 `Drop`。點選單項目時記 `view.pending = { kind: "drop", token, root, request: { branch, hash, subject }, at }`，答案由 D2 的 `takeAnswers` 接回。

分層：

- `gitflow.js` 的 `dropChecks(run, { branch, hash }, isDir)`（純 git，可測）：起點檢查（目前分支仍是 `branch`、`freshStart` 通過）；重新確認 D1 的三項（祖先、受保護、之後的合併提交）；回 `{ ok: true, oldHead }` 或 `{ ok: false, reason }`。`freshStart` 或這三項的讀取失敗時 `reason` 是 `failed`，帶失敗的指令與 git 的輸出。
- `gitactions.js` 的 `dropFlow(view, cx, repo, request, { saved })`（面板的控制流程）：
  0. 面板被鎖住時拒絕（D7），標題 `Could not Drop Commit`，下一行 `An operation is in progress. Nothing was changed.`。
  1. `dropChecks`。不通過：訊息區 `Could not Drop Commit` 加原因（分支換了是 `<分支> is no longer checked out. Nothing was changed.`；讀取失敗是 `Could not check the commit` 加 git 的原文）。
  2. 執行 rebase：`saved` 為假用既有的 `applyChange`，為真用 `applyWithChangesSaved`；`op: "rebase"`，`args` 是 `git.js` 的 `dropArgs(hash)`：`["rebase", "--merge", "--no-autostash", "--onto", "<雜湊>^", "<雜湊>"]`，`label` 是 `<短雜湊>`。
  3. 依結果顯示（下表）。除了「乾淨完成」之外都交給既有的 `showApplied`；為此 `runApply` 拆成「執行並回傳結果」與「顯示」兩步，既有呼叫端行為不變。

| 結果 | 顯示 |
| --- | --- |
| 乾淨完成（`done`） | 訊息區（`info`）`Dropped 1 commit`，下一行 `"<主旨，40 字截斷>"`，按鈕 `Undo`；不寫雜湊（與 JetBrains 的通知相同） |
| 收起修改後完成並放回（`done-restored`） | 同上，另加既有的「修改已放回」那幾行（含只存在索引裡的內容的說明） |
| 完成但放回有衝突或備份留著 | 既有的放回畫面；標題前加 `Dropped 1 commit.`，沒有 `Undo`（工作目錄還沒整理完） |
| 被未提交的修改擋住 | 既有的 `Show Files`／`Stash Changes and Retry`，但 `Stash Changes and Retry` 接的是 `dropFlow(…, { saved: true })`，所以檢查會重做、完成後一樣有 `Undo` |
| 停在衝突 | 既有的 rebase 提示列。`Continue` 完成後顯示 rebase 一般的完成訊息，沒有 `Undo`；`Abort` 回到原狀 |
| 其他失敗 | 既有的 rebase 失敗訊息 |

`Undo`（`gitflow.js` 的 `undoDrop(run, { oldHead, newHead, branch }, isDir)`），依序：

1. 起點檢查：目前分支仍是 `branch`、`git rev-parse HEAD` 等於 `newHead`、`freshStart` 通過。不符合：訊息區 `Cannot undo drop`，下一行 `Repository has already been changed`；`freshStart` 的讀取失敗則照第 3 步的失敗顯示。
2. `git diff --cached --quiet`。有已暫存的修改：`Cannot undo drop`，下一行 `Unstage or commit the staged changes first`。（`git reset --keep` 會把索引改回提交的內容，只存在索引裡的版本會不見。）
3. `git -c submodule.recurse=false reset --keep <oldHead>`。失敗：`Undo drop failed` 加 git 的原文。成功：狀態列 `Drop undone`。

`Cannot undo drop`、`Repository has already been changed`、`Undo drop failed` 是 JetBrains 的原文；其餘是自己訂的。

### D6 遠端分支 `Checkout`，同名本地分支有自己的提交

`remoteCheckoutPlan` 在 `ahead > 0` 時回傳 `{ choose: { local, remote, ahead, localHash, remoteHash } }`，不再回傳步驟。`checkout()` 先看 `choose`（它沒有 `steps`），不切換，把 `remoteRef`（被點的遠端分支的完整 ref 名稱，取自 git 讀到的 ref，不由短名稱拼出來）加進這份選擇，訊息區（`info`）：

- 標題 `Checkout <遠端分支短名稱>`
- 內容 `Local branch '<本地>' has commits that do not exist in '<遠端分支短名稱>'. Rebase '<本地>' onto '<遠端分支短名稱>', or drop local commits?`
- 按鈕 `Rebase onto Remote`、`Drop Local Commits`、`Cancel`

標題、內容、按鈕都是 JetBrains 的原文與順序。本地分支就是目前分支、而且與遠端分支不是同一個提交時也一樣詢問（遠端分支列的 `Checkout` 只在兩者是同一個提交而且就是目前分支時停用，既有行為）。

兩個會動手的按鈕，按下時與之後每一次重試（`Stash Changes and Retry`、`Force Checkout`）都用 `gitflow.js` 的 `refsUnchanged` 重新讀 `refs/heads/<本地>` 與 `remoteRef` 的雜湊，與詢問時的 `localHash`、`remoteHash` 不同（或讀不到）就不做事，訊息區 `<本地> or <遠端分支短名稱> has changed. Nothing was changed.`

- **`Rebase onto Remote`**：一個指令 `git rebase --merge --no-autostash <remoteHash> <本地>`（`git.js` 的 `rebaseOntoArgs(remoteHash, local)`；JetBrains 也是把分支名稱交給 rebase，由它切過去）。走與 D5 相同的分層：`gitactions.js` 的 `rebaseOntoFlow(view, cx, repo, request, { saved })`，`op: "rebase"`，`label` 是遠端分支的短名稱。不另外先 `git switch`，所以沒有「切換被擋住之後 rebase 被忘掉」的情況。
  - 完成：`Rebased <本地> onto <遠端分支短名稱>.`，repo 在 `<本地>` 上。
  - 被未提交的修改擋住：repo 留在出發的分支，`Show Files`／`Stash Changes and Retry`（重試接回 `rebaseOntoFlow`）。
  - 停在衝突：既有的 rebase 提示列。**`Abort` 之後 repo 在 `<本地>` 上、`<本地>` 回到原本的提交，不會回到出發的分支**（git 的行為，實測；rebase 記的是 `<本地>`）。訊息區照既有的 `Rebase aborted. On <本地>.`。
  - 用 `Stash Changes and Retry` 收起來的修改，在 rebase 完成或 `Abort` 之後放回到 `<本地>` 上（既有的自動放回；JetBrains 也是在切過去之後放回）。出發的分支不是 `<本地>` 時，`Stash Changes and Retry` 的說明文字加一句 `Your changes will be put back on <本地>.`
- **`Drop Local Commits`**：`git.js` 的 `dropLocalPlan({ local, remote, remoteRef, localHash, remoteHash })` 回傳計畫 `{ steps: [["switch", "--no-track", "-C", "<本地>", "<remoteHash>"]], targets: ["<remoteHash>"], moves: "<本地>", expect: { local: localHash, remote: remoteHash, remoteRef }, note: "Switched to <本地> and reset it to <遠端分支短名稱>. It was at <原本的短雜湊>" }`，交給 `runSteps`（`switch -C` 那一步帶 `-c submodule.recurse=false`，D3b）。對應 JetBrains 的 `git checkout -B`。起點用確認過的雜湊並帶 `--no-track`：實測 `switch -C <本地> <遠端 ref>` 會把本地分支原本的上游改成那個遠端分支，之後推送的目的地會跟著變；這樣做分支的上游設定完全不動（原本沒有上游的仍然沒有，第一次 `Push…` 會照 3a 的做法設好）。被未提交的修改擋住：只有 `Force Checkout` 與 `Don't Checkout`（D0）；`Force Checkout` 會先確認 `expect`（D4 第 1 步）。本地分支原本的提交仍在 reflog 裡，訊息裡的雜湊可以用來找回（`git branch <名稱> <雜湊>`）。
- **`Cancel`**：關掉訊息。

相同提交、本地只落後的兩種情況不變。

### D7 鎖與起點檢查

- 新的入口都先過 `locked(view, repo)`，執行時用 `guarded`（在 `try` 裡 `begin`）／`finish`，與既有操作同一把鎖。視窗開著時面板不上鎖；答案回來時才檢查。
- 答案（reset、`Drop Commit`、`Delete Backup`）回來時面板被鎖住：拒絕，不動 repo，內容是 `An operation is in progress. Nothing was changed.`（`Drop Commit` 的標題是 `Could not Drop Commit`，下一行同一句）。鎖是 `view.busy`（另一個操作在跑）或等待選擇的 Smart Checkout（`repo.smart`）時，拒絕寫在狀態列，不蓋掉訊息區（Smart Checkout 的 `Keep Changes`／`Roll Back` 要留著）；`view.busy` 時同一句也記在鎖上，`finish()` 在那個操作結束後把它接回狀態列（`<狀態> · <拒絕>`，每一句只出現一次），不被操作自己的完成訊息蓋掉。其餘情況（有操作進行中、備份被擋住）寫在訊息區。
- 面板的 `repo.progress` 是輪詢來的，可能落後終端機幾秒。所以會丟東西的流程在 `gitflow.js` 裡自己再確認一次（`freshStart(run, head, isDir)`）：`git symbolic-ref -q HEAD` 與 `git rev-parse HEAD` 組出的 HEAD 身分和預期相同；既有的 `cleanStart`（沒有未合併的檔案、沒有 `MERGE_HEAD` 等、沒有 rebase）；`refs/aidea/apply/` 底下沒有 `applying/` 或 `restoring/` 的備份（用嚴格的 `readBackupRefs(run)` 讀）。`freshStart` 自己的任何讀取失敗都回 `failed`（帶失敗的指令與 git 的輸出）、不放行，`resetTo`、`forceCheckout`、`dropChecks` 把它當成失敗回報（`Reset failed. On <位置>.`、`Failed. On <位置>.`、`Could not check the commit` 加 git 的原文），`undoDrop` 是 `Undo drop failed`。`resetTo`、`forceCheckout`、`dropChecks`、`undoDrop` 都用它。D6 的兩個流程本身只確認 `refsUnchanged`，之後交給既有的 rebase 流程與 `runSteps`（入口的 `locked` 擋住輪詢看到的進行中操作）；`Drop Local Commits` 走到 `Force Checkout` 時經過 `forceCheckout` 的 `freshStart`。
- 訊息區按鈕的停用由 `git.js` 的純函式 `noticeDisabled(button, { busy, inProgress, backupsBlocked })` 決定（面板的 `noticeButtons` 只負責呼叫）：面板在執行別的操作時全部停用；按鈕預設在有操作進行中或 `backupsBlocked` 時停用，只有標了 `safe` 的（`Don't Checkout`、`Don't Reset`、`Cancel`、`Show Files` 這類不動 repo 的）例外。預設停用，新按鈕（`Force Checkout`、`Hard Reset`、`Undo`、`Rebase onto Remote`、`Drop Local Commits`）就不會漏掉。標了 `safe` 但會動 repo 的按鈕另外標 `writes`（沒標 `safe` 的本來就會停用）：`safe` 只豁免「有操作進行中」，標了 `writes` 的在 `backupsBlocked` 時一律停用。既有的 `Keep Changes`、`Roll Back` 出現時 `repo.smart` 已經擋住其他操作，標 `safe` 維持原本的行為，同時標 `writes`（它們會收進 stash、`reset --hard`、刪 ref），備份讀取失敗或有同名備份時一樣停用；它們的處理函式（`keep`、`roll`）開頭也自己檢查 `backupsBlocked`（git-script 可以直接觸發按鈕）。讀取恢復後按鈕恢復，可以繼續處理原本的 Smart Checkout。不動 repo 的 `Cancel`、`Don't Checkout`、`Show Files` 這類不受影響。
- `backupsBlocked` 時提示列仍提供進行中操作的 `Continue`／`Skip`／`Abort`（D3a 第 5 點）。

### D8 git-script

- `item` 可以點到 `Reset Current Branch to Here…` 與 `Drop Commit`；腳本執行期間（`view.scripting`）只記 `view.pending`、不開視窗，由下一步回答。沒有對應的 `pending` 就送 `reset` 或 `confirm` 步驟：回報錯誤。
- 新步驟 `{ "reset": "soft" | "mixed" | "hard" | "keep" }`：對前一步選到的提交直接走 D3（等同視窗按了 `Reset`）；`{ "reset": null }` 等同 `Cancel`。
- 新步驟 `{ "confirm": true | false }`：回答 `Drop Commit` 與 `Delete Backup` 的確認。
- 訊息區的新按鈕（`Force Checkout`、`Hard Reset`、`Don't Reset`、`Undo`、`Rebase onto Remote`、`Drop Local Commits`、`Cancel`）與提示列的 `Restore Changes`、`Delete Backup` 走既有的 `button` 步驟。
- 快照不加欄位；`docs/internals.md` 12.12 補上兩個步驟。

### D9 測試

- `tests/git.test.mjs`：`commitMenuState` 的 `reset` 與 `drop`（D1 表格每一列與優先順序）、`protectedIn`（多個遠端、遠端名稱含 `/`、`*/HEAD`）、`pathClashes`（同名、兩個方向的資料夾／檔案、無關路徑、只差大小寫、Unicode 組合形式不同、結尾帶 `/` 的資料夾項目與要展開的資料夾）、`clip`、`resetArgs`、`forcePlan`（各種第一步，含 `-c`、`--detach`、`-C`）、`dropArgs`、`remoteCheckoutPlan` 的 `choose`（相同與落後不變）、`Drop Local Commits` 的計畫（`--no-track`、雜湊起點、`moves`、`expect`）、各種計畫的 `targets`（`detachPlan`、`newBranchPlan`、兩步的計畫有兩個、`Drop Local Commits`）、`BACKUP_REF` 認得 `reset` 與 `checkout`、`discardedInfo`、`discardedRef`、`dropLocalPlan`、`rebaseOntoArgs`、`outputMayBeCut`、`foldPath`、`parseScript` 的兩個新步驟。
- 面板層（`gitactions.js` 匯入 Herdr，測試匯入不了）的判斷抽成 `git.js` 的純函式：`noticeDisabled`、`pickAutoRestore(state)`（不能放回時回 `null`）、`discardedPanel(discarded)`、`classifyBackups`、`backupsBlocked`、`backupsFingerprint`。這些在 `tests/git.test.mjs` 測，`noticeDisabled`、`discardedPanel`、`backupsBlocked` 在 `tests/gitscript.test.mjs` 也有斷言（它只匯入 `git.js`）；會動 repo 的流程在 `tests/gitflow.test.mjs`；面板的接線由實機的 git-script 驗證。實作計畫把 `tests/gitscript.test.mjs` 與 `git.js` 的純函式放在同一個 Task。
- `tests/gitflow.test.mjs`（真 repo）。下面提到 `loadState`、`settleLoaded`、`inProgress`、`afterSequence`、指紋的項目，這個檔案匯入不了 `gitactions.js`，所以分三處測：讀取與收斂用 `gitflow.js` 的 `readBackupRefs`、`readDiscarded`、`reconcileDuplicates` 接 `settleApplying`；分類、`backupsBlocked`、`backupsFingerprint`、`pickAutoRestore`、`noticeDisabled` 用上一項的純函式測；剩下的接線由實機的 git-script 驗證。另加：`freshStart` 在讀 `apply/` 失敗時回 `failed`；`refsUnchanged`（讀取失敗算變了）；`deleteDiscarded`。清單：
  - `resetTo`：四種模式的索引與工作目錄；`hard` 有修改時的備份（在 `refs/aidea/discarded/`，含已暫存的內容）與放回；乾淨時沒有備份；無關的未追蹤檔案逐位元組不變；**目標有同名檔案的未追蹤檔案、資料夾／檔案兩個方向、被忽略的檔案、只差大小寫的檔名、`ſ` 對 `s`（先探測測試目錄是否把兩者當同一個檔案，不是就略過）、巢狀 git repo 的資料夾、很大的被忽略資料夾（不展開）：拒絕或通過都照 D3b，檔案逐位元組不變**；**`submodule.recurse=true` 而且子模組裡有修改：重設後子模組裡的修改還在**；**目標把子模組的位置換成普通檔案、子模組裡有未提交的修改：拒絕，子模組裡的內容不變**；**目標在 `sub` 是子模組而工作目錄有未追蹤的普通檔案 `sub`、或未追蹤資料夾底下的 `a/sub`：拒絕，檔案不變**；目標的子模組指向不同的提交、目標沒有這個子模組、子模組沒有初始化：通過，子模組的資料夾不變；需要展開的資料夾裡只有無關的檔案：通過；**列路徑的輸出達到 `OUTPUT_LIMIT` 而結束碼是 0：拒絕（測試用真的大輸出，不自己發明欄位）**；`keep` 被已追蹤的修改擋住（`blocked`，沒有留下備份）；**`keep` 被未追蹤的檔案擋住（`failed`，不是 `blocked`）**；**兩個分支指向同一個提交、視窗開著時換到另一個（`moved`）**；**`MERGE_HEAD` 存在但沒有未合併檔（`not-clean`，merge 狀態還在）**。
  - `forceCheckout`：備份含已暫存的修改；被擋住之後才出現的擋路未追蹤檔案（拒絕）；**本地分支純落後遠端、某個檔案只存在於本地分支那棵樹、工作目錄有同名的被忽略檔案（拒絕，檔案不變）**；**`post-checkout` hook 以 1 結束（已經切過去：備份保留）**；**執行函式回報 `-1`（備份保留）**；正常被拒絕且什麼都沒變（備份移除）；`expect` 的 ref 變了（`changed`）。
  - **`discarded/` 的備份在之後的 merge 衝突 `Abort`、`Continue` 之後還在原處、沒有被放回**；`restoreDiscarded`：成功、**被現有的修改擋住（回到 `discarded/`，不在 `saved/`）**、**`applying/` 與 `discarded/` 同代號並存：`settleLoaded` 收斂成只剩 `apply/`，工作目錄沒變時再回到單一 `discarded/`；並存時工作目錄已有修改、走 `Move Backup to Stash List` 之後 `discarded/` 不會再冒出同一份；雜湊不同時走完讀取與收尾，兩個 ref 與各自的雜湊都原封不動；刪 `discarded/` 失敗時列進 `backupConflicts`、沒有按鈕；讀 `discarded/` 失敗不當成空的；`apply/` 讀取失敗而 `discarded/` 成功（磁碟上是同代號、雜湊不同的一對）：沒有分類結果、沒有收尾的寫入；refs、HEAD、備份的雜湊都不變時「成功→失敗→成功」每次轉換指紋都不同、持續失敗指紋相同；操作 `Abort`／`Continue` 完成後那一次 `loadState` 讀取備份失敗而先前有 `saved/` 的備份：不呼叫 `restoreChanges`，沒有 `stash apply` 與 `update-ref`；同樣情況下有 `backupConflicts` 或 `duplicates`：也不自動放回；`repo.smart` 存在而且 `backupsBlocked`：`Keep Changes`、`Roll Back` 停用，直接呼叫處理函式也不執行，讀取恢復後可以再按；刪除失敗後 `loadState` 再讀一次，指紋與刪除失敗當下存的相同；有 `backupConflicts` 時 `inProgress` 為真、其他 `discarded/` 沒有按鈕；較新的 `saved/` 與較舊的 `applying/` 並存時 `applying/` 仍被收尾**；**未追蹤資料夾 `a/` 裡有巢狀 git repo `a/nest/`、目標有 `a/nest/x.txt`：拒絕，`a/nest/x.txt` 內容不變；目標在 `a/nest` 是子模組：通過**；只剩 `applying/` 而工作目錄乾淨時重新讀取（回到 `discarded/`，不是 `saved/`）、有衝突（`restoring/`）、**含只存在索引裡的內容（另存 stash）**、搬 ref 的第二步失敗；`Delete Backup`（含備份已被換掉時不刪）。
  - `dropChecks` 與丟提交：中間的提交、**最新的提交（HEAD）**、衝突後 `Abort`、被修改擋住後以 `saved` 重做、執行前條件已變（受保護分支追上來、換了分支）。
  - `undoDrop`：成功（帶著未暫存的修改）、HEAD 已移動、**有只存在索引裡的修改（拒絕，索引不變）**、有操作進行中。
  - `Rebase onto Remote` 的指令從別的分支出發：完成後在本地分支上；**衝突後 `Abort`：在本地分支上、它回到原本的提交**；收起修改後重做再 `Abort`：修改放回在本地分支上。`Drop Local Commits` 的計畫跑完的結果；本地分支就是目前分支時；**本地分支原本追蹤別的遠端分支、原本沒有上游、`branch.autoSetupMerge=false`：操作後上游設定都與之前相同**。
- `tests/gitscript.test.mjs`：新步驟與新按鈕；兩份 `discarded/` 備份時只有一組 `Restore Changes`／`Delete Backup`；沒有 `pending` 就送 `reset`／`confirm` 會報錯；先點選單項目再回答。
- `queryAncestry` 的快取（refs 變了之後重問、失敗記在 `ancestryMiss` 不進快取、`ancestryGen`）在面板層，沒有單元測試，由 git-script 實機確認。
- 視窗（`resetview.js`）沒有單元測試，靠 `herdr-app check` 與實機。
- 實機：丟棄式 repo 上用 git-script 與 Kay 手動走過；在 `pixel-hq` 的複製品上確認 reset 視窗以 560×520 開在正確的位置。實機找到單元測試抓不到的兩個問題（Herdr 跑 mod 的引擎沒有 `TextEncoder`；在 render 裡開始的流程讓面板一直鎖著）與視窗高度不夠，對應的做法寫在 D2 與 D3b。

## Risks / Trade-offs

- [未追蹤檔案檢查把被忽略的檔案也算進去、又不分大小寫，可能擋到其實無所謂的情況] → 寧可多擋；訊息列出檔案，使用者移走就能做。
- [`git ls-tree -r` 與 `git ls-files --stage` 在很大的 repo 上要列幾萬個路徑，輸出可能超過 Herdr `exec` 的上限] → `ls-tree` 只在有未追蹤項目時才跑，`ls-files --stage` 一律跑；輸出達到 7 MiB 或 `exec` 拒絕就當作擋路並說明，不會默默放行（實機上 `exec` 對 15,340,000 位元組的輸出回結束碼 0，由 7 MiB 的檢查擋下）。代價：路徑極多的 repo 不能 `Hard` 重設與 `Force Checkout`。未追蹤的那一邊用 `--directory` 收合，不會爆。
- [`Rebase onto Remote` 之後人在本地分支上，連 `Abort` 也是，收起來的修改也放回在那裡] → git 與 JetBrains 都是這樣；訊息與 `docs/spec.md` 寫明。
- [目標要替換子模組位置的檢查只涵蓋 `Hard` 重設與 `Force Checkout`] → `Keep` 重設、`Undo`、一般切換與既有行為相同，寫進 `docs/spec.md` 的已知問題。
- [`Keep` 重設、`Undo`、沒有走到 `Force Checkout` 的 `Drop Local Commits`、`Drop Commit`、`Rebase onto Remote`、一般的 `Checkout` 不檢查未追蹤的檔案：工作目錄裡被忽略、而目標有追蹤的檔案會被 git 覆蓋，沒有備份] → 與 JetBrains 相同（Kay 2026-12-14 決定，D0）；寫進 `docs/spec.md`。
- [`foldPath` 是用 JavaScript 的大小寫轉換逼近 Unicode case folding，與檔案系統的對照表不保證逐字相同] → 已知的例子（`ſ`、`ς`、`ß`、`ẞ`）有測試；方向是寧可多擋。仍有漏網的字元時後果是未追蹤檔案被覆蓋，寫進 `docs/spec.md` 的已知問題。
- [`Drop Local Commits` 不設上游] → 寧可不動設定；沒有上游的分支第一次推送時會設。
- [`Hard` 重設後 `Restore Changes` 可能與新的位置衝突] → 走既有的放回衝突處理（GP-80）。
- [`refs/aidea/discarded/` 的備份累積] → 提示列對最新的一份提供 `Delete Backup`，處理掉輪到下一份；不自動清。
- [`Drop Commit` 的條件在選單打開後、確認之前或重試之前改變] → 每次動手前 `dropChecks` 重做。
- [受保護分支只看本地的追蹤分支，可能過期] → 與 JetBrains 相同；不為此 fetch。
- [`Drop Local Commits` 丟掉的提交沒有另外留 ref] → 訊息寫出雜湊，reflog 預設保留 90 天；與 JetBrains 相同。
- [GP-39 的行為改變：原本一鍵切過去，現在多一次詢問] → 要只切到本地分支，直接在本地分支上 `Checkout`；在 `docs/spec.md` 寫明。
- [訊息區按鈕改成預設停用（`noticeDisabled`），動到既有按鈕的行為] → 既有按鈕逐一標 `safe` 或不標，會動 repo 的再標 `writes`；`tests/gitscript.test.mjs` 對現有每個按鈕在進行中時的狀態有斷言。
- [D3c 的比對要再做一次 `git stash create`，失敗時多幾個指令] → 只在失敗路徑上。

## Open Questions

- 審查第一輪 2026-12-11（Antigravity、Codex，唯讀）：Antigravity 4 Critical、5 Important、1 Minor，Codex 3 Critical、4 Important，全部採納：未追蹤檔案被 `reset --hard` 覆蓋（D3b）；失敗後誤刪備份（D3c）；備份放在 `apply/saved/` 會被自動放回、也刪不掉（D3a）；缺進行中與 HEAD 身分的即時檢查（D7）；`switch -C` 與 `Roll Back` 不相容（D0、D4、D6）；`Undo` 丟掉只在索引裡的修改（D5）；受保護分支的查詢寫錯格式、快取過期（D1）；視窗的開法、模式記在哪、`GitView` 沒有接答案的程式（D2）；`Drop Commit` 重試跳過檢查且沒有 `Undo`（D5）；`Rebase onto Remote` 切換被擋住後 rebase 被忘掉（D6 改成一個指令）；測試漏洞（D9）。
- 審查第二輪 2026-12-11（同兩位）：第一輪的發現除了未追蹤檔案檢查都確認解決。新發現 Antigravity 2 Critical、3 Important、1 Minor，Codex 2 Critical、4 Important，全部採納：路徑比對不分大小寫、巢狀 repo 與大資料夾的列法（D3b）；`submodule.recurse` 會清掉子模組裡的修改（D3b）；`Restore Changes` 經過 `apply/saved/` 會卡在那裡、又接到讀舊快取的 `restoreFlow`（D3a 改成 `restoreDiscarded`，不經過 `saved/`）；`Rebase onto Remote` 衝突後 `Abort` 是停在本地分支（D6）；`switch -C` 從遠端 ref 出發會改掉既有的上游（D6 改用雜湊加 `--no-track`）；`discarded/` 要進輪詢指紋、多份時按鈕同名（D3a）；計畫的目標要用完整 ref（D4）；規格裡 stash 清單與 `Undo` 的兩處矛盾（兩份 spec 已改）。
- 審查第三輪 2026-12-11：Antigravity 結論「可以進實作」（0 Critical、1 Important、2 Minor，都是文件註記，已補）；Codex 在額度用完前寫完報告，結論「還需要修改」，2 Critical、1 Important，附實測，全部採納：目標把子模組的位置換成普通檔案時不遞迴也會清掉子模組裡的修改（D3b 把子模組當擋路項目）；兩步的切換計畫只檢查最後那棵樹（D4 改成 `targets`，逐一檢查）；備份搬移被打斷後兩處並存沒有收斂規則（D3a 第 5、6 點）。這三項修訂沒有再送審。
- 審查第四輪 2026-12-11（Antigravity，並代審 Codex 第三輪的三項）：2 Critical、2 Important、1 Minor，全部採納：目標的子模組路徑不能整個略過，未追蹤的普通檔案擋在那裡會被刪（D3b 第 2、3 點）；收斂不能放在輪詢的 `loadState` 裡無鎖改 ref，雜湊不同時也不能進 `settleApplying`（D3a 第 5～7 點）；`targets` 補上 `detachPlan` 與 `newBranchPlan`（D4）；不遞迴的參數由 `gitflow.js` 自己加（D3b）；子模組保護的範圍寫清楚（D3b、Risks）。
- 審查第五輪 2026-12-14（Antigravity）：第四輪五項都確認已解決；新增 1 Critical、2 Important，全部採納：展開未追蹤資料夾後，裡面的巢狀 repo 會以另一個結尾 `/` 的項目回來，要算確定擋路（D3b 第 4 點）；輪詢指紋要把 `duplicates` 與 `backupConflicts` 合併，否則刪除失敗時每三秒重新整理（D3a 第 7 點）；`backupConflicts` 納入 `inProgress`，分類與收斂的邏輯放進 `git.js`／`gitflow.js` 可以直接測的函式（D3a 第 5～7 點）。
- 審查第六輪 2026-12-14（Codex）：它第三輪的三項確認已解決；新增 1 Critical、2 Important，全部採納：NFC 加轉小寫漏掉 `s`／`ſ` 這類檔案系統視為相同的名稱（D3b 第 3 點改用 `foldPath`）；`apply/` 讀取失敗被當成空的會繞過同名衝突的隔離（D3a 第 5 點，兩邊都要讀成功）；Herdr 的 `exec` 沒有截斷標記（D3b 第 5 點改成自己算輸出大小）。這三項修訂沒有再送審。
- 審查第七輪 2026-12-14（Codex）：第五、六輪的六項確認已解決（`foldPath` 用一萬八千多組名稱對照本機檔案系統沒有找到漏判）；Antigravity 同一輪也確認這六項，並在 APFS 上掃過九千多個字元。兩邊合計 0 Critical、3 Important、1 Minor，全部採納：`freshStart` 也要用嚴格的 `readBackupRefs`（D7）；提示列先看 `backupsUnknown`／`backupConflicts` 再看備份的階段（D3a 第 5 點）；D9 把面板層的函式對到能測的純函式；`backupsUnknown` 要編進輪詢指紋並由 `applyState` 寫進面板（D3a 第 5 點）；`afterSequence` 在備份讀取失敗或有同名備份時不能自動放回（D3a）。
- 審查第八輪 2026-12-14：Antigravity 結論「可以進實作」（0 Critical、0 Important、2 Minor，都是實作提醒，已寫進 D3a 與 D9）；Codex 確認第七輪都已解決，新增 1 Important，已採納：`Keep Changes`／`Roll Back` 標了 `safe` 會繞過 `backupsBlocked`（D7）。
- 審查第九輪 2026-12-14（Codex）：結論「可以進實作」，0 Critical、0 Important、0 Minor；第八輪的三項都確認已解決。它提醒的實作驗收：D9 的真 repo 測試、tasks 6.2 確認 Herdr `exec` 超過 8 MiB 時的實際行為、6.3 的 layout 驗收。
- 自己訂的字串 JetBrains 沒有對應的原文，用詞由 Kay 過目：D1 的五句停用原因與 `Could not check the commit`；`HEAD has changed since the window was opened. Nothing was changed.`；`An operation is in progress. Nothing was changed.`；`Reset blocked by untracked files.`／`Move or remove them, then reset again.`；`Reset blocked by local changes.`；`Reset successful.` 後面的 `<位置> was at <雜湊>.`；`Changes discarded by <操作> are kept in <ref>.`；`Older discarded changes: …`；`Two backups share the name …`；`Could not read the backups.`；`Your changes have not been put back.`；`Delete Backup` 與它的確認文字；`Unstage or commit the staged changes first`；`Drop undone`；`Your changes will be put back on <本地>.`；`Switched to <本地> and reset it to <遠端>. It was at <雜湊>`；`<本地> or <遠端> has changed. Nothing was changed.`；`HEAD has changed since the message was shown. Nothing was changed.`；`Checkout blocked by untracked files. On <位置>.`／`Move or remove them, then checkout again.`；`Delete Backup failed.`；`Putting your changes back failed.` 之後的 `They are still kept in <ref>.`
- 實作 2026-12-14～15（SDD，七個 Task 加最終審查與一輪修正，實機驗證在丟棄式 repo 與 pixel-hq 的複製品上）：最終審查 0 Critical、1 Important（未追蹤檔案檢查的範圍與 `Dropped 1 commit` 的內容），由 Kay 照 JetBrains 決定（Goals、D0、Risks）；實機找到單元測試抓不到的兩個問題（Herdr 跑 mod 的引擎沒有 `TextEncoder`；在 render 裡開始的流程讓面板一直鎖著）與一個版面問題（`Git Reset` 視窗高度不夠），都已修正（D2、D3b）。
- 待處理：`scriptSnapshot` 沒有放備份被擋住時的警告，有操作進行中時 git-script 看不到它；可以在快照的 `progress` 加上警告。
- 待處理：`docs/spec.md` 的 SC-02 沒有列出 `merge` 與 `push` 兩種視窗（這次之前就是如此）；補進條目即可。
- 待處理：`git.js` 的 `diffFailure` 假設 `exec` 會拒絕超過 8 MiB 的輸出；實機上回的是結束碼 0，所以很大的 diff 可能被截斷後顯示，而不是回報太大。可以改用 `outputMayBeCut` 判斷。
- 待處理：`validForcePlan` 不檢查第一步是 `switch`（所有產生計畫的地方都是 `switch`；不是的話 git 會拒絕）；可以加上這一項。
- 待處理：`repo.ancestryMiss` 沒有筆數上限（重問時刪掉那一筆、refs 變了整個清掉）；可以比照 `repo.ancestry` 的 `ANCESTRY_CACHE_MAX`。
- 待處理：reset 視窗收到不認得的 `mode` prop 時退回 `Soft`（面板一定傳合法的值）；可以改成退回 `Mixed`，與面板的預設一致。
- 待處理：`docs/spec.md` 的 GP-119、GP-128、GP-129 都是很長的單一條目；可以拆成幾條。
- 待處理：`applyWithChangesSaved` 與 `Drop Commit`、`Rebase onto Remote` 的 rebase 照使用者的 `submodule.recurse` 跑（3a 既有的程式）；留給之後的變更比照 D3b 加 `-c submodule.recurse=false`。
- 待處理：`rebase.updateRefs=true` 時 `Drop Commit` 可能連帶移動其他本地分支（rebase 既有的行為）；可以在 rebase 指令加 `--no-update-refs`，或在確認視窗說明。
