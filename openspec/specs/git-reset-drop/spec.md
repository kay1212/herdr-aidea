# git-reset-drop Specification

## Purpose
git 面板裡會丟東西的操作：把目前分支重設到某個提交（`Git Reset` 視窗的四種模式）、`Hard` 重設前的備份與未追蹤檔案檢查、被丟掉的修改的備份（`Restore Changes`、`Delete Backup`）、丟掉一個提交與 `Undo`。逐條的行為與驗證狀態另見 `docs/spec.md` 的 GP 章。
## Requirements
### Requirement: 把目前分支重設到某個提交

提交的右鍵選單 SHALL 有 `Reset Current Branch to Here…`，並 SHALL 打開 `Git Reset` 視窗：顯示目前分支（HEAD 分離時是 HEAD）與選到的提交，提供 `Soft`、`Mixed`、`Hard`、`Keep` 四種模式與各自的說明，預設 SHALL 是 `Mixed`，同一次 Herdr 執行期間 SHALL 記住上次使用的模式。按 `Reset` SHALL 以選到的模式把目前分支重設到那個提交；按 `Cancel` 或 Esc SHALL 什麼都不做。執行之前面板 SHALL 向 git 重新確認：HEAD 仍是視窗打開時的那個分支（或同樣是分離的）與那個提交，而且沒有進行中的操作；任何一項不成立時 SHALL NOT 重設，並 SHALL 說明。Herdr 重新啟動之後預設 SHALL 回到 `Mixed`。有操作進行中或面板正在執行別的操作時這個項目 SHALL 停用並說明原因。完成後面板 SHALL 顯示新的位置，並 SHALL 說明分支原本在哪個提交。失敗時 SHALL 顯示 git 的訊息。

#### Scenario: Mixed
- **WHEN** 目前在 `main`，對 HEAD 的前一個提交選 `Reset Current Branch to Here…`，不改模式按 `Reset`
- **THEN** `main` 指向那個提交，最後一個提交的內容變成未暫存的修改，訊息寫出 `main` 原本所在的提交

#### Scenario: Soft
- **WHEN** 選 `Soft` 後按 `Reset`
- **THEN** 分支指向那個提交，原本之後的提交的內容是已暫存的修改

#### Scenario: 取消
- **WHEN** 打開視窗後按 `Cancel`
- **THEN** 分支、索引與工作目錄都不變

#### Scenario: 記住上次的模式
- **WHEN** 用 `Soft` 重設過一次，再打開視窗
- **THEN** 視窗選在 `Soft`

#### Scenario: 視窗開著時 HEAD 移動了
- **WHEN** 視窗打開後在終端機做了一個新的提交，再按 `Reset`
- **THEN** 分支不動，面板說明 HEAD 已經改變

#### Scenario: 視窗開著時換到指向同一個提交的另一個分支
- **WHEN** `main` 與 `feature` 指向同一個提交，在 `main` 上打開視窗，之後在終端機切到 `feature`，再按 `Reset`
- **THEN** `feature` 與 `main` 都不動，面板說明 HEAD 已經改變

#### Scenario: 視窗開著時開始了別的操作
- **WHEN** 視窗打開後在終端機執行 `git merge --no-commit`，HEAD 沒有移動，再以 `Hard` 按 `Reset`
- **THEN** 分支不動，merge 仍在進行中，面板說明有操作進行中

#### Scenario: 操作進行中
- **WHEN** merge 停在衝突，在提交上打開右鍵選單
- **THEN** `Reset Current Branch to Here…` 不能按，滑鼠移上去說明原因

### Requirement: Hard 重設先備份未提交的修改

以 `Hard` 重設時有未提交的修改（已追蹤檔案的修改或已暫存的內容），面板 SHALL 在重設之前把它們備份，重設之後 SHALL 顯示備份的位置。備份做不出來時 SHALL NOT 重設。沒有未提交的修改時 SHALL NOT 產生備份。重設的指令回報失敗時，面板 SHALL 只在確認 HEAD、工作目錄與索引都與動手前相同時移除這份備份；其餘情況（包含指令逾時或被中斷）SHALL 保留備份並寫出它的位置。

