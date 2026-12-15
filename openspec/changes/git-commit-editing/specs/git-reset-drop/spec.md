## RENAMED Requirements

- FROM: `### Requirement: 丟掉一個提交`
- TO: `### Requirement: 丟掉提交`

## MODIFIED Requirements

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
