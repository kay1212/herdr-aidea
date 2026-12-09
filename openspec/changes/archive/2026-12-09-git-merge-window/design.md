## Context

2a（`git-apply-changes`）做完之後，衝突檔案只能整個檔案選一邊，或在編輯器裡手改衝突標記。這個 change 加上 JetBrains 那種三方合併視窗。

**JetBrains 的做法**（讀 intellij-community 原始碼查到的）：

- `GitMergeUtil.loadMergeData` 用 `git show :1:<檔案>`、`:2:`、`:3:` 讀共同祖先、Yours、Theirs，不讀工作目錄裡帶衝突標記的檔案。衝突種類由哪幾個 stage 存在決定。unstash 的衝突會把兩邊對調。
- `ComparisonManagerImpl.mergeLines` 用自己的逐行比較（`ByLine.merge`）切出區塊，每塊帶一個衝突類型；沒有用 git 合好的結果。分類規則所在的檔案這次沒讀到。
- 左右唯讀，只有中間能編輯（`FORCE_READ_ONLY_CONTENTS = [true, false, true]`）。
- 「自動套用不衝突的修改」是設定，預設關閉（`MERGE_AUTO_APPLY_NON_CONFLICTED_CHANGES = false`）；工具列有 `Apply Non-Conflicting Changes` 的左、全部、右三顆，另有魔杖（`Diff.MagicResolveConflicts`）。

**Herdr 這邊的條件**（都查過文件或現有程式）：

- `openOverlay({ kind: "window" })`：獨立視窗，不調暗背景，可拖動，`key` 記住位置，Esc 交給 mod 自己處理，寬高可以是視窗的比例。切換 layout 會關掉視窗。`kind: "dialog"` 的 Esc 由 Herdr 直接關，mod 攔不到，所以不用它。
- 編輯器元件不能替指定的行上底色，也不回報每一行的螢幕位置（`docs/spec.md`「LM 元件限制」）。所以中間欄不能是一整個可打字的編輯器：左右對不齊，區塊也標不出來。唯讀的列可以上底色，diff 分頁就是這樣畫的。
- `v_virtual_list` 的列高可以是一個數字或逐列的陣列。**列的繪製函式裡不能註冊任何事件處理器，也不能建立狀態**（`gpui-kit.d.ts`：`on_click` 等在裡面呼叫會丟例外）；清單只有 `on_item_click(key)`，不給滑鼠位置。包住清單的外層元件可以有 `on_mouse_down`，事件帶 `local_position` 與 `bounds`。agita 的三個清單都是用 `on_item_click`。
- `exec` 的輸出上限是 8 MiB（`herdr.d.ts`）。`readTextFile` 只讀 UTF-8、上限 1 MiB，檔案不存在回 `null`，其他情況丟例外。`writeTextFile(path, text, expected)` 只在磁碟上的內容仍等於 `expected` 時寫入。編輯器開著同一個檔案時，沒有未存的修改就會自動重讀。
- 彈出的畫面都是 `aidea` 這個 mod 自己，用 `props.view` 分流（`search`、`setup`、`confirm`），不需要新的 mod 資料夾。
- `ConfirmView` 的說明文字是單行、過長截斷；刪除確認用的視窗是 420×170。
- 事件的位置與 `bounds` 是視窗像素，要先除以 `settings().zoom` 才能跟程式裡寫的寬度比（`gitactions.js` 的右鍵選單就是這樣做）；`local_position` 與 `bounds` 可能不存在。
- 畫面被 Herdr 關掉時，它的計時器與還沒做完的非同步流程會被取消，但已經啟動的 `exec` 會繼續跑完。預設匯出的 View 可以實作 `close(cx)`；`main.js` 目前沒有轉給各個畫面。
- 面板裡衝突期間的按鈕與流程（`conflictRows`、`progressPanel`、`acceptFlow`、`continueFlow`、`endFlow`、`doneFlow`、`stashFlow`、`keep`、`roll`、訊息區按鈕）直接看 `view.busy`，不經過 `locked()`；`settleLoaded` 直接設定 `view.busy`，不經過 `begin`／`finish`。

**在 git 2.50.1 上實測過的行為**：

- `git diff <blob> <blob>` 可以直接比兩個 blob，輸出 `@@ -a,b +c,d @@`；純新增是 `-4,0 +5`。
- 這個指令會受使用者設定影響，三個都重現過：
  - `diff.interHunkContext` 會把相隔幾行的修改併成一個範圍（設 20 時 `@@ -1 +1 @@` 與 `@@ -10 +10 @@` 變成 `@@ -1,10 +1,10 @@`）。
  - 預設開啟的 indent heuristic 會把修改範圍滑到別的位置（`@@ -3,0 +4,2 @@` 對 `@@ -4,0 +5,2 @@`），而 git 合併時不用它。
  - `.gitattributes` 的 `* binary` 會讓文字檔只輸出 `Binary files … differ`。
  - 加 `--inter-hunk-context=0 --no-indent-heuristic --text` 之後三個都正常。
- `git merge-file -p --diff-algorithm=histogram` 可用；結束碼是衝突的數量，執行錯誤是 255，不認得參數是 129。`--ours`、`--theirs` 會把衝突直接取某一邊。
- 兩邊各改相鄰的一行（一邊改第 2 行、另一邊改第 3 行）時 git 判定為衝突，把兩行併成一個衝突區塊。
- git 判定衝突之後還會整理範圍，所以衝突標記的邊界不等於「兩邊修改範圍的聯集」：共同祖先 `a b c`、左邊 `A B c`、右邊 `a B c` 時，git 的衝突只有第一行（`A` 對 `a`），兩邊都改成的 `B` 放在衝突外面；兩個衝突之間只隔幾行沒改的內容時，git 會把它們併成一個。這兩種情況下「衝突全取左」「衝突全取右」的整檔結果仍然相同。
- `git update-index` 可以只改某個 stage 的模式而雜湊不變。
- repo 裡存的內容與工作目錄裡的檔案不一定相同：`core.autocrlf=true` 或 `eol=crlf` 時 `git checkout` 會把 `\n` 寫成 `\r\n`；`.gitattributes` 指定了 `filter` 時會經過 smudge。把 repo 裡的原始內容直接寫進工作目錄再 `git add`，在有 filter 的檔案上會被 clean 第二次，索引的內容是錯的（審查者實測）。`git cat-file --filters --path=<路徑> <雜湊>` 會輸出「這個內容簽出到這個路徑時的樣子」，三種情況都實測過；`git check-attr filter working-tree-encoding ident -- <路徑>` 可以問出有沒有指定。
- `git checkout --ours|--theirs` 會把工作目錄檔案的執行權限設成那個 stage 的模式；即使兩邊模式相同，工作目錄的檔案也可能被另外 `chmod` 過。`core.filemode=false` 時 git 不看工作目錄的執行權限。
- pathspec 預設是 glob：`a1.txt` 與 `a[1].txt` 同時存在時，`git ls-files -- 'a[1].txt'` 兩個都列出來；`:(literal)a[1].txt` 只列出後者。

## Goals / Non-Goals

**Goals:**

