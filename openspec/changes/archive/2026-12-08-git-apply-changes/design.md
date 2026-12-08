## Context

- agita（底部 git 面板，`role: "git"`，`GitView`）目前的操作：分支的 Checkout、New Branch、Fetch，提交的 Checkout Revision、New Branch。右鍵選單由 `gitactions.js` 的 `menuItems` 組出，會改 repo 的流程在 `gitflow.js`（不匯入 Herdr，用真的暫存 repo 測），git 指令一律經 `gitRunner`（`env LC_ALL=C git …`，60 秒逾時，失敗變成結束碼 -1）。
- 同一時間只能有一個操作：`begin`／`guarded`／`finish` 鎖住 `view.busy`；Smart Checkout 的衝突選擇（`repo.smart`）未決時也鎖住（`blocked()`）。
- Smart Checkout 不用 `git stash push`：`git stash create` 做出快照並以 `refs/aidea/smart-checkout/<代號>` 留備份，`git switch --merge` 一個指令帶著修改切換，成功才移除備份；只存在索引裡的內容另用 `git stash store` 收進 stash 清單（Keep Changes 同理）。這次沿用同樣的備份原則。
- 面板每 3 秒輪詢 `git for-each-ref` 與 `git rev-parse HEAD`，輸出變了才重新整理。repo 停在 merge、cherry-pick、revert 中途時 ref 與 HEAD 可能都沒變，目前完全看不出來。
- 提交清單的每一列有 `parents`（`git.js` 的 log 解析），可以判斷 merge 提交。
- JetBrains 的做法（查 intellij-community 的 git4idea 原始碼）：
  - Log 的提交選單有 Cherry-Pick、Revert Commit；分支選單有 `Merge '<分支>' into '<目前分支>'`。沒有衝突時直接提交。
  - merge 被修改擋住：`GitMergeOperation` 跳出 Smart Operation 對話框（`Git Merge Problem`、檔案清單、`Smart Merge`／`Don't Merge`），Smart 是收起修改、合併、放回去。
  - cherry-pick／revert 被修改擋住：`GitApplyChangesProcess` 發通知「Cherry-pick failed. Your local changes will be overwritten by cherry-pick…」，動作 `Show Files` 與 `Stash Changes and Retry`（設定為 shelve 時是 `Shelve Changes and Retry`）。

## Goals / Non-Goals

**Goals:**
- 在 agita 裡完成 cherry-pick、revert、merge，含被修改擋住時與衝突時的處理，不必回終端機。
- 在終端機開始、停在中途的操作，面板也看得到、也能收尾。
- 任何會動到未提交修改的步驟之前都有備份，失敗時訊息寫明備份的 ref 與雜湊。

**Non-Goals:**
- 三方合併分頁（2b；這個 change 在每個衝突檔案保留加 `Merge…` 的位置）。
- 一次選多個提交、修改提交訊息、merge 選項、部分檔案的 cherry-pick、rebase 的操作、shelve。

## Decisions

### D1 選單與停用

| 選單 | 項目 | 指令 | 停用 |
| --- | --- | --- | --- |
| 提交 | `Cherry-Pick` | `git cherry-pick <hash>` | 提交已經在 HEAD 的歷史裡；merge 提交；面板被鎖住；有操作進行中 |
| 提交 | `Revert Commit` | `git revert --no-edit <hash>` | merge 提交；面板被鎖住；有操作進行中 |
| 分支 | `Merge '<短名稱>' into '<目前分支>'` | `git merge --no-edit <短名稱>`（見下） | 對象就是目前分支；分離 HEAD；還沒有任何提交；面板被鎖住；有操作進行中 |

