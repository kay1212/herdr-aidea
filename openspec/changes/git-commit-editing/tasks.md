## 1. 探針：修飾鍵與多行輸入（實機，其餘任務建在它的結果上）

- [x] 1.1 在 `gitview.js` 暫時加探針：清單外層容器的 `on_mouse_down("left")` 記下 `modifiers` 與時間，`on_item_click` 與 `on_item_secondary_click` 各記一筆，三者的先後與修飾鍵寫進狀態列；安裝前先問 Kay，在丟棄式 repo 上請 Kay 一般點、cmd-點、shift-點、cmd-shift-點、右鍵各幾次（design D1）
- [x] 1.2 依 1.1 的結果選定主案、備案 A 或備案 B（design D1）；都不行就停下來回報 Kay，這次只做 `Edit Commit Message…`（跳過第 2、3 組的多選部分、5.3 的多選部分、5.5 與 5.6 的多選部分；5.3 的單選部分照做，否則 `Edit Commit Message…` 沒有入口）
- [x] 1.3 暫時的 `messageview.js` 探針：`TextareaState` 在 `init` 建立、`focus()`、`set_selected_range({ start: 0, end: 0 })`，記下 `Enter`、`Shift+Enter`、`Cmd+Enter`、`Esc` 各自觸發的是 `submit`（帶哪些修飾鍵）、換行還是根節點的 `on_key_down`；以 200 KiB 的預設訊息開一次確認 props 傳得過去（design D8）
- [x] 1.4 拿掉探針，結果（事件順序、選定的做法、`Textarea` 的按鍵）寫進 `docs/internals.md`

## 2. 純邏輯（`mods/aidea/git.js`、`tests/git.test.mjs`、`tests/gitscript.test.mjs`）

- [x] 2.1 先寫測試：`pickClick`、`pickRetain`、`pickedOf`；`commitMenuState` 的 `reword` 與多選時前五項停用；`selectionShape`（以已載入的父提交同步算，不相鄰時 `oldest`／`newest` 是 `null`）、`parseParents`、`selectionMenuState`（D2 兩張表每一列與順序）；`parseCommitObject`、`rewriteBlock`（含作者行不是 UTF-8）；`cleanMessage`（只去空格、`\t`、`\r`）；`squashMessage`；`messageSweep`（含 `message: null`）與 `clearIfSame`（含接到答案後、清除前另一份答案寫入的交錯，過期清理對再讀的值重跑 `messageSweep`，接到的答案缺字串的 `token` 或數字的 `at` 時不清）；`withoutAction`（去掉 `reopen`、其餘不變、不改動傳入的物件）；`repoKeep`（含 `draft`；以 `dock.js` 的 `touch`／`pickEviction` 切換十個 repo，有草稿的不被淘汰，清掉後可以）；`rewriteMap`；`parseGitVersion` 與 `versionAtLeast`（`git version 2.50.1 (Apple Git-155)`、`2.39.5`、`2.40.0.windows.1`、讀不出）；UTF-8 位元組計數（與 `outputMayBeCut` 共用）；`dropArgs(hashes, oldest)` 與 `DROP_EDITOR`；完成訊息的主旨行（1、10、11 個）；`parseScript` 的 `with` 與 `message`（`null` 是 `{ message: null }`）；`scriptSnapshot` 的 `picked`、`question` 與傳入的 `notice`（design D1、D2、D3、D5、D6、D8、D9、D10、D11）
- [x] 2.2 實作，`node --test tests/git.test.mjs tests/gitscript.test.mjs` 全過

## 3. 流程（`mods/aidea/gitflow.js`、`tests/gitflow.test.mjs`）

