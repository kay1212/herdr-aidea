## 1. 先驗證元件行為（design 的 Open Questions）

- [ ] 1.1 用 repo 外的臨時實驗 mod 確認：`absolute()` 的元素畫在兄弟元素上方；`relative()` 的父元素是定位基準；滑鼠事件不會穿透到下面的編輯元件；右鍵事件從列冒泡到外層，外層拿得到 `local_position`；`on_mouse_down_out` 在選單外按下時觸發
- [ ] 1.2 在縮放不是 1 的設定下確認 `local_position` 與 `on_size_change` 除以 `settings().zoom` 之後，`absolute()` 的元素正好在滑鼠位置（改縮放前先問 Kay，測完還原）
- [ ] 1.3 結果記進 `docs/internals.md`。任何一項行不通就停下來找 Kay

## 2. 純邏輯與測試（`mods/aidea/tree.js`、`tests/tree.test.mjs`）

- [x] 2.1 先寫失敗的測試再實作 `usageName(name)` 與 `menuItems(target, clip)`：檔案、資料夾、根目錄三種對象；有無剪貼內容；主幹不是識別字的檔名、沒有副檔名的檔名、點開頭的檔名；分隔線不會連續出現或出現在頭尾
- [x] 2.2 先寫測試再實作 `containerOf(target)`、`checkName(name)`、`copyPaths(root, target)`：空字串、`.`、`..`、含 `/`、含控制字元、前後空白、正常名稱、含中文與空白的名稱、`-` 開頭的名稱（允許）；根目錄的絕對路徑不帶結尾斜線、相對路徑是 `.`
- [x] 2.3 先寫測試再實作 `renameSelection(name, dir)`：資料夾、沒有 `.`、`.gitignore`、`a.js`、`a.test.js`、`.env.sample`
- [x] 2.4 先寫測試再實作 `pasteDestination(clip, target)`：貼到資料夾、貼到檔案（用它的上層）、貼到根目錄、資料夾貼進自己、貼進自己的子孫、名稱開頭相同但不是子孫（`src` 與 `src2`）、剪下後貼回原處、複製後貼回原處（回傳目的路徑，由不覆蓋規則擋下）
- [x] 2.5 先寫測試再實作 `rewritePath(path, from, to)` 與 `lockedBy(path, lock)`：完全相同、在底下、名稱開頭相同但不在底下、無關的路徑、`from` 是空字串、絕對與相對兩種形式；沒有鎖、路徑等於或在鎖住的任一路徑底下、無關的路徑
- [x] 2.6 先寫測試再實作 `menuPosition(point, size, bounds)`：放得下、超出下緣往上翻、超出右緣往左移、範圍比選單還小時貼齊左上

## 3. 檔案操作與測試（`mods/aidea/fsops.js`、`tests/fsops.test.mjs`）

不匯入 Herdr，`exec` 由呼叫的人傳入。測試用 `node:child_process` 包一個相同介面的 `exec`，在 `fs.mkdtemp` 的暫存資料夾對真實檔案執行，每個案例結束後清掉。

- [x] 3.1 先寫測試再實作 `movePath(exec, from, to)`（design D5 的精確搬移）。案例：
  - 來源是檔案、資料夾（含內容）、符號連結、壞掉的符號連結，目的不存在：成功，結果正好在目的路徑
  - 目的是既有的一般檔案、空資料夾、非空資料夾、符號連結、壞掉的符號連結：失敗，來源與目的的內容都不變，沒有留下佔位
  - 來源是檔案而目的是資料夾：來源沒有被放進該資料夾
  - 只改大小寫，檔案與資料夾各一：成功（磁碟分大小寫時這個案例等同一般改名）
  - 目的是來源的硬連結，同資料夾與不同資料夾各一：失敗，兩個名稱都還在
  - 目的與來源只差大小寫、但是兩個獨立的目錄項目互為硬連結：失敗（只在分大小寫的磁碟上建得出來，建不出來就略過這個案例）
  - 來源不存在：失敗
  - 目的的上層資料夾不存在：失敗，沒有留下佔位
  - 名稱以 `-` 開頭、含空白、含引號與 `$`：成功
- [x] 3.2 先寫測試再實作 `copyPath(exec, from, to)`：檔案、資料夾（含巢狀內容與符號連結）；目的已存在的各種情況都失敗且不變，而且沒有先建立暫存資料夾；失敗與成功之後目的資料夾裡都沒有留下 `.aidea-paste-` 開頭的東西；`cp` 失敗（來源不可讀）時暫存資料夾被清掉
- [x] 3.3 先寫測試再實作 `makeDir(exec, path)`、`makeFile(exec, path)`：成功；目的是既有的檔案、資料夾、壞掉的符號連結都失敗且不變；名稱以 `-` 開頭
- [x] 3.4 `exec` 找不到 `perl` 時 `movePath`、`copyPath` 回傳錯誤，不改用其他方式

## 4. 選單（`mods/aidea/editor.js`）

- [ ] 4.1 專案樹的列、樹的容器、`aidea-root` 三層 `on_mouse_down("right")`，建立 `this.menu`；沒有根目錄時不開；位置與大小除以 zoom；開啟時 `this.handle.focus()`；`aidea-root` 加 `relative()` 並用 `on_size_change` 記下大小（design D1）
- [ ] 4.2 `renderMenu`：依 `menuItems` 畫項目與分隔線，位置用 `menuPosition`，高度不夠時內部可捲動；點項目執行對應動作並關閉
- [ ] 4.3 關閉時機：`on_mouse_down_out`、`switchTo`、`toggleTree`；`onKey` 的提早返回條件加上選單，`command("escape")` 最先檢查選單