- 衝突檔案能在合併視窗裡逐個區塊選邊、兩邊都要、都不要、或自己改，再寫回並標成已解決。
- 版面、用詞、預設值對齊 JetBrains；做不到的地方用最接近的替代，並寫明差異。
- 合併的結果跟 git 一致，以整個檔案為準：git 能完全自動合的檔案，這裡沒有衝突區塊，全部套用後與 git 的結果相同；git 有衝突的檔案，這裡至少有一個衝突區塊，而且「不衝突的全部套用、衝突全取某一邊」與 git 取那一邊的結果相同。衝突區塊的邊界不保證與 git 的衝突標記相同（D3）。
- 視窗的三個寫入入口（`Apply`、`Accept Left`、`Accept Right`）都不會悄悄蓋掉別處寫進同一個檔案的內容（aidea 編輯器的存檔、面板的整檔選邊、`Abort`）。視窗與面板不互相上鎖：同時按下去時誰先誰後不保證，但不會有內容被悄悄蓋掉（D10）。
- 比較與結果組合放在不匯入 Herdr 的模組，先寫測試。

**Non-Goals:**

- 魔杖、整個結果欄一起編輯、逐字標出差異、唯讀欄的語法上色。
- rebase 的衝突（rebase 目前只顯示狀態，沒有檔案列）。
- Smart Checkout 留下的衝突（那裡沒有進行中提示列）。
- 作業系統層級的視窗。
- 檔名改動、symlink、submodule 的衝突。

## Decisions

### D0 與 JetBrains 的差異

| 項目 | JetBrains | 這裡 | 原因 |
| --- | --- | --- | --- |
| 中間欄 | 整欄是編輯器 | 唯讀列；點有修改的區塊，那一塊原地變成編輯框（D6） | 編輯器元件不能上底色、不回報行的位置，所以不能整欄都是編輯器 |
| 切區塊 | 自己的逐行比較 | git 自己的比較結果（D3） | 不衝突的部分要跟 git 的判斷一致；也省掉自己寫比較演算法 |
| 逐字差異 | 有 | 沒有 | 範圍 |
| 處理過的區塊 | 靠復原鍵回頭 | 每塊有 `↺` | 這裡沒有復原堆疊 |
| 過長的行 | 可橫向捲動 | 截斷（D5） | 一列橫跨三欄，欄內沒辦法各自橫向捲動 |
| 欄邊按鈕 | 有滑鼠移上去的提示 | 沒有提示 | 清單的列裡不能註冊事件 |
| 衝突的範圍 | 自己的規則 | 兩邊修改範圍相接就併成一塊，不再細分（D3） | 細分之後共同祖先那一段沒辦法對應到各個小塊 |
| 不能用文字合併的檔案 | 視窗裡可以整檔選邊 | 視窗只說明原因，整檔選邊回面板做（D2） | 這類檔案讀不成文字，沒辦法做「內容沒被改過才寫入」 |
| 簽出時會被 git 轉換的檔案 | 都能合併 | 只支援「沒有轉換」與「只把換行轉成 CRLF」；有 filter 等其他轉換的不進合併畫面（D2） | 視窗是自己寫檔，不經過 git 的轉換 |

### D1 入口

- `gitactions.js` 的 `conflictRows` 在 `Open` 後面加 `Merge…`，進行中提示列（`Accept Yours`／`Accept Theirs` 那組）與放回衝突畫面（`Keep My Changes`／`Keep Committed` 那組）都有。
- 停用條件：這個檔案不是 stage 1、2、3 都有（原因 `Merge needs both sides and a common ancestor`），或任何一個 stage 的模式不是一般檔案（`100644`、`100755`；原因 `Only regular files can be merged here`）。面板在執行別的操作時不停用，因為打開視窗不改 repo。
- 滑鼠移上去要看得到原因：`button()` 多一個 `tooltip` 選項，`renderProgress` 把每個按鈕的 `reason` 傳進去（目前兩者都沒有）。
- `git.js` 的 `parseUnmerged` 每筆多帶 `oids`（`{1, 2, 3}` 各 stage 的 blob 雜湊）與 `modes`；既有的 `path`、`stages` 不變。`withText` 的比對內容加上 `oids` 與 `modes`，否則衝突內容換了而路徑與 stage 相同時，輪詢不會重畫。
- 按下去呼叫 `openOverlay({ mod: "aidea", kind: "window", key: "aidea-merge", width: 0.9, height: 0.9, frame: "none", props })`。`props` 是 `{ view: "merge", root, path, mode, left, right }`：
  - `mode: "accept"`（merge、cherry-pick、revert 的衝突）：左欄是 stage 2，標題 `Yours (<目前位置>)`，用面板既有的寫法（分支名；HEAD 分離時是 `detached HEAD at <短雜湊>`）；右欄是 stage 3，標題 `Theirs (<進行中提示的對象>)`。
  - `mode: "restore"`（放回修改的衝突）：左欄是 stage 3（原本的修改），標題 `Your Changes`；右欄是 stage 2（操作完成的結果），標題 `Committed`。這與 2a 的 `Keep My Changes`／`Keep Committed` 同一個對應，JetBrains 對 unstash 也是對調。
- `key` 固定，所以同時只有一個合併視窗；對另一個檔案按 `Merge…` 會換掉它，原本那個檔案的進度已經存著（D9）。
- `main.js` 加一個分支：`p.view === "merge"` 用 `MergeView`。

### D2 讀取

視窗自己讀，不靠面板傳內容（面板的狀態可能是舊的）。收 pathspec 的 git 指令（`ls-files`、`add`、`reset`）用 `:(literal)<路徑>`，並在解析結果裡只取 `path` 完全相同的那一筆（D8a）。`git check-attr` 與 `git cat-file --path=` 收的是字面的檔案路徑，不是 pathspec，**不能加 `:(literal)`**：加了會被當成檔名的一部分，`.gitattributes` 的規則全部對不上，檢查等於沒做（審查者實測）。

1. `git ls-files -u -z -- :(literal)<路徑>`，取出三個 blob 雜湊與模式。這個路徑已經沒有未合併的項目：顯示 `This file is no longer in conflict.`，只有 `Close`。項目還在但不是三個 stage 都有（兩邊都新增、一邊刪除；面板的清單是舊的才會走到）：進「不能在這裡合併」的畫面（`Merge needs both sides and a common ancestor`）。任何一個 stage 的模式不是 `100644`／`100755`（面板的清單可能是舊的）：進「不能在這裡合併」的畫面（`Only regular files can be merged here`）。三個雜湊加三個模式合起來是這個衝突的**身分**，D8 與 D9 都用它。
2. `git cat-file -s <雜湊>` 各問一次大小。任何一份超過 1 MiB：不讀內容，進「不能在這裡合併」的畫面（原因 `File is too large to merge here`）。
3. `git cat-file blob <雜湊>` 讀三份內容，依序檢查；任何一項不通過就進「不能在這裡合併」的畫面：
   - 前 8000 個字元裡有 NUL（`Binary file`）。
   - 含 `U+FFFD`（不是 UTF-8，`exec` 轉字串時已經失真；`Not UTF-8 text`）。
   - 超過 20000 行（`File is too large to merge here`）。