- [x] 3.1 先寫測試（真實暫存 repo），照 design D10 的 `tests/gitflow.test.mjs` 清單逐項：`editChecks` 的每個 `reason`；`rewordCommit`（含移動前的再確認、`update-ref` 回報 -1 的三種情況、新 HEAD 等於原本的 HEAD 而回報 -1 時是 `failed`、`done` 的 `updateRef` 與 `uncertain` 的 `current`、`update-ref` 沒有回報成功而重讀出第三個值一律 `uncertain`（插入提交使比對交換被拒、真的執行後被移走並回報 1、`reference-transaction` hook 移到第三個提交後 `kill -TERM "$PPID"`）且 notes 與 hook 沒有跑、作者不是 UTF-8）；`squashCommits`（含預設訊息到 `cat-file` 的整條）；notes 與 `post-rewrite` hook（改訊息與壓縮：hook 收到 `rebase` 與逐字的對照表含之後重做的提交、`core.hooksPath`、沒有 hook、hook 失敗時分支已移動而 `hook` 帶失敗、`notes.rewriteRef` 有設與沒設、暫存檔都刪掉、linked worktree、`changed`／`failed` 時不跑、`git version 2.39.5` 加可執行的 hook 時拒絕、hook 的檢查回報 -1 或 127 時 `failed` 而什麼都沒動、回報 1 時照常；測試版的 `sh` 帶 `makeRun` 的隔離環境與身分變數）；`undoRewrite`（含推到受保護分支、不跑 hook、重讀出第三個值是 `uncertain`）；`editChecks` 的 `head: null` 是 `changed`；`cleanMessage` 對 `git stripspace`；丟提交（單選的既有案例全部保留，多選、各種使用者設定含帶 `exec` 的 `rebase.instructionFormat`、之後的提交變成空的、雜湊對不到、`rebase.updateRefs`、停在衝突時 `controls` 為真並能 `Continue`、`undoDrop` 的受保護分支檢查）（design D3、D4、D5、D6、D7）
- [x] 3.2 實作：`editChecks`（`dropChecks` 改成呼叫它）、讀設定與提交物件、`commit-tree` 加作者變數與 `-S`、逐一比對、移動前的再確認、`update-ref` 比對交換與沒有回報成功時只看重讀的值（先比原本的 HEAD 再比新 HEAD，`Undo` 先比 `newHead`；第三個值或讀不到是 `uncertain`，帶 `current`；`done` 帶 `updateRef`）、git 版本與 hook 的檢查（只有結束碼 1 算沒有 hook）、對照表的暫存檔、`done` 之後的 `git notes copy` 與 `git hook run`、`rewordCommit`／`squashCommits` 的請求帶 `token`（暫存檔名）、`io`（`isDir`、`sh`、`write`）、`base` 取 `parents[0]`、`rewordCommit`、`squashCommits`、`undoRewrite`、`Undo` 的受保護分支檢查（`undoDrop` 共用）；`attempt`／`applyChange`／`applyWithChangesSaved` 把 `req.env` 傳給執行函式；測試全過

## 4. 提交訊息視窗（`mods/aidea/messageview.js`、`mods/aidea/main.js`）

- [x] 4.1 視窗（`kind: "window"`，key `aidea-message`，600×420）：標題列（只有它能拖）、標籤、`Textarea`、`Cancel`／`OK`、空白與超過 256 KiB 時停用 `OK`、1.3 選定的按鍵、焦點與游標、關閉時 `release()`、答案寫進 `aidea.message`（`Cancel` 寫 `message: null`）；`main.js` 接上 `view: "message"`；`herdr-app check` 通過（design D8）

## 5. 面板（`mods/aidea/gitview.js`、`mods/aidea/gitactions.js`、`mods/aidea/gitscript.js`）

- [x] 5.1 多選：1.2 選定的修飾鍵做法、`clickCommit(repo, hash, cx, mods)` 經 `pickClick`、列的底色、詳情欄的 `<n> commits selected`、`loadLog` 從頭重讀時 `pickRetain`（design D1）
- [x] 5.2 右鍵：在選取裡保留、在選取外先改成只選那一列；`menuTarget` 帶 `hashes`；`queryAncestry` 接受雜湊陣列（四個指令、同一套快取與 `ancestryGen`）（design D1、D2）
- [x] 5.3 選單（design D2）：單選：`Edit Commit Message…` 的位置與停用原因，其餘項目不變；多選（1.2 降級時不做）：項目與順序、前五項停用、`Drop Commits` 與 `Squash Commits…` 的原因（`selectionShape` 由已載入的父提交同步算）
- [x] 5.4 `Edit Commit Message…`：第一個提交的確認（`rewordRoot`）、讀原訊息（`view.prepareSeq`／`view.preparing` 的序號規則）、開視窗、`takeAnswers` 讀 `aidea.message`、`afterRender` 裡再讀一次、`clearIfSame` 成立才清成 `null`、`init` 與 `tick` 對再讀的值重跑 `messageSweep` 才清掉沒人接的過期答案、`rewordFlow`（`io` 由 `gitactions.js` 提供 `sh` 與 `writeTextFile`）、各種結果的訊息（含 `uncertain` 的三個雜湊與 notes、hook 沒有執行那一行、notes 或 hook 失敗時的 `error` 完成訊息、git 版本與 hook 的拒絕）、`Undo`（含 `pushed`）（design D3、D4、D7、D8）
- [x] 5.5 `Squash Commits…`：讀各提交的訊息、`squashMessage`、開視窗、`squashFlow`、各種結果的訊息（同 5.4）、`Undo`（design D3、D5、D7）
- [x] 5.6 `Drop Commits`：確認視窗的單複數、`request.hashes`、`dropFlow` 用新的 `dropArgs` 與環境變數、`label`、狀態列的 `Dropping commit(s)`、`showDropped` 的標題與最多 10 行主旨、`Could not Drop Commits`、`Undo` 的資料帶 `base` 與受保護分支被擋時的訊息；單選的字串與行為不變（design D6、D7）
- [x] 5.7 git-script：`commit` 的 `with`、`menu: "commit"` 以選取為目標並等多選的查詢（答案不是 `undefined` 就算回來）、`message` 步驟、`confirm` 回答 `rewordRoot`、`message: null` 交給 `answerPending` 的是 `{ message: null }`、`idle` 看 `view.preparing`（含 `Reopen Message…` 讀 HEAD 的那一段）、快照的 `picked` 與 `question`、快照的 `notice` 由 `shownNotice(repo)` 傳入 `scriptSnapshot`（design D8、D9）
- [x] 5.8 草稿：完成以外的結果把原文存進 `repo.draft`（含 D4 第 0 步：`refusedWhileLocked` 的 `actions` 帶上按鈕）、失敗訊息的 `Reopen Message…`（`safe: true`）、`repo.notice` 是 `null` 時的 `Commit message not applied` 列（`closable: false`，`noticeButtons`、`renderNotice` 與 git-script 的快照經 `shownNotice(repo)`）、重新打開（與 D4 第 2 步共用 `view.prepareSeq`／`view.preparing`、`ask` 的規則、開窗條件只看 `view.busy` 而不用 `locked`，有操作進行中時照樣開窗、處理函式在 `repo.draft` 是 `null` 時不做事、讀目前的 HEAD，HEAD 分離或讀不到時以 `head: null` 照樣開窗、`pending.reopened`）、成功或重新打開的視窗 `Cancel` 時經 `clearDraft` 清掉，連同 `repo.notice` 上的 `Reopen Message…`（`withoutAction`）、`GitView.show` 的淘汰改用 `repoKeep`（有草稿的 repo 不淘汰）（design D4、D11）

