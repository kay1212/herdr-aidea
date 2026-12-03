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

### D2 確認用獨立的彈窗，不放在編輯器裡面

第一版把確認訊息放在指令列，Enter 由編輯器最外層的按鍵處理器判斷。最終審查發現這樣不可靠：那個 Enter 和程式碼區、結果面板、右鍵選單共用，只能用焦點與旗標去推斷「這個 Enter 是不是在確認」，而結果面板同樣把焦點放在最外層、同樣用 Enter。修成明確上膛之後仍殘留邊界情況。Kay 2026-12-03 決定改成彈窗；主要的好處是安全：彈窗是另一個畫面，開著的時候鍵盤只歸它。

做法：

- `act` 的 `delete`：產生一個隨機的 `token`，在 view 上記下 `view.pendingDelete = { token, ws, target }`（覆蓋前一個），然後 `openOverlay({ mod: "aidea", kind: "dialog", frame: "none", width: 420, height: 170, props: { view: "confirm", token, title, detail, yes: "Delete" } })`。這和搜尋彈窗用的是同一種開法。
- 彈窗的畫面是新檔 `mods/aidea/confirmview.js` 的 `ConfirmView`，由 `main.js` 在 `props().view === "confirm"` 時選用。它在 `init` 取得鍵盤焦點，120ms 後再要一次：第一次要的時候畫面元素還不存在，不一定會生效（搜尋彈窗也是這樣做）。Enter 或點 `Delete`：`setShared("aidea.confirm", { token, at: Date.now() })`，然後關閉自己。Esc 或點 `Cancel`：只關閉自己。它不碰檔案，也不知道編輯器的狀態。
- 文字：標題是檔案 `Delete <名稱>?`、資料夾 `Delete folder <名稱> and everything in it?`；說明是 `<相對專案根目錄的路徑> will be moved to the Trash.`，同名的檔案才分得出是哪一個（Kay 2026-12-03 同意加上路徑）；標題與說明各一行，太長就截斷；按鈕 `Cancel` 與 `Delete`。
- 編輯器在 `render` 與 `tick` 裡呼叫 `treemenu.js` 的 `takeConfirm(view, cx)`：讀 `shared("aidea.confirm")`，用 `tree.js` 的純函式 `answersDelete(pending, answer, now)` 判斷。成立就先把 `view.pendingDelete` 清掉（所以同一個回覆只會執行一次），再排一個非同步工作，先 `cx.sleep(1)` 再執行刪除（D3、D4）。`render` 當下不改動狀態以外的東西，做法和現有的開檔請求相同。
- `answersDelete` 為真的條件：兩者都是物件、`pending.token` 是非空字串、`answer.token === pending.token`、`answer.at` 是數字、`now - answer.at` 在 20 秒（`CONFIRM_TTL`）以內。`token` 讓回覆只會被開出那個彈窗的編輯器接受，不用分辨停靠面板或窗格。`shared` 狀態會存到磁碟，Herdr 重開後舊的回覆還在，但 `pendingDelete` 只存在記憶體裡，重開後沒有東西對得上；20 秒的期限是第二層保護。
- 執行前確認 `view.ws === pending.ws`；不同就什麼都不做（編輯器已經換到另一個專案）。

沒有指令列的 `confirm` 模式，編輯器的按鍵處理器裡沒有任何會執行刪除的分支。彈窗關閉後，編輯器裡的 Enter 和刪除無關。

**替代方案**：沿用 Herdr 內建的 `confirm` mod。它確認時執行的是一個 Herdr 指令，而送給編輯器的指令只帶名稱、不能指定對象，也不能指定是哪一個編輯器。不採用。

### D3 能不能刪，在確認當下判斷

`tree.js` 新增 `deleteBlocker(tabs, path)`：`tabs` 是 `{ path, dirty, saving }` 的清單，`path` 是要刪的絕對路徑。回傳 `null` 或訊息：

