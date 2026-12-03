## Context

專案樹在 `mods/aidea/editor.js` 的 `treeRows`：每一列是一個 `h_flex`，只有 `on_click`。樹的資料在工作區的 `tree`（`entries`：資料夾對應到子項目清單；`expanded`；`loading`），由 `loadDir` 用 `ls -1Ap` 讀取。路徑在樹裡都是相對專案根目錄的字串，根目錄本身是空字串。

編輯器已有的東西，這次會用到：

- 指令列（`this.bar`）：`goto` 模式是一個輸入框加提示文字，Enter 送出、Esc 取消。
- `exec(cmd, args, { cwd, timeout })`：在使用者的環境執行程式，參數以陣列傳遞。
- `cx.write_to_clipboard(text)`：寫系統剪貼簿。
- `usages(cx)`：用游標下的名稱找引用，結果放進結果面板。
- 搜尋彈窗 `SearchView`：`openOverlay` 開啟，`props` 帶 `mode`、`root`、`seed`；文字搜尋走 `lib.js` 的 `searchText`，在根目錄對 `.` 執行 `rg`。
- 分頁以絕對路徑 `tab.path` 辨識；跳轉歷史 `back`、`forward` 與最近檔案清單也記絕對路徑。樹的 `expanded`、`entries` 用相對路徑。
- 每個編輯器實體（停靠面板、各個編輯窗格）各有自己的工作區與分頁。同一個專案可以同時開在面板與窗格。
- `tick`（每 400ms）與 `pollDisk`（每 2 秒，讀目前分頁的磁碟內容）。
- Herdr 給 mod 的檔案能力只有 `readTextFile`、`writeTextFile` 與 `exec`，沒有改名、搬移、建立資料夾。要動檔案只能透過 `exec` 執行外部程式。
- 編輯器現有的功能已經依賴 `ls`（專案樹）、`sh` 與 `rg`（搜尋）、`git`（找專案根目錄），只在 macOS 上使用與驗證過。
- `onKey` 對 Esc 的處理：指令列與結果面板都沒開時直接返回，不進 `command("escape")`。

Herdr 元件提供的：`on_mouse_down("right", (event, cx) => …)`，事件帶 `position`（視窗座標）與 `local_position`（相對該元素）；`absolute()`、`relative()`、`top()`、`left()`；`on_mouse_down_out`；`InputState.set_selected_range`。同一個按鍵的處理器會從內層元素往外層冒泡。事件座標與 `on_size_change` 的大小是視窗像素，要除以 `settings().zoom` 才能和版面的數值混用。

## Goals / Non-Goals

**Goals:**

- 右鍵選單十個項目可用，窗格形式與停靠面板形式行為相同。
- 任何操作都不覆蓋既有的檔案，而且結果一定落在指定的那個路徑上，不會落到別處。
- 改名與搬移之後，發動操作的那個編輯器裡開著的分頁、未存檔內容、專案樹狀態都跟著對上新路徑。
- 判斷邏輯放進不匯入 Herdr 的模組，先寫測試。檔案操作用真實的暫存檔測試。

**Non-Goals:**

- proposal 列的不在範圍內項目。
- 還原（undo）檔案操作。
- 跨磁碟區的搬移（D5，Kay 2026-12-03 同意）。
- 同一個專案同時開在多個編輯器實體時，同步其他實體的分頁（D8）。
- macOS 以外的平台（D11）。
- 偵測編輯器以外對檔案的變動（現有的存檔衝突偵測維持原樣）。

## Decisions

### D1 選單畫在編輯器裡，狀態放在 view 上

`this.menu = { target: { path, dir }, x, y } | null`。`target.path` 是相對根目錄的路徑，空白處是 `{ path: "", dir: true }`。

取得位置用三層處理器：

