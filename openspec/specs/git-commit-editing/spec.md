# git-commit-editing Specification

## Purpose
TBD - created by archiving change git-commit-editing. Update Purpose after archive.
## Requirements
### Requirement: 多選時的提交選單

提交清單的右鍵選單 SHALL 以目前的選取為對象：右鍵點在選取裡的列時，選取 SHALL 不變，選單 SHALL 對整個選取；點在選取外的列時，SHALL 先改成只選那一列，再對它打開選單。選取一個提交時，選單 SHALL 依序是 `Reset Current Branch to Here…`、`Checkout Revision`、`New Branch from <短雜湊>…`、`Cherry-Pick`、`Revert Commit`、`Edit Commit Message…`、`Drop Commit`，SHALL NOT 有 `Squash Commits…`。選取兩個以上時，選單 SHALL 依序是同樣的前五項、`Drop Commits`、`Squash Commits…`，SHALL NOT 有 `Edit Commit Message…`；前五項 SHALL 停用並說明只能對一個提交操作。

#### Scenario: 右鍵在選取裡
- **WHEN** 選取了 B、C 兩個提交，在 C 上按右鍵
- **THEN** 選取仍是 B、C，選單有 `Drop Commits` 與 `Squash Commits…`，沒有 `Edit Commit Message…`

#### Scenario: 右鍵在選取外
- **WHEN** 選取了 B、C 兩個提交，在 D 上按右鍵
- **THEN** 選取變成只有 D，詳情欄顯示 D，選單有 `Edit Commit Message…` 與 `Drop Commit`，沒有 `Squash Commits…`

#### Scenario: 多選時的單一提交操作
- **WHEN** 選取了兩個提交，打開右鍵選單
- **THEN** `Reset Current Branch to Here…`、`Checkout Revision`、`New Branch from…`、`Cherry-Pick`、`Revert Commit` 不能按，滑鼠移上去說明只能對一個提交操作

### Requirement: 改提交訊息

只選一個提交時，提交的右鍵選單 SHALL 有 `Edit Commit Message…`。選了之後 SHALL 打開提交訊息視窗，內容是該提交的完整訊息；按 `OK` 後 SHALL 把該提交的訊息換成視窗裡的訊息（照 `git commit -F` 的預設整理空白，`#` 開頭的行保留），它之後的提交 SHALL 保留各自的內容、作者、作者時間與訊息，接在新的提交之後。工作目錄與索引 SHALL NOT 被改動，未提交的修改（含只存在索引裡的版本）與未追蹤的檔案 SHALL 原封不動。以下情況 `Edit Commit Message…` SHALL 停用並說明原因：提交不在目前分支的歷史裡；提交是合併提交而且不是 HEAD；它之後到 HEAD 之間有合併提交；提交已經在任何遠端的 `main` 或 `master` 分支裡；HEAD 分離；有操作進行中或面板正在執行別的操作。提交是歷史裡的第一個提交時 SHALL 先詢問是否要改第一個提交，同意後才打開視窗。按 `OK` 之後、改動任何東西之前，面板 SHALL 向 git 重新確認上述條件，並確認目前分支與它指向的提交都與打開視窗時相同；有任何不符 SHALL NOT 改動任何東西，並 SHALL 說明。新的提交鏈 SHALL 全部建好並逐一確認樹、父提交、作者與訊息正確之後，才移動分支；移動之前面板 SHALL 再確認一次目前分支、它指向的提交與沒有進行中的操作，移動 SHALL 只在分支仍指向原本的提交時生效。移動分支之前任何一步失敗或無法確認時，分支 SHALL NOT 移動，並 SHALL 說明。移動分支的指令沒有回報成功時（任何非 0 的結束狀態，含逾時），面板 SHALL 重新讀取分支，只依重讀的結果判斷：指向原本的提交時 SHALL 說明沒有移動（改寫後的提交與原本的是同一個時也是）；指向改寫後的提交時 SHALL 當作已完成；指向其他提交或讀不到時 SHALL 說明無法確定，列出原本、改寫後與現在的提交，並說明 notes 沒有複製、`post-rewrite` hook 沒有執行；無法確定時 SHALL NOT 自動重試、回滾、複製 notes 或執行 hook，SHALL NOT 提供 `Undo`。提交含有無法原樣複製的內容（非 UTF-8 的訊息或作者、`encoding` 或 `mergetag` 標頭、訊息不以換行結尾、訊息超過 256 KB）時 SHALL 拒絕並說明。`commit.gpgSign` 為真時新的提交 SHALL 以使用者的設定簽章，簽章失敗時 SHALL 不移動分支。完成時面板 SHALL 說明提交訊息已更改並提供 `Undo`。

