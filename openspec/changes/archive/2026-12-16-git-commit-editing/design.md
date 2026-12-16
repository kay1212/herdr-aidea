## Context

agita 目前改寫歷史的操作只有 `Drop Commit`（git-discard-ops，`docs/spec.md` GP-111 至 GP-131）：一次一個提交，`git rebase --merge --no-autostash --onto <雜湊>^ <雜湊>`，被未提交的修改擋住時 `Show Files`／`Stash Changes and Retry`，乾淨完成時有 `Undo`（`undoDrop`：`git reset --keep <原本的 HEAD>`，有已暫存的修改時拒絕）。提交清單一次只能選一個（`repo.commit`），右鍵不改變選取。

這次會沿用的東西：

- **選單的查詢**：右鍵時 `queryAncestry` 問 git 三件事（`merge-base --is-ancestor`、`for-each-ref --contains … refs/remotes`、`rev-list --count --merges`），以 `<HEAD 雜湊>:<提交雜湊>` 為鍵快取在 `repo.ancestry`，失敗記在 `repo.ancestryMiss`，refs 變了以 `repo.ancestryGen` 作廢（git-discard-ops D1）。
- **問題與答案**：`ask` 記 `view.pending`（代號、repo、`at`）並開視窗；視窗以 `setShared` 回答；`GitView.takeAnswers` 在 `render` 與 `tick` 都讀，用 `answersDelete`（代號相符、20 秒內）比對，先清掉 `view.pending` 再交給 `answerPending`；`answerPending` 用 `afterRender`（先 `await cx.sleep(1)`）把流程移出 `render`（實機發現：在 render 裡開始的流程會讓面板一直鎖著）。新流程都在 `guarded(view, repo, cx, body, label)` 的 `try` 裡取鎖。
- **獨立視窗**：`resetview.js` 的做法：`kind: "window"`、一個 `key`、`frame: "none"`，標題列以下的內容 `on_mouse_down("left")` 取焦點後 `stop_propagation()`，所以只有標題列能拖；拖過之後 Herdr 依 key 記住位置（KI-57）。
- **起點檢查**：`freshStart(run, head, isDir)`（HEAD 身分相同、沒有進行中的操作、`refs/aidea/apply/` 沒有 `applying/`、`restoring/`）。
- **rebase 的提示列**：`rebaseProgress` 的 `controls` 只在「停住的步驟是 `pick`、後面排的都是 `pick` 或 `update-ref`」時為真，這時才有 `Continue`／`Skip`／`Abort`（KI-39）。
- Herdr 的 `exec` 只收參數陣列，沒有 stdin、沒有 env 選項；`gitRunner` 以 `env LC_ALL=C <變數…> git <參數…>` 執行，每次呼叫可以多帶變數（`opts.env`）。跑 mod 的引擎沒有 `TextEncoder`。

JetBrains 的行為由 intellij-community 原始碼核對（2026-12-15，`plugins/git4idea`：`GitCommitEditingActionBase`、`GitSingleCommitEditingAction`、`GitMultipleCommitEditingAction`、`GitSquashLogAction`、`GitSquashedCommitsMessage`、`GitRewordAction`、`GitRewordService`、`GitInMemoryRewordOperation`、`GitInMemoryCommitEditingOperation`、`GitDropLogAction`、`GitCommitEditingOperationResult`、`GitNewCommitMessageActionDialog`；字串在 `GitBundle.properties`）。沒有查官方說明頁。研究筆記不進 repo。

本文件標「實測」的 git 行為都在系統暫存目錄的拋棄式 repo 上跑過，git 2.50.1（Apple Git-155），macOS（`getconf ARG_MAX` 為 1048576）。

## Goals / Non-Goals

**Goals:**

- 提交清單可以多選，不改變一般點擊、詳情欄、檔案 diff、既有 git-script 步驟與鍵盤的行為。
- `Edit Commit Message…`、`Squash Commits…`（相鄰）、多個提交的 `Drop Commits`，用詞與 JetBrains 相同。
- 改訊息與壓縮不碰工作目錄與索引：未提交的修改（含只存在索引裡的版本）原封不動，不需要 `Stash Changes and Retry`，也不會停在衝突。
- 不確定就不動：分支只在新的提交鏈完整建好、逐一比對無誤、再確認一次起點之後，用比對交換（compare-and-swap）一次移過去；建鏈途中任何失敗，分支、工作目錄、索引都不變。最後移動分支的指令結果不明時，重讀分支，照它實際指向的位置說明（D3）。每個會改歷史的操作都有 UI 說得出來的回頭路（`Undo`，或丟提交時的 reflog 與既有說明）。
- 新的判斷放進 `git.js`（純函式），會動 repo 的流程放進 `gitflow.js`（真 repo 測試），先寫測試。

**Non-Goals:**

- `Interactively Rebase from Here…`（要表格式的對話框、重排與每列的動作選單）、`Fixup`／`Squash Into`、不相鄰提交的壓縮、改完訊息後的 `Edit again`。
- 改 HEAD 以外的合併提交的訊息（JetBrains 也不行）；HEAD 分離時的這三個操作。
- 多選時的 `Cherry-Pick`、`Revert Commit`（JetBrains 支援，另一批）。
- 提交訊息的歷史（JetBrains 的 `VcsConfiguration` 會記）；失敗時留下的草稿跨面板重新載入保留（D11 只放在記憶體）。
- git 早於 2.40 時跑 `post-rewrite` hook：這種情況下 repo 有生效的 hook 就拒絕（D3）。
- 新的 layout 節點或快捷鍵：這次沒有需要 layout 節點的東西；提交訊息視窗與 `Git Reset` 視窗一樣是獨立視窗，任何 layout 都能開，`aidea: Add to This Layout`、`RECIPE.md` 的節點、`setup.js` 都不變。

## Decisions

### D0 與 JetBrains 的差異

| JetBrains | 這裡 | 原因 |
| --- | --- | --- |
| `Squash Commits…` 接受不相鄰的選取：把後面被選的提交搬到最舊那個後面再併（會重排歷史，可能衝突） | 只接受在目前分支第一父提交鏈上相鄰的選取；不相鄰時停用並說明 | Kay 2026-12-15 決定；相鄰的壓縮最後的樹不變，不會衝突、不碰工作目錄 |
| 先在記憶體裡用 git 物件做，做不到（衝突、不支援的情況）就改跑真的 `git rebase -i` | 改訊息與壓縮只用 git 物件；做不到就拒絕並說明，不改跑 rebase | 改跑 rebase 會碰工作目錄、可能停在 `reword`／`squash` 步驟，面板的提示列不支援（KI-39） |
| 樹會變的操作（丟提交）用 `GitPreservingProcess` 自動收起未提交的修改再放回 | 被擋住時照舊問 `Show Files`／`Stash Changes and Retry` | 沿用 git-discard-ops 的決定：不在使用者沒選的情況下暫存修改 |
| `Undo` 一律 `git reset --keep <原本的 HEAD>`（條件：HEAD 仍是改寫後的提交、最舊被改寫的提交沒有進受保護的遠端分支） | 條件相同（三個操作都查受保護分支，D7），但只在按下 `Undo` 時查，JetBrains 在 repo 每次變動時重查並讓 `Undo` 消失；改訊息與壓縮的 `Undo` 用 `git update-ref <分支> <原本的 HEAD> <改寫後的 HEAD>`（比對交換）；丟提交照舊 `reset --keep` 加「有已暫存的修改就拒絕」 | 改訊息與壓縮前後的樹相同，不需要碰索引；實測 `reset --keep` 即使樹相同也會把只存在索引裡的版本丟掉 |
| 在記憶體裡做的改寫會跑 `git notes copy --for-rewrite=rebase` 與 `post-rewrite` hook | 照做：分支移動成功之後先複製 notes、再跑 `post-rewrite` hook（參數 `rebase`），順序與 `git rebase` 相同；git 早於 2.40 而 repo 有生效的 `post-rewrite` hook 時，動手前就拒絕 | Kay 2026-12-15 決定。`exec` 沒有 stdin，「舊 新」的對照寫成 git 資料夾裡的暫存檔：hook 由 `git hook run --to-stdin`（2.40 起才有）讀，notes 由 `sh` 把檔案導進 stdin（D3）。丟提交走 git 的 rebase，由 git 自己處理 |
| `Edit Commit Message…`：rebase 進行中而選的是 HEAD 時可用；`Drop`／`Squash` 在 merge、cherry-pick、revert 進行中也可用 | 有任何操作進行中都停用 | 與面板其他操作一致；進行中的狀態由面板的提示列處理 |
| HEAD 分離時三個操作都可用 | 都停用 | 沿用 `Drop Commit` 的決定（git-discard-ops D0）；改寫後舊的提交只剩 reflog，而 `Undo` 與完成訊息都以分支為準 |
| 多選時詳情欄的內容（沒有讀 `VcsLogDetailsPanel`，未查證） | 顯示最後點的那個提交，上方加一行 `<n> commits selected` | 詳情欄與檔案 diff 都以一個提交為單位；合併的變更清單另做 |
| 多選時 `Cherry-Pick`、`Revert Commit` 可用 | 停用，原因 `Select a single commit` | 這兩個的多選另一批做 |
| 對話框是非 modal，`OK` 前在對話框裡驗證 HEAD 沒變、沒推到受保護分支；不通過時對話框不關，打好的訊息還在 | 視窗只收訊息；按 `OK` 之後面板在 `gitflow.js` 裡檢查，不通過時訊息區說明，視窗已關；打好的訊息留成草稿，訊息區的 `Reopen Message…` 帶著它重新開窗（D11） | 視窗不執行 git（沿用 `Git Reset` 視窗的分工）；草稿是 Kay 2026-12-15 的決定，讓訊息像 JetBrains 一樣不會因為失敗而不見 |
| 改完訊息的通知若改的是 HEAD 還有 `Edit again` | 只有 `Undo` | Kay 2026-12-15 列為不做 |
| 對話框關閉時把改過的訊息存進提交訊息歷史；改完後把相同內容的 changelist 註解換掉 | 都不做 | 面板沒有提交訊息歷史與 changelist |
| 丟提交的確認按鈕是 `OK`／`Cancel`，可勾「不再詢問」，內文的分支名稱是粗體 | `Drop`／`Cancel`，每次都問，純文字（既有） | 沿用既有的確認視窗（git-discard-ops D0） |
| 失敗標題 `Could not Drop Commits`（不分單複數） | 多選用 `Could not Drop Commits`；單選維持既有的 `Could not Drop Commit` | 單選的字串不改，避免既有行為變動 |
| `rebase.updateRefs` 開著時：記憶體路徑只移動目前分支 | 丟提交的 rebase 一律帶 `--no-update-refs`（單選也是） | `Undo` 只放回目前分支；其他分支被一起移動就沒有回頭路 |
| 確認 `OK` 的快捷鍵：提交訊息編輯器的慣例（原始碼沒有查到綁定） | `Cmd+Enter` 等於 `OK`，`Enter` 換行，`Esc` 等於 `Cancel` | 多行輸入裡 `Enter` 必須是換行 |

### D1 多選

**選取的狀態**（`repo`，只在記憶體，與 `repo.commit` 一樣不寫進 localStorage）：

- `repo.commit`：焦點提交（最後點的那一個），詳情欄與檔案 diff 照舊只看它。
- `repo.picked`：選取的雜湊，依點擊的先後排列；一般點擊後是 `[雜湊]`。不變式：`picked` 是空的，或 `repo.commit` 在其中而且是最後一個。
- `repo.anchor`：shift 範圍的起點。

規則由 `git.js` 的純函式 `pickClick({ picked, anchor }, hash, mods, order)` 決定（`order` 是 `repo.log.commits` 的雜湊順序），回傳新的 `{ picked, anchor, focus }`：

| 點法 | 結果 |
| --- | --- |
| 一般點擊（含 alt、ctrl） | `picked = [hash]`，`anchor = hash`，焦點 `hash`（與現在相同） |
| cmd-點（`platform`） | `hash` 在選取裡就移出，不在就加到最後；`anchor = hash`。移出後焦點是剩下的最後一個；全部移出時焦點是 `null`，詳情欄回到 `Select a commit` |
| shift-點 | `picked` 換成 `anchor` 到 `hash` 之間（含兩端，依 `order`）的所有列，`hash` 排最後；`anchor` 不變；焦點 `hash`。`anchor` 不在 `order` 裡（清單重讀過）時等於一般點擊 |
| cmd-shift-點 | 同上，但範圍加進原本的選取（已有的不重複） |

焦點變了才呼叫既有的 `selectCommit`（讀詳情、清掉 `repo.file`），所以一般點擊的行為與現在完全相同。清單從頭重讀（`loadLog(…, true)`：切換選取的分支、操作完成後的重新整理）時，`git.js` 的 `pickRetain(state, order)` 只留仍在清單裡的雜湊；焦點不在了就照既有的 `repo.commit` 處理，`picked` 跟著清成空的。

`pickedOf(repo)`（`git.js`）：`picked` 是空的而 `repo.commit` 有值時當作 `[repo.commit]`，其餘照 `picked`；選單、git-script、列的底色都經過它，不直接讀 `picked`。

**修飾鍵怎麼拿到**：gpui-kit 虛擬清單的 `on_item_click` 只給 `(key, cx)`，沒有修飾鍵（`gpui-kit.d.ts` 約第 895 行），列裡不能註冊 handler。做法：在清單外層的容器加 `on_mouse_down("left", (e, cx) => …)`，記下 `e.modifiers` 與 `e.click_count`；`on_item_click` 讀剛記下的修飾鍵。記下的值只給下一次 `on_item_click` 用一次，用完清掉。`pickClick` 收的修飾鍵是 `{ platform, shift }`。

實機探針（2026-12-16，`pixel-hq`）確認：

- 外層的 `on_mouse_down` 對清單列上的按下會觸發，而且在 `on_item_click` 之前約 100 ms，順序固定是按下、再是 `on_item_click`。cmd-點、shift-點、cmd-shift-點之後 `on_item_click` 都照常到，沒有被清單或 Herdr 攔走。
- 使用者可能在 `on_item_click` 之前就放開修飾鍵，所以修飾鍵一律取按下那一刻的，不取 `on_item_click` 當下的。
- 右鍵的 `on_item_secondary_click` 每次都到，帶 `hash` 與事件，不觸發左鍵的按下與 `on_item_click`。
- 根節點的 `on_modifiers_changed` 也收得到修飾鍵，但用不到。

