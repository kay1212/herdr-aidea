## Why

agita 的分支樹只能切換、建立、合併、更新與推送分支；用完的分支要刪、取錯名字的分支要改，都得回終端機。這是 `docs/spec.md` KI-58 最後一句列的「刪除、改名分支」。原則照舊：行為、用詞、預設值對齊 JetBrains，不同的地方逐條說明原因。

## What Changes

- 本地分支的右鍵選單最後加兩項，順序照 JetBrains：`Rename…`、`Delete`。目前所在的分支沒有 `Delete`（JetBrains 是隱藏，不是停用），`Rename…` 可以用在目前所在的分支。遠端分支與 tag 兩項都沒有。
- `Delete`：分支已經完全合併時直接刪掉，不問；有還沒合併的提交時先不刪，打開確認視窗列出會丟掉的提交，按 `Delete` 才強制刪除。完成後訊息區是 `Deleted Branch: <名稱>`，強制刪除時多一行 `Unmerged commits were discarded`，並有 `Restore`：把分支建回原本的提交，連上游設定一起恢復。
- `Rename…`：打開改名視窗（標題 `Rename Branch <名稱>`，欄位 `Branch Name:` 預先填好舊名稱並全選，有上游時多一個勾選框 `Unset upstream branch`，按鈕 `Rename` 與 `Cancel`）。打字時空格自動換成 `-`，不合法的字元直接丟掉；名稱有問題時視窗顯示 JetBrains 原文的錯誤，`Rename` 不能按。完成後狀態列是 `Branch <舊> was renamed to <新>`。上游設定跟著保留（勾了勾選框才取消），遠端分支不動。
- git-script 新增回答改名視窗的步驟；確認刪除沿用既有的 `confirm` 步驟。

不做：刪除遠端分支與刪除後的 `Delete Tracked Branch`（另一批）、`View Commits`（改成刪除前的確認視窗）、一次刪多個分支、tag 的刪除、改名後的復原。

## Capabilities

### New Capabilities
- `git-branch-ops`: 本地分支的 `Rename…` 與 `Delete`：選單項目與顯示條件、刪除前對未合併提交的確認、刪除後的 `Restore`、改名視窗與名稱的檢查。

### Modified Capabilities

（沒有。既有規格沒有列出分支選單的項目，這次不改它們的需求。）

## Impact

- 新增：`mods/aidea/renameview.js`（改名視窗，`view: "rename"`）。
- 修改：`mods/aidea/git.js`（名稱的整理與檢查、選單狀態、只差大小寫的名稱的判斷、訊息的文字、git-script 的新步驟）、`mods/aidea/gitflow.js`（刪除、強制刪除、復原、改名）、`mods/aidea/gitactions.js`（選單項目、兩個流程、確認與改名的問題）、`mods/aidea/gitview.js`（接改名視窗的答案）、`mods/aidea/confirmview.js`（內容可以有多行）、`mods/aidea/gitscript.js`、`mods/aidea/main.js`；對應的測試檔。
- 文件：`docs/spec.md`（新條目、改寫 GP-35、KI-58，SC-02）、`docs/internals.md`、`RECIPE.md`、`README.md`、`AGENTS.md`。
- 不新增 layout 節點，不改 `keys.json`、`setup.js`；兩個視窗都是不屬於 layout、可以移動的獨立視窗，任何 layout 都能開。
- 刪除分支會讓只在該分支上的提交變成無法從任何分支到達；只在使用者點選單（未合併時再確認）後執行，完成後可以 `Restore`。兩個操作都不連到遠端。
