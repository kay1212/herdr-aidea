# git-checkout Specification

## Purpose
git 面板裡會改動 repo 的操作：切換分支、checkout 某個提交、建立新分支、fetch，git 拒絕時的回報，以及被未提交的修改擋住時的 Smart Checkout（含衝突後的 Keep Changes 與 Roll Back）。逐條的行為與驗證狀態另見 `docs/spec.md` 的 GP 章。
## Requirements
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

### Requirement: checkout 某個提交

提交清單的右鍵選單 SHALL 有 `Checkout Revision`，執行後 repo SHALL 處於分離 HEAD、位於該提交。

#### Scenario: checkout 舊的提交
- **WHEN** 在提交清單的一列上選 `Checkout Revision`
- **THEN** repo 位於該提交，面板標題顯示它的短雜湊，沒有分支帶「目前」的記號

### Requirement: 建立新分支

分支樹與提交清單的右鍵選單 SHALL 有「從這裡建立新分支」。選了之後面板 SHALL 要求輸入名稱；送出後 SHALL 從所選的分支或提交建立該分支並切過去。名稱是空白時 SHALL NOT 執行。取消輸入時 SHALL NOT 改動 repo。

#### Scenario: 從提交建立
- **WHEN** 在一個提交上選「從這裡建立新分支」，輸入 `fix/abc` 後按 Enter
- **THEN** 出現本地分支 `fix/abc`，它指向該提交，repo 切到它

#### Scenario: 取消
- **WHEN** 輸入名稱途中按 Esc
- **THEN** 輸入列消失，repo 沒有變動

#### Scenario: 名稱已存在
- **WHEN** 輸入的名稱已經是一個本地分支
- **THEN** 沒有建立也沒有切換，面板顯示 git 的錯誤訊息

### Requirement: fetch

面板 SHALL 有 fetch 的按鈕，執行後 SHALL 從所有遠端取回最新的分支，SHALL 移除遠端已經刪除的遠端分支，並 SHALL 更新分支樹與領先、落後的數字。fetch SHALL NOT 改動工作目錄與本地分支。

#### Scenario: 遠端有新的提交
- **WHEN** 遠端的 `main` 多了提交，按 fetch
- **THEN** `origin/main` 的提交清單出現新的提交，本地 `main` 顯示落後的數字

#### Scenario: 遠端刪掉了一個分支
- **WHEN** 遠端的 `feature/old` 已被刪除，按 fetch
- **THEN** 分支樹的 `origin/feature/old` 消失，本地的 `feature/old` 還在

#### Scenario: 遠端連不上或需要輸入密碼
- **WHEN** fetch 失敗
- **THEN** 面板顯示 git 的錯誤訊息，不會一直停在執行中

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

### Requirement: Smart Checkout

切分支、checkout 某個提交或建立新分支被已追蹤檔案的未提交修改擋住時，面板 SHALL 提供 `Smart Checkout` 與 `Don't Checkout`。選 `Don't Checkout` SHALL NOT 改動 repo。選 `Smart Checkout` 時，面板 SHALL 完成原本的切換，並把未提交的修改帶到切換後的工作目錄；開始之前 SHALL 先備份這些修改，備份 SHALL 保留到確定不需要為止。出發點是分離 HEAD 時 Smart Checkout SHALL 同樣可用。切換沒有發生時，repo SHALL 與按下 Smart Checkout 之前相同，包含已暫存的狀態。面板回報目前所在的分支時 SHALL 以 repo 實際的位置為準，並 SHALL NOT 自動重試。

Smart Checkout SHALL NOT 移除、還原或改動 stash 清單裡既有的項目，即使操作期間有別的程式新增了 stash。Smart Checkout 只在兩種情況下新增 stash：使用者在衝突後選了 `Keep Changes`；或切換之前有檔案的已暫存版本與工作目錄的版本不同。後者發生時，Smart Checkout SHALL 把切換之前的狀態另存成 stash 清單裡新的一筆，SHALL 說明是哪一筆與哪些檔案，SHALL NOT 讓只存在於已暫存版本裡的內容消失。

#### Scenario: 修改可以乾淨地帶過去
- **WHEN** 被擋住之後選 `Smart Checkout`，而且修改與目標分支沒有衝突
- **THEN** repo 在目標分支，原本未提交的修改都在工作目錄，stash 清單與操作之前相同（沒有已暫存的修改時）

#### Scenario: 有已暫存的修改
- **WHEN** 工作目錄有 `git add` 過的修改與新檔案，選 `Smart Checkout` 並成功
- **THEN** repo 在目標分支，那些修改與新檔案的內容都在工作目錄