**清單畫面**：`commitRow` 的底色改成「在 `pickedOf(repo)` 裡」用 `t.selected`；焦點那一列不另外標（JetBrains 也只標選取）。滑過的 hover 底色照舊只給沒選的列。

**詳情欄**：照舊顯示焦點提交。`pickedOf(repo)` 有兩個以上時，詳情欄最上面多一行 `<n> commits selected`（`t.dim`）。焦點被 cmd-點移出、沒有剩下時顯示 `Select a commit`。

**右鍵**：`on_item_secondary_click` 收到的列在 `pickedOf(repo)` 裡：選取不變，`menuTarget = { kind: "commit", hash: 那一列, hashes: pickedOf(repo) 依 order 排序 }`。不在選取裡：先照一般點擊改成只選那一列（焦點跟著換、詳情欄跟著讀），`hashes = [那一列]`。這是現在行為的改變：原本右鍵不改選取（proposal 已列）。JetBrains 的表格右鍵在選取外時也是改選那一列（Swing 表格的一般行為，原始碼沒有查；Open Questions）。

**鍵盤**：清單現在沒有方向鍵選取，只有 Esc 關選單；不變。不加 cmd-A。

### D2 選單

提交選單的順序（JetBrains 在 `Revert` 之後是 `Edit Commit Message…`、…、`Drop Commits`、`Squash Commits…`）：

1. `Reset Current Branch to Here…`
2. `Checkout Revision`
3. `New Branch from <短雜湊>…`
4. `Cherry-Pick`
5. `Revert Commit`
6. `Edit Commit Message…`（只在選一個時出現）
7. `Drop Commit`（一個）／`Drop Commits`（兩個以上）
8. `Squash Commits…`（只在選兩個以上時出現）

選兩個以上時 1 至 5 停用，原因 `Select a single commit`。單選時 1 至 5 與 `Drop Commit` 的狀態、原因、字串都與現在相同（`commitMenuState` 的既有欄位不動）。

**`Edit Commit Message…` 停用的原因**（`commitMenuState` 多收 `many`，多回傳 `reword`，並把 `revision`、`newBranch` 與多選時前五項停用的判斷放進來（可單元測試）；依序取第一個成立的；查詢用既有的單一提交答案，不多跑指令）：

| 條件 | 原因 |
| --- | --- |
| 合併提交而且不是 HEAD | `Selected commit has <n> parents` |
| 面板在執行別的操作／有操作進行中 | 既有兩句 |
| HEAD 分離 | `Editing a commit message needs a checked-out branch` |
| 查詢還沒回來 | `Checking whether the commit can be edited` |
| 查詢失敗 | `Could not check the commit` |
| 不在 HEAD 的歷史裡 | `The commit is not in the current branch` |
| 在受保護的遠端分支裡 | `The commit is already pushed to protected branch '<名稱>'` |
| 它之後到 HEAD 之間有合併提交 | `There are merge commits after this commit` |

HEAD 是合併提交時可以改訊息（JetBrains `checkNotMergeCommit` 的 override，註解 `allow amending merge commit`）：它之後沒有提交，只換訊息、父提交照原樣，做法與其他提交相同（D3）。第一個提交（沒有父提交）可以改：照 JetBrains 先問 `Editing Initial Commit`／`Are you sure you want to edit the initial commit?`，按鈕 `Continue`／`Cancel`（既有的確認視窗），`Continue` 之後才開提交訊息視窗。

**選取的形狀**（`git.js` 的純函式 `selectionShape(commits, picked)`，`commits` 是 `{ hash, parents }` 的陣列）：選單直接用 `repo.log.commits` 已載入的父提交（`LOG_FORMAT` 有 `%P`；選取經過 `pickRetain`，都在已載入的清單裡），同步算出，不等查詢；與單選的 `commitMenuState` 直接看 `commit.parents` 相同。回傳 `{ merges, roots, adjacent, newest, oldest }`（`merges`、`roots` 是 `{ hash, parents }` 的陣列）：`adjacent` 為真的條件是每個選取恰好一個父提交、父提交彼此不同、恰好一個選取的父提交不在選取裡（那個選取就是最舊的），這樣選取構成一條從最新到最舊的單線；`newest`、`oldest` 只在 `adjacent` 為真時有值，否則是 `null`。不相鄰時的最舊提交取自下面第 2 步。`editChecks` 動手前向 git 重查父提交（`git rev-list --no-walk --parents <S…>`，由 `git.js` 的 `parseParents` 轉成同樣的陣列），再交給同一個 `selectionShape`。

**多選的查詢**（`queryAncestry` 擴充成接受雜湊陣列；鍵是 `<HEAD 雜湊>:<依清單順序以逗號連接的雜湊>`，快取、失敗不快取、`ancestryGen` 的規則照舊）。最多四個指令，與選了幾個無關；前面的已經能決定結果就不跑後面的：

1. `git rev-list --count <S…> ^<HEAD 雜湊>`：不是 0 就有選取不在 HEAD 的歷史裡，到此為止。
2. `git merge-base --octopus <S…>`：選取都在同一條線上時，結果就是最舊的那個（實測：同一條線上的三個提交回傳最舊的；一個在分岔出去的分支上時回傳分岔點，不在選取裡）。結果不在選取裡：選取不在同一條線上，到此為止（動手前的 `editChecks` 也是先擋這一種，才看受保護分支）。
3. `git for-each-ref --format=%(refname:lstrip=2) --contains <最舊> refs/remotes`：最舊的不在受保護分支，比它新的就都不在。受保護分支的名稱在面板的查詢裡用已讀到的遠端清單（`repo.remotes`）比對；動手前的 `editChecks` 自己跑 `git remote` 再比一次。
4. `git rev-list --count --merges <最舊>..<HEAD 雜湊>`（與第 3 個同時跑）。

答案是 `{ ancestor, sameLine, oldest, protectedBy, mergesAfter }`；任何一個指令失敗是 `{ failed: true, … }`。

`selectionMenuState(shape, answer, { blocked, inProgress, head })` 回傳 `{ drop, squash }`，原因依序（前兩列來自同步算出的 `shape`，查詢還沒回來也能顯示）：

| 條件 | `Drop Commits` | `Squash Commits…` |
| --- | --- | --- |
| 有合併提交 | `Selected commit has <n> parents`（第一個合併提交的父提交數） | 同左 |
| 有第一個提交 | `The initial commit cannot be dropped here`（既有） | `Commit <短雜湊> has 0 parents` |
| 面板在執行別的操作／有操作進行中 | 既有兩句 | 同左 |
| HEAD 分離 | `Dropping needs a checked-out branch`（既有） | `Squashing needs a checked-out branch` |
| 查詢還沒回來 | `Checking whether the commits can be edited` | 同左 |
| 查詢失敗 | `Could not check the commits` | 同左 |
| 有選取不在 HEAD 的歷史裡 | `The commit is not in the current branch` | 同左 |
| 最舊的在受保護的遠端分支裡 | `The commit is already pushed to protected branch '<名稱>'` | 同左 |
| 不在同一條線上，或最舊的之後到 HEAD 有合併提交 | `There are merge commits after this commit` | 同左 |
| 不相鄰 | — | `Only adjacent commits can be squashed here` |

`Commit <短雜湊> has 0 parents` 是 JetBrains `rebase.log.multiple.commit.editing.action.specific.commit.root.or.merge` 的原文（JetBrains 對包含第一個提交的多選在點下去時才報這句；這裡選單上就停用，與 git-discard-ops 「不讓使用者按了才知道」相同）。

### D3 用 git 物件改寫提交鏈（`gitflow.js`，改訊息與壓縮共用）

做法等同 JetBrains 的記憶體路徑：新的提交 = 同樣的樹、父提交、作者，換掉的只有訊息（或壓縮的範圍）；它之後第一父提交鏈上的每個提交用同樣的樹、作者、訊息，接到新的父提交上重做一次；最後才移動分支。工作目錄與索引從頭到尾不碰。

**讀提交**：`git cat-file commit <雜湊>`，原始的物件內容（不經過 mailmap、不重新編碼）。`git.js` 的純函式 `parseCommitObject(text)` 回傳 `{ tree, parents, author: { name, email, when }, authorLine, headers, message }`：標頭到第一個空行為止，以空白開頭的行是上一個標頭的延續（`gpgsig` 是多行的），`message` 是空行之後的全部原文。

**拒絕的情況**（`git.js` 的 `rewriteBlock(parsed, hash)`，回傳原因或 `null`；任何一個提交不通過，整個操作不做；回到呼叫端是 `{ outcome: "refused", reason: "blocked", text }`，D4）：

- 標頭除了 `tree`、`parent`、`author`、`committer`、`gpgsig`、`gpgsig-sha256` 之外還有別的（`encoding`、`mergetag` 等）：`Commit <短雜湊> has headers this panel cannot copy (<名稱>).`。`encoding` 表示訊息不是 UTF-8，經過 `exec` 的字串會走樣；`mergetag` 重做時會不見。
- 訊息含 `\0` 或 U+FFFD（`exec` 把非 UTF-8 的位元組解成 U+FFFD，原文已經救不回來）：`The message of commit <短雜湊> is not UTF-8 text.`。
- `author` 那一行含 `\0` 或 U+FFFD：`The author of commit <短雜湊> is not UTF-8 text.`。下面的逐一比對比的是解碼後的字串，擋不住這種情況：實測作者名稱是 Latin-1 的 `Andr\xe9`、訊息是 UTF-8 的提交，解碼後的名稱以 `GIT_AUTHOR_NAME` 交給 `commit-tree`，寫出的是 `Andr\xef\xbf\xbd`，新舊 `author` 行解碼後相同、原始位元組不同。
- 訊息不是以換行結尾：`The message of commit <短雜湊> does not end with a newline.`（實測 `commit-tree -m` 只在結尾沒有換行時補一個，其餘逐字保留，含 `\r\n` 與行中的 `\r`，所以以換行結尾的訊息都能原樣重做；git 自己做的提交都以換行結尾）。
- 訊息超過 256 KiB（UTF-8 位元組數，用字串方法逐字算，與 `outputMayBeCut` 共用計數函式）：`The message of commit <短雜湊> is longer than 256 KB.`。

原有的簽章（`gpgsig`）在重做時不保留，與 `git rebase` 相同；要簽章時照下面的 `commit.gpgSign` 重新簽。

**組新的提交**：`git commit-tree <樹> [-p <父>]… -m <訊息> [-S]`，作者以變數 `GIT_AUTHOR_NAME`、`GIT_AUTHOR_EMAIL`、`GIT_AUTHOR_DATE=@<秒數> <時區>` 傳入（`gitRunner` 的 `opts.env`）。提交者照 git 的設定、時間是現在，與 `git rebase` 相同。訊息走參數，不寫暫存檔：`exec` 沒有 stdin。實測：`env git commit-tree -m <900 KiB 的訊息>` 成功、逐字相同，1100 KiB 時 `E2BIG`；上限訂在 256 KiB，留給環境變數與其他參數。

**逐一比對**：每做出一個新的提交，就 `cat-file commit` 讀回來，與預期比對：樹、父提交、`author` 那一行（逐字）、訊息（逐字）。任何一項不同就停：`A rewritten commit did not come out as expected. Nothing was changed.`，下一行是 `Commit <短雜湊>`（那個提交），再接指令與原文。實測 git 會修掉名字前後的特殊字元（`GIT_AUTHOR_NAME=" Ann"` 寫出來是 `Ann`），原始物件裡帶這種名字的提交靠這一步擋下來，不會被默默改掉作者。做到一半停下時，已經做出來的提交只是沒有 ref 指到的物件，之後由 git 的 gc 收掉；分支沒有動。

**移動分支**：全部做完、確認新 HEAD 的樹與原本 HEAD 的樹相同（`rev-parse <新>^{tree}` 對 `<舊>^{tree}`）之後，先再確認一次起點：HEAD 仍指著 `branch`、雜湊仍是原本的 HEAD、`freshStart` 通過（不符 `changed`，讀取失敗 `failed`）；緊接著 `git update-ref -m "<reflog 訊息>" refs/heads/<分支> <新 HEAD> <原本的 HEAD>`。實測：第三個參數（舊值）不符時 git 拒絕並說出現在的值，分支不動（面板看到的是重讀出第三個值，照下表報 `uncertain`）；成功時 HEAD 的 reflog 也記一筆（HEAD 指著這個分支）。

`update-ref` 只比對它要改的那個 ref 的雜湊，不管 HEAD 現在指著哪個分支、有沒有操作進行中。實測：`main` 在 B 時 `git switch -c other`（`other` 也在 B），`update-ref refs/heads/main <B2> <B>` 結束碼 0，`main` 被移到 B2、目前分支是 `other`；`main` 上開始合併（`MERGE_HEAD` 存在、`main` 沒動）之後 `update-ref` 同樣成功。所以要靠上面那次再確認；它與 `update-ref` 之間仍有一小段時間，這段時間裡在終端機切換分支或開始 rebase、merge，面板擋不住（Risks）。保證縮成：面板讀到之後才有人在這個分支上提交或移動它，改寫一定失敗而不是蓋掉新的提交。`exec` 沒有 stdin，不能用 `update-ref --stdin` 的 `verify`；換成更新 `HEAD` 也不行（另一個分支剛好在同一個提交時會改到它）。

`update-ref` 的結果不明：實測 `reference-transaction` hook 在 `committed` 階段停住時，呼叫端在逾時後中止 git（結束碼 142），分支已經是新的雜湊。結束碼是數字也不代表沒有生效：審查實測（t2n）`reference-transaction` hook 在 `committed` 階段把分支再移到第三個提交、然後以 `SIGTERM` 結束 `update-ref`，呼叫端拿到非 0 的結束狀態，重讀是第三個提交，reflog 先有 `agita: …` 再有移到第三個提交的那一筆，也就是比對交換其實成功了。所以 `update-ref` 結束碼是 0 才直接算完成；其餘（任何非 0、-1）一律先重讀 `git rev-parse --verify --quiet refs/heads/<分支>`，只看重讀的值，不看結束碼：

