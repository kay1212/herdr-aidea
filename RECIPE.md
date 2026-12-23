# aidea

一個 JetBrains 風格的程式編輯器，住在 Herdr 的窗格裡，就在終端機旁邊。檔案以分頁開啟，用 Darcula 配色上色；搜尋彈窗可以找整個專案的檔案、符號與文字；跳到定義與找引用可以用鍵盤，也可以按著 cmd（找引用是 shift-cmd）用滑鼠點名稱。它是給你在 agent 旁邊讀程式、做小修改用的，不是要取代完整的 IDE。

完整的行為逐條列在 `docs/spec.md`，每條標明是否驗證過。這份是精簡版，照 Herdr 規定的重建說明格式寫。

**看到什麼：**

編輯窗格由上到下：

1. 分頁列，32px。左邊是檔案分頁（可橫向捲動；兩個分頁同名時顯示「上層資料夾/檔名」；有修改顯示 `●`，否則 `×`）。右邊六個文字按鈕：Project、Files、Symbols、Find in Files、Structure、Save。
2. 麵包屑，22px：左邊「相對路徑 › 類別 › 方法()」，右邊「行:列」。
3. 指令列，需要時才出現：尋找與取代、跳到行，或一個可過濾的清單（檔案結構與補全共用；每列 22px，清單最高 264px）。
4. 衝突橫幅，只在檔案被刪除、或在有未存修改時被外部改動才出現。
5. 主體：專案樹（230px，可開關）與編輯器。
6. 結果面板，230px，需要時才出現：引用或多個定義候選，每列顯示種類、`檔案:行` 與該行文字。
7. 狀態列，20px：訊息或專案路徑，接著 `saved` / `modified` / `saving…`，再來是語言。

沒有開檔時，主體顯示專案資料夾名稱與十條快捷鍵提示。

agita（底部 git 面板）是另一個畫面，見下方「agita（底部 git 面板，選用）」。

專案樹會自動跟上編輯器以外的變動（終端機、別的程式建立、刪除、改名、搬移檔案），不需要操作；展開資料夾時與 Herdr 視窗從別的 app 切回來時也會重新讀取。專案自己的 `.git` 裡的變動不觸發更新。

搜尋彈窗寬 860px、高為視窗的 0.74：一列四個模式（Files、Symbols、Find in Files、Recent）與專案路徑、輸入列、每列 24px 的結果清單、選中結果的 9 行預覽、按鍵提示列。

深色主題用 Darcula 配色（關鍵字 `#CC7832`、字串 `#6A8759`、註解 `#808080`、函式 `#FFC66D`、數字 `#6897BB`、常數 `#9876AA`）。清單裡的種類標籤用固定顏色（型別 `#6897BB`、函式與呼叫點 `#FFC66D`、常數 `#9876AA`），全文搜尋的符合處以 `#32593D` 標出。其餘都用 Herdr 主題的顏色。

**怎麼運作：**

這個 mod 不顯示 agent 狀態。

編輯器的指令，每個都可以用 `aidea.<名稱>` 觸發：

| 指令 | 鍵 | 作用 |
| --- | --- | --- |
| `save` | cmd-s | 存檔 |
| `close` | cmd-w | 關閉分頁；有修改的分頁先警告，4 秒內再關一次才關 |
| `find` / `replace` | cmd-f / cmd-r | 尋找列；`replace` 多一列取代 |
| `findNext` / `findPrev` | cmd-g / cmd-shift-g | 下一個、上一個符合處，鍵盤焦點移到程式編輯區 |
| `goto` | cmd-l | 跳到 `行[:列]` |
| `structure` | cmd-f12 | 檔案結構清單 |
| `complete` | ctrl-space | 補全清單 |
| `definition` | cmd-b | 跳到定義 |
| `usages` | cmd-shift-b、alt-f7、shift-f12 | 找引用 |
| `back` / `forward` | cmd-[ / cmd-] | 跳轉歷史 |
| `comment` | cmd-/ | 切換行註解 |
| `duplicate` | cmd-d | 複製行 |
| `deleteLine` | cmd-backspace | 刪除行 |
| `moveUp` / `moveDown` | alt-shift-up / alt-shift-down | 移動行 |
| `prevTab` / `nextTab` | cmd-shift-[ / cmd-shift-] | 切換分頁 |
| `tree` | cmd-1 | 開關專案樹 |
| `copyPath` | cmd-shift-c | 複製 `相對路徑:行號` |
| `files` / `symbols` / `text` / `recent` | 工具列按鈕（`recent` 沒有按鈕） | 以該模式開搜尋彈窗 |

Esc 先關右鍵選單，再關指令列，最後關結果面板。

全域鍵：cmd-shift-e 在目前窗格右邊分割出編輯器；cmd-alt-e 顯示或隱藏停靠面板、cmd-alt-g 顯示或隱藏 agita（layout 裡要有對應的節點，見下方）；cmd-shift-o、cmd-o、cmd-shift-f、cmd-e 分別開搜尋彈窗的檔案、符號、全文、最近檔案模式。

專案樹右鍵選單：在專案樹的檔案、資料夾或空白處按右鍵，選單出現在滑鼠位置；空白處的對象是專案根目錄。十一個項目，依對象顯示；分隔線把它們分成五組（新增；剪貼與路徑；搜尋；改名；刪除），Delete… 自成最後一組：

| 項目 | 作用 |
| --- | --- |
| New File… / New Directory… | 在指令列輸入名稱，建立在資料夾裡（對象是檔案時建在它所在的資料夾）；新檔案會開啟 |
| Cut / Copy | 記住一個檔案或資料夾（各專案分開記，不動系統剪貼簿）；根目錄沒有這兩項 |
| Copy Path / Copy Relative Path | 把絕對路徑、相對專案根目錄的路徑寫進系統剪貼簿（根目錄是 `.`） |
| Paste | 有記住的項目時才出現；Cut 是搬移，Copy 是複製，名稱不變；Cut 貼上後清掉記錄，Copy 可以再貼 |
| Find Usages | 只有檔名主幹是合法識別字的檔案才有；用主幹當名稱找引用 |
| Find in Files… | 開搜尋彈窗的全文模式，範圍限定在該資料夾（對象是檔案時用它所在的資料夾；根目錄不限定） |
| Rename… | 在指令列改名，預先選取副檔名之前的部分；根目錄沒有這項 |
| Delete… | 開確認彈窗（說明列顯示相對路徑；Enter 或點 `Delete` 刪除，Esc 或 `Cancel` 取消），確認後移到 macOS 的垃圾桶，可以放回原處，成功後狀態列顯示 `Moved <名稱> to the Trash`（被拒絕或失敗時不顯示）；資料夾連同內容；根目錄沒有這項 |

