## Why

專案樹的右鍵選單（change `tree-context-menu`）可以新增、改名、搬移、複製，但不能刪除。要刪檔案還是得切到終端機或 Finder。Kay 在實機確認時提出要補上。

Delete 當初沒有做，是因為它不在 Kay 圈選的範圍裡，而且性質和其他項目不同：其餘項目都保證不會讓東西消失，Delete 是唯一會的，值得單獨決定做法。

## What Changes

- 選單新增 **Delete…**，放在 Rename… 的下面、同一組。檔案與資料夾有，專案根目錄（空白處）沒有。
- 刪除的方式是**丟進垃圾桶**，不是永久刪除。誤刪可以從 macOS 的垃圾桶放回原處。
- 選了 Delete… 之後不會立刻刪：跳出一個置中的確認彈窗，按 Enter 或點 `Delete` 才執行，按 Esc 或點 `Cancel` 取消。資料夾的訊息會註明連同裡面的內容。彈窗開著時鍵盤只歸它，編輯器裡的 Enter 和刪除無關。
- 被刪的檔案（或被刪資料夾底下的檔案）如果開著分頁：
  - 任何一個有未存檔的修改：**拒絕刪除**並提示是哪個檔案。先存檔或關掉分頁再刪。
  - 都沒有未存檔的修改：刪除成功後關掉這些分頁。
  - 按下確認之後、刪除完成之前才被修改的分頁不會被關掉，內容保留，並顯示檔案已刪除的提示。編輯器不會因為刪除而丟掉未存檔的內容。
- 刪除成功後，專案樹重新讀取；被剪下或複製、還沒貼上的項目如果就是被刪的東西（或在它底下），那份記錄一併清掉；跳轉歷史裡指向被刪檔案的位置也移除。
- 沿用現有的規則：同一時間只有一個檔案操作；受影響的分頁正在存檔時拒絕；失敗時顯示一行原因且不改動編輯器狀態。

不在範圍內：

- 永久刪除（不經過垃圾桶）。
- 在編輯器裡還原刪除。還原請到垃圾桶「放回原處」。
- 刪除的快捷鍵。`⌘⌫` 已經是「刪除這一行」，不另外綁鍵。
- 一次刪除多個項目。
- 同一個專案同時開在另一個編輯器時，同步那一邊的分頁（與 `tree-context-menu` 相同的限制）。

## Capabilities

### New Capabilities

（無）

### Modified Capabilities

- `tree-context-menu`：選單項目表新增 Delete…；新增「刪除」的需求（確認、丟進垃圾桶、開著的分頁的處理、刪除後的狀態清理）。

## Impact

- `mods/aidea/tree.js`、`tests/tree.test.mjs`：選單項目加上 `delete`；新增判斷「哪些分頁受影響、能不能刪」與「刪除後要丟掉哪些路徑」的純函式。
- `mods/aidea/fsops.js`、`tests/fsops.test.mjs`：新增 `trashPath`，執行 macOS 內建的 `/usr/bin/trash`（macOS 15 起提供）。
- `mods/aidea/treemenu.js`：Delete… 的動作、確認後的執行、刪除後的同步。
- 新增 `mods/aidea/confirmview.js`：確認彈窗的畫面；`mods/aidea/main.js` 依 `props().view` 選用它。
- 新增一個 Herdr shared 狀態 `aidea.confirm`：彈窗把確認的結果傳回編輯器。
- `mods/aidea/editor.js`：在畫面更新與定時檢查時接收確認的結果；檔案操作進行中略過磁碟檢查；存檔被擋下的訊息改成通用的 `Not saved: a file operation is running`。
- `docs/spec.md`、`docs/internals.md`、`RECIPE.md`：新增條目與外部程式 `trash`。
- 這是編輯器第一個會讓專案裡的檔案消失的功能。
- 只支援 macOS（與 `tree-context-menu` 相同）。
- 安裝時會讓開著的編輯器重載。