| `update-ref` | 重讀的結果 | 判斷 |
| --- | --- | --- |
| 結束碼 0 | 不重讀 | `done` |
| 不是 0（含 -1） | 原本的 HEAD | 沒有移動：`failed`，附 git 的原文 |
| 不是 0（含 -1） | 新 HEAD | `done`（照完成顯示，有 `Undo`），訊息區附 git 的原文（`updateRef`，D4） |
| 不是 0（含 -1） | 第三個值 | `uncertain` |
| 不是 0（含 -1） | 重讀失敗 | `uncertain` |

重讀的值照表格的順序比對，先比原本的 HEAD 再比新 HEAD。新 HEAD 可能等於原本的 HEAD：只改 HEAD、訊息整理後與原本相同、提交者與時間（秒）也相同時，`commit-tree` 寫出同一個雜湊。這時 `update-ref` 沒有回報成功就算 `failed`（分支本來就在那裡，草稿留著），不會當成 `done` 給一個沒有作用的 `Undo`。

第三個值可能是比對交換被拒絕（再確認之後有人移動了分支），也可能是改寫已經生效、之後才被別的東西移走；面板分不出來，所以不報 `changed`，一律 `uncertain`。`uncertain` 不重試、不回滾、不複製 notes、不跑 hook，訊息區第一行 `Could not confirm that <分支> was moved. It was at <原本的短雜湊>; the rewritten history ends at <改寫後的短雜湊>; it now points to <現在的短雜湊>.`（重讀失敗時最後一句是 `its current position could not be read.`），第二行 `Notes were not copied and the post-rewrite hook was not run.`，再附 `update-ref` 的指令與原文；重讀失敗時重讀的指令與原文放在獨立的欄位 `rereadFailed`（沒有失敗時是 `null`），也附在後面。這樣 `changed` 只來自 `editChecks` 與移動前的再確認，不來自 `update-ref`。

reflog 訊息是 `agita: Edit Commit Message`、`agita: Squash Commits`（JetBrains 是 `<操作> by <產品> Git plugin`）。

**改寫之後：notes 與 `post-rewrite` hook**（Kay 2026-12-15 決定；只對改訊息與壓縮，丟提交走 `git rebase`，由 git 自己處理）。照 `git rebase` 的順序：分支移動成功之後，先複製 notes，再跑 `post-rewrite` hook。

- **對照表**：`git.js` 的純函式 `rewriteMap(replaced, replacement, chain)` 組出一行一個 `<舊> <新>` 的文字，內容與 `git rebase` 交給兩者的相同：改訊息是目標 → 新的提交；壓縮是每個被壓縮的提交（由舊到新）都 → 壓縮後的提交；接著 `chain` 的每個提交舊 → 新，由舊到新。
- **暫存檔**：`exec` 沒有 stdin，對照表寫成檔案。提交鏈建好、逐一比對與樹都通過之後、移動前的再確認之前，以 `git rev-parse --absolute-git-dir` 找到 git 資料夾（linked worktree 時是它自己的那一個；要絕對路徑給 `writeTextFile`），經 mod 的 `writeTextFile` 寫 `<git 資料夾>/aidea-rewritten-<token>`（`token` 是 `view.pending` 的代號，由 `rewriteFlow` 放進請求傳下來，D4、D5）。寫不了就 `failed`：`Could not write the list of rewritten commits: <原因>`，分支還沒動，不必善後。之後不論結果都在流程結束前刪掉（`rm -f --`）；刪不掉不影響結果（Risks）。
- **notes**：`sh -c 'exec git notes copy --for-rewrite=rebase --stdin < "$1"' sh <檔案>`。`git notes copy --stdin` 只從 stdin 讀，所以經 `sh` 把檔案導進去；`exec` 讓 git 直接接手 shell 的行程。git 自己照 `notes.rewriteRef`、`notes.rewrite.rebase`、`notes.rewriteMode`、`GIT_NOTES_REWRITE_REF` 決定要不要複製、複製到哪，面板一律執行，不解析這些設定。實測：`notes.rewriteRef=refs/notes/commits` 時新的提交帶著舊提交的 note；沒設定時什麼都不做、結束碼 0。不看 git 版本：`--for-rewrite` 與 `--stdin` 是 git 1.7 系列就有的選項，`sh -c` 與導向是 POSIX sh 的功能，與 git 版本無關（這一點沒有在舊版 git 上實測）。
- **hook**：`git hook run --ignore-missing --to-stdin=<檔案> post-rewrite -- rebase`（經 `gitRunner`，不經過 shell）。實測：hook 收到參數 `rebase`，stdin 是對照表；照 `core.hooksPath` 找 hook；沒有 hook 時，不帶 `--ignore-missing` 是結束碼 1、`cannot find a hook named post-rewrite`，帶了是 0。與其他 git 指令同一個逾時（`OP_TIMEOUT`），跑太久會被中止，當作失敗（hook 可能已經做了一部分）。
- **版本**：`--to-stdin` 從 git 2.40.0 才有（對 git 原始碼的 `builtin/hook.c` 逐個 tag 查：v2.36 至 v2.39 沒有，v2.40 起有；`git hook run` 本身從 2.36 起）。早於 2.40（含讀不出版本號）時，在「設定」那一步（動任何東西之前）查 hook：`git rev-parse --git-path hooks/post-rewrite`（照 `core.hooksPath` 與 linked worktree 算出路徑；相對路徑以 repo 根目錄為準，`sh` 在同一個目錄執行），再 `sh -c 'test -f "$1" && test -x "$1"' sh <路徑>`（git 只跑可執行的檔案）。判斷失敗封閉，與 `isDir` 區分 0、1、其他的做法相同：結束碼 0（可執行的檔案，hook 會生效）就拒絕：`This repository has a post-rewrite hook; running it here needs git 2.40 or later (found <版本>).`（`<版本>` 是 `git version` 的原文去掉 `git version `），什麼都不動；只有結束碼 1（不存在或不可執行）才照常，notes 照樣複製，hook 那一步略過；其他結束碼（-1 的逾時或啟動失敗、127 等）與 `rev-parse --git-path` 失敗都是讀取失敗：`failed`，附指令與原文，什麼都不動。
- **只在 `done` 時跑**：`update-ref` 結果不明而重讀是新 HEAD 也算 `done`，照跑；`changed`、`failed`、`uncertain` 不跑（分支沒動，或不知道動了沒有）。
- **失敗**：兩者都在分支移動之後才跑，任何一個失敗（結束碼不是 0、逾時）都不回滾，與 git 不看 `post-rewrite` 的結束碼相同；notes 失敗時 hook 照樣跑。`done` 多帶 `notes`、`hook` 兩個欄位（`null`，或失敗的指令與原文），D4、D5 的完成訊息照它說明，`Undo` 照樣有。
- **`Undo` 不跑 hook、不動 notes**：`undoRewrite` 只用 `update-ref` 把分支放回去，與 `git reset` 相同（`reset` 不跑 `post-rewrite`；JetBrains 的 `Undo` 也是 reset）。已經複製到改寫後提交上的 notes 留著（Risks）。

**執行環境**：`rewordCommit`、`squashCommits` 的第三個參數從 `isDir` 改成 `io = { isDir, sh, write }`。`sh(args)` 由 `gitactions.js` 以 `exec("env", ["LC_ALL=C", "sh", ...args], { cwd: <repo 根目錄> })` 提供，與 `gitRunner` 同一個工作目錄、同樣不丟例外（啟動失敗或逾時是結束碼 -1）；`write` 是 `writeTextFile`。`gitflow.js` 照舊不匯入 Herdr，測試傳入 node 版的 `sh` 與 `write`。測試版的 `sh` 帶與 `makeRun` 相同的隔離環境（`tests/gitflow.test.mjs` 的 `ENV`：`GIT_CONFIG_GLOBAL=/dev/null`、`GIT_CONFIG_NOSYSTEM=1`、`LC_ALL=C`、`GIT_TERMINAL_PROMPT=0`、`EDITOR=false`、`VISUAL=false`，並去掉 `GIT_DIR`、`GIT_WORK_TREE`、`GIT_INDEX_FILE`、`GIT_EDITOR`、`GIT_SEQUENCE_EDITOR`），`sh` 裡的 `git notes copy` 不會讀到開發者的 `~/.gitconfig`；`makeRun` 的身分是 `-c user.name=t -c user.email=t@t` 參數，`sh` 裡的 git 拿不到，所以測試版的 `sh` 另外帶 `GIT_AUTHOR_NAME`、`GIT_AUTHOR_EMAIL`、`GIT_COMMITTER_NAME`、`GIT_COMMITTER_EMAIL`（`t`、`t@t`），`notes copy` 寫 notes 的提交才有身分。

**設定**（`gitflow.js` 在建任何物件之前讀）：

- `commit.gpgSign`：`git config --type=bool --get commit.gpgSign`。為真時每個 `commit-tree` 帶 `-S`（使用 `user.signingKey`），與 `git rebase` 在這個設定下的行為相同。實測 `commit-tree` 本身不看 `commit.gpgSign`（不帶 `-S` 時不簽，也不呼叫 `gpg.program`），帶 `-S` 才呼叫；簽章失敗時 `commit-tree` 結束碼 1、沒有輸出雜湊，流程照「中途失敗」處理（分支不動），訊息區附 git 的原文。結束碼 1（設定不存在）當作假；其他結束碼當讀取失敗，不做。
- `i18n.commitEncoding`：有設定而且不是 UTF-8（不分大小寫的 `utf-8`、`utf8`）就拒絕：`i18n.commitEncoding is <值>; only UTF-8 is supported here.`。實測 `commit-tree` 會照這個設定寫 `encoding` 標頭，但參數裡的訊息是 UTF-8，標錯編碼。
- git 的版本與 `post-rewrite` hook：`git version`，由 `git.js` 的 `parseGitVersion` 取出版本號，`versionAtLeast` 與 2.40.0 比較。2.40 以上不再查；早於 2.40 或讀不出版本號時，查 repo 有沒有生效的 `post-rewrite` hook，有就拒絕（下面「改寫之後」）。`git version` 本身失敗時當讀取失敗，不做。實測 `commit-tree` 與 `update-ref` 都不跑 `post-rewrite`、不複製 notes，所以由面板自己跑。
- 註解行：`commit-tree -m` 不刪 `#` 開頭的行（實測逐字保留），所以面板不需要處理 `core.commentChar`；使用者在視窗裡打的 `#` 行會留在訊息裡（D4 的整理也不刪，與 `git commit -F` 相同）。

**共用的檢查**（`gitflow.js` 的 `editChecks(run, { branch, head, hashes, kind }, isDir)`，回傳 `{ ok: true, oldHead, oldest, newest, chain }`（丟提交只有 `oldHead`、`oldest`）或 `{ ok: false, reason, … }`）：

1. 目前 HEAD 是 `branch` 而且雜湊等於 `head`（打開視窗時記下的）：不符合時，改訊息與壓縮的 `reason` 是 `"changed"`，丟提交沿用既有的 `"moved"`。`head` 是 `null`（D11 重新打開時讀不到 HEAD 或 HEAD 分離）一律 `changed`；只有丟提交不傳 `head`（`undefined`），才只比對分支名稱。
2. `freshStart`（沒有進行中的操作、備份讀得到；讀取失敗 `failed`）。
3. 重查父提交（`rev-list --no-walk --parents` → `selectionShape`）並重跑 D2 的查詢（單選時是既有的三項）：不在 HEAD 的歷史裡、受保護、之後有合併提交、合併提交、第一個提交（只對壓縮與丟提交）、不相鄰（只對壓縮），各有 `reason`。`oldest`：相鄰時是 `shape.oldest`，否則是 `merge-base --octopus` 的結果；單選時是那個提交。
4. `chain`（只對改訊息與壓縮；丟提交不需要，從 `<oldest>^` 起的 rebase 自己重放）：`git rev-list --first-parent --reverse <shape.newest>..<head>`（它之後要重做的提交，由舊到新；單選時 `newest` 就是那個提交）。第 3 步已經確認這一段沒有合併提交。

`Drop Commit` 既有的 `dropChecks` 改成收 `{ branch, hashes }`、呼叫同一個 `editChecks`（`kind: "drop"`），回傳多一個 `oldest`（`dropArgs` 的 `<最舊>^` 用它）；單選時的檢查與現在相同，只是第 1 步照舊只比對分支名稱（`head` 不傳），維持既有行為。

### D4 `Edit Commit Message…`

點選單項目（只在單選時出現）：

1. 第一個提交：先開確認視窗（D2），`view.pending = { kind: "rewordRoot", … }`；`Continue` 之後接第 2 步。
2. 讀原訊息：`git cat-file commit <雜湊>`，經 `parseCommitObject` 與 `rewriteBlock`。讀取失敗或被擋：訊息區 `Could not Edit Commit Message` 加原因，不開視窗。這一步不取鎖（只讀）。開始時 `view.prepareSeq` 加一，記下這次的序號 `seq`，`view.preparing = seq`；`ask` 也會把 `view.prepareSeq` 加一。讀完時（`finally`）只在 `view.preparing === seq` 時把它清成 `null`，不會清掉後來那次讀取的標記；git-script 的等待看 `view.preparing`（D9）。開視窗的條件是 `view.prepareSeq === seq`、沒有開著的提交訊息視窗、面板沒被鎖住（`locked`，含有操作進行中）：期間又點了一次（序號變了）、已經有提交訊息視窗開著、面板被鎖住，這次就不開。「沒有開著的提交訊息視窗」是 `view.pending` 不是 `reword`／`squash`、而且沒有還開著的 `view.orphaned`（`messageOpen(view)`，D11）：確認視窗取消時不寫答案，它的 `view.pending` 會留著，只擋提交訊息視窗才不會讓取消過的確認視窗卡住之後的開窗。D11 的 `Reopen Message…` 共用序號規則，但鎖的條件不同：只看 `view.busy`（D11）。
3. `view.pending = { kind: "reword", token, root, message, title, label, request: { branch, head, hash, subject }, at }`（`head` 是面板最後讀到的 `repo.head` 的雜湊，過期了 `editChecks` 就回 `changed`，草稿留著；`message`、`title`、`label` 是視窗的預設文字與兩個標題，git-script 的快照與草稿要用），開提交訊息視窗（D8）：標題 `Edit Commit Message`，標籤 `Edit message for commit <短雜湊> by <作者名稱>`，內容是原訊息的全文（不是只有標題），游標在開頭。