#### Scenario: 改中間提交的訊息
- **WHEN** 目前分支有還沒推的提交 A、B、C（C 最新），對 B 選 `Edit Commit Message…`，把訊息改成 `B2` 按 `OK`
- **THEN** 歷史是 A、`B2`、C，C 的內容、作者與訊息不變，面板說明提交訊息已更改並提供 `Undo`

#### Scenario: 有未提交的修改
- **WHEN** `x.txt` 有已暫存的修改、之後又改了沒暫存，`new.txt` 是未追蹤的，對 B 改訊息
- **THEN** 歷史改好，`git diff --cached`、`git diff` 與 `new.txt` 都與之前相同

#### Scenario: 取消
- **WHEN** 在提交訊息視窗按 `Cancel`
- **THEN** 歷史不變

#### Scenario: 視窗開著時有新的提交
- **WHEN** 視窗開著時在終端機做了一個新的提交，再按 `OK`
- **THEN** 歷史只多了那個新的提交，面板說明 repo 狀態已改變、沒有改訊息

#### Scenario: HEAD 是合併提交
- **WHEN** HEAD 是合併提交，對它選 `Edit Commit Message…` 並改訊息
- **THEN** HEAD 換成訊息不同、兩個父提交與內容都相同的提交

#### Scenario: 之後有合併提交
- **WHEN** B 之後到 HEAD 之間有合併提交，對 B 打開右鍵選單
- **THEN** `Edit Commit Message…` 不能按，說明之後有合併提交

#### Scenario: 已經在遠端的 main
- **WHEN** 目前在 `main`，對 `origin/main` 已經有的提交打開右鍵選單
- **THEN** `Edit Commit Message…` 不能按，說明提交已經推到受保護的分支

#### Scenario: 第一個提交
- **WHEN** 對歷史裡的第一個提交選 `Edit Commit Message…`
- **THEN** 面板先問是否要改第一個提交；按 `Continue` 才打開提交訊息視窗，按 `Cancel` 什麼都不做

#### Scenario: 作者名字無法原樣複製
- **WHEN** B 之後的提交 C 的作者名字開頭有空白（由別的工具建立），對 B 改訊息
- **THEN** 分支不動，面板說明有提交無法原樣重做

#### Scenario: 作者不是 UTF-8
- **WHEN** B 之後的提交 C 的訊息是 UTF-8、作者名稱是 Latin-1 的位元組（由別的工具建立），對 B 改訊息
- **THEN** 分支不動，面板說明 C 的作者不是 UTF-8

#### Scenario: 視窗開著時切到別的分支
- **WHEN** 視窗開著時在終端機從目前分支建立並切到另一個分支（兩個分支指向同一個提交），再按 `OK`
- **THEN** 兩個分支都不動，面板說明 repo 狀態已改變、沒有改訊息

#### Scenario: 移動分支的結果不明
- **WHEN** 移動分支的指令逾時，但分支其實已經移到改寫後的提交
- **THEN** 面板說明提交訊息已更改並提供 `Undo`

#### Scenario: 移動之後分支被移到別的提交
- **WHEN** 移動分支的指令其實已經生效，但隨後分支被別的程式移到第三個提交，指令以非 0 結束
- **THEN** 面板說明無法確定分支有沒有移動，列出原本、改寫後與現在的提交，說明 notes 沒有複製、`post-rewrite` hook 沒有執行，沒有 `Undo`；分支停在第三個提交

