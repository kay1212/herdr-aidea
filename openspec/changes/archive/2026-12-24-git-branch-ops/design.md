## Context

agita 的分支右鍵選單由 `gitactions.js` 的 `menuItems(view, repo, target)` 產生：本地分支目前是 `Checkout`、`New Branch from '<名稱>'…`、merge、`Update`、`Push…`。會問問題的操作經過 `ask(view, pending, overlay)`：把問題記在 `view.pending`，開一個 `kind: "dialog"` 的彈窗（`ConfirmView` 或 `ResetView`），彈窗把答案寫進 Herdr 的 shared 狀態，面板的 `takeAnswers` 以代號與 20 秒的有效期比對後交給 `answerPending`。完成訊息與它的按鈕（例如 `Undo`）是 `repo.notice = notice(tone, title, lines, actions)`。git 一律經 `gitRunner(root)`，帶 `LC_ALL=C`，所以 git 的訊息固定是英文。

`repo.refs` 的每一筆有 `kind`、`name`（完整名稱）、`short`、`hash`、`upstream`（上游的短名稱如 `origin/main`，沒有就是空字串；遠端追蹤分支已被 prune 時仍有值）、`tracking`（上游的完整名稱）、`current`。

JetBrains 的做法查自 intellij-community master（2026-12-23）：`GitDeleteBranchOperation.java`、`GitRenameBranchOperation`、`GitNewBranchDialog.kt`、`GitRefNameValidator`、`GitBranchValidator.kt`、`intellij.vcs.git.backend.xml`、`GitBundle.properties`。git 的訊息與結束碼在 git 2.50.1 上實測。

## Goals / Non-Goals

**Goals**

- 本地分支可以在面板裡刪除與改名，用詞與流程照 JetBrains。
- 刪掉有未合併提交的分支之前，使用者先看到會丟掉哪些提交。
- 刪除之後可以復原。

**Non-Goals**

- 刪除遠端分支、刪除後的 `Delete Tracked Branch`。
- 一次刪多個分支、刪除 tag。
- `View Commits`（它的內容搬到刪除前的確認視窗）。
- 改名後的復原（JetBrains 單一 repo 時也沒有）。
- 新分支輸入列（`New Branch from…`）的名稱整理：不在這次範圍，行為不變。

## Decisions

### D0 與 JetBrains 的差異

| JetBrains | 這裡 | 原因 |
| --- | --- | --- |
| 未合併的分支直接強制刪除，之後在通知上提供 `View Commits` 與 `Restore` | 先開確認視窗列出未合併的提交，按 `Delete` 才刪；刪除後照樣有 `Restore` | Kay 2026-12-23 決定：只有訊息區的一行字不夠明顯。視窗的文字改寫自 JetBrains 刪除後那個視窗（`Branch Was Not Fully Merged`）的原文，改成現在式 |
| 完成是 IDE 的通知 | 刪除用訊息區（有 `Restore` 按鈕），改名用狀態列 | 面板既有的慣例：有按鈕的結果在訊息區，沒有的在狀態列 |
| 通知上有 `Delete Tracked Branch` | 沒有 | 刪遠端分支另一批做 |
| 受保護的遠端分支、多 repo 的回滾 | 沒有 | 這次只有本地分支，一個 repo |
| 空格換成設定裡的字元（預設 `-`） | 固定換成 `-` | 沒有設定畫面 |
| `Delete` 在沒有任何提交的 repo 停用 | 不處理 | 沒有提交時沒有分支可以按右鍵 |

### D1 選單（`git.js` 的 `branchMenuState`、`gitactions.js` 的 `menuItems`）

本地分支的選單在現有項目之後加：`Rename…`（id `rename`）、`Delete`（id `delete`）。遠端分支與 tag 不加。

`git.js` 新增純函式 `branchMenuState(ref, { blocked, inProgress })`，回傳 `{ rename: { disabled, reason }, delete: { hidden, disabled, reason } }`：

- `delete.hidden`：`ref.current` 為真（JetBrains `isEnabledForRef = !isCurrentRefInAnyRepo`，隱藏）。
- 兩項的 `disabled`：面板在執行別的操作（`Another operation is running`）或有操作進行中（`Finish the operation in progress first`），與選單其他項目相同的兩句與順序。
- HEAD 分離時兩項都可用（沒有分支是目前分支）。

被別的 worktree 簽出的分支不另外判斷：`git branch -d`／`-D` 會拒絕（`error: cannot delete branch '<名稱>' used by worktree at '<路徑>'`，結束碼 1），照 D2 的失敗顯示。JetBrains 也不檢查。

### D2 四個寫入流程共用的檢查（`gitflow.js`）

刪除、強制刪除、復原、改名都照下面的順序，任何一項不過就不寫入。

**參數一律以 `--` 隔開**：所有帶分支名稱的指令都寫成 `git branch -d -- <名稱>`、`git branch -D -- <名稱>`、`git branch -m -- <舊> <新>`、`git branch --no-track -- <名稱> <hash>`、`git branch --unset-upstream -- <新>`、`git config -- branch.<名稱>.remote <值>`，`rev-list` 與 `log` 的範圍後面也加 `--`（下面為了好讀省略不寫）。少了它，`-f` 這種名稱會被當成選項：`git branch -m old -f` 等於 `git branch -M old`，結束碼 0，把目前分支強制改名成 `old` 並蓋掉原本的 `old`（t1d 實測）。

**1. 面板的鎖**（`gitactions.js`）：每個流程在取得自己的鎖之前先看 `locked(view, repo)`。鎖住時不做，只在狀態列寫 `Another operation is running` 或 `Finish the operation in progress first`（選單停用時的那兩句），**不動 `repo.notice`**（`gitactions.js` 的 `refusedBranchOp`）；擋住它的是同一個 repo 正在執行的操作（`view.busy.root` 是這個 repo）時，原因另外加進 `view.busy.refused`，那個操作結束時接在它自己的狀態後面顯示，否則執行中的狀態列（`Running: …`）會蓋掉原因。不用既有的 `refusedWhileLocked`：它在只有 `repo.progress` 時會換掉訊息，而規格要求進行中的操作的訊息不受影響。選單當時沒鎖不代表答案回來時沒鎖，而 `guarded` 的 `begin` 會蓋掉別人的 `view.busy`。兩個答案都經 `afterRender` 才開始。

**2. repo 是不是乾淨**：四個函式都多收 `isDir`，開頭呼叫既有的 `cleanStart(run, isDir)` 並確認備份不在 `applying`／`restoring`（與 `freshStart` 相同的兩項，但不比對 HEAD）。不乾淨：`outcome: "busy"`；讀取失敗：`failed`。面板的輪詢 3 秒一次，終端機剛開始的 merge／rebase 可能還沒被看到，選單的停用擋不住。`begin` 會把 `repo.notice` 清掉，所以流程在 `begin` 之前先記下原本的訊息（`kept`），結果是 `busy` 時放回去，只在狀態列寫 `An operation is in progress. Nothing was changed.`（既有的句子）。

**3. 分支清單、所有 worktree 的 HEAD 與名稱**：