- **merge 的對象用短名稱**（`feat`、`origin/feat`）：給完整 ref 時 git 的預設訊息會變成 `Merge branch 'refs/heads/feat'`（實測 git 2.50.1）。短名稱與某個標籤同名時才改用完整 ref，並自己帶 `-m`，內容照 git 的預設格式（本地分支 `Merge branch '<短名稱>'`，遠端追蹤分支 `Merge remote-tracking branch '<短名稱>'`；目前分支不是 `main`／`master` 時後面加 ` into <目前分支>`）。判斷同名用 `repo.refs` 裡的標籤。
- **「已經在 HEAD 的歷史裡」**用 `git merge-base --is-ancestor <hash> HEAD`，結果以「repo、HEAD 雜湊、提交雜湊」為鍵記在 repo 上。右鍵時開始查，查到之前 `Cherry-Pick` 停用；結果回來時只在 `view.menu` 仍是同一次開的選單時重畫。`menuItems` 讀這份記錄，所以 `git-script` 的 `menu` 步驟在挑項目之前先等這個查詢完成（D7）。
- merge 提交（`parents.length > 1`）的 cherry-pick 與 revert 都需要 `-m` 指定父提交；停用，滑鼠移上去說明原因。
- 分離 HEAD 時 merge 產生的提交不在任何分支上；停用。
- 有操作進行中（D4）時，Checkout、Checkout Revision、New Branch 也停用：`git switch` 在這時會被拒絕或把狀態弄亂。

### D2 結果

- 成功：訊息區顯示一句結果（例如 `Cherry-picked a1b2c3d onto main.`），面板重新整理。
- 有衝突：git 結束碼非 0、repo 進入進行中狀態，交給 D4；訊息區不另外顯示錯誤。
- **沒有東西可提交**（對齊 JetBrains 的「已經套用過」）：cherry-pick 或 revert 一開始就停下、沒有衝突檔案、`git diff --cached --quiet` 為 0（實測：要 cherry-pick 的修改已經在 HEAD 裡時，git 結束碼 1、留下 `CHERRY_PICK_HEAD`、0 個衝突檔案），自動執行 `git <cherry-pick|revert> --skip`，訊息區說明 `Nothing to cherry-pick: the changes of a1b2c3d are already in main.`（revert 換字）。
- 其他失敗：照現有做法顯示指令與 git 的原文。

### D3 被修改擋住

`blockedBy`（`git.js`，讀 `LC_ALL=C` 的英文訊息）擴充成涵蓋實測到的全部訊息，未追蹤優先於已追蹤（兩者並存時不提供重試）：

| 情況（git 2.50.1 實測） | 結束碼 | 訊息 | 檔案清單 |
| --- | --- | --- | --- |
| cherry-pick／revert，未暫存的修改 | 128 | `Your local changes to the following files would be overwritten by merge:` | 訊息裡，`\t` 縮排 |
| cherry-pick／revert，有任何已暫存的修改 | 128 | `your local changes would be overwritten by cherry-pick.`（revert 換字），沒有列檔案 | 改用 `git diff --cached --name-only -z` |
| cherry-pick／revert，未追蹤的檔案 | 128 | `The following untracked working tree files would be overwritten by merge:` | 只顯示訊息 |
| merge，未暫存的修改 | 2 | 同第一列 | 訊息裡，`\t` 縮排 |
| merge，有已暫存的修改 | 2 | 同第一列，後面接 `Merge with strategy ort failed.` | 訊息裡，兩個空白縮排 |
| merge，未追蹤的檔案 | 1（快轉）或 2 | `The following untracked working tree files would be overwritten by merge:` | 只顯示訊息 |

解析檔案清單的純函式同時接受 `\t` 與兩個空白的縮排。merge 的結束碼依是否快轉而是 1 或 2，判斷只看訊息，不看結束碼。

- **merge**：訊息區標題 `Your local changes to the following files would be overwritten by merge.`，列出檔案，按鈕 `Smart Merge`、`Don't Merge`。
- **cherry-pick／revert**：訊息區標題 `Cherry-pick failed. Your local changes would be overwritten by cherry-pick.`（revert 換字），按鈕 `Show Files`（展開檔案清單）、`Stash Changes and Retry`。

`Smart Merge` 與 `Stash Changes and Retry` 走同一個流程（`gitflow.js`）。開始前照 D3a 第 0 步確認起點乾淨；不乾淨時不 `reset`，剛建的 `saved/` ref 在工作目錄還沒動的情況下刪掉，回報 `<Op> did not start: another operation is in progress or files are still in conflict.`。訊息區的 `Smart Checkout`、`Smart Merge`、`Stash Changes and Retry` 按鈕在有操作進行中時停用（舊訊息留在畫面上時也按不下去）。

