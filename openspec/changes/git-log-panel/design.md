## Context

`aidea` 原本有三種放在 layout 裡的畫面（分頁列按鈕、右側停靠面板、一般窗格）與幾個彈窗畫面，都由 `mods/aidea/main.js` 依參數選出。這個 change 加第四種：停靠在視窗底部的 git 面板；另外讓 `aidea` 編輯器多一種唯讀分頁，用來顯示提交裡某個檔案的 diff 與該檔案在那個提交當時的內容。

已確認的 Herdr 能力（讀 `gpui-kit.d.ts` 與內建 `changes` mod，2026-12-04）：

- `exec(command, args, { cwd, timeout })` 回傳 `{ code, stdout, stderr }`，用使用者真正的環境執行，輸出上限 8 MiB，`timeout` 預設 30 秒、上限 10 分鐘，程式啟動不了時 reject。沒有終端機，也不能傳環境變數（所以要用 `env` 帶）。
- `h_resizable(id)` 加 `resizable_panel()`：可拖曳的橫向分欄，尺寸存在視窗裡，`on_resize` 會在拖曳結束時回報。
- `v_virtual_list`：只畫螢幕上的列；列的點擊用 `on_item_click(key)`，右鍵用 `on_item_secondary_click(key, event)`。列裡面的元素不能各自有 `on_click`。
- diff 的畫法：`changes` mod 把 `git diff` 的輸出逐行轉成列，用虛擬清單畫，新增與刪除各一種底色。
- 命令面板的條目可以直接執行 app 命令並帶參數（現有條目用 `pane.split`、`mod.open`）。
- `herdr-app do <mod>.<命令>` 送出的命令，每個顯示中的 mod 副本都用 `nextCommand()` 收得到；`readTextFile`／`writeTextFile` 可以讀寫本機檔案。`git-script`（D10）靠這兩項。
- `window().active` 表示 Herdr 視窗是否在前景。
- 本機的 git 是 2.50.1。

Kay 的決定：面板放底部（像 JetBrains 的 Git 視窗）；程式放在 `mods/aidea/` 裡；暫存與提交以後是另一個面板；提交的檔案 diff 開在上方的 `aidea` 編輯器分頁裡（實測時看過「整個詳情欄換成 diff」，太窄）。

## Goals / Non-Goals

**Goals**

- 在 Herdr 裡看分支、看某個分支的提交、看某個提交改了什麼。
- 切分支、checkout 某個提交、建新分支、fetch。
- 之後四批（搬移操作、reset 與推送、線圖、暫存與提交）可以直接往上加，不用重寫這一批。

**Non-Goals**

- 線圖、篩選、cherry-pick、merge、revert、reset、squash、pull、push、暫存與提交、stash 管理、刪除或改名分支、worktree、互動式 rebase、三欄式衝突合併。
- 未經使用者選擇就處理 git 的拒絕。Smart Checkout 要使用者按了才做（D6a）。
- Force Checkout（丟掉修改直接切換），留到第 3 批。
- 遠端機器上的 repo（`exec` 的 `on` 參數）。現有的 `L.gitRoot` 也只看本機。
- 鍵盤操作清單（上下鍵移動選取）。這一批以滑鼠為主，鍵盤只有輸入框的 Enter 與 Esc。
- 分頁列的第二顆按鈕。
- 在放 git 面板的那個 `column` 不能拖曳的 layout 裡調整面板的高度。這要多包一層節點，另開 change 做（見 Risks、Open Questions）。

## Decisions

### D0 以 JetBrains 為準

Kay 的原則：行為、用詞、預設值能對齊 JetBrains 的 Git 視窗就對齊。之後幾批也適用。拿不準時先查 JetBrains 怎麼做，不自己發明。

這一批已經對齊的：切分支與建分支都從右鍵選單、選單項目的用詞（`Checkout`、`New Branch from '<name>'…`、`Checkout Revision`）、新分支預設建立後切過去、fetch 固定帶 `--prune`、切遠端分支時把落後的同名本地分支更新到遠端的位置、分支樹的分組（`HEAD`、`Local`、`Remote`）、提交的檔案 diff 開在編輯區、diff 上的 `Open Repository Version`（JetBrains 的用詞）。

這一批刻意沒對齊的，以及原因：

| JetBrains 的做法 | 這一批 | 原因 |
| --- | --- | --- |
| 未提交的修改擋住切換時跳出 Smart Checkout、Force Checkout、Don't Checkout 三個選擇 | 有 Smart Checkout 與 Don't Checkout，沒有 Force Checkout；選擇顯示在面板的訊息區，不是另跳對話框 | Force Checkout 會永久丟掉修改，與第 3 批其他會丟東西的操作一起做；訊息區放得下 git 列出的完整檔案清單 |
| Smart Checkout 是 stash、切換、unstash | 用 `git switch --merge --no-overwrite-ignore` 帶著修改切換，另留備份 | 結果相同；不必從使用者共用的 stash 清單移除東西（D6a） |
| Smart Checkout 還原修改時衝突，開合併對話框 | 顯示衝突的檔案，提供 `Keep Changes` 與 `Roll Back`，衝突檔在編輯器裡改 | 沒有三欄式合併工具 |
| 同名本地分支有自己的提交時，問「Drop Local Commits」或「Rebase onto Remote」 | 只切過去並說明 | 這兩個動作屬於第 3 批 |
| 新分支對話框有「Checkout branch」與「Overwrite existing branch」兩個勾選 | 一律建立後切過去，不覆蓋 | 這一批的輸入只有一列名稱 |
| 檔案的 diff 是左右並排、可以編輯右邊的 diff 檢視器 | 編輯器裡一個唯讀分頁，上下排的 unified diff（舊行號、新行號、`+`/`-` 一欄、增刪各一種底色），上方有 `Open File` 與 `Open Repository Version` | 編輯元件不能加文字裝飾，diff 照 `changes` mod 用虛擬清單畫；並排要兩倍寬度 |
| `Open Repository Version` 在唯讀的編輯器裡打開那個版本，有語法上色 | 另一個唯讀分頁，用 diff 分頁同一套清單畫：一欄行號、沒有語法上色、最多 20000 行 | 分頁沒有編輯器狀態，編輯器的每個指令自然不作用在它上面 |
| 分支樹有最愛（星號）、線圖、篩選 | 沒有 | 第 4 批 |

### D1 檔案配置

| 檔案 | 內容 |
| --- | --- |
| `mods/aidea/git.js` | 沒有任何 import 的邏輯：組 git 參數、解析輸出、分支樹、分頁範圍、切換計畫、`blockedBy`／`indexOnly`／`headState`；diff 分頁用的 `diffRows`、`fileDiffRows`、`fileRows`、`absentAt`、`diffFailure` 與兩種分頁標題；分支樹與提交清單每列顯示的文字（`treeRowText`、`commitLabels`，畫面與 `git-script` 共用）；`git-script` 的 `parseScript`、`pickLabel`、`pickCommit`、`scriptSnapshot` |
| `mods/aidea/gitflow.js` | 只匯入 `git.js`：會改動 repo 的四個流程 `runPlan`、`smartCheckout`、`keepChanges`、`rollBack`，執行 git 的函式由呼叫者傳入 |
| `mods/aidea/gitactions.js` | 匯入 Herdr：右鍵選單、新分支輸入列、訊息區、執行操作與把流程的結果翻成訊息（`checkout`、`smart`、`keep`、`roll`、`fetchAll`），以及把 `exec` 包成執行函式的 `gitRunner` |
| `mods/aidea/gitview.js` | `GitView`：畫面、每個 repo 的狀態、重新整理、輪詢、分批載入、收 `nextCommand()` 的命令迴圈 |
| `mods/aidea/gitscript.js` | `runGitScript`：讀腳本、逐步呼叫點擊用的同一批函式、寫出結果（D10） |
| `mods/aidea/difftab.js` | 編輯器裡的 diff 分頁與整檔分頁：開分頁、讀 git、畫出來、釋放捲動 handle |
| `mods/aidea/lib.js` | 多一個 `openDiff`：寫 shared `aidea.diff`，與 `openFile` 共用同一套「由誰接手」的規則 |
| `mods/aidea/editor.js` | 收 `aidea.diff` 的要求，把 diff 分頁放進分頁列；所有依賴 `tab.state` 的指令遇到 diff 分頁自然不做事 |
| `mods/aidea/main.js` | `p.role === "git"` 時用 `GitView` |
| `tests/git.test.mjs` | `git.js` 的測試 |
| `tests/gitflow.test.mjs` | `gitflow.js` 的測試，在暫存目錄的真 repo 上跑 |
| `tests/gitscript.test.mjs` | `git-script` 的解析、比對與畫面快照 |