共通規則：新增、改名、貼上都不覆蓋既有的東西，目標已存在（含壞掉的符號連結）就拒絕並提示；不修改任何檔案內容裡的引用；開著的分頁跟著新路徑，未存檔的修改保留；不支援跨磁碟區搬移（會提示，檔案留在原處）；同時只做一個檔案操作。刪除一律進垃圾桶，不永久刪除；被刪的檔案或資料夾底下有分頁帶著未存檔的修改時拒絕刪除並提示，沒有修改的分頁會跟著關閉。同一個專案開在另一個編輯器時，那一邊不會跟上新路徑。改名與搬移靠內建的 `perl`，刪除靠 macOS 15 起內建的 `/usr/bin/trash`，都只在 macOS 上驗證過。

跳到定義（cmd-b，或按著 cmd 點名稱）：`$變數` 跳到它在所在函式內第一次出現的地方（游標已經在那裡就改列出所有出現處）。其他識別字以完全相同的名稱查專案的 CodeGraph 索引，查不到就用 `rg` 猜宣告的那一行。候選依識別字前面的東西縮小：`$this` / `self` / `static` 只留本檔，類別名只留完整名稱含它的，`new` 只留類別。一個候選直接開，多個列在結果面板。

尋找：編輯元件在鍵盤焦點不在它身上時不畫選取的反白，所以尋找時符合處列在下方的結果面板，每列是行號加該行文字，符合的那段有底色，目前這一個整列反白；點一列就跳過去。在搜尋列按 Enter 只移動目前這一個，焦點不動；按 cmd-g 會把焦點移進程式編輯區，這時程式碼上才看得到反白，再按 cmd-f 回到搜尋列。符合處面板用的是引用清單的位置，尋找出現符合處時會蓋掉引用清單，關掉尋找列後不會還原。

找引用（cmd-shift-b，或按著 shift-cmd 點名稱）：`$變數` 列出它在所在函式內的出現處。其他識別字合併索引裡的呼叫點（排前面，有精確位置）與 `rg` 的整字、區分大小寫結果，同一個 `檔案:行` 不重複。

補全：列出本檔內三個字元以上的字，出現次數多的在前，再加上索引裡的符號名稱。清單出現在指令列，不是跟著游標。

檔案：超過 1 MiB 或含 NUL 位元組的不開。縮排逐檔偵測（tab、2 或 4 個空白）。存檔時若檔案在讀入之後被改過就拒絕寫入。目前分頁的檔案每 2 秒檢查一次：沒有未存修改就原地重新載入，否則橫幅提供 `Load disk version` 與 `Overwrite with mine`。

每個專案根目錄登記一個編輯窗格。從搜尋彈窗或終端機連結開檔時送到那個窗格；沒有就開一個名為 `aidea · <資料夾>` 的新分頁。編輯窗格的標題是 mod 資料夾的名稱 `aidea`；你替窗格取的名字不會被改掉。開著的分頁、目前分頁、專案樹開關依根目錄還原（最多 12 個分頁）。

搜尋彈窗：Tab 與 Shift-Tab 切換模式。Files 是對 `rg --files` 的模糊比對（300 筆，快取 30 秒）。Symbols 要兩個字元以上，查索引（80 筆）。Find in Files 要兩個字元以上，執行 `rg`（400 筆），有區分大小寫、整字、正規表示式三個開關。Recent 列出這個根目錄開過的檔案。Enter 或點擊開啟結果。

**停靠面板（選用）：**

除了窗格，編輯器也可以停靠在 layout 右側，用分頁列的 `aidea` 按鈕或 cmd-alt-e 顯示或隱藏。面板跟著焦點終端所在的專案切換，每個專案保留自己的分頁與未存檔的修改；面板存在時，從搜尋彈窗或終端機連結開的檔案會開在面板裡。

要讓目前的 layout 有它，打開命令面板執行 `aidea: Add to This Layout`：

- `aidea` 按鈕加在分頁列區塊（id 是 `tabs`）的右邊，`agita` 按鈕緊接在 `aidea` 按鈕的右邊（沒有 `aidea` 按鈕時加在分頁列區塊右邊）；面板加在顯示目前分頁的區塊右邊，agita 面板加在顯示目前分頁的區塊所在 `column` 裡、包含該區塊的那個子節點的正下方，並登記終端機連結。
- 寫入先直接交給 Herdr；只有 layout 巢狀太深（例如 Herdr 預設的 `main`，直接寫會超過 Herdr 對參數的深度上限）時才改用命令列程式 `herdr-app`（要在 PATH 上）。這時如果 `herdr-app` 無法執行，通知會說這個 layout 太深、無法直接寫入、`herdr-app` 無法執行與原因，請改照下面的手動步驟。任何失敗都會以 `Could not change "<layout>"` 的通知說明原因。
- 目前是 Herdr 內建的 layout（`main`、`terminals`、`win98`）時，會先複製成 `<名稱>-aidea` 再加，因為內建的 layout 不能改結構。
- 放 agita 的那個 `column` 是 `resizable: false`（例如 `pixel-hq`、Herdr 預設的 `main`）時，命令把工作區那一列與 agita 面板包進新的 `column`（`aidea-git-split`），agita 的上緣才拖得動；以前版本放進去而拖不動的 layout，再執行一次就補救。
- 找不到分頁列區塊時不加兩顆按鈕，用 cmd-alt-e 與 cmd-alt-g 開關面板；往上找不到任何 `column` 時不加 agita 面板與 agita 按鈕，其餘照加；通知會說明缺了哪一項。找不到放右側面板的位置時什麼都不改，並用通知說明。
- 已經加過的不會重複加，只補缺的（例如以前加過按鈕與右側面板的 layout，再執行一次只會多出 agita 面板與 agita 按鈕）。

命令做不到的 layout（例如分頁列或工作區放在 `stack` 裡），手動在該 layout 檔（`layouts/<名稱>.json`）加四個節點。改之前先備份；Herdr 存檔即時生效。

分頁列所在的 `row` 裡，放在分頁區塊之後：

