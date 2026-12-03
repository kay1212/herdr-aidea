## Context

`tree-context-menu` 已經合併。相關的現況：

- 選單項目由 `mods/aidea/tree.js` 的 `menuItems(target, clip)` 決定，最後一組目前只有 `rename`。
- 各項目的動作在 `mods/aidea/treemenu.js` 的 `act`；會動檔案的流程集中在 `perform(view, cx, plan)`：記下工作區、檢查並設定 `view.fsBusy`、呼叫 `fsops`、失敗時顯示訊息並重新讀取、成功後同步、最後解除鎖。
- 檔案操作在 `mods/aidea/fsops.js`，`exec` 由外部傳入，回傳 `{ ok: true }` 或 `{ ok: false, code, message }`。
- 指令列（`ws.bar`）每個工作區一份。現有模式：`find`、`goto`、`list`、`name`。`name` 模式的輸入框是整個 view 共用的 `inputs.name`；換專案時 `switchTo` 會關掉 `name` 模式的指令列。
- Esc 由 `onKey` 轉給 `command("escape")`，依序關選單、關指令列、關結果面板。
- 分頁的關閉在 `closeTab(index, cx, force)`：釋放編輯狀態、從清單移除、調整目前分頁、持久化。它只處理畫面上那個工作區。
- macOS 15 起內建 `/usr/bin/trash FILE…`，把檔案或資料夾移到使用者的垃圾桶。這台機器有。

## Goals / Non-Goals

**Goals:**

- 刪除可以救回來（垃圾桶），而且要多按一次確認。
- 不讓未存檔的修改跟著檔案一起消失。
- 刪除之後，編輯器裡不留下指向不存在檔案的分頁、剪貼記錄、歷史。
- 判斷邏輯放進 `tree.js` 並有測試。

**Non-Goals:**

- proposal 列的不在範圍內項目。
- macOS 15 以前的系統。

## Decisions

### D1 丟進垃圾桶，用系統的 `trash`

`fsops.js` 新增 `trashPath(exec, path)`：經由現有的 `run()` 包裝執行 `/usr/bin/trash -s <path>`，時限 30 秒。`path` 一律是絕對路徑，所以不會被當成選項（`trash` 的說明沒有提到 `--`）。

`trashPath` 自己先擋掉不該刪的路徑，不依賴呼叫的人：`path` 不是字串、不是 `/` 開頭、是 `/`、或以 `/` 結尾（專案根目錄拼出來的 `<root>/` 就是這種）時回傳 `failed`，訊息 `refusing to delete <path>`，不執行任何程式。選單在根目錄不顯示 Delete…，但這是第一個會讓檔案消失的函式，多一層成本很低。

回傳值的對應：

- 執行前先用現有的方式看 `path` 是否存在（`[ -e ] || [ -L ]`），不存在回傳 `missing`。
- 結束碼 0 之後再看一次，`path` 還在就回傳 `failed`（防止指令靜默地什麼都沒做）。
- 結束碼非 0 回傳 `failed`。`trash` 的 stderr 第一行很長（時間戳記、行程編號、完整的絕對路徑、一大段 `UserInfo`），不適合直接顯示。訊息取其中第一段 `Code=<數字> "<說明>"` 引號裡的說明（例如「…couldn’t be moved to the trash because you don’t have permission to access it.」）；找不到這種格式就取第一行的前 200 個字元；是空的就用「trash exited <結束碼>」。
- `exec` 丟出例外（找不到 `trash`）回傳 `failed`，訊息沿用 `run()` 的慣例：例外本身的訊息，沒有就是 `could not run /usr/bin/trash`。與 `movePath`、`copyPath` 一致。

**為什麼不用 `rm`**：永久刪除救不回來，而 Kay 選的是垃圾桶。找不到 `trash` 時也不退回成 `rm`。

**為什麼不自己把檔案搬進 `~/.Trash`**：那樣 Finder 的「放回原處」不會有原本位置的記錄，而且同名檔案的處理、外接磁碟各自的垃圾桶都要自己做。系統指令已經處理這些。

**替代方案**：用 `osascript` 叫 Finder 刪除。比較慢，第一次會跳出要求控制 Finder 的權限對話框。不採用。

### D2 確認用指令列的新模式 `confirm`

`ws.bar = { mode: "confirm", action: "delete", target, title }`。畫面是一行訊息加提示 `Enter to delete · Esc to cancel`，沒有輸入框。

