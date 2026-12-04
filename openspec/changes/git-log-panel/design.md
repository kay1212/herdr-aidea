## Context

`aidea` 目前有三種放在 layout 裡的畫面（分頁列按鈕、右側停靠面板、一般窗格）與幾個彈窗畫面，都由 `mods/aidea/main.js` 依參數選出。這個 change 加第四種：停靠在視窗底部的 git 面板。

已確認的 Herdr 能力（讀 `gpui-kit.d.ts` 與內建 `changes` mod，2026-12-04）：

- `exec(command, args, { cwd, timeout })` 回傳 `{ code, stdout, stderr }`，用使用者真正的環境執行，輸出上限 8 MiB，`timeout` 預設 30 秒、上限 10 分鐘，程式啟動不了時 reject。沒有終端機，也不能傳環境變數。
- `h_resizable(id)` 加 `resizable_panel()`：可拖曳的橫向分欄，尺寸存在視窗裡，`on_resize` 會在拖曳結束時回報。
- `v_virtual_list`：只畫螢幕上的列；列的點擊用 `on_item_click(key)`，右鍵用 `on_item_secondary_click(key, event)`。列裡面的元素不能各自有 `on_click`。
- diff 的畫法：`changes` mod 把 `git diff` 的輸出逐行轉成列，用虛擬清單畫，新增與刪除各一種底色。
- 命令面板的條目可以直接執行 app 命令並帶參數（現有條目用 `pane.split`、`mod.open`）。
- 本機的 git 是 2.50.1。

Kay 的決定：面板放底部（像 JetBrains 的 Git 視窗）；程式放在 `mods/aidea/` 裡；暫存與提交以後是另一個面板。

## Goals / Non-Goals

**Goals**

- 在 Herdr 裡看分支、看某個分支的提交、看某個提交改了什麼。
- 切分支、checkout 某個提交、建新分支、fetch。
- 之後四批（搬移操作、reset 與推送、線圖、暫存與提交）可以直接往上加，不用重寫這一批。

**Non-Goals**

- 線圖、篩選、cherry-pick、merge、revert、reset、squash、pull、push、暫存與提交、stash、刪除或改名分支、worktree、互動式 rebase、三欄式衝突合併。
- 未經使用者選擇就處理 git 的拒絕。Smart Checkout 要使用者按了才做（D6a）。
- Force Checkout（丟掉修改直接切換），留到第 3 批。
- 遠端機器上的 repo（`exec` 的 `on` 參數）。現有的 `L.gitRoot` 也只看本機。
- 鍵盤操作清單（上下鍵移動選取）。這一批以滑鼠為主，鍵盤只有輸入框的 Enter 與 Esc。
- 分頁列的第二顆按鈕。

## Decisions

### D0 以 JetBrains 為準

Kay 的原則：行為、用詞、預設值能對齊 JetBrains 的 Git 視窗就對齊。之後幾批也適用。拿不準時先查 JetBrains 怎麼做，不自己發明。

這一批已經對齊的：切分支與建分支都從右鍵選單、選單項目的用詞（`Checkout`、`New Branch from '<name>'…`、`Checkout Revision`）、新分支預設建立後切過去、fetch 固定帶 `--prune`、切遠端分支時把落後的同名本地分支更新到遠端的位置、分支樹的分組（`HEAD`、`Local`、`Remote`）。

這一批刻意沒對齊的，以及原因：

| JetBrains 的做法 | 這一批 | 原因 |
| --- | --- | --- |
| 未提交的修改擋住切換時跳出 Smart Checkout、Force Checkout、Don't Checkout 三個選擇 | 有 Smart Checkout 與 Don't Checkout，沒有 Force Checkout；選擇顯示在面板的訊息區，不是另跳對話框 | Force Checkout 會永久丟掉修改，與第 3 批其他會丟東西的操作一起做；訊息區放得下 git 列出的完整檔案清單 |
| Smart Checkout 是 stash、切換、unstash | 用 `git switch --merge` 帶著修改切換，另留備份 | 結果相同；不必從使用者共用的 stash 清單移除東西（D6a） |
| Smart Checkout 還原修改時衝突，開合併對話框 | 顯示衝突的檔案，提供 `Keep Changes` 與 `Roll Back`，衝突檔在編輯器裡改 | 沒有三欄式合併工具 |
| 同名本地分支有自己的提交時，問「Drop Local Commits」或「Rebase onto Remote」 | 只切過去並說明 | 這兩個動作屬於第 3 批 |
| 新分支對話框有「Checkout branch」與「Overwrite existing branch」兩個勾選 | 一律建立後切過去，不覆蓋 | 這一批的輸入只有一列名稱 |
| 檔案的 diff 開在編輯區 | 開在詳情欄裡 | 編輯器元件畫不了 diff；Kay 說先試試看 |
| 分支樹有最愛（星號）、線圖、篩選 | 沒有 | 第 4 批 |

### D1 檔案配置

| 檔案 | 內容 |
| --- | --- |
| `mods/aidea/git.js` | 不匯入 Herdr 的邏輯：組 git 參數、解析輸出、分支樹、分頁範圍、切換計畫，以及 `runPlan`、`smartCheckout`、`keepChanges`、`rollBack` 這四個流程（執行 git 的函式由呼叫者傳入） |
| `mods/aidea/gitview.js` | `GitView`：畫面、狀態、右鍵選單；把 Herdr 的 `exec` 包成執行函式傳給 `git.js` 的流程 |
| `mods/aidea/main.js` | `p.role === "git"` 時用 `GitView` |
| `tests/git.test.mjs` | `git.js` 的測試；流程的部分在暫存目錄的真 repo 上跑 |

