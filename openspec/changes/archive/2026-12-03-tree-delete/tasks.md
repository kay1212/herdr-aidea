## 1. 先確認 `trash` 的行為

- [x] 1.1 在 repo 外的暫存資料夾實測 `/usr/bin/trash -s`：一般檔案、資料夾、指向檔案與指向資料夾的符號連結（連結指向的東西要還在）、壞掉的符號連結、不存在的路徑、唯讀上層資料夾裡的檔案；記下各自的結束碼與 stderr。測完把丟進垃圾桶的測試檔清掉前先問 Kay（它們在 Kay 的垃圾桶裡）
- [x] 1.2 結果寫進 design 的 Open Questions；符號連結如果不是只移走連結本身，或壞掉的符號連結刪不掉，就停下來找 Kay。按鍵的兩個問題無法用指令確認，留到 7.2 實機確認後再寫回 design

## 2. 純邏輯與測試（`mods/aidea/tree.js`、`tests/tree.test.mjs`）

- [x] 2.1 先寫失敗的測試再改 `menuItems`：檔案與資料夾的最後一組是 `rename delete`；根目錄沒有 `delete`；`LABELS.delete` 是 `Delete…`；既有的斷言跟著更新
- [x] 2.2 先寫測試再實作 `removedBy(path, gone)`：相同、在底下、名稱開頭相同但不在底下（`src` 與 `src2`）、無關、`gone` 是空字串時一律為假；絕對與相對兩種形式
- [x] 2.3 先寫測試再實作 `deleteBlocker(tabs, path)`（design D3）：沒有受影響的分頁、受影響但乾淨、檔案本身有修改、資料夾底下有修改（訊息裡是那個檔的檔名）、多個有修改取第一個、受影響的分頁正在存檔、名稱開頭相同的鄰居有修改不算
- [x] 2.4 先寫測試再實作 `afterRemoval(tabs, active, gone)`（design D5）：關掉目前分頁之前的、之後的、目前分頁本身（落在前一個還在的）、目前分頁本身且前面沒有分頁（落在後面第一個）、全部關掉（`active` 是 -1）、一個都沒關、沒有分頁；受影響但 `dirty` 的分頁留在 `keep` 裡（它是目前分頁時 `active` 仍指向它；資料夾底下一個乾淨一個有修改時只關乾淨的）

## 3. 檔案操作與測試（`mods/aidea/fsops.js`、`tests/fsops.test.mjs`）

- [x] 3.1 先寫測試再實作 `trashPath(exec, path)`（design D1）。用假的 `exec` 測對應：成功且路徑消失、結束碼 0 但路徑還在（`failed`）、結束碼非 0（`failed`，訊息非空）、路徑一開始就不存在（`missing`，沒有呼叫 `trash`）、`exec` 對 `trash` 丟出例外（`failed`，訊息非空）；確認傳給 `trash` 的參數是 `["-s", 絕對路徑]`；空字串、`/`、相對路徑、以 `/` 結尾的路徑、不是字串：回傳 `failed` 且完全沒有呼叫 `exec`
- [x] 3.2 一個真實的測試：只在 `AIDEA_TEST_TRASH=1` 時執行，其餘時候 `skip`。丟一個名稱帶隨機字串的檔案，斷言原處不存在

## 4. 動作與同步（`mods/aidea/treemenu.js`）

- [x] 4.1 `act` 的 `delete`：設定 `confirm` 模式的指令列（訊息依檔案或資料夾），`view.handle.focus()`
- [x] 4.2 `confirmBar(view, cx)`：記下工作區與指令列；用 `deleteBlocker` 檢查（`dirty` 以當下的編輯內容和 `tab.disk` 比對，`tab.state` 是 `null` 視為沒有修改），擋下就顯示訊息並留著指令列；否則 `perform` 一個 `kind: "trash"` 的計畫，成功後關閉該工作區的那個指令列（與 `submitName` 相同的寫法）
- [x] 4.3 `perform` 支援 `trash`（design D4）：`from` 是空的就直接失敗；鎖只含 `from`；`runPlan` 加上 `trash` 的分支呼叫 `trashPath`；`reload` 只收集有值的 `to` 與 `from` 的上層；展開目的資料夾只在有 `to` 時做；成功後 `applyRemoval`、清快取、重新讀取上層、持久化。改完後既有的四種操作行為不變
- [x] 4.4 `applyRemoval(view, root, from)`（design D5）：以當下的編輯內容和 `tab.disk` 比對算出每個受影響分頁有沒有修改（`tab.state` 是 `null` 的分頁視為沒有修改），交給 `afterRemoval`；關掉的分頁釋放編輯狀態（`tab.state?.release()`）；只有受影響且因為有修改而留下的分頁標成 `missing`，其他分頁不動；目前分頁換成另一個分頁物件時清 `cursor`；清 `back`、`forward`、`tree.expanded`、`tree.entries`、`clip`