1. 樹的每一列 `on_mouse_down("right")`：記下 `this.menuTarget = { path, dir }`。不停止冒泡。
2. 樹的容器 `on_mouse_down("right")`：沒有 `menuTarget` 時表示點在空白處，用根目錄當對象。不停止冒泡。
3. 編輯器最外層 `aidea-root` 的 `on_mouse_down("right")`：有 `menuTarget` 才處理，處理完清掉。

第 3 層做的事：

- 沒有專案根目錄（`No project folder`）時不開選單。
- 位置用 `event.local_position` 除以 `settings().zoom ?? 1`。`aidea-root` 的大小用 `on_size_change` 記下來，同樣除以 zoom，交給 D2 的 `menuPosition`。
- 呼叫 `this.handle.focus()`。焦點原本在終端機時，不這樣做 Esc 會送進終端機。

`aidea-root` 加上 `relative()` 當定位基準。選單是它最後一個子元素，`absolute()` 加 `left`、`top`。

關閉時機：選了項目、選單的 `on_mouse_down_out`、Esc、`switchTo` 換專案、專案樹被關掉。

Esc 要改兩處：`onKey` 開頭的提早返回條件加上選單（`!this.menu && !this.bar && !this.panel`）；`command("escape")` 最先檢查選單，關掉就返回。

**為什麼不用 Herdr 的彈出視窗**：彈出視窗是另一個 view 實體，選了項目要透過共用狀態通知編輯器，還要指明是哪個根目錄、窗格還是停靠面板。Kay 已選定畫在編輯器裡。

**待確認（實作第一步先驗證）**：見 Open Questions。

### D2 純邏輯模組 `mods/aidea/tree.js`

不匯入 Herdr。函式：

- `menuItems(target, clip)`：回傳要畫的項目清單（含分隔線）。`clip` 是 D4 的剪貼狀態。規則：
  - New File…、New Directory…、Find in Files…、Paste：所有對象都有。Paste 在沒有剪貼內容時不出現。
  - Cut、Copy、Rename…：根目錄（空白處）沒有。
  - Copy Path、Copy Relative Path：所有對象都有。
  - Find Usages：對象是檔案，且 `usageName` 有結果。
- `usageName(name)`：取檔名第一個 `.` 之前的部分；是合法識別字（`/^[A-Za-z_]\w*$/`）就回傳，否則 `null`。
- `copyPaths(root, target)`：回傳 `{ absolute, relative }`。根目錄的絕對路徑是 `root` 本身（不帶結尾斜線），相對路徑是 `.`。
- `containerOf(target)`：新增與貼上落在哪個資料夾。資料夾就是它自己，檔案是它的上層。
- `checkName(name)`：回傳錯誤訊息或 `null`。拒絕空字串、`.`、`..`、含 `/`、含控制字元、前後有空白。
- `renameSelection(name, dir)`：Rename 輸入框預先選取的範圍。資料夾全選；沒有 `.` 或只有開頭一個 `.`（例如 `.gitignore`）全選；其餘選到最後一個 `.` 之前。
- `pasteDestination(clip, target)`：回傳 `{ from, to }` 或 `{ error }`。`to` 是目的資料夾加來源的名稱。拒絕：把資料夾貼進自己或自己的子孫；剪下後貼回原本的資料夾（來源與目的相同，回傳「沒有變動」）。
- `rewritePath(path, from, to)`：`path` 等於 `from` 或在 `from` 底下就換成 `to` 開頭，否則原樣回傳。`from` 是空字串時原樣回傳。呼叫的人負責傳入同一種形式：分頁與歷史用絕對路徑，樹與剪貼狀態用相對路徑。
- `menuPosition(point, size, bounds)`：選單超出下緣就往上翻，超出右緣就往左移，最後夾在範圍內。
- `lockedBy(path, lock)`：`path` 是否等於鎖住的任一路徑或在它底下（D7）。

### D3 名稱輸入用指令列