分工比照 `editor.js` 與 `treemenu.js`：畫面一個檔，選單與操作另一個檔；流程從 `git.js` 拆出來，讓 `git.js` 維持「沒有任何 import」。

匯入：`gitview.js` 匯入 `lib.js`（`gitRoot`、`openDiff`、`basename`）與 `dock.js`（`nextContext`、`panelState`、`touch`、`pickEviction`）；`gitactions.js` 匯入 `tree.js` 的 `menuPosition`；`difftab.js` 匯入 `gitactions.js` 的 `button`。

### D2 layout 節點與位置

```json
{
  "id": "aidea-git-panel", "type": "column", "hidden": true, "size": { "px": 320 }, "min": 160, "max": 900,
  "children": [{ "id": "aidea-git", "type": "block", "content": { "mod": "aidea", "props": { "role": "git" } } }]
}
```

位置：從顯示目前分頁的區塊（`content.tab === "active"`）往上找第一個 `column`，把節點插在那個 `column` 裡「包含工作區的那個子節點」的正下方。這樣面板會橫跨終端機與右側 `aidea` 面板的下方。在 Kay 的 layout 裡就是 `work` 這個 `column` 的 `work-body` 與 `status` 之間。

- 右側面板先放、底部面板後放。右側面板若把工作區包進新的 `row`（`aidea-work`），那個 `row` 就是「包含工作區的子節點」。`setup.js` 是在動手之前就找好定位點，所以放完右側面板之後，要重新從根節點走一次到工作區的路徑，再決定底部面板插在哪裡；沿用先前找到的位置會插錯或找不到。能不能放（`missing.git`）則可以在動手前判斷，因為包一層 `row` 不會改變上面有沒有 `column`。
- 往上找不到任何 `column` 時，底部面板沒有地方放。不為了它另外包一層：包根節點是 add-to-layout 已經排除的做法。
- 中間隔著 `stack` 不影響：插入的位置在 `stack` 外面的 `column`，`stack` 本身不動。
- 不新增任何包裝節點，所以沒有尺寸搬移的問題。代價是面板的上緣能不能拖曳取決於那個 `column` 本身：`resizable: false` 的 `column` 裡拖不動（見 Risks）。

替代方案：只放在終端機正下方（不跨右側面板）。沒選，因為提交清單需要寬度，而且右側面板隱藏時兩者結果相同。

### D3 顯示與隱藏

- 全域按鍵 `cmd-alt-g` → `layout.toggle:aidea-git-panel`（Herdr 的 `keys.json` 原本沒有用到這一組）。
- 命令面板新條目 `aidea: Toggle Git Panel`，`command: "layout.toggle"`、`args: { "id": "aidea-git-panel" }`，`words: "git branch log history commits checkout"`。
- layout 沒有這個節點時，按鍵與命令沒有效果。這跟 ⌥⌘E 在沒有右側面板時的現況相同，這個 change 不處理。

### D4 跟著專案走與重新整理

- `GitView.init()` 開頭 `if (checking()) return;`：`herdr-app check` 會真的執行 `init()`，不能讓它啟動計時器、命令迴圈或執行 git。
- **兩種「看得到」**：`shown()` 是 `panelState(layout(), "aidea-git-panel") === "shown"`；`visible()` 另外要求 `window().active !== false`（Herdr 視窗在前景）。畫面隱藏時計時器仍然會跑，所以每個計時器的開頭都先做對應的檢查：
  - 250 毫秒的 `tick`（跟隨專案、分批載入、回到可見時重新整理）只看 `shown()`。視窗在背景時打開面板（例如從命令列切換）也要載入一次，否則會停在空白；實機上就是這樣發現的。
  - 3 秒的輪詢與操作結束後的重新整理看 `visible()`：視窗在背景時不重複執行 git。
- 所在專案用 `dock.js` 的 `nextContext` 決定，再用 `L.gitRoot` 找 repo 根目錄。與右側面板同一套規則：焦點落在沒有資料夾的 mod 窗格時不換專案。
- `gitRoot` 回傳 `null` 時畫面顯示 `Not a git repository` 與目前的資料夾，不顯示三欄；情境裡沒有資料夾時顯示 `No folder`；還沒有決定過情境（剛啟動）時是空白。
- 每個 repo 的畫面狀態各存一份（選到的分支、收合的資料夾、搜尋字、選到的提交與檔案、已載入的提交、訊息區、等著衝突選擇的 Smart Checkout 結果，以及分支樹與提交清單各自的捲動 handle），最多保留 8 個 repo，超過時丟掉最久沒用的（`dock.js` 的 `touch` 與 `pickEviction`），丟掉時呼叫 handle 的 `release()`。有操作在執行、或在等 `Keep Changes`／`Roll Back` 的 repo 不丟，否則訊息與備份的資訊會消失。被丟掉的 repo 若還有非同步結果回來，用 `repo.released` 擋掉，不碰已釋放的 handle。捲動 handle 沒有「設定位置」的方法，所以不能共用一個再設回去，只能每個 repo 各持有一個。
- **目前位置的三種狀態**（`headState`）：`symbolic-ref` 成功且 `rev-parse` 成功是在分支上；`symbolic-ref` 失敗且 `rev-parse` 成功是分離 HEAD；`rev-parse` 失敗是還沒有任何提交（剛 `git init`）。第三種狀態下標題顯示分支名稱與 `no commits yet`，提交清單顯示 `No commits yet`，不執行 `git log`，不顯示錯誤。
- 重新整理的時機：從不可見變成可見（面板顯示而且視窗在前景）、換專案、自己的操作結束（只在 `visible()` 時；否則等下一次變成可見時的那次重新整理）、按面板上的 `⟳`。操作結束後的重新整理不強制重載提交清單：清單只在顯示的對象或它指向的位置變了時重載，所以 Fetch 或被拒絕的切換之後捲動位置不跳；`⟳` 才強制重載。
- 輪詢：可見、已經載入過（或上一次讀 ref 失敗）、沒有操作在執行、上一次輪詢已經回來時，每 3 秒執行一次 `git for-each-ref` 與 `git rev-parse HEAD`；讀完再確認一次 `visible()`，輸出與上次不同（或上次是錯誤）才重新整理（在終端機裡切分支、提交之後面板會跟上；第一次讀取就失敗的 repo 也靠它重試）。
- 每個 repo 的重新整理帶一個遞增的序號；結果回來時序號已經不同就丟掉。檢查的是那個 repo 自己的序號：結果回來時使用者已經換到別的 repo 也照樣寫進原本那個 repo 的狀態，因為那份狀態只屬於它。

### D5 讀取用的 git 指令

所有讀取都加 `--no-optional-locks`，避免跟使用者在終端機裡的 git 搶鎖。`timeout` 用 10 秒；面板的讀取失敗或逾時回 `{ code: -1, … }`，不丟例外。

| 用途 | 指令 |
| --- | --- |
| 分支與標籤 | `git for-each-ref --format=%(refname)%00%(objectname)%00%(*objectname)%00%(upstream:short)%00%(upstream:track)%00%(HEAD) refs/heads refs/remotes refs/tags` |
| 遠端名稱 | `git remote` |
| 目前位置 | `git symbolic-ref -q --short HEAD`、`git rev-parse -q --verify HEAD` |
| 提交清單 | `git log --format=%H%x00%P%x00%an%x00%at%x00%s%x1e -n 200 --skip=<n> <ref> --`，`<ref>` 是完整的 ref 名稱、`HEAD` 或雜湊 |
| 提交詳情 | `git show -s --format=%H%x00%P%x00%an%x00%ae%x00%at%x00%B <hash>` |
| 提交改的檔案 | `git show --format= --numstat -z --no-renames --diff-merges=first-parent <hash>` |
| 某個檔案的 diff（diff 分頁） | `git show --format= --no-ext-diff --no-textconv --no-color --diff-merges=first-parent <hash> -- <path>` |
| 某個檔案在那個提交當時的內容（整檔分頁） | `git show --no-textconv <hash>:<path>`；該提交刪除了這個檔案時改用 `<hash>^:<path>` |
| 本地比遠端多幾個提交 | `git rev-list --count refs/remotes/<remote>/<name>..refs/heads/<name>`（只在切同名遠端分支、兩邊雜湊不同時才問；走 D6 的執行函式） |
| 工作目錄裡有沒有這個檔案（`Open File` 能不能按） | `test -f <路徑>`（做法同 `lib.js` 的 `hasIndex`，不受 1 MiB 與二進位檔的限制） |

