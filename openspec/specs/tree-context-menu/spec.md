# tree-context-menu Specification

## Purpose
專案樹的右鍵選單：選單的出現與關閉、各項目在檔案、資料夾、專案根目錄上是否出現、新增、改名、剪下、複製、貼上、複製路徑、從檔案找引用、限定資料夾搜尋各自的行為，檔案操作不覆蓋既有檔案、開著的分頁跟著新路徑的規則，以及刪除：用彈窗確認、丟進垃圾桶、有未存檔修改時不刪、刪除後清理編輯器狀態。逐條的行為與驗證狀態另見 `docs/spec.md` 的 UI-25 至 UI-41 與 UI-49。
## Requirements
### Requirement: 右鍵開啟選單
在專案樹的檔案列、資料夾列或空白處按下滑鼠右鍵時，編輯器 SHALL 在滑鼠位置顯示選單。選單 SHALL 畫在編輯器的範圍內；位置超出編輯器下緣或右緣時 SHALL 移到範圍內。點在空白處時，選單的對象是專案根目錄。沒有專案根目錄時 SHALL NOT 顯示選單。Herdr 的縮放比例不是 1 時，選單 SHALL 仍然出現在滑鼠位置。

#### Scenario: 在檔案上按右鍵
- **WHEN** 使用者在專案樹的某個檔案列上按右鍵
- **THEN** 選單出現在滑鼠位置，對象是該檔案

#### Scenario: 在空白處按右鍵
- **WHEN** 使用者在專案樹最後一列下方的空白處按右鍵
- **THEN** 選單出現，對象是專案根目錄

#### Scenario: 靠近下緣
- **WHEN** 使用者在編輯器最下方的列上按右鍵，選單往下畫會超出編輯器
- **THEN** 選單整個顯示在編輯器範圍內

#### Scenario: 左鍵行為不變
- **WHEN** 使用者用左鍵點專案樹的資料夾或檔案
- **THEN** 資料夾展開或收合、檔案開啟，與原本相同

### Requirement: 關閉選單
選單 SHALL 在以下任一情況關閉：選了項目、在選單外按下滑鼠、按 Esc、切換到另一個專案、專案樹被關掉。選單開著時按 Esc SHALL 只關閉選單，不關閉指令列或結果面板。開啟選單時鍵盤焦點 SHALL 移到編輯器，所以焦點原本在終端機時 Esc 一樣能關閉選單。

#### Scenario: 點選單外面
- **WHEN** 選單開著，使用者在編輯區按左鍵
- **THEN** 選單關閉

#### Scenario: 只有選單開著時按 Esc
- **WHEN** 指令列與結果面板都沒開，選單開著，使用者按 Esc
- **THEN** 選單關閉

#### Scenario: 焦點原本在終端機
- **WHEN** 鍵盤焦點在終端機，使用者在停靠面板的專案樹上按右鍵開啟選單，再按 Esc
- **THEN** 選單關閉，終端機沒有收到 Esc

#### Scenario: 選單與結果面板都開著時按 Esc
- **WHEN** 選單與結果面板都開著，使用者按 Esc
- **THEN** 選單關閉，結果面板仍然開著

### Requirement: 選單項目依對象而定
選單 SHALL 依對象顯示下列項目，順序固定，組與組之間有分隔線：

| 項目 | 檔案 | 資料夾 | 根目錄（空白處） |
| --- | --- | --- | --- |
| New File… | 有 | 有 | 有 |
| New Directory… | 有 | 有 | 有 |
| Cut | 有 | 有 | 無 |
| Copy | 有 | 有 | 無 |
| Copy Path | 有 | 有 | 有 |
| Copy Relative Path | 有 | 有 | 有 |
| Paste | 有剪貼內容時 | 有剪貼內容時 | 有剪貼內容時 |
| Find Usages | 檔名主幹是合法識別字時 | 無 | 無 |
| Find in Files… | 有 | 有 | 有 |
| Rename… | 有 | 有 | 無 |
| Delete… | 有 | 有 | 無 |

Delete… SHALL 自己一組，排在選單最後，和 Rename… 之間有分隔線。檔名主幹是檔名第一個 `.` 之前的部分；合法識別字是英文字母或底線開頭、後面只有英數字與底線。

