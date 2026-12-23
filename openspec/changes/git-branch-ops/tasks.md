## 1. 探針：輸入變動時改寫內容（實機，改名視窗建在它的結果上）

- [x] 1.1 暫時的 `renameview.js` 探針：`InputState` 在 `init` 建立（`value` 是舊名稱）、`focus()`、`set_selected_range` 全選；`on("change")` 裡在內容含空格時 `set_value` 換成 `-` 並把游標放到結尾，記下 `change` 有沒有再被觸發、游標位置、`Enter` 觸發的是不是 `submit`、`Esc` 由誰收到，寫在視窗裡；安裝前先問 Kay，請 Kay 打字、貼上含空格的文字、按 `Enter` 與 `Esc`
- [x] 1.2 依 1.1 的結果選定 D5 的主案或備案；拿掉探針，結果記在 SDD 的 ledger，由第 5 組寫進 `docs/internals.md`

## 2. 純邏輯（`mods/aidea/git.js`、`tests/git.test.mjs`、`tests/gitscript.test.mjs`）

- [x] 2.1 先寫測試：`branchMenuState`（D1）；刪除確認視窗的行與基準的短名稱（D2）；`cleanBranchTyping`、`cleanBranchName`、`validBranchName`、`caseTwin`、`renameError`（D2、D5 每一條與順序）；刪除、復原、改名的訊息文字；git-script 的 `rename` 步驟的解析與快照的 `question`（D6）
- [x] 2.2 實作，`node --test tests/git.test.mjs tests/gitscript.test.mjs` 全過

## 3. 會改動 repo 的流程（`mods/aidea/gitflow.js`、`tests/gitflow.test.mjs`）

- [x] 3.1 先寫真 repo 的測試：`readBranches`、`readWorktreeHeads`、`deleteBranch`、`forceDeleteBranch`、`restoreBranch`、`renameBranch`（D7 列的每一項）
- [x] 3.2 實作，`node --test tests/gitflow.test.mjs` 全過

## 4. 面板與視窗（`mods/aidea/renameview.js`、`mods/aidea/confirmview.js`、`mods/aidea/gitactions.js`、`mods/aidea/gitview.js`、`mods/aidea/gitscript.js`、`mods/aidea/main.js`）

- [x] 4.1 `renameview.js`：改名視窗（D5，照 1.2 選定的做法；三個出口都釋放輸入狀態），`main.js` 在 `view: "rename"` 時使用它
- [x] 4.2 `confirmview.js`：props `lines` 與有 `lines` 時的排版（D2）
- [x] 4.3 `gitactions.js`：`menuItems` 加 `Rename…` 與 `Delete`（D1）；`deleteBranchFlow`、確認視窗的問題與 `forceDeleteFlow`、`Restore`（D2、D3）；`askRename` 與 `renameFlow`（D4）；`answerPending` 的兩個新分支；四個寫入流程動手前重看 `locked`、只寫狀態列，`busy` 時把原本的訊息放回去（D2）
- [x] 4.4 `gitview.js`：`takeAnswers` 在 `rename` 時讀 `aidea.rename`
- [x] 4.5 `gitscript.js`：`rename` 步驟、`confirm` 多認 `deleteBranch`、快照的 `question`（D6）
- [x] 4.6 `herdr-app check` 對暫存的 `HERDR_APP_HOME` 通過（不寫入 Kay 的 Herdr）

## 5. 文件

- [ ] 5.1 `docs/spec.md`：新條目（選單、刪除、復原、改名、改名視窗、git-script）標〔未驗證〕；改寫 GP-35 與 KI-58（拿掉「刪除、改名分支」，加上這次不做的）、SC-02（`"rename"`）；D2 Risks 的空窗列為已知問題
- [ ] 5.2 `docs/internals.md`：新的小節（兩個流程、改名視窗、名稱的規則、探針結果）、12.12 的新步驟、與 JetBrains 的差異表
- [ ] 5.3 `RECIPE.md`（模組、`view: "rename"` 的 props、分支選單的表）、`README.md`、`AGENTS.md`（`gitflow.js` 涵蓋的流程、測試時間有變就更新）

## 6. 驗證

- [ ] 6.1 `node --test tests/*.test.mjs` 與 `bash tests/install.test.sh` 全綠；`herdr-app check ~/.config/herdr-app/mods/aidea`
- [ ] 6.2 丟棄式 repo 上用 git-script 走主要路徑（安裝前先問 Kay）：本地分支選單的項目與順序、目前分支沒有 `Delete`、遠端分支兩項都沒有；刪已合併的分支與 `Restore`；刪未合併的分支（快照的 `question.lines`）、`confirm` 後的訊息與 `Restore`（上游恢復）；合併進 HEAD 但沒推到上游的分支；改名（上游保留）、改目前分支的名稱、`unset`、名稱已存在時這一步回報錯誤；問題等著時在別的終端機開始 merge 再回答（D7：`busy`，分支不變）；結果寫回 `docs/spec.md`
- [ ] 6.3 Kay 手動確認：兩個視窗的大小與位置、拖標題列移動與記住位置、拖完之後打字仍進輸入、改名視窗打開時全選、打空格變 `-`、不合法的字元被拿掉、錯誤訊息與 `Rename` 停用、`Enter` 與 `Esc`、勾選框；確認視窗的未合併清單看得清楚；改名視窗開著時在終端機開始一個停在衝突的 merge，等提示列出現再按 `Rename`（D7：分支不變、提示列與訊息還在、狀態列說明原因）
- [ ] 6.4 在 `pixel-hq` 上確認選單與兩個視窗（這次沒有新的 layout 節點；`main` 上是否要看由 Kay 決定）
