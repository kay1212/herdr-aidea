# git-branch-ops Specification

## Purpose
TBD - created by archiving change git-branch-ops. Update Purpose after archive.
## Requirements
### Requirement: 本地分支選單的 Rename… 與 Delete

本地分支的右鍵選單 SHALL 在既有項目之後依序有 `Rename…` 與 `Delete`。目前所在的分支 SHALL NOT 有 `Delete`，但 SHALL 有 `Rename…`。遠端分支與 tag 的選單 SHALL NOT 有這兩項。面板正在執行別的操作、或 repo 有進行中的操作（merge、rebase、cherry-pick、revert、放回備份）時，這兩項 SHALL 不能按，滑鼠移上去 SHALL 說明原因。視窗開著之後才出現這些情況時，按下 `Delete`、`Rename` 或 `Restore` SHALL NOT 改動 repo，進行中的操作與訊息區原本的訊息 SHALL 不受影響，原因 SHALL 顯示在狀態列。

#### Scenario: 不是目前分支的本地分支
- **WHEN** 目前在 `main`，對本地分支 `feature` 按右鍵
- **THEN** 選單最後兩項依序是 `Rename…` 與 `Delete`

#### Scenario: 目前所在的分支
- **WHEN** 目前在 `main`，對 `main` 按右鍵
- **THEN** 選單有 `Rename…`，沒有 `Delete`

#### Scenario: 遠端分支
- **WHEN** 對 `origin/feature` 按右鍵
- **THEN** 選單沒有 `Rename…` 與 `Delete`

#### Scenario: 視窗開著時開始了別的操作
- **WHEN** 改名視窗開著時，在終端機開始了一個停在衝突的 merge，再按 `Rename`
- **THEN** 分支名稱不變，面板說明有操作進行中

#### Scenario: 有操作進行中
- **WHEN** repo 停在有衝突的 merge，對本地分支 `feature` 按右鍵
- **THEN** `Rename…` 與 `Delete` 不能按，滑鼠移上去說明要先完成進行中的操作

### Requirement: 刪除本地分支

選了 `Delete` 之後，分支上的提交都已合併（依 `git branch -d` 的判斷：有上游時對上游，否則對 HEAD）時，面板 SHALL 直接刪掉分支，不詢問。有未合併的提交時，面板 SHALL NOT 先刪除，SHALL 打開確認視窗，說明分支沒有完全合併到哪裡並列出未合併的提交（最多 10 個，超過時註明還有更多），這個視窗 SHALL 可以拖標題列移動；按 `Delete` 後 SHALL 刪掉分支，按 `Cancel` 或 `Esc` SHALL 什麼都不改。刪掉之後訊息區 SHALL 顯示 `Deleted Branch: <名稱>`，未合併的提交被丟掉時 SHALL 多一行 `Unmerged commits were discarded`。未合併的提交讀不出來時（例如沒有上游而目前的分支還沒有任何提交），確認視窗 SHALL 說明清單讀不到，SHALL NOT 顯示成沒有提交。動手之前面板 SHALL 重新確認：分支已經不在選單打開時的提交上、已經變成目前分支、有另一個只差大小寫的分支名稱（含目前所在的分支與別的 worktree 簽出的分支）、分支是指向另一個分支的 symbolic ref、或確認視窗打開之後分支的上游設定或比較的基準變了，面板 SHALL NOT 刪除並 SHALL 說明。HEAD 分離時 SHALL 照常可以刪除。git 拒絕刪除時（例如分支被別的 worktree 簽出），面板 SHALL 顯示 `Branch <名稱> wasn't deleted` 與 git 的訊息，分支 SHALL 不變。刪除 SHALL NOT 改動工作目錄、索引與遠端。

#### Scenario: 已經合併的分支
- **WHEN** `feature` 的提交都已合併進目前的 `main`，`feature` 沒有上游，對它選 `Delete`
- **THEN** 沒有確認視窗，`feature` 不見了，訊息區是 `Deleted Branch: feature` 與 `Restore`

#### Scenario: 有未合併的提交
- **WHEN** `feature` 有兩個不在 `main` 上的提交，對它選 `Delete`
- **THEN** `feature` 還在，確認視窗說明它沒有完全合併到 `main` 並列出那兩個提交

