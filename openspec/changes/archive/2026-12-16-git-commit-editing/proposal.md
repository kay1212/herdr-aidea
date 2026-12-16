## Why

agita 的提交清單一次只能選一個提交，改寫歷史只有 `Drop Commit`：要改一則提交訊息、把幾個提交併成一個、一次丟掉好幾個提交，都得回終端機跑 `git rebase -i`。這是 `git-log-panel` 規劃的第 3 批的最後一段（3c），補上 `docs/spec.md` KI-58 列的「多選提交、`Squash Commits…`、改提交訊息」。原則照舊：行為、用詞、預設值對齊 JetBrains，不同的地方逐條說明原因。

## What Changes

- 提交清單可以多選：cmd-點一下加入或移出選取，shift-點一下選取從上次點的那一列到這一列的範圍（cmd-shift 是把範圍加進既有的選取）。一般的點一下與現在相同，只選那一列。詳情欄顯示最後點的那個提交，上方多一行說明選了幾個。右鍵點在選取範圍裡的列，選單對整個選取；點在範圍外，先改成只選那一列。
- 提交的右鍵選單加 `Edit Commit Message…`（只選一個時才有）：打開提交訊息視窗，改完按 `OK`，把那個提交的訊息換掉，它之後的提交照原樣接上。工作目錄與索引完全不動，有未提交的修改也可以做。完成時訊息區有 `Undo`。
- 提交的右鍵選單加 `Squash Commits…`（選兩個以上才有）：選的提交必須在目前分支的歷史裡相鄰，否則停用並說明；打開提交訊息視窗，預設訊息照 JetBrains 的規則由各提交的訊息組成，按 `OK` 把它們併成一個提交。同樣不動工作目錄與索引，有 `Undo`。
- `Drop Commit` 可以一次丟好幾個：選兩個以上時標籤是 `Drop Commits`，選的提交不必相鄰；確認視窗、完成訊息與 `Undo` 照 JetBrains 的單複數用詞。單選時的行為與字串不變。
- 改提交訊息與壓縮直接用 git 物件組出新的提交，最後才以「原本指向哪裡就換成哪裡」的方式移動分支；移動之前任何一步不確定就不動分支，移動的結果不明時重讀分支照實說明。三個操作的 `Undo` 都照 JetBrains，在改寫過的提交已經推到遠端 `main` 或 `master` 時拒絕。丟提交仍用 rebase，衝突時面板既有的 rebase 提示列（`Continue`／`Skip`／`Abort`）照常可用。
- 改提交訊息與壓縮完成後，照 `git rebase` 的做法複製 notes（依使用者的 `notes.rewriteRef` 等設定）並執行 `post-rewrite` hook；這兩步失敗時不回滾，完成訊息會說明。git 早於 2.40 而 repo 有 `post-rewrite` hook 時拒絕並說明。
- 新的獨立視窗：提交訊息視窗，標題列可以拖曳，多行輸入，`Cmd+Enter` 等於 `OK`，`Esc` 等於 `Cancel`。按 `OK` 之後失敗時，打的訊息留成草稿，訊息區的 `Reopen Message…` 可以帶著它重新打開（只在記憶體，面板重新載入就沒有了）。
- git-script 的 `commit` 步驟可以帶修飾鍵，新增回答提交訊息視窗的步驟；快照多出選取清單與正在等回答的問題。

不做：`Interactively Rebase from Here…`、`Fixup`／`Squash Into`、不相鄰提交的壓縮（JetBrains 會重排歷史）、改完訊息後的 `Edit again`、改 HEAD 以外的合併提交的訊息、HEAD 分離時的這三個操作、多選時的 `Cherry-Pick` 與 `Revert Commit`。

## Capabilities

### New Capabilities
- `git-commit-editing`: 多選之後的提交選單（對象、項目與順序），以及改寫目前分支歷史但不碰工作目錄的兩個操作：`Edit Commit Message…`、`Squash Commits…`，含提交訊息視窗與它們的 `Undo`。

### Modified Capabilities
- `git-reset-drop`: 「丟掉一個提交」改名為「丟掉提交」，可以一次丟掉多個（標籤、確認、完成訊息依數量），停用條件改成對整個選取判斷，並且不受使用者的 rebase 設定影響（不重排、不移動其他分支）；「復原丟掉的提交」涵蓋一次丟掉多個的情況，並在重新接上的提交已推到受保護分支時拒絕。
- `git-panel`: 「提交清單」加上多選；「提交詳情與 diff」說明多選時詳情欄顯示哪一個提交。

## Impact

- 新增：`mods/aidea/messageview.js`（提交訊息視窗，`view: "message"`）。
- 修改：`mods/aidea/git.js`（選取的計算、多選的選單狀態、提交物件的解析、訊息整理與壓縮的預設訊息、丟提交的 rebase 參數與 sequence editor、git-script 的新步驟與快照欄位）、`mods/aidea/gitflow.js`（選取的檢查、用 git 物件改寫提交鏈、`update-ref` 的比對交換、改寫後的 notes 與 `post-rewrite` hook、改寫的 `Undo`、多個提交的丟棄）、`mods/aidea/gitactions.js`（選單項目、選取的查詢、打開視窗、各流程與訊息、失敗時的草稿與 `Reopen Message…`）、`mods/aidea/gitview.js`（多選的點擊、列的底色、詳情欄的說明、接回訊息視窗的答案）、`mods/aidea/gitscript.js`、`mods/aidea/main.js`（`view: "message"`），測試 `tests/git.test.mjs`、`tests/gitflow.test.mjs`、`tests/gitscript.test.mjs`。
- 文件：`docs/spec.md`（新條目、改寫 GP-35、GP-111、GP-129 至 GP-131、KI-58，SC-02、SC-05、SC-06）、`docs/internals.md`、`RECIPE.md`（模組與 props）、`README.md`。
- 不新增 layout 節點，不改 `keys.json`、`setup.js`；視窗是不屬於 layout 的獨立視窗，任何 layout 都能開。
- 新的外部程式用法：丟提交時 git 透過 `sh` 執行一段 `awk` 改寫 rebase 的待辦清單（`awk`、`mv`、`sh` 是 macOS 內建）；改提交訊息與壓縮時面板以 `sh` 把對照表導進 `git notes copy`、以 `test` 檢查 hook、以 `rm` 刪掉 git 資料夾裡的暫存檔，並執行使用者的 `post-rewrite` hook。
- 這些操作會改寫目前分支的歷史（提交雜湊會變）；只在使用者點選單並確認後執行，都不連到遠端。已經推到遠端 `main` 或 `master` 的提交不能改。