指令列新增 `name` 模式：`this.bar = { mode: "name", action: "newFile" | "newDir" | "rename", target, title }`，輸入框 `this.inputs.name`。Rename 預先填入目前的名稱，並用 `renameSelection` 與 `set_selected_range` 選取副檔名之前的部分。Enter 送出，Esc 取消。

送出時的順序：

1. Rename 且名稱與原本完全相同：關閉指令列，不做任何事，不顯示訊息。
2. `checkName` 不通過：留在指令列，用 `say` 顯示原因。
3. 執行操作。成功才關閉指令列；失敗留在指令列讓使用者改名稱。

### D4 檔案剪貼狀態放在工作區

工作區新增 `clip: { path, dir, cut } | null`，所以每個專案各自一份，切換專案不會互相貼錯。剪下的項目在專案樹上用較暗的顏色顯示。Cut 貼上成功後清掉 `clip`；Copy 貼上後保留，可以再貼。

Copy 貼到來源所在的資料夾時，名稱會相同，依「目標已存在就拒絕」處理，不自動改成 `xxx copy`。

### D5 檔案操作：先佔位再改名，不做「先檢查再執行」

**不能用 `test -e` 加 `mv -n`、`cp -R`**。實測（macOS）：

- 檢查之後目的路徑被別的程式建立成資料夾，`mv -n a.js b.js` 會把檔案搬成 `b.js/a.js`，結束碼 0，來源消失。結果落在錯的路徑，而編輯器會以為成功。
- 目的路徑是一般檔案時，`cp -R a.js t.js` 直接覆蓋它的內容。
- 只改大小寫（`foo.php` → `Foo.php`）在預設不分大小寫的磁碟上，`test -e Foo.php` 為真、`mv -n` 不動，改不了。

Herdr 裡同時有多個終端機與代理程式在動專案檔案，檢查與執行之間有東西出現不是純理論。

改用一段內嵌的 Perl 小程式（`perl -e`，macOS 內建 `/usr/bin/perl`），核心是系統呼叫 `rename`，它只認精確的目的路徑，不會把來源放進目的資料夾裡。這個「精確搬移」的步驟：

1. `lstat` 來源；不存在就失敗。
2. `lstat` 目的。存在且和來源是同一個檔案（裝置與 inode 相同）時，有兩種可能，要分開：
   - 只改大小寫：磁碟不分大小寫，兩個名稱其實是同一個目錄項目。
   - 硬連結：兩個不同的目錄項目指向同一個檔案（名稱可以完全不同，在分大小寫的磁碟上也可以只差大小寫）。實測對兩個硬連結呼叫 `rename` 會回報成功但什麼都沒做，兩個名稱都還在。

   判斷方式是讀上層資料夾的項目清單：來源與目的不在同一個資料夾，或清單裡已經有目的的名稱，就是硬連結，回報「已存在」；清單裡只有來源的名稱才是只改大小寫，直接 `rename`，之後再讀一次清單，確認目的的名稱在、來源的名稱不在，否則回報失敗。
3. 否則先佔位：來源是資料夾就 `mkdir` 目的，其他就以「必須不存在」的方式建立空檔（`O_CREAT | O_EXCL`）。佔位失敗表示目的已存在，回報「已存在」，什麼都沒動。佔位不跟隨符號連結，所以壞掉的符號連結也算已存在。
4. `rename(來源, 目的)`，取代的只有自己剛建立的空佔位。失敗（例如跨磁碟區）就移除佔位並回報原因。

已用暫存檔實測這段程式：目的是既有檔案、既有資料夾（空的與非空的）、壞掉的符號連結、來源的硬連結（同資料夾與不同資料夾）時都拒絕且兩邊不變；來源是檔案、資料夾、符號連結、壞掉的符號連結都能搬；檔案與資料夾只改大小寫都能成功。

各操作：