- `readBranches(run)` 跑 `git for-each-ref --format=%(refname)%00%(objectname)%00%(symref) refs/heads/`，回傳 `{ ok, items: [{ name, hash, symref }] }`（`symref` 是它指向的 ref，一般的分支是空字串）。
- `readWorktreeHeads(run)` 跑 `git worktree list --porcelain -z`，取每個 worktree 的 `branch refs/heads/<名稱>` 欄位（分離的沒有這一欄），回傳 `{ ok, names }`，並標出哪一個是這個 worktree 自己的（第一筆是主 worktree，不一定是自己；自己的 HEAD 另用 `git symbolic-ref -q HEAD` 讀：結束碼 0 是在分支上，1 是分離，照常繼續，其他是 `failed`）。這份清單包含**還沒有任何提交**的分支：`git switch --orphan Topic` 之後 `refs/heads/Topic` 不在 `for-each-ref` 裡，但那個 worktree 的 HEAD 指著它。
- 任何一個讀取失敗（含逾時）是 `failed`，顯示 git 的原文，不說成「repo 已經改變」，也不當成空的。

大小寫不分的檔案系統上，一個名稱查到的 ref 可能是另一種拼法的那一個（t1d、t2n 實測，git 2.50.1）：`Feature` 被改名成 `feature` 之後舊拼法仍然解析得到；`MyCase` 在 `packed-refs` 裡而 `MYCASE` 是鬆散的 ref 時，清單同時有兩個，`git branch -D MyCase` 刪掉的卻是被簽出的 `MYCASE`；另一個 worktree 以 `git worktree add <路徑> feature` 簽出 `Feature` 時，清單只有 `Feature`，那個 worktree 的 HEAD 卻記成 `refs/heads/feature`，`git branch -d Feature` 的 worktree 保護只比對原拼法，照刪不誤，那個 worktree 的 HEAD 就失效了；`git branch MYCASE <hash>` 會寫出鬆散的 ref 蓋住 `packed-refs` 裡的 `MyCase`。另外，把分支改名或建立成某個 worktree 還沒有提交的 HEAD 的名稱（拼法相同也算）會成功，那個本來要開始全新歷史的 worktree 就接到了搬來的提交上。

所以名稱的檢查不靠 `git rev-parse <名稱>`，也不看 `core.ignorecase`（它可以被改寫，不等於檔案系統），一律保守。「用到的名稱」是分支清單的名稱加上所有 worktree HEAD 的分支名稱。`git.js` 的純函式 `caseTwin(name, names)` 回傳 `names` 裡與 `name` **拼法不同**、但折疊之後相同或互為上層資料夾的那個名稱，沒有就是 `null`（拼法完全相同的不算；原字串本來就互為上下層資料夾的，例如 `topic` 與 `topic/sub`，也不算，那是下面的 `dir`）。折疊用 `git.js` 既有的 `foldPath`（Unicode 正規化、大小寫折疊、`ς` 當成 `σ`），不用 `toLowerCase()`：`Σ` 與 `ς` 在檔案系統上是同一個名稱，`git worktree add <路徑> ς` 能簽出 `Σ`，而兩者的小寫不同（t2n 實測）。「拼法相同」與下面所有的「扣掉來源自己」一律用原字串比對，不用折疊後的結果：

- **來源**（要刪、要改名的分支）：分支清單裡要有拼法完全相同的名稱而且雜湊等於請求的 `hash`，否則 `changed`。刪除與強制刪除另外要求它的 `symref` 是空的，否則 `outcome: "symref"`：該操作的失敗標題，下一行 `Branch <名稱> is a symbolic ref to <目標>`（目標是完整的 ref，如 `refs/heads/main`），再一行 `Use the terminal for these branches`（自己訂的字串）。`refs/heads/alias` 是指向 `refs/heads/main` 的 symbolic ref 而且被簽出時，`git symbolic-ref -q HEAD` 與 worktree 清單回的都是 `main`，面板看不出 `alias` 是目前分支，`git branch -d alias` 結束碼 0，HEAD 就失效了（t2n 實測）；改名則由 git 自己拒絕，不必另外擋。用到的名稱裡有它的 `caseTwin`：`outcome: "twin"`，帶那個名稱。即使兩個的雜湊相同也擋。
- **目標**（改名的新名稱、要建回的名稱），依序：
  1. 用到的名稱裡有拼法完全相同的（改名時來源自己不算）：`exists`。訊息是該操作的失敗標題，下一行 `Branch name <名稱> already exists`（D5 第 5 句；面板自己擋下的，沒有 git 的原文）；那個名稱只是某個 worktree 還沒有提交的 HEAD 時也用這一句。
  2. 用到的名稱裡（改名時扣掉來源自己，以及 HEAD 正在來源上的那些 worktree）有它的 `caseTwin`：`twin`。只改自己的大小寫（`mycase` 改成 `MyCase`）因此不擋，交給 git（t1d、t2n 實測：ref 在 `packed-refs` 時成功而且所有 worktree 的 HEAD 都跟著更新，是鬆散的 ref 時被當成已存在）。
  3. 用到的名稱裡（同樣扣掉來源自己與 HEAD 正在來源上的 worktree）有拼法相同的上層或下層資料夾（目標 `topic/sub` 對 `topic`，或反過來）：`dir`，下一行 `Branch name <名稱> conflicts with local branch directory with the same name`（D5 第 4 句）。對已經存在的分支 git 自己會拒絕，這裡擋的主要是 git 擋不到的：某個 worktree 還沒有提交的 HEAD 是 `topic` 時，建立 `topic/sub` 會成功，那個 worktree 之後就做不了第一次提交（`refs/heads/topic/sub exists; cannot create refs/heads/topic`，t2n 實測）。
- `twin` 的訊息：該操作的失敗標題，下一行 `Branch names <甲> and <乙> collide on a case-insensitive file system`，再一行 `Use the terminal for these branches`（自己訂的字串）。在分大小寫的檔案系統上這會擋掉本來做得到的操作；代價是那種 repo 要回終端機處理。

### D2a `Delete`

流程：`gitactions.js` 的 `deleteBranchFlow`；`gitflow.js` 的 `deleteBranch(run, { name, hash }, isDir)`。請求的 `hash` 是按下選單項目當時 `repo.refs` 裡的值（輪詢可能在選單打開之後更新過它）。執行中狀態列是 `Running: Deleting <名稱>…`。