```json
{ "id": "aidea-toggle", "type": "block", "size": { "px": 84 },
  "content": { "mod": "aidea", "props": { "role": "toggle" } } }
```

`agita` 按鈕放在 `aidea-toggle` 之後（沒有 `aidea-toggle` 時放在分頁區塊之後）。layout 沒有 `aidea-git-panel` 時不要加，按鈕只會是停用外觀：

```json
{ "id": "agita-toggle", "type": "block", "size": { "px": 84 },
  "content": { "mod": "aidea", "props": { "role": "git-toggle" } } }
```

內容區的 `row` 裡，放在終端區塊之後：

```json
{ "id": "aidea-panel", "type": "column", "hidden": true,
  "size": { "px": 620 }, "min": 380, "max": 1400,
  "children": [
    { "id": "aidea", "type": "block", "content": { "mod": "aidea", "props": { "role": "dock" } } }
  ] }
```

面板節點的 `id` 必須是 `aidea-panel`，按鈕與開檔都靠它找面板。

agita 面板：從顯示目前分頁的區塊（`content.tab` 是 `"active"`）往上找第一個 `column`，把下面這個節點放進那個 `column` 的 `children`，緊接在「包含該區塊的那個子節點」之後。右側面板已經把工作區包進 `row`（`aidea-work`）的話，那個 `row` 就是要找的子節點；中間隔著 `stack` 不影響。往上找不到任何 `column` 就沒有地方放，只用右側面板即可。

那個 `column` 有 `"resizable": false` 時，它的邊界都不能拖，面板的上緣也就拖不動。這時不要直接插進去，改成把「包含該區塊的那個子節點」與 agita 面板一起包進一個新的 `column`，放在那個子節點原本的位置：把那個子節點的 `size`、`min`、`max` 搬到新的 `column` 上（子節點本身不留尺寸設定），外層有 `gap` 時新的 `column` 也寫同一個值，新的 `column` 不寫 `resizable`。外層的 `resizable` 與其他子節點都不動。

```json
{ "id": "aidea-git-split", "type": "column",
  "children": [ <包含該區塊的那個子節點>, <下面的 aidea-git-panel> ] }
```

那個 `column` 沒有 `resizable: false` 時，直接插在子節點之後，不用包。

以前版本的命令把面板直接放進了拖不動的 `column` 的話，再執行一次 `aidea: Add to This Layout` 就會修好，做法跟上面一樣；手動修的話，把 `aidea-git-panel` 搬進同樣的新 `column` 即可。

```json
{ "id": "aidea-git-panel", "type": "column", "hidden": true,
  "size": { "px": 320 }, "min": 160, "max": 900,
  "children": [
    { "id": "aidea-git", "type": "block", "content": { "mod": "aidea", "props": { "role": "git" } } }
  ] }
```

節點的 `id` 必須是 `aidea-git-panel`，按鍵與命令都靠它找面板。放在直向的 `column` 裡時 `size.px` 是高度，可以用滑鼠拖曳面板的上緣調整（`min`、`max` 限制範圍）。另外在 layout 的根節點加上 `"link_handlers": ["aidea"]`（已有清單就把 `"aidea"` 加進去），終端機連結才會送到編輯器。

**agita（底部 git 面板，選用）：**

停靠在視窗底部、橫跨終端機與右側停靠面板下方的 git 視窗，行為與用詞盡量對齊 JetBrains 的 Git 視窗。用 cmd-alt-g、分頁列的 `agita` 按鈕或命令面板的 `agita: Toggle Git Panel` 顯示或隱藏；layout 裡沒有 `aidea-git-panel` 節點時按鍵與命令沒有效果。隱藏時不執行任何 git 指令。

面板顯示焦點所在終端機的資料夾所屬的 git repo，由左到右三欄（寬度可拖曳，會記住）：

- 分支樹：`HEAD`、`Local`、`Remote` 三組，名稱裡的 `/` 是可收合的資料夾；目前分支有 `●`，有上游時顯示 `↑n ↓m`；上方的搜尋框不分大小寫比對分支名稱。點分支改變提交清單顯示的對象。
- 提交清單：由新到舊，每列有訊息第一行、指向它的分支與標籤、作者、日期；捲到接近尾端時載入下一批（每批 200 筆）。
- 詳情：點一列看完整訊息、雜湊、作者、日期與變更的檔案（新增與刪除的行數）；點檔案時在 `aidea` 編輯器開一個 diff 分頁（標題 `<檔名> @ <短雜湊>`，唯讀，不會存進分頁清單），分頁上方的 `Open File` 打開工作目錄裡現在的該檔（檔案已不在時不能按），`Open Repository Version` 另開一個唯讀分頁顯示該檔在那個提交當時的完整內容。合併提交與第一個父提交比較。

標題列右邊有 `Fetch`（`git fetch --all --prune`）與 `⟳`（重新整理）。面板顯示時每 3 秒檢查一次分支與 HEAD，在終端機裡切分支或提交之後會跟上。

右鍵選單（分支樹的分支、提交清單的一列）：

| 對象 | 項目 |
| --- | --- |
| 本地分支 | `Checkout`（目前分支不能按）、`New Branch from '<name>'…`、`Merge '<短名稱>' into '<目前分支>'`（對象是目前分支、HEAD 分離或還沒有提交時不能按）、`Update`（沒有上游或上游是本地分支時不能按）、`Push…`（沒有遠端或上游是本地分支時不能按）、`Rename…`（可以用在目前分支）、`Delete`（目前分支沒有這一項；`Rename…` 與 `Delete` 在面板執行別的操作或有進行中的操作時不能按，提示同其他項目） |
| 遠端分支 | `Checkout`、`New Branch from '<name>'…`、`Merge …`（同上）、`Pull into '<目前分支>' Using Merge`、`Pull into '<目前分支>' Using Rebase`（HEAD 分離或目前分支還沒有提交時不能按） |
| 提交 | `Reset Current Branch to Here…`、`Checkout Revision`（分離 HEAD）、`New Branch from <短雜湊>…`、`Cherry-Pick`（已經在目前的歷史裡、合併提交時不能按）、`Revert Commit`（合併提交時不能按）、`Edit Commit Message…`（只在選一個提交時有；合併提交而且不是 HEAD、HEAD 分離、不在目前分支、已經在遠端的 `main` 或 `master`、之後有合併提交時不能按）、`Drop Commit`（選一個）或 `Drop Commits`（選兩個以上）（合併提交、第一個提交、HEAD 分離、不在目前分支、已經在遠端的 `main` 或 `master`、之後有合併提交時不能按）、`Squash Commits…`（只在選兩個以上時有；另外選取不相鄰時不能按）。選兩個以上時，前五項（`Reset Current Branch to Here…` 到 `Revert Commit`）都不能按，提示 `Select a single commit` |