| 操作 | 做法 |
| --- | --- |
| New Directory | `mkdir -- <path>`（不加 `-p`，已存在會失敗） |
| New File | `sh -c 'set -C; : > "$1"' sh <path>`（noclobber，已存在會失敗） |
| Rename、Cut 貼上 | 精確搬移 |
| Copy 貼上 | 先 `lstat` 目的路徑，已存在就直接拒絕（只是為了不白白複製大資料夾，真正的保障仍是最後的精確搬移）。然後在目的資料夾裡 `mkdir` 一個名稱隨機的暫存資料夾（`.aidea-paste-<隨機字串>`），`cp -R -- <from> <暫存>/` 複製進去，再把 `<暫存>/<名稱>` 精確搬移到目的路徑，最後 `rmdir` 暫存資料夾。任何一步失敗就 `rm -rf --` 那個暫存資料夾 |

路徑一律以參數陣列傳遞，不組進 shell 或 Perl 的程式字串。

跨磁碟區的搬移：`rename` 會失敗，回報「不能搬到另一個磁碟區」。不退回成複製加刪除，所以搬移一定是瞬間完成的單一步驟，沒有做到一半的狀態。一般的 IDE 支援跨磁碟區搬移，做法正是複製再刪除，並靠本機歷史紀錄在出錯時救回；這個編輯器沒有還原機制，這次也刻意不做任何刪除既有檔案的動作，所以選擇拒絕。只有專案資料夾裡掛了另一顆磁碟、並且用 Cut 加 Paste 跨過它時才會遇到；Rename 一定在同一個資料夾內，Copy 加 Paste 不受影響。

**為什麼是 Perl**：一般的桌面程式可以直接呼叫作業系統「改名，目的已存在就失敗」的功能，mod 做不到（見 Context），而 `mv`、`cp` 沒有把這個保證開放出來。Perl 是 macOS 內建、不必安裝、又能直接呼叫這些系統功能的工具，在這裡只是通往系統呼叫的路。Kay 2026-12-03 同意依賴它。

這些函式放在新模組 `mods/aidea/fsops.js`，不匯入 Herdr，`exec` 由呼叫的人傳入：編輯器傳 Herdr 的 `exec`，測試傳一個用 `node:child_process` 包的版本，在暫存資料夾對真實檔案執行。每個函式回傳 `{ ok: true }` 或 `{ ok: false, error }`。

失敗一律用 `say` 顯示一行原因，不改動分頁與剪貼狀態，並重新讀取相關資料夾。

### D6 操作之後的同步

操作開始前先記下 `const ws = this.ws`。停靠面板在等待期間可能因為焦點換到別的專案而切換工作區，所以之後一律操作這個 `ws`，不讀 `this.ws`、`this.root`、`this.tabs`、`this.tree`；持久化也針對這個 `ws` 的根目錄。現有的 `persist()` 與 `loadDir()` 都讀 `this.` 上的值，要改成接受一個工作區參數（預設是畫面上的那個），D8 更新背景工作區時也靠這個。

成功之後依序：

1. 改名與搬移：`applyMove`（D8）。
2. 清掉 `lib.js` 裡這個根目錄的檔案清單快取（搜尋彈窗 30 秒內才不會列出舊路徑）。
3. New File、New Directory、Paste：目的資料夾不是根目錄就加進 `tree.expanded`，新項目才看得到。
4. 重新讀取受影響的資料夾（來源的上層與目的資料夾）。
5. New File 成功且這個 `ws` 仍是畫面上的工作區：開啟該檔。
6. 持久化、解除 D7 的鎖、`cx.notify()`。

改寫一個分頁的路徑時，同時把 `tab.missing` 設回 `false`、清掉 `tab.outline`（副檔名可能變了，結構清單要重算）。

`pollDisk` 要修兩處，否則搬移的瞬間會留下關不掉的「This file was deleted on disk.」橫幅：

- 讀檔前記下 `tab.path`，讀完發現 `tab.path` 已經不同就丟棄這次結果。
- 讀到的內容和 `tab.disk` 相同時，也要把 `tab.missing` 設回 `false` 再返回。現在的程式在這裡提早返回，`missing` 一旦設成真就沒有機會清掉。這是既有的問題（檔案被刪掉又原樣還原也會發生），這次一併修。