#### Scenario: 簽章失敗
- **WHEN** `commit.gpgSign` 為真而簽章程式失敗，對 B 改訊息
- **THEN** 分支不動，面板顯示 git 的訊息

### Requirement: 壓縮相鄰的提交

選取兩個以上的提交時，提交的右鍵選單 SHALL 有 `Squash Commits…`；只選一個時 SHALL NOT 出現。選了之後 SHALL 打開提交訊息視窗，預設訊息 SHALL 由選取的各提交訊息組成：最新的在前，各則之間隔兩個空行，完全相同的訊息只留一則；一則訊息的第一行是 `fixup! `、`squash! ` 或 `amend! ` 加上這批裡另一則訊息的第一行時，SHALL 去掉這一行與緊接在後的空行（去掉後是空的就整則略過）。按 `OK` 後 SHALL 把選取的提交換成一個提交：內容是選取中最新那個提交的內容，作者與作者時間是選取中最舊那個提交的，訊息是視窗裡的訊息照改提交訊息的規則整理空白之後的結果（連續的空行併成一個，所以預設訊息裡的兩個空行存進提交後是一個）；選取之後的提交 SHALL 保留各自的內容、作者與訊息，接在它之後。工作目錄與索引 SHALL NOT 被改動。以下情況 `Squash Commits…` SHALL 停用並說明原因：選取在目前分支的歷史裡不相鄰；任何一個選取不在目前分支的歷史裡；選取裡有合併提交；選取裡有歷史的第一個提交；最舊的選取之後到 HEAD 之間有合併提交；最舊的選取已經在任何遠端的 `main` 或 `master` 分支裡；HEAD 分離；有操作進行中或面板正在執行別的操作。按 `OK` 之後的重新確認、建好再移動分支、移動前的再確認、失敗時不移動、結果不明時重讀分支、無法原樣複製時拒絕、簽章，SHALL 與改提交訊息相同。完成時面板 SHALL 說明提交已壓縮並提供 `Undo`。

#### Scenario: 壓縮兩個相鄰的提交
- **WHEN** 目前分支有還沒推的提交 A、B、C、D（D 最新），選取 B、C 選 `Squash Commits…`，不改預設訊息按 `OK`
- **THEN** 視窗的預設訊息是 C 的訊息、兩個空行、B 的訊息；歷史是 A、一個新提交、D；新提交的內容等於原本的 C、作者是 B 的作者，訊息是 C 的訊息、一個空行、B 的訊息；D 的內容與訊息不變；面板說明提交已壓縮並提供 `Undo`

#### Scenario: 預設訊息去掉 fixup 的標題
- **WHEN** 選取的 B 訊息是 `Add parser`、C 訊息是 `fixup! Add parser`，選 `Squash Commits…`
- **THEN** 視窗的預設訊息是 `Add parser`

#### Scenario: 不相鄰
- **WHEN** 選取 B 與 D（中間隔著 C），打開右鍵選單
- **THEN** `Squash Commits…` 不能按，說明只能壓縮相鄰的提交

#### Scenario: 選一個
- **WHEN** 只選一個提交，打開右鍵選單
- **THEN** 選單沒有 `Squash Commits…`

#### Scenario: 含 HEAD
- **WHEN** 選取 C、D（D 是 HEAD），壓縮
- **THEN** 歷史是 A、B、一個新提交，新提交的內容等於原本的 D

#### Scenario: 有未提交的修改
- **WHEN** 有已暫存與未暫存的修改，壓縮 B、C
- **THEN** 歷史改好，`git diff --cached` 與 `git diff` 都與之前相同

#### Scenario: 訊息空白
- **WHEN** 把視窗裡的訊息全部刪掉
- **THEN** `OK` 不能按

### Requirement: 改寫之後複製 notes 並執行 post-rewrite hook

