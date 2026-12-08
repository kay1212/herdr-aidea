## 1. 純邏輯（`mods/aidea/git.js`、`tests/git.test.mjs`）

- [x] 1.1 先寫測試：各操作與 `--continue`／`--abort`／`--skip`、`Accept Yours`／`Theirs`／`git rm` 的參數；merge 對象與同名標籤時的訊息；選單停用規則（merge 提交、分離 HEAD、目前分支、進行中含 New Branch）；`blockedBy` 的六種實測訊息與兩種縮排的檔案清單；進行中狀態與 `ls-files -u` 的解析；「可以自動標記為已解決」的判斷（標記、二進位、缺 stage）（design D1、D3、D4、D5）
- [x] 1.2 實作 `git.js`，測試全過

## 2. 流程（`mods/aidea/gitflow.js`、`tests/gitflow.test.mjs`）

- [ ] 2.1 先寫測試（真實暫存 repo），涵蓋 design D6 列出的每一項（design D2、D3、D3a、D3b、D5）
- [ ] 2.2 實作 `gitflow.js`，測試全過

## 3. 面板（`mods/aidea/gitactions.js`、`mods/aidea/gitview.js`、`mods/aidea/gitscript.js`、`tests/gitscript.test.mjs`）

- [ ] 3.1 選單項目與停用（含右鍵時查 `--is-ancestor`、慢回來的結果不蓋到另一次選單）、訊息區的 `Smart Merge`／`Don't Merge`、`Show Files`／`Stash Changes and Retry`、放回衝突的 `Keep My Changes`／`Keep Committed`／`Done`、`Restore Changes`（design D1–D3b）
- [ ] 3.2 進行中提示：讀取（含 `MERGE_MSG`、rebase 的 `test -d`、備份 ref）並加入輪詢比對、顯示、衝突檔案的 `Open`／`Accept Yours`／`Accept Theirs`、`Continue`／`Skip`／`Abort`、rebase 只顯示（design D3b、D4、D5）
- [ ] 3.3 `git-script`：`menu` 步驟等 `--is-ancestor` 完成、新按鈕、快照加進行中狀態，`tests/gitscript.test.mjs` 補上（design D7）
- [ ] 3.4 對暫存副本跑 `herdr-app check`，沒有錯誤

## 4. 文件

- [ ] 4.1 `docs/spec.md` GP 章新增條目（〔未驗證〕）；`docs/internals.md` 第 12 節補上新流程、備份 ref、進行中狀態的讀法；`RECIPE.md` 的指令與外部程式清單

## 5. 安裝與實機確認（開始前停下來問 Kay）

- [ ] 5.1 `scripts/install.sh --dry-run` 給 Kay 看，Kay 存檔後安裝
- [ ] 5.2 在丟棄式 repo 上用 `git-script` 跑：cherry-pick、revert、merge 的成功；merge 衝突後 `Accept Theirs` 與 `Continue`；`Abort`；被修改擋住後 `Smart Merge` 與 `Stash Changes and Retry`
- [ ] 5.3 在終端機對丟棄式 repo 開始一個有衝突的 merge，確認面板跟上；Kay 用滑鼠點一次右鍵選單與進行中提示的按鈕
- [ ] 5.4 在 `pixel-hq` 的複製品上確認 agita 的進行中提示顯示正常（基本要件），複製品用完刪掉
- [ ] 5.5 `docs/spec.md` 把確認過的條目改成〔已驗證〕；清掉暫存 repo、截圖與暫存檔