- 訊息：檔案是 `Delete <名稱>?`，資料夾是 `Delete folder <名稱> and everything in it?`。
- 開啟時 `view.handle.focus()`，讓鍵盤焦點在編輯器最外層而不是程式碼區。這樣 Enter 由 `onKey` 收到，不會打進程式碼。
- `onKey`：同時符合四個條件才呼叫 `treemenu.js` 的 `confirmBar(view, cx)` 並停止冒泡：`bar.mode === "confirm"`、按鍵是 `enter`、`!this.menu`、`this.handle.is_focused()`。Esc 沿用現有的路徑關閉指令列。

  後兩個條件不能省。`on_key_down` 掛在最外層，程式碼區是它的子元素，按鍵會從有焦點的子元素往外冒泡（現有的結果面板按鍵就是因此才要檢查 `focusOn === "panel"`）。只檢查模式與按鍵的話：對 `b.js` 開著確認訊息時，點進 `a.js` 的程式碼區按 Enter 換行，會把 `b.js` 刪掉，而且 `deleteBlocker` 擋不住，因為被改的是 `a.js`。`handle.is_focused()` 只在焦點正好在最外層時為真（`settle` 已經這樣用）。`!this.menu` 擋的是確認訊息開著時又開了右鍵選單（開選單也會把焦點移到最外層），這時 Enter 不該刪掉前一個對象。
- `switchTo`：離開的工作區開著 `confirm` 模式的指令列就關掉，和 `name` 模式相同的理由，而且這裡更重要：不能讓一個過期的確認訊息在回來之後還能一鍵刪除。
- 使用者點了程式碼區，焦點就離開最外層；這時 Enter 是程式碼區的換行，依上一條不會觸發刪除。之後要確認得點指令列的 `Delete` 按鈕；指令列上固定有 `Delete` 與 `Cancel` 兩個按鈕，用現有的 `this.button`。點指令列的其他地方不會把焦點移回最外層，Enter 不會因此恢復成確認。

**為什麼不用選單裡二次點擊或彈出對話框**：指令列是這個編輯器已有的「問使用者一件事」的地方（Go to line、改名都在這），不用引入新的畫面元素。

### D3 能不能刪，在確認當下判斷

`tree.js` 新增 `deleteBlocker(tabs, path)`：`tabs` 是 `{ path, dirty, saving }` 的清單，`path` 是要刪的絕對路徑。回傳 `null` 或訊息：

- 有分頁的路徑等於 `path` 或在它底下且 `dirty`：`Can't delete: <分頁的檔名> has unsaved changes`。有多個就取第一個。
- 有受影響的分頁 `saving`：沿用 `Try again: a file is still being saved`。

在 `confirmBar` 按下 Enter 的當下呼叫，而不是選 Delete… 的時候。確認訊息開著的期間使用者可能又改了檔案。

這項檢查擋不住另一段時間：按下 Enter 之後、`trash` 回報之前。這段期間程式碼區照樣可以打字（`fsBusy` 只擋存檔，擋不了編輯元件的輸入與行操作）。如果這時把受影響的分頁關掉，剛打的內容就跟著消失，垃圾桶裡只有磁碟上的舊版本。所以關分頁的判斷放在操作完成之後，見 D5：完成時有未存檔修改的分頁不關。

### D4 併進 `perform`

`perform` 的 `plan.kind` 多一種 `trash`，`plan.from` 是要刪的相對路徑，沒有 `to`。沿用它的工作區記錄、鎖、失敗處理與 `finally`。

- 鎖的路徑只有 `from`。
- `perform` 現在假設每個計畫都有 `to`，`trash` 沒有，三處要改：`reload` 只收集有值的 `plan.to` 與 `plan.from` 的上層資料夾（它在成功與失敗兩條路上都會跑，現在的寫法遇到沒有 `to` 會丟出例外）；展開目的資料夾只在有 `plan.to` 時做；`runPlan` 明確加上 `trash` 的分支（現在的預設分支是複製）。
- `kind` 是 `trash` 而 `plan.from` 是空字串或 `undefined` 時，`perform` 直接回傳失敗，不設定鎖也不執行。
- 失敗訊息：`missing` 沿用 `No longer exists: <名稱>`，`failed` 沿用 `Failed: <原因>`。
- 成功後呼叫 `applyRemoval(view, root, from)`（D5），再做現有的後續：清檔案清單快取、重新讀取 `from` 的上層、持久化。不展開任何資料夾。

`deleteBlocker` 的檢查放在 `perform` 之前（在 `confirmBar` 裡），因為它要在設定鎖之前就拒絕。

### D5 刪除後的清理 `applyRemoval`

`tree.js` 新增 `removedBy(path, gone)`：`path` 等於 `gone` 或在它底下。

`treemenu.js` 的 `applyRemoval(view, root, from)`，對這個 view 裡根目錄相符的工作區（與 `applyMove` 同一批）：