未追蹤的檔案（含被忽略的，以及巢狀 git repo 裡的）SHALL NOT 被重設覆蓋或刪除：目標提交會在未追蹤檔案的位置寫入檔案或資料夾時，面板 SHALL NOT 重設，SHALL 列出那些檔案，分支與修改 SHALL 都不變。判斷位置是否相同時 SHALL 不分大小寫；無法確定時 SHALL 當作會覆蓋。子模組工作目錄裡的修改 SHALL NOT 因為重設而改變，即使 repo 設定了子模組遞迴；目標提交會把子模組的位置換成別的東西或往裡面寫入時，面板 SHALL NOT 重設，並 SHALL 列出那個子模組。

#### Scenario: 有未提交的修改
- **WHEN** `a.txt` 有未提交的修改，以 `Hard` 重設到前一個提交
- **THEN** 分支指向那個提交，`a.txt` 是那個提交的內容，面板說明修改存在哪個 ref

#### Scenario: 工作目錄是乾淨的
- **WHEN** 沒有未提交的修改，以 `Hard` 重設
- **THEN** 分支指向那個提交，沒有留下備份

#### Scenario: 無關的未追蹤檔案
- **WHEN** 有未追蹤的 `notes.txt`，目標提交沒有這個路徑，以 `Hard` 重設
- **THEN** 分支指向那個提交，`notes.txt` 還在，內容不變

#### Scenario: 目標提交有同名的檔案
- **WHEN** 目標提交有 `notes.txt`，目前的提交已經刪掉它，工作目錄有一個未追蹤、內容不同的 `notes.txt`，以 `Hard` 重設到目標提交
- **THEN** 分支不動，`notes.txt` 的內容不變，面板列出 `notes.txt` 並說明要先移走

#### Scenario: 只差大小寫的檔名
- **WHEN** 檔案系統不分大小寫，目標提交有 `Notes.txt`，工作目錄有未追蹤的 `notes.txt`，以 `Hard` 重設到目標提交
- **THEN** 分支不動，`notes.txt` 的內容不變，面板列出它

#### Scenario: 子模組裡有修改
- **WHEN** repo 設了 `submodule.recurse=true`，子模組裡有未提交的修改，以 `Hard` 重設
- **THEN** 子模組裡的修改還在

#### Scenario: 目標把子模組換成普通檔案
- **WHEN** 目前的提交在 `sub` 是子模組、子模組裡有未提交的修改，目標提交在 `sub` 是一個普通檔案，以 `Hard` 重設到目標提交
- **THEN** 分支不動，子模組裡的修改還在，面板列出 `sub`

#### Scenario: 重設的指令失敗而且什麼都沒變
- **WHEN** 有未提交的修改，`Hard` 重設的指令被 git 拒絕，工作目錄與索引都沒有改變
- **THEN** 修改還在，沒有留下備份

#### Scenario: 重設的指令被中斷
- **WHEN** 有未提交的修改，`Hard` 重設的指令逾時
- **THEN** 備份保留，面板寫出它的 ref 與雜湊

### Requirement: 被丟掉的修改的備份

`Hard` 重設與 `Force Checkout` 留下的備份 SHALL 與其他操作「等一下放回去」的備份分開存放。在使用者按 `Restore Changes` 之前，它 SHALL NOT 被任何操作自動放回工作目錄，也 SHALL NOT 被寫進使用者的 stash 清單。沒有進行中的操作、也沒有其他待處理的備份時，面板 SHALL 列出每一份這種備份，並對最新的一份提供 `Restore Changes` 與 `Delete Backup`；最新的一份處理掉之後 SHALL 輪到下一份。`Restore Changes` SHALL 把那份修改放回工作目錄：放回時有衝突 SHALL 照放回修改既有的方式處理；只存在索引裡的內容 SHALL 照既有的方式另外保存；工作目錄有未解的衝突或有操作進行中時 SHALL NOT 放回；放回被現有的修改擋住而工作目錄沒有改變時，備份 SHALL 回到原本的狀態（仍然不會被自動放回，仍然可以 `Delete Backup`）。`Delete Backup` SHALL 先確認，確認後 SHALL 移除那份備份。

