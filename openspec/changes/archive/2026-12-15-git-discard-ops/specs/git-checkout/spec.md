## MODIFIED Requirements

### Requirement: 切換分支

分支樹的右鍵選單 SHALL 有 `Checkout`。對本地分支 SHALL 切到該分支。對遠端分支：本地沒有同名分支時 SHALL 建立追蹤它的本地分支並切過去，本地分支的名稱 SHALL 是遠端分支去掉遠端名稱之後的部分（遠端名稱含有 `/` 時亦同）；本地已有同名分支時：本地分支的提交遠端分支都有時，SHALL 切到那個本地分支並一併把它更新到遠端分支的位置；本地分支有遠端分支沒有的提交時，SHALL NOT 先切換，而 SHALL 說明並讓使用者選 `Rebase onto Remote`、`Drop Local Commits` 或 `Cancel`。`Rebase onto Remote` SHALL 切到本地分支並把它的提交 rebase 到遠端分支上，衝突與被未提交的修改擋住時 SHALL 照 rebase 既有的方式處理（被擋住時提供 `Show Files` 與 `Stash Changes and Retry`，repo 留在出發的分支）；rebase 停在衝突後放棄時，repo SHALL 在本地分支上、本地分支 SHALL 回到原本的提交；收起來的修改 SHALL 放回在本地分支上。`Drop Local Commits` SHALL 切到本地分支並讓它指向遠端分支的提交，SHALL NOT 改動本地分支的上游設定，結果訊息 SHALL 寫出本地分支原本所在的提交；被未提交的修改擋住時 SHALL 只提供 `Force Checkout` 與 `Don't Checkout`，SHALL NOT 提供 `Smart Checkout`。這兩個選擇每次動手之前（包含重試）SHALL 重新確認本地分支與遠端分支仍指向詢問時的提交，任何一個變了 SHALL NOT 改動任何東西，並 SHALL 說明。`Cancel` SHALL 什麼都不做。目前所在的本地分支的 `Checkout` SHALL 不能執行；遠端分支與目前分支是同一個提交時它的 `Checkout` 也 SHALL 不能執行。成功後面板 SHALL 標出新的目前分支。

#### Scenario: 切到本地分支
- **WHEN** 目前在 `main`，在本地分支 `feature/x` 上選 `Checkout`
- **THEN** repo 切到 `feature/x`，分支樹的記號移到它

#### Scenario: 切到還沒有本地分支的遠端分支
- **WHEN** 本地沒有 `feature/y`，在 `origin/feature/y` 上選 `Checkout`
- **THEN** 建立本地分支 `feature/y` 並追蹤 `origin/feature/y`，repo 切到它

#### Scenario: 遠端名稱裡有斜線
- **WHEN** 遠端叫 `team/origin`，本地沒有 `feature/y`，在它的 `feature/y` 分支上選 `Checkout`
- **THEN** 建立的本地分支叫 `feature/y`，追蹤 `team/origin/feature/y`

#### Scenario: 同名的本地分支與遠端是同一個提交
- **WHEN** 本地的 `feature/x` 與 `origin/feature/x` 指向同一個提交，在 `origin/feature/x` 上選 `Checkout`
- **THEN** repo 切到本地的 `feature/x`，結果訊息不說它被更新過

#### Scenario: 同名的本地分支落後遠端
- **WHEN** 本地的 `feature/x` 落後 `origin/feature/x` 三個提交、沒有自己的提交，在 `origin/feature/x` 上選 `Checkout`
- **THEN** repo 切到本地的 `feature/x`，它指向與 `origin/feature/x` 相同的提交

#### Scenario: 同名的本地分支有自己的提交
- **WHEN** 目前在 `main`，本地的 `feature/x` 有 `origin/feature/x` 沒有的提交，在 `origin/feature/x` 上選 `Checkout`
- **THEN** repo 仍在 `main`，面板說明 `feature/x` 有遠端沒有的提交，提供 `Rebase onto Remote`、`Drop Local Commits` 與 `Cancel`

#### Scenario: Rebase onto Remote
- **WHEN** 上一個情境，`feature/x` 與 `origin/feature/x` 各有一個改不同檔案的提交，按 `Rebase onto Remote`
- **THEN** repo 切到 `feature/x`，它的歷史是 `origin/feature/x` 的提交在前、自己的提交在後

#### Scenario: Drop Local Commits
- **WHEN** 同樣的情況按 `Drop Local Commits`
- **THEN** repo 切到 `feature/x`，它指向與 `origin/feature/x` 相同的提交，結果訊息寫出 `feature/x` 原本所在的提交

#### Scenario: Rebase onto Remote 衝突後放棄
- **WHEN** 目前在 `main`，`feature/x` 與 `origin/feature/x` 改了同一行，按 `Rebase onto Remote`，在衝突時按 `Abort`
- **THEN** repo 在 `feature/x` 上，它指向原本的提交

#### Scenario: 本地分支追蹤的是別的遠端分支
- **WHEN** `feature/x` 的上游設成 `origin/other`，按 `Drop Local Commits`
- **THEN** `feature/x` 指向與 `origin/feature/x` 相同的提交，它的上游仍是 `origin/other`

#### Scenario: Drop Local Commits 被修改擋住
- **WHEN** 同樣的情況，工作目錄有會被覆蓋的未提交修改，按 `Drop Local Commits`
- **THEN** repo 仍在 `main`，`feature/x` 的指向不變，面板提供 `Force Checkout` 與 `Don't Checkout`，沒有 `Smart Checkout`