#### Scenario: 確認刪除未合併的分支
- **WHEN** 在上述確認視窗按 `Delete`
- **THEN** `feature` 不見了，訊息區是 `Deleted Branch: feature`、`Unmerged commits were discarded` 與 `Restore`

#### Scenario: 取消
- **WHEN** 在上述確認視窗按 `Cancel`
- **THEN** `feature` 還在，位置不變，訊息區沒有新的訊息

#### Scenario: 合併進目前分支但還沒推到上游
- **WHEN** `feature` 追蹤 `origin/feature`，有一個提交已合併進 `main` 但 `origin/feature` 沒有，對它選 `Delete`
- **THEN** `feature` 還在，確認視窗說明它沒有完全合併到 `origin/feature` 並列出那個提交

#### Scenario: 確認之前分支移動了
- **WHEN** 確認視窗開著時，在終端機對 `feature` 做了新的提交，再按 `Delete`
- **THEN** `feature` 還在新的位置，面板說明 repo 的狀態已經改變

#### Scenario: 兩邊都沒有完全合併
- **WHEN** `feature` 追蹤 `origin/feature`，有提交 B、C 不在 `origin/feature` 上，其中只有 C 不在 `main` 上，對它選 `Delete`
- **THEN** 確認視窗說明它沒有完全合併到 `origin/feature`，列出 B 與 C

#### Scenario: 名稱只差大小寫
- **WHEN** 檔案系統不分大小寫，確認視窗開著時 `Feature` 被改名成 `feature` 並簽出，再按 `Delete`
- **THEN** `feature` 還在，HEAD 仍然有效，面板說明 repo 的狀態已經改變

#### Scenario: 兩種拼法並存
- **WHEN** 檔案系統不分大小寫，本地同時有 `MyCase` 與被簽出的 `MYCASE`，對 `MyCase` 選 `Delete`
- **THEN** 兩個分支都還在，HEAD 仍然有效，面板說明這兩個名稱在不分大小寫的檔案系統上會衝突

#### Scenario: 別的 worktree 以另一種大小寫簽出
- **WHEN** 檔案系統不分大小寫，另一個 worktree 以 `feature` 這個拼法簽出了 `Feature`，對 `Feature` 選 `Delete`
- **THEN** `Feature` 還在，那個 worktree 的 HEAD 仍然有效，面板說明這兩個名稱在不分大小寫的檔案系統上會衝突

#### Scenario: 清單讀不到
- **WHEN** 目前的分支還沒有任何提交，對沒有上游的 `feature` 選 `Delete`
- **THEN** 確認視窗說明讀不到未合併提交的清單，不顯示成沒有提交

#### Scenario: 分支是 symbolic ref
- **WHEN** `alias` 是指向 `main` 的 symbolic ref 而且被簽出，對 `alias` 選 `Delete`
- **THEN** `alias` 還在，HEAD 仍然有效，面板說明它是 symbolic ref

#### Scenario: 確認視窗開著時換了上游
- **WHEN** 確認視窗開著時，在終端機把 `feature` 改成追蹤另一個遠端分支，再按 `Delete`
- **THEN** `feature` 還在，面板說明 repo 的狀態已經改變

#### Scenario: HEAD 分離
- **WHEN** 目前不在任何分支上，對已合併的 `feature` 選 `Delete`
- **THEN** `feature` 不見了，訊息區是 `Deleted Branch: feature`

#### Scenario: 被別的 worktree 簽出
- **WHEN** `feature` 在另一個 worktree 被簽出，對它選 `Delete`
- **THEN** `feature` 還在，訊息區是 `Branch feature wasn't deleted` 與 git 的訊息

### Requirement: 復原刪除的分支

