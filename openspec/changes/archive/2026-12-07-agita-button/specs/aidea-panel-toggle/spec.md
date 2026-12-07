## MODIFIED Requirements

### Requirement: 分頁列的 aidea 按鈕
`aidea` mod 以 `props.role` 為 `"toggle"` 開啟時 SHALL 只畫一顆按鈕，內容是 `mods/aidea/aidea.svg` 圖示（16×16）加文字 `aidea`。按鈕 SHALL 依目前 layout 中 `id` 為 `aidea-panel` 的節點是否顯示，呈現「開著」或「關著」兩種外觀。按鈕的圖示與文字 SHALL 完整顯示，不被所在的區塊切掉。

#### Scenario: 面板隱藏時點按鈕
- **WHEN** `aidea-panel` 節點是隱藏的，使用者點按鈕
- **THEN** 編輯器面板顯示在內容區右側，按鈕變成選取外觀

#### Scenario: 面板顯示時點按鈕
- **WHEN** `aidea-panel` 節點是顯示的，使用者點按鈕
- **THEN** 編輯器面板隱藏，按鈕回到未選取外觀

#### Scenario: layout 沒有面板節點
- **WHEN** 目前的 layout 裡沒有 `id` 為 `aidea-panel` 的節點
- **THEN** 按鈕以停用外觀顯示，點擊沒有任何作用，也不產生錯誤

#### Scenario: 按鈕的內容
- **WHEN** 分頁列顯示這顆按鈕
- **THEN** 按鈕上是 `aidea.svg` 的圖示與文字 `aidea`，兩者都完整看得到