1. D2 的第 2 項（repo 是不是乾淨）。
2. 讀上游設定：`git config --local --no-includes --null --get-all branch.<名稱>.remote` 與同樣參數的 `branch.<名稱>.merge`。結束碼 1 是沒有設定，0 是有（以 NUL 分開，照順序全部記下，空值也留著），其他拒絕刪除並顯示 git 的原文。只讀 repo 自己的設定檔：`git branch -d` 清掉的只有那一份，從 `include.path` 或全域設定來的值刪除後還在，照著「有效值」寫回去會多出一份（t2n 實測）。linked worktree 與 `extensions.worktreeConfig` 之下 `--local` 讀寫的都是主 repo 的 `.git/config`（t2n 實測）。另外再讀一次不帶 `--local --no-includes` 的有效值（`effective: { remote, merge }`），只用來在復原之後比對（D3）。記成 `upstream: { remote: [...], merge: [...] }`，兩個都空時是 `null`。記的是設定本身，不是解析出來的 ref：遠端追蹤分支已經被 prune 時設定還在，`<名稱>@{upstream}` 卻解析不到，那不是「沒有上游」。用 `--get-all`：`merge` 有兩個值時 `--get` 只回最後一個，而 git 認的上游是第一個（t2n 實測）。
3. 決定比較基準（照 `git branch -d` 自己的規則：上游解析得到就對上游，否則對 HEAD）：`git rev-parse --symbolic-full-name --verify --quiet --end-of-options <名稱>@{upstream}`，結束碼 0 時基準是它印出的完整名稱，1（沒有設定或已經不在，實測都是 1）時是 `HEAD`，其他（逾時等）是 `failed`，不退回 `HEAD`。兩個 `rev-parse` 都帶 `--end-of-options`：名稱是 `-f` 時不加會以結束碼 1 失敗，被當成沒有上游，基準默默變成 `HEAD`（實測；需要 git 2.30）。再讀基準的雜湊（`git rev-parse --verify --quiet --end-of-options <基準>^{commit}`：結束碼 0 記下，1（HEAD 還沒有提交）記成 `null`，其他是 `failed`）。基準是 `HEAD` 時另外記下它當時是哪個分支（`baseHead`，分離時是 `null`）：字串 `HEAD` 永遠相同，切到另一個剛好在同一個提交上的分支也要認得出來。不從 `-d` 的警告推斷：那句 `even though it is merged to HEAD` 只在「合併進 HEAD 但沒進上游」時才出現。
4. D2 的第 3 項（來源的檢查），另外這個 worktree 的 HEAD 就是它時 `changed`（別的 worktree 以相同拼法簽出時不在這裡擋，git 會拒絕）。`changed`：訊息區 `Branch <名稱> wasn't deleted`，下一行 `Repository has already been changed`。緊接著 `git branch -d <名稱>`，中間不跑別的指令。結束碼 0：刪好了，`outcome: "done"`，`forced: false`；stderr 有 `update of config-file failed` 時多帶 `warning`（git 的原文）：分支刪了，但 `branch.<名稱>.*` 設定沒清掉（另一個 git 程序鎖著設定檔時會這樣，結束碼仍是 0）。
5. 結束碼非 0 而 stderr 有 `is not fully merged`：沒有刪。讀 `git rev-list --count <baseHash>..<hash>` 與 `git log --format=%h%x00%s -n 10 <baseHash>..<hash>`：範圍用記下的雜湊，不用會移動的名稱，這樣視窗列的清單、數目與之後核對的 `baseHash` 是同一份。回傳 `outcome: "unmerged"`，帶 `base`、`baseHash`、`baseHead`、`upstream`、`effective`、`count`、`commits`。`baseHash` 是 `null` 或讀取失敗時 `count` 與 `commits` 是 `null`，照樣問，但視窗不假裝有清單。
6. 其他非 0：`outcome: "failed"`，帶 git 的原文。

`unmerged` 時 `deleteBranchFlow` 開確認視窗（可以移動的獨立視窗：`kind: "window"`，key `aidea-delete-branch`，`frame: "none"`；`askDeleteBranch` → `ask`，`pending.kind` 是 `deleteBranch`，`request: { name, hash, upstream, effective, base, baseHash, baseHead }`，另存 `lines` 給 git-script 的快照）。問題不在 `guarded` 裡面問：`guarded` 的本體只記下 `unmerged` 的結果，等它結束（鎖放掉、`view.busy` 是 `null`）之後再看一次 D2 第 1 項的鎖，沒被擋才把 `kept` 放回訊息區並打開視窗。這樣視窗開著時訊息區還是選 `Delete` 之前的那一則（例如前一個分支的 `Deleted Branch: …` 與 `Restore`），`Cancel` 之後也還在，而且一打開就按 `Delete` 不會被自己的鎖擋下。這一次被擋住時不開視窗，也不放回 `kept`（訊息區歸搶先開始的那個操作）。視窗的內容：

- 標題 `Branch Is Not Fully Merged`；內容第一行 `The branch <名稱> is not fully merged to <基準的短名稱>.`，第二行 `Below is the list of unmerged commits.`，接著每個提交一行 `<短雜湊> <主旨>`（最多 10 個，超過時最後一行 `...`；主旨超過 60 字截短）；清單讀不到時第二行改成 `Could not read the list of unmerged commits.`，沒有提交的行；按鈕 `Delete` 與 `Cancel`。基準的短名稱：`refs/remotes/` 或 `refs/heads/` 開頭的去掉前綴，`HEAD` 顯示目前分支的名稱，分離時顯示短雜湊；用的是 `deleteBranch` 讀到的那一份（`baseHead`，沒有時 `baseHash`），不是面板的 `repo.head`。
- `ConfirmView` 加一個 props `lines`（字串陣列）：有的時候畫在 `detail` 下面，一行一個、不折行、超出的部分截掉，區塊可以捲動；有 `lines` 時 `detail` 改成 `flex_none`，由 `lines` 的區塊拿 `flex_1().min_h(0)`（現在 `detail` 自己是 `flex_1`，不改會兩個平分高度）。視窗 520 × 320。`ConfirmView` 另加 props `window`（布林）：為真時標題那一列以下的內容在 `on_mouse_down("left")` 取焦點並 `stop_propagation()`，只有標題列能拖（照 `ResetView`）；`window` 為真時 `Enter` 不等於確認（視窗不搶焦點也可能在使用者打字時出現，`Enter` 不該刪分支），只有按鈕能確認；`Esc` 由根節點的 `on_key_down` 收（Herdr 自己的 `Esc` 不關 window）。`detail` 只在有 `lines` 或 `window` 時依 `\n` 拆成多行。`Drop Commit` 等既有的確認仍是彈窗，不帶這兩個 props，畫面與行為（含 `Enter` 等於確認）不變。
- 按 `Delete`（`answerPending` 的新分支，經 `afterRender`）→ `forceDeleteFlow`：`gitflow.js` 的 `forceDeleteBranch(run, request, isDir)` 先做 D2 的第 2 項，再讀上游設定與基準並要求與視窗打開時相同：上游設定逐值相同、基準是同一個名稱、`baseHash` 相同、`baseHead` 相同（視窗列的清單是對那個基準算的，使用者同意的是那一份；`-D` 會把現在的設定清掉，`Restore` 寫回的卻是當時記下的）。任何一項不同：`changed`。結果帶的 `effective` 是這一次重讀的值（核對過與請求的相同）。**最後**才做 D2 的第 3 項（來源的清單、worktree 與 HEAD），緊接著 `git branch -D <名稱>`，中間不再跑別的指令；結束碼 0 而有 `update of config-file failed` 時同樣帶 `warning`。來源的檢查與 `-D` 之間沒有比對交換（`git branch -D` 才會連 `branch.<名稱>.*` 設定一起清掉，`update-ref -d` 不會）；這段空窗內分支若被移動，丟掉的是新的位置，`Restore` 回到的是舊的位置，見 Risks。
- 按 `Cancel` 或 `Esc`：什麼都不做（確認視窗取消不寫答案，與 `Drop Commit` 相同；`view.pending` 留著到下一個問題換掉它）。

