# layout-setup Specification

## Purpose
命令面板的 `aidea: Add to This Layout`：把分頁列按鈕、停靠面板與終端機連結的登記加進目前顯示的 layout，包含內建 layout 的複製、沒有地方放時的處理、重複執行的結果。逐條的行為與驗證狀態另見 `docs/spec.md` 的 LS 章。
## Requirements
### Requirement: 用命令把 aidea 加進目前的 layout

命令面板 SHALL 有一條 `aidea: Add to This Layout`。執行後，目前顯示的 layout SHALL 有 id 為 `aidea-toggle` 的按鈕區塊、id 為 `aidea-panel` 的停靠面板節點、id 為 `aidea-git-panel` 的底部 git 面板節點，而且根節點的 `link_handlers` SHALL 含有 `"aidea"`。節點的內容 SHALL 與 `RECIPE.md` 記載的相同。命令 SHALL NOT 移除既有節點，也 SHALL NOT 修改既有節點的 id 與內容；唯一的例外是把定位點包進新的 `row` 時，它的尺寸設定（`size`、`min`、`max`）搬到新的 `row`。底部 git 面板 SHALL 放在「從顯示目前分頁的區塊往上找到的第一個 `column`」裡、包含該區塊的那個子節點的正下方，SHALL NOT 為了放它而新增包裝節點。

#### Scenario: 個人 layout，有分頁列與工作區
- **WHEN** 目前的 layout 是使用者自己的，有 id 是 `tabs` 的區塊與顯示目前分頁的區塊，執行命令
- **THEN** 按鈕出現在分頁列區塊的右邊，面板節點加在工作區的右邊（預設隱藏），底部 git 面板節點加在工作區那一列的下方（預設隱藏），通知顯示已加入

#### Scenario: 加完之後按鈕與按鍵可用
- **WHEN** 命令執行成功後，點分頁列的 `aidea` 按鈕或按 ⌥⌘E
- **THEN** 停靠面板顯示或隱藏

#### Scenario: 加完之後 git 面板的按鍵可用
- **WHEN** 命令執行成功後，按 ⌥⌘G
- **THEN** 底部 git 面板顯示或隱藏，它橫跨終端機與右側停靠面板的下方

#### Scenario: 定位點的上一層是直向排列
- **WHEN** 分頁列區塊或工作區區塊的上一層是 `column`
- **THEN** 該區塊被一個新的 `row` 包起來，新節點放在它右邊，原區塊原本的尺寸設定移到新的 `row`；分頁列與按鈕之間沒有可以拖曳的邊界；底部 git 面板放在包住工作區的那個新 `row` 的正下方

### Requirement: 內建 layout 先複製再加

目前的 layout 不接受結構修改時（Herdr 內建的 layout），命令 SHALL 先把它複製成 `<名稱>-aidea`（名稱已存在時加上數字），在複製出來的 layout 上加入節點，並在成功的通知裡說明用的是複製出來的 layout（不論有沒有加到按鈕）。使用者自己的 layout 寫入失敗時 SHALL NOT 複製，SHALL 通知失敗。

#### Scenario: 在內建的 main 執行
- **WHEN** 目前的 layout 是 `main`，執行命令
- **THEN** 出現並切換到 `main-aidea`，它有按鈕與面板；`main` 沒有被改動

#### Scenario: 內建 layout 而且沒有分頁列
- **WHEN** 目前的 layout 是 `win98`，執行命令
- **THEN** 出現並切換到 `win98-aidea`，它有面板、沒有按鈕；通知同時說明沒有按鈕與用的是複製出來的 layout

### Requirement: 找不到位置時不亂插

某一項「沒有地方放」是指：按鈕與停靠面板找不到它的定位點、定位點的上一層是 `stack`，或定位點就是根節點；底部 git 面板則是從顯示目前分頁的區塊往上找不到任何 `column`。停靠面板沒有地方放時，命令 SHALL NOT 寫入任何東西，並 SHALL 用通知說明原因。停靠面板有地方放但按鈕或底部 git 面板沒有時，命令 SHALL 加入放得下的項目與連結登記，並 SHALL 在通知裡說明缺了哪一項（缺按鈕時說明可以用 ⌥⌘E）。命令 SHALL 在寫入後確認目前顯示的仍然是它要改的那個 layout（或它自己複製出來的那一份），而且這次要加的每一項都已經在裡面，才通知成功。使用者在命令執行期間切換到別的 layout 時，命令 SHALL 停止，SHALL NOT 對切過去的 layout 寫入或複製，並 SHALL 通知。

#### Scenario: 沒有分頁列區塊
- **WHEN** layout 有工作區但沒有 id 是 `tabs` 的區塊，執行命令
- **THEN** 面板節點加入，沒有按鈕，通知說明可以用 ⌥⌘E

#### Scenario: 沒有工作區
- **WHEN** layout 沒有顯示目前分頁的區塊，執行命令
- **THEN** layout 沒有任何變動，通知說明原因

#### Scenario: 執行期間切換了 layout
- **WHEN** 命令送出寫入之後、確認之前，使用者切換到另一個 layout
- **THEN** 切過去的 layout 沒有被寫入也沒有被複製，通知說明 layout 換了、沒有顯示成功

#### Scenario: 定位點在 stack 裡
- **WHEN** 工作區區塊的上一層是 `stack`，執行命令
- **THEN** layout 沒有任何變動（`stack` 的 `active` 也不變），通知說明沒有地方放

#### Scenario: 整個 layout 沒有直向排列
- **WHEN** 工作區區塊的上一層是 `row`，再往上到根節點都沒有 `column`，執行命令
- **THEN** 按鈕、停靠面板與連結登記照常加入，沒有底部 git 面板，通知說明沒有地方放 git 面板

### Requirement: 重複執行不重複加入

layout 已經有 `aidea-toggle`、`aidea-panel`、`aidea-git-panel` 或 `link_handlers` 裡的 `"aidea"` 時，命令 SHALL NOT 再加入已有的那一項，只補缺少的。沒有東西可以補時 SHALL NOT 寫入，並 SHALL 通知已經加過；仍然缺少而且沒有地方放的項目 SHALL 在通知裡說明。

#### Scenario: 已經加過
- **WHEN** 在已經有按鈕、停靠面板、底部 git 面板與連結登記的 layout 執行命令
- **THEN** layout 沒有變動，通知顯示已經加過

#### Scenario: 已經加過，但這個 layout 沒有地方放按鈕
- **WHEN** layout 已經有停靠面板、底部 git 面板與連結登記、沒有按鈕，也沒有 id 是 `tabs` 的區塊，執行命令
- **THEN** layout 沒有變動，通知說明已經加過、沒有按鈕、可以用 ⌥⌘E

#### Scenario: 只缺按鈕
- **WHEN** layout 有停靠面板節點、底部 git 面板節點與連結登記但沒有按鈕，執行命令
- **THEN** 只新增按鈕，面板節點維持原樣（含它目前的寬度與顯示狀態）

#### Scenario: 這個 change 之前就加過的 layout
- **WHEN** layout 有按鈕、停靠面板與連結登記但沒有底部 git 面板，執行命令
- **THEN** 只新增底部 git 面板節點，其他節點維持原樣，通知顯示已加入