- 欄位用 NUL、紀錄用 `%x1e` 分隔，提交訊息裡的任何字元都不會破壞解析。
- `%P`（父提交）這一批用不到畫面上，但先取回來存著，第 4 批的線圖要用。
- 合併提交一律對第一個父提交比較。
- `refs/remotes/<remote>/HEAD` 這種指標不顯示在分支樹。
- 提交清單每頁 200 筆。捲到離已載入的尾端 50 列以內時載入下一頁；回來的筆數少於 200 就表示到底了。
- 日期用 `%at`（秒）在畫面上格式化成 `YYYY/MM/DD HH:mm`，用本機時區。
- 提交清單每列的分支與標籤是把 `for-each-ref` 的結果對回去，不另外問 git。附註標籤（`git tag -a`）的 `objectname` 是 tag 物件自己的雜湊，不是它指向的提交，所以多取一欄 `*objectname`：有值就用它，沒有才用 `objectname`。
- diff 分頁與整檔分頁由編輯器自己讀，以 `env LC_ALL=C git …` 在 repo 根目錄執行：`absentAt` 要從 git 的英文訊息（`exists on disk, but not in`、`does not exist in`）判斷「這個提交沒有這個檔案」。

### D6 會改動 repo 的操作

| 操作 | 指令 |
| --- | --- |
| 切到本地分支 | `git switch <name>` |
| 切到遠端分支，本地沒有同名分支 | `git switch -c <name> --track refs/remotes/<remote>/<name>` |
| 切到遠端分支，本地已有同名分支，兩者是同一個提交 | `git switch <name>`，訊息與切到本地分支相同；那個本地分支就是目前分支時 `Checkout` 不能按 |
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
- 判斷用哪一列：兩邊的雜湊（`parseRefs` 已經有）相同就是「同一個提交」，不用問 git。不同時執行 D5 的 `rev-list --count`，得到本地有、遠端沒有的提交數：0 是可以快轉，大於 0 就是訊息裡要顯示的數字。不看 `upstream:track`，因為本地分支可能沒有上游，或追蹤的是別的遠端。這個查詢走下面的執行函式（`LC_ALL=C`、60 秒），不走 10 秒的讀取路徑；失敗時訊息是 `Could not compare <名稱> with the local branch.`，不切換。
- `git switch` 成功而 `git merge --ff-only` 失敗時（例如未提交的修改擋住），repo 停在已切換、未更新的狀態，訊息寫明已經切過去。
- **ref 的寫法**：`git switch` 後面的分支名稱用短名稱（`git switch` 只接受分支名稱，給完整的 `refs/heads/…` 會被拒絕）。其餘位置（`git log` 的對象、`--track` 的對象、`merge --ff-only` 的對象、新分支的起點、`rev-list` 的範圍）一律用完整的 ref 名稱或雜湊，分支與標籤同名時才不會有歧義。
- **執行函式**（`gitactions.js` 的 `gitRunner`）：`exec("env", ["LC_ALL=C", ...env, "git", ...args], { cwd: <repo 根目錄>, timeout })`。永遠 resolve，啟動不了或逾時（`exec` reject）回 `{ code: -1, stdout: "", stderr: <說明> }`。`LC_ALL=C` 讓 git 的訊息固定是英文，D6a 要從訊息判斷失敗的原因，不能受使用者的語系影響。
- **逾時**：會改動 repo 的指令 60 秒，夠一個大 repo 在本機切換；fetch 120 秒。切換真的超過 60 秒時，畫面顯示失敗而 git 可能仍在完成，3 秒的輪詢會帶出實際的狀態。
- `GIT_TERMINAL_PROMPT=0`：只加在 fetch。`exec` 沒有終端機可以回答，要讓 git 直接失敗而不是等到逾時。SSH 的 passphrase 提示不受這個變數控制，靠 120 秒的 `timeout` 收尾。fetch 因此是 `env LC_ALL=C GIT_TERMINAL_PROMPT=0 git fetch --all --prune`。
- **同一時間只跑一個會改動 repo 的操作**：鎖（`view.busy`）是整個面板共用的，不分 repo。另外某個 repo 在等 `Keep Changes`／`Roll Back` 時，那個 repo 也算上鎖：選單項目、`Fetch`、新分支的送出都不能用，因為衝突的訊息必須留到選了其中一個為止。執行中狀態列顯示 `Running: <指令>…`。操作的本體包在 try/finally 裡，丟出例外也會釋放鎖。
- 新分支的名稱：面板上方出現一列輸入框，Enter 送出、Esc 取消。送出前只檢查不是空白；其餘交給 git 判斷。換專案時輸入列關閉。
- **結果的呈現**：
  - 成功：狀態列顯示一行，然後重新整理。文字依計畫：`Switched to <name>`、`Switched to new branch <name> tracking <remote>/<name>`、`Switched to <name> and updated it to <remote>/<name>`、`Switched to <name>. It has <n> commit(s) not on <remote>/<name> and was left where it is`、`Checked out <短雜湊>`、`Created and switched to <name>`、`Fetched all remotes`。
  - 失敗（結束碼不是 0、逾時、啟動不了）：面板上方出現一塊訊息區，標題說明結果與目前的位置，下面是執行的指令與 git 的完整輸出，stderr 與 stdout 有內容的都顯示（有些 git 指令把關鍵訊息印在 stdout），可以捲動（最高 140），按 ✕ 關掉，下一個操作開始時也會清掉。不截斷、不改寫 git 的訊息。標題：第一個 `git switch` 被已追蹤的修改擋住是 `Checkout blocked by local changes. On <位置>.`（D6a）；兩步計畫的第二步失敗是 `Switched to <位置>, but the next step failed.`；其餘是 `Failed. On <位置>.`；fetch 是 `Fetch failed.`。失敗後也重新整理一次（同樣只在可見時），因為有些失敗會留下部分結果。
  - 操作的程式本身丟出例外：訊息區標題 `The operation stopped unexpectedly. Check the repository before trying again.`，附例外的訊息，以及一行 `If Smart Checkout made a backup, git for-each-ref refs/aidea/smart-checkout lists it.`（這時不知道備份有沒有留下）。
- 不做任何自動補救：不 `--force`、不 `--discard-changes`；帶著修改切換只在使用者選了 Smart Checkout 時做（D6a）。

### D6a Smart Checkout

**什麼時候出現**：切換類的操作（切分支、Checkout Revision、新分支）的第一個指令 `git switch …` 失敗，而且 `blockedBy` 判斷是「只被已追蹤的修改擋住」。這時失敗訊息區照常顯示指令與 git 的完整訊息（裡面有會被覆蓋的檔案清單），標題是 `Checkout blocked by local changes. On <位置>.`，下方多兩個按鈕：`Smart Checkout`、`Don't Checkout`，另有 ✕。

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
- 備份用 `git stash create`：它只產生一個提交物件，不改工作目錄、不改索引、不進 stash 清單。再用 aidea 自己的 ref（`refs/aidea/smart-checkout/<代號>`，代號是時間加隨機字串）指著它，這個命名空間沒有別人會動。
- 移除備份用 `git update-ref -d <ref> <雜湊>`：只有 ref 仍然指著那個雜湊時才刪，是以內容為準，不是以位置為準。

流程寫在 `gitflow.js`，回傳純資料（`outcome`、`head`、`origin`、`failed`、`backup: { ref, hash, kept }`、`conflicts`、`indexOnly`、`storedAs`、`state`…），`gitactions.js` 只把它翻成訊息，不重新判斷 git 的狀態。每一步與每一種結束方式都在暫存 repo 上用 git 2.50.1 跑過（含已暫存的修改、新增與刪除的檔案、未追蹤的檔案、中文檔名、modify/delete 衝突、從分離 HEAD 出發、`-c`／`-c --track`／`--detach` 三種計畫）。

**步驟**（全程佔用 D6 的鎖）：

