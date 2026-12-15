## Why

agita 還沒有任何「把東西丟掉」的操作：把分支退回某個提交、拿掉一個還沒推的提交、不管未提交的修改直接切分支，都得回終端機。切到遠端分支而同名的本地分支有自己的提交時，面板只切過去並說明，沒有辦法選擇怎麼處理（`docs/spec.md` KI-34）。這是 `git-log-panel` 規劃的第 3 批的後半（3b）。原則照舊：行為、用詞、預設值對齊 JetBrains。

## What Changes

- 提交的右鍵選單加 `Reset Current Branch to Here…`：打開 `Git Reset` 視窗，選 `Soft`、`Mixed`、`Hard`、`Keep`（預設 `Mixed`，同一次 Herdr 執行期間記住上次選的；按下去之後先確認 HEAD 沒有換、沒有別的操作在進行），按 `Reset` 執行。
- `Hard` 會丟掉未提交的修改：動手前先留一份備份，之後提示列有 `Restore Changes`（放回）與 `Delete Backup`（丟掉）。這種備份另外存放，不會被之後的操作自動放回。`Keep` 被未提交的修改擋住時提供 `Hard Reset` 與 `Don't Reset`。
- 未追蹤的檔案（含被忽略的）不會被 `Hard` 重設或 `Force Checkout` 覆蓋：會覆蓋就拒絕並列出檔案，比對不分大小寫。這些操作一律不遞迴進子模組；`Hard` 重設與 `Force Checkout` 遇到目標要把子模組的位置換成別的東西時也拒絕（`Keep` 重設、`Undo` 與一般切換不做這項檢查，與既有的 `Checkout` 相同）。
- 切換被未提交的修改擋住時，訊息區在 `Smart Checkout`、`Don't Checkout` 之外多一個 `Force Checkout`：丟掉修改直接切過去，同樣先留備份。未追蹤的檔案擋住時不提供（與 JetBrains 相同）。
- 提交的右鍵選單加 `Drop Commit`：先確認，再把那個提交從目前分支的歷史裡拿掉（rebase）。不在目前分支裡的提交、合併提交、已經推到 `main` 或 `master` 的提交停用並說明原因。當場完成時訊息區有 `Undo`（有已暫存的修改時不能復原；經過衝突才完成的沒有 `Undo`）。
- **BREAKING**（行為改變）遠端分支 `Checkout`、同名的本地分支有遠端沒有的提交時：不再直接切過去，改成先問 `Rebase onto Remote`、`Drop Local Commits` 或 `Cancel`。`Drop Local Commits` 被未提交的修改擋住時只有 `Force Checkout` 與 `Don't Checkout`，而且不改本地分支的上游設定。`Rebase onto Remote` 之後 repo 在本地分支上，衝突後放棄也是。

不做：`Squash Commits…`、一次選多個提交、改提交訊息、互動式 rebase（另開 3c）；`Smart Reset`（`Hard Reset` 留的備份用 `Restore Changes` 放回是同樣的結果）；HEAD 分離時的 `Drop Commit`；丟掉第一個提交；丟掉之後還有合併提交的提交；reset 視窗的選擇在 Herdr 重開後還記得；刪除或改名分支。

## Capabilities

### New Capabilities
- `git-reset-drop`: agita 裡改寫目前分支位置的操作：`Reset Current Branch to Here…`（四種模式與 `Git Reset` 視窗）、`Drop Commit` 與它的 `Undo`。

### Modified Capabilities
- `git-checkout`: 「切換分支」：同名的本地分支有遠端沒有的提交時，從「切過去、不改指向並說明」改成詢問 `Rebase onto Remote`／`Drop Local Commits`／`Cancel`。「git 拒絕時原樣回報」：被未提交的修改擋住時多提供 `Force Checkout`，它會在使用者選擇之後丟棄修改（先留備份）。

## Impact

- 新增：`mods/aidea/resetview.js`（`Git Reset` 視窗）。
- 修改：`mods/aidea/git.js`（reset、強制切換、丟提交的參數與選單狀態、切換計畫、備份 ref 的操作名稱）、`mods/aidea/gitflow.js`（留備份後 reset 或強制切換、丟提交與復原）、`mods/aidea/gitactions.js`（選單項目、打開視窗、訊息區與提示列的新按鈕、丟提交與 rebase 的控制流程、訊息區按鈕在操作進行中的停用規則、讀出被丟掉的修改的備份並納入輪詢）、`mods/aidea/gitview.js`（接回視窗的答案、refs 變了清掉選單的查詢快取）、`mods/aidea/gitscript.js`（回答視窗的步驟）、`mods/aidea/main.js`（`view: "reset"`），測試 `tests/git.test.mjs`、`tests/gitflow.test.mjs`、`tests/gitscript.test.mjs`。
- 文件：`docs/spec.md`（新條目、改寫 GP-39 與 GP-48、移除 KI-34）、`docs/internals.md`、`README.md`、`AGENTS.md`（測試說明若有變）。
- 不新增 layout 節點，不改 `keys.json`、`setup.js`；`RECIPE.md` 只補模組與 props 的說明（`resetview.js`、`view: "reset"`、`refs/aidea/discarded/`）。
- 新的 ref 位置 `refs/aidea/discarded/`。
- 這些操作會永久改變分支的位置或丟掉未提交的修改；只在使用者點選單或按鈕時執行，都不連到遠端。