`Edit Commit Message…` 與 `Squash Commits…` 移動分支成功之後，面板 SHALL 照 `git rebase` 的順序，先以 `git notes copy --for-rewrite=rebase` 複製 notes，再執行 repo 的 `post-rewrite` hook，參數 SHALL 是 `rebase`，標準輸入 SHALL 是一行一個「舊提交 新提交」的對照：改訊息時是被改的提交與它之後重做的每個提交；壓縮時每個被壓縮的提交都對到壓縮後的提交，再加上之後重做的每個提交。notes 要不要複製、複製到哪裡 SHALL 照使用者的 git 設定（`notes.rewriteRef` 等）；沒有設定時 SHALL NOT 改動任何 notes。找 hook SHALL 照 `core.hooksPath`；沒有 hook 時 SHALL 照常完成。分支沒有移動、或無法確定有沒有移動時，SHALL NOT 複製 notes 或執行 hook。複製 notes 或執行 hook 失敗時，面板 SHALL NOT 回滾分支，完成訊息 SHALL 說明改寫已完成但哪一步失敗並附 git 的訊息，SHALL 照樣提供 `Undo`。git 早於 2.40 而 repo 有可執行的 `post-rewrite` hook 時，面板 SHALL 在改動任何東西之前拒絕，並說明需要 git 2.40 以上；檢查 hook 的指令失敗（逾時、無法啟動等）、無法確定有沒有 hook 時，面板 SHALL 當作失敗，SHALL NOT 改動任何東西。為了傳遞對照而在 git 資料夾裡寫的暫存檔 SHALL 在操作結束前刪掉。`Undo` SHALL NOT 執行 hook，也 SHALL NOT 改動 notes。`Drop Commits` 經過 `git rebase`，notes 與 hook 由 git 自己處理。

#### Scenario: hook 收到對照
- **WHEN** repo 有一個 `post-rewrite` hook，提交 A、B、C（C 最新），把 B 的訊息改成 `B2`
- **THEN** hook 收到參數 `rebase`，標準輸入是兩行：B 對到新的 B2、C 對到重做的 C

#### Scenario: 壓縮時的對照
- **WHEN** repo 有 `post-rewrite` hook，提交 A、B、C、D，壓縮 B、C
- **THEN** hook 的標準輸入是 B 與 C 都對到壓縮後的提交，再加 D 對到重做的 D

#### Scenario: core.hooksPath
- **WHEN** `core.hooksPath` 指到另一個資料夾，`post-rewrite` hook 放在那裡，改一則訊息
- **THEN** 那個 hook 被執行

#### Scenario: hook 失敗
- **WHEN** `post-rewrite` hook 以非 0 結束，改一則訊息
- **THEN** 分支已經移到改寫後的提交，面板說明提交訊息已更改但 `post-rewrite` hook 失敗，並提供 `Undo`

#### Scenario: 複製 notes
- **WHEN** 設了 `notes.rewriteRef=refs/notes/commits`，B 有一則 note，把 B 的訊息改掉
- **THEN** 改寫後的 B 帶著同一則 note

#### Scenario: 沒有設定 notes 改寫
- **WHEN** 沒有設 `notes.rewriteRef`，B 有一則 note，把 B 的訊息改掉
- **THEN** `refs/notes/commits` 不變

#### Scenario: 舊版 git 與 hook
- **WHEN** git 是 2.39，repo 有可執行的 `post-rewrite` hook，對 B 改訊息按 `OK`
- **THEN** 分支不動、hook 沒有執行，面板說明需要 git 2.40 以上

#### Scenario: 舊版 git 而 hook 的檢查失敗
- **WHEN** git 是 2.39，檢查 `post-rewrite` hook 的指令逾時，對 B 改訊息按 `OK`
- **THEN** 分支不動、hook 沒有執行，面板顯示失敗的指令與原因

#### Scenario: 復原不執行 hook
- **WHEN** 改完訊息之後按 `Undo`
- **THEN** 分支回到原本的提交，`post-rewrite` hook 沒有被執行

### Requirement: 失敗時保留提交訊息

