## Context

agita 目前能看分支與提交、切換、cherry-pick、revert、merge、解衝突，遠端的操作只有 `Fetch`。分支樹已經在本地分支旁顯示領先與落後上游的數量（`↑n ↓n`）。rebase 進行中只顯示 `Rebase in progress · finish it in the terminal`。

**JetBrains 的做法**（讀 intellij-community 原始碼查到的；沒查到的另外標明）：

- 分支的動作：`Update`（`branches.update`）、`Pull into {0} Using Merge`、`Pull into {0} Using Rebase`（`{0}` 是目前分支）。`Update` 的說明是「Fetch from tracked remote and update selected … using merge/rebase or fast-forward like `git fetch branch:branch` if possible」；遠端分支上 `Update` 停用。兩個 Pull 動作呼叫更新流程（先 fetch，再 merge 或 rebase），不是直接執行 `git pull`。
- 推送：`git push --porcelain <remote> <來源>:<目標>`，新的目標加 `--set-upstream`；強制推送用 `--force-with-lease=<ref>:<預期的雜湊>`（預期的雜湊是使用者看到的遠端位置）。
- 推送結果照 `--porcelain` 的旗標判斷：`!` 是被拒絕，原因有 `non-fast-forward`、`fetch first`、`failed to lock`、`stale info`；`*` 新分支，`=` 已是最新，`+` 強制更新。
- 被拒絕時的對話框：標題 `Push Rejected`，按鈕 `Merge`、`Rebase`、（允許時）`Force Push`、取消；訊息 `Remote changes need to be merged before pushing.`、`Merge or rebase to keep them, then push again.`、`Force push to "{0}" is prohibited.`。選 Merge 或 Rebase 之後先更新再推一次。
- 強制推送預設禁止的分支：`master` 與 `main`（另外可以同步 GitHub 的保護規則）。
- 推送對話框的字串：新目標標 `New`；`Push tags`。對話框標題、目標的畫法（`origin : main`）所在的檔案沒找到，照實際畫面的記憶寫。
- rebase 的衝突：合併工具會把兩邊對調（`GitMergeProvider` 的 reverse），欄標題是 `Rebasing {0} from {1}` 與 `Already rebased commits and commits from {0}`。
- 更新或 rebase 時未提交的修改：有「先 stash、做完再放回」的字串（`Local changes were stashed before rebase.`），是自動做還是先問沒有確認到。

**在 git 2.50.1 上實測過的行為**（本地的 bare repo 當遠端）：

- `git push --porcelain -u origin main:refs/heads/main`：新分支輸出 `*\trefs/heads/main:refs/heads/main\t[new branch]`，結束碼 0。
- 遠端有本地沒有的提交時：`!\trefs/heads/main:refs/heads/main\t[rejected] (fetch first)`，結束碼 1。
- `--force-with-lease=main:<過期的雜湊>`：`!\t…\t[rejected] (stale info)`，結束碼 1。沒有東西可推：`=\t…\t[up to date]`，結束碼 0。
- `git fetch origin main:other`：`other` 可以快轉時更新它；不能快轉時 `! [rejected] main -> nonff (non-fast-forward)`，結束碼 1；`other` 是目前簽出的分支時 `fatal: refusing to fetch into branch … checked out at …`，結束碼 128。
- 工作目錄有修改時 `git rebase`：`error: cannot rebase: You have unstaged changes.`（已暫存的是 `Your index contains uncommitted changes.`），結束碼 1，不列檔案；不論修改的檔案與 rebase 有沒有關係都拒絕。merge 則只在會覆蓋到修改時拒絕，並列出檔案（2a 已處理）。
- rebase 停在衝突：結束碼 1；stage 2 是上游那一邊（已經搬好的部分），**stage 3 是正在搬的自己的提交**；`.git/rebase-merge/` 底下有 `head-name`（`refs/heads/main`）、`onto`（雜湊）、`msgnum`、`end`、`stopped-sha`；`REBASE_HEAD` 存在。
- 還有衝突標記時 `git rebase --continue`：`<檔案>: needs merge`，結束碼 1。
- 解完之後內容與上游相同（沒有東西可提交）時 `git rebase --continue` 直接成功，那個提交被略過（`Successfully rebased and updated …`）：不需要像 cherry-pick 那樣另外判斷再改用 `--skip`。
- `rebase.autoStash=true` 時，有未提交的修改 `git rebase` 不會拒絕，而是自己收起來、做完放回，結束碼 0；`git rebase --merge --no-autostash` 會蓋過這個設定，照樣拒絕。`merge.autoStash=true` 對 `git merge` 也一樣（2a 的 merge 目前沒有擋）。
- `git push -u <遠端> <雜湊>:refs/heads/<名稱>`（來源是雜湊）推得上去，但**不會設上游**；來源是 `refs/heads/<分支>` 才會。
- `remote.origin.fetch` 只對應 `main` 時，`git fetch origin refs/heads/topic` 成功、`FETCH_HEAD` 是新的提交，但 `refs/remotes/origin/topic` 不動。
- `rebase-merge/done` 的最後一行是停下來的那一步：一般的衝突是 `pick <雜湊> # <標題>`；`git rebase -i` 停在 `edit` 是 `edit …`（另有 `amend` 檔，沒有衝突檔案），`exec` 失敗是 `exec …`（沒有 `stopped-sha`、沒有 `REBASE_HEAD`），`reword` 的提交衝突是 `reword …`。`interactive` 這個檔案在一般的 rebase 也存在，不能拿來分辨。

## Goals / Non-Goals

**Goals:**

- 不離開面板就能把分支更新到上游、把遠端分支拉進目前分支（merge 或 rebase）、推送與強制推送。
- rebase 停下來時能在面板裡解衝突、繼續、略過、放棄，包含終端機開始的 rebase。
- 用詞、流程、預設值對齊 JetBrains；會丟東西或改寫遠端的動作有明確的確認與保護。
- 沿用 2a、2b 已經測過的機制（進行中提示、備份 ref、合併視窗、寫入前的檢查），不另造一套。

**Non-Goals:**

- 輸入密碼或 passphrase、設定遠端或上游、推送標籤、改推送目標的名稱。
- `rebase-apply` 式的 rebase 與停在 `pick` 以外步驟的 rebase（`edit`、`reword`、`squash`、`fixup`、`exec`…）：只顯示狀態。發起互動式 rebase、rebase 任意的本地分支（3b 再看）。
- 追蹤本地分支的分支（`branch.<名稱>.remote` 是 `.`）、有多個 push URL 的遠端、fetch 設定沒有對應到的遠端分支：停用或拒絕並說明，不處理。
- reset、squash、Force Checkout、丟掉本地提交（3b）。

## Decisions

### D0 與 JetBrains 的差異