`gitview.js` 可以匯入 `lib.js`（`gitRoot`、`openFile`）與 `dock.js`（`nextContext`、`panelState`）。

### D2 layout 節點與位置

```json
{
  "id": "aidea-git-panel", "type": "column", "hidden": true, "size": { "px": 320 }, "min": 160, "max": 900,
  "children": [{ "id": "aidea-git", "type": "block", "content": { "mod": "aidea", "props": { "role": "git" } } }]
}
```

位置：從顯示目前分頁的區塊（`content.tab === "active"`）往上找第一個 `column`，把節點插在那個 `column` 裡「包含工作區的那個子節點」的正下方。這樣面板會橫跨終端機與右側 `aidea` 面板的下方。在 Kay 的 layout 裡就是 `work` 這個 `column` 的 `work-body` 與 `status` 之間。

- 右側面板先放、底部面板後放。右側面板若把工作區包進新的 `row`（`aidea-work`），那個 `row` 就是「包含工作區的子節點」。`setup.js` 現在是在動手之前就找好定位點，所以放完右側面板之後，要重新從根節點走一次到工作區的路徑，再決定底部面板插在哪裡；沿用先前找到的位置會插錯或找不到。能不能放（`missing.git`）則可以在動手前判斷，因為包一層 `row` 不會改變上面有沒有 `column`。
- 往上找不到任何 `column` 時，底部面板沒有地方放。不為了它另外包一層：包根節點是 add-to-layout 已經排除的做法。
- 中間隔著 `stack` 不影響：插入的位置在 `stack` 外面的 `column`，`stack` 本身不動。
- 不新增任何包裝節點，所以沒有尺寸搬移的問題。

替代方案：只放在終端機正下方（不跨右側面板）。沒選，因為提交清單需要寬度，而且右側面板隱藏時兩者結果相同。

### D3 顯示與隱藏

- 全域按鍵 `cmd-alt-g` → `layout.toggle:aidea-git-panel`（Herdr 的 `keys.json` 目前沒有用到這一組）。
- 命令面板新條目 `aidea: Toggle Git Panel`，`command: "layout.toggle"`、`args: { "id": "aidea-git-panel" }`，`words: "git branch log history commits checkout"`。
- layout 沒有這個節點時，按鍵與命令沒有效果。這跟 ⌥⌘E 在沒有右側面板時的現況相同，這個 change 不處理。

### D4 跟著專案走與重新整理

- `GitView.init()` 開頭 `if (checking()) return;`：`herdr-app check` 會真的執行 `init()`，不能讓它啟動計時器或執行 git。
- 面板顯示中（`panelState(layout(), "aidea-git-panel") === "shown"`）才做事；隱藏時不執行任何 git。畫面隱藏時計時器仍然會跑，所以每個計時器的開頭都要先做這個檢查。
- 所在專案用 `dock.js` 的 `nextContext` 決定，再用 `L.gitRoot` 找 repo 根目錄。與右側面板同一套規則：焦點落在沒有資料夾的 mod 窗格時不換專案。
- `gitRoot` 回傳 `null` 時畫面顯示 `Not a git repository` 與目前的資料夾，不顯示三欄。
- 每個 repo 的畫面狀態各存一份（選到的分支、收合的資料夾、選到的提交、已載入的提交，以及分支樹與提交清單各自的捲動 handle），最多保留 8 個 repo，超過時丟掉最久沒用的（`dock.js` 的 `touch` 與 `MAX_WORKSPACES`），丟掉時呼叫 handle 的 `release()`。捲動 handle 沒有「設定位置」的方法，所以不能共用一個再設回去，只能每個 repo 各持有一個。
- **目前位置的三種狀態**（`headState`）：`symbolic-ref` 成功且 `rev-parse` 成功是在分支上；`symbolic-ref` 失敗且 `rev-parse` 成功是分離 HEAD；`rev-parse` 失敗是還沒有任何提交（剛 `git init`）。第三種狀態下標題顯示分支名稱與 `no commits yet`，提交清單顯示 `No commits yet`，不執行 `git log`，不顯示錯誤。
- 重新整理的時機：面板從隱藏變顯示、換專案、自己的操作結束、視窗重新取得焦點、按面板上的重新整理按鈕。另外顯示中且視窗在前景時每 3 秒執行一次 `git for-each-ref` 與 `git rev-parse HEAD`，輸出與上次不同才更新畫面（在終端機裡切分支、提交之後面板會跟上）。
- 每次重新整理帶一個遞增的序號；結果回來時序號或 repo 已經不同就丟掉。

### D5 讀取用的 git 指令

所有讀取都加 `--no-optional-locks`，避免跟使用者在終端機裡的 git 搶鎖。`timeout` 用 10 秒。

| 用途 | 指令 |
| --- | --- |
| 分支與標籤 | `git for-each-ref --format=%(refname)%00%(objectname)%00%(*objectname)%00%(upstream:short)%00%(upstream:track)%00%(HEAD) refs/heads refs/remotes refs/tags` |
| 遠端名稱 | `git remote` |
| 目前位置 | `git symbolic-ref -q --short HEAD`、`git rev-parse -q --verify HEAD` |
| 提交清單 | `git log --format=%H%x00%P%x00%an%x00%at%x00%s%x1e -n 200 --skip=<n> <ref> --`，`<ref>` 是完整的 ref 名稱、`HEAD` 或雜湊 |
| 提交詳情 | `git show -s --format=%H%x00%P%x00%an%x00%ae%x00%at%x00%B <hash>` |
| 提交改的檔案 | `git show --format= --numstat -z --no-renames --diff-merges=first-parent <hash>` |
| 某個檔案的 diff | `git show --format= --no-ext-diff --no-textconv --no-color --diff-merges=first-parent <hash> -- <path>` |