repo 停在 merge、cherry-pick、revert、rebase 中途時，面板頂端顯示進行中提示，上面的 `Checkout`、`Checkout Revision`、`New Branch from…`、`Reset Current Branch to Here…`、`Cherry-Pick`、`Revert Commit`、`Edit Commit Message…`、`Drop Commit`、`Drop Commits`、`Squash Commits…`、`Merge …`、`Update`、`Push…`、兩個 `Pull into` 都不能按。

切換被已追蹤檔案的未提交修改擋住時，訊息區顯示 git 的原文，並提供 `Smart Checkout`、`Don't Checkout` 與 `Force Checkout`（先留備份，見下面的「丟掉修改的備份」）；被未追蹤檔案擋住時只顯示訊息。`Smart Checkout` 用 `git switch --merge` 帶著修改切換，並先留一份備份；帶過去的修改有衝突時改提供 `Keep Changes`（留在目標，原本的修改另存進 stash 清單）與 `Roll Back`（回到出發點）。衝突的檔案在編輯器裡自己解（Smart Checkout 留下的衝突沒有合併視窗）。

cherry-pick、revert、merge 沒有衝突時直接完成。被未提交的修改擋住時，merge 提供 `Smart Merge` 與 `Don't Merge`，cherry-pick 與 revert 提供 `Show Files` 與 `Stash Changes and Retry`；`Smart Merge` 與 `Stash Changes and Retry` 先把修改收進備份 ref、重做操作、再放回去。停在衝突時，提示列列出衝突檔案，每個檔案有 `Open`、`Accept Yours`、`Accept Theirs`，整體有 `Continue`、`Abort`（cherry-pick 與 revert 另有 `Skip`）；`Continue` 只替沒有標記的文字檔標記為已解決，二進位檔與一方刪除的檔案要先選邊。放回修改時有衝突，每個檔案改成 `Keep My Changes`、`Keep Committed`，整體 `Done`。兩種衝突畫面的每個檔案在 `Open` 後面都有 `Merge…`：打開三方合併視窗（寬高各為視窗的 0.9 的獨立視窗，不屬於 layout，任何 layout 都能開，同時只有一個），左右兩欄是兩邊各自完整的版本、中間是結果，逐個區塊用 `>>`、`<<`、`×`、`↺` 決定，點中間欄的區塊就地改成編輯器（標題列出現 `Done`、`Cancel`，⌘Enter 完成、Esc 放棄）；衝突一邊套用、另一邊還沒決定時，沒決定那一邊的按鈕畫成 `↘` 或 `↙`；`Apply` 寫回並標成已解決，`Accept Left`、`Accept Right` 整個檔案用一邊，`Cancel` 或 Esc 放棄。共同祖先或任一邊缺少、不是一般檔案的項目 `Merge…` 停用；二進位檔、不是 UTF-8、太大、簽出時被 git 轉換的檔案只能回面板整個檔案選邊。視窗被關掉（例如切換 layout）時已做的決定與編輯到一半的內容會記在 shared，再按同一個檔案的 `Merge…` 時接著做。

**丟東西的操作（`Reset Current Branch to Here…`、`Force Checkout`、`Drop Commit`／`Drop Commits`）。** `Reset Current Branch to Here…` 打開 `Git Reset` 視窗（寬 560、高 380 的對話框，置中、不屬於 layout，任何 layout 都能開），選 `Soft`、`Mixed`、`Hard`、`Keep` 其中之一再按 `Reset`（上下鍵或 `s`、`m`、`h`、`k` 選，Enter 等於 `Reset`，Esc 等於 `Cancel`）。`Keep` 被未提交的修改擋住時訊息區提供 `Hard Reset` 與 `Don't Reset`。`Hard` 重設與 `Force Checkout` 會把未提交的修改（含已暫存的）先存成備份：目標有同名的未追蹤檔案（含被忽略的、巢狀 repo 裡的）會被覆蓋時直接拒絕並列出檔案，不重設也不切換。`Drop Commit` 先問 `Do you want to drop 1 commit from the <分支> branch?`（選兩個以上時是 `Drop Commits`，`Do you want to drop <n> commits from the <分支> branch?`），確認後執行 `git rebase -i`，由 sequence editor 把要丟的提交從待辦清單刪掉（指令與每個 `-c` 見 `docs/internals.md` 12.33）；乾淨完成時訊息區有 `Undo`。`Edit Commit Message…` 對第一個提交先問 `Editing Initial Commit`（`Are you sure you want to edit the initial commit?`，`Continue`／`Cancel`），同樣用確認彈窗。遠端分支 `Checkout` 時，本地有同名分支而且有遠端沒有的提交，訊息區提供 `Rebase onto Remote`、`Drop Local Commits` 與 `Cancel`。

**遠端同步（`Update`、`Pull into`、`Push…`）。** `Update` 對目前分支：取回上游再 merge 進來（沒有衝突直接完成，有衝突、被未提交的修改擋住的處理同上面的 merge）；對不是目前分支的本地分支：只在可以快轉時 `git fetch <遠端> refs/heads/<名稱>:refs/heads/<分支>`，不切換分支、不動工作目錄。`Pull into … Using Merge` 取回選到的遠端分支再 merge；`Using Rebase` 取回後 `git rebase --merge --no-autostash`，被未提交的修改擋住時提供 `Show Files` 與 `Stash Changes and Retry`（備份與放回同 merge）。merge 與 rebase 都帶 `--no-autostash`，所以 `merge.autoStash`、`rebase.autoStash` 不會讓修改在沒有詢問的情況下被收起來。取回只認「取回後 `FETCH_HEAD` 與遠端追蹤分支相同」，fetch 設定沒有涵蓋的分支會失敗並說明。連遠端的指令不支援要輸入的認證（`GIT_TERMINAL_PROMPT=0`，SSH 的 passphrase 會等到 120 秒逾時）。