| 項目 | JetBrains | 這裡 | 原因 |
| --- | --- | --- | --- |
| `Update` 的方式 | 設定裡選 merge 或 rebase，預設 merge | 固定 merge | 沒有設定畫面；要 rebase 用 `Pull into … Using Rebase` |
| rebase 被未提交的修改擋住 | 先收起來、做完放回（是否先問沒查到） | 先問：`Stash Changes and Retry` | 與 2a 的 cherry-pick、revert 一致，動使用者的修改之前先讓他知道 |
| 推送對話框 | 可以改目標、看每個提交的檔案、`Push tags` | 只列提交與目標 | 範圍；提交的內容在面板的提交清單看得到 |
| 推送被拒絕後 | 更新完自動再推，最多 10 次 | 更新完換上新的提交清單，由使用者再按一次 `Push`；有衝突或被修改擋住就停 | 推出去的一定是清單上看過的提交；自動再推會把更新期間同一個分支上新的提交一起推出去 |
| 受保護的分支 | `master`、`main`，可加規則、可同步 GitHub | 固定 `master`、`main` | 沒有設定畫面 |
| 推送與更新的進度 | 有進度條 | 只顯示正在執行的指令 | `exec` 要等指令結束才拿得到輸出 |

### D1 選單

分支樹的右鍵選單（`git.js` 的選單狀態加上 `gitactions.js` 的 `menuItems`），加在既有項目之後：

- 本地分支：`Update`、`Push…`。
- 遠端分支：`Pull into '<目前分支>' Using Merge`、`Pull into '<目前分支>' Using Rebase`。

停用與原因（滑鼠移上去顯示）：

- 有操作在執行、有進行中的操作或備份停在中途：四項都停用，原因用既有的兩句。
- `Update`：分支沒有上游（`No tracking branch`）；上游是本地分支（`Tracks a local branch`）。
- `Push…`：repo 沒有任何遠端（`No remotes`）；上游是本地分支（`Tracks a local branch`）。
- 兩個 Pull：HEAD 分離（`Check out a branch first`）；目前分支還沒有提交（`The current branch has no commits yet`）；選到的遠端分支就是目前分支的上游時不停用（等同 `Update`，只是可以選 rebase）。

選單寬度：現在固定 260 而且文字會截斷，`Pull into '<長分支名>' Using Merge` 與 `Using Rebase` 會被截成一樣。改成依最長的項目估算寬度（字數乘以等寬字的寬度加邊距），下限 260、上限 480；超過上限時截斷的是中間的分支名稱（`git.js` 的 `pullLabel(branch, how, max)` 把分支名稱縮成 `前段…後段`），結尾的 `Using Merge`／`Using Rebase` 一定看得到。

### D2 連到遠端的指令

- `Update`、`Pull into Current`、推送視窗裡的指令都用同一種執行方式：`env LC_ALL=C GIT_TERMINAL_PROMPT=0 git …`，逾時 120 秒（與既有的 `Fetch` 相同）。沒有終端機可以回答認證的問題，所以需要輸入的認證會直接失敗，面板或視窗顯示 git 的訊息。
- 上游的解析：遠端名稱與遠端上的分支用 `git config --get branch.<名稱>.remote` 與 `branch.<名稱>.merge` 讀（遠端名稱本身可以含 `/`，不能從短名稱切）；遠端追蹤分支的完整名稱用 git 自己算出來的 `%(upstream)`（既有的 `REFS_FORMAT` 只有 `%(upstream:short)` 與 `%(upstream:track)`，要多加這一欄，`parseRefs` 跟著多一個欄位）（照 repo 的 fetch 設定對應，不自己拼 `refs/remotes/<遠端>/<名稱>`）。`git.js` 的 `parseUpstream({ remote, merge, tracking })` 回傳 `{ remote, name, tracking }`；`remote` 是 `.` 時回傳 `{ local: true }`；`merge` 不是 `refs/heads/…` 或沒有 `tracking` 時回傳 `null`（當成沒有上游）。遠端上的分支已經被刪掉（`[gone]`）時設定還在、`tracking` 這個 ref 卻不存在：`Update` 照常可按，fetch 會失敗並顯示 git 的訊息；推送視窗把它當成新的目標（D7）。
- 指令裡的分支一律寫完整的 ref（`refs/heads/<名稱>`），避免與同名的標籤混淆。
- **取回之後的確認**（`gitflow.js` 的 `fetchBranch(net, run, { remote, name, tracking })`；`net` 是連到遠端用的執行函式，`run` 是本機的）：`git fetch --write-fetch-head <遠端> refs/heads/<名稱>` 成功後，比對 `git rev-parse FETCH_HEAD` 與 `git rev-parse <tracking>`。`--write-fetch-head` 是因為使用者設了 `fetch.writeFetchHEAD=false` 時 git 不寫 `FETCH_HEAD`，比對會失效（需要 git 2.29 以上）。相同才往下，回傳 `{ ok: true, oid, short }`；失敗是 `{ ok: false, reason: "fetch" | "unmapped", … }`。**後面的 merge 與 rebase 只吃這個雜湊**，追蹤分支的名稱只拿來顯示：比對之後追蹤分支可能又被別的 fetch 移動，用名稱就不是確認過的那個位置了。不同代表 repo 的 fetch 設定沒有把這個分支對應到這個追蹤分支（實測過）：回報失敗，訊息 `Fetch did not update <追蹤分支的短名稱>. This repository's fetch settings do not cover it; update it from the terminal.`，不合併、不 rebase。
- 遠端分支（`refs/remotes/<遠端>/<名稱>`）拆成遠端與名稱時，用 repo 已經讀到的遠端清單找最長的相符前綴（既有的遠端 checkout 已經這樣做）。

### D3 `Update`

- **目前分支**：
  1. `fetchBranch`（D2）。失敗：訊息區 `Update failed.` 加 git 的輸出或 D2 的訊息，不往下。點下去時上游已經讀不到：`Update failed.` 加 `<分支> has no remote tracking branch.`。
  2. 取回之後確認 HEAD 仍是點下去時的分支（`gitflow.js` 的 `onBranch(run, branch)`，用 `git symbolic-ref -q HEAD` 對完整的 ref 比）。不是：不合併，訊息區 `<分支> is no longer checked out. Nothing was changed.`。`Smart Merge` 等重試的按鈕在執行前也做同一個確認（`runApply` 看 `req.branch`）。取回要連網路，這段時間使用者可能在終端機切走分支，不確認的話會合併到別的分支上（最終審查發現）。
  3. 把上游的遠端追蹤分支合併進來，用 2a 既有的 merge 流程（`op: "merge"`，對象是上游）：沒有衝突就完成；有衝突出現進行中提示；被未提交的修改擋住出現 `Smart Merge`／`Don't Merge`。已經是最新時狀態列顯示 `<分支> is up to date`：既有的 `attempt` 在結束碼 0 時丟掉輸出，改成多回傳 `upToDate`（merge 的輸出含 `Already up to date`、rebase 的含 `is up to date`）。合併的對象是 `fetchBranch` 回傳的雜湊，指令用既有帶 `-m` 的形式，訊息照 git 的預設寫法 `Merge remote-tracking branch '<短名稱>' into <目前分支>`（直接合併雜湊的預設訊息是 `Merge commit '<雜湊>'`，不好讀）。`Smart Merge` 重試用的是同一組參數，所以也是同一個雜湊。
