# git-panel Specification

## Purpose
視窗底部的 git 面板：顯示與隱藏、跟著目前所在的專案、分支樹、提交清單、提交詳情，以及在 `aidea` 編輯器的唯讀分頁顯示提交對檔案的 diff 與檔案在該提交當時的內容。逐條的行為與驗證狀態另見 `docs/spec.md` 的 GP 章。
## Requirements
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

### Requirement: 面板跟著目前所在的專案

面板 SHALL 顯示目前焦點所在的終端機的資料夾所屬的 git repo。焦點移到沒有資料夾的窗格（例如 mod 窗格）時 SHALL 維持原本的 repo。所在的資料夾不屬於任何 git repo 時，面板 SHALL 顯示說明文字與該資料夾，SHALL NOT 顯示分支與提交。

#### Scenario: 換到另一個專案的終端機
- **WHEN** 面板顯示中，焦點從專案甲的終端機移到專案乙的終端機
- **THEN** 面板改顯示專案乙的分支與提交

#### Scenario: 還沒有任何提交的 repo
- **WHEN** 焦點所在的資料夾剛執行過 `git init`，還沒有提交
- **THEN** 面板標題顯示分支名稱並註明還沒有提交，提交清單顯示 `No commits yet`，沒有錯誤訊息

#### Scenario: 不是 git repo
- **WHEN** 焦點所在的資料夾不在任何 git repo 裡
- **THEN** 面板顯示 `Not a git repository` 與該資料夾的路徑

#### Scenario: 在終端機裡切了分支
- **WHEN** 面板顯示中，使用者在終端機裡執行 `git switch` 換了分支
- **THEN** 面板在幾秒內標出新的目前分支

### Requirement: 分支樹

面板 SHALL 列出 repo 的本地分支與每個遠端的分支。分支名稱裡的 `/` SHALL 顯示成可以收合的資料夾。目前所在的分支 SHALL 有記號；有上游的本地分支 SHALL 顯示領先與落後的提交數。分支樹上方 SHALL 有搜尋框，輸入文字後只顯示名稱含有該文字（不分大小寫）的分支與它們的上層資料夾。

#### Scenario: 名稱有斜線的分支
- **WHEN** repo 有本地分支 `feature/a` 與 `feature/b`
- **THEN** `Local` 底下有一個 `feature` 資料夾，裡面是 `a` 與 `b`；點資料夾可以收合

#### Scenario: 搜尋
- **WHEN** 在搜尋框輸入 `plat`
- **THEN** 只顯示名稱含有 `plat`、`PLAT` 等的分支，收合的資料夾裡符合的分支也會顯示

#### Scenario: 分離 HEAD
- **WHEN** repo 目前不在任何分支上
- **THEN** 沒有分支帶「目前」的記號，面板標題顯示所在提交的短雜湊

### Requirement: 提交清單

選取分支樹的一個分支時，面板 SHALL 顯示該分支的提交，由新到舊，每列有提交訊息的第一行、指向該提交的分支與標籤、作者、日期。沒有選取時 SHALL 顯示 `HEAD` 的提交。清單 SHALL 分批載入，捲到接近已載入的尾端時載入下一批，直到沒有更多提交。提交清單 SHALL 可以多選：一般點擊 SHALL 只選那一列；按住 Cmd 點擊 SHALL 把那一列加入或移出選取；按住 Shift 點擊 SHALL 選取從上一次點擊的那一列到這一列之間的所有已載入的列（取代原本的選取）；按住 Cmd 與 Shift 點擊 SHALL 把這個範圍加進原本的選取。選取的列 SHALL 都以選取的底色標示。清單從頭重新載入後，不在清單裡的提交 SHALL 從選取中移除。

#### Scenario: 選取分支
- **WHEN** 點分支樹的 `origin/main`
- **THEN** 提交清單改顯示 `origin/main` 的提交，目前所在的分支不變

#### Scenario: 歷史很長
- **WHEN** 分支有幾千個提交，使用者一路往下捲
- **THEN** 清單持續載入更舊的提交，直到第一個提交

#### Scenario: 附註標籤
- **WHEN** 一個提交有用 `git tag -a` 建立的標籤，另一個提交有輕量標籤
- **THEN** 兩個標籤都顯示在各自的提交那一列

#### Scenario: 分支與標籤同名
- **WHEN** repo 同時有分支 `v1` 與標籤 `v1`，指向不同的提交，選取分支 `v1`
- **THEN** 提交清單顯示的是分支 `v1` 的提交

#### Scenario: 提交訊息有特殊字元
- **WHEN** 提交訊息含有 tab、引號或中文
- **THEN** 該列完整顯示訊息的第一行，其他欄位不受影響

#### Scenario: Cmd 點擊
- **WHEN** 點了 B，再按住 Cmd 點 D
- **THEN** B 與 D 都是選取的底色