完成的訊息（`notice("info", …)`）：標題 `Deleted Branch: <名稱>`；`forced` 時多一行 `Unmerged commits were discarded`；有 `warning` 時再多一行 `The branch settings could not be removed:` 與 git 的原文；按鈕 `Restore`。記在動作裡的資料：`{ name, hash, upstream, effective }`。

失敗：`notice("error", "Branch <名稱> wasn't deleted", outputLines(…))`。

### D3 `Restore`（`gitflow.js` 的 `restoreBranch(run, { name, hash, upstream, effective }, isDir)`）

1. D2 的 1、2、3（目標的檢查）。`exists`、`twin`、`dir` 都以 `Could not Restore <名稱>` 為標題；第 2、3 項的讀取失敗也用這個標題，內文是 git 的原文。執行中狀態列是 `Running: Restoring <名稱>…`。
2. `git branch --no-track <名稱> <hash>`（不帶 `-f`；起點是雜湊，本來就不會設上游，`--no-track` 明寫是防 `branch.autoSetupMerge` 之類的設定）。失敗（提交已被回收、同名分支剛好在這一瞬間出現）：`Could not Restore <名稱>` 加 git 的原文。
3. 刪除前有上游設定時原樣寫回 repo 自己的設定檔：每個鍵的第一個值用 `git config --local --replace-all branch.<名稱>.<鍵> <值>`，其餘的值用 `git config --local --add`，順序與刪除前相同。用 `--replace-all`：刪除時設定檔被鎖住（`warning`）的話舊的多個值還留著，單純的 `git config <鍵> <值>` 會以結束碼 5 拒絕（`cannot overwrite multiple values with a single value`，t1d 實測），`--replace-all` 把殘留的換掉，結果與刪除前相同。不用 `git branch --set-upstream-to=<短名稱>`：短名稱 `origin/feature` 在遠端追蹤分支被 prune、而本地剛好有 `refs/heads/origin/feature` 時會成功地追蹤到錯的分支，兩種 ref 都在時又會因為名稱不明確而失敗（t1d、t2n 實測）；寫回設定值不經過名稱解析，上游已經不在時也照原樣恢復。分支名稱含 `.`、`/`、`'`、`#` 時鍵照樣可用（實測）。任一個寫入失敗：分支已經建回來，訊息區（`error`）`Restored <名稱>, but could not set its upstream` 加 git 的原文（自己訂的字串）。
4. 寫回之後再讀一次有效值，與刪除前記下的 `effective` 逐值比對。不同、或這一次讀取失敗：分支已經建回來，訊息區（`error`）`Restored <名稱>, but its upstream settings are not the same as before`（自己訂的字串；讀取失敗時改成 `Restored <名稱>, but its upstream settings could not be checked` 加 git 的原文），不再改任何設定，也不把讀不到當成空的。會發生在同一個鍵同時有 repo 自己的值與 `include.path` 來的值時：刪除拿掉了原本的 `[branch]` 區段，寫回的新區段排到 include 的後面，git 認的上游就換成 include 的那一個（t2n 實測）；這裡不去改別的檔案，只照實說明。
5. 成功：狀態列 `Restored branch <名稱>`（自己訂的字串；JetBrains 成功時沒有訊息），訊息清掉。

`Restore` 不是 `safe`：面板在執行操作或有操作進行中時停用，與 `Undo` 相同；按下時仍照 D2 的第 1 項自己再看一次。

不恢復的東西：`branch.<名稱>.*` 裡上游以外的設定（`rebase`、`pushRemote`、`description`）與分支的 reflog。JetBrains 也只恢復上游。

### D4 `Rename…`

**問**：`askRename(view, repo, ref)` → `ask`，`kind: "rename"`，`request: { name: ref.short, hash: ref.hash }`（`pending` 另存 `locals`、`remotes`，給 git-script 的 `rename` 步驟檢查名稱），開 `view: "rename"` 的獨立視窗（`kind: "window"`，key `aidea-rename`，`frame: "none"`，寬 460，高 200；沒有勾選框時 170；`ask` 的 overlay 參數蓋掉它預設的 `kind: "dialog"`），props `{ view: "rename", token, name, locals, remotes, hasUpstream }`（`name` 也是 `renameError` 的 `old`）：`locals` 是所有本地分支的短名稱，`remotes` 是所有遠端分支的短名稱（如 `origin/foo`），`hasUpstream` 是 `ref.upstream !== ""`。

**答**：`Rename` 把 `{ token, name: <整理後的名稱>, unset: <勾選框>, at }` 寫進 shared 的 `aidea.rename` 並關閉；`Cancel` 與 `Esc` 只關閉。視窗開著時面板可以照常操作；這時面板問了別的問題（`ask` 換掉 `view.pending`），舊視窗的答案代號對不上，按 `Rename` 不會執行任何事（沒有要保留的東西，不需要提交訊息視窗那種 `orphaned`）。`takeAnswers` 在 `pending.kind === "rename"` 時讀 `aidea.rename`，比對規則同既有的 `answersDelete`。`answerPending` → `afterRender` → `renameFlow`。答案的 `name` 不是字串或是空的時 `answerPending` 什麼都不做；面板不再用 `cleanBranchName` 檢查一次答案，交給 `--` 與 git。

**做**（`gitflow.js` 的 `renameBranch(run, { old, name, unset, hash }, isDir)`）：

1. D2 的 1、2、3：來源是舊名稱（HEAD 可以就是它），目標是新名稱。`changed`：訊息區 `Could not rename <舊> to <新>`，下一行 `Repository has already been changed`；`exists`、`twin`、`dir` 用同一個標題。`twin` 出在來源還是目標，結果沒有另外標明：面板（`showRenamed`）用 `caseTwin(舊名稱, [結果帶的那個名稱])` 推斷，成立就是來源那一邊，訊息的兩個名稱照這個決定。執行中狀態列是 `Running: Renaming <舊>…`。
2. `git branch -m <舊> <新>`。結束碼 0：改好了。名稱的最後一道檢查在 git（`fatal: a branch named '<新>' already exists`、`'<新>' is not a valid branch name`、`'refs/heads/a' exists; cannot create 'refs/heads/a/b'`，都是結束碼 128）。只改自己的大小寫時，ref 在 `packed-refs` 裡會成功、是鬆散的 ref 會被當成已存在（t1d 實測），照 git 的結果顯示。
3. 結束碼非 0 時不直接當成沒改，重讀一次 `readBranches`，只依讀到的清單判斷：
   - 舊名稱還在而且雜湊沒變：`failed`，`Could not rename <舊> to <新>` 加 git 的原文。
   - 舊名稱不在、新名稱在而且雜湊等於原本的 `hash`、stderr 有 `update of config-file failed`：分支已經改名，只是設定沒搬（設定檔被鎖住時 git 印 `fatal: branch is renamed, but update of config-file failed`，結束碼 128）。`outcome: "partial"`，訊息區（`error`）`Branch <舊> was renamed to <新>, but its settings could not be moved` 加 git 的原文（自己訂的字串），不做第 4 步。
   - 其他（兩個名稱都不在、新名稱指向別的提交、清單讀不到）：`uncertain`，同一個失敗標題，下一行 `The result could not be confirmed`（自己訂的字串）與 git 的原文；重讀清單本身失敗時再加上那一次的原文。