答案回來（`answerPending` → `afterRender`）後，`gitactions.js` 的 `rewriteFlow`（改訊息與壓縮共用一個函式，兩者的字串放在 `REWRITE` 表，以 `kind` 取用）：

0. 面板被鎖住時拒絕，標題 `Could not Edit Commit Message`，下一行 `An operation is in progress. Nothing was changed.`（既有的 `refusedWhileLocked`）。這時也留草稿（D11）：`refusedWhileLocked` 多收一個 `actions` 參數，寫進 `repo.notice` 的那一種（有操作進行中，`!repo.smart && !view.busy`）帶上 `Reopen Message…`；寫進 `repo.status` 的兩種（`Keep Changes`／`Roll Back` 等著、面板在執行別的操作）不動那則訊息，草稿等訊息區空出來後由 `Commit message not applied` 那一列拿回（D11）。
1. 在 `guarded(…, "Rewording")` 裡（狀態列 `Running: Rewording…`，JetBrains 的進度字串 `Rewording…`）呼叫 `gitflow.js` 的 `rewordCommit(run, { branch, head, hash, message, token }, io)`（`token` 是 `view.pending` 的代號，用在對照表暫存檔的檔名；`io` 見 D3 的執行環境）：
   1. `cleanMessage(message)`（D8）；空的就拒絕（`reason: "empty"`，視窗已經擋，這裡再擋一次）；整理後超過 256 KiB 也擋（`reason: "blocked"`，`The message is longer than 256 KB.`）。
   2. `editChecks`（`kind: "reword"`）。
   3. 讀設定（含 git 版本與 `post-rewrite` hook，D3）、讀目標與 `chain` 的每個提交、`rewriteBlock`。
   4. 目標換訊息重做，`chain` 逐一重做，逐一比對，樹相同，寫對照表的暫存檔，再確認起點，`update-ref` 比對交換（結果不明時重讀，D3）。
   5. `done` 時複製 notes、跑 `post-rewrite` hook；刪掉暫存檔（D3）。
   6. 回傳 `{ outcome: "done", oldHead, newHead, base, notes, hook, updateRef }`（`updateRef` 是 `null`（`update-ref` 結束碼 0），或 `update-ref` 沒有回報成功而重讀是新 HEAD 時的指令與原文，完成訊息照它附上；`base` 是目標的第一個父提交 `parents[0]`，目標是合併提交的 HEAD 時也是 `parents[0]`，第一個提交時是 `null`，給 `Undo` 以 `--first-parent` 找最舊被改寫的提交，D7；實測 `git rev-list --reverse --first-parent <P1>..<M>` 對合併提交 HEAD 回傳 `[M]`；`notes`、`hook` 是 `null` 或失敗的指令與原文），或 `{ outcome: "refused", reason, text? }`、`{ outcome: "failed", failed }`、`{ outcome: "uncertain", oldHead, newHead, current, failed, rereadFailed }`（`current` 是重讀到的第三個雜湊，重讀失敗時是 `null`，D3 的第一行照它選最後一句；`failed` 是 `update-ref` 的指令與原文，`rereadFailed` 是重讀失敗時重讀的指令與原文，否則 `null`）。

   所有拒絕都是 `outcome: "refused"`，`changed` 也是；`reason` 有 `changed`、`failed`、`not-ancestor`、`protected`、`merges`、`merge-commit`、`root`、`not-adjacent`、`empty`（整理後訊息是空的）、`blocked`（`text` 是整句說明：`rewriteBlock`、設定、git 版本與 hook、訊息過長）等；`merge-commit`、`root` 帶 `hash` 與父提交數。提交改寫後逐一比對不符時是 `failed`，帶 `text`（D3 的 `A rewritten commit did not come out as expected. Nothing was changed.`）與 `commit`（那個提交的雜湊）；暫存檔寫不了也是 `failed`，帶 `text`。
2. 顯示：

| 結果 | 顯示 |
| --- | --- |
| 完成 | 訊息區（`info`）`Commit message changed`，沒有內文（`updateRef` 不是 `null` 時附它的指令與原文），按鈕 `Undo` |
| 完成，但 notes 或 hook 失敗 | 訊息區改成 `error`，標題照樣是 `Commit message changed`，下一行 `Copying notes to the rewritten commits failed.` 或 `The post-rewrite hook failed.`（兩個都失敗就兩行），各加指令與原文，按鈕 `Undo` |
| HEAD 變了（`changed`：`editChecks` 或移動前的再確認；`update-ref` 之後重讀出第三個值不算，那是 `uncertain`） | 訊息區 `Could not Edit Commit Message`，下一行 `Cannot edit selected commit: repository state was changed` |
| 其他拒絕 | 同標題，下一行是 D2／D3 的原因（整理後只剩標題的訊息是 `empty`，只有標題，沒有說明行） |
| 失敗 | 同標題，加指令與 git 的原文；逐一比對不符時第一行是 D3 的 `A rewritten commit did not come out as expected. …`，第二行 `Commit <短雜湊>`，再接指令與原文 |
| 不確定（`uncertain`，D3） | 同標題，下面是 D3 的兩行（原本、改寫後、現在的短雜湊；notes 與 hook 沒有執行），再加 git 的原文；沒有 `Undo` |

完成以外的結果（含第 0 步被鎖住時的拒絕）都把視窗交回來的訊息留成草稿，訊息區多一個按鈕 `Reopen Message…`（D11）。

### D5 `Squash Commits…`

點選單項目（只在選兩個以上、而且選單狀態可用時能按）：

1. 讀每個選取的原訊息（`cat-file commit`，經 `rewriteBlock`），不取鎖，`view.preparing` 與開視窗的條件同 D4 第 2 步的序號規則。失敗或被擋：`Could not Squash Commits` 加原因。
2. 預設訊息 `git.js` 的 `squashMessage(messages)`，照 JetBrains `GitSquashedCommitsMessage.prettySquash`：
   - 輸入順序是清單順序，**最新的在最前面**（JetBrains 用選取的順序，log 是新到舊）。
   - 每則訊息先去掉結尾的空白與換行（JetBrains 的 `fullMessage` 不帶結尾換行）；結果的結尾也不加換行，存進提交前一律經 `cleanMessage` 補上。
   - autosquash 的標題規則照做：一則訊息的第一行符合 `^(fixup|squash|amend)! (.+)`，而且 `(.+)` 等於這批裡另一則訊息的第一行時，去掉這一則的第一行與緊接在後的空行（`amend!` 的內文保留，例如 `amend! Add parser\n\nExtra body` 剩 `Extra body`）；去掉之後是空的就整則略過。目標不在這批裡時整則照原樣保留。
   - 完全相同的訊息只留第一次出現的那一則。
   - 以 `"\n\n\n"`（兩個空行）連接，不加作者、雜湊或 `#` 註解。
3. `view.pending = { kind: "squash", token, root, message, title, label, request: { branch, head, hashes }, at }`（`head` 同 D4），開提交訊息視窗：標題 `Squashed Commit Message`，標籤 `Edit message for squashed commit`，內容是預設訊息，游標在開頭。

答案回來後同一個 `rewriteFlow`（`guarded(…, "Squashing")`，JetBrains 的 `Squashing…`）呼叫 `gitflow.js` 的 `squashCommits(run, { branch, head, hashes, message, token }, io)`（`token` 同 D4）；第 0 步被鎖住時的拒絕與草稿同 D4：

1. `cleanMessage`；`editChecks`（`kind: "squash"`，含相鄰、沒有第一個提交）。
2. 讀最舊的選取（作者、父提交）與最新的選取（樹）。
3. 壓縮後的提交：最新的選取的樹、最舊的選取的父提交、**最舊的選取的作者（名稱、信箱、時間）**、新的訊息。實測 `git rebase -i` 把 B 以 `squash` 併進 A 時，結果的作者與作者時間都是 A（較舊的那個）的；JetBrains 以最舊的那一筆為根合併，同樣是它的作者。
4. `chain` 逐一重做、比對；新 HEAD 的樹與原本的相同（相鄰的壓縮不改任何樹）；寫對照表的暫存檔（每個選取都對到壓縮後的提交）；再確認起點，`update-ref` 比對交換（結果不明時重讀，D3）。
5. `done` 時複製 notes、跑 `post-rewrite` hook；刪掉暫存檔（D3）。`done` 帶 `base`（最舊的選取的父提交）與 `notes`、`hook`、`updateRef`；回傳的形狀與 D4 第 6 步相同（`uncertain` 同樣帶 `current`）。設定那一步同 D4（含 git 版本與 hook 的拒絕）。

預設訊息的兩個空行經過 `cleanMessage` 會併成一個（實測 `git stripspace` 對 `C\n\n\nB\n` 輸出 `C\n\nB\n`）：視窗裡看到的是兩個空行，存進提交的是一個，與 `git commit -F` 相同。

顯示：完成是訊息區 `Commits Squashed`，按鈕 `Undo`；notes 或 hook 失敗時同 D4（`error`，標題不變，加那一兩行，仍有 `Undo`）；拒絕、失敗與不確定的標題 `Could not Squash Commits`，HEAD 變了是 `Cannot edit selected commits: repository state was changed`，這些結果都留草稿、有 `Reopen Message…`（D11）。完成後清單重讀，選取照 `pickRetain` 清掉不存在的雜湊（壓縮後的提交是新的雜湊，所以選取變成空的、焦點照既有處理）。

### D6 一次丟掉多個提交

選兩個以上時選單項目是 `Drop Commits`，選取不必相鄰；確認視窗標題 `Drop Commits`，內容 `Do you want to drop <n> commits from the <分支> branch?`，按鈕 `Drop`。`view.pending = { kind: "drop", …, request: { branch, hashes, subjects } }`（單選的 `request` 從 `hash` 改成 `hashes` 一個元素；`subjects` 依清單順序，取自已載入的提交）。

**指令**：一次 `git rebase -i`，由 sequence editor 把要丟的提交那幾行從待辦清單刪掉：

```
git -c rebase.missingCommitsCheck=ignore -c rebase.abbreviateCommands=false -c core.commentChar=# \
    -c rebase.instructionFormat=%s \
    rebase -i --empty=drop --no-autosquash --no-rebase-merges --no-update-refs --no-autostash <最舊>^
```

環境變數（`req.env`，經 `attempt` 傳給 `run(args, { env })`；`applyWithChangesSaved` 重跑時帶同一份）：

- `AIDEA_DROP=<要丟的完整雜湊，以空白分隔>`
- `GIT_EDITOR=true`（待辦清單只剩 `pick`，不會開編輯器；以防萬一不卡住）
- `GIT_SEQUENCE_EDITOR=`下面這一行（`git.js` 的常數 `DROP_EDITOR`）：

```sh
f() { awk -v drop="$AIDEA_DROP" 'BEGIN { n = split(drop, d, " ") } /^pick / { for (i = 1; i <= n; i++) if (length($2) >= 4 && index(d[i], $2) == 1) { hit++; next } } $0 !~ /^#/ && $0 !~ /^[ \t]*$/ { kept++; if ($0 !~ /^pick /) bad++ } { print } END { if (bad || hit != n) exit 3; if (kept == 0) print "noop" }' "$1" > "$1.aidea" && mv "$1.aidea" "$1"; }; f
```

git 以 `sh -c '<值> "$@"' <值> <待辦清單的路徑>` 執行它（最後的 `f` 接上 `"$@"`）。不寫任何腳本檔：程式整段在變數裡，`exec` 傳給 `env` 的是參數，不經過 shell 的引號處理。`awk` 以待辦清單裡的短雜湊比對要丟的完整雜湊的開頭（git 寫的短雜湊在 repo 裡唯一）；刪掉的行數不等於要丟的個數，或留下來的步驟有 `pick` 以外的指令，就以 3 結束，git 放棄這次 rebase；全部刪光時寫 `noop`（否則 git 會以 `nothing to do` 結束）。

每個設定擋一個使用者設定（都實測過）：

- `rebase.missingCommitsCheck=ignore`：設定是 `error` 時，刪掉行會讓 git 停在 rebase 中途、HEAD 分離在 `<最舊>^`，等使用者 `--edit-todo`。命令列的 `-c` 蓋過 repo 的設定。
- `rebase.abbreviateCommands=false`：設定為真時待辦清單寫 `p`；`awk` 只認 `pick`，會放棄，而且停在衝突時剩下的待辦清單會是 `p`，`rebaseProgress` 只認 `pick`，提示列就沒有按鈕。
- `core.commentChar=#`：設定是 `;` 時說明行以 `;` 開頭，`awk` 會把它們當成留下來的步驟（現在還會當成不認得的指令而放棄），丟不了任何提交。
- `rebase.instructionFormat=%s`：這個設定的值會照原樣寫進每個 `pick` 行，值裡有換行時就多出步驟。實測設成 `%s%nexec printf RAN > marker` 時，沒有這個 `-c` 的丟提交結束碼 0，但跑了兩次 `exec`、工作目錄多出 `marker`（被刪掉的那行後面的 `exec` 也還在）。帶了之後待辦清單是 `pick <短雜湊> # <主旨>`；`awk` 遇到 `pick` 以外的指令就放棄是第二道防線（實測不帶這個 `-c` 時以 3 結束、什麼都沒變）。
- `--empty=drop`：`rebase -i` 預設是 `--empty=stop`，與原本非互動的 `--onto` 不同。實測 A 新增 `x.txt`、B 刪掉它、C 再加回同樣內容、D 新增 `y.txt`，丟掉 B：不帶時 C 變成空的，git 停在 rebase 中途（結束碼 1、留下 `rebase-merge`）；帶了之後略過 C，結果是 A、D，與原本的 `--onto` 相同。原本就是空的提交（`--allow-empty`）兩種都保留。
- `--no-autosquash`：`rebase.autoSquash=true` 時 `-i` 會把 `fixup! …` 的提交搬到目標後面改成 `fixup`，歷史被重排、提示列也不認 `fixup`。
- `--no-rebase-merges`：`rebase.rebaseMerges` 會讓待辦清單出現 `label`、`reset`、`merge`。
- `--no-update-refs`：`rebase.updateRefs=true` 時會一起移動指向這些提交的其他分支，`Undo` 放不回去（D0）。
- `GIT_SEQUENCE_EDITOR` 蓋過 `sequence.editor` 設定（實測設成 `false` 時仍用變數的值）。