- **不是目前分支**（`gitflow.js` 的 `updateOther(net, run, { remote, name, local })`，回傳 `updated`、`up-to-date`、`not-fast-forward`、`failed`）：`git fetch --write-fetch-head <遠端> refs/heads/<名稱>:refs/heads/<本地分支>`。成功：狀態列 `Updated <分支>`，面板重新整理。輸出含 `(non-fast-forward)`：先看 `git merge-base --is-ancestor FETCH_HEAD refs/heads/<本地分支>`，結束碼 0 代表本地只是領先（上游沒有新的東西），狀態列 `<分支> is up to date`；否則訊息區 `<分支> cannot be fast-forwarded. Check it out and update it there.`。其他失敗（包含分支在另一個 worktree 簽出）：`Update failed.` 加 git 的輸出。
- **面板的鎖只取一次**：既有的 `applyFlow` 開頭會檢查鎖再 `begin`，在已經持鎖的情況下呼叫它會被自己擋掉。所以把 `applyFlow` 裡「取得鎖之後」的部分抽成 `runApply(view, repo, run, req, { saved })`（執行 `applyChange`／`applyWithChangesSaved` 再 `showApplied`）；`applyFlow` 變成「檢查鎖、`begin`、`guarded(runApply)`」，`Update`／`Pull` 則是「檢查鎖、`begin`、`guarded(fetchBranch → runApply)`」，兩步之間鎖不放開。`Smart Merge`、`Stash Changes and Retry` 這些後續按鈕仍走 `applyFlow`（那時鎖已經放開）。
- **merge 一律加 `--no-autostash`**（`git.js` 組 merge 參數的兩處，以及遠端分支 checkout 計畫裡的 `merge --ff-only`）：`merge.autoStash=true` 會讓 git 自己收起修改，繞過 2a「先問再動使用者的修改」的規則；加了之後照既有的方式擋下來問。這也改到 2a 既有的 merge。

### D4 `Pull into Current`

對象是選到的遠端分支 `<遠端>/<名稱>`：

1. `fetchBranch`（D2），追蹤分支就是選到的那個 ref；失敗的處理同 D3。選到的遠端分支拆不出遠端時：`Update failed.` 加 `Could not tell which remote <短名稱> belongs to.`。取回之後同樣確認 HEAD 仍是點下去時的目前分支（D3 第 2 步），`Stash Changes and Retry` 也先確認。
2. `Using Merge`：同 D3 目前分支的第 3 步，對象換成選到的遠端分支。`Using Rebase`：D5。

### D5 rebase

- 新的操作種類 `rebase`，與 `merge`、`cherry-pick`、`revert` 並列：`OPS` 加 `{ noun: "Rebase", gerund: "Rebasing" }`，備份 ref 的操作名稱加 `rebase`（`refs/aidea/apply/<階段>/rebase-<代號>`）。
- 指令 `git rebase --merge --no-autostash <fetchBranch 回傳的雜湊>`（`git.js` 的 `rebaseArgs(oid)`）。`--no-autostash` 蓋過 `rebase.autoStash`：不然 git 會自己收起修改再放回，放回衝突時結束碼還是 0、沒有 rebase 的目錄，面板會當成乾淨完成。`--merge` 蓋過 `rebase.backend=apply`，確保自己發起的 rebase 停下來時是面板處理得了的形式。結果：
  - 結束碼 0：訊息區 `Rebased <目前分支> onto <對象>.`；輸出含 `is up to date` 時狀態列 `<目前分支> is up to date`。
  - 停在衝突（結束碼不是 0、`git ls-files -u` 有東西、rebase 的目錄在）：出現進行中提示（D6）。
  - 被未提交的修改擋住（訊息含 `cannot rebase: You have unstaged changes` 或 `cannot rebase: Your index contains uncommitted changes`）：git 不列檔案，用 `git diff --cached --name-only --no-renames -z` 與 `git diff --name-only --no-renames -z` 兩者的聯集（去掉重複）列出有修改的檔案。輸出只有路徑，可以沿用既有的拆法；不用 `git diff HEAD`，因為「加進索引後又在工作目錄刪掉」的檔案對 `HEAD` 比沒有差異（實測過），也不用 `git status --porcelain -z`，它的更名項目是兩個欄位，要另寫解析；訊息區 `Rebase failed. You have uncommitted changes.`，按鈕 `Show Files` 與 `Stash Changes and Retry`。重試走 2a 的 `applyWithChangesSaved`（先備份、`git reset --hard`、重做、放回），放回的規則與衝突處理都不變。
  - 其他失敗：`Rebase failed. On <位置>.` 加 git 的輸出。
- `blockedBy` 多認這兩句；`applyChange`／`applyWithChangesSaved` 多認 `rebase`。`attempt` 對 rebase 的判斷順序（結束碼不是 0 時）：
  1. rebase 的目錄不在：照既有的規則（被修改擋住、其他失敗）。repo 沒有被改動。
  2. 目錄在、有衝突檔案：`conflicts`。
  3. 目錄在、沒有衝突檔案：新的結果 `stopped`。實測過的例子：搬到某個提交時它新增的檔案撞上工作目錄裡未追蹤的檔案，git 停在中途、HEAD 已經分離。面板顯示進行中提示與 git 的輸出，由使用者排除後 `Continue` 或 `Abort`。這種情形不能當成「repo 沒有變」。訊息的標題是 `Rebase stopped.`，狀態列 `Rebase stopped`；先收起修改再重試又停在這裡時，狀態列是 `Rebase stopped; your changes are put back when it ends`。rebase 在衝突之後才被未追蹤的檔案擋住時，`Abort` 也會回報 `stopped`，要先移走那個檔案（git 的行為，實測過）；一開始就被擋住時 `Abort` 直接成功。
- 既有的「沒有東西可提交就改成略過」（`stoppedEmpty`）只對 cherry-pick 與 revert 做；它讀的 `OP_HEAD[op]` 對 rebase 是 undefined。
- **`cleanStart` 要認得 rebase**（既有的漏洞，2a 就有）：它現在只看 `MERGE_HEAD`、`CHERRY_PICK_HEAD`、`REVERT_HEAD` 與衝突檔案。rebase 停在「衝突已解完還沒 `Continue`」或 `edit` 時這些都沒有，會被當成乾淨，接著 `applyWithChangesSaved` 的 `git reset --hard` 與 `restoreChanges` 就會動到進行中的 rebase。改成多檢查 `rebase-merge` 與 `rebase-apply` 兩個目錄在不在。`gitflow.js` 只拿得到執行 git 的函式，目錄在不在沒有 git 指令可以問，所以 `cleanStart`、`restoreChanges`、`applyWithChangesSaved`、`applyChange`、`syncReady` 都多收一個必填的 `isDir`，沒有預設值（省略時不能當成乾淨）。契約：`isDir(絕對路徑) → Promise<boolean>`，查不出來就丟例外，`cleanStart` 接住後回報失敗、不往下做。路徑用 `git rev-parse --path-format=absolute --git-path <名稱>` 問，一定是絕對路徑（不加的話可能回相對於 repo 的 `.git/rebase-merge`，測試程序的工作目錄不是 repo 就會判成不存在）。面板的 `isDir` 是新的小函式：跑 `test -d`，結束碼 0 是真、1 是假、其他丟例外；既有的 `dirExists(root, located)` 參數與回傳值都不同，不能直接傳。測試傳包著 `fs.statSync` 的函式。