4. `readTextFile` 讀工作目錄裡的檔案，留著當寫入時的比對基準：檔案不存在記成 `null`；丟例外（超過 1 MiB 或不是 UTF-8：三份各 650 KiB 時，帶衝突標記的檔案可以到 1.3 MiB）時進「不能在這裡合併」的畫面（`The file in the working tree is too large or not UTF-8 text`），因為沒有基準就不能安全地寫回。
5. **簽出時的轉換**：`git check-attr -z filter working-tree-encoding ident -- <路徑>`（一定要 `-z`：沒有的話非 ASCII 的檔名會被加引號跳脫、含 `: ` 的檔名會切錯欄；輸出是 NUL 分隔的「路徑、屬性、值」）三項都要是沒有指定（`unspecified` 或 `unset`），而且三個 stage 各做一次 `git cat-file --filters --path=<路徑> <雜湊>` 與原始內容比較：
   - 三份都與原始內容相同：工作目錄的形式是 `same`。
   - 三份都剛好是把原始內容的每個 `\n` 換成 `\r\n`（原始內容不含 `\r`）：形式是 `crlf`，寫入時把結果的 `\n` 換成 `\r\n`（D8），`git add` 時 git 會自己換回來。
   - 其他情況（有 filter、編碼轉換、`ident`，或三份不一致）：進「不能在這裡合併」的畫面（`This file is converted by git when checked out`）。
   - 視窗裡看到與編輯的一律是 repo 裡的形式。
6. 兩次 `git diff --no-color --no-ext-diff --no-textconv --text --no-indent-heuristic --inter-hunk-context=0 -U0 --diff-algorithm=histogram <共同祖先> <一邊>`，取出兩邊各自相對共同祖先的修改範圍。輸出裡有內容卻解析不出任何 `@@` 時當成讀取失敗。
7. 「不能在這裡合併」的畫面顯示原因與一行說明 `Use Accept Yours / Accept Theirs in agita to take one side.`（`restore` 模式是 `Keep My Changes / Keep Committed`），只有 `Close`。這個畫面不提供整檔選邊：這類檔案讀不成文字，做不到 D8 的「內容沒被改過才寫入」，而面板上本來就有整檔選邊。
8. git 指令一律 `env LC_ALL=C git …`，逾時 60 秒，與面板的 runner 相同。讀取失敗顯示指令與輸出，只有 `Close`。
9. 這些讀取放在 `gitflow.js` 的 `readMergeInput(run, { path, mode }, readFile)`，回傳 `{ kind: "ready" | "resolved" | "unmergeable" | "failed", … }`，可以用真實暫存 repo 測。`gitflow.js` 只匯入 `git.js`，所以 `ready` 回傳的是原始資料（三份內容、三份 `--filters` 的輸出、兩次 `git diff` 的輸出、磁碟內容）；步驟 5 的形式判斷（`merge3.js` 的 `worktreeForm`）與 `parseHunks` 由視窗做，`check-attr` 顯示有指定時則由 `readMergeInput` 直接回 `unmergeable`。

### D3 切區塊（`mods/aidea/merge3.js`，沒有任何 import）

- **行**：`splitLines(text)` 把內容切成行，每行帶著自己的結尾（`\n` 或 `\r\n`）；最後一行沒有換行就原樣保留。行的比對是整個字串相等，所以「少一個結尾換行」與 CRLF／LF 的差異都算不同的行，跟 git 一樣。
- **修改範圍**：`parseHunks(stdout)` 只讀行首是 `@@ ` 的行（內容行一定以空白、`+`、`-` 開頭，不會誤認），轉成 `{ baseStart, baseEnd, sideStart, sideEnd }`（半開區間，0 起算；`b` 或 `d` 省略時是 1，是 0 時為空區間，起點是該行之後）。
- **分組**：`mergeBlocks(base, left, right, leftHunks, rightHunks)` 由前往後走。兩邊的修改只要在共同祖先上的範圍重疊或相接（一個的結尾等於另一個的開頭，包含在同一個位置的純新增），就併成同一組，併到沒有可併的為止。這是 git 的規則（實測相鄰行各改一邊是衝突），所以 git 會判成衝突的這裡一定也在同一組。
- **分類**：一組裡只有左邊的修改是 `left`，只有右邊是 `right`；兩邊都有而且兩邊這一段的內容完全相同是 `both`；否則是 `conflict`。組與組之間沒人改過的部分是 `same`。
- 輸出是依序排列、蓋滿整個檔案的區塊：`{ kind, base: [s, e), left: [s, e), right: [s, e) }`。
- **與 git 衝突標記的差別**（實測見 Context）：git 會把衝突裡兩邊相同的行移到衝突外面，也會把相隔很近的衝突併成一個；這裡都不做。所以這裡的衝突區塊可能比 git 的標記多包幾行兩邊相同的內容（例如左 `A B`、右 `a B` 是一整塊，不是只有第一行），或把 git 併成一個的衝突顯示成兩塊。不細分的原因：細分之後，共同祖先那一段要分給哪個小塊沒有唯一的答案，而中間欄在還沒處理時要顯示共同祖先。整個檔案的結果不受影響（Goals）。
- JetBrains 的分類規則沒讀到；這裡以 git 為準，理由見 D0。

### D4 區塊的狀態與結果（同一個模組）

- 每個不是 `same` 的區塊有狀態 `{ left, right, order, edited }`：`left`、`right` 各是 `"none" | "applied" | "ignored"`；`order` 記套用的先後；`edited` 是編輯後的文字或 `null`。初始都是 `none`、`null`。
- **有沒有 `edited` 一律用 `edited !== null` 判斷**：空字串是合法的編輯結果，代表這一塊什麼都不留。
- **這一塊的結果**：`edited !== null` 時用它；否則把 `applied` 的那幾邊照 `order` 串起來；都沒有套用就是共同祖先的那一段。
- **操作**：
  - `>>`／`<<`：該邊 `applied`，加進 `order` 尾端。`both` 的區塊兩邊是同一份修改，套用任一邊就兩邊都算處理過，結果只放一次。
  - `×`：該邊 `ignored`。
  - `↺`：回到初始狀態（含丟掉 `edited`）。
  - 編輯完成：設 `edited`。
- **處理過了沒**：`edited !== null` 就算；否則 `left` 的區塊看 `left`，`right` 看 `right`，`both` 看任一邊，`conflict` 要兩邊都不是 `none`。
- **動過了沒**（D7 的確認、D9 的儲存都用這個）：任何一個區塊不是初始狀態，或有還沒收回的編輯草稿。從上次的進度接著做時，一打開就算動過。
- **Apply Non-Conflicting Changes**：`Left` 套用還沒處理的 `left` 與 `both`，`Right` 套用 `right` 與 `both`，`All` 三種都套用。不動 `conflict`。
- **串成整個檔案**：`resultText(blocks, states, texts)` 把各塊的結果依序串起來。串接時，除了整個檔案的最後一行以外，任何沒有結尾換行的行都補上這個檔案的換行：依序在左邊、共同祖先、右邊找第一個有結尾換行的行，用它的結尾（`\r\n` 或 `\n`）；三份都沒有任何換行時用 `\n`。沒有這一步的話，「兩邊都要」而先放的那一邊檔尾沒有換行（`foo` 加 `bar\n`）會黏成 `foobar\n`，在檔案中間編輯出沒有換行的內容也會跟下一行黏在一起。除此之外逐位元組不變。
- `counts` 回傳還沒處理的修改數與其中的衝突數。
- 初始結果就是共同祖先的內容：照 JetBrains 預設，不自動套用（Kay 2026-12-09 決定）。

### D5 畫面與點擊（`mods/aidea/mergeview.js`）

```
src/app.js · 5 changes · 2 conflicts   [Editing change 3 of 5] [Cancel] [Done]   Apply Non-Conflicting: [Left] [All] [Right]   [↑] [↓]  [Show Base]
 Yours (main)              │ Result                    │ Theirs (feature)
 12 const a = 1;           │ 12 const a = 1;           │ 12 const a = 1;
 13 return a + b;    >>  × │ ┌ return a + b * 2;     ┐ │ ×  <<  13 return a * b;
                           │ └                       ┘ │
 …
[Accept Left] [Accept Right]                                                   [Cancel] [Apply]
```