## 5. 編輯器接線（`mods/aidea/editor.js`）

- [x] 5.1 `renderBar` 的 `confirm` 模式：訊息、`Delete` 與 `Cancel` 按鈕、提示文字
- [x] 5.2 `onKey`：`bar.mode === "confirm"`、按鍵是 `enter`、`!this.menu`、`this.handle.is_focused()` 四個條件都成立才呼叫 `confirmBar` 並停止冒泡（design D2）
- [x] 5.3 `switchTo`：離開的工作區開著 `confirm` 模式的指令列就關掉
- [x] 5.4 `pollDisk` 在目前分頁的路徑被鎖住時略過；`save()` 被鎖擋下的訊息改成 `Not saved: a file operation is running`

## 6. 文件

- [x] 6.1 `docs/spec.md`：UI-27 的表加上 Delete…；新增刪除的條目（標未驗證）；SC-05、SC-06 加上刪除與 `trash`；已知問題加上外接磁碟沒有驗證；KI-22 補上刪除（另一個編輯器也不會跟上刪除）；UI-34 的存檔訊息跟著改
- [x] 6.2 `docs/internals.md`：`confirm` 模式；為什麼用 `trash` 而不是 `rm` 或自己搬進 `~/.Trash`；`applyRemoval` 清哪些狀態；真實的垃圾桶測試要設環境變數
- [x] 6.3 `RECIPE.md`：選單項目與外部程式清單加上 Delete… 與 `trash`

## 7. 安裝與確認（指令列版本；確認到一半時 Kay 決定改成彈窗，其餘項目移到第 9 組）

- [x] 7.1 `node --test` 全部通過；`scripts/install.sh --dry-run` 確認清單；問過 Kay 後安裝；`herdr-app status` 無錯誤
- [x] 7.2 交給 Kay 在沙盒手動確認：
  - 檔案、資料夾的選單有 Delete…，空白處沒有
  - 刪除檔案：確認訊息、Enter 刪除、到垃圾桶看得到並能放回原處
  - 刪除資料夾：訊息有註明連同內容
  - Esc 取消；點 `Cancel` 取消；點 `Delete` 按鈕刪除
  - 開著且沒修改的檔案被刪：分頁關閉，沒有「已刪除」的橫幅
  - 開著且有未存檔修改的檔案：拒絕；刪它上層的資料夾：拒絕
  - 確認訊息開著時去改檔案再回來按 `Delete`：拒絕
  - 剪下一個檔案後刪掉它：選單沒有 Paste
  - 確認訊息開著時按 Enter，開著的程式碼沒有多一行
  - 對檔案 B 開著確認訊息時，點進檔案 A 的程式碼區按 Enter：A 正常換行，B 沒有被刪
  - 確認訊息開著時在另一個項目上按右鍵開選單，再按 Enter：前一個對象沒有被刪
  - 刪除一個壞掉的符號連結
  - 選 Delete… 後不確認，再按右鍵選 Find Usages，結果面板出現後按 Enter：開啟的是那筆引用，檔案沒有被刪，確認訊息已經關閉
  - 選 Delete… 後點進另一個檔案的程式碼區，按 ⇧⌘B 開出結果面板，再按 Enter：檔案沒有被刪
  - 選 Delete… 後在另一列按右鍵選 Copy Path，再按 Enter：檔案沒有被刪
  - 刪除一個已經在編輯器外被刪掉的檔案：顯示已不存在，確認訊息關閉
  - 到 Finder 的垃圾桶確認被刪的東西在裡面，而且可以「放回原處」
  - 上面兩項按鍵的結果寫回 design 的 Open Questions
- [x] 7.3 依 Kay 回報的結果修正，並把 `docs/spec.md` 裡確認過的條目改成已驗證