#### Scenario: 把修改放回去
- **WHEN** `Hard` 重設留下了 `a.txt` 的備份，按 `Restore Changes`，而且修改與現在的內容不衝突
- **THEN** `a.txt` 的修改回到工作目錄，備份被移除

#### Scenario: 放回被現有的修改擋住
- **WHEN** `Hard` 重設之後又改了 `a.txt`，按 `Restore Changes`
- **THEN** `a.txt` 是後來改的內容，備份還在，面板仍提供 `Restore Changes` 與 `Delete Backup`；之後做一次停在衝突的 merge 並 `Abort`，備份沒有被放回

#### Scenario: 丟掉備份
- **WHEN** 按 `Delete Backup` 並確認
- **THEN** 備份被移除，面板不再列出它，工作目錄不變

#### Scenario: 之後的操作不會把它放回
- **WHEN** `Hard` 重設留下了備份，之後做了一次停在衝突的 merge 並按 `Abort`
- **THEN** 備份還在原處，工作目錄裡沒有那份修改

#### Scenario: 兩份備份
- **WHEN** 先後做了一次留下備份的 `Hard` 重設與一次 `Force Checkout`
- **THEN** 面板列出兩份備份，`Restore Changes` 與 `Delete Backup` 作用在較新的那一份；它被放回或刪除之後，按鈕作用在另一份

### Requirement: Keep 重設被未提交的修改擋住

以 `Keep` 重設而 git 因為已追蹤檔案的未提交修改會被覆蓋而拒絕時，面板 SHALL 顯示 git 的訊息，分支與修改 SHALL 都不變，並 SHALL 提供 `Hard Reset` 與 `Don't Reset`。git 是因為未追蹤的檔案會被覆蓋而拒絕時 SHALL NOT 提供 `Hard Reset`。`Hard Reset` SHALL 照「Hard 重設先備份未提交的修改」執行；`Don't Reset` SHALL 只關掉訊息。

#### Scenario: Keep 保留不相干的修改
- **WHEN** `b.txt` 有未提交的修改，要退掉的提交只改了 `a.txt`，以 `Keep` 重設
- **THEN** 分支指向那個提交，`b.txt` 的修改還在

#### Scenario: Keep 被擋住
- **WHEN** `a.txt` 有未提交的修改，要退掉的提交也改了 `a.txt`，以 `Keep` 重設
- **THEN** 分支不動，修改還在，面板提供 `Hard Reset` 與 `Don't Reset`

#### Scenario: 改用 Hard Reset
- **WHEN** 上一個情境之後按 `Hard Reset`
- **THEN** 分支指向那個提交，面板說明修改存在哪個 ref 並提供 `Restore Changes` 與 `Delete Backup`

#### Scenario: Keep 被未追蹤的檔案擋住
- **WHEN** 目標提交有 `notes.txt`，工作目錄有未追蹤的 `notes.txt`，以 `Keep` 重設
- **THEN** 分支不動，面板顯示 git 的訊息，沒有 `Hard Reset`

### Requirement: 復原丟掉的提交

`Drop Commit` 或 `Drop Commits` 在按下確認或 `Stash Changes and Retry` 的那一次就完成（沒有停在衝突，收起來的修改也已經放回、沒有留下待處理的備份）時，面板的訊息 SHALL 提供 `Undo`；經過衝突、`Continue` 才完成的，或完成後修改還沒放回的，SHALL NOT 提供 `Undo`。`Undo` SHALL 只在目前分支仍停在丟掉之後的那個提交、沒有進行中的操作、丟掉之後被重新接上的提交還沒有在任何遠端的 `main` 或 `master` 分支裡、而且沒有已暫存的修改時，把分支放回丟掉之前的位置（一次丟掉多個時，全部一起放回），未暫存的修改 SHALL 保留。分支已經移動或有操作進行中時 SHALL NOT 改動任何東西，並 SHALL 說明不能復原。被重新接上的提交已經推到遠端的 `main` 或 `master` 時 SHALL NOT 改動任何東西，並 SHALL 說明提交已經推到哪個受保護的分支。有已暫存的修改時 SHALL NOT 改動任何東西（索引 SHALL 不變），並 SHALL 說明要先取消暫存或提交。

