# git-remote-sync Specification

## Purpose
TBD - created by archiving change git-remote-sync. Update Purpose after archive.
## Requirements
### Requirement: 更新本地分支

agita 分支樹裡本地分支的右鍵選單 SHALL 有 `Update`。對目前分支，`Update` SHALL 先從上游的遠端取回，再把上游合併進目前分支；沒有衝突時 SHALL 直接完成，有衝突或被未提交的修改擋住時 SHALL 照 merge 既有的方式處理。對不是目前分支的本地分支，`Update` SHALL 只在可以快轉時把它更新到上游，SHALL NOT 切換分支，也 SHALL NOT 改動工作目錄；不能快轉時 SHALL 說明並保持分支不動。沒有上游的分支、上游是本地分支的分支，`Update` SHALL 停用並說明原因。取回失敗時 SHALL 顯示 git 的訊息，SHALL NOT 繼續合併；使用者的 git 設定（`merge.autoStash`、`rebase.autoStash`）SHALL NOT 讓未提交的修改在沒有詢問的情況下被收起來。

#### Scenario: 目前分支落後上游
- **WHEN** 目前在 `main`，遠端的 `main` 多了兩個提交，本地沒有新的提交，右鍵 `main` 選 `Update`
- **THEN** `main` 指向遠端的最新提交，面板顯示它們

#### Scenario: 目前分支與上游各有新的提交
- **WHEN** 目前分支與上游各有一個新的提交而且改的是不同的檔案，選 `Update`
- **THEN** 目前分支多了一個合併提交，兩邊的提交都在

#### Scenario: 更新時有衝突
- **WHEN** 目前分支與上游改了同一行，選 `Update`
- **THEN** 面板出現 merge 進行中的提示與衝突檔案，可以用既有的方式解衝突後 `Continue`

#### Scenario: 更新不是目前分支的分支
- **WHEN** 目前在 `feature`，`main` 落後上游而且沒有自己的提交，右鍵 `main` 選 `Update`
- **THEN** `main` 更新到上游，目前仍在 `feature`，工作目錄不變

#### Scenario: 不是目前分支而且不能快轉
- **WHEN** `main` 不是目前分支，它與上游各有新的提交，選 `Update`
- **THEN** 面板說明這個分支不能快轉、要先切過去，`main` 維持原本的位置

#### Scenario: 不是目前分支而且只領先上游
- **WHEN** `topic` 不是目前分支，它有一個還沒推的提交，上游沒有新的提交，選 `Update`
- **THEN** 面板說明 `topic` 已經是最新，`topic` 維持原本的位置

#### Scenario: 沒有上游
- **WHEN** 右鍵一個沒有設定上游的本地分支
- **THEN** `Update` 是停用的，並說明沒有追蹤的分支

#### Scenario: 已經是最新
- **WHEN** 目前分支與上游相同，選 `Update`
- **THEN** 面板說明已經是最新，沒有新的提交

#### Scenario: 設了 autoStash
- **WHEN** `merge.autoStash` 是 true，工作目錄有會被合併覆蓋的修改，選 `Update`
- **THEN** 面板照樣先說明被修改擋住並讓使用者選，修改沒有被自動收起來

### Requirement: 把遠端分支拉進目前分支

遠端分支的右鍵選單 SHALL 有 `Pull into '<目前分支>' Using Merge` 與 `Pull into '<目前分支>' Using Rebase`。兩者 SHALL 先取回那個遠端分支；取回成功但 repo 的 fetch 設定沒有更新到那個遠端追蹤分支時 SHALL 視為失敗並說明，SHALL NOT 拿舊的位置去合併或 rebase；`Using Merge` SHALL 把它合併進目前分支，`Using Rebase` SHALL 把目前分支還沒在它上面的提交搬到它之後。HEAD 分離或目前分支還沒有提交時兩項 SHALL 停用並說明原因；兩項的文字不論分支名稱多長 SHALL 看得出是 `Using Merge` 還是 `Using Rebase`。rebase 在中途因為衝突以外的原因停下時，面板 SHALL 顯示進行中的狀態與 git 的訊息，SHALL NOT 當成沒有開始。`Using Rebase` 被未提交的修改擋住時 SHALL 說明、列出有修改的檔案，並提供 `Stash Changes and Retry`：先備份修改、收起來、重做、完成後放回；備份與放回的規則同 merge、cherry-pick、revert 既有的做法。