### D6 rebase 進行中

- **讀取**：既有的 `loadState` 已經知道 `rebase-merge` 或 `rebase-apply` 的目錄在不在。`rebase-merge` 在的時候，多讀它底下的 `head-name`、`onto`、`msgnum`、`end`、`stopped-sha`（路徑用 `git rev-parse --git-path rebase-merge/<檔名>` 問，內容用 `readTextFile` 讀，讀不到的當成沒有）。另外讀 `done`，取最後一個非空行的第一個字當作停下來的步驟；再讀 `git-rebase-todo`，取每個非空、不是 `#` 開頭的行的第一個字當作還沒做的步驟。這個檔案讀不到（`null`）與內容是空的要分開：搬到最後一個提交時它存在而且是空的（實測過），代表沒有剩下的步驟；讀不到則 `controls` 為假。`git.js` 的 `rebaseProgress(files, refs)` 回傳 `{ branch, onto, step, total, commit, controls }`：`branch` 是 `head-name` 去掉 `refs/heads/`（`detached HEAD` 原樣）；`onto` 是指著那個雜湊的遠端追蹤分支或本地分支的短名稱，找不到就是短雜湊。`controls` 只在「目錄是 `rebase-merge`、`head-name`、`onto`、`msgnum`、`end` 都讀得到，停下來的步驟是 `pick`，而且還沒做的步驟全部是 `pick` 或 `update-ref`」時為真。`update-ref` 是 `rebase.updateRefs=true` 時 git 自己寫進去的，不需要編輯器；不接受的話面板自己發起的 rebase 在這種設定下會沒有按鈕。後面還排著 `reword`、`squash`、`exec` 等步驟時（終端機 `git rebase -i` 排的），`Continue` 帶著 `GIT_EDITOR=true` 會一路做過去、該編輯的訊息原樣帶過（實測過），所以整個退回終端機。既有的 `progressState` 對 `rebase-merge` 與 `rebase-apply` 都回 `kind: "rebase"`；面板裡判斷要不要長出按鈕、要不要放行 `Continue`／`Skip`／`Abort` 的地方一律看 `controls`，不能只看 `kind`。
- **輪詢的比對**：`withText` 現在只把 `kind`、`target`、衝突檔案與備份算進去；rebase 推進到下一個提交時這些可能都沒變。把 `branch`、`onto`、`step`、`total`、`commit`、`controls` 也算進去，提示列才會更新。
- **提示列**：`controls` 為真時 `Rebasing <branch> onto <onto> · <step>/<total>`，後面接既有的 ` · <n> conflicted file(s)` 或 ` · no conflicts left`。其餘情形（`rebase-apply`、停在 `edit`／`reword`／`squash`／`fixup`／`exec` 等步驟、檔案讀不到）：維持現在的 `Rebase in progress · finish it in the terminal`，沒有 `Continue`／`Skip`／`Abort`，也不列衝突檔案（與現在的行為相同）。理由：這些停法要使用者改提交、改訊息或處理失敗的指令，`--continue` 帶 `GIT_EDITOR=true` 會把該編輯的訊息原樣帶過。
- **按鈕**（`controls` 為真時）：`Continue`、`Skip`、`Abort`（`git rebase --continue|--skip|--abort`，`--continue` 帶 `GIT_EDITOR=true`），走既有的 `continueOp`／`endOp` 與 `afterSequence`：
  - `Continue` 的檢查規則不變（雙方都有版本、是文字、沒有衝突標記才替使用者 `git add`）；rebase 不做 cherry-pick 那個「沒有東西可提交就改提供 `Skip`」的判斷，因為實測 git 會自己略過。
  - 繼續之後停在下一個提交：訊息 `Rebase stopped again on the next commit.`，提示列更新。
  - 結束之後有 `saved/` 的備份就放回（既有規則）。
- **衝突檔案的兩邊對調**：rebase 時 stage 3 才是自己的提交。所以：
  - `Accept Yours` 取 stage 3（`git checkout --theirs`），`Accept Theirs` 取 stage 2；之後一樣 `git add`。`conflictRows` 的按鈕組多一組 rebase 用的。
  - `Merge…` 以 `mode: "rebase"` 打開合併視窗（`openMergeWindow` 多傳 `commit`、`branch`、`onto`）：左欄 stage 3，標題 `Rebasing <短雜湊> from <branch>`（讀不到 `stopped-sha` 時 `Rebasing from <branch>`）；右欄 stage 2，標題 `Already rebased commits and commits from <onto>`（JetBrains 的字串）。`git.js` 的 `conflictIdentity` 與 `resolveArgs` 多認 `rebase`：左右對應同 `restore`，標成已解決同 `accept`（`git add`）。合併視窗其餘不變；「不能在這裡合併」畫面的指引用 `Accept Yours / Accept Theirs`。
- 進行中時選單停用的規則不變（rebase 本來就算進行中）。

### D7 推送視窗（`mods/aidea/pushview.js`，`view: "push"`）

`Push…` 呼叫 `openOverlay({ mod: "aidea", kind: "window", key: "aidea-push", width: 760, height: 0.6, frame: "none", props: { view: "push", root, branch } })`。視窗自己讀資料、自己執行推送（做法同合併視窗）。推送的流程（`resolveTracking`、`readPushSnapshot`、`push`、`syncReady`、`syncBranch`）放在新檔 `mods/aidea/gitpush.js`，只匯入 `git.js` 與 `gitflow.js`，測試在 `tests/gitpush.test.mjs`；原本打算放進 `gitflow.js`，但那一組太大，拆開後兩個實作工作才不會改同一個檔。讀快照時顯示 `Loading…`。

```
Push Commits                                        3 commits
 main → origin : main
 ──────────────────────────────────────────────────────────────
 a1b2c3d  fix: 修正登入逾時            kay    2026/12/09 14:20
 d4e5f6a  feat: 新增匯出               kay    2026/12/09 11:02
 9f8e7d6  docs: 更新說明               kay    2026/12/08 17:45

                                [Cancel]  [Force Push]  [Push]
```