最近檔案清單裡的舊路徑不改寫：舊路徑點了只會顯示找不到檔案，之後自然被擠掉。

### D7 操作進行中的鎖

`this.fsBusy = { paths: [絕對路徑…] } | null`，放在 view 上（不分工作區，因為停靠面板可能在操作途中換專案）。

- 開始任何檔案操作前：`fsBusy` 已存在就拒絕，提示有檔案操作正在進行。然後設定它，`paths` 是來源與目的的絕對路徑。
- 開始改名或搬移前：受影響的分頁有任何一個 `tab.saving` 為真就拒絕。
- `save()` 開頭：`lockedBy(tab.path, this.fsBusy)` 為真就不存檔，提示檔案正在搬移或複製。這擋住「操作開始之後才按 ⌘S」。
- 操作結束（成功或失敗）且 D6 的同步做完之後，在 `finally` 裡解除。

搬移本身是瞬間的，鎖主要保護的是複製（大資料夾可能要幾十秒）以及搬移前後那一小段同步的時間。

### D8 只同步發動操作的那個編輯器

`applyMove(root, from, to)`：對這個 view 裡根目錄相符的工作區（畫面上的與背景的），用 `rewritePath` 改寫 `tabs[].path`、`back`、`forward`（絕對路徑），以及 `tree.expanded`、`tree.entries` 的鍵、`clip.path`（相對路徑）。

**不同步其他編輯器實體**。同一個專案同時開在停靠面板與編輯窗格（或兩個編輯窗格）時，只有發動操作的那一個跟上新路徑；另一個的分頁仍指向舊路徑，幾秒後顯示「檔案已在磁碟上刪除」，那邊若有未存檔的修改，存檔會失敗，要自己把內容複製出來。

Kay 確認只用停靠面板（2026-12-03），所以不做。考慮過的做法是一份 `shared` 狀態的搬移紀錄加上各實體在存檔、輪詢、定時更新時套用，以及跨實體的鎖；它多出兩個共用狀態與一類跨實體的時序問題，換來的是一個用不到的情境。之後需要再另開 change。這個限制寫進 `docs/spec.md` 的已知問題。

### D9 Find Usages 拆出給定名稱的入口

`usages(cx)` 取得名稱之後的部分拆成 `usagesOf(name, cx)`，選單用 `usageName(檔名)` 呼叫它。區域變數的分支留在 `usages`。

### D10 Find in Files 限定資料夾

`openSearch("text", "", scope)` 把 `scope`（相對根目錄的資料夾，根目錄不帶）放進 `props`。`SearchView` 記下 `scope`，文字搜尋時傳給 `searchText` 的 `opts.dir`。

- `rg` 的參數結尾從 `"."` 改成 `"--", opts.dir || "."`。加 `--` 是因為資料夾名稱可以用 `-` 開頭，否則會被當成選項。仍在根目錄執行，所以結果路徑照樣相對根目錄（已實測輸出格式與現有的解析相容）。
- 範圍只在文字搜尋模式套用與顯示。切到 Files、Symbols、Recent 時不套用，也不顯示。
- 範圍顯示成獨立的一個標籤（例如 `in src/lib`），放在標題列根目錄路徑的左邊，自己有寬度上限並從左邊截斷（保留路徑的尾端）。不接在根目錄路徑後面：那一段是從右邊截斷的，根目錄長的時候範圍會被切掉。

### D11 只支援 macOS，檔案操作收在一個模組裡方便以後替換

這次的檔案操作只在 macOS 上設計與驗證。Linux 多數發行版有 `perl`，應該可用，但沒有測過。Windows 不可用：沒有內建 `perl`，也沒有同一套 `mkdir`、`cp`、`rm`。這沒有讓情況變差，因為編輯器現有的專案樹與搜尋在 Windows 上本來就不能用（見 Context）。Kay 2026-12-03 確認只有自己在 macOS 上用。

