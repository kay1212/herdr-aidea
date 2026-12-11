## Why

agita 現在只能 `Fetch`：要把遠端的提交拉進來、把本地的提交推上去，都得回終端機。rebase 進行中時面板也只顯示狀態，沒有辦法在面板裡收尾。這是 `git-log-panel` 規劃的第 3 批的前半（3a：遠端）；reset、squash、Force Checkout、丟掉本地提交另開 change（3b）。原則照舊：行為、用詞、預設值對齊 JetBrains。

## What Changes

- 本地分支的右鍵選單加 `Update`：目前分支是 fetch 之後把上游合併進來；不是目前分支的只在可以快轉時更新，不切過去。沒有上游的分支停用。
- 遠端分支的右鍵選單加 `Pull into '<目前分支>' Using Merge` 與 `Pull into '<目前分支>' Using Rebase`：fetch 那個分支之後合併或 rebase。
- 用 merge 拉的時候，衝突、被未提交的修改擋住，都走 2a 既有的做法（進行中提示、`Smart Merge`／`Don't Merge`、合併視窗）。
- rebase：新的操作。被未提交的修改擋住時提供 `Stash Changes and Retry`（沿用 2a 的備份機制）。
- rebase 進行中（不論是面板還是終端機開始的）：提示列顯示正在 rebase 哪個分支、到第幾個提交，提供 `Continue`、`Skip`、`Abort`；衝突檔案有 `Open`、`Merge…`、`Accept Yours`、`Accept Theirs`。rebase 時 git 的兩邊與直覺相反，面板與合併視窗照 JetBrains 對調，`Yours` 指正在搬的那個自己的提交。
- 本地分支的右鍵選單加 `Push…`，打開推送視窗（獨立視窗，同合併視窗的做法）：顯示 `<分支> → <遠端> : <名稱>` 與要推的提交清單，按鈕 `Push`、`Force Push`、`Cancel`。還沒有上游的分支推到同名分支並設好上游。
- `Force Push` 用 `--force-with-lease`，先確認；目標是 `main` 或 `master` 時停用。
- 推送被遠端拒絕時，視窗顯示 `Push Rejected`，提供 `Merge`、`Rebase`、`Cancel`：先拉，拉完列出更新後要推的提交，由使用者再按 `Push`；拉的時候有衝突或被未提交的修改擋住就停下來，由使用者在面板處理完再推。

不做：在推送視窗改目標分支名稱、`Push Tags`、看每個提交改了哪些檔案、一次處理多個 repo、輸入密碼或 passphrase（沒有終端機可以回答；已經由 SSH agent 或系統鑰匙圈處理的認證不受影響）、`rebase-apply`（`git am` 式）與停在編輯提交、編輯訊息或失敗指令的 rebase 操作（只顯示狀態）、發起互動式 rebase、有多個推送位址的遠端、上游是本地分支的分支、把 GitHub 的分支保護規則同步進來。

## Capabilities

### New Capabilities
- `git-remote-sync`: agita 的拉與推：`Update`、`Pull into Current`、rebase 與它的進行中處理、推送視窗、Force Push、推送被拒絕時的處理。

### Modified Capabilities
- `git-apply-changes`: 「進行中的狀態」原本規定 rebase 進行中只顯示狀態、不提供按鈕；改成提供 `Continue`、`Skip`、`Abort` 與衝突檔案的處理（`rebase-apply` 式的 rebase 仍只顯示狀態）。

## Impact

- 新增：`mods/aidea/pushview.js`（推送視窗）。
- 修改：`mods/aidea/git.js`（拉、推、rebase 的參數與輸出解析、推送目標、rebase 進行中的狀態、選單狀態、備份 ref 的操作名稱）、`mods/aidea/gitflow.js`（更新、rebase、推送的流程）、`mods/aidea/gitactions.js`（選單項目與寬度、讀 rebase 進行中的細節、進行中提示與按鈕、打開推送視窗）、`mods/aidea/gitview.js`（選單的接線）、`mods/aidea/gitscript.js`、`mods/aidea/mergeview.js`（rebase 模式：兩邊對調）、`mods/aidea/main.js`（`view: "push"`）、測試 `tests/git.test.mjs`、`tests/gitflow.test.mjs`、`tests/gitscript.test.mjs`、文件 `docs/spec.md`、`docs/internals.md`、`RECIPE.md`。
- 會連到遠端：`Update`、`Pull into Current`、`Push`、`Force Push`，只在使用者點選單或按鈕時。`Push` 與 `Force Push` 會改動遠端的分支。
- 會改使用者的 repo：合併、rebase（改寫目前分支還沒推上去的提交）、快轉非目前分支。
- 不需要改 layout。