#### Scenario: 資料夾的選單
- **WHEN** 沒有剪貼內容，使用者在資料夾上按右鍵
- **THEN** 選單有 New File…、New Directory…、Cut、Copy、Copy Path、Copy Relative Path、Find in Files…、Rename…、Delete…，沒有 Paste 與 Find Usages

#### Scenario: 主幹不是識別字的檔案
- **WHEN** 使用者在 `docker-compose.yml` 上按右鍵
- **THEN** 選單沒有 Find Usages

#### Scenario: 根目錄的選單
- **WHEN** 使用者在空白處按右鍵
- **THEN** 選單沒有 Cut、Copy、Rename…、Delete…、Find Usages

#### Scenario: Delete… 與 Rename… 分開
- **WHEN** 使用者在檔案上按右鍵
- **THEN** Rename… 與 Delete… 之間有一條分隔線，Delete… 是選單最後一個項目

### Requirement: 新增檔案與資料夾
New File… 與 New Directory… SHALL 在編輯器上方的指令列要求輸入名稱，Enter 送出、Esc 取消。新項目 SHALL 建立在對象資料夾裡；對象是檔案時建立在它所在的資料夾。新檔案建立後 SHALL 在編輯器開啟。新項目 SHALL 出現在專案樹上；它所在的資料夾原本是收合的就 SHALL 展開。

#### Scenario: 在資料夾裡新增檔案
- **WHEN** 使用者在資料夾 `src` 上選 New File…，輸入 `a.js` 後按 Enter
- **THEN** `src/a.js` 被建立成空檔案，在編輯器開啟，並出現在專案樹的 `src` 底下

#### Scenario: 在收合的資料夾裡新增
- **WHEN** 資料夾 `src` 在專案樹上是收合的，使用者在它上面選 New File… 並輸入 `a.js`
- **THEN** `src` 展開，`a.js` 顯示在它底下

#### Scenario: 在檔案上新增資料夾
- **WHEN** 使用者在 `src/a.js` 上選 New Directory…，輸入 `lib` 後按 Enter
- **THEN** `src/lib` 被建立

#### Scenario: 取消
- **WHEN** 使用者選 New File… 後按 Esc
- **THEN** 指令列關閉，沒有建立任何東西

### Requirement: 名稱檢查
輸入的名稱 SHALL 被拒絕並顯示原因，指令列保持開啟，當名稱是空字串、`.`、`..`、含 `/`、含控制字元、或前後有空白。

#### Scenario: 名稱含斜線
- **WHEN** 使用者在 New File… 輸入 `a/b.js` 後按 Enter
- **THEN** 沒有建立任何東西，顯示名稱不合法的原因，指令列仍然開著

### Requirement: 不覆蓋既有的檔案
新增、改名、貼上的目標路徑已經存在時（一般檔案、資料夾、符號連結，包含壞掉的符號連結），編輯器 SHALL 拒絕並顯示提示，不修改、不取代目標，也不改動來源。操作成功時，結果 SHALL 正好位於目標路徑；目標路徑在操作當下才被別的程式建立時，編輯器 SHALL NOT 把來源放進該路徑底下，也 SHALL NOT 覆蓋它。

#### Scenario: 新增同名檔案
- **WHEN** `src/a.js` 已存在，使用者在 `src` 上選 New File… 並輸入 `a.js`
- **THEN** `src/a.js` 的內容不變，顯示已存在的提示

#### Scenario: 改成已存在的名稱
- **WHEN** `src` 裡有 `a.js` 與 `b.js`，使用者把 `a.js` 改名為 `b.js`
- **THEN** 兩個檔案都不變，顯示已存在的提示

#### Scenario: 目標是既有的資料夾
- **WHEN** `src` 裡有檔案 `a.js` 與資料夾 `b.js`，使用者把 `a.js` 改名為 `b.js`
- **THEN** `a.js` 留在原處，資料夾 `b.js` 的內容不變，顯示已存在的提示

#### Scenario: 目標是來源的硬連結
- **WHEN** `src/a.js` 與 `src/b.js` 是同一個檔案的兩個硬連結，使用者把 `a.js` 改名為 `b.js`
- **THEN** 兩個名稱都還在，顯示已存在的提示，分頁仍指向 `src/a.js`

#### Scenario: 目標是壞掉的符號連結
- **WHEN** `src/b.js` 是指向不存在路徑的符號連結，使用者把 `src/a.js` 改名為 `b.js`
- **THEN** 兩者都不變，顯示已存在的提示