1. `git stash create` 做快照，`git update-ref refs/aidea/apply/saved/<操作>-<代號> <快照>` 留備份。沒有東西可收時直接重做一次操作。
2. `git reset --hard`，工作目錄與索引回到 HEAD。未追蹤的檔案不動。
3. 重做操作。
4. 操作完成：放回修改（D3a）。
5. 操作停在衝突（D4）：先不放回。備份 ref 就是「之後要放回」的記錄（D3b），進行中提示寫明「你的修改還在備份裡，操作完成或放棄後放回」。
6. 任何一步失敗：停下來，不再動工作目錄，訊息寫明失敗的指令、備份的 ref、雜湊與取回方式（`git stash apply <雜湊>`）。

逾時或被中斷（結束碼 -1）的處理比照 Smart Checkout：不再動工作目錄、保留備份並說明。

### D3a 放回修改

備份 ref 的位置就是「放回到哪個階段」的記錄，重啟後也看得出來（D3b）。搬動一律是 `git update-ref <新> <快照>` 成功後才 `git update-ref -d <舊> <快照>`。

0. **起點要乾淨**：`git ls-files -u` 是空的，而且 MERGE_HEAD、CHERRY_PICK_HEAD、REVERT_HEAD 都不存在。不乾淨（例如終端機裡 `git stash pop` 留下衝突，或 Smart Checkout 的 `Keep Changes` 之後）就不動 ref、不執行 apply，回 `not-clean`，訊息請使用者先處理現有的衝突，`Restore Changes` 仍可再按；檢查本身失敗時也不動 ref。沒有這一步時，已經存在的衝突會被當成 apply 寫入的結果，之後 `Done` 會刪掉唯一的備份（最終審查在暫存 repo 重現）。
1. 把備份 ref 從 `refs/aidea/apply/saved/…` 搬到 `refs/aidea/apply/applying/…`：表示「已經嘗試放回，結果還沒確認」。
2. `git stash apply <快照>`。
3. 沒有衝突（結束碼 0）：照「保存規則」收尾。
4. 有衝突（結束碼非 0，而且 `git ls-files -u` 不是空的）：把 ref 搬到 `refs/aidea/apply/restoring/…`，表示「已經放回，等衝突處理完收尾」，然後顯示下面的放回衝突畫面。
5. git 在寫入之前就拒絕（結束碼不是 -1，而且 `blockedBy` 認得訊息，例如備份之後使用者又改了同一個檔案，或會覆蓋未追蹤的檔案）：ref 搬回 `saved/`，回 `saved` 並附上 git 的原文。
5a. 其他失敗（結束碼非 0、沒有衝突，例如 `index.lock` 存在；或結束碼 -1）：結果不明，照「結果不明」處理。
6. 有衝突時：訊息區顯示 `Your changes conflict with the result.`，列出 `git ls-files -u` 裡的檔案、備份的 ref 與雜湊。每個衝突檔案有 `Open`、`Keep My Changes`、`Keep Committed`，整體有 `Done`。
   - 方向（實測）：`git stash apply` 的衝突裡 stage 2（`--ours`）是剛完成的結果（檔案標記 `Updated upstream`），stage 3（`--theirs`）是原本的修改（`Stashed changes`）。所以 `Keep My Changes` 取 stage 3、`Keep Committed` 取 stage 2；不沿用 D5 的 `Accept Yours`／`Accept Theirs`，免得名稱和方向相反。
   - 這個階段一律不 `git add`、不 `git restore --staged`，而是用 `git reset -q -- <檔案>` 把檔案從衝突中取出、變回未暫存（實測：`git add` 會讓檔案變成已暫存；結果刪除了檔案時 `git restore --staged` 以 `path is unmerged` 失敗）：
     - 選的那一方有版本：`git checkout --theirs|--ours -- <檔案>` 後 `git reset -q -- <檔案>`。一般情況變成未暫存的修改；結果裡沒有這個檔案時變成未追蹤的檔案，內容是原本的修改。
     - 選的那一方刪除了檔案：`git rm -f -- <檔案>` 後 `git reset -q -- <檔案>`。HEAD 有這個檔案時變成未暫存的刪除，沒有時檔案消失。
   - `Done`：仍在 `git ls-files -u` 裡的檔案（使用者在編輯器手改的）照 D5 的「可以自動標記為已解決」規則檢查；通過後 `git reset -q -- <那些檔案>`。另外，有衝突的 `git stash apply` 會讓沒有衝突、已自動合好的檔案停在已暫存（實測），所以快照動過、目前已暫存、而且不是新增的檔案也一併取消暫存，結果和沒有衝突的放回一樣。之後照保存規則收尾。不通過時列出檔案與原因。