#### Scenario: 用 merge 拉
- **WHEN** 目前在 `main`，右鍵 `origin/feature` 選 `Pull into 'main' Using Merge`，沒有衝突
- **THEN** `main` 多了一個合併 `origin/feature` 的提交

#### Scenario: 用 rebase 拉
- **WHEN** 目前在 `main`，有兩個還沒推的提交，遠端的 `main` 多了一個提交，右鍵 `origin/main` 選 `Pull into 'main' Using Rebase`，沒有衝突
- **THEN** `main` 的歷史是遠端的提交在前、自己的兩個提交在後，沒有合併提交

#### Scenario: rebase 時有未提交的修改
- **WHEN** 工作目錄有未提交的修改，選 `Pull into 'main' Using Rebase`
- **THEN** 面板說明被未提交的修改擋住，repo 沒有變；選 `Stash Changes and Retry` 之後 rebase 完成，修改回到工作目錄

#### Scenario: 設了 rebase.autoStash
- **WHEN** `rebase.autoStash` 是 true，工作目錄有未提交的修改，選 `Pull into 'main' Using Rebase`
- **THEN** 面板照樣說明被未提交的修改擋住，repo 沒有變

#### Scenario: 分支名稱很長
- **WHEN** 目前分支是 `feature/a-very-long-branch-name-for-testing`，右鍵一個遠端分支
- **THEN** 選單裡兩個 `Pull into` 項目的結尾分別看得到 `Using Merge` 與 `Using Rebase`

#### Scenario: rebase 中途被未追蹤的檔案擋住
- **WHEN** rebase 搬到一個新增檔案的提交，而工作目錄有同名的未追蹤檔案
- **THEN** 面板出現 rebase 進行中的提示與 git 的訊息，可以 `Abort` 回到原本的分支

#### Scenario: fetch 設定沒有涵蓋這個分支
- **WHEN** repo 的 fetch 設定只對應 `main`，分支樹裡還留著舊的 `origin/topic`，右鍵它選 `Pull into 'main' Using Merge`
- **THEN** 面板說明取回沒有更新 `origin/topic`，目前分支沒有變

#### Scenario: HEAD 分離
- **WHEN** HEAD 分離，右鍵一個遠端分支
- **THEN** 兩個 `Pull into` 項目是停用的

### Requirement: rebase 進行中的處理

repo 停在 rebase 的中途、而且是停在搬一個提交的步驟時（不論是面板還是終端機開始的），面板頂端 SHALL 顯示正在 rebase 哪個分支、對象，以及進行到第幾個提交，並列出衝突檔案；SHALL 提供 `Continue`、`Skip`、`Abort`。其他形式的 rebase（`git am` 式、停在或後面還排著要使用者編輯提交或訊息的步驟、停在失敗的指令、讀不出細節）SHALL 只顯示狀態並說明要在終端機收尾，SHALL NOT 提供這些按鈕。每個衝突檔案 SHALL 有 `Open`、`Merge…`、`Accept Yours`、`Accept Theirs`；`Yours` SHALL 指正在搬的那個提交（使用者自己的修改），`Theirs` SHALL 指對象那一邊已經搬好的內容，合併視窗的左右兩欄 SHALL 照同樣的對應。`Continue` 的檢查規則 SHALL 與 cherry-pick 相同（仍有衝突標記、二進位、一方刪除而還沒選邊的檔案要拒絕並列出）；繼續之後停在下一個提交時 SHALL 更新提示。`Abort` SHALL 把分支還原到 rebase 開始之前。因 `Stash Changes and Retry` 而收起的修改 SHALL 在 rebase 結束（完成或放棄）之後放回。