## 6. 文件

- [x] 6.1 `docs/spec.md`：新條目（標〔未驗證〕）；改寫 GP-35、GP-111、GP-112、GP-129、GP-130、GP-131；KI-58 移掉多選、`Squash Commits…`、改提交訊息，補上這次不做的項目；新增已知問題（不能原樣複製的提交會被拒絕、移動分支前的再確認與 `update-ref` 之間的競態、`aidea.message` 在 Herdr 異常結束時可能留在 `shared.json`、修飾鍵的限制若用了備案 B；git 早於 2.40 而有 `post-rewrite` hook 時拒絕；`Undo` 不跑 hook、不動 notes；notes 或 hook 失敗時不回滾；草稿只在記憶體、面板重新載入就沒有了；移動分支的指令沒有回報成功而重讀出第三個提交時一律報無法確定，真正被比對拒絕的情況也是）；GP-131 的 `Undo` 加上受保護分支的檢查；SC-02 加 `"message"`、SC-05 加這三個操作、SC-06 加 `awk`、`mv`、`sh`
- [x] 6.2 `docs/internals.md`：新的小節（多選、用 git 物件改寫、丟提交的 sequence editor 與每個 `-c` 的理由、提交訊息視窗、實測的 git 行為）、12.12 的新步驟與快照欄位、12.28 的差異表、12.31 的 `Drop Commit`；`RECIPE.md`（`messageview.js`、`view: "message"`）；`README.md` 的 git 面板一節；`AGENTS.md` 的測試說明（有變才改）

## 7. 驗證

- [ ] 7.1 `node --test tests/*.test.mjs` 與 `bash tests/install.test.sh` 全綠；`herdr-app check ~/.config/herdr-app/mods/aidea`
- [x] 7.2 丟棄式 repo 上用 git-script 走主要路徑（安裝前先問 Kay）：多選的四種點法與快照的 `picked`；右鍵在選取裡外；改中間、HEAD、第一個提交的訊息與 `Undo`；壓縮的預設訊息（快照的 `question`）、完成與 `Undo`；不相鄰時 `Squash Commits…` 停用；`Drop Commits` 的確認、完成訊息、停在衝突時的 `Continue`、`Undo`；單選 `Drop Commit` 的既有腳本照舊通過；視窗開著時在終端機做新的提交再按 `OK`，訊息區有 `Reopen Message…`，按了之後快照的 `question.message` 是剛才打的訊息，再按 `OK` 完成、草稿清掉；再做一次失敗，不關失敗訊息直接按它上面的 `Reopen Message…`、送 `{ "message": null }`，快照的 `notice` 仍是失敗訊息而 `buttons` 沒有 `Reopen Message…`；有停在衝突的 merge 時按 `Reopen Message…` 照樣開窗；repo 放一個把參數與 stdin 寫進檔案的 `post-rewrite` hook、設 `notes.rewriteRef`，改訊息與壓縮後檢查 hook 的輸出與 note；結果寫回 `docs/spec.md`
- [x] 7.3 Kay 手動確認：cmd／shift 點擊、提交訊息視窗的打字、換行、`Cmd+Enter`、`Esc`、拖曳與記住位置、`OK` 的停用
- [x] 7.4 在 `pixel-hq` 的複製品上確認多選、選單與提交訊息視窗的位置與大小（複製品用完刪掉）；在 Herdr 預設的 `main` layout 上開一次提交訊息視窗（Kay 2026-12-16 決定免做這一輪：實機驗證就在 `pixel-hq` 本尊上做，這次沒有新增 layout 節點；`main` 上沒有實機看過，列在 `docs/spec.md` KI-73）