rebase 停在搬一個提交的步驟時（面板或終端機開始的都一樣），進行中提示是 `Rebasing <分支> onto <對象> · <第幾個>/<共幾個>`，有 `Continue`、`Skip`、`Abort`，每個衝突檔案有 `Open`、`Merge…`、`Accept Yours`（正在搬的自己的提交）、`Accept Theirs`（對象那一邊）；`Merge…` 的左欄是 `Rebasing <短雜湊> from <分支>`、右欄是 `Already rebased commits and commits from <對象>`。其他形式的 rebase（`git am` 式、停在或後面排著 `edit`、`reword`、`squash`、`exec` 等步驟、讀不出細節）只顯示 `Rebase in progress · finish it in the terminal`，沒有按鈕，要在終端機收尾。

`Push…` 打開推送視窗（寬 760、高為視窗的 0.6 的獨立視窗，不屬於 layout，任何 layout 都能開）：標題 `Push Commits`，`<分支> → <遠端> : <名稱>`，下面是要推的提交；沒有上游時推到遠端上同名的分支（有 `origin` 用 `origin`）並在成功後設好上游，本地沒有目標的追蹤分支時標 `New`。`Push` 推的是視窗列出的那些提交（`git push --porcelain <遠端> <雜湊>:refs/heads/<名稱>`），送出前會重新確認分支沒被移動過；`Force Push` 先確認，用 `--force-with-lease` 只覆蓋視窗看到的那個位置，目標是 `main` 或 `master` 時停用。被拒絕時視窗換成 `Push Rejected`，有 `Merge`、`Rebase`、`Force Push`、`Cancel`；`Merge`、`Rebase` 只更新，不自動推送，更新完列出新的提交，再按一次 `Push`。多個 push URL 的遠端不支援。

**刪除與改名本地分支（`Delete`、`Restore`、`Rename…`）。** 分支已經完全合併時，`Delete` 直接刪掉，訊息區顯示 `Deleted Branch: <名稱>` 與按鈕 `Restore`（把分支建回原本的提交，連同上游設定一起恢復）；有還沒合併的提交時先不刪，打開 `Branch Is Not Fully Merged` 視窗（寬 520、高 320 的獨立視窗，不屬於 layout，任何 layout 都能開，只有標題列能拖）列出最多 10 個會丟掉的提交，按 `Delete` 才強制刪除，完成的訊息多一行 `Unmerged commits were discarded`。`Rename…` 打開改名視窗（寬 460、高 200，沒有上游時 170，同樣是獨立視窗）：輸入框預先填舊名稱並全選，打字時空白換成 `-`、不合法的字元直接丟掉，名稱有問題時視窗顯示原因、`Rename` 不能按；有上游時多一個勾選框 `Unset upstream branch`。完成後狀態列 `Branch <舊> was renamed to <新>`。名稱只差大小寫的分支與 symbolic ref 的分支，面板一律不動，訊息會說 `Use the terminal for these branches`；被別的 worktree 簽出的分支由 git 拒絕，顯示 git 的原文。`Restore` 只恢復上游設定，不恢復其他 `branch.<名稱>.*` 設定與 reflog。刪除遠端分支、一次刪多個、改名後的復原都沒有。

**備份 ref（`refs/aidea/apply/`）。** 收起來的修改以 `git stash create` 的快照留在 repo 裡，不在 `git stash list`：`refs/aidea/apply/saved/<操作>-<代號>`（還沒放回）、`applying/`（已經嘗試放回、結果不明）、`restoring/`（放回時有衝突）。`<操作>` 是 `merge`、`cherry-pick`、`revert`、`rebase`（放回途中的 `applying/`、`restoring/` 也可能是 `reset`、`checkout`，見下面的「丟掉修改的備份」）。操作完成後移除；Herdr 在中途被關掉或放回失敗時會留下。放回之後、移除之前，只存在索引裡的內容要先收進 stash 清單；這一步的 `git stash store` 或最後的移除失敗時，留下的就是當時那個 ref：沒有衝突的放回留在 `applying/`，`Done` 收尾（含 `Done` 途中任何一步失敗）留在 `restoring/`。面板重啟後依 ref 的位置回到原本的步驟（`saved/` 是 `Restore Changes`，`restoring/` 是放回衝突的畫面與 `Done`，`applying/` 是 `Move Backup to Stash List`）。面板沒有出現、或想自己處理時：

取回要看 ref 在哪個階段：

- `saved/`：修改還沒放回。沒有進行中的 merge、cherry-pick、revert，而且 `git ls-files -u` 是空的（沒有未解的衝突）時才能手動 `git stash apply <雜湊>`；操作停在中途時 apply 會以 `needs merge` 失敗，面板會在 `Continue`、`Skip` 或 `Abort` 之後自動放回。
- `restoring/` 與 `applying/`：修改已經（`applying/` 是可能部分）在工作目錄裡。不要再 apply（會重複放回或失敗）；先看 `git status`、`git diff`，要另留一份就用 `git stash store`。

```sh
git for-each-ref refs/aidea/apply/                    # 列出備份、階段與雜湊
git stash apply <雜湊>                                # 只用在 saved/ 而且沒有進行中的操作
git stash store -m "<訊息>" <雜湊>                    # 收進 stash 清單，任何階段都能用
git update-ref -d <完整 ref 名稱> <雜湊>              # 手動 apply 或 store 之後移除，任何階段都適用
```

手動 apply 或 store 之後一定要移除 ref，否則面板會依 ref 的位置再回到那個步驟：`saved/` 再次提供 `Restore Changes`，`restoring/` 顯示放回衝突的畫面與 `Done`，`applying/` 顯示 `Move Backup to Stash List`。

**丟掉修改的備份（`refs/aidea/discarded/`）。** `Hard` 重設與 `Force Checkout` 動手前用 `git stash create` 把未提交的修改（含已暫存的）存成 `refs/aidea/discarded/<reset|checkout>-<代號>`，不在 `git stash list`；工作目錄乾淨時不建。這個位置的備份不會被任何操作自動放回（`apply/saved/` 的會）。面板頂端提示列顯示最新的一份：`Changes discarded by <Hard Reset|Force Checkout> are kept in <ref>.`，按鈕 `Restore Changes`（放回；有衝突時走放回衝突的畫面）與 `Delete Backup`（先確認）；較舊的列成 `Older discarded changes: …`。放回的中間階段會暫時出現在 `refs/aidea/apply/applying/` 或 `restoring/`，操作名稱是 `reset` 或 `checkout`。備份讀不到或兩個 ref 同名時，面板只說明、不提供按鈕，要在終端機處理。自己處理：