- **目標**（`git.js` 的 `pushTarget({ branch, upstream, remotes })`，回傳 `{ remote, name, setUpstream }`）：有上游的設定就是上游的遠端與名稱，`setUpstream` 為假；沒有上游時遠端取 `origin`，沒有 `origin` 取清單裡的第一個，名稱與本地分支相同，`setUpstream` 為真。
- **追蹤分支與「是不是新的目標」**是另一件事，與有沒有上游的設定無關（`gitpush.js` 的 `resolveTracking(run, { branch, target, upstream })`）：
  - 有上游的設定：追蹤分支是 `%(upstream)`。
  - 沒有上游的設定：不自己拼 `refs/remotes/<遠端>/<名稱>`（fetch 對應到別處的 repo 會拼錯，審查時實測過），改成讓 git 照 fetch 設定算：`git -c branch.<分支>.remote=<遠端> -c branch.<分支>.merge=refs/heads/<名稱> for-each-ref --format=%(upstream) refs/heads/<分支>`。`-c` 只對這一個指令有效，不會寫進設定（實測過）。
  - 算出來是空的（fetch 設定沒有涵蓋這個分支），或那個 ref 不存在（還沒取回過、遠端的分支被刪掉了）：**新的目標**，標題多 `New`，沒有追蹤分支。
  - ref 存在：不是新的目標，照一般的方式算領先與落後，被拒絕時 D8 可以用。沒有上游的設定、但遠端已經有同名分支而且取回過，就是這一種。
- **打開時讀的快照**：來源 `refs/heads/<分支>` 的雜湊、目標（遠端、名稱、追蹤分支）、追蹤分支的雜湊（沒有就是新的目標）、`git remote get-url --push --all <遠端>` 的結果、領先與落後的數量（`git rev-list --left-right --count <追蹤分支>...<來源雜湊>`）。清單、按鈕狀態、推送的指令都以這份快照為準。
- **多個 push URL**：`get-url --push --all` 超過一行時不支援：`--porcelain` 會對每個位址各輸出一段，可能一個成功一個被拒絕。視窗顯示 `<遠端> has several push URLs. Push from the terminal.`，按鈕是 `Close` 加上停用的 `Force Push` 與 `Push`（所有不支援的原因都用同一個畫面）。
- **要推的提交**：追蹤分支存在（不是新的目標，不論有沒有上游的設定）時是 `git log <追蹤分支的雜湊>..<來源雜湊>`；追蹤分支不存在（新的目標）是 `git log <來源雜湊> --not --remotes=<遠端>/*`。兩者都在最後加 `--`。格式沿用面板提交清單的解析；最多顯示 500 筆（取 501 筆，只知道有沒有超過）；超過時標題是 `500+ commits`，最後一列 `More commits are not shown.`。清單用虛擬清單，列上沒有動作。
- **狀態與按鈕**（`git.js` 的 `pushState({ source, remote, ahead, behind, isNew, name, separatePush })`，`separatePush` 是 push 與 fetch 位址不同）：

  | 狀態 | 顯示 | `Push` | `Force Push` |
  | --- | --- | --- | --- |
  | 新的目標（追蹤分支不存在） | 提交清單，標 `New` | 可 | 停用（沒有東西可以覆蓋） |
  | 雜湊相同 | `Everything is up to date` | 停用 | 停用 |
  | 只領先 | 提交清單 | 可 | 依保護規則 |
  | 領先也落後 | 提交清單，加一行 `<遠端>/<名稱> has <n> commit(s) that are not in <分支>.` | 可（會被拒絕，進 D8） | 依保護規則 |
  | 只落後 | `Nothing to push. <遠端>/<名稱> has <n> commit(s) that are not in <分支>.` | 停用 | 依保護規則 |

  保護規則：目標名稱是 `main` 或 `master` 時停用，原因 `Force push to "<名稱>" is prohibited.`。
- **送出前重新確認**（`Push`、`Force Push` 確認之後都做，包含 D8 更新完再按的那一次）：重讀來源的雜湊與目標；與快照不同（使用者在視窗開著時又提交、rebase、改了上游）就不推，重新讀快照、更新清單，訊息 `<分支> changed since this window was opened. Review the commits and push again.`。
- **push 的位址與 fetch 的不同**（`get-url --push --all` 只有一行，但與 `git remote get-url <遠端>` 不同）：可能只是協定不同（fetch 用 https、push 用 ssh），也可能是兩個不同的 repo，分不出來。這時清單與狀態都是照 fetch 那一邊算的，對 push 那一邊不一定成立：視窗多一行 `The push URL differs from the fetch URL. This list is based on the last fetch.`，而且 `Push` 在「雜湊相同」「只落後」兩種狀態也不停用（真的沒有東西可推時 git 會回報已是最新）。強制推送的 lease 仍用追蹤分支的雜湊，push 那一邊不是這個位置就會被拒絕，不會蓋錯。
- **`Push`**：`git push --porcelain <遠端> <來源雜湊>:refs/heads/<名稱>`。來源用雜湊，推上去的一定是清單上那些提交。結果（`git.js` 的 `parsePush(stdout, code, ref)`）：先看結束碼，再找第二欄結尾是 `:refs/heads/<名稱>` 的那一行的旗標（第二欄是 `<來源>:<目標>`，來源是雜湊）；結束碼不是 0 而旗標是成功，或找到不只一行，都算失敗並顯示輸出。
  - ` `、`*`、`=`、`+` 而且結束碼 0：成功。用 Herdr 的 `notify` 顯示 `Pushed <n> commit(s) to <遠端>/<名稱>`（`=` 是 `Everything is up to date`；強制推送是 `Force-pushed <分支> to <遠端>/<名稱>`），關視窗。面板靠輪詢更新。
  - `setUpstream` 為真時（原本沒有上游的設定），成功之後設上游：`git config branch.<分支>.remote <遠端>` 與 `git config branch.<分支>.merge refs/heads/<名稱>`（就是 `-u` 會寫的兩個設定；來源是雜湊時 `-u` 不會設，實測過）。不用 `git branch --set-upstream-to`：它要的是追蹤分支的名稱，自訂 fetch 對應的 repo 拼不出來，有同名本地分支時還會設到本地分支上（審查時實測過）。任何一個失敗時視窗顯示 `Pushed, but the upstream was not set.` 加 git 的輸出，只剩 `Close`；視窗留著、訊息已經在畫面上，所以不另外發通知。上游被刪掉的分支設定還在，不重設。
  - `!` 而原因是 `fetch first` 或 `non-fast-forward`：D8。
  - `!` 而原因是 `stale info`：訊息 `The remote changed since it was last fetched. Fetch, look at what changed, then force push again.`，只留 `Close`。
  - 其他（認證失敗、連不上、hook 拒絕）：顯示指令與 git 的輸出，視窗留著，可以再按。
- **`Force Push`**：
  - 按下去先確認（`ConfirmView`，`wrap`）：標題 `Force push to <遠端>/<名稱>?`，說明 `Commits on the remote that are not in <分支> will be dropped.`，按鈕 `Force Push`。
  - 指令多一個 `--force-with-lease=refs/heads/<名稱>:<快照裡追蹤分支的雜湊>`。來源同樣用快照的雜湊，所以「遠端被換成什麼」與「遠端原本要是什麼」都是使用者在畫面上看到的那一組。
