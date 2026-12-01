## Why

現在要叫出編輯器只能按 ⇧⌘E 分割出一個窗格，或從命令面板開；要收起來只能關掉窗格，分頁與游標位置的畫面狀態就跟著消失。第三方的 skillshare 面板在分頁列右上角有一顆按鈕，點一下顯示、再點一下隱藏右側面板，編輯器應該也要有同樣的操作方式。

## What Changes

- 分頁列右上角新增一顆 `ide` 按鈕。點一下顯示右側的編輯器面板，再點一下隱藏。面板顯示時按鈕呈現選取狀態。
- 編輯器除了現有的「窗格」形式之外，新增「停靠在 layout 右側的面板」形式。隱藏只是收起來，開著的分頁、游標位置、未存檔的修改都保留，再顯示時回到原樣。
- `ide` mod 新增 `toggle` 角色：以 `props.role === "toggle"` 開啟時只畫那顆按鈕，做法與 skillshare 相同（讀 `layout()` 判斷面板是否隱藏，點擊執行 `layout.toggle`）。
- 按鈕與面板要掛在 layout 上才會出現，所以這個 repo 新增「把按鈕與面板節點加進指定 layout」的安裝步驟，並在文件說明。
- 現有的窗格形式、⇧⌘E、搜尋彈窗、所有 `ide.<指令>` 行為不變。

設計階段要定案、目前還沒決定的事（需要 Kay 回答的列在最前面）：

1. **面板跟著哪個專案走**。停靠面板是整個視窗共用一個，不屬於某個分頁。切到別的空間或專案時，面板要跟著換成那個專案，還是固定在第一次開啟時的專案？
2. **加進哪些 layout**。只加進目前使用的 `herdr-skillshare`，還是 `pixel-hq` 等其他個人 layout 也要？這些 layout 是第三方原樣安裝的，改它們等於不再是原樣。
3. **與 skillshare 面板的關係**。兩個面板可以同時顯示並排，還是顯示一個就自動收起另一個？
4. **從搜尋彈窗或終端機連結開檔時開在哪裡**。面板存在時優先開在面板（並自動顯示它），還是維持現在「開在該專案登記的窗格、沒有就開新分頁」？
5. 是否要一個快捷鍵對應這顆按鈕。

## Capabilities

### New Capabilities

- `ide-panel-toggle`：分頁列的 `ide` 按鈕、停靠在 layout 右側的編輯器面板、顯示與隱藏的行為、面板的專案根目錄如何決定、把按鈕與面板節點安裝進 layout 的方式。

### Modified Capabilities

（無。`openspec/specs/` 目前是空的；現有行為記在 `docs/spec.md`，這個 change 會在其中新增條目，並視設計結果修改 `SC`（開啟方式）與 `PN`（開檔要求送到哪裡）兩章的條目。）

## Impact

- `mods/ide/main.js`：依 `props().role` 多一個分支。
- `mods/ide/` 新增畫按鈕的程式；`mods/ide/editor.js` 與 `lib.js` 視上面第 1、4 點的答案調整根目錄的決定方式與窗格登記。
- `scripts/install.sh` 與 `tests/install.test.sh`：新增修改 layout 檔的步驟。layout 檔是 Kay 與第三方共用的檔案，要沿用現有的防蓋原則：不動無關節點、被改過就停下。
- Herdr 那邊的 `layouts/<名稱>.json`：新增兩個節點（分頁列裡的按鈕、內容區右側的面板欄）。
- `docs/spec.md`、`docs/internals.md`、`RECIPE.md`、`AGENTS.md`：補上新行為與安裝說明。
- 相依：Herdr 的 `layout()`、`layout.toggle`。不新增外部程式。
- 風險：安裝時寫入 `mods/ide*` 會讓開著的編輯器重載；改 layout 檔會影響整個視窗的排版。