- 一列是一行，橫跨三欄；每欄有自己的行號。區塊三欄的行數不同時，短的那幾欄用空白列補到一樣高；有修改的區塊至少一列（純新增或純刪除時空的那一邊也要有地方放按鈕）。列的安排由 `merge3.js` 的 `displayRows(blocks, states, { showBase })` 算出，畫面只負責畫。清單用 `v_virtual_list`；沒有在編輯時列高固定，編輯中的那一塊是一格比較高的項目（D6），項目的安排由 `merge3.js` 的 `listItems(rows, edit)` 算出。
- **點擊**：清單的列裡不能註冊事件，所以欄邊的 `>>`、`×`、`<<`、`↺` 只是畫出來的字，位置固定：
  - 版面是「左欄文字｜左按鈕區（固定寬）｜中欄文字與 `↺`（固定寬）｜右按鈕區（固定寬）｜右欄文字」，三個文字欄平分剩下的寬度。
  - 包住清單的外層元件用 `on_mouse_down` 記下按下的位置與自己的寬度，並擋住事件（否則 Herdr 會把按下當成拖動視窗）；清單的 `on_item_click(key)` 給出是哪一列。
  - 位置與寬度是 `local_position.x` 與 `bounds.width` 各自除以 `settings().zoom`，這樣才跟版面裡寫的固定寬度同一個單位。事件沒有帶這兩個值時不記錄；`on_item_click` 用過一次就清掉，沒有記錄時只把那一列的區塊設成目前的區塊，不做任何動作。
  - `merge3.js` 的 `hitZone(x, width, layout)` 把位置換成區域（`left-apply`、`left-ignore`、`middle`、`reset`、`right-ignore`、`right-apply`、`left-text`、`right-text`），可以單獨測。
  - 按鈕只畫在區塊的第一列，也只有那一列的按鈕區有作用；點區塊的其他位置會把它設成目前的區塊；點中欄文字會開啟編輯（D6）。
  - 這個做法已用探針確認成立（Open Questions），縮放 100% 與 140% 都對。
  - 衝突區塊一邊已經套用、另一邊還沒決定時，還沒決定那一邊的套用鈕畫成斜箭頭（左邊 `↘`、右邊 `↙`），表示會接在後面；其他情況是 `>>`／`<<`。畫哪一個由 `merge3.js` 的 `applyGlyph` 決定（Kay 2026-12-09 試用後要求，對齊 JetBrains）。
- 底色：`conflict` 用紅（`theme().ansi1`），`left`／`right`／`both` 用藍（`ansi4`），透明度與 diff 分頁相同；左右欄只在「那一邊有修改」的區塊上色，中間欄整塊上色。處理過的區塊底色拿掉，行號旁留一個淡色的記號；用 `edited` 的另外標 `edited`。目前的區塊在每個文字格的左緣有一條 3 px 的強調色；不用邊框，因為邊框會改變欄寬，點擊換算就不準了。
- 等寬字、字級與編輯器相同、tab 補成空白（同 diff 分頁）。唯讀欄沒有語法上色。過長的行截斷，不能橫向捲動（已知限制；要看完整內容可以開啟編輯或在編輯器開檔）。
- `↑`／`↓`：跳到上一個或下一個還沒處理的修改並捲到畫面中；都處理完了就在所有修改之間跳。
- `Show Base`：中間欄改顯示共同祖先（不能開啟編輯，欄邊按鈕照常），按鈕變成 `Show Result`。
- 標題列的數字是還沒處理的數量：`<n> changes · <m> conflicts`，1 個時用單數（`1 change`、`1 conflict`）；都處理完顯示 `All changes processed`。文字由 `merge3.js` 的 `countsText` 產生。
- 工具列與下方按鈕都在清單外面，是一般的按鈕；它們的按下也都要擋住事件，只留標題列可以拖動視窗。
- 開啟時自己取得鍵盤焦點（視窗預設不取），做法同 `ConfirmView`。

### D6 編輯

- 點中欄任何有修改的區塊（`Show Base` 時不行），那一塊在清單裡的幾列合成一個比較高的項目：左右兩欄照樣顯示兩邊的行，中間那一格是編輯器元件（`EditorState`，語言由副檔名決定，有語法上色）。工具列在編輯期間多出 `Editing change <k> of <n>`、`Cancel`、`Done`。
  - 原本的設計是固定在清單下方的編輯區（清單的列裡不能放有事件與狀態的元件）。Kay 2026-12-09 試用後要求照 JetBrains 在中間原地編輯；第二個探針確認編輯器元件可以放在清單的列裡（狀態在外面建立、它的事件是內建的），所以改成原地。
  - 項目的高度是行高乘上「這一塊原本的列數」與「編輯器內容的行數」取大的那個（`merge3.js` 的 `listItems` 與 `editorLineCount`）；內容以換行結尾時最後那個空行也算一行，所以一行的區塊點開是兩行高。內容的行數改變時重算。
  - 編輯器自己畫的行號從 1 開始，不是檔案裡的行號（已知限制）。
- 點擊：清單對「點在編輯器裡」也會回報那個項目被點了，這種點擊不做任何事。編輯中的那一塊自己的 `>>`、`<<`、`×`、`↺` 只在項目的第一行有作用（用按下位置的 y、清單的捲動位移與行高判斷），按了先放棄這次編輯再做那個動作，否則收回的編輯會蓋過剛按的選擇。點其他項目或視窗裡其他控制項，先收回編輯再做它自己的動作。
- 按鍵：⌘Enter 與 Esc 用 `cx.bind_keys` 綁在「清單外層的 context > Input」，由外層的 `on_action` 接到（⌘Enter 等同 `Done`，Esc 等同 `Cancel`），Esc 不會再傳到視窗最外層，所以編輯中按 Esc 只取消編輯。一般打字的按鍵會傳到最外層，最外層只處理它認得的鍵。Enter 是換行，所以不用它結束。
- 編輯器的內容是這一塊目前的結果，**原樣放入、原樣取回**：只把 `\r\n` 換成 `\n` 顯示，取回時若這個檔案在 repo 裡的換行是 `\r\n` 就換回去（工作目錄才是 CRLF 的 `crlf` 形式不在這裡處理，那是寫入時 `toWorktree` 的事，D8）。結尾的換行也在裡面，所以內容以換行結尾時編輯器最後會多一個空行。
  - 編輯器裡的內容與這一塊開始編輯之前的結果（同樣換成 `\n` 之後）相同就按 `Done`：等同 `Cancel`，區塊狀態不變。先比再轉換：區塊裡混著 `\r\n` 與 `\n` 時，轉換會改掉換行，不先比的話沒打字也會被當成有改。比的是區塊狀態算出來的結果，不是編輯器剛打開時的內容：從上次的草稿接著編輯時，直接按 `Done` 要算有改。
  - 清空：這一塊什麼都不留（`edited = ""`）。
  - 打了字但結尾沒有換行：照樣存；不在檔尾時由 D4 的串接規則補上換行。
