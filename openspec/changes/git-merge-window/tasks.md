## 1. 切區塊與結果（`mods/aidea/merge3.js`、`tests/merge3.test.mjs`）

- [x] 1.1 先寫測試：`splitLines`、`parseHunks`、`mergeBlocks` 的分組與分類、區塊狀態的各種操作、`edited`（空字串、沒改、單一空行、CRLF）、`resultText` 的串接規則與換行偵測、UTF-8 位元組數、`counts`（含只處理一邊的衝突）、「動過了沒」、`displayRows`、`hitZone`、工作目錄形式的判斷與換行轉換（不重複加 `\r`、轉換後才算大小）、`check-attr -z` 的解析、進度與草稿的儲存規則（design D2、D3、D4、D5、D9、D11）
- [x] 1.2 先寫與 git 對照的測試：手寫的邊界案例加上小字彙（重複行、空行、縮排、大括號）隨機案例至少 400 組；每組對 `git merge-file -p --ours`、`--theirs` 逐位元組比對並比對有沒有衝突，git 沒有衝突時「全部套用」也要與它的輸出相同；與 git 標記邊界不同的兩個例子用案例固定；在設了 `diff.interHunkContext` 與 `* binary` 的 repo 再跑一遍；只有結束碼 129 才跳過，印出 git 版本與實際比對的組數（design D11）
- [x] 1.3 實作 `merge3.js`（沒有任何 import），測試全過

## 2. 衝突檔案的身分與路徑（`mods/aidea/git.js`、`tests/git.test.mjs`）

- [x] 2.1 先寫測試：`parseUnmerged` 多帶 `oids` 與 `modes`（既有欄位不變）、衝突的身分（含模式）、`Merge…` 能不能用的判斷與原因、讀大小、讀 blob、比 blob 的參數（含三個旗標）、`check-attr -z` 與 `cat-file --filters --path=` 的參數（路徑照原樣，不加 `:(literal)`）、`acceptSteps` 與收 pathspec 的新指令的 `:(literal)`、`scriptSnapshot` 的 `progress.files`（design D1、D2、D8a、D11）
- [x] 2.2 實作，測試全過

## 3. 讀取與寫入（`mods/aidea/gitflow.js`、`tests/gitflow.test.mjs`）

- [ ] 3.1 先寫測試（真實暫存 repo）：`readMergeInput` 的各種結果（含 symlink、真正不是 UTF-8、blob 超限、只有工作目錄的檔案超限、`core.autocrlf=true`、`eol=crlf`、`filter`、`working-tree-encoding`）；`applyMerged` 的 `accept`（之後 `continueOp` 完成）、`restore`（之後 `finishRestore` 收尾）、雜湊或模式變了不寫、檢查之後磁碟被改回 `stale` 而且後改的內容還在、寫入之後衝突被別處結束回 `superseded` 而且不再 `chmod` 或改索引、`git add` 與 `git reset` 失敗後可重做；整檔選邊走 `applyMerged`，照 design D11 的矩陣與 `keepSide` 比對工作目錄的位元組、權限、索引與狀態；`chmod` 失敗可重做；`crlf` 形式下 `Apply` 寫出 CRLF、索引是 LF；`a1.txt` 與 `a[1].txt` 同時衝突時讀取、`applyMerged`、既有的 `keepSide`、`finishRestore`、`continueOp` 都只動指定的那一個（design D2、D7、D8、D8a、D11）
- [ ] 3.2 實作，測試全過

## 4. 合併視窗與入口（`mods/aidea/mergeview.js`、`mods/aidea/main.js`、`mods/aidea/gitactions.js`、`mods/aidea/gitscript.js`、`mods/aidea/confirmview.js`、`tests/gitscript.test.mjs`）

- [x] 4.1 先在實際開出來的視窗做兩個最小試驗（`herdr-app check` 驗不到畫面），結果記進 design 的 Open Questions：外層 `on_mouse_down` 加清單 `on_item_click` 能不能換算出點到哪個區域（縮放 100% 與非 100% 各試一次）；`writeTextFile` 是否保留執行權限。前者不成立就改用 design D5 寫的替代做法並記成偏離；後者不保留就在 `applyMerged` 補回權限並補測試
- [ ] 4.2 `conflictRows` 加 `Merge…`（兩組按鈕都有、停用與原因）、`button()` 的 `tooltip`、`withText` 加 `oids` 與 `modes`、打開視窗的呼叫、`main.js` 的 `view: "merge"`；`gitscript.js` 把檔案按鈕傳進快照，`tests/gitscript.test.mjs` 補上（design D1、D11）
- [ ] 4.3 視窗：讀取與各種不能合併的畫面、三欄與底色、欄邊按鈕與點擊換算、工具列、`Show Base`、上一個與下一個（design D2、D5）
- [ ] 4.4 下方的編輯區（design D6）
- [ ] 4.5 `Apply`、`Accept Left`／`Accept Right`（把一邊的內容交給 `applyMerged`）、`Cancel` 與 Esc；`ConfirmView` 的 `wrap`；各種拒絕的訊息（design D7、D8）
- [ ] 4.6 記住進度；草稿每次改變立刻寫進自己那一筆，照檔案分開；結束之後不再寫回（design D6、D9）
- [ ] 4.7 對暫存副本跑 `herdr-app check`，沒有錯誤（只驗語法與匯入）

## 5. 文件

- [ ] 5.1 `docs/spec.md` GP 章新增條目（〔未驗證〕）與已知限制（過長的行截斷、含 `U+FFFD` 的檔案、中間欄不是整欄可編輯、欄邊按鈕沒有提示、有 filter 等轉換的檔案不能合併、衝突區塊的範圍與 git 標記不同、寫檔後到標成已解決之前編輯器存檔會被加入索引、與面板或終端機同時操作不上鎖）；KI-38 改寫；GP-82 補上路徑照字面；`docs/internals.md` 第 12 節補上合併視窗的結構、切區塊的規則與 `git diff` 的旗標、視窗與面板同時操作的結果表、進度與草稿的存法；`RECIPE.md` 的按鈕、模組、props、git 子指令、shared 鍵

## 6. 安裝與實機確認（開始前停下來問 Kay）

- [ ] 6.1 `scripts/install.sh --dry-run` 給 Kay 看，Kay 存檔後安裝
- [ ] 6.2 在丟棄式 repo 上用 git-script 把 `Merge…` 點開並截圖確認初始畫面與二進位檔的畫面（只有說明與 `Close`）；一邊刪除的檔案看快照裡 `Merge…` 是停用的
- [ ] 6.3 Kay 用滑鼠在丟棄式 repo 上做：選邊、兩邊都要、編輯（含沒改就 `Done`、清空）、`Apply Non-Conflicting Changes`、`Apply` 後 `Continue`、`Accept Left`、放回修改的衝突、Esc 的確認、編輯到一半立刻關掉視窗後續做、兩個檔案各自編輯到一半互相切換、在編輯器存檔後 `Apply` 與 `Accept Left` 的覆蓋確認、視窗開著時在面板 `Accept Theirs` 或 `Abort` 之後視窗拒絕寫入；我對照 repo 的狀態
- [ ] 6.4 在 `pixel-hq` 的複製品上打開合併視窗確認顯示正常（基本要件），複製品用完刪掉
- [ ] 6.5 `docs/spec.md` 把確認過的條目改成〔已驗證〕；清掉暫存 repo、截圖與暫存檔