| 步驟 | 做什麼 | 失敗時 |
| --- | --- | --- |
| 1 記下出發點 | D4 的 `headState`：分支名稱可以是空的（分離 HEAD），HEAD 的雜湊一定要有 | 沒有雜湊就 `aborted`，結束 |
| 2 備份 | `git stash create "aidea: Smart Checkout from <出發點> to <目標>"`，輸出就是備份的雜湊 | 結束碼不是 0 就 `aborted`；輸出是空的表示沒有修改可帶，`nothing-to-carry` |
| 3 留住備份 | `git update-ref refs/aidea/smart-checkout/<代號> <雜湊>` | `aborted`，repo 沒有變動 |
| 4 取消暫存 | `git diff --cached --quiet` 回傳 1 表示有已暫存的修改。這時先記下「只存在索引裡的內容」（見下），再執行 `git reset -q` | 還原索引、移除備份，`aborted`；還原失敗就保留備份 |
| 5 帶著修改切換 | 原本計畫的第一個指令在 `switch` 後面加上 `--merge --no-overwrite-ignore` | `not-switched`，見「步驟 5 失敗」 |
| 6 看有沒有衝突 | `git diff --name-only --diff-filter=U -z` | 有輸出就走「有衝突」；這個指令本身失敗也走「有衝突」（見下） |
| 7 計畫剩下的指令 | 目前只有 `git merge --ff-only …` 這一種 | `switched-update-failed`，見「已切換、更新失敗」 |
| 8 處理備份 | 沒有「只存在索引裡的內容」：`git update-ref -d refs/aidea/smart-checkout/<代號> <雜湊>`。有：不能丟，改成另存到 stash 清單（見下） | 保留 ref，訊息寫出它的名稱與雜湊，其餘照成功處理 |

各種結局（`outcome`）：`done`、`switched-update-failed`、`conflicts`、`not-switched`、`nothing-to-carry`、`aborted`。

- 步驟 4 的原因：有已暫存的修改時 `git switch --merge` 會拒絕（`cannot continue with staged changes`）。取消暫存只動索引，不動工作目錄的內容；暫存的狀態保存在備份裡（備份提交的第二個父提交就是當時的索引）。
- 步驟 5 的 `--no-overwrite-ignore`：步驟 4 把已暫存的新檔案變成未追蹤；那個檔案若符合 `.gitignore`（用 `git add -f` 加入的），git 預設會直接覆蓋被忽略的檔案而不拒絕，它的已暫存版本與工作目錄相同、不算「只存在索引裡的內容」，備份會被移除，檔案就沒了。加了之後 git 拒絕（結束碼 128，檔案不動），走「步驟 5 失敗」的還原。代價：目標追蹤著一個本地被忽略的檔案時，Smart Checkout 回報不能切換，要使用者自己處理（一般的 git 會直接覆蓋）。
- **只存在索引裡的內容**（`indexOnly`）：同一個檔案可以有三個版本，HEAD、已暫存的、工作目錄的。已暫存的版本若跟工作目錄不同（`git add` 之後又改了，或 `git add` 了新檔案之後把它刪掉），那個版本只存在索引裡。取消暫存會把它從索引清掉，`git switch --merge` 帶走的是工作目錄的版本，這時再移除備份，那個版本就沒有任何地方留著了。
  - 判斷：`git diff --cached --name-only -z`（有已暫存修改的檔案）與 `git diff --name-only -z`（索引與工作目錄不同的檔案）有任何一個檔案同時出現在兩邊，就是有。這個判斷是 `git.js` 的 `indexOnly`。
  - 有的時候，凡是原本會「移除備份」的成功結局（步驟 8、「已切換、更新失敗」）都改成：`git stash store -m "aidea: before Smart Checkout to <目標>" <雜湊>` 把備份放進 stash 清單（只新增一筆），成功後才移除 ref；訊息多兩行：哪些檔案的已暫存版本跟工作目錄不同、原本的狀態存在 stash 清單的哪一筆。`git stash store` 失敗時保留 ref 並寫出名稱。
  - 「步驟 5 失敗」不受影響：那條路會用 `git read-tree` 把索引原樣還原，比對與備份相同才移除備份。
  - 沒有選擇「遇到這種情況就拒絕」：這是 `git add -p` 之後很常見的狀態，拒絕等於這些時候都不能用。
- `git switch --merge` 有衝突時結束碼仍然是 0，所以一定要做步驟 6，不能只看結束碼。
- 步驟 2 先看結束碼再看輸出：repo 原本就有未解的衝突時，`git stash create` 會以結束碼 1 失敗，但 stdout 仍然有文字（`<檔案>: needs merge`），不能把它當成雜湊。
- 步驟 4 的 `git diff --cached --quiet`：0 是沒有已暫存的修改，1 是有，其他數字是 git 本身出錯。出錯時，以及兩個 `--name-only -z` 指令失敗時，都走步驟 4 的失敗處理，不繼續往下。
- 步驟 6 用 `git diff --diff-filter=U -z` 而不是解析 git 的輸出：衝突訊息的格式隨衝突種類不同，非 ASCII 的檔名在一般輸出裡還會被跳脫。
- 任何一步失敗都不重試。
- 結果的訊息：`done` 時狀態列顯示 `Smart Checkout: on <位置> with your changes`，有另存 stash 或清理失敗時另有訊息區 `Switched to <位置> with your changes.`；`nothing-to-carry` 是 `Smart Checkout found no changes to carry. On <位置>.`；`aborted` 是 `Smart Checkout stopped before switching. On <位置>.` 加失敗的指令。保留備份的每一種訊息都寫出 ref、雜湊與 `git stash apply <雜湊>`。

**成功之後跟原本不同的地方**（已知限制，寫進 `docs/spec.md`）：原本已暫存（`git add` 過）的修改會變成未暫存；原本已暫存的新檔案會變成未追蹤的檔案。工作目錄的內容都帶過去了，暫存的狀態不保留；已暫存的版本跟工作目錄不同時，原本的狀態會另存成一筆 stash。

**步驟 5 失敗**（結束碼不是 0，`not-switched`）。`git switch --merge` 不是只在動手之前拒絕：它先把工作目錄改成目標的內容，再把修改合併回去，最後才移動 HEAD。在這段期間結束（逾時被終止、git 當掉、磁碟滿）時 HEAD 沒動，工作目錄卻已經是目標的內容，修改只剩備份裡有。所以 HEAD 沒動不能當成「什麼都沒變」，結果帶一個 `state`：

| `state` | 什麼時候 | 處理 | 訊息標題 |
| --- | --- | --- | --- |
| `interrupted` | 步驟 5 的結果是 `code === -1`（啟動不了、逾時、被終止） | 什麼都不還原、不比對，保留備份 | `Smart Checkout's switch did not finish. On <位置>; files may be partly switched. Nothing was restored.` |
| `unverified` | 重讀的位置與出發點不同（別人動了 HEAD）；或 `git read-tree <雜湊>^2` 還原索引失敗；或比對本身失敗 | 保留備份；位置變了時不還原索引 | 依原因：`HEAD moved while Smart Checkout was running: now on <位置>. Nothing was restored.`、`Smart Checkout could not switch, and restoring the staged state failed. On <位置>.`、`Smart Checkout could not switch. On <位置>. Could not check that your changes are as before.` |
| `changed` | git 自己回報失敗，還原索引之後比對發現與備份不同 | 保留備份 | `Smart Checkout could not switch. On <位置>, but your files or staged state no longer match the backup.` |
| `unchanged` | git 自己回報失敗，還原索引之後比對相同 | 移除備份（移除失敗就保留並說明） | `Smart Checkout could not switch. On <位置>, with your changes and staged state as before.` |

- 順序：先重讀位置；與步驟 1 相同才在步驟 4 有執行過時用 `git read-tree <雜湊>^2` 還原索引（只改索引，不動工作目錄），再比對。
- 比對：用 `git stash create` 對目前的狀態另做一份快照，比較它與備份的工作目錄樹（`^{tree}`）與索引樹（`^2^{tree}`），兩者都相同才算相同；快照是空的（沒有任何修改了）算不同。快照與備份用同一個方法產生，相同就表示工作目錄與索引擁有備份裡的一切。不用 `git diff --quiet <雜湊> --`：`git stash create` 會把「`git add` 之後又從工作目錄刪掉的新檔案」以已暫存的內容留在備份的工作目錄樹裡，這時 repo 明明與之前相同，`git diff` 卻回報不同（2.50.1 實測）。
- 只有 `unchanged` 說 as before；例如取消暫存之後原本已暫存的新檔案變成未追蹤、剛好擋住切換，就是這一條，這時 `git status`、`git diff`、`git diff --cached` 與按下 Smart Checkout 之前完全相同。

**已切換、更新失敗**（步驟 7 失敗，`switched-update-failed`）：修改已經在步驟 5 帶到新的分支，不需要再還原。依步驟 8 的規則處理備份，訊息標題 `Switched to <位置> with your changes, but updating it to <remote>/<name> failed.`，附 git 的訊息。不可以說仍在原本的分支。