- 有分頁的路徑等於 `path` 或在它底下且 `dirty`：`Can't delete: <分頁的檔名> has unsaved changes`。有多個就取第一個。
- 有受影響的分頁 `saving`：沿用 `Try again: a file is still being saved`。

在收到確認之後、執行刪除之前呼叫（`treemenu.js` 的 `runDelete`），而不是選 Delete… 的時候。被擋下時彈窗已經關閉，訊息用 `say` 顯示在狀態列。

這項檢查擋不住另一段時間：確認之後、`trash` 回報之前。這段期間程式碼區照樣可以打字（`fsBusy` 只擋存檔，擋不了編輯元件的輸入與行操作）。如果這時把受影響的分頁關掉，剛打的內容就跟著消失，垃圾桶裡只有磁碟上的舊版本。所以關分頁的判斷放在操作完成之後，見 D5：完成時有未存檔修改的分頁不關。

### D4 併進 `perform`

`perform` 的 `plan.kind` 多一種 `trash`，`plan.from` 是要刪的相對路徑，沒有 `to`。沿用它的工作區記錄、鎖、失敗處理與 `finally`。

- 鎖的路徑只有 `from`。
- `perform` 現在假設每個計畫都有 `to`，`trash` 沒有，三處要改：`reload` 只收集有值的 `plan.to` 與 `plan.from` 的上層資料夾（它在成功與失敗兩條路上都會跑，現在的寫法遇到沒有 `to` 會丟出例外）；展開目的資料夾只在有 `plan.to` 時做；`runPlan` 明確加上 `trash` 的分支（現在的預設分支是複製）。
- `kind` 是 `trash` 而 `plan.from` 是空字串或 `undefined` 時，`perform` 直接回傳失敗，不設定鎖也不執行。
- 失敗訊息：`missing` 沿用 `No longer exists: <名稱>`，`failed` 沿用 `Failed: <原因>`。
- 成功後呼叫 `applyRemoval(view, root, from)`（D5），再做現有的後續：清檔案清單快取、重新讀取 `from` 的上層、持久化。不展開任何資料夾。

`deleteBlocker` 的檢查放在 `perform` 之前（在 `runDelete` 裡），因為它要在設定鎖之前就拒絕。`perform` 一開始讀的是 `view.ws`；`runDelete` 已經確認過它就是 `pending.ws`。

### D5 刪除後的清理 `applyRemoval`

`tree.js` 新增 `removedBy(path, gone)`：`path` 等於 `gone` 或在它底下；`gone` 是空字串時一律為假。

`treemenu.js` 的 `applyRemoval(view, root, from)`，對這個 view 裡根目錄相符的工作區（與 `applyMove` 同一批）：

- 分頁：`removedBy(tab.path, 絕對路徑)` 而且**此刻沒有未存檔修改**的分頁釋放編輯狀態並移除。此刻有未存檔修改的分頁留著（它是在操作執行期間被改的），把 `tab.missing` 設成真，於是顯示現有的「This file was deleted on disk.」橫幅；使用者可以把內容複製出來，或存檔把檔案寫回原處。有沒有修改以當下的編輯內容和 `tab.disk` 比對為準，不只看 `tab.dirty` 旗標。還在讀取或開啟失敗的分頁沒有編輯狀態（`tab.state` 是 `null`），沒有內容可比，視為沒有修改；`runDelete` 呼叫 `deleteBlocker` 前算 `dirty` 時也是同一個規則。`missing` 只標在「受影響、而且因為有修改才留下來」的分頁上，其他分頁不動。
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
- [彈窗是另一個畫面，確認要經過共用狀態傳回編輯器] → 用隨機的 `token` 配對，只有開出彈窗的那個編輯器會接受，而且只接受一次；判斷是有測試的純函式。
- [彈窗關閉之後才知道刪除被拒絕或失敗] → 訊息顯示在狀態列。使用者要再選一次 Delete…。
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

