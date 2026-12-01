## Why

現在要叫出編輯器只能按 ⇧⌘E 分割出一個窗格，或從命令面板開；要收起來只能關掉窗格，分頁與游標位置的畫面狀態就跟著消失。第三方的 skillshare 面板在分頁列右上角有一顆按鈕，點一下顯示、再點一下隱藏右側面板，編輯器應該也要有同樣的操作方式。

## What Changes

- 分頁列右上角新增一顆 `ide` 按鈕。點一下顯示右側的編輯器面板，再點一下隱藏。面板顯示時按鈕呈現選取狀態。
- 編輯器除了現有的「窗格」形式之外，新增「停靠在 layout 右側的面板」形式。隱藏只是收起來，開著的分頁、游標位置、未存檔的修改都保留，再顯示時回到原樣。
- `ide` mod 新增 `toggle` 角色：以 `props.role === "toggle"` 開啟時只畫那顆按鈕，做法與 skillshare 相同（讀 `layout()` 判斷面板是否隱藏，點擊執行 `layout.toggle`）。
- 面板跟著目前的專案走：切到別的空間或專案時，面板換成那個專案，各專案各自記住開著的分頁。
- 面板存在時，從搜尋彈窗或終端機連結開檔會開在面板並自動顯示它。
- ide 面板與 skillshare 面板可以同時顯示、並排。
- 不新增快捷鍵。
- 現有的窗格形式、⇧⌘E、搜尋彈窗、所有 `ide.<指令>` 行為不變。

已定案（Kay，2026-12-01）：面板跟著專案走、與 skillshare 並排、開檔優先開在面板、不要快捷鍵、採主流做法。

主流做法指的是：mod 只提供按鈕與面板，把它們放進某個 layout 是在該 layout 的檔案裡加兩個節點，與 skillshare 及 Herdr 官方文件的做法一致。這個 change 會把節點寫進 `RECIPE.md`，並加進 Kay 目前使用的 `herdr-skillshare`。安裝腳本不碰 layout 檔。先前考慮過「由 mod 用指令把自己插進 layout」，查過現有的 mod 沒有前例，不採用。

## Capabilities

### New Capabilities

- `ide-panel-toggle`：分頁列的 `ide` 按鈕、停靠在 layout 右側的編輯器面板、顯示與隱藏的行為、面板跟著目前專案切換、開檔要求優先送到面板、要加進 layout 的兩個節點。

### Modified Capabilities

（無。`openspec/specs/` 目前是空的；現有行為記在 `docs/spec.md`，這個 change 會在其中新增條目，並視設計結果修改 `SC`（開啟方式）與 `PN`（開檔要求送到哪裡）兩章的條目。）

## Impact

- `mods/ide/main.js`：依 `props().role` 多一個分支。
- `mods/ide/` 新增畫按鈕的程式；`mods/ide/editor.js` 與 `lib.js` 調整根目錄的決定方式與開檔要求的去向；新增不相依 Herdr 的 `mods/ide/dock.js` 與它的測試。
- Herdr 那邊的 `layouts/<名稱>.json`：手動加入兩個節點（分頁列旁的按鈕、內容區右側的面板欄）與 `link_handlers`。這次只改 `herdr-skillshare`。安裝腳本不碰 layout 檔。
- `docs/spec.md`、`docs/internals.md`、`RECIPE.md`、`AGENTS.md`：補上新行為與安裝說明。
- 相依：Herdr 的 `layout()`、`layout.toggle`、`layout.show`、`layout.hide`、`focused()`、`spaces()`。測試用 Node 內建的測試執行器。不新增外部程式。
- 風險：安裝時寫入 `mods/ide*` 會讓開著的編輯器重載；改 layout 檔會影響整個視窗的排版。