- 同時只編輯一個區塊。編輯後的區塊算處理過；`↺` 可以丟掉編輯。
- 還沒收回的內容也要記住：編輯器內容每次改變就立刻把草稿寫進 `shared`（D9，不延後；畫面被關掉時計時器會被取消，延後寫會漏掉最後幾個字）；重開時那個區塊直接回到編輯中，內容是上次打到的地方。

### D7 下方按鈕與 Esc

- `Accept Left`／`Accept Right`：整個檔案用那一邊，結果等同提示列的 `Accept Yours`／`Accept Theirs`（`restore` 模式是 `Keep My Changes`／`Keep Committed`）。做法是把那一邊的完整內容當成結果，走與 `Apply` 完全相同的 `applyMerged`（D8），不用 `git checkout --ours|--theirs`：checkout 沒有「內容沒被改過才寫入」，檢查之後、checkout 寫檔之前在編輯器存的內容會被蓋掉。寫入後一律把執行權限設成所選那一邊的模式（`100755` 就 `chmod +x`，`100644` 就 `chmod -x`；不看兩邊是否相同，因為工作目錄的檔案可能被另外改過權限），再標成已解決，這樣內容與模式都跟 `git checkout --ours|--theirs` 一致。`Apply`（合併出來的結果）不動權限。`core.filemode=false` 的 repo 裡 git 本來就不看這個權限，不另外處理。動過（D4）時先確認：標題 `Replace your choices with the left side?`（右邊是 `… the right side?`），說明 `<路徑>: the whole file becomes the left side and is marked resolved.`，按鈕 `Accept Left`／`Accept Right`。完成後清掉進度、關視窗。
- `Cancel` 與 Esc（沒有在編輯時）：沒動過就直接關；動過就先確認（標題 `Discard this merge?`，說明是 repo 內的相對路徑，同名檔案才分得出來；按鈕 `Discard`／`Cancel`），確認後清掉進度、關視窗，檔案不動。
- 載入中、「已經不在衝突」、讀取失敗、「不能在這裡合併」這幾個畫面只有 `Close`，Esc 直接關視窗。
- 確認用既有的 `ConfirmView`（`openOverlay` 的 dialog 加 `aidea.confirm` 的 token），對話框會蓋在視窗上面。`ConfirmView` 的說明目前是單行截斷，這裡的說明比較長，所以加一個 `wrap` 選項（預設關，刪除確認不變）：開啟時說明可以換行，呼叫端把高度開到 200。標題放問句，說明放細節。

### D8 寫入（`gitflow.js`）

三個入口都走 `applyMerged(run, { path, identity, mode }, write, chmod = null)`（回傳 `{ outcome, written, failed }`；`write` 丟例外或 `chmod` 失敗時沒有 git 指令可報，`failed.command` 是 `null`，視窗這時只顯示錯誤文字），差別只在結果是合併出來的還是某一邊的完整內容。交給 `write` 的內容是工作目錄的形式：D2 判定是 `crlf` 時先把結果裡每個換行（`\r?\n`，已經是 `\r\n` 的不重複加）換成 `\r\n`（`merge3.js` 的純函式）。1 MiB 的檢查在轉換之後做，算的是實際要寫進磁碟的內容。

1. 重讀 `git ls-files -u -z -- :(literal)<路徑>`，只取路徑完全相同的那筆；身分（三個雜湊加三個模式，D2）與開啟時不同、或已經不在衝突，回傳 `changed`，什麼都不寫。只改了某個 stage 的模式也算不同。
2. `write()`（視窗傳入，內容是 `writeTextFile(<絕對路徑>, 結果, 基準)`）。磁碟上的內容與基準不同時 `writeTextFile` 不寫，回傳 `stale`，索引不動。「比對」與「寫入」是 `writeTextFile` 一次做完的，中間沒有空檔。
3. 再讀一次 `git ls-files -u`，身分與步驟 1 不同（寫檔的這段時間裡面板把它解決了、`Abort` 或 `Continue` 結束了那次操作）就到此為止，回傳 `superseded`：不 `chmod`、不碰索引。檔案裡是剛寫入的內容，或別處在那之後寫的內容。
4. 整檔選邊時 `chmod +x` 或 `chmod -x`（D7），用絕對路徑。失敗的處理與下一步相同。
5. `accept` 模式 `git add -- :(literal)<路徑>`，`restore` 模式 `git reset -q -- :(literal)<路徑>`（檔案變成未暫存的修改，與 2a 的 `Keep My Changes` 一致）。git 失敗回傳 `failed` 與指令輸出：這時檔案已經是結果、仍在衝突狀態。
6. 成功回傳 `done`。

步驟 1 與步驟 3 的 `ls-files` 本身執行失敗（結束碼不是 0、逾時）時回傳 `failed`，不能當成「已經不在衝突」。`failed` 帶 `written`：步驟 1 失敗是 `false`（檔案沒動過），步驟 3 之後失敗是 `true`。

寫入之後、`git add` 之前的那一小段，別處仍然可以再改這個檔案（D10 列出各種情況）；`git add` 加進索引的是當時檔案裡的內容。

視窗對各結果的處理：

- `Apply` 在還有沒處理的修改時先確認：標題 `Apply with unprocessed changes?`，說明 `<n> changes are not processed (<m> conflicts). The file is written as the Result column shows it now.`，按鈕 `Apply`／`Cancel`。說明講的是「照目前中間欄的內容寫」而不是「維持共同祖先」：衝突只處理了一邊時算還沒處理，但中間欄已經是那一邊的內容。
- 轉成工作目錄形式之後的 UTF-8 位元組數超過 1 MiB 時不寫，訊息 `The result is larger than 1 MiB.`（寫了之後編輯器與這個視窗都讀不回來）。位元組數由 `merge3.js` 自己算，不用字元數。
- `done`：清掉進度（D9），關視窗。面板靠既有的 3 秒輪詢更新衝突清單。
- `changed`：訊息 `This file's conflict changed since the window opened. Close and open Merge… again.`，工具列與下方的動作都收掉，只留 `Close`。
- `superseded`：訊息 `This file was resolved elsewhere while the result was being written. Check it in agita.`，清掉進度，只留 `Close`。
- `stale`：重讀磁碟內容後確認（標題 `Overwrite <檔名>?`，說明 `It was changed outside this window since the merge started.`）；同意就以新讀到的內容當基準再做一次，重讀失敗（變得太大或不是 UTF-8）時不提供覆蓋，只說明原因。
- `failed`：顯示指令與輸出，視窗留著，可以再按一次；只有 `written` 是真的時候才把基準改成剛寫入的內容，否則基準不變。
- 執行期間視窗的按鈕都停用；`Apply` 與 `Accept` 在還沒開始執行之前就先記下「正在執行」，連點兩下不會啟動兩次。

### D8a 路徑一律照字面

git 的 pathspec 預設是 glob，檔名含 `[`、`*`、`?` 時會連到別的檔案（實測見 Context）。這個 change 新增的、收 pathspec 的指令（`ls-files`、`add`、`reset`）全部用 `:(literal)<路徑>`；`check-attr` 與 `cat-file --path=` 不是 pathspec，照原樣傳路徑（D2）。