## 5. 不動檔案的項目

- [ ] 5.1 Copy Path、Copy Relative Path，用 `copyPaths`
- [ ] 5.2 `usages` 拆出 `usagesOf(name, cx)`，Find Usages 用 `usageName` 呼叫（design D9）；鍵盤找引用的行為不變
- [ ] 5.3 Find in Files… 限定資料夾：`openSearch` 帶 `scope`；`searchText` 接受 `opts.dir` 並在路徑前加 `--`；`SearchView` 只在文字搜尋模式套用，範圍顯示成獨立的標籤並從左邊截斷（design D10）

## 6. 會動檔案的項目

- [ ] 6.1 指令列的 `name` 模式與 `this.inputs.name`：Rename 用 `renameSelection` 預選；送出順序是「Rename 名稱沒變就直接關閉」、`checkName`、執行；成功才關閉，失敗留在指令列（design D3）
- [ ] 6.2 鎖（design D7）：開始操作前檢查並設定 `this.fsBusy`，結束且同步完才在 `finally` 解除；`save()` 開頭用 `lockedBy` 擋下；改名與搬移前檢查受影響分頁的 `tab.saving`
- [ ] 6.3 `applyMove(root, from, to)`（design D8）：改寫這個 view 裡所有相符工作區的分頁、`back`、`forward`、`tree.expanded`、`tree.entries`、`clip`；改寫分頁時清 `tab.missing` 與 `tab.outline`
- [ ] 6.3a `persist()` 與 `loadDir()` 改成接受工作區參數（預設是畫面上的那個），既有的呼叫不變
- [ ] 6.4 `pollDisk`：讀檔前記下路徑、讀完路徑不同就丟棄；內容與 `tab.disk` 相同時也清掉 `tab.missing`（design D6）
- [ ] 6.5 New File…、New Directory…：操作前記下 `ws`，之後只操作它；成功後展開目的資料夾、重新讀取；新檔案在 `ws` 仍在畫面上時開啟；清掉檔案清單快取
- [ ] 6.6 工作區新增 `clip`（加進 `WORKSPACE_FIELDS`）；Cut、Copy 設定它；被剪下的列用較暗的顏色
- [ ] 6.7 Rename… 與 Paste：用 `pasteDestination`、`movePath`、`copyPath`；成功後照 design D6 的順序同步；Cut 成功後清 `clip`；跨磁碟區的錯誤訊息
- [ ] 6.8 失敗時顯示原因、不改動分頁與剪貼狀態、重新讀取相關資料夾、解除鎖

## 7. 文件

- [ ] 7.1 `docs/spec.md`：專案樹一節新增右鍵選單的條目（標未驗證）；SC-05「寫入的只有使用者存檔的那個檔案」改成包含右鍵選單的檔案操作；已知問題加上複製中途關閉會留下 `.aidea-paste-…`、不支援跨磁碟區搬移、同一個專案同時開在另一個編輯器時那一邊不會跟上新路徑
- [ ] 7.2 `docs/internals.md`：檔案結構加上 `tree.js`、`fsops.js`；選單的三層處理器、zoom 換算與關閉時機；為什麼不用 `mv -n` 與 `cp -R`（附實測結果）；操作進行中的鎖；為什麼不同步其他編輯器實體；操作後要同步的狀態清單；`pollDisk` 的兩處修正
- [ ] 7.3 `RECIPE.md`：使用說明加上右鍵選單；外部程式清單加上 `perl`、`mkdir`、`cp`、`rm`、`rmdir`
- [ ] 7.4 `AGENTS.md`：測試指令加上 `tests/tree.test.mjs`、`tests/fsops.test.mjs`，純邏輯模組清單加上 `tree.js`、`fsops.js`

## 8. 安裝與確認

- [ ] 8.1 `node --test` 全部通過；`git add` 新檔案後跑 `scripts/install.sh --dry-run` 確認清單；問過 Kay 後執行 `scripts/install.sh`；`herdr-app status` 無錯誤
- [ ] 8.2 在 repo 外的暫存專案用截圖確認選單會出現（右鍵無法用指令送出的話，這一項交給 Kay）
- [ ] 8.3 交給 Kay 手動確認清單，一律在暫存專案上試，窗格形式與停靠面板形式各一次：
  - 在檔案、資料夾、空白處按右鍵，項目符合規格；在最下面一列按右鍵選單不超出範圍
  - 點選單外、按 Esc 關閉（指令列與結果面板都沒開時；結果面板開著時）；焦點在終端機時從停靠面板開選單再按 Esc
  - 縮放不是 1 時選單在滑鼠位置
  - New File…、New Directory…：正常名稱、同名、含 `/`、Esc 取消、在收合的資料夾上
  - Rename…：檔案、資料夾、有未存檔修改的開著的檔案、底下有開著分頁的資料夾、改成已存在的名稱、只改大小寫、直接按 Enter；改名後等幾秒沒有出現已刪除的提示；改副檔名後結構清單正確
  - Cut 加 Paste：檔案、資料夾、貼進自己、貼回原處、貼進收合的資料夾
  - Copy 加 Paste：檔案、資料夾、連貼兩個不同的資料夾、貼回原處
  - 複製大資料夾途中：對來源底下的檔案存檔被擋下；再開一次選單做檔案操作被擋下；焦點換到另一個專案的終端機再換回來
  - Copy Path、Copy Relative Path 貼到終端機看內容（含空白處）
  - Find Usages：類別檔、沒有引用的檔
  - Find in Files…：資料夾、檔案、空白處；切到 Files 模式再切回來
- [ ] 8.4 依 Kay 回報的結果修正，並把 `docs/spec.md` 裡確認過的條目改成已驗證
