# layout-setup Specification

## Purpose
命令面板的 `aidea: Add to This Layout`：把分頁列按鈕、停靠面板與終端機連結的登記加進目前顯示的 layout，包含內建 layout 的複製、沒有地方放時的處理、重複執行的結果。逐條的行為與驗證狀態另見 `docs/spec.md` 的 LS 章。
## Requirements
### Requirement: 用命令把 aidea 加進目前的 layout

命令面板 SHALL 有一條 `aidea: Add to This Layout`。執行後，目前顯示的 layout SHALL 有 id 為 `aidea-toggle` 的按鈕區塊、id 為 `aidea-panel` 的停靠面板節點、id 為 `aidea-git-panel` 的底部 git 面板節點，而且根節點的 `link_handlers` SHALL 含有 `"aidea"`。節點的內容 SHALL 與 `RECIPE.md` 記載的相同。命令 SHALL NOT 移除既有節點，也 SHALL NOT 修改既有節點的 id 與內容；例外只有把既有節點包進命令新增的容器時，它的尺寸設定（`size`、`min`、`max`）搬到容器上。

底部 git 面板 SHALL 放在「從顯示目前分頁的區塊往上找到的第一個 `column`」（以下稱外層）裡、包含該區塊的那個子節點（以下稱持有者）的正下方。外層可以拖曳邊界時（沒有 `resizable: false`），git 面板 SHALL 直接放進外層，SHALL NOT 新增包裝節點。外層不能拖曳邊界時（`resizable: false`），命令 SHALL 把持有者與 git 面板包進一個新的、可以拖曳邊界的 `column`，放在持有者原本的位置；外層的 `resizable` 設定與外層其他子節點 SHALL NOT 改變。兩種情況下，git 面板顯示時，使用者 SHALL 能用滑鼠拖曳它的上緣調整高度。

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

#### Scenario: 放 git 面板的那一層不能拖曳
- **WHEN** layout 的結構是「分頁列、工作區那一列、狀態列」由上到下排在一個 `resizable: false` 的 `column` 裡（例如 `pixel-hq` 與 Herdr 預設的 `main`），執行命令
- **THEN** 工作區那一列與 git 面板被包進一個新的 `column`，位置在分頁列與狀態列之間；分頁列與狀態列的高度與原本相同，它們的邊界仍然不能拖曳

#### Scenario: 在標準型的 layout 上拖曳 git 面板的高度
- **WHEN** 在 `pixel-hq` 上執行命令成功後，按 ⌥⌘G 顯示 git 面板，用滑鼠拖曳它的上緣
- **THEN** git 面板的高度跟著改變，工作區的高度相應增減，高度不會小於或大於面板節點設定的最小與最大值

#### Scenario: 放 git 面板的那一層可以拖曳
- **WHEN** 顯示目前分頁的區塊往上第一個 `column` 沒有 `resizable: false`（例如 `terminals`），執行命令
- **THEN** git 面板直接放進那個 `column`，沒有為 git 面板新增包裝節點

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

layout 已經有 `aidea-git-panel` 時，如果它所在的 `column` 就是「從顯示目前分頁的區塊往上找到的第一個 `column`」、那個 `column` 不能拖曳邊界，而且緊接在它前面的子節點就是包含該區塊的那個子節點（也就是面板還在命令原本放的位置），命令 SHALL 把那個子節點與 git 面板包進一個新的、可以拖曳邊界的 `column`，放在那個子節點原本的位置，做法與新加入時相同。git 面板節點 SHALL 保留它目前的高度與顯示狀態。命令 SHALL 在寫入後確認 git 面板所在的 `column` 已經可以拖曳邊界，才通知成功。這次沒有新增其他項目時，通知 SHALL 說明 git 面板現在可以調整高度；同時新增了其他項目時，通知照新增項目的規則。仍然缺少而且沒有地方放的項目 SHALL 照樣在通知裡說明。上述條件有任何一項不成立時，命令 SHALL NOT 移動已經存在的 git 面板。

#### Scenario: 已經加過
- **WHEN** 在已經有按鈕、停靠面板、底部 git 面板與連結登記、而且 git 面板可以拖曳高度的 layout 執行命令
- **THEN** layout 沒有變動，通知顯示已經加過

#### Scenario: 已經加過，但這個 layout 沒有地方放按鈕
- **WHEN** layout 已經有停靠面板、底部 git 面板與連結登記、沒有按鈕，也沒有 id 是 `tabs` 的區塊，執行命令
- **THEN** 按鈕沒有被加入，通知說明沒有按鈕、可以用 ⌥⌘E

#### Scenario: 只缺按鈕
- **WHEN** layout 有停靠面板節點、底部 git 面板節點與連結登記但沒有按鈕，執行命令
- **THEN** 新增按鈕，面板節點維持原樣（含它目前的寬度與顯示狀態）

#### Scenario: 這個 change 之前就加過的 layout
- **WHEN** layout 有按鈕、停靠面板與連結登記但沒有底部 git 面板，執行命令
- **THEN** 只新增底部 git 面板節點（必要時連同包住它的容器），其他節點維持原樣，通知顯示已加入

#### Scenario: 舊版命令加的 git 面板不能拖曳
- **WHEN** layout 的 git 面板直接放在一個 `resizable: false` 的 `column` 裡，緊接在工作區那一列的後面，執行命令
- **THEN** 工作區那一列與 git 面板被包進一個新的 `column`，git 面板的高度與顯示狀態不變，其他節點不動，通知說明 git 面板現在可以調整高度

#### Scenario: 使用者搬過 git 面板
- **WHEN** layout 的 git 面板不在工作區那一列的正後面（例如被搬到側欄裡），執行命令
- **THEN** git 面板沒有被移動

#### Scenario: 使用者把 git 面板搬到更外層
- **WHEN** git 面板被搬到一個更外層的、不能拖曳邊界的 `column` 裡，緊接在包含分頁列、工作區與狀態列的整個區塊後面，執行命令
- **THEN** git 面板與那個區塊都沒有被移動

#### Scenario: 補上容器時仍然缺按鈕
- **WHEN** layout 的 git 面板不能拖曳、沒有按鈕，也沒有 id 是 `tabs` 的區塊，執行命令
- **THEN** git 面板被包進可拖曳的容器，通知說明 git 面板現在可以調整高度，並說明沒有按鈕、可以用 ⌥⌘E

### Requirement: 寫入不受版面深度影響，失敗一定通知

命令 SHALL 能把節點寫進巢狀很深的 layout，包含 Herdr 預設的 `main`（在 `main` 上是寫進它的複製品）。命令執行過程中的任何失敗 SHALL 以通知告訴使用者，並 SHALL 說明原因；命令 SHALL NOT 在沒有寫入的情況下無聲結束，也 SHALL NOT 在沒有確認寫入的情況下通知成功。

#### Scenario: 在 Herdr 預設的 main 執行
- **WHEN** 目前的 layout 是 `main`，執行命令
- **THEN** 出現並切換到 `main-aidea`，它有按鈕、停靠面板、底部 git 面板（連同可拖曳的容器）與連結登記，通知顯示已加入

#### Scenario: 寫入被拒絕
- **WHEN** Herdr 拒絕這次寫入
- **THEN** layout 沒有被改到一半，通知顯示失敗與原因

#### Scenario: 執行途中出現沒預期到的錯誤
- **WHEN** 命令執行途中出現例外
- **THEN** 通知顯示失敗與原因，命令不會無聲結束