2a 既有的 `acceptSteps`（`checkout --ours|--theirs`、`add`、`rm`、`reset`）有同一個問題：對 `a[1].txt` 按 `Accept Yours` 會連 `a1.txt` 一起換掉並加入索引。`gitflow.js` 另有三處會改索引的指令也是直接帶路徑：`finishRestore` 的兩個 `reset -q -- <路徑…>` 與 `continueOp` 的 `add -- <路徑…>`（實測 `git add -- 'a[1].txt'` 會把有修改的 `a1.txt` 一起加入索引）。這些是確定的 bug，而且就在合併視窗 `Apply` 之後接著走的流程上，所以在這個 change 一起改成 `:(literal)`，`tests/git.test.mjs` 與 `tests/gitflow.test.mjs` 補上「兩個檔案同時衝突、名稱互為 glob」的案例。唯讀的既有指令（`fileDiffArgs`、`fileAtArgs` 等）不在這次範圍，記在 Open Questions。

### D9 記住進度

- `shared` 的 `aidea.merge`：`{ [root + "\n" + path]: { mode, identity, states, at } }`。`identity` 是 D2 的身分（三個雜湊加三個模式），照畫面的左右排，不是照 stage 編號。區塊狀態每次改變就寫。
- `shared` 的 `aidea.merge.draft`：`{ [root + "\n" + path]: { identity, block, base, text, at } }`，每個檔案最多一份正在編輯的草稿（`base` 是開始編輯前那一塊的結果，D6 的比較用它）。編輯器內容每次改變就寫自己那一筆，收回或放棄編輯時只刪自己那一筆。與 `aidea.merge` 分開存，是因為每打一個字就要寫一次，不該每次都重寫全部區塊的狀態；照檔案分開，是因為視窗被另一個檔案的 `Merge…` 換掉之後，兩個檔案的草稿都要留著。
- 開啟時，同一個檔案有記錄，而且 `mode`、身分、區塊數都相同就接著用，否則丟掉那筆；草稿另外比對身分，符合就讓那個區塊回到編輯中。
- `Apply` 成功、`Accept Left`／`Accept Right` 成功、`superseded`、確認過的 `Cancel` 會刪掉那個檔案的記錄與草稿，並在視窗上記下「已結束」，之後不再寫入（避免關閉途中又把進度寫回去）。視窗被 Herdr 關掉（切換 layout、重啟、被另一個檔案的 `Merge…` 換掉）時記錄與草稿都留著。
- 兩個鍵寫入時都順便清掉 30 天以前的記錄，各最多留 20 筆（丟最舊的）。

### D10 與面板同時操作

視窗與面板是兩個各自獨立的畫面，面板的 `view.busy` 管不到視窗。**這個 change 不在兩者之間加鎖。**

審查的前兩輪試過在 `shared` 放一個共用的忙碌標記，第三輪兩位審查者各自指出它站不住：畫面被關掉之後已經啟動的指令還會跑，期限怎麼算都有空檔；接進面板要改 `begin`／`finish` 與十幾個直接看 `view.busy` 的地方，`settleLoaded` 接上去會讓重新整理繞回自己；`shared` 沒有「比對後才寫入」，取得標記本身就不是不可分割的。代價是動到 2a 已經測過的整套鎖，換到的保護卻不完整，所以拿掉。

不加鎖時靠三件事：D8 步驟 1 的身分檢查、步驟 2 的「內容沒被改過才寫入」、步驟 3 寫完之後再確認一次身分。視窗按下 `Apply` 或 `Accept` 的前後，別處同時動到同一個檔案時的結果（`accept` 與 `restore` 兩種模式都適用，差別另外註明）：

| 別處做的事 | 在視窗寫檔之前 | 在寫檔之後、步驟 3 的確認之前 | 在步驟 3 的確認之後（幾毫秒） |
| --- | --- | --- | --- |
| 面板 `Abort`、`Skip`（之後可能自動放回修改） | 檔案被還原，內容與基準不同：`stale`，不寫 | 已經不在衝突：`superseded`，不 `chmod`、不碰索引。檔案是 `Abort` 還原的內容（或放回的修改） | 視窗的 `chmod` 與 `git add` 照做：整檔選邊時可能在已經放棄的分支上留下一個已暫存的權限或內容修改；`restore` 模式的 `git reset` 不會暫存內容 |
| 面板 `Accept Yours`／`Accept Theirs`、`Keep My Changes`／`Keep Committed` | 內容與基準不同：`stale`，先問要不要覆蓋 | 已經不在衝突：`superseded`。檔案是面板選的那一邊 | 檔案內容是面板選的那一邊，但權限可能被視窗的 `chmod` 改成另一邊的；`accept` 模式下再被 `git add` 一次 |
| 面板 `Continue`、`Done` | 檔案還有衝突標記，面板拒絕，不影響視窗 | 面板把視窗剛寫的內容標成已解決並完成；整檔選邊時權限還沒設，提交進去的是原本的權限。視窗 `superseded` | 同左，另外視窗的 `chmod` 可能在完成之後的 repo 留下一個未提交的權限修改 |
| 編輯器存檔 | 內容與基準不同：`stale`，先問要不要覆蓋 | 仍在衝突，視窗繼續：`git add` 加進索引的是編輯器存的內容，不是中間欄的結果（`restore` 模式不暫存內容，只是不再是衝突狀態） | 同左 |
| 兩邊同時執行 git 指令 | — | 後到的撞上 `index.lock`：視窗回 `failed` 並顯示 git 的訊息，可以再按一次 | 同左 |

- 工作目錄裡的內容沒有任何一格會被悄悄蓋掉：會覆蓋的都先經過 `stale` 的確認。
- 第三欄與「編輯器存檔」那一列是已知的不完美：都需要在視窗寫檔的那一瞬間到幾毫秒之內，在另一個畫面按下按鈕或存檔。最壞的結果是索引或執行權限與使用者預期的不同（`git status` 看得到、可以還原），不是內容遺失。寫進 `docs/spec.md` 的已知限制。
- 要完全避免得繞過工作目錄直接寫索引，會牽涉 git 的 clean 轉換，這次不做。
- **終端機裡同時下的 git 指令**與上表的面板操作相同處理，沒有額外的保證。

### D11 測試

- `tests/merge3.test.mjs`（純邏輯）：
  - `splitLines`：空字串、沒有結尾換行、CRLF。
  - `parseHunks`：省略長度、純新增、純刪除、檔案開頭與結尾、內容行裡有字面的 `@@`。
  - `mergeBlocks`：只有一邊改、兩邊改不同處、兩邊同樣的修改（`both`）、重疊、相鄰（要是 `conflict`）、同一位置各自新增、一邊刪一邊改、檔案結尾有沒有換行不同、共同祖先是空的。D3 寫的兩個與 git 標記不同的例子各一個案例，把目前的邊界固定下來（左 `A B`、右 `a B` 是一個兩行的衝突；兩個相隔三行的衝突是兩塊）。
  - 狀態：`>>` 與 `<<` 的先後、`×`、`↺`、`both` 只放一次、Apply Non-Conflicting 三種、`counts`、「動過了沒」。
  - `edited`：空字串算有編輯而且結果是空的、沒改不算、只有一個空行的區塊、CRLF。
  - `resultText` 的串接：「兩邊都要」而先放的一邊沒有結尾換行、檔案中間的編輯沒有結尾換行、純新增的空區塊打了字、檔尾保持沒有換行、CRLF 檔補的是 `\r\n`、左邊只有一行而且沒有換行而另外兩份是 CRLF 時補的是 `\r\n`。
  - 衝突只處理一邊（`applied`／`none`、`ignored`／`none`）時的 `counts` 與結果；結果的 UTF-8 位元組數（含中文）。
  - `displayRows`：三欄補齊、空區塊至少一列、行號、`showBase`。`hitZone`：各區域的邊界、不同寬度。
  - 工作目錄形式的判斷（`same`／`crlf`／其他）與換成 `\r\n`（輸入裡已經有 `\r\n` 時不變成 `\r\r\n`；轉換前不到 1 MiB、轉換後超過時算超過）；`check-attr -z` 輸出的解析（非 ASCII 檔名、含 `: ` 的檔名）；進度與草稿的儲存（照檔案分開、只刪自己的、身分不同就丟、筆數與天數上限）。