- 欄位用 NUL、紀錄用 `%x1e` 分隔，提交訊息裡的任何字元都不會破壞解析。
- `%P`（父提交）這一批用不到畫面上，但先取回來存著，第 4 批的線圖要用。
- 合併提交一律對第一個父提交比較。
- `refs/remotes/<remote>/HEAD` 這種指標不顯示在分支樹。
- 提交清單每頁 200 筆。捲到離已載入的尾端 50 列以內時載入下一頁；回來的筆數少於 200 就表示到底了。
- 日期用 `%at`（秒）在畫面上格式化成 `YYYY/MM/DD HH:mm`，用本機時區。
- 提交清單每列的分支與標籤是把 `for-each-ref` 的結果對回去，不另外問 git。附註標籤（`git tag -a`）的 `objectname` 是 tag 物件自己的雜湊，不是它指向的提交，所以多取一欄 `*objectname`：有值就用它，沒有才用 `objectname`。

### D6 會改動 repo 的操作

| 操作 | 指令 |
| --- | --- |
| 切到本地分支 | `git switch <name>` |
| 切到遠端分支，本地沒有同名分支 | `git switch -c <name> --track refs/remotes/<remote>/<name>` |
| 切到遠端分支，本地已有同名分支，兩者是同一個提交 | `git switch <name>`，訊息與切到本地分支相同 |
| 切到遠端分支，本地已有同名分支，本地的提交遠端都有 | `git switch <name>`，接著 `git merge --ff-only refs/remotes/<remote>/<name>`，成功訊息註明本地分支已更新到遠端的位置 |
| 切到遠端分支，本地已有同名分支，本地有遠端沒有的提交 | `git switch <name>`，不動它的指向，成功訊息註明本地有幾個遠端沒有的提交 |
| checkout 某個提交 | `git switch --detach <hash>` |
| 新分支 | `git switch -c <name> <起點>`（建立後直接切過去） |
| fetch | `git fetch --all --prune`，`timeout` 120 秒 |

「本地沒有同名分支」那一列不用 `git switch --track <remote>/<name>`：遠端名稱裡有 `/` 時，git 只去掉第一個 `/` 之前的部分，會建出名稱錯誤的本地分支（遠端 `team/origin` 的 `feature/x` 會變成 `origin/feature/x`，已用 git 2.50.1 確認）。

- 遠端分支的短名稱是去掉遠端名稱那一段。遠端名稱取自 `git remote`，所以遠端名稱或分支名稱裡有 `/` 都能分對（用最長的相符遠端名稱）。
- 新分支「建立後直接切過去」是我的決定：建了不切的情況少，而且這一批沒有別的地方能對沒切過去的分支做事。
- fetch 一律加 `--prune`，與 JetBrains 相同（它的 fetch 固定帶 `--prune`，不能設定）。`--prune` 只移除遠端已經刪掉的遠端追蹤分支，不動本地分支與標籤。
- 遠端分支已有同名本地分支時的做法參考 JetBrains：不會遺失提交時把本地分支更新到遠端的位置再切過去。JetBrains 在本地有獨有提交時會問「丟掉本地提交」或「rebase 到遠端」，這兩個動作屬於第 3 批，這一批只切過去並說明。
- 判斷用哪一列：兩邊的雜湊（`parseRefs` 已經有）相同就是「同一個提交」，不用問 git。不同時執行 `git rev-list --count refs/remotes/<remote>/<name>..refs/heads/<name>`，得到本地有、遠端沒有的提交數：0 是可以快轉，大於 0 就是訊息裡要顯示的數字。不看 `upstream:track`，因為本地分支可能沒有上游，或追蹤的是別的遠端。
- `git switch` 成功而 `git merge --ff-only` 失敗時（例如未提交的修改擋住），依失敗的方式呈現，repo 停在已切換、未更新的狀態，訊息裡要寫明。
- **ref 的寫法**：`git switch` 後面的分支名稱用短名稱（`git switch` 只接受分支名稱，給完整的 `refs/heads/…` 會被拒絕）。其餘位置（`git log` 的對象、`--track` 的對象、`merge --ff-only` 的對象、新分支的起點、`rev-list` 的範圍）一律用完整的 ref 名稱或雜湊，分支與標籤同名時才不會有歧義。
- `GIT_TERMINAL_PROMPT=0`：`exec` 沒有終端機可以回答，要讓 git 直接失敗而不是等到逾時。SSH 的 passphrase 提示不受這個變數控制，靠 120 秒的 `timeout` 收尾。
- 同一時間只跑一個會改動 repo 的操作。執行中選單的項目不能按，狀態列顯示正在跑的指令。
- 新分支的名稱：面板上方出現一列輸入框，Enter 送出、Esc 取消。送出前只檢查不是空白；其餘交給 git 判斷。
- **結果的呈現**：
  - 成功：狀態列顯示一行（例如 `Switched to feature/x`），然後重新整理。
  - 失敗（結束碼不是 0、逾時、啟動不了）：面板上方出現一塊訊息區，顯示執行的指令與 git 的完整輸出，stderr 與 stdout 有內容的都顯示（有些 git 指令把關鍵訊息印在 stdout），可以捲動，按 ✕ 關掉。不截斷、不改寫 git 的訊息。失敗後也重新整理一次，因為有些失敗會留下部分結果。