實測（git 2.50.1，上面的設定都打開：`core.commentChar=;`、`rebase.abbreviateCommands`、`rebase.autoSquash`、`rebase.updateRefs`、`rebase.missingCommitsCheck=error`、`sequence.editor=false`、帶 `exec` 的 `rebase.instructionFormat`）：

- 丟兩個不相鄰的提交：完成，歷史正確。只丟 HEAD：寫 `noop`，完成。
- 要丟的雜湊不在待辦清單裡：`awk` 以 3 結束，git 回 `error: there was a problem with the editor`，結束碼 1；分支、HEAD、工作目錄不變，沒有 `rebase-merge` 資料夾。
- 停在衝突：`done` 的最後一行是 `pick <完整雜湊> # <主旨>`，`git-rebase-todo` 只剩 `pick` 行（說明行在 git 第一次改寫清單時就不在了），所以 `rebaseProgress` 的 `controls` 為真，`Continue`／`Skip`／`Abort` 可用；解完 `GIT_EDITOR=true git rebase --continue` 完成；沒有被選的 `fixup! …` 提交照原順序保留，另一個分支沒有被移動。
- 工作目錄有未提交的修改：與既有的單一 `Drop Commit` 相同的 `error: cannot rebase: You have unstaged changes.`，沒有留下 rebase 狀態，所以既有的 `blockedBy` 與 `Show Files`／`Stash Changes and Retry` 照常接手。

**單選也走同一條**：既有的 `dropArgs(hash)`（`--onto <雜湊>^ <雜湊>`）換成 `dropArgs(hashes, oldest)`，回傳 `{ args, env }`（`hashes` 只用在環境變數 `AIDEA_DROP`，`DROP_EDITOR` 放在 `GIT_SEQUENCE_EDITOR`）。帶著 `--empty=drop`，兩者對單一提交的結果相同（重放的都是 `<雜湊>..HEAD`，接在 `<雜湊>^` 上，之後變空的提交都略過，實測），但這樣單選也得到 `--no-update-refs` 與上面那些設定的保護，而且只有一條要測。字串與確認視窗不變；`Undo` 多一道受保護分支的檢查（D7）。狀態列的執行中說明從整串指令改成 `Running: Dropping commit…`／`Running: Dropping commits…`（JetBrains 的 `Dropping {0,choice,1#commit|2#commits}…`，前綴 `Running:` 沿用 `guarded`），因為指令前面多了四個 `-c`。訊息區被擋住時顯示的指令仍是實際的參數。

**流程**：`dropFlow` 不變的骨架（鎖 → `editChecks` → `executeApply` → 顯示），`label` 單選是短雜湊（既有）、多選是 `<n> commits`（用在 `Stash Changes and Retry` 的 stash 說明）。

**完成訊息**（`showDropped`）：標題單選 `Dropped 1 commit`（既有）、多選 `Dropped <n> commits`；內文每個主旨一行 `"<主旨，40 字截斷>"`，依清單順序（新到舊），最多 10 行，超過時再加一行 `...`（JetBrains `MAX_COMMITS_IN_NOTIFICATION = 10`）。按鈕 `Undo`，條件與既有相同（當場完成、沒有留下待處理的備份）。其他結果（擋住、衝突、放回）照既有的 `showApplied`／`showRestored`，標題字串依數量。檢查不通過的標題：單選 `Could not Drop Commit`（既有）、多選 `Could not Drop Commits`。

**`Undo`**：既有的 `undoDrop`（`reset --keep <原本的 HEAD>`、有已暫存的修改時拒絕、字串 `Cannot undo drop`／`Undo drop failed`／`Drop undone`），不分單複數；在 HEAD 的檢查之後、已暫存的檢查之前，加上 D7 的受保護分支檢查（`base` 是最舊的丟掉的提交的父提交，`dropFlow` 完成時記在 `Undo` 的資料裡）。

### D7 改訊息與壓縮的 `Undo`（`gitflow.js` 的 `undoRewrite(run, { branch, oldHead, newHead, base }, isDir)`）

1. 目前 HEAD 是 `branch` 而且雜湊是 `newHead`，`freshStart` 通過：不符合 `changed`；讀取失敗 `failed`。
2. 受保護分支（JetBrains `checkUndoPossibility` 的 `findProtectedRemoteBranchContainingCommit`）：最舊被改寫的提交是 `git rev-list --reverse --first-parent <base>..<newHead>` 的第一行（`base` 是 `null` 時不帶 `<base>..`）；沒有任何一行時（例如只丟掉 HEAD）略過這一步。對它跑 `for-each-ref --format=%(refname:lstrip=2) --contains <它> refs/remotes`，經 `protectedIn`：在受保護分支裡就 `pushed`，帶分支名稱；讀取失敗 `failed`。`undoDrop` 用同一個函式（D6）。
3. `oldHead` 與 `newHead` 的樹相同（防呆；兩個操作都不改樹）：不同就 `failed`，不動。
4. 緊接著再確認一次第 1 步，然後 `git update-ref -m "agita: Undo" refs/heads/<branch> <oldHead> <newHead>`：結束碼 0 是完成；其餘照 D3 的表重讀，只看重讀的值（角色對調：先比 `newHead`，是 `newHead` 算沒有移動 `failed`，再比 `oldHead`，是 `oldHead` 算完成，第三個值或重讀失敗一律 `uncertain`，不報 `changed`）。`uncertain` 不重試、不回滾。回傳 `{ outcome: "done" }`、`{ outcome: "changed" | "pushed" | "failed", … }` 或 `{ outcome: "uncertain", current, failed, rereadFailed }`（`current`、`rereadFailed` 同 D4）。

工作目錄與索引都不碰，已暫存的修改照樣保留，所以不需要 `undoDrop` 那一道「有已暫存的修改就拒絕」（實測 `reset --keep` 在兩邊樹相同時仍會把索引改回提交的內容，只存在索引裡的版本會不見；這裡不用它）。

`Undo` 不跑 `post-rewrite` hook、不複製也不刪 notes，與 `git reset` 相同（D3）。

顯示：

| | `Edit Commit Message…` 之後 | `Squash Commits…` 之後 |
| --- | --- | --- |
| 完成 | 狀態列 `Commit message edit undone` | 狀態列 `Squash undone` |
| `changed` | 訊息區 `Cannot undo commit message edit`，下一行 `Repository has already been changed` | `Cannot Undo Squash`，下一行同左 |
| `pushed` | `Cannot undo commit message edit`，下一行 `Commits from current branch have already been pushed to protected branch <名稱>` | `Cannot Undo Squash`，下一行同左 |
| 失敗 | `Undo commit message edit failed` 加 git 的原文 | `Undo Squash Failed` 加 git 的原文 |
| `uncertain` | `Undo commit message edit failed`，下一行是 D3 的第一行，原本與目標對調（`It was at <newHead>; the rewritten history ends at <oldHead>; it now points to …`），沒有 notes 與 hook 那一行（`Undo` 本來就不跑），再加 git 的原文 | `Undo Squash Failed`，同左 |

`Drop Commits` 的 `Undo` 被受保護分支擋下時：`Cannot undo drop`，下一行同上。JetBrains 在 repo 每次變動時重查並讓 `Undo` 消失；這裡只在按下時查（訊息區的按鈕沒有重查的機制），結果相同：已推到受保護分支就不能復原。

`Undo` 在訊息區，訊息關掉就沒有（既有，git-discard-ops D0）。

### D8 提交訊息視窗（`mods/aidea/messageview.js`，`view: "message"`）

開法：`openOverlay({ mod: "aidea", kind: "window", key: "aidea-message", frame: "none", width: 600, height: 420, props })`；props `{ view: "message", token, title, label, message }`。與 `Git Reset` 視窗相同：只有標題列（標題與右上的 `Esc`）能拖，拖過之後依 key 記住位置（KI-57）。與 `ResetView` 不同的一點是焦點：視窗根節點 `track_focus` 自己的焦點控制代碼，讓它可以被點中；根節點與標題列以下的內容都在 `on_mouse_down("left")` 時呼叫 `keepFocus`（立刻把焦點給 `Textarea`，60 ms 後再給一次），只有標題列以下的內容另外 `stop_propagation()`（根節點的按下要讓 Herdr 收到才能拖動視窗）。不這樣做，點標題列時沒有可聚焦的根節點，鍵盤會跑到後面的窗格（2026-12-16 實機看到）；而呼叫 `this.handle.focus()` 會把焦點從 `Textarea` 搶走。

內容由上到下：標題；標籤（D4、D5）；多行輸入；右下 `Cancel` 與 `OK`。訊息超過 256 KiB 時輸入下方顯示 `The message is longer than 256 KB.`，`OK` 停用；整理後是空的（`cleanMessage` 結果是空字串）時 `OK` 停用（JetBrains `isOKActionEnabled = !comment.isBlank()`）。

輸入用 gpui-kit 的 `TextareaState`／`Textarea`（這個 repo 第一次用）：

- `init` 裡 `TextareaState.new({ value: p.message })`（不能在 `render` 建立），`set_soft_wrap(true)`，元素用 `.flex_1()` 給高度（不給高度只有一行）。
- 焦點與游標：`init` 裡 `state.focus()`，再 `set_selected_range({ start: 0, end: 0 })`（JetBrains 游標在開頭）；與 `ResetView` 一樣用 `cx.timer.after(120, …)` 再取一次焦點，防止視窗剛開時焦點被拿走。
- `on("change")` 時 `cx.notify()`，讓 `OK` 的停用跟上。
- 按鍵：`Enter` 是換行（交給 `Textarea`）；`Cmd+Enter` 是 `OK`；`Esc` 是 `Cancel`。實機探針（2026-12-16）的結果：`Enter`、`Shift+Enter`、`Cmd+Enter` 都先觸發 `change`（插入一個換行，`Cmd+Enter` 也一樣）、再觸發 `submit {secondary, shift}`，兩者同一毫秒、`change` 在前；`Cmd+Enter` 的 `submit` 是 `secondary === true`。所以 `OK` 的快捷鍵是 `submit` 且 `secondary === true`，訊息取最近一次 `change` 之前的值（視窗在每次 `change` 時記下前一個值），否則訊息中間多一個換行。`Esc` 沒有被 `Textarea` 吃掉，在視窗根節點的 `on_key_down` 收到 `"escape"`；`Enter` 類的鍵不會到根節點。gpui-kit 沒有 capture 階段的按鍵 handler，不需要。props 傳約 200 KiB 的訊息可以，`Textarea` 顯示正常。
- 關閉時 `state.release()`。

回答：`OK` 時 `setShared("aidea.message", { token, message: state.value(), at: Date.now() })` 並關閉；`Cancel`（含 `Esc`）寫 `{ token, message: null, at }` 並關閉，面板要靠它知道重新打開的視窗被取消、清掉草稿（D11）。面板的 `takeAnswers` 依 `pending.kind` 選 shared 鍵：`reset` 讀 `aidea.reset`，`reword`、`squash` 讀 `aidea.message`，其餘讀 `aidea.confirm`。答案的 `message` 是 `null`：當作 `Cancel`（`pending.reopened` 時經 D11 的 `clearDraft` 清掉草稿，連同訊息區上的 `Reopen Message…`，否則不做事）；不是字串也不是 `null`、或超過 256 KiB：當作沒有答案（`view.pending` 已清，不做事）。

shared 的值會存進 `shared.json` 並跨重啟保留，所以 `aidea.message` 要清掉，而且不能只靠「接到答案」：面板重載或 Herdr 關掉時 `view.pending` 只在記憶體裡、已經不在，`takeAnswers` 在沒有 `pending` 時直接返回；`pending` 換成別的問題或答案過了 20 秒，`answersDelete` 也一直不成立。規則（`git.js` 的純函式 `messageSweep(answer, now)` 決定要不要清）：

- 接到答案：`answerPending` 在 `afterRender` 的 `await cx.sleep(1)` 之後重新讀 `aidea.message`，只在 `clearIfSame(現在的值, 接到的答案)` 為真（接到的答案的 `token` 是字串、`at` 是數字，現在的值是物件，`token` 與 `at` 都等於剛接到的那份）時 `setShared("aidea.message", null)`；接到的答案缺這兩個欄位時一律不清，兩個都缺欄位的物件不會被當成同一份。git-script 的 `message` 步驟不經過 shared，交給 `answerPending` 的是 `{ message }`（`Cancel` 是 `{ message: null }`，不是 `null`，否則 `gitscript.js` 的 `if (reply)` 不會呼叫 `answerPending`，草稿清不掉），沒有 `token` 與 `at`，所以不會清掉 shared 裡別人的答案；不在 `render` 裡寫 shared。`sleep(1)` 只是最短的等待，不是互斥：接到之後、清掉之前，另一個面板的視窗可能已經寫進自己的答案，這時現在的值不同，留著給那個面板接（`Cancel` 的 `message: null` 答案也一樣，否則重新打開的視窗被取消卻清不掉草稿）。
- 沒人接的答案：面板的 `init` 與 `tick`（不是 `render`）讀 `aidea.message`，交給 `messageSweep(讀到的值, now)`：不是 `null`，而它不是物件、沒有字串的 `token` 或數字的 `at`，或 `now - at` 已達 20 秒（`CONFIRM_TTL`），就要清。清之前再讀一次，對再讀到的值重跑 `messageSweep`，仍然要清才清成 `null`，不拿前一次讀到的值的判斷去清新的值（新寫入的有效答案在 20 秒內，`messageSweep` 不清）；再讀與清除之間不 `await`。20 秒內的答案不清：自己在等的由 `takeAnswers` 接走，不是自己在等的可能是另一個面板（窗格與停靠面板）在等的。