刪除完成的訊息 SHALL 有 `Restore`。按了之後 SHALL 以同一個名稱在刪除前的提交上建回分支；刪除前有上游設定時 SHALL 把上游設定恢復成刪除前 repo 自己設定檔裡的值（有多個值時全部、照原本的順序，不重複），即使那個遠端分支已經不在。建不回來時（同名或只差大小寫的分支已經存在或正被某個 worktree 當成還沒有提交的分支、提交已不存在）SHALL 顯示 `Could not Restore <名稱>` 與原因，SHALL NOT 改動已存在的分支。分支建回來但上游設不回去、或設回去之後實際生效的上游設定與刪除前不同時 SHALL 說明。新名稱（改名）或要建回的名稱與某個 worktree 還沒有提交的分支同名、或互為上下層資料夾時 SHALL NOT 建立。面板正在執行別的操作或有操作進行中時 `Restore` SHALL 不能按。

#### Scenario: 復原
- **WHEN** 強制刪掉了追蹤 `origin/feature` 的 `feature`，按 `Restore`
- **THEN** `feature` 回到刪除前的提交，仍然追蹤 `origin/feature`，那兩個未合併的提交又在它上面

#### Scenario: 上游的遠端分支已經不在
- **WHEN** 刪掉追蹤 `origin/feature` 的 `feature` 之後 `origin/feature` 被 prune，本地另有一個叫 `origin/feature` 的分支，按 `Restore`
- **THEN** `feature` 回來了，上游設定與刪除前相同，沒有變成追蹤本地的 `origin/feature`

#### Scenario: 與還沒有提交的分支互為資料夾
- **WHEN** 刪掉 `topic/sub` 之後，另一個 worktree 執行了 `git switch --orphan topic`、還沒有提交，按 `Restore`
- **THEN** `topic/sub` 沒有建回來，那個 worktree 之後仍然可以做第一次提交，面板說明名稱與分支的資料夾衝突

#### Scenario: 只差大小寫的分支已經存在
- **WHEN** 檔案系統不分大小寫，刪掉 `Feat` 之後在終端機建了 `feat`，再按 `Restore`
- **THEN** `feat` 指向的提交不變，面板說明這兩個名稱在不分大小寫的檔案系統上會衝突

#### Scenario: 同名分支已經存在
- **WHEN** 刪掉 `feature` 之後在終端機又建了一個 `feature`，再按 `Restore`
- **THEN** 新的 `feature` 不變，訊息區是 `Could not Restore feature` 與名稱已經存在的說明

### Requirement: 改名本地分支

選了 `Rename…` 之後 SHALL 打開改名視窗；按 `Rename` 後 SHALL 把分支改成新的名稱。分支指向的提交與它的上游設定 SHALL 不變；改的是目前所在的分支時，HEAD SHALL 跟著在新名稱上。遠端分支 SHALL NOT 被改動。視窗的 `Unset upstream branch` 勾選時，改名後 SHALL 取消新分支的上游設定。完成後面板 SHALL 顯示 `Branch <舊> was renamed to <新>`。按 `Cancel` 或 `Esc` SHALL 什麼都不改。改名之前分支已經不在視窗打開時的提交上、或 git 拒絕改名時，面板 SHALL 顯示 `Could not rename <舊> to <新>` 與原因，分支 SHALL 維持舊名稱。git 回報失敗時面板 SHALL 重新讀取分支再說明：分支其實已經改名（設定沒能搬過去）時 SHALL NOT 說成沒有改，結果無法確定時 SHALL 照實說明。

#### Scenario: 改名
- **WHEN** 對追蹤 `origin/feature` 的本地分支 `feature` 選 `Rename…`，輸入 `feature-2` 按 `Rename`
- **THEN** 本地有 `feature-2`、沒有 `feature`，`feature-2` 仍追蹤 `origin/feature`，`origin/feature` 不變，面板顯示 `Branch feature was renamed to feature-2`

#### Scenario: 改目前所在分支的名稱
- **WHEN** 目前在 `feature`，把它改名成 `topic`
- **THEN** 目前在 `topic`，工作目錄與索引不變

#### Scenario: 取消上游
- **WHEN** 改名時勾了 `Unset upstream branch`
- **THEN** 改名後的分支沒有上游

#### Scenario: 取消
- **WHEN** 在改名視窗按 `Esc`
- **THEN** 分支名稱不變