- 不做任何自動補救：不 `--force`、不 `--discard-changes`；帶著修改切換只在使用者選了 Smart Checkout 時做（D6a）。
- 會改動 repo 的指令一律用 `env LC_ALL=C` 執行，讓 git 的訊息固定是英文。D6a 要從訊息判斷失敗的原因，不能受使用者的語系影響。fetch 因此是 `env LC_ALL=C GIT_TERMINAL_PROMPT=0 git fetch --all --prune`。

### D6a Smart Checkout

**什麼時候出現**：切換類的操作（切分支、Checkout Revision、新分支）的第一個指令 `git switch …` 失敗，而且 `blockedBy` 判斷是「只被已追蹤的修改擋住」。這時失敗訊息區照常顯示指令與 git 的完整訊息（裡面有會被覆蓋的檔案清單），下方多兩個按鈕：`Smart Checkout`、`Don't Checkout`。

`blockedBy` 的判斷順序（已用 git 2.50.1 確認訊息文字）：

1. stderr 含有 `untracked working tree files would be overwritten by checkout` → 被未追蹤的檔案擋住。不提供 Smart Checkout，只顯示訊息。
2. 否則 stderr 含有 `Your local changes to the following files would be overwritten by checkout` → 被已追蹤的修改擋住，提供 Smart Checkout。
3. 其他 → 不提供。

兩種同時發生時 git 會把兩段訊息都印出來，所以未追蹤的那一條要先判斷。

- `Don't Checkout`：關掉訊息區，什麼都不做。
- 快轉那一步（`git merge --ff-only`）被未提交的修改擋住時不提供，只顯示訊息。

**做法：讓 git 自己把修改帶過去，另外留一份備份。** 不用 `git stash push`／`apply`／`drop`。

前兩版的設計是「stash、切換、還原、移除 stash」。兩輪審查指出同一類問題：stash 清單是使用者與其他程式共用的，而 git 只能用位置移除 stash，「找位置」與「移除」之間清單一變就會移除到別筆，事後補救也有補不回來的情況。只要還要從共用的清單移除東西，這個問題就消不掉。所以改成不碰清單：

- `git switch --merge` 是 git 內建的「帶著修改切換」：對目前分支、工作目錄、目標分支做三方合併，一個指令完成，不經過 stash。
- 備份用 `git stash create`：它只產生一個提交物件，不改工作目錄、不改索引、不進 stash 清單。再用 aidea 自己的 ref（`refs/aidea/smart-checkout/<代號>`）指著它，這個命名空間沒有別人會動。
- 移除備份用 `git update-ref -d <ref> <雜湊>`：只有 ref 仍然指著那個雜湊時才刪，是以內容為準，不是以位置為準。

以下每一步與每一種結束方式都在暫存 repo 上用 git 2.50.1 跑過（含已暫存的修改、新增與刪除的檔案、未追蹤的檔案、中文檔名、modify/delete 衝突、從分離 HEAD 出發）。

**步驟**（全程佔用「同一時間只跑一個操作」的鎖）：

| 步驟 | 做什麼 | 失敗時 |
| --- | --- | --- |
| 1 記下出發點 | D4 的 `headState`：分支名稱可以是空的（分離 HEAD），HEAD 的雜湊一定要有 | 沒有雜湊就顯示訊息，結束 |
| 2 備份 | `git stash create "aidea: Smart Checkout from <出發點> to <目標>"`，輸出就是備份的雜湊 | 輸出是空的表示沒有修改可帶，顯示訊息，結束 |
| 3 留住備份 | `git update-ref refs/aidea/smart-checkout/<代號> <雜湊>`，代號是這次操作產生的隨機字串 | 顯示訊息，結束。repo 沒有變動 |
| 4 取消暫存 | `git diff --cached --quiet` 回傳 1 表示有已暫存的修改。這時先記下「只存在索引裡的內容」有沒有（見下），再執行 `git reset -q` | 還原索引（見下），移除備份，顯示訊息，結束 |
| 5 帶著修改切換 | 原本計畫的第一個指令加上 `--merge` | 見「步驟 5 失敗」 |
| 6 看有沒有衝突 | `git diff --name-only --diff-filter=U -z` | 有輸出就走「有衝突」 |
| 7 計畫剩下的指令 | 目前只有 `git merge --ff-only …` 這一種 | 見「已切換、更新失敗」 |
| 8 處理備份 | 沒有「只存在索引裡的內容」：`git update-ref -d refs/aidea/smart-checkout/<代號> <雜湊>`。有：不能丟，改成另存到 stash 清單（見下） | 訊息裡寫出這個 ref 的名稱，其餘照成功處理 |

