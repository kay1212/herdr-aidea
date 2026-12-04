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

## ADDED Requirements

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