#### Scenario: rebase 有衝突，留下自己的版本
- **WHEN** rebase 停在一個衝突檔案，使用者按 `Accept Yours` 再按 `Continue`
- **THEN** rebase 完成，那個檔案是使用者自己提交裡的內容

#### Scenario: 用合併視窗解 rebase 的衝突
- **WHEN** rebase 停在衝突，使用者對檔案按 `Merge…`
- **THEN** 合併視窗的左欄是自己的提交的版本，右欄是對象那一邊的版本；`Apply` 之後按 `Continue` 可以完成

#### Scenario: 放棄 rebase
- **WHEN** rebase 停在衝突，按 `Abort`
- **THEN** 分支回到 rebase 開始之前的提交，沒有進行中的操作

#### Scenario: 略過一個提交
- **WHEN** rebase 停在衝突，按 `Skip`
- **THEN** 那個提交沒有被搬過來，rebase 繼續處理剩下的提交

#### Scenario: 終端機開始的 rebase
- **WHEN** 使用者在終端機執行 `git rebase` 而停在衝突
- **THEN** 幾秒內面板出現 rebase 的進行中提示、衝突檔案與 `Continue`、`Skip`、`Abort`

#### Scenario: 後面還排著要編輯訊息的步驟
- **WHEN** 使用者在終端機用 `git rebase -i` 排了一個 `pick` 與一個 `reword`，停在第一個提交的衝突
- **THEN** 面板顯示 rebase 進行中，沒有 `Continue`、`Skip`、`Abort`，說明要在終端機收尾

#### Scenario: 互動式 rebase 停在 edit
- **WHEN** 使用者在終端機執行 `git rebase -i` 並停在一個標成 `edit` 的提交
- **THEN** 面板顯示 rebase 進行中，沒有 `Continue`、`Skip`、`Abort`，說明要在終端機收尾

#### Scenario: 多個提交，停第二次
- **WHEN** 要搬三個提交，第一個與第三個有衝突，使用者解完第一個按 `Continue`
- **THEN** 面板說明又停在下一個有衝突的提交，提示顯示新的進度

### Requirement: 推送

本地分支的右鍵選單 SHALL 有 `Push…`，按下後 SHALL 打開推送視窗，顯示來源分支、目標（遠端與分支名稱）與要推的提交。分支有上游時目標 SHALL 是上游；沒有上游時 SHALL 推到遠端上同名的分支（有 `origin` 用 `origin`），並在推送成功後設好上游。本地沒有目標分支的遠端追蹤分支時（還沒取回過、或它在遠端已經被刪掉）SHALL 標示這是新的目標；有的時候不論分支有沒有設上游，SHALL 列出相對於它的提交，SHALL NOT 標成新的。`Push` SHALL 把視窗列出的那些提交推到目標，成功後關閉視窗並通知；視窗打開之後本地分支被移動過時 SHALL NOT 推送，SHALL 更新清單並請使用者重新確認。沒有東西可推時 SHALL 說明，`Push` SHALL 停用。repo 沒有任何遠端、或分支的上游是本地分支時 `Push…` SHALL 停用。遠端有多個推送位址時視窗 SHALL 說明不支援，SHALL NOT 推送。遠端的推送位址與取回位址不同時，視窗 SHALL 標示清單是照上次取回的結果算的，SHALL NOT 因為看起來沒有東西可推就停用 `Push`。推送失敗（認證、連線、遠端拒絕以外的原因）時 SHALL 顯示 git 的訊息，視窗 SHALL 留著。推送視窗 SHALL 是不屬於 layout 的獨立視窗，在任何 layout 上都能打開。

