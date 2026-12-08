## Why

agita（底部 git 面板）目前只能切換分支、建分支、fetch。Kay 常用的 cherry-pick、merge、revert 都還要回到終端機做，做到一半有衝突時，面板也看不出 repo 停在「進行中」。這是 `git-log-panel` 規劃的第 2 批；三方合併視窗另開 change（2b），這個 change 是 2a。原則照舊：行為、用詞、預設值對齊 JetBrains。

## What Changes

- 提交的右鍵選單加 `Cherry-Pick`、`Revert Commit`；分支的右鍵選單加 `Merge '<分支>' into '<目前分支>'`。沒有衝突時直接完成並建立提交，訊息用 git 預設的。
- 停用的情況：提交已經在目前分支上時 `Cherry-Pick` 停用；merge 提交的 `Revert Commit` 停用；目前分支本身與分離 HEAD 時 `Merge` 停用；有操作進行中時 checkout、cherry-pick、revert、merge 都停用。
- 被未提交的修改擋住時對齊 JetBrains：merge 顯示會被覆蓋的檔案與 `Smart Merge`、`Don't Merge`；cherry-pick 與 revert 顯示失敗原因與 `Show Files`、`Stash Changes and Retry`。修改先備份、收起來、做完放回去；放回去有衝突時照衝突處理。被未追蹤的檔案擋住時只顯示訊息。
- repo 停在 merge、cherry-pick、revert 的進行中時（不論是面板還是終端機開始的），面板頂端顯示進行中的提示與衝突檔案。每個衝突檔案可以在 aidea 編輯器打開、`Accept Yours`、`Accept Theirs`；整個操作有 `Continue`（確認沒有衝突標記後加入並繼續）與 `Abort`。
- rebase 進行中時只顯示狀態，不提供按鈕。

不做：三方合併分頁（2b）、一次選多個提交、修改提交訊息、merge 的選項（`--no-ff`、`--squash` 等）、部分檔案的 cherry-pick、rebase 的操作、shelve（Herdr 沒有 shelf，只用 git stash）。

## Capabilities

### New Capabilities
- `git-apply-changes`: agita 的 cherry-pick、revert、merge，被修改擋住時的處理，進行中狀態的顯示與衝突處理（Accept Yours/Theirs、Continue、Abort）。

### Modified Capabilities

（無；進行中時 checkout 停用寫在新的 capability 裡。）

## Impact

- 修改：`mods/aidea/git.js`（參數、解析、進行中狀態、衝突標記判斷）、`mods/aidea/gitflow.js`（各流程）、`mods/aidea/gitactions.js`（選單、訊息區、按鈕）、`mods/aidea/gitview.js`（進行中提示、輪詢）、`mods/aidea/gitscript.js`（腳本能點進行中提示的按鈕）、測試 `tests/git.test.mjs`、`tests/gitflow.test.mjs`、`tests/gitscript.test.mjs`、文件 `docs/spec.md`、`docs/internals.md`、`RECIPE.md`。
- 會改使用者的 repo：只在使用者點選單或按鈕時。`Stash Changes and Retry` 與 `Smart Merge` 會暫時收起未提交的修改，並在 `refs/aidea/` 底下留備份 ref。
- 不需要改 layout，安裝後即可用。