#### Scenario: 複製後貼回同一個資料夾
- **WHEN** 使用者複製 `src/a.js`，在 `src` 上選 Paste
- **THEN** 沒有建立任何東西，顯示已存在的提示

### Requirement: 改名
Rename… SHALL 在指令列要求輸入新名稱，並預先填入目前的名稱。送出後只改變該檔案或資料夾的名稱，位置不變。編輯器 SHALL NOT 修改任何檔案內容裡的引用。

#### Scenario: 改檔名
- **WHEN** 使用者在 `src/a.js` 上選 Rename…，把名稱改成 `b.js` 後按 Enter
- **THEN** `src/a.js` 變成 `src/b.js`，專案樹顯示新名稱

#### Scenario: 只改大小寫
- **WHEN** 使用者把 `src/foo.php` 改名為 `Foo.php`
- **THEN** 檔案變成 `src/Foo.php`，不論磁碟分不分大小寫

#### Scenario: 預先選取
- **WHEN** 使用者在 `a.test.js` 上選 Rename…
- **THEN** 輸入框的內容是 `a.test.js`，選取的是 `a.test`

#### Scenario: 名稱沒改
- **WHEN** 使用者選 Rename… 後直接按 Enter
- **THEN** 指令列關閉，沒有任何變動，也不顯示錯誤

### Requirement: 剪下、複製與貼上
Cut 與 Copy SHALL 讓編輯器記住對象（一次一個檔案或資料夾），各專案分開記。Paste SHALL 把記住的項目放進對象資料夾（對象是檔案時用它所在的資料夾），名稱不變：來自 Cut 是搬移，來自 Copy 是複製（資料夾連同內容）。Cut 貼上成功後 SHALL 清掉記住的項目；Copy 貼上後 SHALL 保留，可以再貼。被剪下的項目 SHALL 在專案樹上以較暗的顏色顯示。貼上後目的資料夾原本是收合的就 SHALL 展開。搬移 SHALL 是單一步驟；來源與目的在不同磁碟區時 SHALL 拒絕並提示，不改用複製加刪除。這份記錄 SHALL NOT 讀寫系統剪貼簿。

#### Scenario: 搬移檔案
- **WHEN** 使用者在 `src/a.js` 上選 Cut，再在資料夾 `lib` 上選 Paste
- **THEN** 檔案變成 `lib/a.js`，`src/a.js` 不存在，之後的選單不再有 Paste

#### Scenario: 複製資料夾
- **WHEN** 使用者在資料夾 `src` 上選 Copy，再在資料夾 `backup` 上選 Paste
- **THEN** `backup/src` 存在且內容與 `src` 相同，`src` 不變，選單仍有 Paste

#### Scenario: 把資料夾貼進自己
- **WHEN** 使用者剪下或複製資料夾 `src`，在 `src/lib` 上選 Paste
- **THEN** 沒有任何變動，顯示不能貼進自己的提示

#### Scenario: 跨磁碟區
- **WHEN** 使用者剪下一個檔案，貼進位於另一個磁碟區的資料夾
- **THEN** 檔案留在原處，顯示不能搬到另一個磁碟區的提示

#### Scenario: 剪下後貼回原處
- **WHEN** 使用者剪下 `src/a.js`，在 `src` 上選 Paste
- **THEN** 沒有任何變動

### Requirement: 開著的分頁跟著新路徑
檔案被改名或搬移，或它上層的任何資料夾被改名或搬移時，開著這個檔案的分頁 SHALL 換到新路徑，編輯內容、游標與未存檔的修改 SHALL 保留，之後存檔 SHALL 寫到新路徑。專案樹上原本展開的資料夾 SHALL 維持展開。這條只適用於發動操作的那個編輯器；同一個專案同時開在另一個編輯器（例如停靠面板之外的編輯窗格）時，那一邊不會跟上。受影響的分頁正在存檔時，操作 SHALL 被拒絕並提示。檔案操作進行中，對受影響路徑的存檔 SHALL 被拒絕並提示；同一時間 SHALL 只有一個檔案操作在進行。改名或搬移 SHALL NOT 讓分頁出現「檔案已在磁碟上刪除」的提示。

