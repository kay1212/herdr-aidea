## Why

專案樹的三個 change（右鍵選單、Delete、自動更新）各自留下一些小項目。Kay 在 2026-12-04 挑了三個要做：兩個讓刪除更不容易出錯，一個是自動更新的整體審查找到、當時沒有修的邊界情況。

## What Changes

- **刪除成功後顯示訊息。** 現在刪除成功沒有任何提示，彈窗關掉之後畫面上只是少了一列。改成在狀態列顯示 `Moved <名稱> to the Trash`。
- **Delete… 和 Rename… 之間加分隔線。** 現在兩者緊鄰在同一組，Delete… 就在 Rename… 的正下方，容易點錯。把 Delete… 獨立成選單最後一組。
- **修正：資料夾先讀取失敗、之後變成空的時候，底下的展開狀態沒有清掉。** 重讀時如果新的清單和原本的相同，現在會直接跳過，連「清掉已經不存在的子資料夾」也跳過。資料夾讀取失敗時記下的是空清單而且不清理，之後成功讀到空的內容，就因為「相同」而永遠不清。同名的子資料夾再出現時會是展開的，而且每一輪更新都會白白去讀那些已經不存在的子資料夾。

不在範圍內：

- 前三個 change 留下的其他項目（選單關閉後的鍵盤焦點、Copy 的提示、改副檔名後的語法上色、確認彈窗的路徑從左邊截斷、經由符號連結開啟的非 Git 專案等）。
- 更改預設按鍵（確認彈窗的 Enter 仍然是確認）。

## Capabilities

### New Capabilities

（無）

### Modified Capabilities

- `tree-context-menu`：選單項目的分組改變（Delete… 獨立成一組）；刪除成功後要顯示訊息。
- `project-tree-refresh`：「清掉已經不存在的資料夾」補上內容相同時也要清理的情況。

## Impact

- `mods/aidea/tree.js`、`tests/tree.test.mjs`：`menuItems` 的分組；選單因為多一條分隔線高 9px。
- `mods/aidea/treemenu.js`：刪除成功後的訊息。
- `mods/aidea/editor.js`：`loadDir` 在清單相同時仍然清理，只是不重畫。
- `docs/spec.md`、`docs/internals.md`、`RECIPE.md`：對應的條目。
- 不改按鍵設定，不改 layout。
- 安裝時會讓開著的編輯器重載。