- 分頁：`removedBy(tab.path, 絕對路徑)` 而且**此刻沒有未存檔修改**的分頁釋放編輯狀態並移除。此刻有未存檔修改的分頁留著（它是在操作執行期間被改的），把 `tab.missing` 設成真，於是顯示現有的「This file was deleted on disk.」橫幅；使用者可以把內容複製出來，或存檔把檔案寫回原處。有沒有修改以當下的編輯內容和 `tab.disk` 比對為準，不只看 `tab.dirty` 旗標。還在讀取或開啟失敗的分頁沒有編輯狀態（`tab.state` 是 `null`），沒有內容可比，視為沒有修改；`confirmBar` 呼叫 `deleteBlocker` 前算 `dirty` 時也是同一個規則。`missing` 只標在「受影響、而且因為有修改才留下來」的分頁上，其他分頁不動。
- `active` 調整成仍然指向原本那個分頁；原本的分頁被關掉就指向它前面最近一個還在的分頁，前面沒有就指向後面第一個還在的，一個都不剩就是 `-1`。
- 以上的計算放進 `tree.js` 的純函式 `afterRemoval(tabs, active, gone)`，`tabs` 是 `{ path, dirty }` 的清單，回傳 `{ keep: 索引清單, active }`；受影響但 `dirty` 的分頁在 `keep` 裡。
- `back`、`forward`：移除 `removedBy` 的項目。
- `tree.expanded`、`tree.entries`：移除 `removedBy` 的鍵（相對路徑）。
- `clip`：`removedBy(clip.path, from)` 就設成 `null`。
- 游標位置的顯示（`cursor`）在目前分頁換成另一個分頁物件時清掉。比的是分頁物件，不是索引：關掉前面的分頁會讓索引減一，但目前分頁沒變。

`pollDisk` 在 `lockedBy(tab.path, this.fsBusy)` 為真時直接略過，免得 `trash` 執行的那一小段時間閃出已刪除的橫幅。

`save()` 被鎖擋下時的訊息從 `Not saved: the file is being moved or copied` 改成 `Not saved: a file operation is running`，刪除進行中也說得通。

不呼叫 `closeTab`：它只處理畫面上的工作區，而且會把焦點移到程式碼區。

### D6 選單項目

`menuItems` 的最後一組改成 `["rename", "delete"]`（根目錄沒有這一組）。`LABELS.delete = "Delete…"`。項目 id `delete`，元素 id `aidea-tm-delete`。

## Risks / Trade-offs

- [誤刪] → 要確認，而且進垃圾桶可以放回原處。
- [`trash` 對符號連結、權限不足、外接磁碟的行為沒有驗證過] → 實作第一步在暫存資料夾實測符號連結與唯讀資料夾；結果寫進 Open Questions。外接磁碟不測，列為未驗證。
- [自動測試會把東西丟進真的垃圾桶] → `trashPath` 的測試分兩種：對應邏輯用假的 `exec`；真實行為只有一個測試，丟一個名稱帶隨機字串的小檔案，並且只在設了環境變數 `AIDEA_TEST_TRASH=1` 時才跑，平常略過。
- [資料夾很大時 `trash` 要多久不知道] → 同一顆磁碟上是搬移，應該很快。時限 30 秒；超過視為失敗並重新讀取。
- [確認訊息開著時焦點被移走，Enter 沒反應] → 指令列上有 `Delete` 與 `Cancel` 按鈕。
- [確認訊息開著時在別處按 Enter 誤刪] → `onKey` 要求焦點正好在最外層而且沒有開著的選單（D2）；實機確認清單有這一項。
- [按下確認之後、刪除完成之前又改了檔案] → 完成時有未存檔修改的分頁不關，標成已刪除（D5）。內容不會消失；檔案本身已經在垃圾桶。
- [同一個專案同時開在另一個編輯器，那邊的分頁會顯示檔案已刪除] → 與 `tree-context-menu` 相同的已知限制。
- [垃圾桶裡的檔案之後被清空就救不回來，而且被 `.gitignore` 忽略的檔案 git 也救不回來] → 這是垃圾桶的正常行為，不另外處理。

## Open Questions

`/usr/bin/trash -s` 的行為已在 repo 外的暫存資料夾實測（2026-12-03，macOS 26.6.2）：

| 對象 | 結束碼 | 結果 |
| --- | --- | --- |
| 一般檔案 | 0 | 原處消失，stderr 是空的 |
| 含內容的資料夾 | 0 | 原處消失 |
| 指向檔案的符號連結 | 0 | 連結消失，目標檔案還在且內容不變 |
| 指向資料夾的符號連結 | 0 | 連結消失，目標資料夾與裡面的檔案都還在 |
| 壞掉的符號連結 | 0 | 連結消失 |
| 唯讀資料夾裡的檔案 | 5 | 檔案還在；stderr 一行很長的錯誤，內含 `Code=513 "…couldn’t be moved to the trash because you don’t have permission to access it."` |
| 不存在的路徑 | 5 | stderr 內含 `Code=4 "The file … doesn’t exist."` |

符號連結只移走連結本身，壞掉的符號連結也刪得掉，設計不用改。失敗時的 stderr 格式促成了 D1 的訊息擷取規則。

沒有確認到的：測試檔是否真的出現在垃圾桶、能不能「放回原處」。垃圾桶資料夾受 macOS 的隱私保護，從終端機列不出來（`Operation not permitted`），要在 Finder 看。列入 tasks 7.2 請 Kay 確認。外接磁碟上的行為沒有測。

無法在實作前用指令確認、留到實機確認（tasks 7.2）再寫回這裡的：

- `onKey` 在指令列是 `confirm` 模式、焦點在最外層時收得到 `enter`（現有的 `enter` 處理只在結果面板有焦點時）。
- 焦點在程式碼區時 `handle.is_focused()` 為假，Enter 不會觸發刪除。