7. **結果不明**（`applying/…`）：
   - 先看工作目錄與索引是否仍和 HEAD 相同（`git diff --quiet HEAD` 結束碼 0，而且 `git ls-files -u` 是空的）。相同表示什麼都沒放回：ref 搬回 `saved/…`，顯示 `Restore Changes`，訊息附上失敗的指令。
   - 不相同（或檢查本身失敗）：不知道放回了多少，不提供 `Restore Changes` 也不提供 `Done`。訊息寫明備份的 ref、雜湊、取回方式，以及按鈕 `Move Backup to Stash List`：`git stash store -m "aidea: before <操作>" <快照>` 成功後才刪除 ref。這樣備份永遠不會只靠一個要被刪掉的 ref 保存。
8. **保存規則**（放回成功與 `Done` 共用）：
   1. 從備份本身算出「只存在索引裡的內容」：`git diff --name-only -z <快照>^ <快照>^2` 與 `git diff --name-only -z <快照>^2 <快照>` 的交集（第 2 步之後索引已經清掉，不能再從工作目錄算）。
   2. 有的話，`git stash store -m "aidea: before <操作>" <快照>` 收進 stash 清單，訊息區說明是哪一筆。
   3. 上一步成功（或不需要）才 `git update-ref -d <備份 ref> <快照>`。

### D3b 備份就是記錄

面板讀取 repo 時用 `git for-each-ref refs/aidea/apply/` 找出備份，依 ref 所在的位置與 repo 的狀態決定顯示什麼。所以切換了 8 個以上的 repo（記憶體裡的 repo 被釋放）或重啟 Herdr 之後，都能回到原本的步驟：

| 備份 ref | repo 的狀態 | 顯示 |
| --- | --- | --- |
| `saved/…` | 操作進行中 | D4 的進行中提示，加一句「你的修改還在備份裡，操作完成或放棄後放回」；`Continue`／`Skip`／`Abort` 完成後自動放回（D3a） |
| `saved/…` | 沒有進行中的操作 | `Your changes from before <操作> are saved in <ref>.`，按鈕 `Restore Changes`（D3a） |
| `applying/…` | 任何 | D3a 第 7 步「結果不明」：依工作目錄是否和 HEAD 相同，搬回 `saved/…` 或顯示 `Move Backup to Stash List` |
| `restoring/…` | `git ls-files -u` 不是空的 | D3a 第 6 步的放回衝突畫面 |
| `restoring/…` | `git ls-files -u` 是空的 | 同一個畫面，只剩 `Done`（例如每個檔案都已經選了一邊，或在終端機處理完了） |

- `restoring/…` 只在起點乾淨（D3a 第 0 步）的 `git stash apply` 留下衝突之後才會出現，所以這時的 `Done` 不會刪掉還沒放回的修改。
- `restoring/…` 時不提供 `Restore Changes`：實測對還有衝突的索引再 `git stash apply` 會以 `needs merge` 失敗；衝突處理完之後再套用一次又會重複放回。
- 同時有多個備份（不太可能）：只處理最新的一個，訊息列出其他的 ref。

### D4 進行中狀態