- 步驟 4 的原因：有已暫存的修改時 `git switch --merge` 會拒絕（`cannot continue with staged changes`）。取消暫存只動索引，不動工作目錄的內容；暫存的狀態保存在備份裡（備份提交的第二個父提交就是當時的索引）。
- **只存在索引裡的內容**：同一個檔案可以有三個版本，HEAD、已暫存的、工作目錄的。已暫存的版本若跟工作目錄不同（`git add` 之後又改了，或 `git add` 了新檔案之後把它刪掉），那個版本只存在索引裡。取消暫存會把它從索引清掉，`git switch --merge` 帶走的是工作目錄的版本，這時再移除備份，那個版本就沒有任何地方留著了。
  - 判斷：`git diff --cached --name-only -z`（有已暫存修改的檔案）與 `git diff --name-only -z`（索引與工作目錄不同的檔案）有任何一個檔案同時出現在兩邊，就是有。這個判斷寫成 `git.js` 的 `indexOnly`。
  - 有的時候，凡是原本會「移除備份」的成功結局（步驟 8、「已切換、更新失敗」）都改成：`git stash store -m "aidea: before Smart Checkout to <目標>" <雜湊>` 把備份放進 stash 清單（只新增一筆），成功後才移除 ref；訊息多一行，說明哪些檔案的已暫存版本跟工作目錄不同、原本的狀態另存在 stash 清單的哪一筆。`git stash store` 失敗時保留 ref 並寫出名稱。
  - 「步驟 5 失敗」不受影響：那條路會用 `git read-tree` 把索引原樣還原，沒有東西遺失。
  - 沒有選擇「遇到這種情況就拒絕」：這是 `git add -p` 之後很常見的狀態，拒絕等於這些時候都不能用。
- `git switch --merge` 有衝突時結束碼仍然是 0，所以一定要做步驟 6，不能只看結束碼。
- 步驟 2 先看結束碼再看輸出：repo 原本就有未解的衝突時，`git stash create` 會以結束碼 1 失敗，但 stdout 仍然有文字（`<檔案>: needs merge`），不能把它當成雜湊。結束碼不是 0 就顯示訊息、結束。
- 步驟 4 的 `git diff --cached --quiet`：0 是沒有已暫存的修改，1 是有，其他數字是 git 本身出錯。出錯時，以及兩個 `--name-only -z` 指令失敗時，都走步驟 4 的失敗處理（移除備份、結束），不繼續往下。
- 步驟 6 用 `git diff --diff-filter=U -z` 而不是解析 git 的輸出：衝突訊息的格式隨衝突種類不同，非 ASCII 的檔名在一般輸出裡還會被跳脫。
- 任何一步失敗都不重試。

**成功之後跟原本不同的地方**（已知限制，寫進 `docs/spec.md`）：原本已暫存（`git add` 過）的修改會變成未暫存；原本已暫存的新檔案會變成未追蹤的檔案。工作目錄的內容都帶過去了，暫存的狀態不保留；已暫存的版本跟工作目錄不同時，原本的狀態會另存成一筆 stash。

**步驟 5 失敗**（結束碼不是 0）：`git switch --merge` 是在動手之前就拒絕，工作目錄不會變。例如步驟 4 取消暫存之後，原本已暫存的新檔案變成未追蹤，剛好擋住切換。

1. 再讀一次目前位置，確認與步驟 1 相同。
2. 步驟 4 有執行過的話，用 `git read-tree <雜湊>^2` 把索引還原成原本的樣子（只改索引，不動工作目錄）。
3. 移除備份。
4. 顯示步驟 5 的失敗訊息。這時 repo 與按下 Smart Checkout 之前完全相同。

第 1 項發現位置竟然變了的話，不做第 2、3 項，保留備份，訊息寫明目前的位置與備份的 ref 名稱。

**已切換、更新失敗**（步驟 7 失敗）：修改已經在步驟 5 帶到新的分支，不需要再還原。依步驟 8 的規則處理備份，訊息寫明：已切到 `<目標>`、修改已帶過來、把本地分支更新到遠端的位置失敗（附 git 的訊息）。不可以說仍在原本的分支。

**有衝突**（步驟 6）：repo 已經在目標上，衝突的檔案裡有衝突標記。不做步驟 7（索引有未合併的檔案時 `merge --ff-only` 一定失敗）。保留備份。訊息區顯示以下內容，不會自動關閉，也沒有 ✕：

- 已切到 `<目標>`；計畫裡有步驟 7 的話另外說明本地分支還沒有更新到遠端的位置。
- 帶過來的修改與目標有衝突，以及衝突的檔案。
- 兩個按鈕：
  - **`Keep Changes`**：留在目標上，自己在編輯器裡解衝突。按下後把備份放進 stash 清單（`git stash store -m "aidea: before Smart Checkout to <目標>" <雜湊>`，只會新增一筆，不會動到別筆），再移除備份的 ref。訊息改成一行，說明原本的修改另存在 stash 清單的哪一筆、解完後可以自己 `git stash drop`。`git stash store` 失敗時保留 ref，訊息寫出 ref 名稱與 `git stash apply <雜湊>`。
  - **`Roll Back`**：回到按下 Smart Checkout 之前的狀態。按鈕旁說明：切換之後另外做的修改會被丟掉。依序執行：

    | 指令 | 作用 |
    | --- | --- |
    | `git reset --hard` | 丟掉合併到一半的結果與衝突 |
    | `git switch <出發的分支>`，出發點是分離 HEAD 時 `git switch --detach <出發的雜湊>` | 回到出發點 |
    | `git restore --source=<雜湊> --worktree -- .` | 工作目錄還原成備份時的內容 |
    | `git read-tree <雜湊>^2` | 索引還原成備份時的樣子（已暫存的修改回到已暫存） |

    四個都成功才移除備份。任何一個失敗就停下來，顯示那個指令與 git 的訊息，保留備份，並寫出 ref 名稱與雜湊。實測結果：`git status`、`git diff`、`git diff --cached` 的輸出與按下之前完全相同，未追蹤的檔案也都還在。

**Herdr 在中途被關掉**：備份的 ref 會留在 `refs/aidea/smart-checkout/` 底下，不影響 repo 的運作。`docs/internals.md` 寫明怎麼列出（`git for-each-ref refs/aidea`）與取回（`git stash apply <雜湊>`）。

### D7 畫面

