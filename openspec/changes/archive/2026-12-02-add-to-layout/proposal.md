## Why

分頁列的 `aidea` 按鈕與停靠面板要在 layout 檔裡有節點才會出現，目前只能照 `RECIPE.md` 手動改檔。這個 mod 之後要給別人用，不能要求對方手動改 JSON，也不能要求對方改用某個特定的 layout。

## What Changes

- 命令面板新增一條 `aidea: Add to This Layout`，把按鈕、停靠面板與終端機連結的登記加進目前顯示的 layout。
- 目前的 layout 是 Herdr 內建的（唯讀）時，先複製一份再加，並告訴使用者。
- 找不到放按鈕或面板的位置時不亂插，用通知說明缺了什麼。
- 已經加過的部分不重複加；只補缺的。
- 新增第六個小 mod `aidea-setup`（命令面板只能用名稱開 mod，做法同四個搜尋用的小 mod）。
- `RECIPE.md` 的手動步驟保留，當成命令做不到時的備案。

不做：附一個 aidea 自己的 layout；改 ⌥⌘E 在沒有面板時的失敗通知；從 layout 移除 aidea 的命令。

## Capabilities

### New Capabilities
- `layout-setup`: 用一條命令把 aidea 的按鈕、停靠面板與連結登記加進目前的 layout，包含內建 layout 的複製、找不到位置時的處理、重複執行的結果。

### Modified Capabilities

（無。`aidea-panel-toggle` 規定的節點內容與行為不變，這裡只是多一種把節點加進去的方式。）

## Impact

- 新檔：`mods/aidea/setup.js`（不匯入 Herdr 的判斷邏輯）、`mods/aidea/setupview.js`、`mods/aidea-setup/`、`tests/setup.test.mjs`。
- 修改：`mods/aidea/main.js`（多一個畫面）、`mods/aidea/mod.json`（命令面板第六條）、`RECIPE.md`、`docs/spec.md`、`docs/internals.md`、`AGENTS.md`。
- 會寫入使用者的 layout：只在使用者執行這條命令時，而且只新增節點。