- 同一個測試檔裡與 git 對照（在 `os.tmpdir()` 建暫存 repo，用 `git hash-object -w`、D2 的 `git diff`、`git merge-file -p --diff-algorithm=histogram`）：
  - 案例：手寫的邊界案例，加上固定種子隨機產生的修改至少 400 組。隨機的內容取自很小的字彙（含重複的行、空行、只差縮排的行、單獨的大括號），否則行都不重複時永遠測不到比較位置的差異。
  - 每一組驗三件事，全部逐位元組比對：
    - 「不衝突的全部套用、衝突全部取左邊」等於 `git merge-file -p --ours` 的輸出。
    - 「不衝突的全部套用、衝突全部取右邊」等於 `--theirs` 的輸出。
    - git 的結束碼是 0 的話這裡沒有 `conflict`，而且「全部套用」等於 git 的輸出；大於 0 的話這裡至少有一個。
  - 這三項驗的是整個檔案的結果（Goals 的保證範圍），不驗區塊邊界；邊界由上面 `mergeBlocks` 的案例固定。
  - 同樣的案例在設了 `diff.interHunkContext=20` 與 `.gitattributes` 含 `* binary` 的 repo 再跑一遍。
  - 先用 `git merge-file --diff-algorithm=histogram` 對一組已知輸入試一次：結束碼 129（不認得參數）才跳過這一組；255 或其他錯誤算測試失敗。測試結束時印出 git 版本與實際比對的組數；案例數不到 400 算失敗，另外斷言這批案例裡確實出現過衝突區塊、兩邊相同的修改與重複的行。Kay 的機器是 2.50.1，會實際執行。
- `tests/git.test.mjs`：`parseUnmerged` 的 `oids`、`modes`；衝突的身分（只差模式也算不同）；`Merge…` 停用的判斷與原因；`acceptSteps` 的 `:(literal)`；`scriptSnapshot` 多出的檔案按鈕。
- `tests/gitflow.test.mjs`（真實暫存 repo）：
  - `readMergeInput`：正常、已經不在衝突、某個 stage 是 symlink、二進位、真正不是 UTF-8 的位元組、超過 20000 行、blob 超過 1 MiB（不讀內容）、三個 blob 都沒超過而工作目錄的檔案超過 1 MiB、`core.autocrlf=true`（形式是 `crlf`）、`core.autocrlf=input`（`same`）、`eol=crlf`、`eol=lf`、指定了 `filter`（不能合併；檔名含 `[` 與非 ASCII 字元各一次，確認沒有因為路徑的寫法而漏掉）、指定了 `working-tree-encoding`（不能合併）、內容本身含 `\r` 的檔案。
  - `applyMerged`：`accept`（寫入並加入索引，`continueOp` 可以完成）、`restore`（未暫存、沒有殘留的 stage，接著 `finishRestore` 可以收尾）、雜湊變了不寫、只有某個 stage 的模式變了也不寫、`write` 回報內容不符時索引不動、`git add` 失敗與 `git reset` 失敗回報後可以重做。
  - 整檔選邊（把一邊的內容交給 `applyMerged`）：與既有的 `keepSide` 在同樣的 repo 各做一次，比對工作目錄檔案的位元組、執行權限、`git ls-files -s` 與 `git status`。矩陣：`accept`／`restore` 兩種模式 × 左右兩邊 ×（沒有轉換、`core.autocrlf=true`、`eol=crlf`）；權限另測兩邊都是 `100755` 而工作目錄是 `0644`、兩邊都是 `100644` 而工作目錄是 `0755`、兩邊不同。`chmod` 失敗回 `failed`、可以重做。
  - `Apply` 在 `crlf` 形式下：工作目錄的檔案是 CRLF，加入索引後的 blob 是 LF。
  - 寫入之後、標成已解決之前衝突被別處結束（測試的 `write` 寫完後順便 `git merge --abort`，或 `git add` 那個檔案）：回 `superseded`，之後沒有 `chmod`、索引沒有再被改。
  - 在檢查之後、寫入之前換掉磁碟內容（測試的 `write` 在被呼叫時先改檔再照 `writeTextFile` 的規則比對）：回 `stale`，後改的內容還在。
  - `a1.txt` 與 `a[1].txt` 同時衝突：讀取、`applyMerged`、既有的 `keepSide`、`finishRestore`、`continueOp` 都只動到指定的那一個。
- `tests/gitscript.test.mjs`：快照的 `progress.files` 是 `[{ path, buttons: [{ label, disabled }] }]`，含 `Merge…`（`scriptSnapshot` 目前只輸出 `conflicts` 的路徑與 stage，沒有每個檔案的按鈕，要加；`gitscript.js` 把 `conflictFiles` 的結果傳進去）。
- `herdr-app check` 載入 mod 時 `props()` 是空的，只會建立 `EditorView`，所以它只驗得到 `mergeview.js` 的語法與匯入，驗不到畫面。視窗的畫面與互動靠實機：
  - git-script 把 `Merge…` 點開，我截圖看初始畫面與二進位檔的畫面（只有說明與 `Close`）；一邊刪除的檔案看快照裡 `Merge…` 是停用的。
  - 與面板交錯：視窗開著時在面板按 `Accept Theirs` 再回視窗 `Apply`（拒絕），在面板 `Abort` 再回視窗 `Accept Left`（拒絕）。
  - 選邊、編輯、`Apply`、`Accept`、Esc 的確認、續做，請 Kay 用滑鼠在丟棄式 repo 上做，我對照 repo 的狀態。
  - `pixel-hq` 的複製品上也要開一次。

## Risks / Trade-offs

- [切區塊靠 `git diff` 的輸出，會受使用者設定影響] → 已知會影響的三項都用旗標關掉，測試在帶這些設定的 repo 再跑一遍；輸出解析不出來時當成讀取失敗，不進合併畫面。還有沒想到的設定時，最壞情況是多標或少標衝突，與 git 對照的測試在乾淨設定下抓不到，列為殘餘風險。
- [欄邊按鈕靠位置換算，不是真的按鈕] → 換算是純函式、有測試；實作第一步先做最小試驗，不行就改成清單上方的一排按鈕（D5）。沒有滑鼠移上去的提示。
- [`exec` 把非 UTF-8 的內容轉成字串會失真，寫回去會壞檔] → 含 `U+FFFD` 就不進合併畫面。檔案本身真的含這個字元時會被誤擋，只能整個檔案選一邊；列為已知限制。
- [過長的行看不到尾端] → 已知限制，寫進 `docs/spec.md`。
- [面板與視窗之間沒有鎖] → D10 逐格列出同時操作的結果；工作目錄的內容不會被悄悄蓋掉，剩下的不完美是索引或執行權限在幾毫秒的空檔裡可能與預期不同。
- [視窗自己寫檔，不經過 git 簽出時的轉換] → D2 步驟 5 只放行「沒有轉換」與「只轉 CRLF」；其餘不進合併畫面。只有一行而且沒有換行的檔案在 `autocrlf` 下看不出差別，會被當成沒有轉換；結果若多出換行會以 LF 寫入，`git add` 仍會正規化，列為已知限制。
- [衝突區塊的邊界與 git 的衝突標記不同] → 整檔結果相同，D3 寫明差別並用案例固定；使用者在編輯器看到的標記範圍與視窗裡的區塊可能不一樣。
- [視窗被 Herdr 關掉時選擇會不見] → D9，連打到一半的編輯也存。
- [`shared` 裡存了編輯的文字] → 只存使用者打的那幾塊，有筆數與天數上限。
- [`ConfirmView` 與 `button()` 是共用的元件] → 新選項預設關閉，既有的畫面不變。