#### Scenario: 改名有未存檔修改的檔案
- **WHEN** `src/a.js` 開著且有未存檔的修改，使用者把它改名為 `b.js`
- **THEN** 分頁標題變成 `b.js`，修改的內容還在，仍標示為未存檔；存檔後內容寫在 `src/b.js`

#### Scenario: 複製進行中存檔
- **WHEN** 使用者複製一個大資料夾並貼上，複製還沒完成時，對來源資料夾底下開著的檔案按存檔
- **THEN** 不存檔，顯示檔案操作進行中的提示

#### Scenario: 不出現已刪除的提示
- **WHEN** 使用者把開著且沒有修改的 `src/a.js` 改名為 `b.js`，之後等待數秒
- **THEN** 分頁沒有顯示檔案已刪除的提示

#### Scenario: 操作途中換了專案
- **WHEN** 使用者在停靠面板貼上一個大資料夾，複製還沒完成時焦點換到另一個專案的終端機，面板跟著切到那個專案
- **THEN** 複製完成後，另一個專案的分頁與專案樹不受影響；切回原專案時專案樹顯示貼上的結果

#### Scenario: 改名上層資料夾
- **WHEN** `src/lib/a.js` 開著，使用者把資料夾 `src` 改名為 `source`
- **THEN** 分頁指向 `source/lib/a.js`，專案樹上 `source` 與 `source/lib` 維持展開

### Requirement: 複製路徑
Copy Path SHALL 把對象的絕對路徑寫進系統剪貼簿。Copy Relative Path SHALL 寫入相對專案根目錄的路徑；對象是根目錄時寫入 `.`。根目錄的絕對路徑 SHALL NOT 帶結尾斜線。

#### Scenario: 相對路徑
- **WHEN** 專案根目錄是 `/path/to/project`，使用者在 `src/a.js` 上選 Copy Relative Path
- **THEN** 系統剪貼簿的內容是 `src/a.js`

#### Scenario: 絕對路徑
- **WHEN** 專案根目錄是 `/path/to/project`，使用者在 `src/a.js` 上選 Copy Path
- **THEN** 系統剪貼簿的內容是 `/path/to/project/src/a.js`

### Requirement: 從檔案找引用
Find Usages SHALL 用檔名主幹當名稱，執行與鍵盤找引用相同的搜尋，結果顯示在結果面板。

#### Scenario: 類別檔
- **WHEN** 使用者在 `Foo.php` 上選 Find Usages
- **THEN** 結果面板顯示名稱 `Foo` 的引用

### Requirement: 限定資料夾的檔案內搜尋
Find in Files… SHALL 開啟搜尋彈窗的文字搜尋模式，範圍限定在對象資料夾（對象是檔案時用它所在的資料夾；對象是根目錄時不限定）。彈窗 SHALL 顯示目前限定的資料夾，專案根目錄的路徑很長時也 SHALL 看得到範圍的尾端。結果 SHALL 只包含該資料夾底下的檔案，路徑仍相對專案根目錄。範圍 SHALL 只套用在文字搜尋模式；切到其他模式時 SHALL NOT 套用，也 SHALL NOT 顯示。

#### Scenario: 限定在資料夾
- **WHEN** 使用者在資料夾 `src` 上選 Find in Files…，輸入搜尋字串
- **THEN** 結果只有 `src/` 底下的檔案，彈窗上看得到範圍是 `src`

#### Scenario: 名稱以連字號開頭的資料夾
- **WHEN** 使用者在資料夾 `-tmp` 上選 Find in Files…，輸入搜尋字串
- **THEN** 結果只有 `-tmp/` 底下的檔案

#### Scenario: 切換模式
- **WHEN** 限定在 `src` 的搜尋彈窗開著，使用者切到 Files 模式
- **THEN** 列出整個專案的檔案，彈窗不顯示範圍

#### Scenario: 從根目錄開啟
- **WHEN** 使用者在空白處選 Find in Files…
- **THEN** 搜尋彈窗的行為與按 Find in Files 按鈕相同

### Requirement: 操作失敗不留下半套狀態
檔案操作失敗時（權限不足、來源已不存在、逾時等），編輯器 SHALL 顯示一行原因，不改動分頁與記住的剪貼項目，並重新讀取相關的資料夾讓專案樹反映實際狀態。

#### Scenario: 來源已被刪除
- **WHEN** 使用者剪下 `src/a.js` 之後，該檔案在編輯器外被刪除，使用者再選 Paste
- **THEN** 顯示失敗的原因，專案樹重新讀取後不再顯示 `src/a.js`

