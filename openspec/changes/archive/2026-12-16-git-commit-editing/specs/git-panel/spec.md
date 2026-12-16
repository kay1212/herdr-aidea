## MODIFIED Requirements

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
