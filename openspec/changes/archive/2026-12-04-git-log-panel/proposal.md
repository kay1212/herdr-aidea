## Why

`aidea` 只能編輯檔案，切分支、找某個提交都得離開 Herdr 去別的工具做。Herdr 內建的 `changes` mod 只有變更清單與提交，沒有分支與歷史；網路上的 git mod 沒有一個同時涵蓋分支、歷史與搬移操作，而且都不跟編輯器整合。

目標是在 Herdr 裡有一個以分支與歷史為中心的 git 面板，分五批做完。這個 change 是第一批：先能看、能切。

| 批 | 內容 |
| --- | --- |
| 1（本 change） | 底部面板、分支樹、提交清單、提交詳情；切分支、checkout 某個提交、新分支、fetch |
| 2 | cherry-pick、merge、revert，含衝突時的進行中狀態 |
| 3 | reset、squash、pull、push、force push |
| 4 | 分支線圖、篩選 |
| 5 | 逐檔暫存、提交、檔案歷史（另一個面板） |

## What Changes

- 新增一個停靠在視窗底部的 git 面板，預設隱藏，用 ⌥⌘G 與命令面板的一條命令顯示或隱藏。它橫跨終端機與右側 `aidea` 面板的下方。
- 面板跟著目前所在的專案走，規則與右側 `aidea` 面板相同；所在位置不是 git repo 時顯示說明文字。
- 面板分三欄，欄寬可拖曳：
  - **分支樹**：本地與遠端分支，名稱裡的 `/` 分成資料夾，標出目前分支，上方有搜尋框。
  - **提交清單**：選到的分支的提交，每列顯示訊息、指向它的分支與標籤、作者、日期。往下捲動時分批載入。
  - **提交詳情**：完整訊息、雜湊、作者、日期、變更的檔案清單。點檔案顯示這個提交對該檔的 diff。
- 操作（右鍵選單）：
  - 切到本地分支；切到遠端分支時建立對應的本地追蹤分支。
  - checkout 某個提交（分離 HEAD）。
  - 從某個分支或提交建立新分支。
  - fetch 所有遠端。
- git 拒絕操作時把 git 的訊息原樣顯示給使用者，不自動重試、不強制執行。
- 未提交的修改擋住切換時，提供 `Smart Checkout`（帶著修改切過去）與 `Don't Checkout`，行為參考 JetBrains。帶過去的修改有衝突時，提供 `Keep Changes` 與 `Roll Back`（回到切換之前的狀態）。
- 行為、用詞與預設值以 JetBrains 的 Git 視窗為準。
- 面板隱藏再顯示之後，選到的分支、選到的提交、捲動位置與欄寬都保持原樣。
- `aidea: Add to This Layout` 命令多放一個底部面板節點；已經執行過的 layout 再執行一次只補這個節點。`RECIPE.md` 加上對應的手動步驟。

不做（留給後面幾批或不做）：分支線圖、篩選、cherry-pick、merge、revert、reset、squash、pull、push、暫存與提交、Force Checkout、stash 的管理畫面、刪除或改名分支、worktree（Herdr 內建的 `worktree` mod 已有）、互動式 rebase、三欄式衝突合併工具、分頁列上的第二顆按鈕。

## Capabilities

### New Capabilities
- `git-panel`: 底部 git 面板的顯示與隱藏、跟著專案走、三欄的內容、隱藏後保留狀態、不是 git repo 時的畫面。
- `git-checkout`: 切分支、checkout 某個提交、建立新分支、fetch，以及 git 拒絕時的處理。

### Modified Capabilities
- `layout-setup`: 命令要多放一個底部面板節點，包含找不到位置時的處理與重複執行時只補缺的。

## Impact

- 新檔：git 面板的畫面、不匯入 Herdr 的判斷邏輯（解析 `git` 輸出、分支樹的分組、分批載入的範圍）與對應的測試，都放在 `mods/aidea/` 裡，由 `main.js` 依參數選畫面（做法同按鈕與停靠面板）。git 與編輯器要互相叫用，不另開 mod。
- 修改：`mods/aidea/setup.js` 與 `tests/setup.test.mjs`（底部面板節點）、`mods/aidea/mod.json`（命令面板新條目）、`keys.json`（新快捷鍵）、`RECIPE.md`、`docs/spec.md`、`docs/internals.md`、`AGENTS.md`。
- Kay 的 layout：安裝後要再執行一次 `aidea: Add to This Layout`，或照 `RECIPE.md` 手動加節點。
- 會改動使用者 repo 的狀態：checkout 與建立分支會換掉工作目錄的檔案，fetch 會更新遠端追蹤分支，Smart Checkout 會在 repo 裡暫時建立一個備份用的 ref（`refs/aidea/smart-checkout/…`），衝突後選 `Keep Changes` 時會新增一筆 stash。都只在使用者從選單選了才執行。
- 切分支後檔案內容變了：編輯器已有「磁碟上的檔案變了就重新載入，有未存檔修改時標示衝突」的行為，這個 change 不改它。