## 8. 確認改成彈窗（design D2）

- [x] 8.1 `mods/aidea/tree.js`、`tests/tree.test.mjs`：移除 `confirmsDelete` 與它的測試；先寫測試再實作 `answersDelete(pending, answer, now)`：token 相符且在期限內為真；token 不同、沒有 `pending`、沒有 `answer`、`answer` 不是物件、超過 20 秒、`at` 不是數字都為假
- [x] 8.2 新檔 `mods/aidea/confirmview.js`（`ConfirmView`）與 `mods/aidea/main.js` 的選用：標題、說明、`Cancel` 與 `Delete` 按鈕；Enter 與 `Delete` 寫入 `aidea.confirm` 後關閉自己；Esc 與 `Cancel` 只關閉自己；`init` 取得焦點
- [x] 8.3 `mods/aidea/treemenu.js`：`act` 的 `delete` 改成記下 `view.pendingDelete` 並開彈窗；移除 `confirmBar`、`openTreeMenu` 裡關閉確認列的那一行、`focusOn = "confirm"`；新增 `takeConfirm(view, cx)` 與 `runDelete(view, cx, pending)`（工作區不同就不做；`deleteBlocker`；`perform`）
- [x] 8.4 `mods/aidea/editor.js`：移除指令列的 `confirm` 模式（`renderBar`、`onKey`、`switchTo`、`showPanel` 各一處）與相關匯入；`init` 加 `pendingDelete`；`render` 與 `tick` 呼叫 `takeConfirm`。`pollDisk` 的鎖檢查與存檔訊息保留
- [x] 8.5 `docs/spec.md`、`docs/internals.md`、`RECIPE.md`：確認的描述改成彈窗；移除指令列版本的 Enter 規則與 KI-26 裡不再適用的項目；新增 `aidea.confirm` 與 `confirmview.js`

## 9. 重新安裝與確認

- [x] 9.1 `node --test` 全部通過；`scripts/install.sh --dry-run`；問過 Kay 後安裝；`herdr-app status` 無錯誤
- [x] 9.2 截圖確認彈窗的外觀（彈窗可以用指令開，不需要按右鍵）
- [x] 9.3 交給 Kay 在沙盒手動確認：
  - 選 Delete…：彈窗置中出現，不用先點就能按 Enter 或 Esc
  - Enter 刪除；Esc 取消；`Delete` 與 `Cancel` 按鈕；資料夾的訊息
  - 取消之後在程式碼區、結果面板按 Enter：沒有東西被刪
  - 先對 A 取消，再對 B 確認：只有 B 被刪
  - 點彈窗以外的地方會怎樣（記下來）
  - 開著且沒修改的檔案被刪：分頁關閉，沒有「已刪除」的橫幅
  - 開著且有未存檔修改的檔案：確認後被拒絕，狀態列顯示原因；刪它上層的資料夾也被拒絕
  - 剪下一個檔案後刪掉它：選單沒有 Paste
  - 刪除壞掉的符號連結；刪除指向檔案的符號連結（目標還在）
  - 刪除一個已經在編輯器外被刪掉的檔案：狀態列顯示已不存在
  - 垃圾桶裡看得到，可以放回原處
  - 彈窗開著時按 ⌘⌫、⌘D、⌘S、⌘W：後面的程式碼與分頁不該有變化（如果有，記下是哪幾個鍵）
  - 先開一個結果面板，再選 Delete…，不點任何地方直接按 Enter：執行的是刪除，不是開啟結果
  - 在彈窗連按兩次 Enter；按 Enter 後立刻點 `Delete`：只刪一次，沒有第二個東西受影響
  - 在停靠面板選 Delete… 並確認：面板沒有因為彈窗開關而換到別的專案，刪除有執行
  - 檔名很長的檔案：標題被截斷，按鈕還在彈窗裡
  - 兩個不同資料夾裡同名的檔案：彈窗上的路徑看得出是哪一個
  - 同一個專案同時開在停靠面板與編輯窗格，在其中一邊刪除：只有那一邊執行，另一邊的分頁顯示已刪除的橫幅，沒有別的東西消失
  - 按下 Enter 後刪除有馬上發生（沒有明顯的延遲）
- [x] 9.4 依 Kay 回報的結果修正，把結果寫回 design 的 Open Questions，並把 `docs/spec.md` 裡確認過的條目改成已驗證