#### Scenario: 等待期間分支移動了
- **WHEN** 上一個情境之後在終端機給 `feature/x` 加了一個提交，再按 `Force Checkout`
- **THEN** `feature/x` 的新提交還在，repo 仍在 `main`，面板說明分支已經改變

#### Scenario: Rebase onto Remote 被修改擋住
- **WHEN** 有未提交的修改，按 `Rebase onto Remote`
- **THEN** repo 仍在 `main`，`feature/x` 的指向不變，面板提供 `Show Files` 與 `Stash Changes and Retry`

#### Scenario: Cancel
- **WHEN** 同樣的情況按 `Cancel`
- **THEN** repo 仍在 `main`，`feature/x` 的指向不變

### Requirement: git 拒絕時原樣回報

會改動 repo 的操作失敗時，面板 SHALL 顯示執行的指令與 git 的完整訊息，SHALL NOT 自動重試、強制執行或丟棄修改，也 SHALL NOT 在使用者沒有選擇的情況下暫存修改。訊息 SHALL 留在畫面上直到使用者關掉它或下一個操作開始。同一時間 SHALL 只執行一個會改動 repo 的操作；執行中 SHALL 顯示正在執行的指令，選單裡的操作 SHALL 不能執行。切換被已追蹤檔案的未提交修改擋住時，面板 SHALL 提供 `Smart Checkout`、`Don't Checkout` 與 `Force Checkout`。`Force Checkout` SHALL 先向 git 重新確認 HEAD 仍在訊息出現時的位置而且沒有進行中的操作，再把未提交的修改備份，然後丟掉它們完成切換，之後 SHALL 顯示備份的位置並提供 `Restore Changes` 與 `Delete Backup`；備份做不出來時 SHALL NOT 切換。切換的指令回報失敗時，面板 SHALL 只在確認 HEAD、工作目錄與索引都與動手前相同時移除這份備份，其餘情況 SHALL 保留備份並寫出它的位置。`Force Checkout` SHALL NOT 覆蓋或刪除未追蹤的檔案（含被忽略的，以及巢狀 git repo 裡的），判斷位置是否相同時 SHALL 不分大小寫：切換過程中任何一步會在未追蹤檔案的位置寫入時 SHALL NOT 切換，並 SHALL 列出那些檔案。子模組工作目錄裡的修改 SHALL NOT 因為 `Force Checkout` 而改變；切換會把子模組的位置換成別的東西時 SHALL NOT 切換。一開始就是被未追蹤的檔案擋住時 SHALL NOT 提供 `Force Checkout`。

#### Scenario: 未提交的修改擋住切換
- **WHEN** 工作目錄有未提交的修改，而且切換會覆蓋它，選 `Checkout`
- **THEN** repo 仍在原本的分支，修改都還在，面板顯示 git 說明哪些檔案會被覆蓋的訊息，並提供 `Smart Checkout`、`Don't Checkout` 與 `Force Checkout`

#### Scenario: Force Checkout
- **WHEN** 上一個情境之後按 `Force Checkout`
- **THEN** repo 切到目標分支，工作目錄是目標分支的內容，面板說明修改存在哪個 ref 並提供 `Restore Changes` 與 `Delete Backup`

#### Scenario: 被擋住之後才出現擋路的未追蹤檔案
- **WHEN** 切換被未提交的修改擋住，之後在目標分支會寫入的位置建立了未追蹤的檔案，再按 `Force Checkout`
- **THEN** repo 仍在原本的分支，修改與那個未追蹤的檔案都不變，面板列出那個檔案

#### Scenario: 被忽略的檔案擋路
- **WHEN** 切換被未提交的修改擋住，工作目錄有一個被 `.gitignore` 忽略、而目標分支有追蹤的同名檔案，按 `Force Checkout`
- **THEN** repo 仍在原本的分支，那個被忽略的檔案內容不變，面板列出它

#### Scenario: 檔案只存在於中間的那一步
- **WHEN** 本地的 `feature/x` 落後 `origin/feature/x`、沒有自己的提交，`f.txt` 只在本地 `feature/x` 的提交裡（遠端已經刪掉），工作目錄有一個被忽略的 `f.txt`，在 `origin/feature/x` 上 `Checkout` 被修改擋住後按 `Force Checkout`
- **THEN** repo 仍在原本的分支，被忽略的 `f.txt` 內容不變，面板列出它

#### Scenario: 切換已經完成但指令回報失敗
- **WHEN** repo 有一個以失敗結束的 `post-checkout` hook，按 `Force Checkout`
- **THEN** 備份保留，面板寫出它的位置

#### Scenario: 未追蹤的檔案擋住切換
- **WHEN** 工作目錄有未追蹤的檔案，而且切換會覆蓋它，選 `Checkout`
- **THEN** repo 仍在原本的分支，面板顯示 git 的訊息，不提供 `Smart Checkout` 也不提供 `Force Checkout`

#### Scenario: 未提交的修改與未追蹤的檔案同時擋住切換
- **WHEN** 切換會同時覆蓋一個有未提交修改的檔案與一個未追蹤的檔案，選 `Checkout`
- **THEN** repo 仍在原本的分支，面板顯示 git 的訊息，不提供 `Smart Checkout` 也不提供 `Force Checkout`

#### Scenario: 執行中
- **WHEN** fetch 還在執行，打開右鍵選單
- **THEN** `Checkout` 等項目不能按