```
┌ Git ─ <repo 資料夾名稱> ─ 目前：<分支 或 分離於 abc1234> ───────── [Fetch] [⟳] ┐
│ （失敗訊息區，有才出現）                                                        │
│ （新分支名稱輸入列，有才出現）                                                  │
├──────────────┬───────────────────────────────────────────┬────────────────────┤
│ 🔍 搜尋分支   │ 訊息                     分支標籤  作者  日期 │ 完整訊息            │
│ HEAD         │ fix: …            [main][origin/main] kay 12/02 │ abc1234 · kay · 日期 │
│ ▾ Local      │ feat: …                              mia 12/01 │ ──────────────────  │
│   ● main ↑2  │ Merge branch …                       sam 12/01 │ src/a.js     +3 −1  │
│   ▾ feature/ │ …                                             │ src/b.js     +20    │
│       x      │                                               │                    │
│ ▾ Remote     │                                               │                    │
│   ▾ origin/  │                                               │                    │
│       main   │                                               │                    │
├──────────────┴───────────────────────────────────────────┴────────────────────┤
│ 狀態列：最近一次操作的結果，或正在執行的指令                                     │
└────────────────────────────────────────────────────────────────────────────────┘
```

- 三欄用 `h_resizable("aidea-git-cols")`，初始寬度 240、其餘、360。`on_resize` 回報三個數字，只把左欄與右欄的寬度存進 `localStorage`（`aidea.git.cols`），啟動時套回左右兩欄，中間欄一律自動填滿，視窗變寬變窄時不會跑版。縮放比例不是 1 時回報的數字單位要實機確認。
- **分支樹**：把樹攤平成列再交給虛擬清單。固定順序：`HEAD`、`Local`、`Remote`（底下每個遠端一層）。名稱裡的 `/` 分成可收合的資料夾。目前分支前面有記號；有上游時顯示 `↑n ↓m`（取自 `upstream:track`）。點分支是選取（提交清單改顯示它），點資料夾是收合或展開。搜尋框是不分大小寫的子字串比對，比對整個分支名稱，符合的分支連同它的上層資料夾都顯示，搜尋時忽略收合狀態。
- **提交清單**：虛擬清單，列高固定。訊息欄佔剩下的寬度，分支標籤靠在訊息右邊（放不下就截掉），作者 120、日期 130。合併提交（兩個以上父提交）的訊息用較淡的顏色。點一列是選取並載入詳情。
- **分批載入怎麼觸發**：虛擬清單沒有捲動事件，它的列產生函式在排版階段執行、不能要求重畫。所以列產生函式只把這次畫到的範圍記在一個普通欄位（`lastVisibleEnd`），另外由一個 250 毫秒的計時器（面板顯示中才做事）拿這個數字問 `nextPage`，需要時載入下一頁。這樣滾輪與拖曳捲軸都涵蓋得到。
- **提交詳情**：完整訊息、短雜湊、作者與信箱、日期，下面是檔案清單（路徑與新增、刪除行數；二進位檔顯示 `binary`）。點檔案時整欄換成那個檔案的 diff，上方一列是檔名、`← Files`（回到清單）與 `Open`（在編輯器打開這個檔案，用 `L.openFile`）。工作目錄裡沒有這個檔案時 `Open` 不能按；有沒有用 `exec("test", ["-f", <路徑>])` 判斷（做法同 `lib.js` 的 `hasIndex`，不受 1 MiB 與二進位檔的限制）。
- diff 的上限比照 `changes` mod：最多 1500 行、單行超過 4000 字元截斷，被截掉時最後一列說明。`git show` 的輸出沒有 `@@`（二進位檔）時顯示 `Binary file changed`。輸出超過 `exec` 的 8 MiB 上限而 reject 時顯示 `Diff is too large to show`。
- diff 的列用 `changes` mod 的做法：`@@` 一種樣式，`+`、`-` 各一種底色，左邊是行號；tab 補成空白。這段邏輯（`diffRows`）寫在 `git.js`，不從 `changes` 匯入（mod 之間不能互相匯入）。
- **右鍵選單**：自己畫的浮動選單，做法同 `treemenu.js`。按到選單外面或按 Esc 關閉。
  - 分支樹的本地分支：`Checkout`、`New Branch from '<name>'…`
  - 分支樹的遠端分支：`Checkout`（依 D6 建立或切到本地分支）、`New Branch from '<name>'…`
  - 提交清單的一列：`Checkout Revision`、`New Branch from <短雜湊>…`
  - 目前分支的 `Checkout` 不能按。
  - 在 `HEAD` 那一列、`Local`／`Remote` 標題、資料夾列上按右鍵不開選單。
- `[Fetch]` 與 `[⟳]`（重新整理）是面板標題列上的按鈕。

### D8 隱藏之後的狀態

Herdr 的文件（`~/.config/herdr-app/AGENTS.md`）寫明：mod 的畫面第一次顯示時啟動，之後只要它的區塊還在 layout 裡就一直活著，不論顯示或隱藏；隱藏時計時器照跑。所以狀態留在記憶體就夠，但每個計時器開頭都要先確認面板是顯示中才做事（D4）。因此：

- 記憶體裡保留：每個 repo 的選取、已載入的提交、捲動位置、展開的 diff。
- `localStorage` 裡保留（Herdr 重開後還在）：欄寬（`aidea.git.cols`）、每個 repo 選到的分支與收合的資料夾（`aidea.git:<root>`）。
- 選到的分支已經不存在時（被刪掉、fetch 後消失）退回 `HEAD`。

### D9 `Add to This Layout` 的擴充