- 執行期間按鈕停用，顯示 `Pushing…`。從 `Push Rejected` 的畫面按 `Force Push` 時，推送期間仍顯示被拒絕的畫面。確認視窗回來的答案在送出前重新檢查一次能不能強制推送。Esc 與 `Cancel` 關視窗（執行中不關）。開啟時自己取得焦點。按鈕與清單外層的按下都要擋住事件，只留標題列拖動視窗。

### D8 推送被拒絕

視窗換成：標題 `Push Rejected`，訊息 `Remote changes need to be merged before pushing.` 與 `Merge or rebase to keep them, then push again.`，按鈕 `Merge`、`Rebase`、`Force Push`、`Cancel`。`Force Push` 除了 D7 的規則，被拒絕的原因是 `fetch first` 時也停用（原因 `Fetch first to see what changed on the remote.`）：這代表遠端已經不是快照裡的位置，lease 一定不過。

**新的目標被拒絕**（本地沒有這個遠端分支的追蹤分支，遠端卻已經有同名的分支）：沒有東西可以拿來合併或 rebase，不提供 `Merge`／`Rebase`／`Force Push`。訊息 `<遠端> already has a branch named <名稱> with commits that are not in <分支>. Fetch, look at it, then push again.`，只留 `Close`。取回之後再開視窗，它就不是新的目標了。

`Merge` 或 `Rebase`（`gitpush.js` 的 `syncBranch(net, run, snapshot, how, isDir)`，視窗用自己的執行函式呼叫）。**每一步的檢查都是按下去當時重新讀的，不用打開視窗時的狀態**：

1. 起點的檢查（`gitpush.js` 的 `syncReady(run, { branch, source }, isDir)`），任何一項不符就不動 repo：
   - `git symbolic-ref HEAD` 是 `refs/heads/<分支>`；不是：`<分支> is not checked out. Check it out, update it, then push again.`，只留 `Close`。
   - 沒有進行中的操作（用補過 rebase 的 `cleanStart`，D5），也沒有停在 `applying/`、`restoring/` 的備份；有：`Finish the operation in progress first.`。
   - 分支的雜湊仍是快照裡的來源；不是：同 D7 的「送出前重新確認」。
2. `fetchBranch`（D2）。這一步連網路，最長 120 秒。
3. 再做一次第 1 步的檢查（取回期間使用者可能在面板做了別的事）。
4. `Merge`：`applyChange`（`op: "merge"`，對象是 `fetchBranch` 回傳的雜湊）；`Rebase`：`applyChange`（`op: "rebase"`，同一個雜湊）。不走「先收起修改」的那一條。
5. 結果：
   - 乾淨完成：重讀快照（目標不變，來源是更新後的雜湊），視窗回到 D7 的畫面，清單換成更新後要推的提交（合併提交或搬過的提交都在上面），多一行 `Updated from <遠端>/<名稱>. Review the commits, then push.`。不自動推送。重讀時 `HEAD` 已經不在 `refs/heads/<分支>`：訊息 `The repository changed during the update. Check agita, then push again.`，只留 `Close`。再按 `Push` 又被拒絕就再回到 `Push Rejected`，沒有次數上限（每一次都是使用者按的）。
   - 停在衝突或 `stopped`（D5）：訊息 `The update stopped. Finish it in agita, then push again.`，只留 `Close`；面板的進行中提示會出現。
   - 被未提交的修改擋住：repo 沒有被改動，訊息 `You have uncommitted changes. Update the branch in agita (it can stash them), then push again.`，只留 `Close`。擋住的是未追蹤的檔案時（收起修改幫不上忙）：`Untracked files are in the way. Move them, update the branch in agita, then push again.`。
   - 其他失敗：顯示指令與輸出，只留 `Close`。

更新完成之後不自動再推，原因：更新期間使用者在同一個分支上又提交的東西，會跟著更新後的分支一起被推出去，而他沒有在清單上看過（審查時實測過）。合併的結果可以用父提交驗證，rebase 的結果沒有可靠的驗法，所以兩種都改成讓使用者看過再按一次。

### D9 與面板同時操作

推送視窗與面板之間不加鎖（合併視窗那一輪試過共用的忙碌標記，每一版都有漏洞，最後拿掉）。這裡靠的是：

- **推到遠端的內容不會錯**：來源是快照的雜湊、送出前重新確認、強制推送的 lease 用快照裡遠端的雜湊。面板或終端機在視窗開著時移動了分支，結果是「不推、請重看」，不是推出沒看過的東西。
- **D8 的檢查有兩次**（按下時、取回之後）：打開視窗之後或取回期間面板才開始的操作、切走的分支、同一個分支上新的提交，都會被擋下，repo 不動。
- **更新之後不自動推送**：更新完重讀快照、換清單，由使用者再按 `Push`。所以更新期間混進來的任何東西都會先出現在清單上。
- **留下的空檔**：第 3 步檢查完到 git 的 merge／rebase 真正開始之間（兩個本機指令之間，沒有網路），如果面板正好完成一次切換分支，更新會落在另一個分支上。視窗不會自動推送；更新後重讀快照時會發現 `HEAD` 不在原本的分支，請使用者看面板；本地多出來的合併或 rebase 可以從那個分支的 reflog 找回原本的位置。`index.lock` 只能讓「同一瞬間」的兩個 git 指令有一個失敗，擋不了這種先後發生的情形。這與使用者在終端機和面板同時下 git 指令是同一類的事，面板本來就沒有防；寫進已知限制。

### D10 git-script

- 新的選單項目走既有的 `menu` 步驟。`Update` 等連到遠端的項目可以在遠端是本地 bare repo 的丟棄式 repo 上跑。
- 快照的 `progress` 在 rebase 時多 `kind: "rebase"` 的按鈕與 `step`、`total`。
- 推送視窗沒有腳本可以操作（同合併視窗）：git-script 只能把 `Push…` 點開，其餘靠實機。

### D11 測試

