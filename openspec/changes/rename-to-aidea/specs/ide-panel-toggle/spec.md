## RENAMED Requirements

- FROM: `### Requirement: 分頁列的 ide 按鈕`
- TO: `### Requirement: 分頁列的 aidea 按鈕`

## MODIFIED Requirements

### Requirement: 分頁列的 aidea 按鈕
`aidea` mod 以 `props.role` 為 `"toggle"` 開啟時 SHALL 只畫一顆按鈕，內容是 `mods/aidea/open-aidea.svg` 圖示（16×16）加文字 `aidea`。按鈕 SHALL 依目前 layout 中 `id` 為 `aidea-panel` 的節點是否顯示，呈現「開著」或「關著」兩種外觀。按鈕的圖示與文字 SHALL 完整顯示，不被所在的區塊切掉。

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
- **THEN** 按鈕上是 `open-aidea.svg` 的圖示與文字 `aidea`，兩者都完整看得到

### Requirement: 停靠面板是完整的編輯器
`aidea` mod 以 `props.role` 為 `"dock"` 開啟時 SHALL 顯示與編輯窗格相同的編輯器：分頁列、麵包屑、指令列、專案樹、結果面板、狀態列，以及所有 `aidea.<指令>`。面板的工具列 SHALL 在最右邊多一顆 `×`。

#### Scenario: 點工具列的 ×
- **WHEN** 使用者點面板工具列最右邊的 `×`
- **THEN** 面板隱藏，分頁列的按鈕回到未選取外觀

#### Scenario: 沒有分頁時關閉
- **WHEN** 面板裡沒有任何開著的分頁，執行 `close` 指令
- **THEN** 面板隱藏

#### Scenario: 有分頁時關閉
- **WHEN** 面板裡有開著的分頁，執行 `close` 指令
- **THEN** 關閉目前分頁，面板維持顯示

### Requirement: 開檔要求優先送到面板
目前的 layout 有 `aidea-panel` 節點時，從搜尋彈窗或終端機連結發出的開檔要求 SHALL 送到面板：面板自動顯示，切到該要求的專案根目錄的工作區，開啟檔案並跳到指定的行列，鍵盤焦點落在編輯器上。此時 SHALL NOT 聚焦任何編輯窗格，也 SHALL NOT 開新分頁。目前的 layout 沒有 `aidea-panel` 節點時 SHALL 維持既有行為。

#### Scenario: 面板隱藏時從搜尋彈窗開檔
- **WHEN** layout 有面板節點且面板隱藏，使用者在搜尋彈窗選了一個結果
- **THEN** 面板顯示，檔案開在面板裡並跳到該結果的行

#### Scenario: 開的檔案屬於另一個專案
- **WHEN** 面板顯示專案 A，開檔要求的根目錄是專案 B
- **THEN** 面板切到專案 B 的工作區並開啟該檔，直到使用者換到別的空間或終端之前都留在專案 B

#### Scenario: 同時有同專案的編輯窗格
- **WHEN** layout 有面板節點，同時某個分頁裡有同一專案的編輯窗格，使用者從搜尋彈窗開檔
- **THEN** 檔案只開在面板，編輯窗格不開啟它

#### Scenario: layout 沒有面板節點
- **WHEN** 目前的 layout 沒有 `aidea-panel` 節點，使用者從搜尋彈窗開檔
- **THEN** 檔案開在該專案登記的編輯窗格；沒有登記的窗格就開一個新分頁

### Requirement: 編輯窗格的行為不變
沒有 `role` 的編輯窗格 SHALL 維持這個變更之前的全部行為：一個窗格固定一個專案根目錄、登記在 `aidea.panes`、`close` 在沒有分頁時不動作。

#### Scenario: 用分割開編輯窗格
- **WHEN** 使用者按 ⇧⌘E 分割出編輯窗格
- **THEN** 編輯窗格照舊出現，專案樹、檔案結構等指令照舊運作，工具列沒有 `×`

#### Scenario: 切換空間
- **WHEN** 某個分頁裡有編輯窗格，使用者切到另一個專案的空間再切回來
- **THEN** 該編輯窗格的專案根目錄與分頁都沒有改變

### Requirement: 加進 layout 的方式
把按鈕與面板放進某個 layout SHALL 以在該 layout 檔中加入兩個節點完成：分頁列裡一個 `mod` 為 `aidea`、`props.role` 為 `"toggle"` 的區塊，以及內容區裡一個 `id` 為 `aidea-panel`、預設隱藏、內含 `mod` 為 `aidea`、`props.role` 為 `"dock"` 區塊的欄。`RECIPE.md` SHALL 載明這兩個節點。安裝腳本 SHALL NOT 讀寫 layout 檔。

#### Scenario: 加進 herdr-skillshare 之後
- **WHEN** 兩個節點加進 `herdr-skillshare` 且面板尚未顯示過
- **THEN** 分頁列右側在 skillshare 按鈕左邊多一顆 `aidea` 按鈕，其餘畫面不變

#### Scenario: 與 skillshare 面板同時顯示
- **WHEN** aidea 面板與 skillshare 面板都顯示
- **THEN** 內容區由左到右是終端、aidea 面板、skillshare 面板，三者並排

#### Scenario: 執行安裝腳本
- **WHEN** 執行 `scripts/install.sh`
- **THEN** Herdr 的 `layouts/` 目錄下沒有任何檔案被讀取或修改

### Requirement: 切換面板的全域鍵
本 repo 的 `keys.json` SHALL 在 `global` 區段把 ⌥⌘E（`cmd-alt-e`）綁到 `layout.toggle`、目標是 `id` 為 `aidea-panel` 的節點。目前的 layout 有這個節點時，效果 SHALL 與點分頁列按鈕相同。沒有這個節點時 SHALL NOT 改變 layout 或開啟任何窗格；Herdr 是否顯示找不到節點的通知不在這條需求的承諾之內。⇧⌘E SHALL 維持在目前窗格右邊分割出編輯窗格。

#### Scenario: 面板隱藏時按 ⌥⌘E
- **WHEN** 目前的 layout 有 `aidea-panel` 節點而且是隱藏的，使用者按 ⌥⌘E
- **THEN** 編輯器面板顯示在內容區右側，分頁列按鈕變成選取外觀

#### Scenario: 面板顯示時按 ⌥⌘E
- **WHEN** `aidea-panel` 節點是顯示的，使用者按 ⌥⌘E
- **THEN** 編輯器面板隱藏，分頁列按鈕回到未選取外觀

#### Scenario: 焦點在終端機或編輯器
- **WHEN** 鍵盤焦點在終端機、編輯窗格或停靠面板裡，使用者按 ⌥⌘E
- **THEN** 面板照樣切換顯示與隱藏

#### Scenario: layout 沒有面板節點時按 ⌥⌘E
- **WHEN** 目前的 layout 裡沒有 `id` 為 `aidea-panel` 的節點，使用者按 ⌥⌘E
- **THEN** 面板不出現，layout 不變，不開任何窗格

#### Scenario: ⇧⌘E 不變
- **WHEN** 使用者按 ⇧⌘E
- **THEN** 目前窗格右邊分割出一個編輯窗格，停靠面板的顯示狀態不變