`setup.js` 多一個節點（D2）與一項 `git`：

- `planSetup` 的 `added` 與 `missing` 各多一個 `git` 欄位；`complete` 改成四項都在；`landed` 多檢查 `aidea-git-panel`。
- 右側面板沒有地方放時，一樣什麼都不加（規則不變）。
- 右側面板有、底部面板沒有地方放時：其他項目照加，通知說明沒有地方放 git 面板。
- 已經有按鈕、右側面板與連結登記的 layout 再執行一次：只加底部面板。

通知文字（`setupview.js`）：

| 情況 | 標題 | 內文 | 等級 |
| --- | --- | --- | --- |
| 四項都在了 | `aidea added to <where>` | 無 | success |
| 加了東西，但有缺 | `aidea added to <where>` | 缺的每項一句，空白分隔 | warning |
| 沒有東西可加，四項都在 | `aidea is already in "<layout>"` | 無 | info |
| 沒有東西可加，但有缺 | `aidea is already in "<layout>"` | 缺的每項一句 | info |

缺的每項一句：按鈕 `No place for the button: use ⌥⌘E.`；git 面板 `No place for the git panel.`

現有的標題 `aidea panel added to …`（有面板沒按鈕時）併進第二列，改成統一的 `aidea added to …` 加內文。這是既有通知文字的變動。

`RECIPE.md` 加上底部面板的節點與手動步驟；`AGENTS.md` 的「節點內容要一致」那條把第三個節點也列進去。

### D10 測試策略

`git.js` 用 `node --test`，先寫測試再實作：

- `parseRefs`：本地、遠端、輕量標籤、附註標籤（要對到它指向的提交，不是 tag 物件）、目前分支的標記、上游與 `ahead`/`behind`、`refs/remotes/x/HEAD` 被排除、空輸出。
- `splitRemote`：遠端名稱有 `/`、兩個遠端一個是另一個的前綴。
- `buildTree`／`flattenTree`：`/` 分資料夾、同名的資料夾與分支並存（`a` 與 `a/b`）、收合、搜尋時忽略收合並保留上層。
- `parseLog`：訊息有 tab、引號、非 ASCII；沒有父提交；多個父提交；空輸出；最後一筆後面的分隔符。
- `parseNumstat`：一般檔、二進位檔（`-`）、路徑有空白與非 ASCII、空輸出。
- `diffRows`：行號、`@@`、`\ No newline at end of file`、tab、超過行數與單行長度上限時的截斷、沒有 `@@` 的輸出。
- `headState`：在分支上、分離 HEAD、還沒有任何提交。
- `blockedBy`：只被已追蹤的修改擋住、只被未追蹤的檔案擋住、兩者同時（要算成未追蹤）、其他原因。
- `checkoutPlan`：本地分支、遠端分支而本地沒有（含遠端名稱有 `/`）、遠端分支而本地有（同一個提交、可快轉、有自己的提交各一）、提交、目前分支；產生的參數裡除了 `git switch` 的分支名稱以外都是完整的 ref 名稱。
- `nextPage`：離尾端 50 列內才要、到底了不要、正在載入時不要。
- `formatDate`、`refsByCommit`。

`setup.js` 的新行為加進 `tests/setup.test.mjs`：Kay 的 layout 形狀、工作區的上一層是 `column`（右側面板包了 `row` 之後）、沒有任何 `column`、只缺底部面板、底部面板放不了而其他照加。

`runPlan`、`smartCheckout`、`keepChanges`、`rollBack` 這四個流程也放在 `git.js`，執行 git 的函式由呼叫者傳入，所以 `tests/git.test.mjs` 可以用 Node 的 `child_process` 在暫存目錄的真 repo 上跑完整流程（不碰這個 repo，也不碰 Herdr）。每一種情況都另外檢查：原本就在 stash 清單裡的兩筆沒有變動、順序不變。

- 乾淨帶過去：在目標分支、修改在工作目錄、備份的 ref 已移除、stash 清單沒有多出東西。
- 有已暫存與未暫存的修改、已暫存的新檔案：都帶過去了，內容正確。
- 已暫存的版本跟工作目錄不同（`git add` 之後把檔案改回原文；`git add` 新檔案之後刪掉它；另一個檔案觸發阻擋）：成功後 stash 清單多一筆，從那一筆取得出這些已暫存的內容，ref 已移除。只有「已暫存且工作目錄相同」的修改時不會多出 stash。
- `indexOnly`：兩個清單沒有交集、有交集、路徑有空白與非 ASCII、空輸出。
- 步驟 5 失敗（取消暫存後新檔案變成未追蹤而擋住切換；以及目標不存在）：仍在出發點，`git status`、`git diff`、`git diff --cached` 與開始前完全相同，備份已移除。
- 兩步的計畫，`switch` 成功、`merge --ff-only` 失敗：停在目標分支、修改已帶過來、回報「已切換、更新失敗」、備份已移除。
- 有衝突：結束碼是 0 也要判斷得出來；回報的衝突檔正確（含中文檔名、modify/delete 衝突）；備份還在；沒有執行計畫剩下的指令。
- 有衝突後 `Keep Changes`：stash 清單多一筆而且就是備份、ref 已移除。
- 有衝突後 `Roll Back`：回到出發點，三種輸出與開始前完全相同，未追蹤的檔案還在，備份已移除。
- 從分離 HEAD 出發：成功帶過去；有衝突後 `Roll Back` 回到同一個提交、仍是分離 HEAD。
- `Roll Back` 中途失敗（出發的分支已被刪除）：停下來、備份還在、回報失敗的指令。
- 流程進行中，另一個程式往 stash 清單新增一筆：那一筆還在。
- 同時被已追蹤的修改與未追蹤的檔案擋住：不提供 Smart Checkout。