在提交訊息視窗按 `OK` 之後，`Edit Commit Message…` 或 `Squash Commits…` 沒有完成時（repo 狀態已改變、受保護、面板忙、簽章失敗、改寫的提交不符預期、無法確定結果等），面板 SHALL 把視窗裡的訊息留成草稿，訊息區 SHALL 提供 `Reopen Message…`；SHALL NOT 自動打開視窗。草稿 SHALL 只存在面板的記憶體裡，每個 repo 各自一份，不同 repo 的草稿 SHALL NOT 互相覆蓋；面板開著時切換到其他 repo（不論切換幾個）SHALL NOT 讓草稿消失；面板重新載入後草稿就不存在。失敗的訊息關掉之後，只要草稿還在，訊息區 SHALL 仍提供 `Reopen Message…`，這一列 SHALL NOT 有關閉按鈕。有操作進行中時 `Reopen Message…` SHALL 仍能按，按下 SHALL 打開視窗（打開視窗不改動 repo），按 `OK` 時照樣拒絕；只有面板正在執行別的操作時 SHALL 停用。按 `Reopen Message…` SHALL 以草稿的內容打開同一種提交訊息視窗，對象是原本選取的提交；按 `OK` 時面板 SHALL 對當時的分支與 HEAD 重新做全部的檢查，SHALL NOT 沿用失敗那次的檢查結果。原本選取的提交已經不能操作、HEAD 分離或讀不到 HEAD 時，視窗 SHALL 照樣打開讓使用者取回文字或按 `Cancel` 丟掉草稿，按 `OK` SHALL 拒絕並說明原因、保留草稿。草稿 SHALL 只在重新打開後的操作完成、或在重新打開的視窗按 `Cancel` 時清掉；清掉時訊息區 SHALL NOT 再有 `Reopen Message…`，包括仍顯示著的失敗訊息上的那一個（失敗訊息本身 SHALL 保留）。

#### Scenario: HEAD 變了之後重新打開
- **WHEN** 視窗開著時在終端機做了一個新的提交，再按 `OK`
- **THEN** 面板說明 repo 狀態已改變並提供 `Reopen Message…`；按下後視窗打開，內容是剛才打的訊息；再按 `OK` 時訊息改好

#### Scenario: 重新打開後取消
- **WHEN** 按 `Reopen Message…` 之後在視窗按 `Cancel`
- **THEN** 歷史不變，訊息區不再提供 `Reopen Message…`

#### Scenario: 從失敗訊息直接重新打開後取消
- **WHEN** 改訊息失敗之後不關掉失敗訊息，直接按它上面的 `Reopen Message…`，再在視窗按 `Cancel`
- **THEN** 歷史不變，失敗訊息仍顯示原本的原因，但上面不再有 `Reopen Message…`

#### Scenario: 有操作進行中時重新打開
- **WHEN** 改訊息失敗之後在終端機開始一個停在衝突的 merge，再按 `Reopen Message…`
- **THEN** 視窗打開、內容是草稿；按 `OK` 時面板說明有操作進行中、沒有改動任何東西，草稿仍在

#### Scenario: 選取已經不成立
- **WHEN** 失敗之後在終端機把原本的提交改寫掉，再按 `Reopen Message…`
- **THEN** 視窗照樣打開、內容是草稿；按 `OK` 時面板說明提交不在目前分支裡，草稿仍在

#### Scenario: HEAD 分離時重新打開
- **WHEN** 失敗之後在終端機切到 HEAD 分離，再按 `Reopen Message…`
- **THEN** 視窗照樣打開、內容是草稿；按 `OK` 時面板說明 repo 狀態已改變，草稿仍在；按 `Cancel` 則草稿清掉

#### Scenario: 關掉失敗訊息
- **WHEN** 失敗之後把訊息區的失敗訊息關掉
- **THEN** 訊息區仍提供 `Reopen Message…`，這一列沒有關閉按鈕

#### Scenario: 兩個 repo
- **WHEN** repo X 與 repo Y 各有一次改訊息失敗
- **THEN** 兩邊的 `Reopen Message…` 各自打開自己打的訊息

#### Scenario: 切換很多 repo
- **WHEN** repo X 改訊息失敗之後，面板依次切到另外九個 repo，再切回 X
- **THEN** X 的訊息區仍提供 `Reopen Message…`，打開的是剛才打的訊息

### Requirement: 提交訊息視窗