為了不擋住以後的路，檔案操作全部收在 `fsops.js`，對外只有 `makeFile`、`makeDir`、`movePath`、`copyPath` 四個函式，回傳值的形式固定。編輯器其餘部分不知道背後是 Perl。以後要支援其他平台有兩條路，都只需要換這個模組的內部：

- Herdr 提供檔案操作給 mod：所有平台共用一份，Perl 可以拿掉。這是比較好的路，取決於 Herdr。
- 依平台各寫一份：macOS 與 Linux 用 Perl，Windows 用內建的 PowerShell（它的搬移預設在目的已存在時失敗）。兩份都要各自對真實檔案測試；PowerShell 的邊界行為沒有驗證過。

要真的在 Windows 上使用，現有的 `ls`、`sh`、`rg`、`git` 也要一起處理，那是另一個 change 的範圍。

## Risks / Trade-offs

- [選單超不出編輯器範圍，編輯器很矮時放不下] → `menuPosition` 往上翻並夾在範圍內；高度不夠時選單內部可捲動。
- [依賴 `perl`] → macOS 內建。找不到 `perl` 時改名與貼上回報錯誤，不退回成 `mv`；New File、New Directory、其餘項目不受影響。Apple 表示過未來的 macOS 可能不再內建腳本語言；發生時依 D11 換掉 `fsops.js` 的內部。
- [佔位之後、`rename` 之前，別的程式往剛建立的空佔位檔寫入內容，會被 `rename` 取代] → 接受。那個檔案是幾毫秒前才由我們建立的空檔，不是使用者既有的資料。資料夾佔位沒有這個問題：被放了東西 `rename` 會失敗。
- [複製中途 Herdr 被關掉，留下 `.aidea-paste-…` 暫存資料夾] → 名稱看得出來源，可以手動刪除。寫進 `docs/spec.md` 的已知問題。
- [不支援跨磁碟區搬移] → 明確回報。專案內部跨磁碟區很少見。
- [同一個專案同時開在面板與窗格時，另一邊不會跟上新路徑] → 已知限制，見 D8。
- [`absolute()` 的疊放、事件穿透、`relative()` 的定位行為未驗證] → 列為實作第一步，見 Open Questions。
- [沒有還原] → 所有操作都不覆蓋、不刪除既有檔案，最壞情況是多出一個檔案或搬錯位置，可以再搬回來。

## Open Questions

元件行為已用 repo 外的實驗 mod 確認（2026-12-03，Kay 實際操作，截圖判讀）：

- `relative()` 的父元素是 `absolute()` 子元素的定位基準。放在子元素清單最後的 `absolute()` 元素畫在兄弟元素（列與編輯元件）的上方。
- 浮動元素加上 `on_mouse_down("left")` 停止冒泡後，點在它蓋住編輯元件的地方，編輯元件的游標不動，點擊沒有穿透。
- 右鍵事件從列冒泡到最外層；最外層拿到的 `local_position` 是相對最外層的座標（縮放 1.0 時在第 4 列按右鍵得到 y = 83，該列的範圍是 72–96）。
- 浮動元素裡的 `on_click` 收得到點擊；`on_mouse_down_out` 在它外面按下時觸發。浮動元素開著時在它外面按右鍵，會先關閉再在新位置開啟。
- 縮放 1.2 時，`local_position` 除以 `settings().zoom` 得到的位置正好在滑鼠處（同一列得到 y = 111，除以 1.2 是 92.5，仍在 72–96 內），Kay 目視確認位置正確。

沒有另外確認的：`on_size_change` 回報的大小在縮放不是 1 時的單位。依 Herdr 的說明文件除以 zoom；它只影響選單靠近邊緣時的翻轉判斷，不影響選單出現的位置。