```sh
git for-each-ref refs/aidea/discarded/                 # 列出丟掉的修改的備份
git stash apply <雜湊>                                 # 放回工作目錄（沒有進行中的操作時）
git update-ref -d <完整 ref 名稱> <雜湊>               # 取回或確定不要之後移除
```

細節在 `docs/spec.md` 的 GP 章與 `docs/internals.md` 第 12 節。

**用什麼做的：**

- `mods/aidea/`：`main.js` 依 `props()` 選畫面（`role: "toggle"` 是分頁列的 `aidea` 按鈕，`role: "git-toggle"` 是 `agita` 按鈕，`view: "search"` 是搜尋彈窗，`view: "confirm"` 是刪除與確認的彈窗，`view: "reset"` 是 `Git Reset` 視窗，`view: "message"` 是提交訊息視窗，`view: "rename"` 是改名視窗，其餘是編輯器；`role: "dock"` 讓編輯器以停靠面板的方式運作，`role: "git"` 是 agita）；`gitview.js`（`GitView`，agita 的畫面與狀態）、`gitactions.js`（面板的右鍵選單、訊息區與會改動 repo 的操作，把 Herdr 的 `exec` 包成執行函式）、`git.js` 與 `gitflow.js`（不匯入 Herdr 的 git 邏輯：`git.js` 組參數、解析輸出、分支樹與切換計畫；`gitflow.js` 是切換、Smart Checkout、cherry-pick、revert、merge、rebase、重設（`resetTo`）、`Force Checkout`（`forceCheckout`）、丟提交的檢查與復原（`dropChecks`、`undoDrop`）、改提交訊息與壓縮（`rewordCommit`、`squashCommits`）和它們的復原（`undoRewrite`）、被丟掉的修改的放回與刪除、分支的刪除（`deleteBranch`、`forceDeleteBranch`）、復原（`restoreBranch`）與改名（`renameBranch`），以及合併視窗的讀取（`readMergeInput`）和寫回（`applyMerged`）的流程，只匯入 `git.js`；`gitpush.js` 是推送的流程（快照、送出前重讀、`push`、更新後的檢查 `syncBranch`），只匯入 `git.js` 與 `gitflow.js`；三者都可用 `node --test` 測）；`pushview.js`（`view: "push"`，推送視窗的畫面，匯入 Herdr）；`merge3.js`（不匯入任何模組：三方合併的區塊、狀態、結果、點擊位置換算與進度的儲存，可用 `node --test` 測）與 `mergeview.js`（`view: "merge"`，合併視窗的畫面，匯入 Herdr）；`editor.js`、`search.js`、`lib.js`、`link.js`、`toggle.js`、`setupview.js`（`view: "setup"`，把按鈕與面板加進目前的 layout）、`treemenu.js`（專案樹右鍵選單的畫面、動作與操作後的同步）、`confirmview.js`（`view: "confirm"`，刪除、`Drop Commit`、`Delete Backup` 與推送視窗的確認彈窗，只顯示訊息與按鈕，回覆寫進 shared 狀態 `aidea.confirm`）、`resetview.js`（`view: "reset"`，`Git Reset` 視窗，匯入 Herdr，回覆寫進 shared 狀態 `aidea.reset`）、`messageview.js`（`view: "message"`，提交訊息視窗，匯入 Herdr，回覆寫進 shared 狀態 `aidea.message`）、`renameview.js`（`view: "rename"`，改名視窗，匯入 Herdr，回覆寫進 shared 狀態 `aidea.rename`）、`dock.js`、`setup.js`、`tree.js` 與 `fsops.js`（不匯入 Herdr 的判斷邏輯與檔案操作，可用 `node --test` 測；`tree.js` 是選單項目、名稱檢查、路徑改寫等判斷，`fsops.js` 是建立、精確搬移、複製、移到垃圾桶，`exec` 由呼叫的人傳入）；`mod.json` 有 `"place": "none"`、`"focusable": true`、`link_handlers` 與七個 `palette` 項目。
- `mods/aidea-files`、`aidea-symbols`、`aidea-text`、`aidea-recent`：1×1 的 popup，呼叫 `openOverlay({ mod: "aidea", kind: "dialog", frame: "none", width: 860, height: 0.74, props: { view: "search", mode } })` 後關掉自己。按鍵可以用名稱開 mod，但不能帶 props。
- `mods/aidea-setup`：同樣是 1×1 的 popup，開 `{ mod: "aidea", kind: "popup", frame: "none", width: 1, height: 1, props: { view: "setup" } }` 後關掉自己。
- 編輯窗格的 props：`{ root }`。搜尋彈窗的 props：`{ view: "search", mode, root?, seed? }`。確認彈窗的 props：`{ view: "confirm", token, title, detail, yes }`（`detail` 顯示對象的相對路徑加 `will be moved to the Trash.`），由編輯器的 Delete… 以 `openOverlay({ mod: "aidea", kind: "dialog", frame: "none", width: 420, height: 170, props })` 開出；合併視窗的確認另帶 `wrap: true`（說明可以換行，預設關），高度 200。合併視窗的 props：`{ view: "merge", root, path, mode, left, right }`（`mode` 是 `accept`、`restore` 或 `rebase`，`left`、`right` 是欄標題；`rebase` 模式改傳 `commit`、`branch`、`onto`，由視窗自己組標題），由 agita 的 `Merge…` 以 `openOverlay({ mod: "aidea", kind: "window", key: "aidea-merge", width: 0.9, height: 0.9, frame: "none", props })` 開出。`Git Reset` 視窗的 props：`{ view: "reset", token, branch, head, hash, subject, author, mode }`（`branch` 在 HEAD 分離時是 `null`，`head` 是目前的 HEAD 雜湊，`hash` 是選到的提交，`mode` 是預設選的模式），由 agita 的 `Reset Current Branch to Here…` 以 `openOverlay({ mod: "aidea", kind: "dialog", frame: "none", width: 560, height: 380, props })` 開出；`Drop Commit`／`Drop Commits`、`Delete Backup` 與 `Editing Initial Commit` 的確認用同一個確認彈窗（`wrap: true`、高度 200）。確認彈窗另有兩個 props：`lines`（字串陣列，畫在 `detail` 下面，一行一個、不折行、可捲動；有 `lines` 時 `detail` 不再佔滿剩餘高度，`detail` 含換行時分成多行）與 `window`（布林，為真時只有標題列能拖，標題列以下的內容在按下時取焦點）；未合併分支的確認是 `{ view: "confirm", token, title: "Branch Is Not Fully Merged", detail, lines, yes: "Delete", wrap: true, window: true }`，由 agita 的 `Delete` 以 `openOverlay({ mod: "aidea", kind: "window", key: "aidea-delete-branch", frame: "none", width: 520, height: 320, props })` 開出，回覆寫進 `aidea.confirm`（`{ token, at }`，`Cancel` 與 `Esc` 不寫）。改名視窗的 props：`{ view: "rename", token, name, locals, remotes, hasUpstream }`（`name` 是舊名稱，`locals` 是所有本地分支的短名稱，`remotes` 是所有遠端分支的短名稱如 `origin/foo`，`hasUpstream` 為真時才有 `Unset upstream branch` 勾選框），由 agita 的 `Rename…` 以 `openOverlay({ mod: "aidea", kind: "window", key: "aidea-rename", frame: "none", width: 460, height: 200, props })` 開出（`hasUpstream` 為假時高度 170），回覆寫進 shared 狀態 `aidea.rename`（`{ token, name, unset, at }`，`Cancel` 與 `Esc` 不寫）。提交訊息視窗的 props：`{ view: "message", token, title, label, message }`（`title` 是 `Edit Commit Message` 或 `Squashed Commit Message`，`label` 是一行說明，`message` 是預設的訊息），由 agita 的 `Edit Commit Message…`、`Squash Commits…` 與 `Reopen Message…` 以 `openOverlay({ mod: "aidea", kind: "window", key: "aidea-message", frame: "none", width: 600, height: 420, props })` 開出，回覆寫進 shared 狀態 `aidea.message`（`{ token, message, at }`，`Cancel` 與 `Esc` 的 `message` 是 `null`）。推送視窗的 props：`{ view: "push", root, branch }`（`branch` 是本地分支的短名稱），由 agita 的 `Push…` 以 `openOverlay({ mod: "aidea", kind: "window", key: "aidea-push", width: 760, height: 0.6, frame: "none", props })` 開出；`Force Push` 的確認用同一個確認彈窗（`wrap: true`、高度 200）。
- 來自 `gpui-kit`：`View`、`div`。
- 來自 `gpui-base`：`Editor`、`EditorState`、`Input`、`InputState`、`ScrollHandle`、`Scrollbar`、`v_virtual_list`、`VirtualListScrollHandle`、`h_resizable`、`resizable_panel`、`v_flex`、`h_flex`。
- 來自 `herdr`：`exec`、`readTextFile`、`writeTextFile`、`nextCommand`、`openOverlay`、`closeOverlay`、`panes`、`focused`、`spaces`、`shared`、`setShared`、`run`、`props`、`theme`、`settings`、`window`、`checking`、`watchFolder`、`layout`、`layouts`、`notify`。
- 執行的 app 指令：`tab.new`、`tab.select`、`pane.focus`、`layout.toggle`（分頁列的 `agita` 按鈕、命令面板的 `agita: Toggle Git Panel` 與 cmd-alt-g 也用它）、`layout.show`、`layout.hide`、`layout.set`、`layout.clone`。
- 執行的外部程式：`git`（agita：讀取用 `for-each-ref`、`remote`、`symbolic-ref`、`rev-parse`、`rev-list --count`、`log`、`show`，都加 `--no-optional-locks`；改動用 `switch`、`merge --ff-only`、`fetch --all --prune`（`Update`、`Pull into` 用 `fetch <遠端> refs/heads/<名稱>`，更新非目前分支用 `fetch <遠端> refs/heads/<名稱>:refs/heads/<分支>`），Smart Checkout 另用 `stash create`、`stash store`、`stash list`、`update-ref`、`diff`（`--cached --quiet`、`--name-only`）、`reset`、`restore`、`read-tree`、`rev-parse`；cherry-pick、revert、merge、rebase 另用 `cherry-pick`、`revert`、`merge`（帶 `--no-autostash`）、`rebase --merge --no-autostash`（含 `--continue`、`--skip`、`--abort`，帶 `GIT_EDITOR=true`）、`ls-files -u`、`merge-base --is-ancestor`、`stash apply`、`reset -q --`、`checkout --ours|--theirs`、`add`、`rm`、`for-each-ref refs/aidea/apply/`、`rev-parse --git-path`（rebase 進行中的狀態另讀 `rebase-merge/` 底下的檔案）；重設與丟東西的操作另用 `-c submodule.recurse=false reset --soft|--mixed|--hard|--keep`、`switch --discard-changes`、`switch --no-track -C`、`for-each-ref --contains refs/remotes`、`for-each-ref refs/aidea/discarded/`、`rev-list --count --merges`、`ls-files --others --directory`、`ls-files --stage`、`ls-tree -r -z --full-tree`、`update-ref`（帶 `""` 建立、帶雜湊刪除）；分支的刪除、復原與改名另用 `branch -d|-D -- <名稱>`、`branch -m -- <舊> <新>`、`branch --no-track -- <名稱> <雜湊>`、`branch --unset-upstream -- <名稱>`、`config --local --no-includes --null --get-all -- branch.<名稱>.remote|merge`、`config --local --replace-all|--add -- branch.<名稱>.remote|merge <值>`、`worktree list --porcelain -z`、`for-each-ref --format=%(refname)%00%(objectname)%00%(symref) refs/heads/`、`rev-parse --end-of-options <名稱>@{upstream}`；遠端同步與推送另用 `config --get branch.<名稱>.remote|merge`、`config branch.<名稱>.remote|merge <值>`（推送成功後設上游）、`-c branch.<名稱>.remote=… -c branch.<名稱>.merge=… for-each-ref --format=%(upstream)`、`remote get-url [--push --all]`、`rev-list --left-right --count`、`push --porcelain`（含 `--force-with-lease=refs/heads/<名稱>:<雜湊>`）、`symbolic-ref`；合併視窗另用 `cat-file`（`-s`、`blob`、`--filters --path=`）、`check-attr -z`、`diff`（比兩個 blob，`--no-ext-diff --no-textconv --text --no-indent-heuristic --inter-hunk-context=0 -U0 --diff-algorithm=histogram`）；收 pathspec 的指令都用 `:(literal)<路徑>`；並以 `env LC_ALL=C` 執行）、`rg`、`codegraph`（`query`、`callers`，帶 `--json`）、`git rev-parse --show-toplevel`、`git ls-files`、`ls -1Ap`、`test -d`（也用在偵測 rebase 進行中）、`test -f`（diff 分頁的 `Open File`）、`sh -c`（把 `rg` 接到 `head`；建立檔案時用 noclobber）、`perl -e`（精確搬移：只用 `rename`，目的已存在就拒絕）、`mkdir`、`cp -R`、`rm -rf`、`rmdir`（右鍵選單的建立、複製與清理暫存資料夾）、`/usr/bin/trash -s`（右鍵選單的 Delete…）、`chmod`（合併視窗的 `Accept Left`、`Accept Right` 照所選那一邊設定執行權限）。
- shared 狀態：`aidea.panes`（根目錄 → 窗格 id）、`aidea.open`（最近一次開檔要求）、`aidea.diff`（最近一次開 diff 分頁的要求）、`aidea.recent`（根目錄 → 最多 40 個路徑）、`aidea.merge`（合併視窗的進度，`{ [根目錄 + "\n" + 路徑]: { mode, identity, states, at } }`）、`aidea.merge.draft`（編輯到一半的內容，`{ [根目錄 + "\n" + 路徑]: { identity, block, base, text, at } }`），兩者各最多 20 筆、30 天；`aidea.reset`（`Git Reset` 視窗的答案，`{ token, mode, at }`，面板比對代號與時間後取用）；`aidea.rename`（改名視窗的答案，`{ token, name, unset, at }`，規則同 `aidea.reset`）。localStorage：`aidea.tabs:<根目錄>`；agita 另有 `aidea.git.cols`（左右兩欄的寬度）與 `aidea.git:<根目錄>`（選到的分支與收合的資料夾）。Smart Checkout 進行中會在 repo 裡留一個 `refs/aidea/smart-checkout/<代號>` 的備份 ref，結束時移除（怎麼取回見 `docs/internals.md`）；`Hard` 重設與 `Force Checkout` 丟掉的修改留在 `refs/aidea/discarded/` 底下（見上面的「丟掉修改的備份」）；`Smart Merge`、`Stash Changes and Retry` 的備份在 `refs/aidea/apply/` 底下（取回方式見上面的「備份 ref」）。
- `keys.json`：`global` 七個鍵，以及與 `editor.js` 的 `KEYS` 陣列一致的 `mod:aidea` 區段 24 個鍵。
- 圖檔：`mods/aidea/aidea.svg`、`mods/aidea/agita.svg`（兩顆按鈕的圖示，16×16 全彩）。不連網路。