- `tests/git.test.mjs`：`parseUpstream`（一般、遠端是 `.`、`merge` 不是分支、沒有追蹤分支）、遠端分支拆成遠端與名稱（遠端名稱含 `/`）、`pushTarget`（有上游、沒有上游有 `origin`、沒有 `origin`、沒有遠端）、`pushState`（表裡的五種狀態各自的按鈕與受保護分支）、`parsePush`（五種旗標、四種拒絕原因、找不到目標那一行、結束碼 1 而旗標是成功、目標出現兩行）、推送與強制推送的參數（來源是雜湊、完整的 ref、`--force-with-lease` 的形式）、`rebaseArgs`（含 `--merge --no-autostash`）、merge 參數含 `--no-autostash`、`sequenceArgs("rebase", …)`、`rebaseProgress`（一般、`detached HEAD`、檔案缺漏、`onto` 對得到與對不到分支、`done` 最後一行是 `pick`／`edit`／`exec`／`reword` 時的 `controls`、還沒做的步驟裡有 `reword` 時的 `controls`）、`blockedBy` 的兩句 rebase 訊息、四個新選單項目的停用與原因、`conflictIdentity`／`resolveArgs` 的 `rebase` 模式、備份 ref 的 `rebase`。
- `tests/gitflow.test.mjs` 與 `tests/gitpush.test.mjs`（真實暫存 repo，遠端是暫存目錄裡的 bare repo，另一個 clone 負責製造遠端的新提交；推送、`resolveTracking`、`syncReady`、`syncBranch` 的在後者）：
  - 更新非目前分支：可以快轉、不能快轉（分支不動）。
  - rebase：乾淨完成、已經是最新、停在衝突後 `Continue`（解成自己的版本）、`Skip`、`Abort`、多個提交時停第二次、解完與上游相同時 `Continue` 直接完成。
  - rebase 被修改擋住（未暫存、已暫存各一）：回報 `blocked` 與檔案清單，repo 不變；`applyWithChangesSaved` 完成後修改放回、沒有備份留下；停在衝突時備份留在 `saved/`，`Abort` 之後放回。
  - rebase 衝突時 `Accept Yours`（取 stage 3）與 `Accept Theirs`、`applyMerged` 的 `rebase` 模式。
  - `rebase.autoStash=true` 加未提交的修改：照樣回報 `blocked`，repo 不變；`merge.autoStash=true` 加會被覆蓋的修改：merge 照樣回報 `blocked`。
  - `cleanStart`：rebase 停在衝突已解完、停在 `edit` 時都回報不乾淨，`applyWithChangesSaved` 不做 reset；`isDir` 丟例外時回報失敗；測試程序的工作目錄不在 repo 裡也判得出 rebase 進行中。
  - 終端機排的 `pick`、`reword` 兩步，停在第一步的衝突：`controls` 為假。
  - 設上游：自訂 fetch 對應、有同名本地分支 `origin/<名稱>` 時，推送後兩個設定都正確。
  - rebase 被未追蹤的檔案擋在中途：回報 `stopped`，rebase 的目錄在；`Abort` 之後回到原本的分支。
  - 更新非目前分支而它只領先上游：回報已是最新，分支不動。
  - 推送：上游已被刪掉（`[gone]`）時當成新的目標，推得上去。
  - `fetchBranch`：遠端有同名的標籤時取到的是分支；一般情形回傳雜湊；fetch 設定只對應 `main` 時取 `topic` 回報失敗，追蹤分支不變。
  - 推送：成功、新分支（設好上游）、沒有東西可推、被拒絕、強制推送成功（遠端被改寫）、只落後時強制推送（遠端退回本地的位置）、lease 過期被拒（遠端不變）、遠端不存在（失敗、輸出保留）、兩個 push URL（拒絕，兩個遠端都不變）。
  - 來源移動：讀完快照後分支多一個提交或被 rebase，送出前的確認擋下，遠端不變。
  - `syncBranch`：merge 後回報新的來源雜湊而且沒有推送、rebase 後同樣、取回期間同一個分支多一個提交（第二次檢查擋下，repo 不動）、比對之後追蹤分支被移動（合併的仍是確認過的雜湊）、更新有衝突（停下，沒有推）、被修改擋住（repo 不變，沒有推）、不是目前分支、已有進行中的操作（不動 repo）；用可以插入動作的執行函式在「起點檢查之後」切到別的分支，確認不推送並回報；在取回期間切走則確認 repo 不動。新的目標被拒絕（遠端已有同名分支）：不更新，回報對應的訊息。沒有上游但追蹤分支存在：不算新的，清單是相對追蹤分支的提交，被拒絕時可以 `Merge`／`Rebase`，推送成功後設好上游；同一個情形在 fetch 對應到 `refs/remotes/cache/*` 的 repo 也成立。
  - 面板的接線（`runApply`）載入不了 node：`Update` 在 fetch 之後確實有合併，由 git-script 在丟棄式 repo 上確認。
- `tests/gitscript.test.mjs`：選單快照有四個新項目與停用狀態；rebase 進行中的快照。
- `pushview.js` 與面板的接線載入不了 node，靠 git-script 與實機：丟棄式 repo 加本地 bare 遠端，走 `Update`、兩種 Pull、rebase 衝突的解法、推送、被拒絕後 `Merge`、`Force Push` 的確認與受保護分支；`pixel-hq` 的複製品上開一次推送視窗。

## Risks / Trade-offs

- [`Force Push` 會改寫遠端] → 來源與 lease 都用快照的雜湊，送出前重新確認；先確認；`main`、`master` 停用。遠端在打開視窗之後被別人推過會被拒絕（`stale info`）；本地分支在這期間被移動則不推、請使用者重看。
- [rebase 會改寫本地的提交] → 只對目前分支、只在使用者選了 `Using Rebase` 或被拒絕後按 `Rebase` 時；`Abort` 可以回到開始之前；git 自己留有 `ORIG_HEAD` 與 reflog。
- [認證要輸入的 repo 不能用] → `GIT_TERMINAL_PROMPT=0` 讓 https 的帳密詢問馬上失敗並顯示 git 的訊息；SSH 的 passphrase 不受這個變數管，會等到 120 秒逾時。兩者都寫進已知限制，逾時保留。
- [推送或拉取很慢時畫面沒有進度] → 顯示正在執行的指令；逾時 120 秒後回報失敗（已經送出的推送可能其實成功了，訊息要說明請 `Fetch` 確認）。
- [rebase 兩邊對調是面板自己的解讀，與 git 的 `--ours`／`--theirs` 相反] → 按鈕與欄標題都用 JetBrains 的說法；`docs/internals.md` 寫明對應；有真實 repo 的測試固定「Accept Yours 取到的是自己的提交」。
- [推送視窗與面板之間沒有鎖] → D9。
- [`rebase-merge` 底下的檔案是 git 的內部格式] → 只讀七個多年沒變的檔案；讀不到或不是停在 `pick` 就退回只顯示狀態、沒有按鈕。

## Open Questions