- 讀取：
  - `git rev-parse -q --verify MERGE_HEAD`、`CHERRY_PICK_HEAD`、`REVERT_HEAD` 判斷是哪一種。
  - rebase：`git rev-parse --git-path rebase-merge` 與 `git rev-parse --git-path rebase-apply` 分兩次查（實測：一次給兩個時第二個被當成 revision，結束碼 128）。沒有在 rebase 時也會回傳路徑、結束碼 0，所以再用 `test -d` 確認目錄存在。
  - 衝突檔案：`git ls-files -u -z`（同時拿到每個檔案有哪些 stage，D5 要用）。
  - 名稱：merge 的對象從 `MERGE_MSG` 的第一行取（`Merge branch 'feat'` 之類），讀不到時顯示 `MERGE_HEAD` 的短雜湊；cherry-pick、revert 只顯示短雜湊（不另外讀提交標題）。
  - rebase 先判斷：停在衝突的 rebase 也會留下 `CHERRY_PICK_HEAD`。
- 這些結果與 ref、HEAD 一起進輪詢的比對，所以終端機裡開始或結束的操作，3 秒內面板會跟上。
- 顯示：面板頂端一條提示，例如 `Cherry-picking a1b2c3d · 2 conflicted files`、`Merging feature into main · no conflicts left`；rebase 是 `Rebase in progress · finish it in the terminal`，不提供按鈕。終端機開始的多提交 cherry-pick 只顯示目前停在的那一個，`Continue` 會繼續剩下的。
- 提示下方列出衝突檔案，每列有 D5 的按鈕；整體按鈕 `Continue`、`Abort`，以及 D5 說明的 `Skip`。

### D5 衝突檔案與收尾

- `Open`：用編輯器現有的開檔要求在 aidea 編輯器打開檔案。
- `Accept Yours`：`git checkout --ours -- <檔案>` 後 `git add -- <檔案>`；`Accept Theirs` 同理用 `--theirs`。該方沒有這個檔案（`git ls-files -u` 裡缺 stage 2 或 3）時改用 `git rm -- <檔案>`。
- **可以自動標記為已解決**的檔案（`Continue` 會替使用者 `git add` 的）只有：同時有 stage 2 與 stage 3、內容是文字（前 8000 位元組沒有 NUL）、而且沒有衝突標記（行首 `<<<<<<< `、`=======`、`>>>>>>> ` 三種都沒有出現成對的區塊）。
  - 檔案兩邊都有版本、內容卻讀不到（`readTextFile` 回 null 或丟例外）時，原因是 `unreadable`（`could not be read: choose Accept Yours or Accept Theirs`，放回畫面用 Keep 的說法），一樣拒絕。這個判斷在 `gitflow.js`；`git.js` 的 `resolvable` 對 null 仍回 `deleted`。
  - 刪除類衝突（缺 stage 2 或 3）與二進位檔，工作目錄裡的檔案沒有任何標記，git 只是留下其中一方的版本；直接 `git add` 等於默默選了那一方（審查者在暫存 repo 重現：二進位檔雙方都改，直接加入並繼續，對方的內容就沒了）。這些檔案一定要使用者按 `Accept Yours`／`Accept Theirs`，或在終端機自己解決。
- `Continue`：
  1. 還沒解決的衝突檔案中，任何一個不符合上面的條件就不繼續，訊息區列出那些檔案與原因（`still has conflict markers`、`is binary: choose Accept Yours or Accept Theirs`、`was deleted on one side: choose Accept Yours or Accept Theirs`）。
  2. `git add -- <那些檔案>`。
  3. cherry-pick／revert：`git diff --cached --quiet` 為 0（解完之後沒有任何差異，例如全部選了 `Accept Yours`）時不執行 `--continue`（實測會結束碼 1 而且狀態留著），改為顯示 `Nothing left to commit after resolving.`，提供 `Skip`（`git <cherry-pick|revert> --skip`）與 `Abort`。merge 有兩個父提交，不會變成空的，不需要這一步。
  4. `GIT_EDITOR=true git <merge|cherry-pick|revert> --continue`，提交訊息用 git 準備好的。
- `Abort`：`git <merge|cherry-pick|revert> --abort`。
- `Continue`、`Skip`、`Abort` 完成而且沒有其他進行中的操作時，有 `saved/…` 的備份就接著放回（D3a）。

### D6 測試