`gitview.js` 不能單元測試。實機確認用 repo 外的暫存 git repo（幾個分支、一個本地的 bare repo 當遠端），靠截圖看畫面；右鍵選單與點擊送不出去，列成 Kay 的手動清單。

## Risks / Trade-offs

- **跨 repo 切回來時的捲動位置** → 每個 repo 各有自己的捲動 handle（D4）；若實機發現位置沒有保留，改用記下的第一個可見列加 `scroll_to_item` 還原。
- **`work` 這種 `column` 裡插入固定高度的節點，上下邊界能不能拖曳** → `min`/`max` 在右側面板是有效的，底部未驗證。實機確認；不能拖就在文件裡註明高度要改 layout 檔。
- **`exec` 逾時的回報形式不明**（reject 還是非零結束碼）→ 兩種都當成失敗處理。
- **Smart Checkout 中途停下來** → 每一種停下來的情況都在訊息裡寫明 repo 在哪裡、修改在哪裡；有衝突時提供經過測試的 `Roll Back`，不要求使用者自己打復原指令（D6a）。
- **`Roll Back` 用到 `git reset --hard`** → 只在使用者按了才執行，按鈕旁寫明會丟掉切換之後另外做的修改；原本的修改來自備份，不受影響。
- **`git switch --merge` 遇到已暫存的修改會拒絕** → 先取消暫存，失敗時用備份還原索引；成功後暫存狀態不保留，列為已知限制。
- **從 git 的英文訊息判斷失敗原因** → 用 `LC_ALL=C` 固定語系；git 改了訊息文字時最壞的結果是不出現 Smart Checkout 的按鈕，退回只顯示訊息。
- **fetch 在需要互動認證的環境會失敗** → 顯示 git 的訊息。這是已知限制，寫進 `docs/spec.md`。
- **大 repo** → 分支很多時 `for-each-ref` 每 3 秒跑一次。它只讀 ref，不走歷史；若實測超過 200 毫秒，把間隔拉長或改成只在視窗重新取得焦點時跑。
- **切分支會換掉編輯器裡開著的檔案內容** → 編輯器已有「磁碟變了就重新載入，有未存檔修改時標示衝突」的行為，不在這裡改。
- **`--diff-merges=first-parent` 需要 git 2.31 以上** → 本機 2.50.1。舊版會在詳情欄顯示 git 的錯誤訊息，不影響其他部分。
- **現有通知文字有變**（`aidea panel added to …` 取消）→ 已寫進 D9 與規格。

## Migration Plan

1. 合併後安裝（先問 Kay，安裝會重載編輯器）。
2. 備份 Kay 的 layout 到 repo 外，執行 `aidea: Add to This Layout`（只會補底部面板），在 `~/.config/herdr-app/AGENTS.local.md` 記一筆。
3. 還原：從 layout 檔移除 `aidea-git-panel` 節點（或用備份蓋回去），repo 還原後重新安裝；安裝腳本會移除 `cmd-alt-g`。

## Open Questions

- 外部審查 2026-12-04：兩位審查者，共 3 條 P1/P2 與 3 Critical、4 Important、5 Minor（有重複）。逐條在暫存 repo 與 Herdr 的型別檔上重現，全部成立，已修：附註標籤、遠端名稱含 `/` 的追蹤分支、ref 寫法、同名本地分支的三種情況、空 repo、分批載入的觸發方式、每個 repo 的捲動 handle、`checking()`、放完右側面板後重新找定位點、Smart Checkout 的判斷順序、已切換後失敗的處理、衝突檔的取得、衝突後的處理指令、stash 的辨識與移除。
- 外部審查第四輪 2026-12-04：兩位都判定可以實作。兩條實作提醒（`git stash create` 要先看結束碼、`git diff --cached --quiet` 的結束碼要分三種）已寫進 D6a。
- 外部審查第三輪 2026-12-04：一位判定可以實作（兩條 Minor：一條是 D1 的流程名稱沒對齊，已修；另一條指 proposal 仍寫 stash，查過 proposal 已是新的寫法）。另一位 1 條 P1，已重現並成立：已暫存的版本跟工作目錄不同時，取消暫存加上移除備份會讓那個版本消失。改成這種情況下把備份另存進 stash 清單。
- 外部審查第二輪 2026-12-04：一位審查者判定可以實作；另一位 3 條（1 條 P1、2 條 P2），都成立：先移除再補回的做法在回應遺失時補不回來、`stash apply` 的一般失敗被當成衝突、從分離 HEAD 出發時第一步就退出。三條的根源都是「stash、切換、還原、移除」這個做法，所以 D6a 整段改成 `git switch --merge` 加備份，不再從 stash 清單移除任何東西，也沒有 `stash apply` 這一步。

- 實機確認目前要靠 Kay 手動操作右鍵選單。若 mod 命令（`herdr-app do aidea.<命令>`，做法同現有的 `aidea.structure`）送得到 git 面板，可以加幾個命令讓切換與 Smart Checkout 能從命令列觸發；實作時確認可不可行，可行再跟 Kay 提。

- 分支樹雙擊要不要直接切分支？目前只有右鍵選單，避免誤觸。看 Kay 用了之後的意見。
- 提交詳情的 diff 是「整欄換成 diff」。底部面板高度有限，這是我的選擇；若覺得來回切換麻煩，可以改成另開一欄。