### Requirement: 刪除前要確認
選了 Delete… 之後，編輯器 SHALL NOT 立刻刪除，而是開啟一個置中的確認彈窗。彈窗 SHALL 顯示對象的名稱，並說明它會被移到垃圾桶；對象是資料夾時 SHALL 註明連同裡面的內容。彈窗 SHALL 有 `Delete` 與 `Cancel` 兩個按鈕。按 Enter 或點 `Delete` SHALL 關閉彈窗並執行刪除；按 Esc 或點 `Cancel` SHALL 關閉彈窗且不改動任何東西。彈窗開著時，鍵盤輸入 SHALL 只由彈窗處理：Enter 不會被輸入到程式碼裡，也不會觸發編輯器的其他功能。彈窗關閉之後，編輯器裡的任何按鍵 SHALL NOT 執行刪除。一次確認 SHALL 只對應彈窗上顯示的那一個對象，而且只執行一次。確認之後如果編輯器已經換到另一個專案，SHALL NOT 刪除任何東西。

#### Scenario: 確認後刪除
- **WHEN** 使用者在 `src/a.js` 上選 Delete…，彈窗出現後按 Enter
- **THEN** 彈窗關閉，`src/a.js` 被刪除

#### Scenario: 取消
- **WHEN** 使用者在 `src/a.js` 上選 Delete…，彈窗出現後按 Esc
- **THEN** 彈窗關閉，`src/a.js` 還在

#### Scenario: 用按鈕確認與取消
- **WHEN** 使用者在 `src/a.js` 上選 Delete…，點彈窗的 `Cancel`；再選一次 Delete…，點 `Delete`
- **THEN** 第一次 `src/a.js` 還在；第二次它被刪除

#### Scenario: 資料夾的確認訊息
- **WHEN** 使用者在資料夾 `src` 上選 Delete…
- **THEN** 彈窗上有 `src`，並表明裡面的內容會一起刪除

#### Scenario: 確認時不會打進程式碼
- **WHEN** 有檔案開著，使用者在專案樹選 Delete… 後在彈窗按 Enter
- **THEN** 開著的檔案內容沒有多出一行

#### Scenario: 取消之後的 Enter 不會刪除
- **WHEN** 使用者在 `src/b.js` 上選 Delete…，按 Esc 關閉彈窗，接著在編輯器裡按 Enter（在程式碼區、結果面板或任何地方）
- **THEN** `src/b.js` 還在

#### Scenario: 先取消再確認另一個
- **WHEN** 使用者在 `src/a.js` 上選 Delete… 後取消，再在 `src/b.js` 上選 Delete… 並確認
- **THEN** 只有 `src/b.js` 被刪除，`src/a.js` 還在

### Requirement: 刪除是丟進垃圾桶
刪除 SHALL 把對象移到 macOS 的垃圾桶，可以從垃圾桶放回原處。對象是符號連結時 SHALL 只移走連結本身，連結指向的東西不變。對象是壞掉的符號連結時同樣移走連結本身。編輯器 SHALL NOT 永久刪除任何檔案；移到垃圾桶做不到時（例如系統沒有提供這個功能）SHALL 顯示原因且不刪除。編輯器 SHALL NOT 刪除專案根目錄本身。

#### Scenario: 刪除檔案
- **WHEN** 使用者確認刪除 `src/a.js`
- **THEN** `src/a.js` 不在原處，垃圾桶裡有 `a.js`，專案樹不再顯示它

#### Scenario: 刪除資料夾
- **WHEN** 使用者確認刪除資料夾 `src`
- **THEN** `src` 連同裡面的內容都在垃圾桶裡

#### Scenario: 刪除符號連結
- **WHEN** `link.js` 是指向 `real.js` 的符號連結，使用者確認刪除 `link.js`
- **THEN** `link.js` 不在原處，`real.js` 還在且內容不變

#### Scenario: 對象已經不存在
- **WHEN** 使用者選了 Delete… 之後，該檔案在編輯器外被刪除，使用者再按 Enter
- **THEN** 顯示已不存在的提示，專案樹重新讀取後不再顯示它

