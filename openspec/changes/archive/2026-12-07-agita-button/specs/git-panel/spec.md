## MODIFIED Requirements

### Requirement: 底部 git 面板的顯示與隱藏

底部 git 面板對使用者的名稱是 agita：命令面板項目 SHALL 是 `agita: Toggle Git Panel`，面板標題 SHALL 顯示 `agita`。layout 有 id 為 `aidea-git-panel` 的節點時，按 ⌥⌘G、執行命令面板的 `agita: Toggle Git Panel`，或點分頁列的 agita 按鈕，SHALL 顯示或隱藏這個面板。面板隱藏時 SHALL NOT 執行任何 git 指令。

#### Scenario: 用按鍵打開
- **WHEN** layout 有 `aidea-git-panel` 而且它是隱藏的，按 ⌥⌘G
- **THEN** 面板出現在視窗底部，標題是 `agita`，顯示目前所在專案的分支與提交

#### Scenario: 用命令面板關閉
- **WHEN** 面板顯示中，執行 `agita: Toggle Git Panel`
- **THEN** 面板隱藏

#### Scenario: 在命令面板搜尋 agita
- **WHEN** 在命令面板輸入 `agita`
- **THEN** 清單裡有 `agita: Toggle Git Panel`

## ADDED Requirements

### Requirement: 分頁列的 agita 按鈕

`aidea` mod 以 `props.role` 為 `"git-toggle"` 開啟時 SHALL 只畫一顆按鈕，內容是 `mods/aidea/agita.svg` 圖示（16×16）加文字 `agita`。按鈕 SHALL 依目前 layout 中 `id` 為 `aidea-git-panel` 的節點是否顯示，呈現「開著」或「關著」兩種外觀，與 `aidea` 按鈕的兩種外觀相同。點按鈕 SHALL 與按 ⌥⌘G 有相同效果。layout 沒有 `aidea-git-panel` 時，按鈕 SHALL 以停用外觀顯示，點擊 SHALL NOT 有任何作用或錯誤。按鈕的圖示與文字 SHALL 完整顯示，不被所在的區塊切掉。

#### Scenario: 面板隱藏時點按鈕
- **WHEN** `aidea-git-panel` 節點是隱藏的，使用者點 agita 按鈕
- **THEN** agita 面板出現在視窗底部，按鈕變成選取外觀

#### Scenario: 面板顯示時點按鈕
- **WHEN** `aidea-git-panel` 節點是顯示的，使用者點 agita 按鈕
- **THEN** agita 面板隱藏，按鈕回到未選取外觀

#### Scenario: 用按鍵開關之後
- **WHEN** 使用者按 ⌥⌘G 顯示或隱藏 agita 面板
- **THEN** agita 按鈕的外觀跟著改變

#### Scenario: layout 沒有 git 面板節點
- **WHEN** 目前的 layout 裡沒有 `id` 為 `aidea-git-panel` 的節點
- **THEN** 按鈕以停用外觀顯示，點擊沒有任何作用，也不產生錯誤

#### Scenario: 按鈕的內容
- **WHEN** 分頁列顯示這顆按鈕
- **THEN** 按鈕上是 `agita.svg` 的圖示與文字 `agita`，兩者都完整看得到