- `git.js` 的新純函式（參數、merge 對象與訊息、`blockedBy` 的六種訊息、檔案清單兩種縮排、進行中狀態解析、`ls-files -u` 解析、「可以自動標記」的判斷、停用規則）用 `tests/git.test.mjs` 測。
- `gitflow.js` 的新流程用 `tests/gitflow.test.mjs` 的真實暫存 repo 測，至少涵蓋：
  - 三種操作的成功與衝突；要 cherry-pick 的修改已經在 HEAD 裡（自動 skip）。
  - `Accept Yours` 後 `Continue` 變成空的（cherry-pick 與 revert 各一）→ 提供 Skip，不卡住。
  - 二進位衝突、我改對方刪、我刪對方改，直接 `Continue` 都被拒絕；`Accept Yours`／`Theirs` 之後可以繼續。
  - 被修改擋住的六種情況；Smart／Retry 成功；操作停在衝突時延後放回；`Continue`、`Abort` 之後放回。
  - 放回時衝突：`Keep My Changes` 留下的是原本的修改、`Keep Committed` 留下的是結果；`Done` 之後檔案是未暫存的修改。
  - 「只存在索引裡的內容」：a.txt 暫存後又改回原文、b.txt 放回時衝突，`Done` 之後 a.txt 的暫存版本在 stash 清單裡，備份 ref 才被移除。
  - 備份 ref 在 `saved/…`、沒有進行中的操作：`Restore Changes` 放回。
  - 放回衝突：`Keep My Changes` 之後檔案是未暫存的修改；結果刪除了檔案而原本有修改時，`Keep My Changes` 之後檔案是未追蹤的、內容是原本的修改；`Keep Committed` 選了刪除的一方時檔案被刪除。
  - 放回衝突到一半「重啟」（重新讀 repo、不用記憶體裡的狀態）：回到放回衝突的畫面，不提供 `Restore Changes`；每個檔案都選完之後只剩 `Done`。
  - 放回時 `git stash apply` 失敗而沒有衝突（例如先建立 `.git/index.lock`）：ref 在 `applying/…`；工作目錄沒有被改，重讀後搬回 `saved/…` 並提供 `Restore Changes`，不提供 `Done`。
  - ref 搬到 `applying/…` 之後、`git stash apply` 執行之前中斷（直接建立 `applying/…` 的 ref 模擬）：重讀後同上。
  - `applying/…` 而工作目錄已經和 HEAD 不同：只提供 `Move Backup to Stash List`，按下後快照在 stash 清單裡，ref 才被刪除。

### D7 git-script

- `menu: "commit"` 步驟在挑項目之前先等 D1 的 `--is-ancestor` 查詢完成。
- 新增可點的按鈕：進行中提示的 `Continue`、`Abort`、`Skip`，每個衝突檔案的 `Accept Yours`／`Accept Theirs`（步驟寫檔名與按鈕），放回衝突時的 `Keep My Changes`／`Keep Committed`、`Done`，以及 `Restore Changes`。
- `scriptSnapshot` 加上進行中狀態：操作種類、對象、衝突檔案與各自的 stage、提示上的按鈕、是否有待放回的備份。

## Risks / Trade-offs

- [`git reset --hard` 清掉工作目錄] Smart／Retry 必要的一步，備份在前、失敗不再動 → 訊息一定附備份的 ref、雜湊與取回指令；備份 ref 本身就是記錄（D3b），重啟後也找得到。
- [延後放回] 操作停在衝突時，使用者在收尾之前看不到自己的修改 → 進行中提示寫明修改在備份裡。
- [自動標記為已解決只限文字檔] 二進位與刪除類衝突要多按一次 → 換來不會默默選錯一方。
- [衝突標記判斷] 檔案本來就有像標記的行 → 只認成對的區塊；仍誤判時可在終端機 `git add`，輪詢後面板跟上。
- [對齊 JetBrains 的程度] JetBrains 是右下角通知與對話框；這裡沿用 agita 的訊息區，按鈕名稱照 JetBrains。放回時衝突的按鈕名稱 `Keep My Changes`／`Keep Committed` 是這裡定的（JetBrains 在這裡開合併視窗，2b 會補）。

## Open Questions

