# git-apply-changes Specification

## Purpose
TBD - created by archiving change git-apply-changes. Update Purpose after archive.
## Requirements
### Requirement: Cherry-Pick 與 Revert Commit

agita 提交清單的右鍵選單 SHALL 有 `Cherry-Pick` 與 `Revert Commit`。`Cherry-Pick` SHALL 把該提交套用到目前的 HEAD 並建立提交；`Revert Commit` SHALL 建立一個反轉該提交的新提交。兩者沒有衝突時 SHALL 直接完成，提交訊息用 git 預設的，完成後面板 SHALL 顯示新的提交。該提交已經在 HEAD 的歷史裡時 `Cherry-Pick` SHALL 停用；merge 提交的兩個項目 SHALL 停用。操作一開始就沒有任何東西可提交（修改已經在 HEAD 裡）時，SHALL 略過這次操作、讓 repo 回到沒有進行中操作的狀態，並說明修改已經在目前分支上。

#### Scenario: 把另一個分支的提交 cherry-pick 過來
- **WHEN** 目前在 `main`，在 `feature` 的提交清單右鍵一個 `main` 沒有的提交，選 `Cherry-Pick`，而且沒有衝突
- **THEN** `main` 多了一個提交，訊息與原提交相同，面板顯示它

#### Scenario: 提交已經在目前的分支上
- **WHEN** 右鍵一個已經在 HEAD 歷史裡的提交
- **THEN** `Cherry-Pick` 是停用的

#### Scenario: revert 一個提交
- **WHEN** 右鍵目前分支上的一個非 merge 提交，選 `Revert Commit`，而且沒有衝突
- **THEN** 目前分支多了一個訊息為 `Revert "<原訊息>"` 的提交

#### Scenario: 修改已經在目前的分支上
- **WHEN** 要 cherry-pick 的提交不在 HEAD 的歷史裡，但它的修改已經在 HEAD 裡
- **THEN** 沒有建立提交，repo 沒有停在 cherry-pick 中途，訊息區說明修改已經在目前分支上

#### Scenario: merge 提交
- **WHEN** 右鍵一個有兩個父提交的提交
- **THEN** `Cherry-Pick` 與 `Revert Commit` 都是停用的

### Requirement: Merge into 目前分支

agita 分支樹的右鍵選單 SHALL 有 `Merge '<分支>' into '<目前分支>'`，把該分支合併進目前分支；沒有衝突時 SHALL 直接完成，提交訊息用 git 預設的。對象就是目前分支、HEAD 是分離的、或目前分支還沒有提交時，這一項 SHALL 停用。

#### Scenario: 合併本地分支
- **WHEN** 目前在 `main`，右鍵 `feature`，選 `Merge 'feature' into 'main'`，而且沒有衝突
- **THEN** `main` 包含 `feature` 的提交，合併提交的訊息是 `Merge branch 'feature'`，面板顯示合併後的歷史

#### Scenario: 合併遠端分支
- **WHEN** 右鍵 `origin/feature`
- **THEN** 項目是 `Merge 'origin/feature' into 'main'`，合併的對象是遠端追蹤分支，合併提交的訊息是 `Merge remote-tracking branch 'origin/feature'`

#### Scenario: 分離 HEAD
- **WHEN** HEAD 是分離的，右鍵任何分支
- **THEN** merge 項目是停用的

### Requirement: 被未提交的修改擋住

操作因為未提交的修改會被覆蓋而被 git 拒絕時，面板 SHALL 在訊息區說明並列出那些檔案。merge SHALL 提供 `Smart Merge` 與 `Don't Merge`；cherry-pick 與 revert SHALL 提供 `Show Files` 與 `Stash Changes and Retry`。`Smart Merge` 與 `Stash Changes and Retry` SHALL 先備份未提交的修改，收起來，重做操作，再把修改放回去；放回去之前或放回去失敗時，備份 SHALL 保留，訊息 SHALL 寫明備份的位置與取回方式。被未追蹤的檔案擋住時 SHALL 只顯示訊息。放回修改時有衝突，每個衝突檔案 SHALL 有 `Open`、`Keep My Changes`（留下原本的修改）、`Keep Committed`（留下操作完成後的內容），整體 SHALL 有 `Done`；`Keep My Changes`、`Keep Committed` 與 `Done` SHALL 讓檔案變回未暫存的狀態（不留在已暫存）；`Done` SHALL 在沒有未解決的衝突時收尾。移除備份之前，原本只存在索引裡的內容 SHALL 先收進 stash 清單。等著放回或正在放回的修改 SHALL 以 repo 裡的備份 ref 為準，切換其他 repo 或重啟 Herdr 之後，面板 SHALL 回到原本的步驟：還沒放回而且沒有進行中的操作時提供 `Restore Changes`；放回到一半有衝突時回到放回衝突的畫面，SHALL NOT 提供 `Restore Changes`。修改是否已經放回無法確定時，SHALL NOT 提供會刪除備份的 `Done`：工作目錄仍和 HEAD 相同時提供 `Restore Changes`，否則只提供把備份收進 stash 清單的 `Move Backup to Stash List`。

