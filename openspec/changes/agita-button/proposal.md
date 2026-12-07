## Why

底部 git 面板目前只能用 ⌥⌘G 或命令面板開關，畫面上看不到入口；右側停靠面板則有分頁列的 `aidea` 按鈕。Kay 要讓 git 面板也有同樣的按鈕，並給這個功能一個名字：agita。同時 `aidea` 按鈕換上新的圖示（`mods/aidea/aidea.svg`），與 agita 的圖示（`mods/aidea/agita.svg`）成對。

## What Changes

- 分頁列的 `aidea` 按鈕改用 `mods/aidea/aidea.svg`，`mods/aidea/open-aidea.svg` 從 repo 移除。
- 新增 `agita` 按鈕：layout 節點 `agita-toggle`（`role: "git-toggle"`），畫 `agita.svg` 圖示加文字 `agita`。點擊等同 ⌥⌘G，顯示或隱藏 `aidea-git-panel`；外觀依面板顯示與否切換，layout 沒有 git 面板時停用。
- `aidea: Add to This Layout` 也加 agita 按鈕：有 `aidea-toggle` 時放在它右邊，沒有時放在分頁列旁邊；git 面板放不進去的 layout 不加。已經裝過 aidea 而沒有 agita 按鈕的 layout，再執行一次命令只補這顆按鈕。
- git 面板改名 agita：命令面板項目改成 `agita: Toggle Git Panel`，面板標題從 `Git` 改成 `agita`，命令的通知文字與文件、規格的用詞改成 agita。
- 不改：節點 id `aidea-git-panel`、`role: "git"`、`GitView` 與 `git*.js` 檔名、規格名稱 `git-panel`、`git-script` 命令、⌥⌘G、程式註解。改了會讓已經裝好的 layout 找不到面板，或只是換名字。

不做：按鈕的右鍵選單或顯示目前分支；讓 agita 按鈕單獨存在於沒有 git 面板的 layout。

## Capabilities

### New Capabilities

（無）

### Modified Capabilities
- `aidea-panel-toggle`: `aidea` 按鈕的圖示改成 `aidea.svg`。
- `git-panel`: 功能名稱改為 agita（命令面板項目、面板標題）；新增分頁列的 agita 按鈕。
- `layout-setup`: 命令多加 agita 按鈕節點，含放置位置、git 面板放不進時不加、已裝過的 layout 補上。

## Impact

- 修改：`mods/aidea/toggle.js`、`mods/aidea/main.js`、`mods/aidea/gitview.js`、`mods/aidea/setup.js`、`mods/aidea/setupview.js`、`mods/aidea/mod.json`、`tests/setup.test.mjs`、`RECIPE.md`、`docs/spec.md`、`docs/internals.md`、`AGENTS.md`。新增 `mods/aidea/aidea.svg`、`mods/aidea/agita.svg`，刪除 `mods/aidea/open-aidea.svg`。
- 會寫入使用者的 layout：只在使用者執行命令時，只新增 `agita-toggle` 節點（分頁列不在 `row` 裡時連同包住它的 `row`）。
- Kay 的 `herdr-skillshare`：安裝後執行一次命令補上 agita 按鈕，執行前先備份。
- 安裝會重載開著的編輯器；有寫入的安裝前先問 Kay。