Herdr 在答案寫入之後、清掉之前結束時，訊息會留在 `shared.json` 裡，到下次有面板啟動才清掉（Risks）。

shared 的大小：`herdr.d.ts` 與 Herdr 的 `AGENTS.md` 沒有寫上限，`shared.json` 是整份原子寫入；256 KiB 的上限同時也是這裡的保護。props 的大小同樣沒有文件，預設訊息超過 256 KiB 時仍照樣傳入（使用者要縮短才能按 `OK`）；實機以約 200 KiB 的預設訊息開窗成功（D8 的探針）。

`cleanMessage(text)`（`git.js`）照 `git commit -F` 的預設整理（`whitespace`：不是在編輯器裡打的訊息就不刪註解行）：每行去掉結尾的空格、`\t`、`\r`（git 的 `isspace` 只認這幾個與 `\n`；實測 `git stripspace` 保留行尾的 `\v`、`\f`），連續的空行併成一行，去掉開頭與結尾的空行，結尾補一個換行；全部是空白時回傳空字串。`#` 開頭的行保留。`tests/gitflow.test.mjs` 對一組固定的輸入與 `git stripspace`（預設就是這個模式）逐字比對。這次的訊息一律整理後才交給 `commit-tree`；JetBrains 記憶體路徑是否整理沒有查到（Open Questions）。

### D9 git-script

- `{ "commit": "abc1234", "with": "cmd" | "shift" | "cmd-shift" }`：與點擊走同一個函式（`clickCommit(repo, hash, cx, mods)`，由 `pickClick` 決定選取）；沒有 `with` 時與現在相同。`with` 的值不是這三種：腳本不執行。
- `{ "menu": "commit", "item": … }`：目標是目前的選取（`pickedOf(repo)`，`hash` 是焦點），與在選取裡的列上按右鍵相同；只選一個時與現在相同。挑項目之前等選單的查詢：單選照舊等 `ancestryOf`，多選等到 `ancestryOf(repo, target.hashes) !== undefined`（成功的答案或 `{ failed: true }` 都算回來了，不看 `.ancestor`，否則查詢失敗時會白等到逾時；同樣每 100ms、最多 30 秒）。
- `{ "message": "<文字>" }`、`{ "message": null }`：回答提交訊息視窗（`reword`、`squash`，含 `Reopen Message…` 重新打開的），文字等於視窗按 `OK` 時的內容，`null` 等於 `Cancel`（重新打開的會清掉草稿）。交給 `answerPending` 的一律是物件 `{ message }`（D8）。沒有等著回答的問題：`no Edit Commit Message… or Squash Commits… is waiting for an answer`。
- `Reopen Message…` 用既有的 `{ "button": "Reopen Message…" }` 按（快照的 `noticeButtons` 列得出來）；重新打開後快照的 `question.message` 是草稿的文字。不加新的步驟。
- `{ "confirm": true | false }` 也回答 `Editing Initial Commit` 的確認（`rewordRoot`）；錯誤訊息改成 `no Drop Commit, Delete Backup or Editing Initial Commit is waiting for an answer`。
- 腳本執行期間（`view.scripting`）點 `Edit Commit Message…`、`Squash Commits…`、`Drop Commits` 照舊只記 `view.pending`、不開視窗。
- 等待（`idle`）多看 `view.preparing`（D4、D5 讀原訊息的那一段，以及 D11 `Reopen Message…` 讀目前 HEAD 的那一段，不是 `null` 就還在讀），讀完、`view.pending` 出現才算完成。
- 快照的 `notice` 改成目前顯示的那一則：`gitactions.js` 匯出 `shownNotice(repo)`（`repo.notice ?? draftNotice(repo)`），`gitscript.js` 把它傳給 `scriptSnapshot` 的新參數 `notice`，不再由 `scriptSnapshot` 讀 `repo.notice`；`renderNotice`、`noticeButtons` 也經過它，所以失敗訊息關掉之後快照看得到 `Commit message not applied` 那一列與它的按鈕。
- 快照多兩個欄位（`scriptSnapshot` 多收 `pending` 與 `notice` 兩個參數）：`picked`（`pickedOf(repo)` 依清單順序的完整雜湊）；`question`：`view.pending` 是這個 repo 的問題時 `{ "kind": "reword" | "squash" | "rewordRoot" | "drop" | "reset" | "deleteBackup", "message": <提交訊息視窗的預設文字，其他是 null> }`，否則 `null`。`commit` 照舊是焦點。用來在實機確認壓縮的預設訊息。
- `docs/internals.md` 12.12 補上步驟與欄位。

### D10 測試

- `tests/git.test.mjs`：`pickClick`（四種點法、cmd 移出焦點與移光、shift 的 `anchor` 不在清單、cmd-shift 不重複、範圍兩個方向）、`pickRetain`、`pickedOf`；`commitMenuState` 的 `reword`（D2 表格每一列與順序、HEAD 是合併提交時可用）；`selectionShape`（相鄰、不相鄰時 `oldest`／`newest` 是 `null`、合併提交、第一個提交、父提交重複的分岔）、`parseParents` 與 `selectionMenuState`（D2 表格每一列、兩個項目的差別、查詢還沒回來時前兩列照樣顯示）；多選時 1 至 5 項停用；`parseCommitObject`（多行 `gpgsig`、沒有父提交、兩個父提交、訊息裡有空行與結尾空行）；`rewriteBlock`（每種拒絕，含訊息合法而 `author` 行有 U+FFFD）；`cleanMessage`（固定案例，含行尾的 `\v`、`\f` 保留、`\r\n`）；`squashMessage`（順序、兩個空行、去重、`fixup!`／`squash!`／`amend!` 目標在與不在、`amend!` 去掉標題後開頭沒有空行、去掉標題後是空的、結尾換行）；`messageSweep`（正常、不是物件、缺欄位、20 秒內、過期）；`dropArgs` 與 `DROP_EDITOR` 的形狀；`dropNoticeLines`（1、10、11 個，40 字截斷）；`parseScript` 的 `with` 與 `message`；`scriptSnapshot` 的 `picked`、`question`；計算 UTF-8 位元組的函式；`messageSweep` 對 `message: null` 的答案與字串的答案相同；`clearIfSame`（`token`、`at` 都相同才清；任一不同、現在是 `null`、不是物件時不清；接到的答案沒有字串的 `token` 或數字的 `at`（git-script 的 `{ message: null }`）時，即使現在的值也缺這兩個欄位也不清）；`withoutAction`（`notice` 是 `null`、沒有 `reopen` 時原樣回傳；有時只去掉它，標題、內文、其他按鈕與 `closable` 不變，不改動傳入的物件）；`scriptSnapshot` 以傳入的 `notice` 為準（`repo.notice` 是 `null` 而傳入 `Commit message not applied` 那一列時快照照樣有它）與兩份答案交錯的情況（A 接到答案 → B 的視窗寫入答案 → A 延後清除時再讀是 B 的，不清，B 照樣接得到；`Cancel` 的 `message: null` 同樣；過期清理讀到舊值後、清除前寫入新答案，對再讀的值重跑 `messageSweep` 不清）；`repoKeep`（`smart`、執行中、`pending`、`draft` 的 repo 都留；以 `dock.js` 的 `touch` 與 `pickEviction` 依序切換十個 repo，第一個有 `draft` 時不會被選為淘汰對象，`draft` 清掉之後就可以）；`rewriteMap`（改訊息只有 `chain` 是空的與有 `chain`、壓縮兩個與三個時每個選取都對到壓縮後的提交、由舊到新、每行結尾換行）；`parseGitVersion` 與 `versionAtLeast`（`git version 2.50.1 (Apple Git-155)`、`git version 2.39.5`、`git version 2.40.0.windows.1`、只有兩段的版本號、讀不出時是 `null`；2.39.5 早於 2.40.0，2.40.0.windows.1 不早於）。
- `tests/gitflow.test.mjs`（真 repo）：
  - `rewordCommit`：中間的提交（之後的提交的樹、作者、作者時間、訊息逐字不變，父提交換成新的）；HEAD；第一個提交；HEAD 是合併提交；帶著未暫存、已暫存、只存在索引裡的修改與未追蹤的檔案（工作目錄與 `git diff --cached` 前後逐位元組相同）；HEAD 在打開視窗後移動（`changed`，分支不變）；`update-ref` 比對失敗（在再確認與 `update-ref` 之間由測試用的執行函式插入一個提交：`uncertain`，訊息帶原本、改寫後與插入的提交三個雜湊，分支停在插入的提交，notes 沒有複製、hook 沒有跑）；建好提交鏈之後只切到同一個提交上的另一個分支（原分支雜湊不變，`changed`，兩個分支都不動）；建好之後開始合併（`changed`）；測試用的執行函式讓 `update-ref` 真的執行後回報 -1（完成、有 `Undo` 的資料）、不執行就回報 -1（`failed`、分支不變）、回報 -1 而且重讀也失敗（`uncertain`，`current` 是 `null`）、只改 HEAD 而訊息不變、測試用的執行函式給 `commit-tree` 與原本相同的 `GIT_COMMITTER_DATE` 使新 HEAD 等於原本的 HEAD 時回報 -1（`failed`，不是 `done`）、`done` 在回報 -1 而重讀是新 HEAD 時帶 `updateRef`、結束碼 0 時 `updateRef` 是 `null`、真的執行後再把分支移到第三個提交並回報結束碼 1（`uncertain`，不是 `changed`，`current` 是第三個提交，notes 與 hook 沒有跑）；真的 `reference-transaction` hook（以 `before` 在 `update-ref` 之前才放進 `.git/hooks`；t2n 的反例：`committed` 階段刪掉自己、`git update-ref` 把分支移到以改寫後 HEAD 為父的第三個提交、`kill -TERM "$PPID"`）讓 `update-ref` 比對交換成功、之後分支被移走、呼叫端拿到非 0：`uncertain`，分支是第三個提交，notes 與 hook 沒有跑，暫存檔已刪，沒有 `Undo` 的資料；之後有合併提交；受保護；`encoding` 標頭、名字前後有空白的作者（比對擋下、分支不變）、訊息是 UTF-8 而作者名稱是 Latin-1 位元組（以 `hash-object -t commit -w` 建立；拒絕、分支不變）、訊息裡有 `\r\n`（原樣重做）、訊息不以換行結尾、超過 256 KiB；`commit.gpgSign=true` 配假的 `gpg.program`（成功時有 `-S`、失敗時分支不變）；`i18n.commitEncoding=ISO-8859-1`；`commit-tree` 中途失敗（分支不變）。
  - `squashCommits`：相鄰的兩個與三個、含 HEAD、不含 HEAD（之後的提交重做）；作者是最舊的；樹是最新的；從 `squashMessage` 的預設訊息經過 `squashCommits` 到 `cat-file` 的整條（存進去的是一個空行）；不相鄰、含第一個提交、含合併提交（拒絕）；帶著各種未提交的修改（不變）。
  - notes 與 `post-rewrite` hook（改訊息與壓縮都測）：`.git/hooks/post-rewrite` 把參數與 stdin 寫進一個檔案，收到的參數是 `rebase`、stdin 逐字等於預期的對照表（改中間的提交時含之後重做的每個提交；壓縮時每個選取都對到壓縮後的提交，再加之後的提交）；hook 放在 `core.hooksPath` 指的資料夾也會跑；沒有 hook 時完成、`hook` 是 `null`；hook 以 1 結束時分支已經移動、`done` 的 `hook` 帶著失敗、`Undo` 的資料照樣有；設了 `notes.rewriteRef=refs/notes/commits` 時改寫後的提交帶著原本的 note，沒設定時 `refs/notes/commits` 不變；暫存檔在成功、拒絕、失敗之後都不在 git 資料夾裡；linked worktree 裡的改寫（暫存檔寫在 worktree 自己的 git 資料夾）；`changed` 與 `failed` 時 hook 沒有跑；`undoRewrite` 不跑 hook。git 早於 2.40 的拒絕以測試用的執行函式讓 `git version` 回報 `git version 2.39.5`：有可執行的 hook 時拒絕、分支不變、hook 沒有跑；hook 不可執行或沒有 hook 時照常完成；測試用的 `sh` 讓 hook 的檢查回報 -1 或 127（以及 `rev-parse --git-path` 失敗）時 `failed`、分支不變、什麼都沒做，回報 1 時照常完成。測試用的 `sh` 帶 D3 執行環境那一段說的隔離環境與身分變數。
  - `undoRewrite`：成功（已暫存的修改還在）、HEAD 已移動、有操作進行中、改寫後推到 bare 遠端的 `main`（`pushed`，分支不變）、推到別的分支名稱（可以復原）、`update-ref` 回報 -1 的三種情況、`update-ref` 真的執行後分支被移到第三個提交並回報非 0（`uncertain`，不是 `changed`）。
  - `cleanMessage` 對 `git stripspace` 逐字比對。
  - 丟提交：單選的既有案例全部照舊通過（中間、HEAD、衝突後 `Abort`、被修改擋住後以 `saved` 重做、條件已變）；多選：不相鄰的兩個、含 HEAD 的全部、停在衝突時 `rebaseProgress` 的 `controls` 為真並能 `Continue` 完成；上面列的每個使用者設定都打開時的結果（同 D6 的實測，含帶換行與 `exec` 的 `rebase.instructionFormat`：`exec` 沒有執行，`saved` 重試的路徑也是）；丟掉的提交讓之後的提交變成空的（單選與多選都略過、完成、沒有 `rebase-merge`），原本就是空的提交保留；雜湊對不到時什麼都沒變；`rebase.updateRefs=true` 時其他分支不動；`undoDrop` 對多選的結果、丟掉之後推到受保護分支（`pushed`）、只丟 HEAD 後推送（沒有被改寫的提交，照常復原）。
  - `editChecks`：每個 `reason`；`head: null`（重新打開時讀不到 HEAD）是 `changed`，丟提交不傳 `head` 時只比對分支名稱。