**注意事項：**

- 這個版本的 Herdr，`init(props, cx)` 的第一個參數是 `undefined`。要從 `"herdr"` 匯入 `props()` 來讀。
- mod 無法得知自己的窗格 id。每個編輯器用 400ms 的計時器，認領還沒被登記的 `aidea` 窗格。
- `EditorState` 不提供游標的螢幕座標、文字裝飾、點擊位置、行號欄標記。所以跟著游標的選單、滑鼠移到名稱上的底線、錯誤波浪線、行內提示、程式控制的多游標都做不到。
- `set_selected_range` 只捲到目標剛好看得見。要讓目標落在畫面內側，先選下方 12 行、再選上方 6 行、最後選目標，各隔 35ms。
- `InputState.set_value` 不一定觸發 `change`。逐一跳到符合處之前，先比對記下的搜尋字與輸入框內容。
- 有 `overflow_y_scrollbar` 的清單需要明確高度；用 `max_h` 會塌成零高。
- 「有沒有修改」要用目前內容與上次的磁碟內容比較來判斷，不要靠旗標。
- `rg` 一定要接 `head`：否則搜常見的字會印出整個專案。
- 同一個鍵可能到達兩次，一次是 key context 的動作，一次經由 `keys.json`。60ms 內重複的同名指令要丟掉。
- 改快捷鍵要同時改 `editor.js` 的 `KEYS` 與 `keys.json` 的 `mod:aidea` 區段。
- Herdr 只在第一次看到這個 mod 時，把它加進當時顯示的個人 layout 的 `link_handlers`。其他 layout 要手動加。
- 原始版本沒有驗證過的：真實按鍵與滑鼠點擊、取代與全部取代、衝突橫幅的兩個按鈕、cmd-click 終端機連結、淺色主題。已知問題列在 `docs/spec.md`。