#### Scenario: 推送有上游的分支
- **WHEN** `main` 領先 `origin/main` 三個提交，右鍵 `main` 選 `Push…`，在視窗按 `Push`
- **THEN** 視窗先列出那三個提交與 `main → origin : main`；推送後遠端的 `main` 與本地相同，視窗關閉

#### Scenario: 推送新的分支
- **WHEN** 本地分支 `topic` 沒有上游，本地也沒有 `origin/topic`，選 `Push…` 再按 `Push`
- **THEN** 視窗標示目標是新的；推送後遠端有 `topic`，本地的 `topic` 以它為上游

#### Scenario: 沒有上游但遠端已經有同名分支
- **WHEN** 本地分支 `topic` 沒有上游，但已經取回過 `origin/topic`，兩邊各有新的提交，選 `Push…`
- **THEN** 視窗沒有標示新的目標，列出 `topic` 有而 `origin/topic` 沒有的提交；按 `Push` 被拒絕後有 `Merge` 與 `Rebase`；之後推送成功時 `topic` 以 `origin/topic` 為上游

#### Scenario: 上游已經在遠端被刪掉
- **WHEN** `topic` 的上游 `origin/topic` 在遠端被刪掉而且本地已經取回過，選 `Push…` 再按 `Push`
- **THEN** 視窗標示目標是新的並列出提交；推送後遠端又有 `topic`

#### Scenario: 沒有東西可推
- **WHEN** 分支與上游相同，選 `Push…`
- **THEN** 視窗說明已經是最新，`Push` 是停用的

#### Scenario: 視窗開著時又提交了
- **WHEN** 視窗列出三個提交，使用者在終端機又提交了一個，再按 `Push`
- **THEN** 沒有推送；視窗說明分支變了，清單更新成四個提交，可以再按 `Push`

#### Scenario: 遠端有兩個推送位址
- **WHEN** 遠端設了兩個 push URL，選 `Push…`
- **THEN** 視窗說明這個遠端有多個推送位址、請在終端機推送，`Push` 與 `Force Push` 是停用的

#### Scenario: 連不上遠端
- **WHEN** 遠端的位址無法連線，按 `Push`
- **THEN** 視窗顯示 git 的訊息，沒有關閉，可以再試

#### Scenario: 其他 layout
- **WHEN** 在只有 agita、沒有 aidea 側邊面板的 layout 上選 `Push…`
- **THEN** 推送視窗一樣打開、可以操作

### Requirement: 強制推送

推送視窗 SHALL 有 `Force Push`。它 SHALL 先讓使用者確認，確認的內容 SHALL 說明遠端上不在本地分支裡的提交會被丟掉。強制推送 SHALL 只在遠端分支仍是視窗打開時看到的位置時才覆蓋；遠端在那之後被別人更新過時 SHALL 拒絕並說明，遠端 SHALL 保持不變。推上去的 SHALL 是視窗列出時本地分支的位置；本地分支在那之後被移動過時 SHALL NOT 推送。目標分支是 `main` 或 `master` 時 `Force Push` SHALL 停用並說明；目標是新的分支、或本地與遠端相同時 SHALL 停用。本地只落後遠端（沒有新的提交）時 `Force Push` SHALL 仍可使用。

#### Scenario: rebase 之後強制推送
- **WHEN** 本地分支在 rebase 之後與 `origin/topic` 分歧，使用者按 `Force Push` 並確認
- **THEN** 遠端的 `topic` 變成本地的提交，視窗關閉

#### Scenario: 遠端在這期間被別人更新
- **WHEN** 視窗打開之後有人又推了一個提交到 `origin/topic`，使用者按 `Force Push` 並確認
- **THEN** 推送被拒絕，視窗說明遠端在上次取回之後變了；遠端的 `topic` 保持別人推的內容

#### Scenario: 本地只落後遠端
- **WHEN** 本地的 `topic` 是 `origin/topic` 的祖先，選 `Push…`
- **THEN** 視窗說明沒有東西可推、遠端有幾個本地沒有的提交；`Push` 停用，`Force Push` 可以按，確認後遠端退回本地的位置