- `tests/gitscript.test.mjs`：`with` 與 `message` 步驟（`null` 解析成 `{ message: null }`）、`question` 欄位。沒有等著的問題時的兩句錯誤由 `gitscript.js` 產生，測試檔只匯入 `git.js`，所以由實機的 git-script 確認。
- 面板（`gitactions.js`、`gitview.js`）與視窗（`messageview.js`）沒有單元測試：多選的修飾鍵由探針與 Kay 實機確認，其餘接線（含草稿與 `Reopen Message…`；不關失敗訊息、直接按它上面的 `Reopen Message…` 再送 `{ "message": null }` 之後，快照的 `notice` 仍是那則失敗訊息、`buttons` 沒有 `Reopen Message…`；有操作進行中時 `Reopen Message…` 照樣開窗）由 git-script 在丟棄式 repo 上走過，視窗由 Kay 手動確認，並在 `pixel-hq` 上看位置與大小。

### D11 失敗時留下訊息（草稿）

Kay 2026-12-15 決定。JetBrains 的對話框在檢查不通過時不關，打好的訊息不會丟；這裡按 `OK` 視窗就關了（D8：視窗不執行 git），改用草稿達到同樣的效果。

- **什麼時候留**：`rewriteFlow` 的結果不是 `done` 就留：面板被鎖住（D4 第 0 步）、`changed`、其他拒絕（受保護、之後有合併提交、git 版本與 hook 等）、`failed`（簽章失敗、逐一比對不符、寫不了暫存檔、`commit-tree` 失敗）、`uncertain`。留的是視窗交回來的原文（`cleanMessage` 之前的），重新打開時與按 `OK` 時看到的相同。
- **放哪裡**：`repo.draft = { kind: "reword" | "squash", message, request, title, label, action }`，`request` 是原本的請求（分支、HEAD、`hash` 或 `hashes`）；`action` 是 `Reopen Message…` 按鈕的處理函式（`shownNotice(repo)` 拿不到 `view`，按鈕要自己帶它）。只在記憶體：不寫 shared（D8 的清理規則會清掉過了 20 秒的 `aidea.message`），也不寫 localStorage。每個 repo 有自己的 `repo` 物件，不同 repo 的草稿不互蓋；同一個 repo 只留一份，新的失敗蓋掉舊的。面板重新載入（含安裝）或 Herdr 關掉時草稿就沒有了（Risks）。面板一直開著時草稿不會因為切換 repo 而不見：`GitView.show` 淘汰 repo 物件（`MAX_WORKSPACES` 是 8）時保留的集合改由 `git.js` 的純函式 `repoKeep(repos, { busyRoot, pendingRoot })` 算，在既有的 `r.smart`、執行中、`pending` 之外加上 `r.draft`；草稿清掉之後下一次 `show` 就照常可以淘汰。
- **按鈕**：留下草稿的那則失敗訊息多一個按鈕 `Reopen Message…`（`actions` 裡的 `{ id: "reopen", label: "Reopen Message…", safe: true, … }`；`uncertain` 也有；完成以外的結果都沒有 `Undo`，不會擠在一起；D4 第 0 步被鎖住時經 `refusedWhileLocked` 的 `actions` 帶上）。那則訊息被關掉或被別的訊息換掉之後，只要 `repo.draft` 還在而 `repo.notice` 是 `null`，訊息區就顯示一列 `Commit message not applied`（`info`，`closable: false`，沒有 `✕`：它不存在 `repo.notice`，`✕` 清掉 `repo.notice` 之後同一列會馬上再畫出來，是沒有作用的按鈕）帶同一個按鈕，草稿不會因為關掉訊息而拿不回來。`noticeButtons`、`renderNotice` 與 git-script 的快照都經過 `shownNotice(repo)`（`repo.notice ?? draftNotice(repo)`，D9），所以兩者 git-script 都看得到、按得到。不自動開窗。按鈕的處理函式開頭先看 `repo.draft`，已經是 `null` 就不做事（防呆；正常情況下 `clearDraft` 已經把按鈕拿掉）。
- **`Reopen Message…` 標 `safe: true`**：按下只讀 HEAD、開視窗，不寫 repo；所以有操作進行中或備份待處理時仍能按，使用者隨時可以複製草稿或按 `Cancel` 丟掉它。按 `OK` 之後照樣經過 D4 第 0 步，被鎖住時拒絕。面板正在執行別的操作（`busy`）時照 `noticeDisabled` 的既有規則停用。開視窗的條件因此也只看 `view.busy`，不用 `locked(view, repo)`（它含 `inProgress` 與 `repo.smart`，用了會讓按得下去的按鈕在有操作進行中時點了沒反應）。
- **重新打開**：與 D4 第 2 步共用 `view.prepareSeq`／`view.preparing`：開始時序號加一、記下 `seq`、`view.preparing = seq`；先讀目前的分支與 HEAD（非同步）；`finally` 只在 `view.preparing === seq` 時清成 `null`；開視窗的條件是 `view.prepareSeq === seq`、沒有開著的提交訊息視窗（`messageOpen(view)`，同 D4 第 2 步）、`view.busy` 是空的（與 `safe: true` 一致，不是 D4 第 2 步的 `locked`），連點兩次、讀的途中點了別的項目、已經有提交訊息視窗開著、或期間開始了別的操作，這次就不開。git-script 的等待因此會等到 `view.pending` 出現（D9）。開視窗照 `ask` 的規則（git-script 執行中只記 `view.pending`）。讀到的 HEAD 是分支：`view.pending = { kind: draft.kind, token, root, request: { ...draft.request, head: <目前的 HEAD 雜湊> }, reopened: true, at }`；HEAD 分離或讀取失敗：照樣開窗，`request.head` 是 `null`，讓使用者複製文字或按 `Cancel` 丟掉草稿，按 `OK` 時 `editChecks` 第 1 步回 `changed`，草稿留著。以草稿的標題、標籤、訊息開提交訊息視窗。對象（`hash`／`hashes`）與分支照草稿原本的，不看面板現在選了什麼；目前分支已經不是原本的分支時，按 `OK` 由 `editChecks` 第 1 步回 `changed`，不會改到別的分支。
- **視窗開著時問題被換掉**：提交訊息視窗開著時，面板又問了別的問題（`ask` 把 `view.pending` 換成新問題）時，原本的 `view.pending` 不丟，改放進 `view.orphaned`，所以那個視窗按 `OK` 的訊息不會無聲消失。`GitView.takeOrphan`（在 `tick` 裡，先於 `aidea.message` 的清理）讀 `aidea.message`，由 `git.js` 的純函式 `orphanAnswer(orphaned, answer, now)` 判斷（代號要與 `orphaned.token` 相同）：`OK` 的字串答案（不超過 256 KiB）回 `"draft"`，把訊息經 `answerOrphaned` 留成草稿（`keepDraft`），不執行；`Cancel`（`message: null`）或不合格的值回 `"discard"`，丟掉，這個視窗是重新打開的就清掉草稿；答案已過 20 秒（`MESSAGE_TTL`）回 `"expire"`，連同這個 `view.orphaned` 一起忘掉。`ask` 在 git-script 執行中（`view.scripting`）不開窗，所以不產生 `view.orphaned`。`view.orphaned` 還在時視為有提交訊息視窗開著（`messageOpen`），不會再開第二個。
- **按 `OK`**：走第一次的同一條流程（`rewriteFlow`），`editChecks` 對重新打開時讀到的 HEAD 與原本的選取重跑全部檢查（D3），不沿用失敗那次的結果，也不是把舊請求的 HEAD 換成現在的就直接執行。成功就清掉草稿；又失敗就換成這次打的訊息，照樣有 `Reopen Message…`。
- **選取已經不成立**（例如原本的提交在終端機被改寫，不在目前分支的歷史裡；HEAD 分離、讀不到 HEAD 也是）：視窗照樣打開，`OK` 不另外停用；使用者可以在輸入區選取、複製文字，按 `Cancel` 丟掉草稿。按 `OK` 時由 `editChecks` 拒絕並說明原因，草稿留著。選這個做法是因為視窗不執行 git（D8），要停用 `OK` 得在開窗前另跑一次查詢，按 `OK` 之後還是要再查一次。
- **清掉**：只有兩種：重新打開後的操作成功；重新打開的視窗按 `Cancel`（含 `Esc`，答案 `message: null`，D8）。第一次打開的視窗按 `Cancel` 不碰草稿；同一個 repo 另外做的改訊息或壓縮成功，也不清掉別的草稿。兩種都經過 `gitactions.js` 的 `clearDraft(repo)`：`repo.draft = null`，再把 `repo.notice` 換成 `git.js` 的純函式 `withoutAction(repo.notice, "reopen")` 的結果（`notice` 是 `null` 或沒有這個按鈕時原樣回傳；有的話回傳去掉它的新物件，標題、內文、其他按鈕與 `closable` 不變）。使用者沒有關掉失敗訊息就直接按它上面的 `Reopen Message…`、再按 `Cancel` 時，失敗訊息留著可以讀，但不再有點了沒作用的 `Reopen Message…`；`repo.notice` 本來就是 `null` 時，`draftNotice` 因為草稿已清而不再畫出那一列。成功時新的完成訊息本來就會換掉 `repo.notice`，仍照樣經過 `clearDraft`。

## Risks / Trade-offs

- [修飾鍵的事件順序沒有文件] → 實機探針確認外層 `on_mouse_down` 在 `on_item_click` 之前、修飾鍵取按下那一刻的（D1）；之後若 gpui-kit 改了順序，多選的點擊會錯，要重做探針。
- [`Textarea` 的按鍵（`Enter`、`Cmd+Enter`、`Esc`）沒有文件] → 探針確認了每個鍵的事件順序，D8 照它處理；`Cmd+Enter` 會先插入一個換行，所以 `OK` 取最近一次 `change` 之前的值。若 gpui-kit 改了這個順序，訊息裡會多或少一個換行。
- [改寫一個很舊的提交要重做它之後的每個提交，每個三個 git 指令] → 幾百個提交要幾秒，狀態列顯示 `Running: Rewording…`；受保護分支的限制讓這種情況少見。沒有上限。
- [notes 與 `post-rewrite` hook 在分支移動之後才跑，可能失敗] → 不回滾（git 也不看 `post-rewrite` 的結束碼），完成訊息說明哪一個失敗並附原文，`Undo` 照樣有（D3）。hook 跑超過 `OP_TIMEOUT` 會被中止，可能只做了一部分。
- [git 早於 2.40 沒有 `--to-stdin`] → 有生效的 `post-rewrite` hook 時動手前拒絕，說明要 2.40 以上；Husky、Lefthook 這類工具放的 hook 也算，用舊版 git 的人在這種 repo 不能改訊息與壓縮。沒有 hook 時照常，notes 照樣複製。
- [`Undo` 不跑 hook、不動 notes] → 與 `git reset` 相同。複製到改寫後提交上的 notes 留在 notes ref 裡；那些提交 `Undo` 之後沒有 ref 指到，note 不會出現在任何歷史裡，`git notes prune` 會在提交被 gc 收掉之後清掉它。靠 `post-rewrite` 維護的外部資料（例如 Gerrit 的 Change-Id 對照）留在改寫後的狀態，要自己處理。
- [對照表的暫存檔寫在 git 資料夾裡] → 檔名帶 `aidea-` 前綴，流程結束前刪掉；刪不掉時留在 git 資料夾裡，不影響 repo，也不在工作目錄裡。
- [`commit.gpgSign` 的簽章可能要輸入密碼] → 與 `git rebase` 在同樣設定下相同；`exec` 沒有終端機，要密碼時在逾時後失敗，分支不動（KI-50 同類）。
- [原始提交有 `encoding`／`mergetag` 標頭、作者名字前後有特殊字元或不是 UTF-8、訊息不以換行結尾] → 拒絕並說明，不默默改掉；要改就回終端機。
- [移動分支前的再確認與 `update-ref` 之間有一小段時間] → 這段時間裡在終端機切換分支或開始 rebase、merge，面板擋不住（`update-ref` 只比對分支自己的雜湊，D3 實測）；`exec` 沒有 stdin，用不了 `update-ref --stdin` 的 `verify`。改寫的分支仍只在它還指著原本的提交時移動，不會蓋掉別人的提交；reflog 留著 `agita: …`。
- [`update-ref` 逾時、被中止或回報非 0 時可能已經生效，之後還可能被別的東西移走] → 結束碼不是 0 一律重讀分支，只看重讀的值（D3）：重讀出第三個值或讀不到時是 `uncertain`，列出原本、改寫後、現在三個雜湊，說明 notes 與 hook 沒有執行，不重試、不回滾、不跑後處理。代價：在再確認與 `update-ref` 之間有人移動分支、比對交換其實被拒絕時，也報成無法確定而不是 `changed`；使用者看三個雜湊與 reflog 自己判斷。`Undo` 同一條規則（D7）。
- [舊版 git 檢查 `post-rewrite` hook 的指令可能逾時或啟動失敗] → 只有結束碼 1 才當作沒有 hook，其他都是 `failed`、什麼都不動（D3），不會在不確定時略過生效中的 hook。
- [丟提交經過 `rebase -i`，使用者設定可能塞進額外的步驟] → `rebase.instructionFormat=%s` 蓋掉設定，`DROP_EDITOR` 遇到 `pick` 以外的指令就放棄（D6）。
- [丟提交依賴 `sh`、`awk`、`mv`] → macOS 內建；寫進 SC-06。找不到時 git 回報編輯器失敗，什麼都沒變。
- [丟提交時待辦清單的短雜湊比對] → git 寫的短雜湊在 repo 裡唯一；刪掉的行數不對就整個放棄（實測）。
- [單選的 `Drop Commit` 換成 `rebase -i`] → 帶 `--empty=drop` 後結果相同（實測），既有的真 repo 測試全部保留；差別是多了 `--no-update-refs`（之前 `rebase.updateRefs=true` 會一起移動其他分支，解掉 git-discard-ops 的待處理項目）、不受 `rebase.instructionFormat` 影響、狀態列的說明文字，以及 `Undo` 多了受保護分支的檢查（D7，照 JetBrains）。
- [右鍵在選取外會改選取，詳情欄跟著換] → Kay 決定；與一般清單相同。
- [`aidea.message` 的訊息經過 `shared.json`] → 接到後再讀一次，仍是接到的那份（`token`、`at` 相同）才清成 `null`，另一個面板的答案留著；沒人接的過了 20 秒由面板的 `init`／`tick` 對當下讀到的值判斷後清掉（D8）；Herdr 背景寫入時可能短暫存在檔案裡，Herdr 在清掉之前結束時會留到下次有面板啟動。`shared.json` 不在 repo 裡。
- [視窗開著時歷史變了] → 按 `OK` 後的 `editChecks` 比對 HEAD 的雜湊，移動前再確認一次，`update-ref` 再比對一次；不通過時訊息區說明，打的訊息留成草稿，`Reopen Message…` 拿得回來（D11）。
- [草稿只在記憶體] → 面板重新載入（含安裝）或 Herdr 關掉時就沒有了；面板開著時切換超過 8 個 repo 不會淘汰有草稿的 repo（`repoKeep`，D11），代價是有草稿的 repo 物件一直留到草稿清掉；寫進 shared 會被 D8 的清理規則清掉，寫進 localStorage 又會留下工作專案的提交訊息。寫進 `docs/spec.md` 的已知問題。
- [`Undo` 的受保護分支檢查只在按下時做] → JetBrains 在 repo 每次變動時重查、讓 `Undo` 消失；這裡按了才說明不能復原，結果相同（D7）。
- [多選的查詢參數隨選取數量變長] → 每個雜湊 41 位元組，幾千個也遠低於 `ARG_MAX`。

