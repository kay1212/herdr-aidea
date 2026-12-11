## MODIFIED Requirements

### Requirement: 進行中的狀態

repo 停在 merge、cherry-pick、revert 或 rebase 的中途時，面板頂端 SHALL 顯示是哪一種操作、對象，以及還沒解決的衝突檔案；不論操作是在面板還是在終端機開始的，面板 SHALL 在輪詢時發現並顯示。進行中時 checkout、Checkout Revision、New Branch、cherry-pick、revert、merge、Update、Pull into Current、Push SHALL 停用。rebase 停在搬一個提交的步驟時 SHALL 提供 `Continue`、`Skip`、`Abort` 與衝突檔案的處理（見 `git-remote-sync`）；其他形式的 rebase（`git am` 式、停在或後面還排著要使用者編輯提交或訊息的步驟、停在失敗的指令、讀不出細節）SHALL 只顯示狀態，SHALL NOT 提供按鈕。

#### Scenario: 終端機裡 merge 有衝突
- **WHEN** 面板顯示中，使用者在終端機執行 `git merge feature` 而產生衝突
- **THEN** 幾秒內面板頂端出現 merge 進行中的提示與衝突檔案

#### Scenario: 進行中時打開右鍵選單
- **WHEN** repo 停在 cherry-pick 中途，右鍵一個分支
- **THEN** Checkout、New Branch、merge、Update 與 Push 項目是停用的

#### Scenario: rebase 進行中
- **WHEN** repo 的 rebase 停在一個有衝突的提交
- **THEN** 面板顯示 rebase 進行中與衝突檔案，有 `Continue`、`Skip`、`Abort`

#### Scenario: git am 式的 rebase
- **WHEN** repo 停在以 `--apply` 進行的 rebase 中途
- **THEN** 面板顯示 rebase 進行中，沒有按鈕，說明要在終端機收尾