#### Scenario: 受保護的分支
- **WHEN** 目標是 `origin : main`
- **THEN** `Force Push` 是停用的，並說明這個分支禁止強制推送

#### Scenario: 取消確認
- **WHEN** 按 `Force Push`，在確認時取消
- **THEN** 什麼都沒有推送，視窗還在

### Requirement: 推送被拒絕

推送因為遠端有本地沒有的提交而被拒絕時，推送視窗 SHALL 說明遠端的修改要先合併，並提供 `Merge`、`Rebase`、`Cancel`（允許時另有 `Force Push`；遠端已經不是視窗打開時看到的位置時 `Force Push` SHALL 停用並說明要先取回）。`Merge` 與 `Rebase` SHALL 在按下時、以及取回之後各重新確認一次：要推的分支是目前分支、repo 沒有進行中的操作、分支沒有被移動過；任何一項不符 SHALL 說明並 SHALL NOT 更新。確認過才把遠端的提交合併或 rebase 進目前分支。乾淨完成時 SHALL NOT 自動推送，SHALL 列出更新之後要推的提交，由使用者再按 `Push`。更新停在衝突或其他中途狀態時 SHALL 停下來，並說明要在 agita 處理完再推。更新被未提交的修改擋住時 SHALL NOT 改動 repo，並說明要先在 agita 更新。要推的分支不是目前分支時 SHALL 說明要先切過去，SHALL NOT 更新。推的是新的目標、而遠端已經有同名的分支時 SHALL 說明要先取回，SHALL NOT 提供 `Merge`、`Rebase` 或 `Force Push`。

#### Scenario: 取回期間又提交了
- **WHEN** 推送被拒絕，使用者按 `Merge`，在取回還沒結束時又在同一個分支提交了一個
- **THEN** 沒有合併也沒有推送；視窗說明分支變了，清單更新

#### Scenario: 被拒絕後用 merge 更新再推
- **WHEN** 推送被拒絕，使用者按 `Merge`，合併沒有衝突
- **THEN** 本地分支多了合併提交，沒有推送；視窗列出更新後要推的提交（包含合併提交），按 `Push` 之後推送成功，視窗關閉

#### Scenario: 被拒絕後用 rebase 更新再推
- **WHEN** 推送被拒絕，使用者按 `Rebase`，沒有衝突
- **THEN** 自己的提交搬到遠端的提交之後，沒有推送；視窗列出搬過的提交，按 `Push` 之後推送成功

#### Scenario: 更新時有衝突
- **WHEN** 推送被拒絕，使用者按 `Merge`，合併有衝突
- **THEN** 視窗說明更新停在衝突、要在 agita 解完再推；沒有推送；面板出現進行中的提示

#### Scenario: 有未提交的修改擋住更新
- **WHEN** 推送被拒絕，使用者按 `Rebase`，而工作目錄有未提交的修改
- **THEN** 視窗說明被未提交的修改擋住，repo 沒有變，沒有推送

#### Scenario: 視窗開著時面板開始了別的操作
- **WHEN** 推送被拒絕的畫面開著，使用者在面板開始一個 merge 而停在衝突，再回視窗按 `Rebase`
- **THEN** 視窗說明要先完成進行中的操作，repo 沒有被更動，沒有推送

#### Scenario: 新分支撞到遠端已有的同名分支
- **WHEN** 本地的 `topic` 沒有上游、也沒有 `origin/topic`，而遠端已經有別人推的 `topic`，按 `Push`
- **THEN** 視窗說明遠端已經有這個名稱的分支、要先取回；沒有 `Merge`、`Rebase`、`Force Push`，本地與遠端都沒有變

#### Scenario: 取消
- **WHEN** 推送被拒絕，使用者按 `Cancel`
- **THEN** 視窗關閉，本地與遠端都沒有變

