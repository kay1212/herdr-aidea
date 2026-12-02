## Why

專案叫 aidea，但 mod 的識別碼一直是建立時取的 `ide`。Herdr 會把 mod 資料夾名稱直接顯示出來：編輯窗格在被命名之前標題先閃一下 `ide`，上一個 change 用「事後替窗格命名」只能縮短、消不掉。Kay 決定把識別碼整個換成 `aidea`。

## What Changes

- **BREAKING** 主 mod 資料夾 `mods/ide/` 改成 `mods/aidea/`；四個搜尋小 mod `ide-files`、`ide-symbols`、`ide-text`、`ide-recent` 改成 `aidea-*`。
- **BREAKING** 指令 `ide.<名稱>` 改成 `aidea.<名稱>`；按鍵區段 `mod:ide` 改成 `mod:aidea`；六個全域鍵的值跟著改（四個指向小 mod、⇧⌘E 的 `mod`、⌥⌘E 的節點 id）。
- **BREAKING** layout 節點 id `ide-panel`、`ide-toggle`、`ide` 改成 `aidea-panel`、`aidea-toggle`、`aidea`；`link_handlers` 裡的 `ide` 改成 `aidea`。已經加過節點的 layout 要手動改。
- **BREAKING** shared 狀態 `ide.panes`、`ide.open`、`ide.recent` 與 localStorage `ide.tabs:`、`ide.dock:` 改成 `aidea.*`。已存的分頁清單與最近檔案紀錄歸零，不搬移。
- 命令面板五個項目的前綴 `IDE:` 改成 `aidea:`；`mod.json` 的標題改成 `aidea`。
- 圖檔 `open-ide-bright.svg` 改名 `open-aidea.svg`。
- 移除上一個 change 加的窗格命名（`namingPlan`、`PANE_NAME`、`ide.named`、`nameTitles()`）：資料夾叫 `aidea` 之後，窗格標題天生就是 `aidea`。
- 安裝腳本：按鍵區段不再寫死名稱；上次裝過、現在 repo 已經沒有的按鍵區段會被移除；上次裝過、現在 repo 已經沒有的 mod 資料夾，裡面只剩 Herdr 自己寫入的檔案時也一併移除。
- 程式內部的名稱（元件 id、按鍵情境、類別名稱）一併由 `ide` 改成 `aidea`。
- 文件（`AGENTS.md`、`RECIPE.md`、`docs/spec.md`、`docs/internals.md`）與 OpenSpec 規格跟著改；規格資料夾 `ide-panel-toggle` 在封存後改名 `aidea-panel-toggle`。

不改的：行為、快捷鍵本身、畫面配置、⇧⌘E 與 ⌥⌘E 的作用、已封存的 change 與舊的執行計畫（那是當時的紀錄）。

## Capabilities

### New Capabilities

- `aidea-identity`: 編輯器的識別碼（mod 資料夾、指令、按鍵區段、狀態鍵）、從舊識別碼升級時安裝腳本要清掉什麼，以及已存狀態不搬移。

### Modified Capabilities

- `ide-panel-toggle`: 需求文字裡的識別碼（mod 名稱、節點 id、狀態鍵、圖檔）由 `ide` 改成 `aidea`；「分頁列的 ide 按鈕」改名為「分頁列的 aidea 按鈕」。行為不變。
- `editor-naming`: 「編輯窗格的標題」改成標題直接來自 mod 資料夾名稱，不再由編輯器替窗格命名。

## Impact

- 程式：`mods/` 底下五個資料夾全部搬移並改內容；`keys.json`；`scripts/install.sh`；`tests/` 的五個測試檔。
- Herdr 那邊（Kay 的設定）：`keys.json`（區段與六個全域鍵）、`layouts/herdr-skillshare.json`（三個節點 id、兩處 `mod`、`link_handlers`）、`layouts/pixel-hq.json`（`link_handlers`）、`mods/` 底下五個舊資料夾、`AGENTS.local.md`。
- 使用上：安裝時開著的編輯器會重載，未存檔的內容會消失；改名當下開著的編輯窗格要先關掉；各專案的分頁清單與最近檔案清單從空的開始；停靠面板的寬度與顯示狀態回到 layout 檔寫的預設值。