#### Scenario: merge 被修改擋住，選 Smart Merge
- **WHEN** 工作目錄改了 `a.txt`，合併的分支也改了 `a.txt` 的不同地方，選 `Smart Merge`
- **THEN** 合併完成，`a.txt` 的未提交修改仍在，沒有留下備份

#### Scenario: 選 Don't Merge
- **WHEN** 訊息區出現 `Smart Merge` 與 `Don't Merge`，選 `Don't Merge`
- **THEN** repo 沒有任何改變，訊息區關閉

#### Scenario: cherry-pick 被修改擋住，重試
- **WHEN** cherry-pick 被修改擋住，選 `Stash Changes and Retry`
- **THEN** 提交被套用，未提交的修改放回工作目錄

#### Scenario: 修改放回去時衝突
- **WHEN** 重試成功，但未提交的修改與新提交改到同一行
- **THEN** 衝突的檔案列在訊息區，備份保留並寫明 ref 與雜湊，使用者處理完衝突後備份才移除

#### Scenario: 放回衝突時留下自己的修改
- **WHEN** 放回修改時 `a.txt` 衝突，按 `Keep My Changes`，再按 `Done`
- **THEN** `a.txt` 是原本未提交的內容，是未暫存的修改，備份被移除

#### Scenario: 結果刪除了檔案而我有修改
- **WHEN** 合併的結果刪除了 `a.txt`，放回時 `a.txt` 衝突，按 `Keep My Changes`
- **THEN** `a.txt` 是未追蹤的檔案，內容是原本的修改

#### Scenario: 放回衝突到一半重啟
- **WHEN** 放回修改時 `b.txt` 衝突，還沒按 `Done` 就重啟 Herdr
- **THEN** 面板回到放回衝突的畫面，`b.txt` 仍有 `Keep My Changes`／`Keep Committed`，沒有 `Restore Changes`

#### Scenario: 放回失敗而沒有衝突
- **WHEN** 放回修改時 `git stash apply` 因為 `index.lock` 失敗，之後重啟 Herdr
- **THEN** 面板提供 `Restore Changes`，沒有 `Done`，備份仍在

#### Scenario: 不確定放回了多少
- **WHEN** 放回途中被中斷，工作目錄已經和 HEAD 不同，也沒有衝突
- **THEN** 面板只提供 `Move Backup to Stash List`；按下後修改收在 stash 清單裡，之後備份 ref 才被移除

#### Scenario: 只存在索引裡的內容
- **WHEN** 開始前 `a.txt` 有已暫存的版本、工作目錄又改回原樣，放回時 `b.txt` 衝突，解決後按 `Done`
- **THEN** `a.txt` 的已暫存版本收在 stash 清單裡，訊息區說明是哪一筆，之後備份才被移除

#### Scenario: 重啟之後
- **WHEN** 用 `Smart Merge` 開始的合併停在衝突，使用者在終端機 `git merge --abort`，然後重啟 Herdr
- **THEN** 面板顯示修改還在備份裡，提供 `Restore Changes`

#### Scenario: 被未追蹤的檔案擋住
- **WHEN** 操作會覆蓋一個未追蹤的檔案
- **THEN** 訊息區顯示 git 的訊息，不提供重試

### Requirement: 進行中的狀態

repo 停在 merge、cherry-pick、revert 或 rebase 的中途時，面板頂端 SHALL 顯示是哪一種操作、對象，以及還沒解決的衝突檔案；不論操作是在面板還是在終端機開始的，面板 SHALL 在輪詢時發現並顯示。進行中時 checkout、Checkout Revision、New Branch、cherry-pick、revert、merge、Update、Pull into Current、Push SHALL 停用。rebase 停在搬一個提交的步驟時 SHALL 提供 `Continue`、`Skip`、`Abort` 與衝突檔案的處理（見 `git-remote-sync`）；其他形式的 rebase（`git am` 式、停在或後面還排著要使用者編輯提交或訊息的步驟、停在失敗的指令、讀不出細節）SHALL 只顯示狀態，SHALL NOT 提供按鈕。