垃圾桶資料夾受 macOS 的隱私保護，從終端機列不出來（`Operation not permitted`）；被刪的東西在垃圾桶裡看得到、能「放回原處」，由 Kay 在 Finder 確認（2026-12-03）。外接磁碟上的行為沒有測。

確認的方式在實機確認途中改過一次（Kay 2026-12-03）：指令列版本通過了前五項確認（選單項目、檔案與資料夾的刪除、Esc 與按鈕、垃圾桶看得到且能放回原處），之後改成彈窗（D2）。指令列版本的 Enter 規則與它的殘留問題不再適用。

彈窗版本的實機確認（Kay 2026-12-03，暫存專案，十六項都通過）：

- 彈窗置中出現，鍵盤焦點就在彈窗上，不用先點就能按 Enter、Esc。
- 按 Enter 之後刪除馬上發生。
- 彈窗開著時按 ⌘⌫、⌘D、⌘S、⌘W，後面的編輯器沒有反應。
- 點彈窗外面的結果符合預期：彈窗關閉，等同取消（開彈窗時沒有設定 `modal`）。
- 取消之後在程式碼區與結果面板按 Enter 不會刪除；先取消一個再確認另一個只刪後者；連按 Enter 只刪一次；結果面板開著時選 Delete… 直接按 Enter 是確認。
- 有未存檔修改的檔案與它上層的資料夾被拒絕；沒修改的分頁在刪除後關閉、沒有橫幅；剪下後刪除就沒有 Paste。
- 壞掉的符號連結刪得掉；刪除指向檔案的符號連結後目標還在（主控者在磁碟上確認）。
- 長檔名的標題與路徑截斷，按鈕留在彈窗裡。

沒有手動試的：確認之後編輯器換了專案；刪除執行期間才修改受影響的分頁；受影響的分頁正在存檔；`trash` 失敗的各種情況；同一個專案同時開在停靠面板與編輯窗格時在其中一邊刪除；Herdr 重開後舊的回覆。這些由程式的結構與純函式的測試保證，沒有實機的佐證。

留待之後決定的：

- 專案樹不會偵測編輯器以外的檔案變動，而且資料夾讀過一次之後，收合再展開也不會重新讀取。從垃圾桶放回原處的檔案因此不會出現在樹上。Kay 2026-12-03 決定另開 change 做自動更新。
- 路徑很長時說明列從右邊截斷，結尾的檔名與 `will be moved to the Trash.` 會被切掉；檔名在標題看得到。可以改成從左邊截斷。
- 刪除成功後沒有任何訊息。可以顯示一行 `Moved <名稱> to the Trash`。
- 被刪的是目前分頁時，接手的分頁不會自動取得鍵盤焦點，要點一下。
- 確認之後編輯器已經換到另一個專案時，什麼都不做，也沒有訊息。
- 取消之後 `view.pendingDelete` 留到下一次選 Delete… 才被蓋掉：它的 `token` 不會再有人回覆，代價是每次定時檢查多讀一次共用狀態。
- 確認的時候另一個檔案操作正在進行，這次確認就作廢，要再選一次 Delete…。
- `answersDelete` 接受比現在還晚的 `at`；彈窗沒有防止連按的旗標（第二次寫入的 `token` 相同，編輯器只認第一次）。
- `pollDisk` 在檔案操作進行中略過被鎖住的路徑，長時間的複製期間也是。
- 還在讀取的分頁被移除後，之後才建立的編輯狀態不會被釋放；`closeTab` 原本就有同樣的情況。
- 有未存檔修改的檢查只看發動操作的那個編輯器；經由符號連結資料夾開啟的檔案，路徑對不上，不會被當成受影響。兩種情況內容都留在分頁裡。
- 預設按鍵是 Enter，而且 Delete… 就在 Rename… 的正下方：點錯之後接著打名稱再按 Enter 會把檔案丟進垃圾桶。規格指定 Enter，垃圾桶救得回來。
