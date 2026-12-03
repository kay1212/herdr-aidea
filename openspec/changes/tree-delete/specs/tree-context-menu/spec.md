## MODIFIED Requirements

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

Rename… 與 Delete… 在同一組。檔名主幹是檔名第一個 `.` 之前的部分；合法識別字是英文字母或底線開頭、後面只有英數字與底線。

#### Scenario: 資料夾的選單
- **WHEN** 沒有剪貼內容，使用者在資料夾上按右鍵
- **THEN** 選單有 New File…、New Directory…、Cut、Copy、Copy Path、Copy Relative Path、Find in Files…、Rename…、Delete…，沒有 Paste 與 Find Usages

#### Scenario: 主幹不是識別字的檔案
- **WHEN** 使用者在 `docker-compose.yml` 上按右鍵
- **THEN** 選單沒有 Find Usages

#### Scenario: 根目錄的選單
- **WHEN** 使用者在空白處按右鍵
- **THEN** 選單沒有 Cut、Copy、Rename…、Delete…、Find Usages

## ADDED Requirements

### Requirement: 刪除前要確認
選了 Delete… 之後，編輯器 SHALL NOT 立刻刪除，而是在上方的指令列顯示確認訊息，訊息裡有對象的名稱；對象是資料夾時 SHALL 註明連同裡面的內容。確認訊息旁 SHALL 有 `Delete` 與 `Cancel` 兩個按鈕。按 Enter 或點 `Delete` SHALL 執行刪除，按 Esc 或點 `Cancel` SHALL 取消且不改動任何東西。確認訊息出現時鍵盤焦點 SHALL 在編輯器上而不在程式碼區，Enter 不會被當成文字輸入到程式碼裡。Enter SHALL 只在鍵盤焦點沒有被移到別處、而且沒有開著的右鍵選單時執行刪除；焦點在程式碼區時 Enter SHALL 是一般的換行，不刪除任何東西。切換到另一個專案時，確認訊息 SHALL 關閉。

#### Scenario: 確認後刪除
- **WHEN** 使用者在 `src/a.js` 上選 Delete…，指令列出現確認訊息後按 Enter
- **THEN** `src/a.js` 被刪除，指令列關閉

#### Scenario: 取消
- **WHEN** 使用者在 `src/a.js` 上選 Delete…，指令列出現確認訊息後按 Esc
- **THEN** `src/a.js` 還在，指令列關閉

#### Scenario: 資料夾的確認訊息
- **WHEN** 使用者在資料夾 `src` 上選 Delete…
- **THEN** 確認訊息有 `src`，並表明裡面的內容會一起刪除

#### Scenario: 用按鈕確認與取消
- **WHEN** 使用者在 `src/a.js` 上選 Delete…，點指令列的 `Cancel`；再選一次 Delete…，點 `Delete`
- **THEN** 第一次 `src/a.js` 還在；第二次它被刪除

#### Scenario: 在別的檔案按 Enter 不會刪除
- **WHEN** `src/a.js` 開著，使用者對 `src/b.js` 選 Delete…，確認訊息出現後點進 `a.js` 的程式碼區按 Enter
- **THEN** `a.js` 多了一行，`src/b.js` 還在，確認訊息還開著

#### Scenario: 選單開著時按 Enter 不會刪除
- **WHEN** 使用者對 `src/b.js` 選 Delete…，確認訊息出現後又在另一個項目上按右鍵開了選單，再按 Enter
- **THEN** `src/b.js` 還在

#### Scenario: 確認時不會打進程式碼
- **WHEN** 有檔案開著，使用者在專案樹選 Delete… 後按 Enter
- **THEN** 開著的檔案內容沒有多出一行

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
被刪的檔案，或被刪資料夾底下的任何檔案，如果開著分頁且有未存檔的修改，編輯器 SHALL 拒絕刪除並提示是哪個檔案，不刪除任何東西，也不關閉任何分頁。受影響的分頁正在存檔時 SHALL 拒絕並提示。這項檢查 SHALL 在按下 Enter 確認的當下進行。

#### Scenario: 檔案有未存檔修改
- **WHEN** `src/a.js` 開著且有未存檔的修改，使用者對它選 Delete… 並按 Enter
- **THEN** `src/a.js` 還在，分頁與修改都還在，顯示它有未存檔修改的提示

#### Scenario: 資料夾底下有未存檔修改
- **WHEN** `src/lib/a.js` 開著且有未存檔的修改，使用者對資料夾 `src` 選 Delete… 並按 Enter
- **THEN** `src` 還在，顯示 `a.js` 有未存檔修改的提示

#### Scenario: 確認訊息開著時才修改
- **WHEN** 使用者對沒有修改的 `src/a.js` 選 Delete…，確認訊息出現後在程式碼區打了字，再點指令列的 `Delete` 按鈕
- **THEN** `src/a.js` 還在，顯示它有未存檔修改的提示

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