**完成的判斷：**

每一項都用 `herdr-app do` 與 `herdr-app shot` 檢查；按鍵無法送出。

- 六個 mod 的 `herdr-app check` 都通過，`herdr-app status` 沒有錯誤。
- 以 `{"direction":"right","mod":"aidea","props":{"root":"/path/to/project"}}` 執行 `pane.split` 會出現編輯窗格，裡面的 PHP 檔有上色。
- 麵包屑顯示游標所在的路徑、類別與方法，以及「行:列」。
- `aidea.structure` 列出檔案的類別與函式，並選在游標所在的那一項。
- 在方法呼叫上執行 `aidea.definition` 會開到宣告它的檔案與正確的行；名稱有多個候選時，依 `::` 或 `->` 前面的類別縮小後列出。
- 在函式上執行 `aidea.usages` 先顯示索引的呼叫點，再顯示全文結果；在 `$變數` 上只顯示所在函式內的出現處。
- `aidea.complete` 列出檔案裡的字。
- `aidea.find` 顯示符合數；`aidea.duplicate`、`aidea.comment`、`aidea.moveUp`、`aidea.moveDown` 會改變內容；`aidea.save` 寫入檔案。
- 在磁碟上改一個開著且沒有修改的檔案，幾秒內編輯器會重新載入。
- `aidea.tree` 顯示專案樹。
- 在終端機建立或刪除專案裡的檔案，專案樹幾秒內自動跟上；收合的資料夾再展開、切到別的 app 再切回 Herdr 時也會重讀。
- 以 `{"name":"aidea-files"}` 執行 `mod.open` 會出現搜尋彈窗；四個模式都有結果與預覽。
- 從彈窗開檔會開在該根目錄既有的編輯窗格。
- layout 有 `aidea-git-panel` 節點時，以 `layout.toggle` 帶 `{"id":"aidea-git-panel"}` 顯示它，面板列出目前專案的分支與提交；再切換一次隱藏，再顯示後選取的分支與提交不變。（部分項目仍未在實機上確認，見 `docs/spec.md` 的 GP 章。）