**有衝突**（步驟 6，`conflicts`）：repo 已經在目標上，衝突的檔案裡有衝突標記。不做步驟 7（索引有未合併的檔案時 `merge --ff-only` 一定失敗）。保留備份。訊息區不會自動關閉，也沒有 ✕：

- 標題 `Switched to <位置>. Your changes conflict with it.`
- 內文：計畫裡有步驟 7 的話一行 `<位置> was not updated to <remote>/<name> yet.`；`Conflicting files:` 與衝突的檔案（列出衝突的指令本身失敗時改成 `Could not list the conflicting files:` 加那個指令的輸出，一樣提供兩個按鈕）；備份的 ref 與雜湊；一行 `Roll Back returns to <出發點> and discards anything changed after the switch.`（說明放在內文，不在按鈕旁）。
- 兩個按鈕：
  - **`Keep Changes`**：留在目標上，自己在編輯器裡解衝突。按下後把備份放進 stash 清單（`git stash store -m "aidea: before Smart Checkout to <目標>" <雜湊>`，只會新增一筆，不會動到別筆），用雜湊在 `git stash list --format=%H` 裡找出它是第幾筆（別的程式可能在這之間又 push 了一筆，所以不假設是 `stash@{0}`），再移除備份的 ref。成功的訊息標題是 `On <位置>. Your changes from before the switch are saved in the stash list as <那一筆>.`，內文一行說明解完衝突後可以自己 `git stash drop`；ref 移除失敗時多寫出原因。`git stash store` 失敗時標題 `Saving your changes to the stash list failed. On <位置>.`，保留 ref，寫出 ref 名稱、雜湊與 `git stash apply <雜湊>`。
  - **`Roll Back`**：回到按下 Smart Checkout 之前的狀態，切換之後另外做的修改會被丟掉。依序執行：

    | 指令 | 作用 |
    | --- | --- |
    | `git reset --hard` | 丟掉合併到一半的結果與衝突 |
    | `git switch <出發的分支>`，出發點是分離 HEAD 時 `git switch --detach <出發的雜湊>` | 回到出發點 |
    | `git restore --source=<雜湊> --worktree -- .` | 工作目錄還原成備份時的內容 |
    | `git read-tree <雜湊>^2` | 索引還原成備份時的樣子（已暫存的修改回到已暫存） |

    四個都成功才移除備份，狀態列顯示 `Rolled back to <位置>`。Smart Checkout 建立了分支時（新分支，或切遠端分支時建立的同名本地分支），Roll Back 不刪除它，訊息區 `Rolled back to <位置>.` 寫出 `The branch <名稱> that Smart Checkout created is still there; delete it if you do not need it.`；備份 ref 移除失敗時標題改成 `Rolled back to <位置>, but the backup ref could not be removed.`。任何一個指令失敗就停下來，標題 `Roll Back stopped at step <n> of 4. On <位置>.`，顯示那個指令與 git 的訊息，保留備份並寫出 ref 名稱、雜湊與 `git stash apply <雜湊>`。實測結果：`git status`、`git diff`、`git diff --cached` 的輸出與按下之前完全相同，未追蹤的檔案也都還在。
- **選擇只能用一次**：`keepChanges` 或 `rollBack` 一回來就清掉等待中的選擇（`repo.smart = null`），之後不論成功、失敗或畫訊息時丟出例外，按鈕都不再出現。結果是一則可以按 ✕ 關掉的一般訊息，repo 也解鎖。否則第二次按 `Roll Back` 會 `reset --hard` 並從備份還原，蓋掉第一次之後的修改。畫訊息時丟出例外的話，標題是 `<動作> ran, but its result could not be shown. Check the repository.`，仍寫出備份的 ref 與雜湊。
- Keep Changes 或 Roll Back 失敗之後沒有重試按鈕；訊息寫出備份的 ref、雜湊與 `git stash apply <雜湊>`，由使用者自己處理。這種情況很少，代價是要手動復原。

**Herdr 在中途被關掉**：備份的 ref 會留在 `refs/aidea/smart-checkout/` 底下，不影響 repo 的運作。`docs/internals.md` 寫明怎麼列出（`git for-each-ref refs/aidea`）與取回（`git stash apply <雜湊>`；要連已暫存的狀態一起還原加 `--index`）。

### D7 畫面

```
┌ Git  <repo 資料夾名稱>  <分支｜detached HEAD at abc1234｜<分支> · no commits yet> ─ [Fetch] [⟳] ┐
│ （訊息區，有才出現）                                                                │
│ （新分支名稱輸入列，有才出現）                                                      │
├──────────────┬─────────────────────────────────────────────┬────────────────────────┤
│ 🔍 搜尋分支   │ 訊息                      分支標籤  作者  日期 │ abc1234 · kay <…> · 日期 │
│ HEAD         │ fix: …            [main][origin/main] kay 12/02 │ 完整訊息                 │
│ ▾ Local      │ feat: …                              mia 12/01 │ ──────────────────────  │
│   ● main ↑2  │ Merge branch …                       sam 12/01 │ src/a.js        +3 −1   │
│   ▾ feature/ │ …                                             │ src/b.js        +20     │
│       x      │                                               │ img.png         binary  │
│ ▾ Remote     │                                               │                         │
│   ▾ origin/  │                                               │                         │
│       main   │                                               │                         │
├──────────────┴─────────────────────────────────────────────┴────────────────────────┤
│ 狀態列：最近一次操作的結果、正在執行的指令，或 repo 的路徑                            │
└─────────────────────────────────────────────────────────────────────────────────────┘
```