#### Scenario: 已暫存的版本與工作目錄不同
- **WHEN** 一個檔案 `git add` 之後又被改回原本的內容（已暫存的版本只存在索引裡），另一個檔案的修改擋住切換，選 `Smart Checkout` 並成功
- **THEN** repo 在目標分支，stash 清單多一筆，從那一筆可以取回該檔案已暫存的版本，面板說明是哪一筆

#### Scenario: 已暫存的版本與工作目錄相同
- **WHEN** 所有 `git add` 過的檔案之後都沒有再改，選 `Smart Checkout` 並成功
- **THEN** stash 清單與操作之前相同

#### Scenario: 選 Don't Checkout
- **WHEN** 被擋住之後選 `Don't Checkout`
- **THEN** repo 仍在原本的分支，修改都還在，stash 清單沒有變動，訊息消失

#### Scenario: Smart Checkout 的切換仍然失敗
- **WHEN** 選 `Smart Checkout`，但切換因為其他原因失敗，repo 沒有離開出發點
- **THEN** repo 仍在出發點，未提交的修改與已暫存的狀態都與之前相同，面板顯示失敗的原因

#### Scenario: 已經切過去，更新到遠端的位置才失敗
- **WHEN** 選 `Smart Checkout` 切到遠端分支的同名本地分支，切換成功，但接著把本地分支更新到遠端的位置時失敗
- **THEN** repo 在目標的本地分支，修改都在工作目錄，面板說明已切換、更新失敗與原因，不會說仍在原本的分支

#### Scenario: 從分離 HEAD 出發
- **WHEN** repo 在分離 HEAD、有未提交的修改，切到一個分支被擋住，選 `Smart Checkout`
- **THEN** repo 切到該分支，修改都在工作目錄

### Requirement: Smart Checkout 帶過去的修改有衝突時

修改帶到目標之後有衝突時，面板 SHALL 列出衝突的檔案，並 SHALL 提供 `Keep Changes` 與 `Roll Back`；這段訊息 SHALL NOT 自己消失。選 `Keep Changes` 時，repo SHALL 留在目標上、衝突的檔案保持原樣，原本的修改 SHALL 另存成 stash 清單裡新的一筆，面板 SHALL 說明是哪一筆。選 `Roll Back` 時，repo SHALL 回到出發點（出發點是分離 HEAD 時回到同一個提交），工作目錄的內容與已暫存的狀態 SHALL 與按下 Smart Checkout 之前相同；面板 SHALL 在使用者選之前說明切換之後另外做的修改會被丟掉。`Roll Back` 中途失敗時 SHALL 停下來，SHALL 保留備份，並 SHALL 說明失敗的步驟與備份在哪裡。

#### Scenario: 有衝突
- **WHEN** 選 `Smart Checkout`，切換成功，但帶過去的修改與目標分支衝突
- **THEN** repo 在目標分支，面板列出衝突的檔案並提供 `Keep Changes` 與 `Roll Back`；檔名含中文時也正確顯示

#### Scenario: 選 Keep Changes
- **WHEN** 有衝突之後選 `Keep Changes`
- **THEN** repo 仍在目標分支，衝突的檔案保持原樣，stash 清單多一筆內容是原本修改的項目，原有的項目都還在、順序不變

#### Scenario: 選 Roll Back
- **WHEN** 原本有已暫存的修改、未暫存的修改、已暫存的新檔案與未追蹤的檔案，Smart Checkout 之後有衝突，選 `Roll Back`
- **THEN** repo 回到出發的分支，`git status` 顯示的每個檔案狀態與按下 Smart Checkout 之前相同，未追蹤的檔案還在，stash 清單與之前相同

#### Scenario: 從分離 HEAD 出發之後 Roll Back
- **WHEN** 出發點是分離 HEAD，Smart Checkout 之後有衝突，選 `Roll Back`
- **THEN** repo 回到同一個提交、仍是分離 HEAD，修改與之前相同

#### Scenario: Roll Back 中途失敗
- **WHEN** 選 `Roll Back`，但出發的分支在這期間已被刪除
- **THEN** 面板說明哪一步失敗與原因，備份仍然保留，面板說明備份在哪裡

#### Scenario: 操作期間終端機新增了 stash
- **WHEN** Smart Checkout 執行期間，使用者在終端機裡另外 stash 了一筆
- **THEN** 結束時那一筆還在，沒有被移除或還原