#### Scenario: Cmd 點擊移出
- **WHEN** 選取了 B 與 D，按住 Cmd 再點 D
- **THEN** 只剩 B 是選取的

#### Scenario: Shift 點擊
- **WHEN** 點了 B，再按住 Shift 點 E
- **THEN** B、C、D、E 都是選取的

#### Scenario: 一般點擊取代多選
- **WHEN** 選取了 B、C、D，不按修飾鍵點 F
- **THEN** 只有 F 是選取的

#### Scenario: 操作之後
- **WHEN** 選取了 B 與 D，丟掉它們之後清單重新載入
- **THEN** 選取裡沒有已經不在清單的提交

### Requirement: 提交詳情與 diff

選取提交清單的一列時，面板 SHALL 顯示該提交的完整訊息、雜湊、作者、日期與變更的檔案清單（含新增與刪除的行數）。選取兩個以上的提交時，詳情欄 SHALL 顯示最後點擊的那個提交，並 SHALL 在上方說明選取了幾個提交；以 Cmd 點擊移出之後沒有任何選取時，詳情欄 SHALL 回到沒有選取的狀態。點檔案 SHALL 在 `aidea` 編輯器開一個唯讀的分頁顯示這個提交對該檔案的 diff；面板 SHALL 繼續顯示檔案清單，並標出被點的檔案。同一個提交的同一個檔案再點一次 SHALL 回到已經開著的那個分頁，SHALL NOT 另開一個。合併提交 SHALL 與它的第一個父提交比較。該檔案存在於工作目錄時，diff 分頁 SHALL 提供把它開成一般分頁的方法（`Open File`）；不存在時該方法 SHALL 不能執行，並 SHALL 說明原因。diff 分頁 SHALL 另外提供開啟該檔案在那個提交當時的完整內容的方法（`Open Repository Version`），開出來的是唯讀的分頁；該提交刪除了這個檔案時 SHALL 顯示刪除之前的內容，並標明是刪除之前的版本。diff 分頁 SHALL NOT 能被編輯或存檔，SHALL NOT 在重新啟動後自動還原。

#### Scenario: 看一個提交改了什麼
- **WHEN** 點提交清單的一列，再點檔案清單裡的一個檔案
- **THEN** `aidea` 編輯器開一個分頁，顯示該檔案在這個提交裡新增與刪除的行，新增與刪除用不同底色；面板的詳情欄仍然是檔案清單

#### Scenario: 多選時的詳情欄
- **WHEN** 點了 B，再按住 Cmd 點 D
- **THEN** 詳情欄顯示 D 的訊息與檔案，上方說明選取了 2 個提交；點 D 的檔案照常開 diff 分頁

#### Scenario: 二進位檔
- **WHEN** 提交改了一個二進位檔
- **THEN** 檔案清單裡它顯示為 `binary`，沒有行數

#### Scenario: 看那個提交當時的整個檔案
- **WHEN** 在 diff 分頁按 `Open Repository Version`
- **THEN** 編輯器另開一個唯讀分頁，顯示該檔案在那個提交當時的完整內容；工作目錄裡現在有沒有這個檔案都可以

#### Scenario: 工作目錄裡已經沒有這個檔案
- **WHEN** diff 分頁的檔案後來被搬走或刪除
- **THEN** `Open File` 不能按，滑鼠移上去說明檔案不在工作目錄；`Open Repository Version` 仍然可以用

#### Scenario: 該提交刪除了這個檔案
- **WHEN** 對一個刪除該檔案的提交按 `Open Repository Version`
- **THEN** 分頁顯示刪除之前的內容，並標明是刪除之前的版本

#### Scenario: 同一個檔案點兩次
- **WHEN** 點了一個檔案之後切到別的分頁，再點同一個提交的同一個檔案
- **THEN** 編輯器回到原本那個 diff 分頁，分頁數量不變

#### Scenario: 從 diff 打開檔案
- **WHEN** 在 diff 分頁按 `Open File`
- **THEN** 該檔案在 `aidea` 編輯器裡開成一般的分頁

### Requirement: 隱藏再顯示之後保持原樣

面板隱藏再顯示之後，選取的分支、選取的提交、提交清單的捲動位置與三欄的寬度 SHALL 與隱藏之前相同。切到另一個 repo 再切回來時，選取的分支與提交 SHALL 也保持。選取的分支已經不存在時 SHALL 退回顯示 `HEAD`。

#### Scenario: 關掉再打開
- **WHEN** 選了一個分支、捲到清單中間、選了一個提交，按 ⌥⌘G 隱藏再按一次顯示
- **THEN** 同一個分支與提交仍然選取，清單在同一個位置

#### Scenario: 拖過欄寬
- **WHEN** 把分支樹拖寬，重新啟動 Herdr
- **THEN** 分支樹維持拖過之後的寬度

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