- **標題列**：`Git`、repo 資料夾名稱、目前位置。位置是分支名稱；分離 HEAD 時是 `detached HEAD at <短雜湊>`，用醒目的顏色；還沒有提交時是 `<分支> · no commits yet`。沒有「目前：」之類的標籤。右邊是 `[Fetch]` 與 `[⟳]`（重新整理），沒有 repo 時都不能按。
- **三欄**用 `h_resizable("aidea-git-cols")`，初始寬度 240、其餘、360；左欄可拖曳範圍 140–600，中欄至少 200，右欄 200–900。`on_resize` 回報三個數字，只把左欄與右欄的寬度存進 `localStorage`（`aidea.git.cols`），啟動時套回左右兩欄，中間欄一律自動填滿，視窗變寬變窄時不會跑版。縮放比例不是 1 時回報的數字單位沒有確認過。
- 列高一律 22（分支樹、提交清單、檔案清單）。
- **分支樹**：把樹攤平成列再交給虛擬清單。固定順序：`HEAD`、`Local`、`Remote`（底下每個遠端一層）。名稱裡的 `/` 分成可收合的資料夾。目前分支前面有 `●`；有上游時顯示 `↑n ↓m`（取自 `upstream:track`，0 不顯示）。分離 HEAD 時沒有分支帶 `●`，改成 `HEAD` 那一列前面有 `●`、文字是 `HEAD (detached at <短雜湊>)`。點分支是選取（提交清單改顯示它），點 `HEAD` 回到 `HEAD`，點資料夾或群組是收合或展開。只點一下不切換；雙擊沒有另外的作用，切換一律走右鍵選單，避免誤觸（Kay 實際用過後沒有要求改）。搜尋框是不分大小寫的子字串比對，比對整個分支名稱，符合的分支連同它的上層資料夾都顯示，搜尋時忽略收合狀態，`HEAD` 列不顯示。
- **提交清單**：虛擬清單，列高固定。訊息欄佔剩下的寬度，分支標籤靠在訊息右邊（放不下就截掉），作者 120、日期 130。本地分支、遠端分支、標籤各一種顏色，目前分支的標籤粗體。合併提交（兩個以上父提交）的訊息用較淡的顏色。分離 HEAD 時，目前所在的那個提交前面多一個實心的 `HEAD` 標籤（在分支上時由粗體的分支標籤與分支樹的 `●` 表示，不加）。點一列是選取並載入詳情。分離 HEAD 的三處標示（標題、分支樹、提交清單）是 Kay 實測 Checkout Revision 之後要求的：原本畫面上看不出切到了哪個提交。
- **分批載入怎麼觸發**：虛擬清單沒有捲動事件，它的列產生函式在排版階段執行、不能要求重畫。所以列產生函式只把這次畫到的範圍記在一個普通欄位（`lastVisibleEnd`），另外由 250 毫秒的 `tick` 拿這個數字問 `nextPage`，需要時載入下一頁。這樣滾輪與拖曳捲軸都涵蓋得到。
- **提交詳情**（右欄）：短雜湊、作者與信箱、日期，完整訊息（超過 120 高時捲動），下面是檔案清單（路徑與新增、刪除行數；二進位檔顯示 `binary`）。右欄一直是這個樣子，不換成 diff。點檔案時那一列標成選取，並以 `L.openDiff(root, { hash, path, binary })` 請 `aidea` 編輯器開 diff 分頁；換一個提交時檔案的選取清掉。
- **diff 分頁**（`difftab.js`，在 `aidea` 編輯器裡）：
  - 要求走 shared 的 `aidea.diff`（`{ root, hash, path, binary, n, at, target }`），與開檔的 `aidea.open` 共用 `lib.js` 的 `request`，所以由誰接手的規則相同：layout 有停靠面板時由它接手並顯示、切到該 repo；沒有時交給登記為該根目錄的窗格，沒有這種窗格就開新的 `aidea` 分頁。編輯器另用 `seenDiff` 記住處理過的序號，與開檔的要求互不吃掉。
  - 同一個提交的同一個檔案只有一個 diff 分頁，再要一次只是切過去。標題 `<檔名> @ <7 碼雜湊>`，同名的分頁並存時前面加一層資料夾。
  - 上方一列：repo 內的完整路徑、短雜湊、`Open File`、`Open Repository Version`，兩個按鈕都有框。沒有麵包屑列。`Open File` 在同一個編輯器以一般分頁打開工作目錄裡的該檔案；載入時以 `test -f` 判斷，工作目錄裡沒有時不能按，滑鼠移上去顯示 `This file is not in the working tree now`（看舊提交時常見）。
  - 內容：unified diff 用虛擬清單畫。左邊兩欄是舊行號與新行號，接著一欄 `+` 或 `-`；`@@` 一種樣式；新增與刪除列用主題的 `ansi2`／`ansi1` 加透明度 `55`（十六進位，約三分之一）當底色。`changes` mod 用的 `18` 太淡，Kay 實測後加深。等寬字、與編輯器相同的字級，tab 補成空白，過長的行橫向捲動，右邊有垂直捲軸。每個分頁各自持有捲動 handle，切換分頁不會把一個的位置帶到另一個。
  - 上限比照 `changes` mod：最多 1500 行、單行超過 4000 字元截斷，被截掉時最後一列說明。
  - 二進位與空的 diff：檔案清單由 numstat 標成二進位（`-`）的檔案顯示 `Binary file changed`；其他沒有 `@@` 的輸出（空檔案、只改權限）顯示 `No text diff`。沒有 `@@` 不一定是二進位，所以不用它判斷。
  - 讀取失敗：`exec` reject 而訊息提到 `too large`、`exceed` 或 `MiB` 時顯示 `Diff is too large to show`（8 MiB 上限的實際訊息沒有確認過），其他照原文顯示；`git show` 結束碼不是 0 時顯示 git 的訊息。讀完之前顯示 `Loading…`。
  - **`Open Repository Version`**（Kay 要求的第二個按鈕）：另開一個唯讀的整檔分頁（`mode: "file"`），標題 `<檔名> (<短雜湊>)`，內容是 D5 的 `git show <hash>:<path>`，一欄行號、沒有語法上色，上方標 `at <短雜湊> · read-only` 並保留 `Open File`。該提交刪除了這個檔案（`absentAt`）時改顯示父提交裡的內容，標 `before <短雜湊>`。空檔顯示 `Empty file`，二進位檔顯示 `Binary file`。最多 20000 行，超過時最後一列說明還有幾行沒顯示；最長一行用逐列累計算出，不把所有列展開成函式參數（十幾萬行時會超過參數上限）。讀取失敗的訊息用 `File` 開頭而不是 `Diff`。
  - 兩種分頁都沒有檔案路徑與編輯器狀態：⌘S、尋找與取代、跳到行、檔案結構、補全、跳到定義、找引用、行操作、複製路徑都不做事；不檢查磁碟、不進最近開啟的檔案與上一頁／下一頁的歷史、不存進分頁清單（Herdr 重開後不會回來）。它們屬於該 repo 的工作區，停靠面板丟掉工作區時一起釋放捲動 handle。
- **右鍵選單**：自己畫的浮動選單，做法同 `treemenu.js`，寬 260、項目高 24，位置換算用 `tree.js` 的 `menuPosition`（除以縮放比例）。按到選單外面或按 Esc 關閉。
  - 分支樹的本地分支：`Checkout`、`New Branch from '<name>'…`
  - 分支樹的遠端分支：`Checkout`（依 D6 建立或切到本地分支）、`New Branch from '<name>'…`
  - 提交清單的一列：`Checkout Revision`、`New Branch from <短雜湊>…`
  - 目前分支的 `Checkout` 不能按；遠端分支的同名本地分支就是目前分支、而且兩者是同一個提交時，遠端分支的 `Checkout` 也不能按。D6 的鎖在時所有項目都不能按。
  - 在 `HEAD` 那一列、`Local`／`Remote` 標題、遠端名稱列、資料夾列上按右鍵不開選單。
- **訊息區**：在標題列下方。標題一行，內文最高 140、可以捲動，按鈕在下方。衝突的訊息沒有 ✕。

### D8 隱藏之後的狀態

Herdr 的文件（`~/.config/herdr-app/AGENTS.md`）寫明：mod 的畫面第一次顯示時啟動，之後只要它的區塊還在 layout 裡就一直活著，不論顯示或隱藏；隱藏時計時器照跑。所以狀態留在記憶體就夠，但每個計時器開頭都要先確認面板是顯示中才做事（D4）。因此：

- 記憶體裡保留：每個 repo 的選取（分支、提交、檔案）、搜尋字、已載入的提交、捲動位置、訊息區與等待中的衝突選擇。diff 分頁在編輯器裡，跟著編輯器的工作區走，不屬於面板的狀態。
- `localStorage` 裡保留（Herdr 重開後還在）：欄寬（`aidea.git.cols`）、每個 repo 選到的分支與收合的資料夾（`aidea.git:<root>`）。選取的提交、選取的檔案、捲動位置不存；diff 分頁也不存進編輯器的分頁清單。
- 選到的分支已經不存在時（被刪掉、fetch 後消失）退回 `HEAD`，並存回去。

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

`git.js` 用 `node --test`（`tests/git.test.mjs`），先寫測試再實作：

- `parseRefs`：本地、遠端、輕量標籤、附註標籤（要對到它指向的提交，不是 tag 物件）、目前分支的標記、上游與 `ahead`/`behind`、`refs/remotes/x/HEAD` 被排除、空輸出。
- `splitRemote`：遠端名稱有 `/`、兩個遠端一個是另一個的前綴。
- `buildTree`／`flattenTree`：`/` 分資料夾、同名的資料夾與分支並存（`a` 與 `a/b`）、收合、搜尋時忽略收合並保留上層。
- `parseLog`：訊息有 tab、引號、非 ASCII；沒有父提交；多個父提交；空輸出；最後一筆後面的分隔符。
- `parseNumstat`：一般檔、二進位檔（`-`）、路徑有空白與非 ASCII、空輸出。
- `diffRows`／`fileDiffRows`：舊行號與新行號、`@@`、`\ No newline at end of file`、tab、超過行數與單行長度上限時的截斷、沒有 `@@` 的輸出依 numstat 分成 `Binary file changed` 與 `No text diff`。
- `fileRows`／`absentAt`：空檔、二進位、超過 20000 行、該提交刪除了檔案時的訊息；`diffFailure`。
- `headState`：在分支上、分離 HEAD、還沒有任何提交。
- `blockedBy`：只被已追蹤的修改擋住、只被未追蹤的檔案擋住、兩者同時（要算成未追蹤）、其他原因。
- `indexOnly`：兩個清單沒有交集、有交集、路徑有空白與非 ASCII、空輸出。
- `checkoutPlan`：本地分支、遠端分支而本地沒有（含遠端名稱有 `/`）、遠端分支而本地有（同一個提交、可快轉、有自己的提交各一）、提交、目前分支；產生的參數裡除了 `git switch` 的分支名稱以外都是完整的 ref 名稱。
- `nextPage`：離尾端 50 列內才要、到底了不要、正在載入時不要。
- `formatDate`、`refsByCommit`。

`setup.js` 的新行為加進 `tests/setup.test.mjs`：Kay 的 layout 形狀、工作區的上一層是 `column`（右側面板包了 `row` 之後）、沒有任何 `column`、只缺底部面板、底部面板放不了而其他照加。

