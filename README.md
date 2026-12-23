# herdr-aidea

給 [Herdr](https://herdr.dev) 桌面版用的 mod：一個 JetBrains 風格的程式編輯器（aidea），加上一個底部的 git 面板（agita）。它們住在 Herdr 的視窗裡，就在終端機與 agent 旁邊，用來讀程式、做小修改、處理分支與提交，不是要取代完整的 IDE。

行為、用詞與預設值盡量對齊 JetBrains 的 IDE。

## 有什麼

**aidea（編輯器）**

- 檔案以分頁開啟，Darcula 配色的語法上色，麵包屑顯示目前所在的類別與方法。
- 專案樹：建立、改名、搬移、複製、丟進垃圾桶；終端機或別的程式改了檔案會自動跟上。
- 搜尋彈窗：找檔案、找符號、全文搜尋、最近開過的檔案，附預覽。
- 跳到定義、找引用（鍵盤，或按住 cmd 用滑鼠點）、檔案結構、補全。
- 檔案內尋找與取代、跳到行、註解、複製行、上下移動行。
- 可以開成分頁、分割窗格，或固定在右側的停靠面板。
- 在終端機點檔案路徑會在編輯器打開。

**agita（git 面板）**

- 分支樹、提交清單、提交詳情與每個檔案的 diff。
- 切換分支、從分支或提交建立新分支、`Fetch`；有未提交的修改時提供 Smart Checkout；被修改擋住時也可以 `Force Checkout`（丟掉修改，但先留一份備份）。
- 提交清單可以多選（cmd 點加入或移出、shift 點選範圍）。提交的右鍵選單有 `Reset Current Branch to Here…`（`Soft`、`Mixed`、`Hard`、`Keep` 四種模式的 `Git Reset` 視窗）、`Edit Commit Message…`（改一個提交的訊息）、`Squash Commits…`（把相鄰的幾個提交併成一個）與 `Drop Commit`／`Drop Commits`（丟掉一個或好幾個提交），完成後可以 `Undo`（丟提交只在一次乾淨完成時才有 `Undo`，結果無法確定或修改還在備份裡等著處理時沒有）。改訊息與壓縮不碰工作目錄與索引，有未提交的修改也能做；訊息在獨立的視窗裡編輯（`Cmd+Enter` 確定、`Esc` 取消），失敗時打好的訊息會留成草稿，訊息區的 `Reopen Message…` 可以重新打開（草稿只在記憶體，面板重新載入就沒有了）。已經推到遠端 `main` 或 `master` 的提交不能改。`Hard` 重設與 `Force Checkout` 丟掉的修改留在 `refs/aidea/discarded/`，面板頂端有 `Restore Changes` 與 `Delete Backup`；目標會覆蓋未追蹤的檔案時直接拒絕。
- 刪除與改名本地分支：`Delete` 直接刪掉已經合併的分支；有還沒合併的提交時先列出會丟掉的提交，確認後才刪；刪除後可以 `Restore`（連上游設定一起建回）。`Rename…` 開一個改名視窗，打字時自動整理名稱、顯示錯誤，有上游時可以勾選取消上游。
- 遠端分支 `Checkout` 時，同名的本地分支有遠端沒有的提交，會問 `Rebase onto Remote`、`Drop Local Commits` 或 `Cancel`。
- cherry-pick、revert、merge，以及進行到一半時的 `Continue`、`Skip`、`Abort`。
- 衝突檔案可以整個選一邊，或打開三欄的合併視窗逐塊處理。
- `Update`、`Pull into Current`（merge 或 rebase）、rebase 進行中的處理。
- 推送視窗：先看要推的提交再推；`Force Push` 用 `--force-with-lease`，`main` 與 `master` 上停用；被遠端拒絕時可以先合併或 rebase。

完整的行為逐條列在 [`docs/spec.md`](docs/spec.md)，每條標明有沒有在實機上驗證過；已知的問題與限制在同一份文件的 KI 章。

## 需要什麼

- macOS 15 以上（刪除用的是系統內建的 `/usr/bin/trash`）。
- Herdr 桌面版。
- `git` 2.31 以上。
- `jq`（安裝腳本要用）。
- 建議安裝 [`ripgrep`](https://github.com/BurntSushi/ripgrep)（`rg`）：檔案清單與全文搜尋靠它，沒有的話全文搜尋沒有結果。
- 選用：`codegraph` 與專案裡的 `.codegraph/` 索引。有的話符號搜尋、跳到定義、找引用比較準；沒有時改用 `rg` 猜宣告的位置。

## 安裝

```sh
git clone https://github.com/kay1212/herdr-aidea.git
cd herdr-aidea
scripts/install.sh --dry-run   # 先看會寫入哪些檔案
scripts/install.sh             # 安裝並檢查
```

安裝腳本把 `mods/` 底下的 mod 與 `keys.json` 裡的快捷鍵寫進 Herdr 的設定資料夾（`~/.config/herdr-app`，可以用環境變數 `HERDR_APP_HOME` 指到別處），再跑 `herdr-app check` 確認載入得了。Herdr 開著的時候會自動套用，不需要重新啟動。

Herdr 那邊的檔案或快捷鍵如果被手動改過，腳本會停下來（結束碼 2），什麼都不寫。先看改了什麼，要蓋掉再加 `--force`。

注意：安裝會讓開著的 aidea 編輯器重新載入，還沒存檔的內容會消失。

### 把按鈕與面板加進 layout

安裝之後，搜尋彈窗與「在旁邊開編輯器」馬上可以用。分頁列上的 `aidea`、`agita` 按鈕，以及右側的停靠面板與底部的 git 面板，要加進你用的 layout 才會出現：

1. 在 Herdr 打開命令面板。
2. 執行 `aidea: Add to This Layout`。

它只新增節點，不動 layout 原有的東西。Herdr 內建的 layout（`main`、`terminals`、`win98`）不能直接改，所以會先複製一份再加。想自己動手改 layout 檔的話，節點的內容在 [`RECIPE.md`](RECIPE.md)。

### 更新與移除

更新：`git pull` 之後再跑一次 `scripts/install.sh`。

移除：刪掉 `~/.config/herdr-app/mods/` 底下 `aidea` 開頭的資料夾，拿掉 `keys.json` 裡這個 mod 的按鍵（`mod:aidea` 區段與 `global` 裡 `aidea` 開頭的那幾條），再把 layout 裡 id 是 `aidea` 開頭的節點刪掉。

## 怎麼用

### 全域快捷鍵

| 按鍵 | 作用 |
| --- | --- |
| `cmd-shift-o` | 找檔案 |
| `cmd-o` | 找符號 |
| `cmd-shift-f` | 全文搜尋 |
| `cmd-e` | 最近開過的檔案 |
| `cmd-shift-e` | 在右邊分割出一個編輯窗格 |
| `cmd-alt-e` | 開關右側的編輯器面板 |
| `cmd-alt-g` | 開關底部的 git 面板 |

專案是「目前焦點所在的終端機」的 git 根目錄，所以在哪個專案的終端機按，開的就是哪個專案。

### 編輯器裡

| 按鍵 | 作用 |
| --- | --- |
| `cmd-s` / `cmd-w` | 存檔 / 關閉分頁 |
| `cmd-f` / `cmd-r` | 尋找 / 取代 |
| `cmd-g` / `cmd-shift-g` | 下一個 / 上一個符合處 |
| `cmd-l` | 跳到行 |
| `cmd-f12` | 檔案結構 |
| `cmd-b` | 跳到定義（也可以按住 cmd 點名稱） |
| `cmd-shift-b`、`alt-f7`、`shift-f12` | 找引用（也可以按住 shift-cmd 點名稱） |
| `cmd-[` / `cmd-]` | 回上一個位置 / 往前 |
| `cmd-/` | 註解 |
| `cmd-d` / `cmd-backspace` | 複製這一行 / 刪除這一行 |
| `alt-shift-up` / `alt-shift-down` | 這一行往上 / 往下移 |
| `cmd-shift-[` / `cmd-shift-]` | 上一個 / 下一個分頁 |
| `cmd-1` | 開關專案樹 |
| `ctrl-space` | 補全 |
| `cmd-shift-c` | 複製檔案路徑 |

快捷鍵都在根目錄的 [`keys.json`](keys.json)，改了之後重新安裝即可。

### git 面板

用 `cmd-alt-g` 或分頁列的 `agita` 按鈕打開。左邊是分支樹，中間是提交清單，右邊是選到的提交的詳情。

- 點分支：提交清單換成那個分支的。
- 在分支上按右鍵：切換、建立新分支、合併、`Update`、`Push…`、`Rename…`、`Delete`（目前分支沒有 `Delete`）；遠端分支另有 `Pull into Current`。
- 點提交：選取它；按住 cmd 點是加入或移出選取，按住 shift 點是選取一個範圍。選了幾個，詳情欄上方就說幾個，詳情與 diff 顯示最後點的那個。
- 在提交上按右鍵（對整個選取）：重設目前分支到那裡、切到那個提交、從它建立分支、cherry-pick、revert（這五項只能對一個提交）、改提交訊息（選一個時）、丟掉提交、壓縮提交（選兩個以上時，要在目前分支上相鄰）。
- 點提交詳情裡的檔案：在編輯器打開那個檔案的 diff。
- 操作停在衝突時，面板頂端會出現提示列，列出衝突的檔案與 `Continue`、`Abort` 等按鈕。

會連到遠端的只有 `Fetch`、`Update`、`Pull into Current`、`Push` 與 `Force Push`，而且只在你按下去的時候。面板沒有終端機可以回答問題，所以需要輸入密碼或 passphrase 的遠端要先用 SSH agent 或系統鑰匙圈處理好。

## 開發

```sh
node --test tests/*.test.mjs   # 邏輯與 git 流程的測試，約 13 分鐘
bash tests/install.test.sh     # 安裝腳本的測試
```

測試都在暫存目錄進行，不碰這個 repo，也不碰真正的 Herdr。

- [`AGENTS.md`](AGENTS.md)：維護規則，改動前先讀。
- [`docs/spec.md`](docs/spec.md)：行為規格。
- [`docs/internals.md`](docs/internals.md)：內部結構與踩過的坑。
- [`openspec/`](openspec/)：每一批功能變更的提案、設計與規格。

## 授權

[MIT](LICENSE)。