#### Scenario: 復原
- **WHEN** 丟掉 B 之後馬上按 `Undo`
- **THEN** 歷史回到 A、B、C

#### Scenario: 復原一次丟掉的多個
- **WHEN** 一次丟掉 B 與 D 之後馬上按 `Undo`
- **THEN** 歷史回到 A、B、C、D、E

#### Scenario: 帶著未暫存的修改復原
- **WHEN** 丟掉 B 之後改了不相干的 `z.txt`（沒有暫存），再按 `Undo`
- **THEN** 歷史回到 A、B、C，`z.txt` 的修改還在

#### Scenario: 經過衝突才完成
- **WHEN** 丟掉 B 時停在衝突，解完之後按 `Continue` 完成
- **THEN** 面板顯示 rebase 完成，沒有 `Undo`

#### Scenario: 之後又有新的提交
- **WHEN** 丟掉 B 之後在終端機做了一個新的提交，再按 `Undo`
- **THEN** 歷史不變，面板說明 repo 已經改變、不能復原

#### Scenario: 已經推到遠端的 main
- **WHEN** 在 `main` 上丟掉 B 之後把 `main` 推到 `origin`，再按 `Undo`
- **THEN** 歷史不變，面板說明提交已經推到受保護的分支 `origin/main`、不能復原

#### Scenario: 有已暫存的修改
- **WHEN** 丟掉 B 之後把 `z.txt` 的修改 `git add` 了，再按 `Undo`
- **THEN** 歷史不變，`z.txt` 的已暫存內容還在，面板說明要先取消暫存或提交

### Requirement: 丟掉提交

提交的右鍵選單 SHALL 有丟掉提交的項目：選取一個提交時標籤是 `Drop Commit`，選取兩個以上時是 `Drop Commits`；選取不必相鄰。選了之後 SHALL 先確認，確認的內容 SHALL 寫出要丟掉幾個提交與目前分支的名稱；確認後 SHALL 在一次操作裡把選取的提交從目前分支的歷史裡移除，其餘提交 SHALL 保留原本的順序並接在一起。每次動手之前（包含確認之後與 `Stash Changes and Retry` 之後）面板 SHALL 向 git 重新確認下列停用條件都不成立，有任何一項成立時 SHALL NOT 改動歷史，並 SHALL 說明。以下情況項目 SHALL 停用並說明原因：任何一個選取不在目前分支的歷史裡；選取裡有合併提交；選取裡有歷史的第一個提交；最舊的選取之後到 HEAD 之間有合併提交；最舊的選取已經在任何遠端的 `main` 或 `master` 分支裡；HEAD 分離；有操作進行中或面板正在執行別的操作。被未提交的修改擋住時 SHALL 照 rebase 既有的方式提供 `Show Files` 與 `Stash Changes and Retry`。面板判斷提交是否已經在遠端的 `main` 或 `master` 時 SHALL 以目前的遠端追蹤分支為準，推送或 fetch 之後 SHALL 重新判斷。移除過程有衝突時 SHALL 照 rebase 進行中既有的方式處理，提示列 SHALL 提供 `Continue`、`Skip`、`Abort`。移除 SHALL NOT 受使用者的 rebase 設定影響而重排提交、移動其他分支、執行額外的指令或停下來等待編輯；SHALL NOT 移動目前分支以外的分支。之後的提交因為移除而變成空的時 SHALL 略過它，不停下來；原本就是空的提交 SHALL 保留。乾淨完成時面板 SHALL 說明丟掉了幾個提交，並列出被丟掉的提交的標題（最多 10 個，超過時以 `...` 表示還有更多）。

#### Scenario: 丟掉中間的提交
- **WHEN** 目前分支有還沒推的提交 A、B、C（C 最新），三個改的是不同的檔案，對 B 選 `Drop Commit` 並確認
- **THEN** 歷史是 A、C，B 的修改不在工作目錄也不在歷史裡，面板說明丟掉了一個提交

