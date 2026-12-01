## 1. 先確認 Herdr 的行為

- [x] 1.1 問過 Kay 後，在真正的 Herdr 做一次小實驗：放一個丟棄用的小 mod（不進 repo）到 layout 的臨時節點，記錄鍵盤焦點在它身上時 `focused()` 與 `spaces()` 的回傳值；做完移除該 mod 與臨時節點，layout 檔還原成實驗前的內容
- [x] 1.2 確認 `layout()` 節點的隱藏欄位名稱與 `layout.toggle`、`layout.show`、`layout.hide` 對欄節點的效果
- [x] 1.3 把 1.1、1.2 的結果寫進 `design.md` 的 Context；結果若與 D4 的假設不同，先調整設計並告知 Kay 再往下

## 2. 可單獨測試的邏輯（`mods/ide/dock.js`，不匯入 Herdr 模組）

- [x] 2.1 建立 `tests/dock.test.mjs`，用 `node --test` 執行；在 `AGENTS.md` 的測試一節加上這個指令
- [x] 2.2 先寫失敗的測試再實作：在 layout 樹中依 `id` 找節點、判斷節點是否顯示（含找不到節點）
- [x] 2.3 先寫失敗的測試再實作：由空間、焦點窗格目錄、焦點目錄、空間資料夾算出情境鍵，以及判斷情境是否改變
- [x] 2.4 先寫失敗的測試再實作：工作區表的取得或建立、最近使用順序、超過 8 個時挑選要釋放的對象（略過含未存修改的；全部都有未存修改時不釋放）
- [x] 2.5 先寫失敗的測試再實作：開檔要求的分派（`target` 為 `dock` 或 `pane`、根目錄是否相符、是否超過 20 秒、是否已處理過）

## 3. 重構：把單一專案的狀態抽成工作區（行為不變）

- [x] 3.1 在 `mods/ide/editor.js` 把分頁、目前分頁、跳轉歷史、專案樹、指令列、結果面板、游標、訊息以外的專案狀態移進工作區物件，`EditorView` 以存取子轉接到目前的工作區
- [x] 3.2 `storeKey`、`persist`、`restore`、`abs`、`rel` 改為以目前工作區的根目錄運作
- [x] 3.3 問過 Kay 後安裝；用 `herdr-app do pane.split` 開以本 repo 為根目錄的編輯窗格，確認 `ide.tree`、`herdr-app status` 無錯誤，截圖存到 repo 外；測完關閉測試窗格並還回焦點
- [x] 3.4 單獨提交這一步

## 4. 按鈕

- [x] 4.1 提交 Kay 放好的 `mods/ide/open-ide.svg`
- [x] 4.2 新增 `mods/ide/toggle.js`：圖示加文字 `ide`，外觀依 design D2；讀 `layout()` 判斷開關，點擊執行 `layout.toggle { id: "ide-panel" }`；找不到節點時顯示停用外觀且不動作
- [x] 4.3 `mods/ide/main.js` 依 `props().role` 加上 `toggle` 與 `dock` 兩個分支

## 5. 停靠面板

- [x] 5.1 `EditorView` 接受面板模式：建立工作區表，不執行 `claim()`，不登記 `ide.panes`
- [x] 5.2 在現有 400ms 計時器中追蹤情境：面板隱藏時跳過；情境改變時解析 git 根目錄（依目錄快取）並切換工作區；取不到目錄時顯示空白頁
- [x] 5.3 切換工作區時保留切走的工作區；超過上限時依 2.4 釋放，釋放時放掉其中每個分頁的編輯器狀態
- [x] 5.4 面板隱藏時跳過磁碟檢查；由隱藏轉為顯示時立刻對一次情境
- [x] 5.5 面板模式的工具列最右邊加 `×`，執行 `layout.hide { id: "ide-panel" }`
- [x] 5.6 面板模式下 `close` 在沒有分頁時隱藏面板；窗格模式維持不動作

## 6. 開檔要求的去向

- [x] 6.1 `mods/ide/lib.js` 的 `openFile`：layout 有 `ide-panel` 節點時要求帶 `target: "dock"` 並執行 `layout.show`，不聚焦窗格也不開新分頁；否則帶 `target: "pane"` 走既有流程
- [x] 6.2 面板只處理 `target: "dock"` 的要求：切到要求的根目錄的工作區、開檔、跳到行列、聚焦編輯器
- [x] 6.3 窗格只處理 `target: "pane"` 的要求

## 7. 安裝與 layout

- [x] 7.1 `bash tests/install.test.sh` 與 `node --test tests/dock.test.mjs` 全部通過
- [x] 7.2 問過 Kay 後執行 `scripts/install.sh`（這次一併帶上先前已提交的關閉分頁警告修正）；`herdr-app check` 五個 mod 通過，`herdr-app status` 無錯誤
- [x] 7.3 備份 `~/.config/herdr-app/layouts/herdr-skillshare.json` 到 repo 外，加入 design D7 的兩個節點與根節點的 `link_handlers`，不動既有節點
- [x] 7.4 在 `~/.config/herdr-app/AGENTS.local.md` 記錄 `herdr-skillshare` 已加上 ide 的節點

## 8. 驗證

- [x] 8.1 用指令加截圖驗證：按鈕出現在 skillshare 按鈕左邊；`herdr-app do layout.toggle '{"id":"ide-panel"}'` 顯示與隱藏面板，按鈕外觀跟著變；兩個面板可並排；`herdr-app status` 無錯誤。截圖存到 repo 外，測完把面板恢復成隱藏並還回焦點
- [x] 8.2 用指令加截圖驗證：面板顯示時，狀態列的專案路徑是焦點終端所在的專案
- [ ] 8.3 整理一份請 Kay 手動試的清單並交給 Kay：點按鈕、點 `×`、在面板裡打字後隱藏再顯示、切換空間後分頁是否保留、從搜尋彈窗開檔、cmd-click 終端機連結、面板內的快捷鍵、沒有分頁時按 ⌘W、關閉分頁警告的 4 秒行為
- [ ] 8.4 依 Kay 回報的結果修正問題

## 9. 文件

- [x] 9.1 `docs/spec.md`：新增停靠面板與按鈕的條目（自動驗證過的標已驗證，其餘標未驗證，Kay 試過後再改）；修改 `SC`（開啟方式）與 `PN`（開檔要求的去向）的相關條目；`herdr-skillshare` 補上 `link_handlers` 後更新 KI-01；更新 KI-05 的適用範圍
- [x] 9.2 `RECIPE.md`：加入三種 `props` 的說明、要加進 layout 的兩個節點、圖示
- [x] 9.3 `docs/internals.md`：工作區、情境追蹤、`dock.js`、開檔要求的 `target`
- [x] 9.4 `AGENTS.md`：新測試指令、改 layout 屬於手動編輯且要先備份
- [ ] 9.5 確認 repo 內沒有工作專案的名稱、路徑或截圖