- 外部審查第三輪 2026-12-07（兩位）：1 項成立，已修：ref 先搬到 `restoring/` 才執行 `stash apply`，失敗或中斷時重啟後會出現 `Done` 而刪掉唯一備份；改為 `saved/`、`applying/`、`restoring/` 三個階段，結果不明時保留備份，只能收進 stash 清單。
- 外部審查第二輪 2026-12-07（兩位）：4 項全部實測成立，已修：rebase 路徑分兩次查；放回衝突一律用 `git reset -q --`；備份 ref 分 `saved/`、`restoring/` 兩個位置，重啟後依位置與 `ls-files -u` 回到原本的步驟；規格的放回時機補上 `Skip`。
- 外部審查 2026-12-07（兩位）：共 6 Critical（含重複）、4 Important、3 Minor，全部實測或對照程式確認成立，已修進 D1–D7：merge 對象用短名稱；空的 cherry-pick／revert 提供 Skip 並自動 skip 已套用過的；二進位與刪除類衝突不自動加入；`blockedBy` 涵蓋六種實測訊息；放回衝突改用 `Keep My Changes`／`Keep Committed`；保存規則由 `Done` 與放回成功共用、從備份本身算索引內容；備份 ref 當記錄以應付釋放與重啟；`git-script` 等查詢完成；rebase 偵測加 `test -d`；進行中停用 New Branch；快照加進行中狀態。

- 最終審查 2026-12-08（整個分支）：1 Critical、1 Important、20 Minor。修正：起點乾淨的前提（D3a 第 0 步，`not-clean`）；git 寫入前就拒絕時搬回 `saved/`（D3a 第 5 步）；Smart／Retry 開始前同樣檢查；`unreadable` 原因；`settleLoaded` 上鎖時重畫；搬回 `saved/` 後清掉舊的「結果不明」訊息；docs/spec.md、RECIPE.md、internals 的清理。修正後的複審通過。
- 執行期間的偏離：`Done` 也把 stash apply 衝突時留在已暫存的檔案取消暫存（D3a）；`readBackups` 以 committerdate 由新到舊排序；介面比計畫多的 outcome（`wrong-phase`、`not-clean`、`applyWithChangesSaved` 的 `saved`／`failed`、`stashBackup` 的 `stored`／`failed`、`finishRestore` 的 `conflicted` 原因）；進行中提示的 cherry-pick／revert 只顯示短雜湊；`Skip` 在 cherry-pick／revert 進行中一律顯示（不只解完沒差異時），和 JetBrains 一致。
- 留下不改的：
  - `not-clean` 的文字「Resolve the conflicts in the working tree first…」在只有 `*_HEAD`、沒有衝突時用詞不準（實際上只有輪詢落後的幾秒走得到）；可改成「Finish the operation in progress or resolve the conflicts first…」。
  - `unreadable` 的判斷在 `gitflow.js`，`git.js` 的 `resolvable` 對 null 仍回 `deleted`；之後可以移進 `resolvable`。
  - 二進位判斷掃的是前 8000 個字元而不是位元組。
  - HEAD 還沒有提交、或選單開著時 HEAD 移動，`Cherry-Pick` 的祖先查詢可能一直停在查詢中，要重開選單。
  - `moveBackup` 的 `update-ref <新>` 回報 -1 但其實成功時會留下兩個 ref（不會遺失，下次讀取收斂）；放回成功後保存規則失敗時 ref 留在 `applying/`，下次讀取顯示結果不明（不會遺失）。
  - HEAD 還沒有提交時 merge 的停用原因寫「需要 checked-out 的分支」。
  - 提示列的流程只看 `view.busy`，不看 `repo.smart`（兩者實際上不會同時出現）。
  - 視窗在背景時操作完成不重讀，提示要等視窗回到前景才更新（第 1 批既有規則；實機確認時注意到）。
  - 實機沒有試過的：合併遠端分支、分離 HEAD、merge 提交的停用、`Don't Merge`、`Show Files`、未追蹤檔案擋住、`Keep Committed`、刪除類與二進位衝突、`Skip`、`Accept Yours`、`Open`、rebase 顯示、`saved/`／`applying/` 的畫面、重啟、`not-clean`、I1 的搬回。