#### Scenario: 一次丟掉不相鄰的提交
- **WHEN** 目前分支有還沒推的提交 A、B、C、D、E（E 最新），各改不同的檔案，選取 B 與 D，選 `Drop Commits` 並確認
- **THEN** 確認視窗說要從目前分支丟掉 2 個提交；歷史是 A、C、E，面板說明丟掉了 2 個提交並列出 B 與 D 的標題，提供 `Undo`

#### Scenario: 丟掉很多個
- **WHEN** 一次丟掉 12 個提交
- **THEN** 面板列出 10 個標題，下一行是 `...`

#### Scenario: 取消確認
- **WHEN** 選 `Drop Commit` 後在確認視窗按 `Cancel`
- **THEN** 歷史不變

#### Scenario: 不在目前分支的提交
- **WHEN** 看的是另一個分支的提交清單，對只在那個分支的提交打開右鍵選單
- **THEN** `Drop Commit` 不能按，說明提交不在目前分支

#### Scenario: 已經在遠端的 main
- **WHEN** 目前在 `main`，對 `origin/main` 已經有的提交打開右鍵選單
- **THEN** `Drop Commit` 不能按，說明提交已經推到受保護的分支

#### Scenario: 合併提交
- **WHEN** 對一個合併提交打開右鍵選單
- **THEN** `Drop Commit` 不能按，說明原因

#### Scenario: 選取裡有合併提交
- **WHEN** 選取了一個一般提交與一個合併提交，打開右鍵選單
- **THEN** `Drop Commits` 不能按，說明原因

#### Scenario: 之後的提交依賴它
- **WHEN** B 新增了一行，C 改了同一行，對 B 選 `Drop Commit` 並確認
- **THEN** 面板出現 rebase 進行中的提示、衝突檔案與 `Continue`、`Skip`、`Abort`，`Abort` 之後歷史回到 A、B、C

#### Scenario: 丟掉最新的提交
- **WHEN** 對 C（HEAD）選 `Drop Commit` 並確認
- **THEN** 歷史是 A、B

#### Scenario: 使用者的 rebase 設定
- **WHEN** repo 設了 `rebase.autoSquash`、`rebase.updateRefs`、`rebase.abbreviateCommands`、`rebase.missingCommitsCheck=error`、`core.commentChar=;` 與帶換行和 `exec` 的 `rebase.instructionFormat`，另一個分支指向 C，丟掉 B 與 D
- **THEN** 結果與沒有這些設定時相同，`exec` 的指令沒有執行，另一個分支仍指向原本的 C

#### Scenario: 之後的提交變成空的
- **WHEN** A 新增 `x.txt`，B 刪掉它，C 再加回同樣的內容，D 新增 `y.txt`，對 B 選 `Drop Commit` 並確認
- **THEN** 歷史是 A、D，沒有停在 rebase 中途，面板說明丟掉了一個提交並提供 `Undo`

#### Scenario: 推送之後
- **WHEN** 目前在 `main`，B 還沒推時 `Drop Commit` 可以按；把 `main` 推到 `origin` 之後再對 B 打開右鍵選單
- **THEN** `Drop Commit` 不能按，說明提交已經推到受保護的分支

#### Scenario: 有未提交的修改
- **WHEN** 有未提交的修改，對 B 選 `Drop Commit` 並確認
- **THEN** 歷史不變，面板提供 `Show Files` 與 `Stash Changes and Retry`

#### Scenario: 收起修改後重做
- **WHEN** 上一個情境之後按 `Stash Changes and Retry`，B 與那些修改不相干
- **THEN** 歷史是 A、C，修改回到工作目錄，面板說明丟掉了一個提交並提供 `Undo`

#### Scenario: 等待重試時條件變了
- **WHEN** 被未提交的修改擋住之後，在終端機切到另一個分支，再按 `Stash Changes and Retry`
- **THEN** 兩個分支的歷史都不變，面板說明原因

