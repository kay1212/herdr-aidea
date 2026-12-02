## Why

編輯器要以 `aidea` 這個名字出現在畫面上，並換上新的圖示；現在分頁列按鈕與編輯窗格的標題都顯示 `ide`。另外停靠面板只能用滑鼠點按鈕開關，沒有鍵盤可用。

## What Changes

- 分頁列按鈕的圖示改用 `mods/ide/open-ide-bright.svg`，移除 `mods/ide/open-ide.svg`。
- 分頁列按鈕的文字由 `ide` 改成 `aidea`。字變長後按鈕區塊若放不下，`RECIPE.md` 的節點寬度與已經加過節點的 layout 一起放寬。
- 編輯窗格的標題由 `ide`（mod 資料夾名稱）改成 `aidea`：編輯器替還沒有名字的編輯窗格命名，每個窗格只命名一次。已經有名字的窗格不覆蓋。
- 開檔時新開的分頁名稱由 `IDE · <資料夾>` 改成 `aidea · <資料夾>`。
- 新增全域鍵 ⌥⌘E：顯示或隱藏停靠面板，與點分頁列按鈕相同。⇧⌘E（在右邊分割出編輯窗格）不變。

不改的：mod 資料夾名稱 `ide`、指令名稱 `ide.<指令>`、`keys.json` 的 `mod:ide` 區段、已存的 shared 狀態與 localStorage、指令面板五個項目的 `IDE:` 前綴、節點 id `ide-panel` 與 `ide-toggle`。

## Capabilities

### New Capabilities

- `editor-naming`: 編輯器在畫面上顯示的名稱：編輯窗格的標題，以及開檔時新開分頁的名稱。

### Modified Capabilities

- `ide-panel-toggle`: 分頁列按鈕的圖示檔與文字改變；新增切換面板的全域鍵。

## Impact

- 程式：`mods/ide/toggle.js`（圖示、文字）、`mods/ide/dock.js`（哪些窗格要命名的判斷）、`mods/ide/editor.js`（執行命名）、`mods/ide/lib.js`（新分頁名稱）。
- shared 狀態：新增 `ide.named`（已經判斷過要不要命名的窗格 id）。既有的鍵不動。
- 圖檔：新增 `mods/ide/open-ide-bright.svg`，刪除 `mods/ide/open-ide.svg`。
- 按鍵：根目錄 `keys.json` 的 `global` 由 5 個鍵變 6 個；`tests/install.test.sh` 裡數鍵數的檢查跟著改。
- 文件：`docs/spec.md`（DK-01、PN-09、KY-01 與新條目）、`docs/internals.md`、`RECIPE.md`。
- Herdr 那邊：安裝會重載開著的編輯器。按鈕區塊若要放寬，`herdr-skillshare` layout 的 `ide-toggle` 節點要手動改寬度。