4. `unset` 時 `git branch --unset-upstream <新>`；stderr 有 `has no upstream information` 當作成功（與 JetBrains 相同）。其他失敗：分支已經改名，訊息區（`error`）`Could not unset upstream of branch <新>` 加 git 的原文。
5. 成功：狀態列 `Branch <舊> was renamed to <新>`。`git branch -m` 會把 `branch.<舊>.*` 整段搬到新名稱，上游照舊；改的是目前分支時 HEAD 跟著指到新名稱。遠端分支不動。被別的 worktree 簽出的分支也能改名，那個 worktree 的 HEAD 會跟著更新（t2n 實測）。

### D5 改名視窗（`mods/aidea/renameview.js`，`view: "rename"`）

視窗是可以移動的獨立視窗，與提交訊息視窗同一種（Kay 2026-12-23 決定：探針時彈窗擋住後面的畫面又不能移開）：只有標題列能拖，拖過之後 Herdr 依 key 記住位置；點視窗外面與 Herdr 自己的 `Esc` 都不會關掉它。做法照 `MessageView`：根節點 `track_focus(this.handle)`（沒有可以接焦點的根節點時，按標題列會讓後面的窗格拿走焦點），根節點與標題列以下的區塊在 `on_mouse_down("left")` 把焦點還給輸入（當下一次、60 ms 後再一次），標題列以下另外 `stop_propagation()`。切換 layout 會關掉視窗而不寫答案，那時 `view.pending` 留著一個沒有人回答的問題，下一個問題會換掉它，不影響別的操作。`InputState` 在 `confirm()`、`cancel()` 與 view 的 `close()` 都要 `release()`（重複呼叫要安全）；Herdr 只對根 view 呼叫 `close()`，所以 `main.js` 有一個 `async close()`，只轉給 `RenameView`。`init` 之後 120 ms 再取一次焦點。`render` 開頭在已經結束時回傳空的 `div()`。

按鍵（探針實測）：`Enter` 觸發輸入的 `submit` 事件，根節點的 `on_key_down` 也會收到同一個 `enter`，所以 `Enter` 只在 `submit` 處理；`Esc` 由根節點的 `on_key_down` 收（`keystroke === "escape"`）。

由上到下：標題 `Rename Branch <舊名稱>`（右上 `Esc`）；一列 `Branch Name:` 與單行輸入（`InputState`，初始值是舊名稱、全選、有焦點）；錯誤訊息那一行（沒有錯誤時空著，高度保留）；`hasUpstream` 時勾選框 `Unset upstream branch`（預設不勾；自己畫的可點的一列，點了切換並把焦點還給輸入，不用 gpui-kit 的 `Checkbox`：`gpui-kit.d.ts` 看不出它的用法）；右下 `Cancel` 與 `Rename`。`Enter` 等於 `Rename`，`Esc` 等於 `Cancel`。

名稱的規則都是 `git.js` 的純函式，照 `GitRefNameValidator` 與 `GitBranchValidator.kt`：