`Edit Commit Message…` 與 `Squash Commits…` 的提交訊息視窗 SHALL 是不屬於 layout 的獨立視窗，在任何 layout 上都能開。視窗 SHALL 有標題（`Edit Commit Message` 或 `Squashed Commit Message`）、說明是哪個提交的一行（`Edit message for commit <短雜湊> by <作者>` 或 `Edit message for squashed commit`）、多行的訊息輸入、`Cancel` 與 `OK`。打開時焦點 SHALL 在訊息輸入、游標在開頭。`Enter` SHALL 換行，`Cmd+Enter` SHALL 等於 `OK`，`Esc` SHALL 等於 `Cancel`。訊息整理後是空的、或超過 256 KB 時，`OK` SHALL 停用（超過時 SHALL 說明）。只有標題列 SHALL 能拖動視窗；拖過之後 SHALL 在同一個位置打開。視窗 SHALL NOT 執行 git；按 `OK` 之後的檢查與改動 SHALL 由面板進行，結果 SHALL 顯示在面板。訊息經過 Herdr 的 shared 狀態傳給面板：面板接到後 SHALL 清掉，但清掉前 shared 狀態裡已經換成另一個視窗的訊息時 SHALL 保留那一份；沒有面板接走的訊息（例如面板在這之間重新載入）SHALL 在過期（20 秒）之後、由下一個執行中或啟動的面板清掉。Herdr 在清掉之前結束時，訊息會留在 shared 狀態裡直到下次有面板啟動。

#### Scenario: 多行訊息
- **WHEN** 在視窗裡打一行標題、按 `Enter` 兩次、再打一行內文，按 `Cmd+Enter`
- **THEN** 視窗關閉，提交的訊息是標題、空行、內文

#### Scenario: Esc
- **WHEN** 在視窗裡按 `Esc`
- **THEN** 視窗關閉，歷史不變

#### Scenario: 拖曳
- **WHEN** 拖標題列把視窗移到別處，關掉再打開
- **THEN** 視窗在拖過去的位置打開；拖輸入區與按鈕不會移動視窗

### Requirement: 復原改訊息與壓縮

`Edit Commit Message…` 與 `Squash Commits…` 完成時面板 SHALL 提供 `Undo`。`Undo` SHALL 只在目前分支仍指向改寫後的提交、沒有進行中的操作、而且最舊被改寫的提交還沒有在任何遠端的 `main` 或 `master` 分支裡時，把分支放回改寫之前的提交；工作目錄與索引 SHALL NOT 被改動，已暫存的修改 SHALL 保留。分支已經移動或有操作進行中時 SHALL NOT 改動任何東西，並 SHALL 說明不能復原。改寫後的提交已經推到遠端的 `main` 或 `master` 時 SHALL NOT 改動任何東西，並 SHALL 說明提交已經推到哪個受保護的分支。放回分支的指令沒有回報成功時，面板 SHALL 重新讀取分支：指向改寫之前的提交時當作已復原，指向改寫後的提交時說明沒有移動，指向其他提交或讀不到時說明無法確定並列出相關的提交，SHALL NOT 自動重試或回滾。

#### Scenario: 復原改訊息
- **WHEN** 把 B 的訊息改成 `B2` 之後馬上按 `Undo`
- **THEN** 歷史回到 A、B、C（原本的提交雜湊）

#### Scenario: 帶著已暫存的修改復原
- **WHEN** 壓縮之後把 `z.txt` 的修改 `git add` 了，再按 `Undo`
- **THEN** 歷史回到壓縮之前，`z.txt` 的已暫存內容還在

#### Scenario: 之後又有新的提交
- **WHEN** 改完訊息之後在終端機做了一個新的提交，再按 `Undo`
- **THEN** 歷史不變，面板說明 repo 已經改變、不能復原

#### Scenario: 已經推到遠端的 main
- **WHEN** 在 `main` 上改完訊息之後把 `main` 推到 `origin`，再按 `Undo`
- **THEN** 歷史不變，面板說明提交已經推到受保護的分支 `origin/main`、不能復原