## Migration Plan

沒有資料要轉換。`view.pending` 的 `drop` 從 `hash` 改成 `hashes` 只在記憶體裡。要退回時還原這次的提交即可；改寫過的分支靠 reflog 找回（`git reflog <分支>`，訊息 `agita: …`）。

## Open Questions

- 自己訂的字串（JetBrains 沒有對應原文），用詞由 Kay 過目：`Select a single commit`；`<n> commits selected`；`Editing a commit message needs a checked-out branch`；`Squashing needs a checked-out branch`；`Checking whether the commit can be edited`；`Checking whether the commits can be edited`；`Could not check the commits`；`Only adjacent commits can be squashed here`；`Commit <短雜湊> has headers this panel cannot copy (<名稱>).`；`The message of commit <短雜湊> is not UTF-8 text.`；`The author of commit <短雜湊> is not UTF-8 text.`；`The message of commit <短雜湊> does not end with a newline.`；`The message of commit <短雜湊> is longer than 256 KB.`；`The message is longer than 256 KB.`；`i18n.commitEncoding is <值>; only UTF-8 is supported here.`；`A rewritten commit did not come out as expected. Nothing was changed.`；`Could not confirm that <分支> was moved. It was at <短雜湊>; the rewritten history ends at <短雜湊>; it now points to <短雜湊>.`（重讀失敗時最後一句是 `its current position could not be read.`）；`Notes were not copied and the post-rewrite hook was not run.`；`Commit message edit undone`；`Squash undone`；reflog 訊息 `agita: Edit Commit Message`、`agita: Squash Commits`、`agita: Undo`；git-script 的兩句錯誤；`Reopen Message…`；`Commit message not applied`；`Copying notes to the rewritten commits failed.`；`The post-rewrite hook failed.`；`This repository has a post-rewrite hook; running it here needs git 2.40 or later (found <版本>).`；`Could not write the list of rewritten commits: <原因>`。
- 照 JetBrains 原文的字串：`Edit Commit Message…`、`Squash Commits…`、`Drop Commits`、`Edit Commit Message`、`Edit message for commit <短雜湊> by <作者>`、`Squashed Commit Message`、`Edit message for squashed commit`、`OK`、`Cancel`、`Commit message changed`、`Commits Squashed`、`Undo`、`Could not Edit Commit Message`、`Could not Squash Commits`、`Could not Drop Commits`、`Cannot undo commit message edit`、`Undo commit message edit failed`、`Cannot Undo Squash`、`Undo Squash Failed`、`Repository has already been changed`、`Commits from current branch have already been pushed to protected branch <名稱>`、`Cannot edit selected commit: repository state was changed`（與 `commits` 的複數）、`Editing Initial Commit`、`Are you sure you want to edit the initial commit?`、`Continue`、`Commit <短雜湊> has 0 parents`、`Drop Commits` 與 `Do you want to drop <n> commits from the <分支> branch?`、`Dropped <n> commits`、`...`、`Rewording…`、`Squashing…`、`Dropping commit(s)…`。
- 沒有在 JetBrains 原始碼查證、照推論寫的：右鍵在選取外時改選那一列；`OK` 的快捷鍵；多選時詳情欄的內容；壓縮預設訊息「最新在前」（由程式註解推得，研究時沒有實跑）；`amend!` 去掉標題時連後面的空行一起去掉；記憶體路徑寫入訊息前有沒有整理空白（這裡照 `git commit -F` 的預設整理，所以壓縮預設訊息的兩個空行存進去是一個）。Kay 可以在 JetBrains 裡各試一次。
- 已決定：按 `OK` 後檢查不通過（HEAD 變了、受保護、面板忙、簽章失敗、結果不確定）時，使用者打的訊息要不要留著？選項是甲、不留；乙、留成草稿（Antigravity 與 Codex 都建議）。
  - Kay 2026-12-15 決定：乙。失敗時訊息留成草稿，只放在面板記憶體（不放 shared，D8 的清理會清掉），每個 repo 一份，帶操作種類、原本的選取與 HEAD；訊息區有 `Reopen Message…`，不自動開窗；重新打開後按 `OK` 對當時的 HEAD 與原本的選取重跑全部檢查，選取已經不成立時視窗照樣打開讓人複製文字，按 `OK` 由檢查拒絕；成功或明確按 `Cancel` 才清掉；面板重新載入就沒有了。理由是 JetBrains 的對話框在失敗時不關，訊息不會丟。寫在 D11，D0、D4、D5、D8、D9、Risks 跟著改。
- 已決定：repo 用到 `post-rewrite` hook 或 notes 改寫時怎麼辦？選項是甲、不跑也不複製，寫成已知問題；乙、只在真的生效時拒絕。
  - Kay 2026-12-15 決定：兩者都不選，改成照 `git rebase` 做：分支移動成功之後先 `git notes copy --for-rewrite=rebase`、再跑 `post-rewrite` hook（參數 `rebase`），只對改訊息與壓縮（丟提交本來就走 `git rebase`）。對照表寫成 git 資料夾裡的暫存檔，hook 用 `git hook run --to-stdin`（2.40 起），notes 經 `sh` 導進 stdin；兩者失敗不回滾，完成訊息說明；git 早於 2.40 而有生效的 hook 時動手前拒絕；`Undo` 不跑 hook、不動 notes。寫在 D3，D0、D4、D5、D7、D10、Risks、Non-Goals 跟著改。
- 審查第一輪 2026-12-15（Antigravity、Codex，唯讀）：Antigravity 6 Important、1 Minor，Codex 6 Important、2 Minor。採納：選取的形狀改由已載入的父提交同步算，不相鄰時沒有 `oldest`／`newest`，丟提交不算 `chain`（D2、D3）；讀原訊息的標記改成序號，避免舊的讀取清掉新的標記或開出過期的視窗（D4、D5、D9）；作者行不是 UTF-8 時拒絕（D3）；移動分支前再確認 HEAD 與進行中的操作，保證縮成分支自己的比對交換（D3、D7）；`update-ref` 結果不明時重讀分支（D3、D7）；丟提交加 `--empty=drop` 與 `-c rebase.instructionFormat=%s`，`DROP_EDITOR` 遇到 `pick` 以外的指令就放棄（D6）；`cleanMessage` 只去空格、`\t`、`\r`（D8）；壓縮預設訊息的兩個空行存進提交是一個，規格照實寫（D5）；`aidea.message` 沒人接時的清理（D8）；三個操作的 `Undo` 都查受保護分支，照 JetBrains（D6、D7）；D0 補上確認按鈕的差異、詳情欄改標未查證；視窗內容不搶 `Textarea` 的焦點（D8）；`amend!` 去掉標題後的空行（D5）；git-script 多選的等待條件（D9）；降級時只跳過多選的選單（tasks）。未採納：Antigravity 說 `commit-tree -m` 會把 `\r\n` 與行中的 `\r` 轉成 `\n`，實測 git 2.50.1 逐位元組保留（`hello\r\nworld\r\n`、`a\rb\n`、`a\r\n` 讀回都相同），所以 `rewriteBlock` 不擋 `\r`。審查提出、由 Kay 決定的兩個問題（失敗時留草稿、notes 與 `post-rewrite` hook）已決定，見上面兩條「已決定」。
- 審查第二輪 2026-12-15（Antigravity、Codex，唯讀）：兩者都是 0 Critical、3 Important；Antigravity 另有 1 Minor（4 點）。採納：`Reopen Message…` 讀目前 HEAD 與 D4 第 2 步共用 `view.prepareSeq`／`view.preparing`，git-script 的等待與連點不會競態（D11、D9）；HEAD 分離或讀不到 HEAD 時 `Reopen Message…` 照樣開窗（`head: null`），讓人複製或 `Cancel`，按 `OK` 由 `editChecks` 拒絕、草稿留著，`Commit message not applied` 那一列 `closable: false`，`Reopen Message…` 標 `safe: true`（D3、D11）；舊版 git 檢查 `post-rewrite` hook 失敗封閉，只有結束碼 1 算沒有 hook，其他是 `failed`（D3）；有草稿的 repo 不被 `GitView.show` 淘汰（`repoKeep`），清掉草稿後解除（D11）；D4 第 0 步被鎖住時 `refusedWhileLocked` 帶上 `Reopen Message…`（D4）；`rewordCommit`／`squashCommits` 的請求帶 `token`，合併提交 HEAD 的 `base` 是 `parents[0]`（D3、D4、D5）；測試版的 `sh` 帶與 `makeRun` 相同的隔離環境（D3）；接到答案後只在 shared 的值仍是同一份（`token`、`at` 相同）時清掉，過期清理對再讀到的值判斷（`clearIfSame`、`messageSweep`，D8）；`update-ref` 沒有回報成功時只看重讀的值，第三個值一律 `uncertain`，訊息列出三個雜湊並說明 notes 與 hook 沒有執行，`changed` 不再來自 `update-ref`，`Undo` 同一條規則，補上 `reference-transaction` hook 的真 repo 測試（D3、D4、D7、D10）。Antigravity 以原始位元組重測後撤回第一輪 `commit-tree -m` 會轉換 `\r\n` 的說法（第一輪是 Python `text=True` 的 universal newlines 造成的誤判），與上一條的實測一致。
- 審查第三輪 2026-12-15（Antigravity，唯讀，範圍限定）：0 Critical、2 Important、1 Minor，已修：`Reopen Message…` 開窗只看 `view.busy`、不用含 `inProgress` 的 `locked`，與 `safe: true` 一致（D4、D11）；清掉草稿時經 `clearDraft` 與 `withoutAction` 一併拿掉訊息區上的 `Reopen Message…`（D8、D11、D10）；快照的 `notice` 經 `shownNotice`，回傳帶 `current` 與 `updateRef`，`update-ref` 沒有回報成功時先比原本的 HEAD 再比新 HEAD（`Undo` 先比 `newHead`），`clearIfSame` 檢查接到的答案的 `token`、`at` 型別，git-script 的取消交 `{ message: null }`（D3、D4、D5、D7、D8、D9、D10）。
- 收尾審查留下、這次沒有處理的小項目（程式內部，不影響行為，之後有機會再整理）：
  - `repoKeep` 在 `root` 與 `busyRoot` 都是 `undefined` 時會保留 `root` 是 `undefined` 的 repo。
  - `gitflow.js` 裡改寫後比對不符的判斷有兩處重複的三元式；失敗的 `failed.command` 已由 `shownArg` 截短，不另處理。
  - 失敗指令的參數很長時（含整則訊息）由 `shownArg` 截短；它的截短門檻（超過 80 字或含換行就截成前 60 字加 `…`）沒有測試。
  - `messageview.js` 的 `current`／`previous` 由 `p.message` 初始化，不是讀 `Textarea` 的狀態。
  - `pickedInOrder` 與 `scriptSnapshot` 各排一次選取的順序，重複；`askSelection` 與 `askAncestry` 的單選分支各有一份相似的查詢。
  - `empty` 的拒絕（整理後訊息是空的）只有標題、沒有說明行；要加說明行得有新字串，需 Kay 同意。
  - `herdr-app check` 的 stranded script tasks 警告在這次之前就有。
  - `Cmd+Enter` 在不能確定的情況下會留下一個換行（`OK` 取最近一次 `change` 之前的值，D8，但這個做法沒有涵蓋所有情況）。
  - 訊息沒有改變時仍然重做整條鏈、換掉每個提交；JetBrains 怎麼處理沒有查。
  - 新舊 HEAD 相同時，完成後的 `Undo` 沒有作用。
  - `request.head` 是面板最後讀到的 `repo.head`，可能比 git 實際的 HEAD 落後一次輪詢；落後時按 `OK` 由 `editChecks` 回 `changed`，草稿留著。
  - 被取代的訊息視窗（`view.orphaned`）的 repo 不在 `repoKeep` 裡：視窗開著時連切九個 repo 才會丟訊息。
  - 訊息視窗開著時跑 git-script，視窗的 `OK` 沒有人接。
- 實機 2026-12-16：Task 7 的 git-script 與 Kay 的手動清單都通過；`Cmd+W` 關不掉提交訊息視窗；沒有實機試過的：linked worktree（git-script 讀不到 `.git` 檔，靠 `gitflow.test.mjs`）、舊版 git、超過 256 KB 的提示、被取代的視窗按 `OK`。
- tasks 7.4：Kay 2026-12-16 決定免做 `pixel-hq` 複製品與 `main` 那一輪（實機驗證就在 `pixel-hq` 本尊上做；提交訊息視窗不屬於 layout）；`main` 上沒有實機看過。
- 切 layout 會關掉視窗而不寫答案：這時 `view.pending`／`view.orphaned` 會擋住之後的提交訊息視窗直到面板重新載入（`docs/spec.md` GP-151）；解法要新字串，待 Kay 決定。