- JetBrains 更新時對未提交的修改是自動收起還是先問，沒查到；目前先問（D0）。
- JetBrains 推送對話框的標題與目標的畫法所在的檔案沒找到，`Push Commits` 與 `main → origin : main` 是照實際畫面的記憶寫的。
- `notify` 顯示推送成功的通知：2026-12-11 Kay 在 `herdr-skillshare` 看過，正常；其他 layout 沒有另外看。
- 外部審查第一輪 2026-12-10（t2n／Codex）：8 條（2 Critical、6 Important），逐條實測後全部成立，已修：D9 改成執行當下的前後檢查並寫明留下的空檔（1）；推送改用快照的雜湊、送出前重新確認（2）；`fetchBranch` 比對 `FETCH_HEAD` 與追蹤分支（3）；多個 push URL 不支援、`parsePush` 先看結束碼（4）；rebase 加 `--merge --no-autostash`，merge 加 `--no-autostash`（5，後者是查證時多發現的既有問題）；抽出 `runApply`（6）；`pushState` 分五種狀態（7）；`controls` 只在停在 `pick` 時為真，兩份 spec 的例外對齊（8）。
- 外部審查第一輪 2026-12-10（t1d／Antigravity）：9 條（4 Critical、4 Important、1 Minor）。與 t2n 重複而已修的：F2（只落後）、F4 的完整 ref、F5（上游是本地分支）、F8 的檢查順序。新採納：F1 `cleanStart` 補 rebase、`stoppedEmpty` 不對 rebase 做；F3 上游已刪當成新目標；F6 非目前分支只領先時回報已是最新；F7 的五處接縫（`withText`、`controls` 取代 `kind`、改用 `git diff --name-only`、`upToDate`、`stopped`）；F8 `fetch first` 時停用 `Force Push`、3 輪的定義；F9 選單寬度、unborn 的原因、`parsePush` 比對目標端、proposal 的檔案職責。部分採納：F4 建議 fetch 直接寫進 `refs/remotes/<遠端>/<名稱>`，沒有照做，維持「取回後比對，不一致就失敗」——自己拼的追蹤分支名稱在自訂對應的 repo 會寫錯地方，比對的做法在那裡是安全地失敗。
- 外部審查第二輪 2026-12-10（t1d）：8 條（1 Critical、6 Important、1 Minor），全部採納：新的目標被拒絕時不提供更新（R2-1）；D4 改用 `fetchBranch`（R2-2）；有修改的檔案改用兩個 diff 的聯集（R2-3）；設上游用完整 ref、只在原本沒有設定時做（R2-4）；`controls` 為假時不列衝突檔案（R2-5）；`REFS_FORMAT` 加 `%(upstream)`、fetch 設定的情境改由 `Pull into` 觸發（R2-6）；取回之後多檢查一次（R2-7）；checkout 計畫的 `merge --ff-only` 也加 `--no-autostash`（R2-8）。t1d 實測確認：fetch 被拒絕時 `FETCH_HEAD` 仍寫入。
- 外部審查第二輪 2026-12-10（t2n）：7 條（1 Critical、6 Important），全部採納：更新後不自動再推，改成換清單由使用者再按 `Push`（R1，與 JetBrains 不同，記在 D0）；merge 與 rebase 只吃 `fetchBranch` 回傳的雜湊（R2）；`controls` 多看還沒做的步驟（R3）；設上游改成直接寫兩個設定（R4）；`isDir` 的契約與絕對路徑（R5）；有修改的檔案清單（R6，同 t1d R2-3）；push 與 fetch 位址不同時的標示與不停用 `Push`（R7）。
- 外部審查第三輪 2026-12-10（t1d）：可以進實作計畫；0 Critical、0 Important、3 Minor（舊詞殘留、`pushState` 的參數、`git-rebase-todo` 空檔與讀不到的區分），已修。
- 外部審查第三輪 2026-12-10（t2n）：0 Critical、2 Important、1 Minor，全部採納：沒有上游時的追蹤分支改由 git 照 fetch 設定算，不自己拼（T3-1）；「沒有上游」與「新的目標」拆成 `setUpstream` 與「追蹤分支存不存在」兩個獨立的條件，design 與 spec 對齊（T3-2）；舊名稱殘留（T3-3，同 t1d R3-1）。
- 第 1 條留下的空檔（檢查完到 git 開始之間面板剛好完成切換分支）沒有消除，列為已知限制；要消除需要面板與視窗共用的鎖。
- 最終審查（2026-12-11）：0 Critical、1 Important（`Update`／`Pull` 與重試沒有確認 HEAD 還在原分支，已修，見 D3、D4），加 15 條整理項目，全部修完並複審通過。「兩個推送位址」的情境要求 `Push`／`Force Push` 停用而程式原本是不顯示：改程式，不改 spec。
- 實作時自己擬的字串（design 原本沒有寫，Kay 還沒逐字看過）：`Rebase stopped.`、`Rebase stopped; your changes are put back when it ends`、`<分支> has no remote tracking branch.`、`Could not tell which remote <短名稱> belongs to.`、`<分支> is no longer checked out. Nothing was changed.`、`Untracked files are in the way. …`、`More commits are not shown.`、`Loading…`。
- 審查留下不修的小項：`changedFiles` 兩個 diff 有一邊失敗就整個清空；`fetchBranch` 的 `unmapped` 沒有 `failed` 欄位；`isDir` 丟例外在 `attempt`、`sequence`、`syncReady` 沒有測試；更新後 `symbolic-ref` 失敗被報成分支被移動；`pullInto` 重複檢查鎖；`tests/gitscript.test.mjs` 有幾個測試重測 `git.js`；`isDir` 與既有的 `dirExists` 功能重疊；合併視窗的 `titles()` 每次畫面呼叫兩次、沒有單元測試；`Pushed 0 commits` 的說法；推送中重開視窗或切 layout 時結果不會顯示；`menuWidth` 假設每個字 7px；`onBranch` 的「標籤與分支同名」測試只在 HEAD 分離時跑，抓不到用短名稱比對的錯（實作是對的）；`attempt` 回傳的 `stateFailed` 沒有顯示在畫面上。
- 要 Kay 決定的：推送的目標是上游，名稱與分支不同時（`topic` 追蹤 `origin/main` 會推到 `origin : main`，JetBrains 也是）要不要加一行提醒；`branch.pushRemote`、`remote.pushDefault` 目前不看；git 的最低版本沒有寫進文件（`--no-autostash` 要 2.27、`--write-fetch-head` 要 2.29、`--path-format` 要 2.31）。
- 實機確認（2026-12-11，丟棄式 repo 加本機 bare 遠端）：git-script 走過 `Update` 的各種結果、兩種 `Pull into`、rebase 衝突的 `Accept Yours` 加 `Continue`、`Abort`、被修改擋住的 `Show Files` 與 `Stash Changes and Retry`、停在 `edit` 的 rebase；Kay 用滑鼠做了推送、新分支的推送、被拒絕後 `Merge` 再 `Push`、`Force Push`、`main` 上停用、合併視窗解 rebase 衝突、長分支名稱的選單。沒有實機試到的：rebase 的 `Skip` 與 `Accept Theirs`、`Update` 遇到衝突或被擋住、被拒絕畫面的 `Rebase`／`Cancel`／`Force Push`、視窗開著時分支變動、lease 過期、多個 push URL、選單停用原因的提示。逐條記在 `docs/spec.md` 的附註。
- `pixel-hq` 的複製品上推送視窗打得開；Herdr 記住拖曳過的位置，視窗變小後不會拉回來，當時右半邊在畫面外（`docs/spec.md` KI-57，Herdr 管的，mod 改不了）。