`gitflow.js` 的四個流程（`tests/gitflow.test.mjs`）：執行 git 的函式由呼叫者傳入，所以可以用 Node 的 `child_process`（同樣帶 `LC_ALL=C`）在暫存目錄的真 repo 上跑完整流程，不碰這個 repo，也不碰 Herdr。每一種情況都另外檢查：原本就在 stash 清單裡的兩筆沒有變動、順序不變。

- 乾淨帶過去：在目標分支、修改在工作目錄、備份的 ref 已移除、stash 清單沒有多出東西。`-c <name> <start>`、`-c <name> --track <ref>`、`--detach <hash>` 三種計畫各一個。
- 有已暫存與未暫存的修改、已暫存的新檔案：都帶過去了，內容正確。
- 已暫存的版本跟工作目錄不同（`git add` 之後把檔案改回原文；`git add` 新檔案之後刪掉它；另一個檔案觸發阻擋）：成功後 stash 清單多一筆，從那一筆取得出這些已暫存的內容，ref 已移除。只有「已暫存且工作目錄相同」的修改時不會多出 stash。
- 步驟 5 被 git 拒絕（取消暫存後新檔案變成未追蹤而擋住切換；目標不存在）：`unchanged`，仍在出發點，`git status`、`git diff`、`git diff --cached` 與開始前完全相同，備份已移除。
- 已暫存、又被忽略的新檔案（`git add -f`），目標追蹤同名檔案：`--no-overwrite-ignore` 讓 git 拒絕，檔案內容與暫存狀態都與之前相同。
- 步驟 5 的程序被終止（執行函式回 `code: -1`）：`interrupted`，備份 ref 仍在並指著備份。步驟 5 的程序在改了工作目錄之後才失敗（用包起來的執行函式模擬）：`changed`，備份還在，不說 as before。
- 兩步的計畫，`switch` 成功、`merge --ff-only` 失敗：停在目標分支、修改已帶過來、回報「已切換、更新失敗」、備份已移除。
- 有衝突：結束碼是 0 也要判斷得出來；回報的衝突檔正確（含中文檔名、modify/delete 衝突）；備份還在；沒有執行計畫剩下的指令。
- 有衝突後 `Keep Changes`：stash 清單多一筆而且就是備份、ref 已移除。
- 有衝突後 `Roll Back`：回到出發點，三種輸出與開始前完全相同，未追蹤的檔案還在，備份已移除。
- 從分離 HEAD 出發：成功帶過去；有衝突後 `Roll Back` 回到同一個提交、仍是分離 HEAD。
- `Roll Back` 中途失敗（出發的分支已被刪除）：停下來、備份還在、回報失敗的指令。
- 流程進行中，另一個程式往 stash 清單新增一筆：那一筆還在。
- 同時被已追蹤的修改與未追蹤的檔案擋住：不提供 Smart Checkout。

`gitview.js`、`gitactions.js`、`difftab.js` 匯入 Herdr，不能單元測試，用 `herdr-app check` 確認載入。實機確認在 repo 外的暫存 git repo 上進行，三種方式：截圖看畫面；Kay 實際點擊；`git-script`。

**`git-script`**（`aidea.git-script`，`gitscript.js`）：右鍵選單與點擊用指令送不出去，原本只能列成 Kay 的手動清單。Kay 認為切換、新分支、Fetch、Smart Checkout 應該能自己測，所以在產品程式裡加一個沒有按鍵的命令當測試掛鉤：

- `herdr-app do aidea.git-script` 送給每個顯示中的 aidea；`GitView` 的 `nextCommand()` 迴圈只認 `git-script` 與 `focus`，其他命令（編輯器的也會送到這裡）一律不理。迴圈裡的例外被接住，不會讓迴圈結束。
- 面板顯示中、有目前 repo、沒有操作在執行時，讀那個 repo 的 `.git/aidea-script.json`，依序重演點分支、點提交、點檔案、選右鍵選單項目、填或取消新分支名稱、按訊息區或標題列的按鈕、輸入分支搜尋。每一步呼叫點擊時呼叫的同一個函式（原本寫在畫面裡的點擊處理因此改成具名函式，畫面與腳本共用），所以只做得到選單與按鈕本來就做得到的事；不執行其他 git 指令，不讀寫 `.git` 裡這兩個檔案以外的檔案。
- 每一步之後等面板靜止（連續兩次 100 毫秒的檢查都沒有操作在執行、重新整理已讀完、清單與詳情不在載入；最多 30 秒），把每一步的結果與畫面快照（取自 `render()` 畫的同一份狀態）寫進 `.git/aidea-script.out.json`。一步失敗就停，之後的步驟記成略過。面板在執行途中被隱藏時停止。執行中再送一次被忽略。
- 視窗在背景時，操作結束後的重新整理不會發生（D4），快照裡的位置可能是舊的；腳本要在操作後加一步 `Refresh`。
- 代價：約一百行與一個要維護的命令面；用不到時可以整個移除，不影響其他行為。

## Risks / Trade-offs

- **在 `resizable: false` 的 `column` 裡，git 面板的上緣拖不動** → 實機確認：節點放在既有的 `column` 裡、不包任何節點（D2），面板的高度能不能拖取決於那個 `column`。靜態檢查五個 layout 檔，有三個是這種情況。高度要改 layout 檔的 `size.px`。另開 change 處理（Open Questions）。
- **跨 repo 切回來時的捲動位置** → 每個 repo 各有自己的捲動 handle（D4）；實機還沒試過切到另一個 repo 再切回來。若位置沒有保留，改用記下的第一個可見列加 `scroll_to_item` 還原。
- **`exec` 逾時的回報形式不明**（reject 還是非零結束碼，git 有沒有被終止）→ 兩種都當成失敗處理；Smart Checkout 的切換逾時一律保留備份（D6a `interrupted`）。若 `exec` 逾時而 git 沒被終止，`interrupted` 的訊息可能在 git 稍後完成後變得不準。
- **Smart Checkout 中途停下來** → 每一種停下來的情況都在訊息裡寫明 repo 在哪裡、備份在哪裡；只有比對過與備份相同才說 as before；有衝突時提供經過測試的 `Roll Back`，不要求使用者自己打復原指令（D6a）。切換被中斷、快轉失敗、Roll Back 失敗這三條路只在真 repo 的測試裡走過，沒有在實機上發生過。
- **`Roll Back` 用到 `git reset --hard`** → 只在使用者按了才執行，訊息內文寫明會丟掉切換之後另外做的修改；原本的修改來自備份，不受影響；選擇只能用一次（D6a）。
- **`git switch --merge` 遇到已暫存的修改會拒絕** → 先取消暫存，失敗時用備份還原索引；成功後暫存狀態不保留，列為已知限制。
- **`--no-overwrite-ignore` 比 git 預設保守** → 目標追蹤著本地被忽略的檔案時 Smart Checkout 回報不能切換，要使用者自己處理。
- **從 git 的英文訊息判斷失敗原因** → 用 `LC_ALL=C` 固定語系；git 改了訊息文字時最壞的結果是不出現 Smart Checkout 的按鈕，退回只顯示訊息。
- **fetch 在需要互動認證的環境會失敗** → 顯示 git 的訊息。這是已知限制，寫進 `docs/spec.md`。
- **大 repo** → 分支很多時 `for-each-ref` 每 3 秒跑一次。它只讀 ref，不走歷史；還沒有在大 repo 上量過，若實測超過 200 毫秒，把間隔拉長或改成只在視窗重新取得焦點時跑。
- **切分支會換掉編輯器裡開著的檔案內容** → 編輯器已有「磁碟變了就重新載入，有未存檔修改時標示衝突」的行為，不在這裡改。
- **`--diff-merges=first-parent` 需要 git 2.31 以上** → 本機 2.50.1。舊版會在詳情欄與 diff 分頁顯示 git 的錯誤訊息，不影響其他部分。
- **縮放比例不是 1** → 欄寬的 `on_resize` 單位與右鍵選單的位置換算都沒有在縮放不是 1 時確認過。
- **`git-script` 是產品程式裡的測試掛鉤** → 只能做 UI 本來就能做的事、只作用在面板目前的 repo、只讀寫 `.git` 裡的兩個檔案（D10）。兩個顯示中的 `GitView` 副本會各跑一次腳本。
- **現有通知文字有變**（`aidea panel added to …` 取消）→ 已寫進 D9 與規格。

## Migration Plan