## Open Questions

- 已確認（2026-12-09 探針，Kay 實機點擊）：外層元件的 `on_mouse_down` 先於清單的 `on_item_click`，`local_position` 與 `bounds` 都有值；除以 `settings().zoom` 之後，縮放 100% 與 140% 下七個區域（左右的套用與忽略、中間文字、`↺`、右邊文字）的判斷都與實際點的位置一致（縮放 140% 時原始寬度 1256、換算後 897，與 100% 時的 896 相符）。欄邊按鈕照 D5 的位置換算做，不需要替代做法。
- 已確認（2026-12-09 探針）：`writeTextFile` 取代 `0755` 的檔案之後權限仍是 `755`。`Apply` 不需要另外補權限；整檔選邊照 D7 設成所選那一邊的模式。
- 已確認（2026-12-09 第二個探針，Kay 實機打字）：狀態在外面建立的編輯器元件可以放在 `v_virtual_list` 的一列裡，列高可以逐項指定；點進去就有焦點、可以打字；清單的 `on_item_click` 對點在編輯器裡也會觸發；綁在「外層 context > Input」的 ⌘Enter 與 Esc 會由外層的 `on_action` 接到，Esc 不會傳到最外層的 `on_key_down`，一般打字的按鍵會；捲出畫面再捲回來內容與輸入都還在。
- 實機確認 2026-12-09（丟棄式 repo，Kay 用滑鼠，主控者對照 repo 與 Herdr 的 shared 狀態）：開視窗、二進位檔與一邊刪除的檔案、選邊與斜箭頭、原地編輯、`Apply` 後 `Continue`、兩個檔案各自的草稿、面板選邊後視窗拒絕寫入、`Accept Left`、編輯器存檔後的覆蓋確認、放回修改的衝突、`pixel-hq` 的複製品。逐條的結果與還沒試過的項目寫在 `docs/spec.md` 各條的附註。
- 放回修改的情境裡，只有 `Committed` 那一邊改過的地方一開始同樣是未套用；沒套用就 `Apply`，那些行會寫成共同祖先的內容，看起來像把合併進來的修改改回去。`Apply` 的確認會說還有幾個沒處理。目前照 JetBrains 預設不自動套用；用過覺得容易踩到，再考慮在這個模式下自動套用右邊的不衝突修改。
- 實作階段的審查：七個 Task 各自審查通過；最終審查（opus）0 Critical、1 Important（沒改就 `Done` 會改掉混合換行區塊的換行，已修）、4 Minor，修正一輪後複審通過；試用後加的原地編輯與斜箭頭另外審查通過。決定不改、留著的項目：
  - `cat-file -s` 的輸出不是數字時大小檢查會放行（git 成功時一定印數字）；`chmod` 的回傳值沒有防 `undefined`（依介面不會發生）。
  - `finishRestore` 第二個 `reset` 的路徑照字面沒有專屬的測試（與第一個用同一個函式）。
  - `conflictRows` 的接線、`mergeview.js` 整個畫面沒有自動測試（載入不了 node），靠 git-script 與實機。
  - 覆蓋確認打開之前有一小段可以再按 `Apply`；現在 `Apply` 會先記下正在執行，剩下的只是重複的對話框。
  - `untab` 與顯示失敗訊息的函式在視窗裡各有一份（面板那份不處理 `command: null`）。
  - `main.js` 沒有把 Herdr 的 `close(cx)` 轉給各個畫面，視窗被 Herdr 關掉時不釋放捲動位置與編輯器狀態；要補的話得先把 `MergeView.close()` 改名，它現在的意思是「關掉 overlay」。
  - 草稿每打一個字就把整塊的文字寫進 `shared`；區塊很大時留意打字的速度。
  - 編輯中項目的第一行判斷、項目的 key 都寫在畫面裡，沒有搬進 `merge3.js`，所以沒有單元測試（實機確認過第一行的按鈕有作用）。
  - 編輯中畫面上有兩顆 `Cancel`：工具列的取消編輯，右下角的放棄合併。
- 視窗的 `width`／`height` 用比例時，Herdr 視窗縮放後會不會跟著變，實機看了再記。
- JetBrains 的衝突分類規則（`MergeConflictModel`）沒讀到；目前以 git 為準。
- 既有唯讀指令的路徑（`fileDiffArgs`、`fileAtArgs` 等）還是 glob pathspec；不會改動 repo，這次不處理，另開修正。會改索引的幾處已列入 D8a。
- 衝突區塊要不要像 git 一樣把兩邊相同的行移到外面（D3）。目前不做；用過之後覺得區塊太粗再另開 change。
- 審查 2026-12-09 第一輪：t1c（Codex）6 條、t1d（Antigravity）14 條，逐條查證後都成立或部分成立，已修進本文件與規格。沒有照建議做的兩點：「索引的檢查與寫入要做成交易」用 git 指令做不到，改成共用的忙碌標記並把保證範圍講清楚（D10）；「不用虛擬清單」會讓兩萬行的檔案畫不動，改成位置換算加下方編輯區（D5、D6）。
- 審查 2026-12-09 第五輪：t1d 結論是可以開始實作；只有 1 條提醒（`ls-files` 失敗不能當成已解決、`failed` 要分寫檔前後），已寫進 D8。
- 審查 2026-12-09 第四輪：t1d 3 條，都成立，已修：`check-attr` 與 `cat-file --path=` 不加 `:(literal)`、`check-attr` 加 `-z`（D2）；寫檔之後再確認一次身分（D8 步驟 3），D10 的表照實測重寫並補上 `restore` 模式與 `Skip`；CRLF 轉換不重複加 `\r`、大小在轉換後檢查（D8）。
- 審查 2026-12-09 第三輪：t1d 4 條、t2n 6 條，都成立。處理：共用的忙碌標記整個拿掉，改成不加鎖並逐格列出結果（D10），兩位對它提的問題因此不再適用；草稿照檔案分開存（D9）；簽出時的轉換在讀取時檢查，只支援沒有轉換與 CRLF（D2 步驟 5）；整檔選邊一律照所選那一邊設權限（D7）；寫檔後、`git add` 前編輯器存檔的情況列為已知限制，沒有照建議改成直接寫索引（D10）。
- 審查 2026-12-09 第二輪：t1d 8 條、t2n（Codex）9 條，都成立，已修（其中忙碌標記的修法在第三輪被推翻，見上一條）。沒有照建議做的兩點：不能用文字合併的檔案，建議用 `git hash-object` 當磁碟指紋來保護整檔選邊，但那仍然是「先比對、再由 git 寫入」，中間的空檔還在，所以改成視窗不提供、回面板做（D2）；衝突範圍與 git 標記不同，建議跟著 git 細分，改成縮小保證範圍並寫明差別（Goals、D3）。
