## 1. 參數、解析與判斷（`mods/aidea/git.js`、`tests/git.test.mjs`）

- [x] 1.1 先寫測試：`REFS_FORMAT` 加 `%(upstream)` 與 `parseRefs` 的欄位、上游與遠端分支的拆解（含上游是本地分支）、推送目標、`pushState` 的五種狀態、推送與強制推送的參數（來源是雜湊）、`parsePush` 的旗標、拒絕原因與結束碼、受保護分支、`rebaseArgs` 與 merge 參數（含 checkout 計畫的 `--ff-only`）的 `--no-autostash`、rebase 的 `sequenceArgs`、`rebaseProgress` 與 `controls`（含還沒做的步驟）、`pullLabel` 與選單寬度、`blockedBy` 的 rebase 訊息、四個新選單項目的停用與原因、`conflictIdentity`／`resolveArgs` 的 `rebase` 模式、備份 ref 的 `rebase`（design D1、D2、D5、D6、D7、D11）
- [x] 1.2 實作，測試全過

## 2. 流程（`mods/aidea/gitflow.js`、`tests/gitflow.test.mjs`）

- [x] 2.1 先寫測試（真實暫存 repo 加 bare 遠端）：`cleanStart` 認得 rebase（`isDir` 參數）、`attempt` 的 `upToDate` 與 rebase 的 `stopped`、`fetchBranch`（含 fetch 設定沒有涵蓋的分支、同名標籤）、非目前分支只領先、上游已刪的推送、新的目標被拒絕、`resolveTracking`（有上游、沒有上游而追蹤分支存在、自訂 fetch 對應、沒有對應）、取回期間切走分支、有修改的檔案清單（只在索引裡的修改）、autoStash 設定下仍回報被擋住、來源移動時不推、多個 push URL、`syncReady` 的兩次檢查、`syncBranch` 更新後不推送、`isDir` 的契約、設上游的兩個設定、更新非目前分支、rebase 的各種結果與 `Continue`／`Skip`／`Abort`、被修改擋住與 `applyWithChangesSaved`、rebase 衝突的選邊與 `applyMerged` 的 `rebase` 模式、推送的各種結果、`syncBranch`（design D3、D5、D6、D7、D8、D11）
- [x] 2.2 實作，測試全過

## 3. 面板（`mods/aidea/gitactions.js`、`mods/aidea/gitview.js`、`mods/aidea/gitscript.js`、`tests/gitscript.test.mjs`）

- [x] 3.1 抽出 `runApply`，`applyFlow` 改用它；四個選單項目與停用原因；`Update`（目前與非目前分支）、兩種 `Pull into Current` 的流程與訊息；rebase 被擋住時的 `Show Files`／`Stash Changes and Retry`（design D1–D5）
- [x] 3.2 rebase 進行中：讀取細節（含 `done` 與 `git-rebase-todo`）、`withText` 納入進度欄位、按鈕與流程改看 `controls`、`controls` 為假時只顯示狀態、提示列、`Continue`／`Skip`／`Abort`、衝突檔案對調的按鈕組、以 `rebase` 模式打開合併視窗（design D6）
- [x] 3.3 `Push…` 打開推送視窗的呼叫（design D7）
- [x] 3.4 git-script：新選單項目、rebase 進行中的快照，`tests/gitscript.test.mjs` 補上（design D10）

## 4. 合併視窗的 rebase 模式（`mods/aidea/mergeview.js`）

- [x] 4.1 `mode: "rebase"`：左右對應、標成已解決的方式、「不能在這裡合併」的指引文字（design D6）

## 5. 推送視窗（`mods/aidea/pushview.js`、`mods/aidea/main.js`）

- [x] 5.1 視窗：讀快照、清單、五種狀態、送出前重新確認、多個 push URL、push 與 fetch 位址不同的標示、`Push`、設上游、各種結果、`Force Push` 的確認與停用、Esc 與 `Cancel`（design D7）
- [x] 5.2 被拒絕的畫面（`fetch first` 時停用 `Force Push`）與 `Merge`／`Rebase` 的流程、更新後換清單由使用者再按 `Push`（design D8、D9）
- [x] 5.3 `main.js` 的 `view: "push"`；對暫存副本跑 `herdr-app check`，沒有錯誤

## 6. 文件

- [ ] 6.1 `docs/spec.md` GP 章新增條目（〔未驗證〕）、GP-81／GP-82 與 KI-39 改寫（rebase 不再只顯示狀態）、已知限制（要輸入的認證與 SSH passphrase 的逾時、沒有進度、`rebase-apply` 與停在 `pick` 以外的 rebase、多個 push URL、fetch 設定沒有涵蓋的分支、D9 留下的空檔）；`docs/internals.md` 第 12 節補上遠端指令的執行方式、rebase 兩邊的對應、推送視窗與 `syncBranch`；`RECIPE.md` 的按鈕、模組、props、git 子指令

## 7. 安裝與實機確認（開始前停下來問 Kay）

- [ ] 7.1 `scripts/install.sh --dry-run` 給 Kay 看，Kay 存檔後安裝
- [ ] 7.2 在丟棄式 repo（遠端是本地的 bare repo）用 git-script 跑：`Update`（目前與非目前分支）、兩種 `Pull into Current`、rebase 衝突的 `Accept Yours` 與 `Continue`、`Abort`；把 `Push…` 點開截圖
- [ ] 7.3 Kay 用滑鼠做：推送、新分支的推送、被拒絕後 `Merge`、`Force Push` 的確認、`main` 上 `Force Push` 停用、rebase 衝突用合併視窗解；我對照本地與遠端的狀態
- [ ] 7.4 在 `pixel-hq` 的複製品上打開推送視窗確認顯示正常（基本要件），複製品用完刪掉
- [ ] 7.5 `docs/spec.md` 把確認過的部分寫進附註；清掉暫存 repo、截圖與暫存檔