1. 合併後安裝（先問 Kay，安裝會重載編輯器）。
2. 備份 Kay 的 layout 到 repo 外，執行 `aidea: Add to This Layout`（已有按鈕、右側面板與連結登記的 layout 只會補底部面板），確認只多了 `aidea-git-panel`，在 `~/.config/herdr-app/AGENTS.local.md` 記一筆。2026-12-04 在 Kay 的 layout 依此執行：只加了 `aidea-git-panel`，位置在 `work-body` 與 `status` 之間。
3. 還原：從 layout 檔移除 `aidea-git-panel` 節點（或用備份蓋回去），repo 還原後重新安裝；安裝腳本會移除 `cmd-alt-g`。

## Open Questions

- 外部審查 2026-12-04：兩位審查者，共 3 條 P1/P2 與 3 Critical、4 Important、5 Minor（有重複）。逐條在暫存 repo 與 Herdr 的型別檔上重現，全部成立，已修：附註標籤、遠端名稱含 `/` 的追蹤分支、ref 寫法、同名本地分支的三種情況、空 repo、分批載入的觸發方式、每個 repo 的捲動 handle、`checking()`、放完右側面板後重新找定位點、Smart Checkout 的判斷順序、已切換後失敗的處理、衝突檔的取得、衝突後的處理指令、stash 的辨識與移除。
- 外部審查第四輪 2026-12-04：兩位都判定可以實作。兩條實作提醒（`git stash create` 要先看結束碼、`git diff --cached --quiet` 的結束碼要分三種）已寫進 D6a。
- 外部審查第三輪 2026-12-04：一位判定可以實作（兩條 Minor：一條是 D1 的流程名稱沒對齊，已修；另一條指 proposal 仍寫 stash，查過 proposal 已是新的寫法）。另一位 1 條 P1，已重現並成立：已暫存的版本跟工作目錄不同時，取消暫存加上移除備份會讓那個版本消失。改成這種情況下把備份另存進 stash 清單。
- 外部審查第二輪 2026-12-04：一位審查者判定可以實作；另一位 3 條（1 條 P1、2 條 P2），都成立：先移除再補回的做法在回應遺失時補不回來、`stash apply` 的一般失敗被當成衝突、從分離 HEAD 出發時第一步就退出。三條的根源都是「stash、切換、還原、移除」這個做法，所以 D6a 整段改成 `git switch --merge` 加備份，不再從 stash 清單移除任何東西，也沒有 `stash apply` 這一步。

另開 change 處理：

- git 面板的高度在放它的那個 `column` 是 `resizable: false` 的 layout 裡拖不動（`herdr-skillshare`、`main`、`pixel-hq`；`terminals` 與 `win98` 可以拖，靜態檢查五個 layout 檔得知）。Kay 決定另開 change 做，這個 change 沒有改。提議的做法：那個 `column` 不能拖時，把定位點與 git 面板一起包進一個新的可拖曳 `column`（例如 `aidea-git-split`）。要改 layout-setup 規格的「不新增包裝節點」、手動改 Kay 的 layout、由 Kay 實機拖一次確認；已經加過的 layout 不會被命令自動搬遷。

Smart Checkout 與流程，留著沒改的：

- 切換前的狀態比對成 `unchanged` 時說 as before，但若原本已暫存的新檔案已經從工作目錄消失（內容仍在索引裡），這句話不完全準確。
- `interrupted` 與 `changed` 建議的 `git stash apply <雜湊>` 對 git 已經改寫過的檔案會拒絕；訊息沒有提到 `--index` 或用 `<雜湊>^2` 取回已暫存的狀態。
- intent-to-add（`git add -N`）的項目不會被保留。
- `keepChanges`／`rollBack` 若在 git 跑過之後、回到畫面層之前就丟出 JS 例外，`crashNotice` 會因為等待中的選擇還在而把兩個按鈕再顯示一次。
- `git stash store` 失敗（Keep Changes）或 `reset --hard` 在第一步就失敗（Roll Back）時其實什麼都沒動，選擇卻已經關閉；要不要在這兩種情況保留選擇，等 Kay 決定。
- `update-ref` 建立備份時沒有帶舊值 `""`，代號重複時會蓋掉既有的備份 ref（代號是時間加隨機字串，實際上不會重複）。
- `conflicts` 同時代表「有衝突」與「列不出衝突」（`conflicts` 空、`failed` 有值），畫面已分開處理；分成兩個 outcome 會更清楚。
- `stash store` 成功而 `stash list` 失敗時 `storedAs` 是 `null`，畫面退回顯示備份的雜湊。
- 沒有 Roll Back 在 `restore` 或 `read-tree` 那一步失敗的測試。
- `gitflow.js` 開頭的註解寫的是做了什麼，不是為什麼。

面板，留著沒改的：

- `sortNodes` 用依語系而定的 `localeCompare` 排序分支。
- 同名本地分支就是目前分支、但與遠端不同時，`Checkout` 的說明文字要再對照 JetBrains 的用詞。
- `diffRows` 對任何沒有 `@@` 的輸入都回 `Binary file changed`；呼叫端 `fileDiffRows` 先擋掉了，直接用 `diffRows` 的地方要注意。
- 快轉前的 `rev-list --count` 走 60 秒的寫入執行函式，不是 10 秒的讀取路徑。
- 別的 repo 有操作在執行而這裡的動作都不能按時，沒有狀態文字說明原因。
- 選單或新分支輸入列關閉後焦點留在面板；要對照 JetBrains 再決定。
- `begin()` 裡的 `cx.notify()` 若丟出例外，鎖不會釋放（理論上）。
- 操作結束時面板剛好隱藏不到 250 毫秒，那次重新整理會略過；下次變成可見時補上。
- 第一次 `gitRoot` 查詢還沒回來時，畫面會短暫顯示 `No folder`；`docs/spec.md` GP-06 沒有寫剛啟動時的空白狀態。
- 整體審查表中「hook-failure wording」一項列為不改；原始表格沒有留下細節。

`Add to This Layout`，留著沒改的：

- `tests/setup.test.mjs` 的「只加底部面板」與另一個測試幾乎重複；要嘛斷言 `added`，要嘛刪掉。
- layout 已有右側面板但沒有工作區區塊時，通知說 `No place for the git panel.`，正確但有點怪。

diff 分頁，留著沒改的：

- 停靠面板在 diff 分頁是目前分頁時存檔，存下的 `active` 是 0（Herdr 重開後回到第一個檔案分頁）。
- `difftab.js` 從 `gitactions.js` 匯入 `button`，每個編輯器副本都會載入 git 操作的模組。
- `Open File` 能不能按只在載入時判斷一次，之後檔案出現或消失不會更新；存檔時略過 diff 分頁的對應沒有測試。
- 整檔分頁的行號欄比需要的寬。
- 在根提交上 `absentAt` 成立時會退回讀 `<雜湊>^`，而根提交沒有父提交，顯示的錯誤難懂。
- `actedNotice` 那條路（動作跑完但畫訊息失敗）沒有寫進 `docs/internals.md` 與 `docs/spec.md`。

`git-script`，留著沒改的：

- 腳本的 `{ "name": null }`（`closeBranchBar`）會把鍵盤焦點移到 git 面板。
- 兩個顯示中的 `GitView` 副本會各跑一次腳本。

文件，留著沒改的：

- `docs/spec.md` LS-01 的驗證附註保留了既有 layout 名稱 `pixel-hq`。
- `RECIPE.md` 的 `gpui-kit` 匯入清單少了 `image`。

沒有在實機上試過的（只有單元測試、真 repo 的流程測試或程式閱讀）：

- 切換逾時或被中斷（`interrupted`）、切換之後快轉失敗、Roll Back 中途失敗、`exec` 逾時時的實際回報形式與 git 是否被終止。
- 分支很多的 repo 上 `for-each-ref` 的耗時；在終端機切分支之後面板跟上所需的時間沒有另外量。
- 縮放比例不是 1：欄寬的存取、右鍵選單的位置。
- 隱藏再顯示後狀態保留、切到另一個 repo 再切回來的捲動位置、第九個 repo 讓最舊的被丟掉、欄寬在 Herdr 重開後套回。
- 衝突選擇等待中時換專案再回來、Herdr 在 Smart Checkout 中途被關掉。
- 不是 git repo 的畫面、剛 `git init` 的 repo、二進位檔與只改權限的檔案的 diff 分頁、超過 8 MiB 的 diff、整檔分頁的 20000 行上限。
- 選單開著時在另一列按右鍵、Esc 關閉選單與新分支輸入列（腳本用的是同一個函式，不是真的按鍵）。
- 沒有停靠面板的 layout 裡由窗格接手 diff 分頁；各 diff 分頁的捲軸以元素 id 配對是否會互相影響；`focus` 命令是否送得到每一個 mod 副本。