#### Scenario: 與別的分支只差大小寫
- **WHEN** 檔案系統不分大小寫，本地有 `MyCase` 與 `other`，把 `other` 改名成 `MYCASE`
- **THEN** `other` 與 `MyCase` 都不變，面板說明這兩個名稱在不分大小寫的檔案系統上會衝突

#### Scenario: 新名稱是還沒有提交的分支
- **WHEN** 另一個 worktree 執行過 `git switch --orphan topic`、還沒有提交，把 `feature` 改名成 `topic`
- **THEN** `feature` 不變，那個 worktree 仍然沒有任何提交，面板說明名稱已經存在

#### Scenario: git 拒絕
- **WHEN** 視窗開著時在終端機建了分支 `topic`，再把 `feature` 改名成 `topic`
- **THEN** `feature` 與 `topic` 都不變，訊息區是 `Could not rename feature to topic` 與原因

### Requirement: 改名視窗

改名視窗 SHALL 是不屬於 layout 的獨立視窗，在任何 layout 上都能開，SHALL 可以拖標題列移動；視窗開著時面板 SHALL 仍可操作。標題 SHALL 是 `Rename Branch <舊名稱>`，有一個標籤 `Branch Name:` 的單行輸入，打開時內容 SHALL 是舊名稱並全選、輸入有焦點；分支有上游時 SHALL 有勾選框 `Unset upstream branch`，預設不勾；按鈕 SHALL 是 `Cancel` 與 `Rename`。`Enter` SHALL 等於 `Rename`，`Esc` SHALL 等於 `Cancel`。輸入的空白 SHALL 換成 `-`，git 分支名稱不允許的字元與組合 SHALL 被拿掉，送出的名稱 SHALL 是整理後的結果。名稱是空的、是 `HEAD`、與遠端分支的名稱相同、與別的本地分支的資料夾衝突、已經是某個本地分支的名稱（含舊名稱本身）、或整理之後仍不是合法的分支名稱時，`Rename` SHALL 不能按，`Enter` SHALL NOT 送出，視窗 SHALL 顯示對應的錯誤。剛打開、還沒動過輸入時 `Rename` SHALL 不能按，視窗 SHALL NOT 顯示錯誤。

#### Scenario: 打開
- **WHEN** 對 `feature/x` 選 `Rename…`
- **THEN** 視窗標題是 `Rename Branch feature/x`，輸入裡是全選的 `feature/x`

#### Scenario: 空格與不合法的字元
- **WHEN** 輸入 `my new:branch`
- **THEN** 送出的名稱是 `my-newbranch`

#### Scenario: 名稱已經存在
- **WHEN** 本地有 `main`，輸入 `main`
- **THEN** 視窗顯示 `Branch name main already exists`，`Rename` 不能按

#### Scenario: 沒有改
- **WHEN** 打開視窗後不改名稱
- **THEN** `Rename` 不能按，視窗沒有錯誤訊息

#### Scenario: 改了又改回來
- **WHEN** 把名稱改成別的再改回 `feature/x`
- **THEN** 視窗顯示 `Branch name feature/x already exists`，`Rename` 不能按

#### Scenario: 像選項的名稱
- **WHEN** 輸入 `~-f`
- **THEN** 送出的名稱是 `f`，不會有任何分支被強制覆蓋

#### Scenario: 與資料夾衝突
- **WHEN** 本地有 `feature/x` 與 `topic`，對 `topic` 選 `Rename…`，輸入 `feature`
- **THEN** 視窗顯示 `Branch name feature conflicts with local branch directory with the same name`，`Rename` 不能按

#### Scenario: 改成自己底下的名稱
- **WHEN** 本地只有 `main` 與 `topic`，對 `topic` 輸入 `topic/sub`
- **THEN** 沒有錯誤，`Rename` 可以按

#### Scenario: 中間一段以 .lock 結尾
- **WHEN** 輸入 `foo.lock/bar`
- **THEN** 視窗顯示 `Branch name foo.lock/bar is not valid`，`Rename` 不能按

#### Scenario: 沒有上游的分支
- **WHEN** 對沒有上游的分支選 `Rename…`
- **THEN** 視窗沒有 `Unset upstream branch` 勾選框

