## Why

`AGENTS.md` 新增的基本要件：需要 layout 節點的東西，至少要能在標準型的 layout（`pixel-hq`、Herdr 預設的 `main`）加入並正常使用，「正常使用」包含該有的互動。

git 面板目前沒有達標。它的高度在 `herdr-skillshare`、`main`、`pixel-hq` 上都不能用滑鼠拖曳：這三個 layout 放面板的那一層（`work`）都設了 `resizable: false`，而這個設定對那一層的每一條邊界都生效。另外，git 面板從來沒有在 `pixel-hq` 上實機看過，只在 `herdr-skillshare` 確認過。

## What Changes

- `aidea: Add to This Layout` 放底部 git 面板時，如果放面板的那一層不能拖曳，就把「包含工作區的那個節點」與 git 面板一起包進一個新的、可以拖曳的 `column`（`aidea-git-split`）。原本那一層維持不可拖曳，分頁列與狀態列的高度不受影響。那一層本來就可以拖曳時，維持現在的做法，直接放進去。
- 已經用舊版命令加過 git 面板、而面板因此不能拖曳的 layout，再執行一次命令時會補上這個容器，其他節點不動。使用者自己搬過位置的面板不處理。
- 修正之後的通知會說明做了什麼。
- `RECIPE.md` 的手動步驟、`docs/spec.md`、`docs/internals.md` 同步更新；已知限制「git 面板的高度不能拖曳」移除。
- 在 `pixel-hq` 的複製品上實機確認：命令執行後的版面、面板的顯示與隱藏、高度可以拖曳。Kay 的 `herdr-skillshare` 也用命令補上容器。

不做：讓 git 面板可以停靠在別的位置；改動右側停靠面板或按鈕的放置規則；調整 `terminals`、`win98` 上的放置（它們放面板的那一層本來就可以拖曳）。

## Capabilities

### New Capabilities

（無）

### Modified Capabilities
- `layout-setup`: 放底部 git 面板時，那一層不能拖曳就包一個可拖曳的容器；重複執行時會替已經加過但不能拖曳的面板補上容器。

## Impact

- 修改：`mods/aidea/setup.js`、`mods/aidea/setupview.js`、`tests/setup.test.mjs`、`RECIPE.md`、`docs/spec.md`、`docs/internals.md`、`AGENTS.md`。
- 會寫入使用者的 layout：只在使用者執行命令時。這次除了新增節點，還會把既有的「包含工作區的節點」（以及補救時的 git 面板節點）移進新的容器，節點本身的 id 與內容不變。
- Kay 的 `herdr-skillshare`：安裝後執行一次命令，`work-body` 與 `aidea-git-panel` 會被包進 `aidea-git-split`。執行前先備份。
- 實機確認時會暫時複製並切換到 `pixel-hq` 的複製品，確認完切回來並刪掉複製品。
