## MODIFIED Requirements

### Requirement: 分頁列的 ide 按鈕
`ide` mod 以 `props.role` 為 `"toggle"` 開啟時 SHALL 只畫一顆按鈕，內容是 `mods/ide/open-ide-bright.svg` 圖示（16×16）加文字 `aidea`。按鈕 SHALL 依目前 layout 中 `id` 為 `ide-panel` 的節點是否顯示，呈現「開著」或「關著」兩種外觀。按鈕的圖示與文字 SHALL 完整顯示，不被所在的區塊切掉。

#### Scenario: 面板隱藏時點按鈕
- **WHEN** `ide-panel` 節點是隱藏的，使用者點按鈕
- **THEN** 編輯器面板顯示在內容區右側，按鈕變成選取外觀

#### Scenario: 面板顯示時點按鈕
- **WHEN** `ide-panel` 節點是顯示的，使用者點按鈕
- **THEN** 編輯器面板隱藏，按鈕回到未選取外觀

#### Scenario: layout 沒有面板節點
- **WHEN** 目前的 layout 裡沒有 `id` 為 `ide-panel` 的節點
- **THEN** 按鈕以停用外觀顯示，點擊沒有任何作用，也不產生錯誤

#### Scenario: 按鈕的內容
- **WHEN** 分頁列顯示這顆按鈕
- **THEN** 按鈕上是 `open-ide-bright.svg` 的圖示與文字 `aidea`，兩者都完整看得到

### Requirement: 加進 layout 的方式
把按鈕與面板放進某個 layout SHALL 以在該 layout 檔中加入兩個節點完成：分頁列裡一個 `mod` 為 `ide`、`props.role` 為 `"toggle"` 的區塊，以及內容區裡一個 `id` 為 `ide-panel`、預設隱藏、內含 `mod` 為 `ide`、`props.role` 為 `"dock"` 區塊的欄。`RECIPE.md` SHALL 載明這兩個節點。安裝腳本 SHALL NOT 讀寫 layout 檔。

#### Scenario: 加進 herdr-skillshare 之後
- **WHEN** 兩個節點加進 `herdr-skillshare` 且面板尚未顯示過
- **THEN** 分頁列右側在 skillshare 按鈕左邊多一顆 `aidea` 按鈕，其餘畫面不變

#### Scenario: 與 skillshare 面板同時顯示
- **WHEN** ide 面板與 skillshare 面板都顯示
- **THEN** 內容區由左到右是終端、ide 面板、skillshare 面板，三者並排

#### Scenario: 執行安裝腳本
- **WHEN** 執行 `scripts/install.sh`
- **THEN** Herdr 的 `layouts/` 目錄下沒有任何檔案被讀取或修改

## ADDED Requirements

### Requirement: 切換面板的全域鍵
本 repo 的 `keys.json` SHALL 在 `global` 區段把 ⌥⌘E（`cmd-alt-e`）綁到 `layout.toggle`、目標是 `id` 為 `ide-panel` 的節點。目前的 layout 有這個節點時，效果 SHALL 與點分頁列按鈕相同。沒有這個節點時 SHALL NOT 改變 layout 或開啟任何窗格；Herdr 是否顯示找不到節點的通知不在這條需求的承諾之內。⇧⌘E SHALL 維持在目前窗格右邊分割出編輯窗格。

#### Scenario: 面板隱藏時按 ⌥⌘E
- **WHEN** 目前的 layout 有 `ide-panel` 節點而且是隱藏的，使用者按 ⌥⌘E
- **THEN** 編輯器面板顯示在內容區右側，分頁列按鈕變成選取外觀

#### Scenario: 面板顯示時按 ⌥⌘E
- **WHEN** `ide-panel` 節點是顯示的，使用者按 ⌥⌘E
- **THEN** 編輯器面板隱藏，分頁列按鈕回到未選取外觀

#### Scenario: 焦點在終端機或編輯器
- **WHEN** 鍵盤焦點在終端機、編輯窗格或停靠面板裡，使用者按 ⌥⌘E
- **THEN** 面板照樣切換顯示與隱藏

#### Scenario: layout 沒有面板節點時按 ⌥⌘E
- **WHEN** 目前的 layout 裡沒有 `id` 為 `ide-panel` 的節點，使用者按 ⌥⌘E
- **THEN** 面板不出現，layout 不變，不開任何窗格

#### Scenario: ⇧⌘E 不變
- **WHEN** 使用者按 ⇧⌘E
- **THEN** 目前窗格右邊分割出一個編輯窗格，停靠面板的顯示狀態不變