- `cleanBranchTyping(text)`（每次輸入變動時），兩段：
  1. 空白與 ASCII 控制字元（`\x00`–`\x20`、`\x7f`）各換成一個 `-`；拿掉 `~`、`:`、`^`、`?`、`*`、`"`、`[`、`\`。
  2. 重複下面這幾項直到不再變（一個不動點迴圈，順序不影響結果）：拿掉 `@{`；`//` 換成 `/`；`..` 換成 `.`；`/.` 換成 `/`；`./` 換成 `/`；拿掉開頭的 `.`、`-`、`/`。

  第 1 段在前、開頭的清理在迴圈裡，所以 `~-f` 不會剩下 `-f`（先拿掉 `~` 得 `-f`，迴圈再拿掉開頭的 `-` 得 `f`），`a@@{{b` 不會剩下 `a@{b`。結果與輸入不同時，視窗用 `set_value` 換掉並把游標放到結尾。
- `cleanBranchName(text)`（按 `Rename` 時，也是每次檢查錯誤時與 git-script 用的名稱）：`cleanBranchTyping` 之後重複拿掉結尾的 `.`、`/`、`.lock` 直到不再變。不另外去頭尾的空白：視窗裡空白在打字時就已經變成 `-`（貼上 `foo ` 得 `foo-`），腳本要得到同一個結果。中間某一段以 `.lock` 結尾（`foo.lock/bar`）不改寫，由第 6 條擋下。
- `renameError(name, { old, locals, remotes })`，`name` 是 `cleanBranchName` 的結果，`old` 是舊名稱，依序取第一個成立的：
  1. 空的：`Specify name for the new branch`
  2. 不分大小寫等於 `HEAD`：`HEAD is a reserved keyword`
  3. 等於某個遠端分支的短名稱（如 `origin/foo`）：`Branch name <名稱> conflicts with remote branch with the same name`
  4. 是**舊名稱以外**某個本地分支的上層資料夾（有別的本地分支以 `<名稱>/` 開頭），或舊名稱以外某個本地分支是它的上層（`<名稱>` 以 `<別的本地分支>/` 開頭）：`Branch name <名稱> conflicts with local branch directory with the same name`。舊名稱自己不算：`topic` 改成 `topic/sub`、`topic/sub` 改成 `topic`，git 都做得到（改名會先搬走舊的 ref，t2n 實測）
  5. 等於某個本地分支的名稱（含舊名稱本身）：`Branch name <名稱> already exists`
  6. 整理之後仍不是合法的分支名稱：`Branch name <名稱> is not valid`（JetBrains 有這句原文，它的視窗走不到；這裡用得到）。判斷是 `git.js` 的 `validBranchName(name)`，涵蓋整理規則管不到的情況：以 `-` 開頭；以 `/` 分開的任一段是空的、以 `.` 開頭、或以 `.lock` 結尾（例如 `foo.lock/bar`）；以 `.` 或 `/` 結尾；含 `@{`、`..`、ASCII 控制字元、空白或 `~^:?*[\\`。git 仍是最後一道檢查

  六條都是每次輸入變動後立刻顯示；有任何一條成立時 `Rename` 停用，`Enter` 不送出。例外只有剛打開、還沒動過輸入的時候：視窗記一個 `touched`（第一次 `change` 之後為真），還沒動過時 `Rename` 一律停用、`Enter` 不送出，錯誤那一行空著。這不靠「名稱等於舊名稱」來判斷：舊名稱本身可能會被整理規則改寫（合法的 `a./b` 會變成 `a/b`），那樣一打開就能按 `Rename`（一打開就顯示紅字的 `already exists` 沒有意義）；動過一次之後就照規則顯示，改回舊名稱也會顯示。JetBrains 的第 1、2 條是按了 `Rename` 才顯示，這裡不照做：按鈕既然停用就按不到，那兩句永遠出不來（t1d 指出）。第 4 條的後半（別的本地分支是它的上層）JetBrains 的原始碼沒有確認到，這裡加上是因為那個 ref 還在時 git 會拒絕。

探針的結果（Kay 2026-12-23 實機）：`change` 事件裡 `set_value(整理後)` 再 `set_selected_range` 到結尾可行；`set_value` 會再觸發一次 `change`，那一次內容已經乾淨、不再改寫，不會無限迴圈；打 `ab cd` 得 `ab-cd`，貼上 `hello world test` 得 `hello-world-test`，游標在結尾；`InputState.new({ value })` 之後 `set_selected_range({ start: 0, end: 長度 })` 全選有效。採用這個做法，原本準備的備案（不改輸入、只顯示會改成什麼）不需要。

### D6 git-script

- 新步驟 `{ "rename": "<名稱>", "unset": true | false }` 回答等著的改名問題（`unset` 省略是 `false`）；`{ "rename": null }` 等於 `Cancel`。名稱先經 `cleanBranchName` 與 `renameError`，有錯誤時這一步失敗並回報那句錯誤，不執行。沒有等著的改名問題：`no Rename… is waiting for an answer`。`rename` 不是字串也不是 `null`、`unset` 不是布林：腳本不執行。
- `confirm` 步驟多認 `deleteBranch`，沒有等著的問題時的錯誤訊息把 `Branch Is Not Fully Merged` 列進去。
- 快照的 `question.kind` 多 `rename` 與 `deleteBranch`；只有 `deleteBranch` 的 `question` 多一個 `lines`（確認視窗的那些行），其他種類的形狀不變（`{ kind, message }`，既有的測試以 `deepEqual` 比對），用來在實機確認未合併的清單。

### D7 測試

- `tests/git.test.mjs`：`branchMenuState`（目前分支隱藏 `Delete`、兩種停用原因與順序、HEAD 分離）；`cleanBranchTyping`、`cleanBranchName`（上面每一條規則、重複套用、已經乾淨的名稱不變；`~-f`、`:-f`、`"-f"` 都不剩開頭的 `-`；`a@@{{b`；`a//b`、`a/./b`、`a..b`；`"foo "` 是 `foo-`，與 `cleanBranchTyping` 之後再 `cleanBranchName` 相同）；`validBranchName`（以 `-` 開頭、中間一段以 `.lock` 結尾、連續的 `.lock`、空的段、以 `.` 結尾；`@` 是合法的）；`caseTwin`（只差大小寫、折疊後互為上層資料夾、`Σ` 與 `ς`、拼法相同不算、拼法相同的上層資料夾不算、沒有時 `null`）；`renameError`（六條與順序、舊名稱本身、大小寫的 `head`、`topic` 與 `topic/sub` 互改不算衝突而別的分支占著時算）；刪除確認的行（10 個以內、超過 10 個、主旨截短、`count` 是 `null`）；基準的短名稱。
- `tests/gitflow.test.mjs`（真 repo）：
  大小寫的案例都先探測暫存目錄是不是不分大小寫，分大小寫的環境跳過需要檔案系統配合的斷言（`caseTwin` 的判斷本身不跳過）。
  - 四個函式共通：repo 停在有衝突的 merge 時是 `busy`，分支不變；`readBranches` 或 `readWorktreeHeads` 失敗（測試用的執行函式回 -1）是 `failed` 而不是 `changed`；同時不乾淨又來源已移動時回 `busy`。
  - `deleteBranch`：已合併（`done`、`forced: false`、分支與 `branch.<名稱>.*` 都不在）；未合併、沒有上游（`unmerged`、分支還在、`count` 與 `commits` 正確、基準是 `HEAD`）；合併進 HEAD 但沒推到上游（基準是上游）；HEAD 與上游都沒有完全合併而且兩邊差的提交不同（基準是上游，清單是對上游的那一份）；上游設定還在但遠端追蹤分支已被 prune（`upstream` 是設定值，基準是 `HEAD`）；`merge` 有兩個值（兩個都記下、順序不變）；上游查詢逾時（`failed`，不退回 `HEAD`）；HEAD 分離時刪別的分支（照常）；HEAD 還沒有任何提交時刪別的分支（`unmerged`，`commits` 是 `null`）；目前分支（`changed`）；雜湊不符（`changed`）；`Feature` 改名成 `feature` 並簽出之後刪 `Feature`（`changed`，HEAD 仍可解析）；`MyCase` 在 `packed-refs`、`MYCASE` 被簽出，刪 `MyCase`（`twin`，兩個都在，HEAD 仍可解析；兩個雜湊相同時也是 `twin`）；被別的 worktree 簽出（`failed`、分支還在）；別的 worktree 以另一種大小寫簽出（`git worktree add <路徑> feature` 簽出 `Feature`、`ς` 簽出 `Σ`：`twin`，分支還在，那個 worktree 的 HEAD 仍解析到原本的提交）；上游設定來自 `include.path` 的檔案（`upstream` 是 `null`，刪除再復原之後 `--get-all` 的值與刪除前一樣是一筆）；基準在讀完雜湊之後被移到別處（測試用的執行函式：清單與數目仍是對記下的 `baseHash`）；設定檔被鎖住（`done` 帶 `warning`）；讀上游設定失敗（拒絕，分支還在）；名稱是 `-f` 的請求不會被當成選項。
  - `deleteBranch` 與 `forceDeleteBranch`：來源是 symbolic ref（`git symbolic-ref refs/heads/alias refs/heads/main`，分別在這個 worktree 與另一個 worktree 簽出 `alias`：`symref`，沒有跑刪除，HEAD 仍解析到原本的提交）；已合併的 `-d` 與確認後的 `-D` 兩條路都把 `upstream` 與 `effective` 帶到結果裡。
  - `forceDeleteBranch`：刪掉未合併的分支；雜湊不符（`changed`）；視窗打開後上游設定換成另一個（`changed`）；基準的名稱相同但被移動（`changed`）；基準是 `HEAD` 而切到同一個提交上的另一個分支（`changed`）；來源在核對上游之後、`-D` 之前被移動（測試用的執行函式：`changed`）；`twin`（含別的 worktree）。
  - `restoreBranch`：回到原本的提交並恢復上游設定（值與順序逐字相同，含兩個 `merge` 值、上游是本地分支時 `remote` 是 `.`、名稱含 `.` 與 `'`）；沒有上游；同名分支已存在（`exists`，既有的分支不變，沒有跑 `git branch`）；同名分支在目標的檢查之後才出現（測試用的執行函式在檢查後插入：git 拒絕，`failed`）；某個 worktree 還沒有提交的 HEAD 是 `topic` 而要復原 `topic/sub`（`dir`，那個 worktree 之後仍能做第一次提交）；同一個鍵 repo 自己的值在前、`include.path` 的值在後（分支建回，回報上游設定與之前不同，沒有寫入 include 的檔案）；最後一次讀有效值失敗（測試用的執行函式：分支建回，回報無法核對）；遠端追蹤分支已不在（設定照樣寫回）；本地有 `refs/heads/origin/feature` 而上游是 `refs/remotes/origin/feature`（`remote` 不是 `.`）；`pack-refs --all` 之後有只差大小寫的分支（`twin`，那個分支解析到的提交不變）；某個 worktree 在 `git switch --orphan <名稱>` 之後還沒有提交（`exists`，那個 worktree 的 HEAD 仍然沒有提交）；刪除時設定檔被鎖住而留下兩個 `merge` 值，之後復原（值與順序與刪除前相同，不重複）。
  - `renameBranch`：一般分支、目前分支（HEAD 跟著）、上游保留、`unset` 取消上游、沒有上游時 `unset` 照樣成功、`unset` 時取消上游失敗（測試用的執行函式讓那一個指令失敗：分支已改名，回報取消上游失敗）、新名稱已存在（`exists`、舊分支還在；檢查之後才出現時 git 拒絕，`failed`）、某個 worktree 還沒有提交的 HEAD 是 `topic/sub` 而新名稱是 `topic`（`dir`，那個 worktree 仍能做第一次提交）、雜湊不符（`changed`）、新名稱是 `-f`（直接呼叫：git 拒絕，沒有分支被蓋掉）、`pack-refs --all` 之後把另一個分支改成只差大小寫的名稱（`twin`，兩個都不變）、只改自己的大小寫（照 git 的結果）、來源有 `caseTwin`（`twin`，含別的 worktree 以另一種大小寫簽出）、新名稱是某個 worktree 還沒有提交的 HEAD 的名稱（`exists`，拼法不同時 `twin`；那個 worktree 仍然沒有提交）、被別的 worktree 以相同拼法簽出的分支只改大小寫（照 git 的結果，那個 worktree 的 HEAD 跟著）、設定檔被鎖住（`partial`）、`-m` 失敗後兩個名稱都不在、舊名稱不在而新名稱指向別的提交（測試用的執行函式：`uncertain`）、`topic` 改成 `topic/sub` 再改回來。
- `tests/gitscript.test.mjs`：`rename` 步驟的解析與錯誤的形狀。
- 面板的鎖（D2 第 1 項）與 `busy` 時把訊息放回去沒有單元測試：`gitactions.js` 匯入 Herdr 模組；git-script 也證明不了（它等面板閒下來才走下一步）。這一段由 Kay 手動確認：改名視窗開著時在終端機開始一個停在衝突的 merge，等面板出現衝突的提示列，再按 `Rename`；分支不變、提示列與訊息還在、狀態列說明原因。這只涵蓋 `repo.progress` 那一種鎖；`view.busy` 與 Smart Checkout 等著的情況沒有實機驗證，靠的是同一個 `locked` 判斷。git-script 只確認 `busy`（輪詢還沒看到的那種）：問題等著時用腳本以外的終端機開始 merge，緊接著回答；驗收看狀態列是 `An operation is in progress. Nothing was changed.`（流程回 `busy`）還是選單那兩句（面板先拒絕），兩種都算通過但要記下是哪一種。實機結果（2026-12-23、24，`pixel-hq`）：腳本走到的是流程回 `busy`（Herdr 視窗在背景，輪詢沒跑）；Kay 手動的那一項通過。`view.busy` 時的拒絕（原因加進 `view.busy.refused`）沒有重現。
- 實機（丟棄式 repo，git-script 加 Kay 手動）：選單項目與順序、目前分支沒有 `Delete`、兩個視窗的畫面、打字時的整理、錯誤訊息、`Restore`。

## Risks / Trade-offs

- [來源的檢查與 `git branch -d`／`-D` 之間分支被別的程式移動] → 丟掉的是新位置的提交，`Restore` 回到舊位置。來源的檢查是三個讀取指令（分支清單、worktree 清單、HEAD），緊貼在刪除之前，空窗是這幾個指令的時間；被丟掉的提交仍在 reflog 以外的物件庫裡到被回收為止。列為已知問題。
- [`git branch -d` 的訊息文字隨 git 版本變動] → 只認 `is not fully merged` 與 `update of config-file failed` 兩段；認不出來時落到「其他失敗」或沒有警告的完成，顯示 git 的原文，不會誤刪。
- [`git branch -d`／`-m` 在設定檔被鎖住時只做了一半] → 刪除帶 `warning`，改名重讀後回 `partial`，都照實說明，不回滾（回滾會蓋掉另一個程序正在寫的設定）。
- [大小寫不分的檔案系統上一個名稱會查到另一種拼法的 ref] → 四個寫入流程都以完整的 ref 清單為準，來源或目標有只差大小寫的名稱時一律拒絕（D2 第 3 項）；分大小寫的檔案系統上會多擋。
- [`change` 事件裡 `set_value` 的行為沒有文件] → 探針確認可行（D5）。
- [確認視窗列出的提交在按 `Delete` 之前已經過時] → `forceDeleteBranch` 重讀雜湊，不符就不刪。
- [`Restore` 之前物件被 `git gc` 回收] → `git branch` 失敗，照實顯示。
- [改名視窗的 `locals`／`remotes` 是開窗當時的清單] → 最後一道檢查在 git，失敗時顯示 git 的原文。

## Migration Plan

沒有資料要搬。`scripts/install.sh` 安裝後即生效；回復是裝回上一版。

## Open Questions

- 收尾（2026-12-24）：實機通過（git-script 2026-12-23，Kay 手動 2026-12-24，`pixel-hq`）。沒有在 Herdr 預設的 `main` layout 上試；`view.busy` 時的拒絕原因沒有重現；切換 layout 關掉改名視窗時有沒有錯誤沒有看過。Task 1（探針）與 Task 4 都碰 `renameview.js`：探針做完整個拿掉，結果決定正式的做法。

- 留著沒改的項目（最終審查分流為 leave，或複查之後才發現、不再開第二輪修正）：
  - `deletedNotice` 的 `warning` 是空字串時多出標題與空行；沒有測它帶字串 `warning` 的情況，也沒有測 `deleteFailure` 的 `exists`／`dir`／`uncertain`。
  - `restoreFailure` 共用 `refusalLines`，對不可能出現的 `symref` 也有訊息。
  - `forceDeleteBranch` 的參數 `effective` 沒有用到；`gitflow.js` 多一份 `HEADS` 常數（`git.js` 有但沒匯出）。`gitflow.js` 約 1730 行、它的測試約 6080 行，之後可以把分支的流程拆成自己的模組。
  - 改名的 `twin` 是哪一邊靠 `renameBranch` 內部的檢查順序推斷（可以在結果加一個欄位）；`showRenamed` 的推斷沒有單元測試。
  - 規格寫刪除請求的雜湊是「選單打開時的提交」，程式用的是按下當時的 `repo.refs`。`-d` 仍會檢查有沒有合併，清單也是當下算的，不會因此丟資料。
  - `symref` 的訊息顯示完整的 ref，沒有去掉 `refs/heads/`。
  - 兩個視窗開著而 `pending` 已經被別的問題換掉時，按 `Delete`／`Rename` 不執行也沒有說明，視窗直接關掉。兩個 agita 面板同時開同一種視窗時，同一個 key 會互相取代。
  - 被改名或刪除的正是樹裡選中的分支時，選取被清掉，歷史改回顯示 HEAD（JetBrains 會跟著選新名稱）。
  - 刪掉某個沒被簽出的 symbolic ref 的目標分支會留下壞掉的 ref（git 與 JetBrains 都一樣）。
  - 確認前重新檢查鎖時，只有進行中的操作那一種鎖擋下的話，原本的訊息沒有放回（終端機剛好在這次執行中開始 merge 的競態）。
  - `askDeleteBranch` 在 `guarded` 的 `catch` 之外，丟例外時不會變成當掉的訊息。
  - `Cancel` 之後舊的 `deleteBranch` 問題還在 `view.pending`，git-script 的快照仍顯示 `question`（所有確認視窗既有的行為）。
  - `herdr-app check` 的 stranded script tasks 警告沒有與改動前比對。
  - Herdr 視窗在背景時操作完成後分支樹不會自動重新整理，要等回到前景或按重新整理（既有行為；腳本要自己加 `{"button":"Refresh"}`）。
  - 刪除與改名需要 git 2.36（`worktree list -z`；`rev-parse --end-of-options` 是 2.30），更舊的版本上一律失敗，不會誤刪。

- Kay 2026-12-23：改名視窗與未合併的確認視窗都改成可以移動的獨立視窗（探針時彈窗擋住畫面又不能移動）。探針確認 D5 的主案可行。

- 審查第 5 輪（t2n，2026-12-23）：F1–F4 確認解決；新增 1 Critical（來源是 symbolic ref）與 2 個實作注意事項，全部寫入：`readBranches` 多讀 `%(symref)`、刪除拒絕 symbolic ref、`caseTwin` 不含原字串的上下層、復原後讀有效值失敗的說明。t2n 註明其餘可留到實作驗收。

- 審查第 4 輪（t2n，2026-12-23）：1 Critical、2 Important、1 Minor，全部採納：`caseTwin` 用既有的 `foldPath` 折疊（`Σ` 與 `ς`）、目標對所有用到的名稱做拼法相同的上下層資料夾檢查（還沒有提交的 HEAD）、復原後比對有效的上游設定、同名一律先回 `exists` 並另測 git 拒絕的情況、`deleteBranch` 的步驟編號改成與實際順序一致。

- 審查第 3 輪（2026-12-23）：t1d ready（3 Minor）；t2n 1 Critical、3 Important、2 Minor。全部採納：名稱的檢查納入所有 worktree 的 HEAD（別的 worktree 以另一種大小寫簽出、還沒有提交的 HEAD）、上游設定只讀寫 repo 自己的設定檔並以 `--replace-all` 寫回、未合併的清單以記下的 `baseHash` 計算並另記 `baseHead`、來源的檢查移到刪除之前最後一步、拼法相同的目標先回「已存在」、`baseHash` 查詢的結束碼三分、spec 的清單讀不到不限有上游、proposal 的舊字樣。

- 審查第 2 輪（t1d、t2n，2026-12-23）：t2n 2 Critical、4 Important、2 Minor，t1d 2 Important、1 Minor，全部採納：只差大小寫的名稱改成四個流程一律保守拒絕（不再看 `core.ignorecase`，`Restore` 也檢查）、上游設定用 `--get-all` 並保留多個值、強制刪除前重新核對上游設定與基準、`symbolic-ref` 與上游查詢的結束碼分三種、改名失敗後依重讀的清單分三種結果、鎖住時只寫狀態列而且 `busy` 時把訊息放回去、整理規則不去頭尾空白（視窗與腳本一致）、未動過輸入時獨立停用、`@` 是合法名稱、`git config` 也加 `--`。

- 審查第 1 輪（t2n，2026-12-23）：1 Critical、5 Important、2 Minor，全部採納：大小寫別名（`exactBranch`）、`Restore` 寫回設定值而不是短名稱、上游以設定為準、比較基準照 git 的規則自己決定、設定檔被鎖住時的部分完成、答案回來時重看鎖、中間一段的 `.lock`、目錄衝突不算舊名稱自己。
- 審查第 1 輪（t1d，2026-12-23）：1 Critical、5 Important、1 Minor，全部採納；與 t2n 重複的三條之外新增：所有指令加 `--`（`-f` 會被當成選項）、名稱整理改成兩段加不動點迴圈、錯誤一律立刻顯示（剛打開時例外）、`core.ignorecase` 時擋掉與別的分支只差大小寫的新名稱、四個函式動手前跑 `cleanStart`、Context 對 `ref.upstream` 的說明、`ConfirmView` 的排版、`RenameView` 的釋放、git-script 的訊息與快照形狀、兩項測試。`Restore` 的上游兩位的建議是傳完整的 ref 名稱給 `--set-upstream-to`；這裡改成直接寫回兩個設定值，因為上游的遠端分支在刪除前就已經不在時，完整名稱也設不回去（t2n R3）。

- 自己訂的字串，用詞由 Kay 過目：`Branch Is Not Fully Merged`；`The branch <名稱> is not fully merged to <基準>.`；`Below is the list of unmerged commits.`（後兩句改寫自 JetBrains 的 `The branch {0} was not fully merged to {1}.` 與 `Below is the list of unmerged commits.`）；`Restored branch <名稱>`；`Restored <名稱>, but could not set its upstream`；`Restored <名稱>, but its upstream settings are not the same as before`；`Restored <名稱>, but its upstream settings could not be checked`；`Branch <名稱> is a symbolic ref to <目標>`；`Could not read the list of unmerged commits.`；`The branch settings could not be removed:`；`Branch <舊> was renamed to <新>, but its settings could not be moved`；`The result could not be confirmed`；`Branch names <甲> and <乙> collide on a case-insensitive file system`；`Use the terminal for these branches`；`Repository has already been changed`（沿用既有的句子）；`Deleting <名稱>`、`Restoring <名稱>`、`Renaming <舊>`（狀態列，執行中，顯示成 `Running: …`）。
- 照 JetBrains 原文的字串：`Rename…`、`Delete`、`Deleted Branch: <名稱>`、`Unmerged commits were discarded`、`Restore`、`Branch <名稱> wasn't deleted`、`Could not Restore <名稱>`、`Rename Branch <名稱>`、`Branch Name:`、`Unset upstream branch`、`Rename`、`Cancel`、六句名稱錯誤（含 `Branch name <名稱> is not valid`）、`Branch <舊> was renamed to <新>`、`Could not rename <舊> to <新>`、`Could not unset upstream of branch <名稱>`。
- JetBrains 沒有確認到的：`button.delete` 的值（推定 `Delete`）；`findRemoteBranch` 是否只比對完整的遠端分支名稱（推定是）；官方說明頁沒有查。
