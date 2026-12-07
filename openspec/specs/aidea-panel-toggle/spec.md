# aidea-panel-toggle Specification

## Purpose
編輯器的停靠面板形式：分頁列的 `aidea` 按鈕與切換面板的全域鍵、停靠在 layout 右側並跟著目前專案切換的編輯器面板、開檔要求優先送到面板，以及把它們加進 layout 的方式。逐條的行為與驗證狀態另見 `docs/spec.md` 的 DK 章。
## Requirements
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

### Requirement: 隱藏不丟失編輯狀態
面板隱藏期間 SHALL 保留所有工作區的分頁、目前分頁、游標位置與未存檔的修改。面板隱藏期間 SHALL NOT 追蹤專案情境，也 SHALL NOT 檢查磁碟變動。

#### Scenario: 隱藏後再顯示
- **WHEN** 面板裡有一個含未存修改的分頁，使用者隱藏面板後再顯示
- **THEN** 同樣的分頁仍然開著，未存的修改與游標位置都在

#### Scenario: 隱藏期間換了專案
- **WHEN** 面板隱藏期間使用者切到另一個專案的空間，然後顯示面板
- **THEN** 面板顯示的是目前那個專案的工作區

### Requirement: 面板跟著目前的專案
面板的專案根目錄 SHALL 由「情境」決定：焦點終端的工作目錄；焦點不在終端上時，空間沒有換就維持原本的專案，空間換了或面板還沒有專案才用目前空間的資料夾。取該目錄所在的 git 根目錄，不在 git 專案內則用該目錄本身。面板 SHALL 只在情境（目前空間加上述目錄）改變時切換工作區。

#### Scenario: 切到另一個專案的空間
- **WHEN** 面板顯示專案 A，使用者切到工作目錄在專案 B 的空間
- **THEN** 面板換成專案 B 的工作區，狀態列顯示專案 B 的路徑

#### Scenario: 切回原本的專案
- **WHEN** 使用者從專案 B 切回專案 A 的空間
- **THEN** 面板回到專案 A 的工作區，先前開著的分頁、未存的修改都在

#### Scenario: 焦點留在面板上
- **WHEN** 使用者在面板的編輯器裡打字，沒有切換空間或終端
- **THEN** 面板不切換工作區

#### Scenario: 焦點移到編輯窗格
- **WHEN** 面板顯示專案 A，使用者把焦點移到同一個空間裡的某個編輯窗格（沒有工作目錄）
- **THEN** 面板維持在專案 A

#### Scenario: 取不到任何目錄
- **WHEN** 情境裡沒有任何可用的目錄
- **THEN** 面板顯示 `No project folder` 的空白頁

### Requirement: 工作區的數量上限
面板 SHALL 最多保留 8 個工作區。需要第 9 個時 SHALL 釋放最久沒有使用、且沒有未存修改的工作區；含未存修改的工作區 SHALL NOT 被釋放。被釋放的工作區再次需要時 SHALL 依儲存的分頁清單重新開檔。

#### Scenario: 超過上限
- **WHEN** 面板已有 8 個都沒有未存修改的工作區，使用者切到第 9 個專案
- **THEN** 最久沒用的那個工作區被釋放，面板顯示第 9 個專案

#### Scenario: 最久沒用的工作區有未存修改
- **WHEN** 最久沒用的工作區含未存修改，而需要釋放一個
- **THEN** 改釋放次久沒用且沒有未存修改的工作區，含未存修改的那個保留

#### Scenario: 切回被釋放的工作區
- **WHEN** 使用者切回一個已被釋放的專案
- **THEN** 該專案上次開著的分頁重新開啟（最多 12 個）

### Requirement: 開檔要求優先送到面板
目前的 layout 有 `aidea-panel` 節點時，從搜尋彈窗或終端機連結發出的開檔要求 SHALL 送到面板：面板自動顯示，開啟檔案並跳到指定的行列，鍵盤焦點落在編輯器上。此時 SHALL NOT 聚焦任何編輯窗格，也 SHALL NOT 開新分頁。

面板開檔用的工作區 SHALL 由要求的來源決定：終端機連結是點連結的那個終端機的工作目錄，搜尋彈窗是它搜尋的專案；取該目錄所在的 git 根目錄，不在 git 專案內則用該目錄本身。來源取不到目錄時 SHALL 用面板目前的工作區；面板也沒有專案時才用檔案所屬的專案。檔案本身屬於哪個專案 SHALL NOT 影響面板的工作區。

目前的 layout 沒有 `aidea-panel` 節點時 SHALL 維持既有行為。

#### Scenario: 面板隱藏時從搜尋彈窗開檔
- **WHEN** layout 有面板節點且面板隱藏，使用者在搜尋彈窗選了一個結果
- **THEN** 面板顯示，檔案開在面板裡並跳到該結果的行

#### Scenario: 連結指向不在任何 git 專案內的檔案
- **WHEN** 面板顯示專案 A，使用者在工作目錄位於專案 A 的終端機點了 `/tmp/review.md` 的連結
- **THEN** 面板留在專案 A 的工作區，`/tmp/review.md` 開成一個分頁，專案樹仍是專案 A

#### Scenario: 連結指向另一個專案的檔案
- **WHEN** 面板顯示專案 A，使用者在工作目錄位於專案 A 的終端機點了專案 B 裡某個檔案的連結
- **THEN** 檔案開在專案 A 的工作區，專案樹仍是專案 A

#### Scenario: 面板隱藏期間換了終端機
- **WHEN** 面板上次顯示的是專案 A，隱藏期間使用者在工作目錄位於專案 B 的終端機點了連結
- **THEN** 面板顯示專案 B 的工作區並在其中開啟該檔

#### Scenario: 開檔之後面板不被拉回
- **WHEN** 焦點在專案 A 的終端機，使用者點了專案 B 的終端機裡的連結，而焦點沒有移過去
- **THEN** 檔案開在專案 B 的工作區，之後焦點沒有再換之前面板都留在專案 B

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

### Requirement: 專案外的檔案
面板的工作區 SHALL 能開啟不在其專案根目錄底下的檔案，開啟後專案樹 SHALL NOT 改變。這樣的分頁，麵包屑 SHALL 從 `/` 開始顯示完整路徑。專案外的檔案 SHALL 記進目前專案的最近檔案清單；清單 SHALL 顯示它的完整路徑，預覽 SHALL 顯示它的內容，選它 SHALL 開啟同一個檔案。

#### Scenario: 麵包屑
- **WHEN** 專案 A 的工作區開著 `/tmp/review.md`
- **THEN** 麵包屑顯示 `/tmp › review.md`，開頭沒有空的段落

#### Scenario: 從最近檔案清單再開
- **WHEN** 使用者在專案 A 開過 `/tmp/review.md` 並關掉分頁，之後在最近檔案清單選它
- **THEN** 清單顯示 `review.md` 與資料夾 `/tmp`，預覽區顯示它的內容；選它之後 `/tmp/review.md` 重新開啟