### Requirement: 有未存檔修改時不刪除
被刪的檔案，或被刪資料夾底下的任何檔案，如果開著分頁且有未存檔的修改，編輯器 SHALL 拒絕刪除並提示是哪個檔案，不刪除任何東西，也不關閉任何分頁。受影響的分頁正在存檔時 SHALL 拒絕並提示。這項檢查 SHALL 在確認之後、執行刪除之前進行，被拒絕時彈窗已經關閉，提示顯示在編輯器的狀態列。

#### Scenario: 檔案有未存檔修改
- **WHEN** `src/a.js` 開著且有未存檔的修改，使用者對它選 Delete… 並按 Enter
- **THEN** `src/a.js` 還在，分頁與修改都還在，顯示它有未存檔修改的提示

#### Scenario: 資料夾底下有未存檔修改
- **WHEN** `src/lib/a.js` 開著且有未存檔的修改，使用者對資料夾 `src` 選 Delete… 並按 Enter
- **THEN** `src` 還在，顯示 `a.js` 有未存檔修改的提示

### Requirement: 刪除後清理編輯器狀態
刪除成功後，開著被刪檔案（或被刪資料夾底下檔案）而且沒有未存檔修改的分頁 SHALL 關閉，不出現「檔案已在磁碟上刪除」的橫幅。從按下確認到刪除完成之間才被修改的分頁 SHALL NOT 關閉：它的內容 SHALL 保留，並顯示檔案已在磁碟上刪除的提示。編輯器 SHALL NOT 因為刪除而丟掉任何未存檔的編輯內容。專案樹 SHALL 重新讀取上層資料夾，不再顯示被刪的項目。被剪下或複製、還沒貼上的項目如果是被刪的東西或在它底下，那份記錄 SHALL 清掉，選單不再有 Paste。跳轉歷史裡指向被刪檔案的位置 SHALL 移除。這些只適用於發動操作的那個編輯器。刪除失敗時 SHALL NOT 關閉分頁或清掉記錄。

#### Scenario: 關閉分頁
- **WHEN** `src/a.js` 與 `src/b.js` 都開著且沒有修改，使用者確認刪除 `src/a.js`
- **THEN** `a.js` 的分頁關閉，`b.js` 的分頁還在

#### Scenario: 刪除資料夾時關閉底下的分頁
- **WHEN** `src/lib/a.js` 與 `docs/readme.md` 都開著且沒有修改，使用者確認刪除資料夾 `src`
- **THEN** `a.js` 的分頁關閉，`readme.md` 的分頁還在

#### Scenario: 刪除執行期間才修改
- **WHEN** 使用者確認刪除開著且沒有修改的 `src/a.js`，在刪除完成之前又在它的程式碼區打了字
- **THEN** `src/a.js` 進了垃圾桶，它的分頁還在，打的字還在，並顯示檔案已在磁碟上刪除的提示

#### Scenario: 被剪下的項目被刪除
- **WHEN** 使用者剪下 `src/a.js`，接著確認刪除 `src/a.js`
- **THEN** 之後的選單沒有 Paste

#### Scenario: 名稱開頭相同的鄰居不受影響
- **WHEN** `src/a.js` 與 `src2/a.js` 都開著，使用者確認刪除資料夾 `src`
- **THEN** `src2/a.js` 的分頁還在

### Requirement: 刪除成功後顯示訊息
刪除成功後，編輯器 SHALL 在狀態列顯示一行訊息，內容包含被刪的項目的名稱，並說明它被移到垃圾桶。刪除被拒絕或失敗時 SHALL NOT 顯示這個訊息。

#### Scenario: 刪除檔案
- **WHEN** 使用者確認刪除 `src/a.js`，刪除成功
- **THEN** 狀態列顯示 `Moved a.js to the Trash`

#### Scenario: 刪除資料夾
- **WHEN** 使用者確認刪除資料夾 `src/lib`，刪除成功
- **THEN** 狀態列顯示 `Moved lib to the Trash`

#### Scenario: 刪除被拒絕
- **WHEN** `src/a.js` 有未存檔修改，使用者確認刪除 `src/a.js`
- **THEN** 狀態列顯示有未存檔修改的提示，沒有顯示移到垃圾桶的訊息

#### Scenario: 刪除失敗
- **WHEN** 使用者確認刪除一個已經在編輯器外被刪掉的檔案
- **THEN** 狀態列顯示已不存在的提示，沒有顯示移到垃圾桶的訊息