#### Scenario: 終端機裡 merge 有衝突
- **WHEN** 面板顯示中，使用者在終端機執行 `git merge feature` 而產生衝突
- **THEN** 幾秒內面板頂端出現 merge 進行中的提示與衝突檔案

#### Scenario: 進行中時打開右鍵選單
- **WHEN** repo 停在 cherry-pick 中途，右鍵一個分支
- **THEN** Checkout、New Branch、merge、Update 與 Push 項目是停用的

#### Scenario: rebase 進行中
- **WHEN** repo 的 rebase 停在一個有衝突的提交
- **THEN** 面板顯示 rebase 進行中與衝突檔案，有 `Continue`、`Skip`、`Abort`

#### Scenario: git am 式的 rebase
- **WHEN** repo 停在以 `--apply` 進行的 rebase 中途
- **THEN** 面板顯示 rebase 進行中，沒有按鈕，說明要在終端機收尾

### Requirement: 處理衝突與收尾

進行中的提示裡，每個衝突檔案 SHALL 有 `Open`（在 aidea 編輯器打開）、`Accept Yours`、`Accept Theirs`；整個操作 SHALL 有 `Continue` 與 `Abort`。`Accept Yours`／`Accept Theirs` SHALL 把檔案換成該方的版本並標記為已解決（該方刪除了檔案時，刪除並標記）。`Continue` SHALL 只替使用者把「雙方都有版本、是文字檔、沒有衝突標記」的檔案標記為已解決；仍有衝突標記的檔案、二進位檔、一方刪除的檔案還沒用 `Accept Yours`／`Accept Theirs` 處理時，SHALL 拒絕並列出那些檔案與原因；cherry-pick 或 revert 解完之後沒有任何差異可提交時，SHALL 不嘗試繼續，改為提供 `Skip` 與 `Abort`；否則 SHALL 把檔案標記為已解決並完成操作，提交訊息用 git 準備好的。`Abort` SHALL 把 repo 還原到操作開始之前。因 `Smart Merge` 或 `Stash Changes and Retry` 而收起的修改，SHALL 在 `Continue`、`Skip` 或 `Abort` 完成後放回去。

#### Scenario: 在編輯器解完衝突後 Continue
- **WHEN** cherry-pick 有一個衝突檔案，使用者按 `Open`、在編輯器刪掉衝突標記並存檔，按 `Continue`
- **THEN** cherry-pick 完成，建立提交，提示消失

#### Scenario: 還有衝突標記
- **WHEN** 衝突檔案裡還有 `<<<<<<<` 等標記，按 `Continue`
- **THEN** 操作沒有繼續，訊息區列出那個檔案

#### Scenario: 二進位檔沒有選邊
- **WHEN** 一個二進位檔雙方都改而衝突，使用者沒有對它按 `Accept Yours` 或 `Accept Theirs`，按 `Continue`
- **THEN** 操作沒有繼續，訊息區說明要先選一邊

#### Scenario: 我刪除、對方修改
- **WHEN** 衝突是「我方刪除、對方修改」，沒有選邊就按 `Continue`
- **THEN** 操作沒有繼續，檔案沒有被默默加回

#### Scenario: 解完之後沒有差異
- **WHEN** cherry-pick 衝突，唯一的衝突檔案按了 `Accept Yours`，再按 `Continue`
- **THEN** 面板說明沒有東西可提交，提供 `Skip` 與 `Abort`；按 `Skip` 後 repo 不再停在 cherry-pick 中途

#### Scenario: 選一邊
- **WHEN** 對一個衝突檔案按 `Accept Theirs`
- **THEN** 檔案內容是對方的版本，它從衝突清單中消失

#### Scenario: 對方刪除了檔案
- **WHEN** 衝突是「我方修改、對方刪除」，按 `Accept Theirs`
- **THEN** 檔案被刪除並標記為已解決

#### Scenario: Abort
- **WHEN** merge 進行中，按 `Abort`
- **THEN** repo 回到 merge 之前，提示消失

#### Scenario: 收起的修改在收尾後放回
- **WHEN** 用 `Smart Merge` 開始的合併停在衝突，使用者解完衝突按 `Continue`
- **THEN** 合併完成後，原本未提交的修改放回工作目錄

