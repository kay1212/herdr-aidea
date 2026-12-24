# 維護規則

這個 repo 是 Herdr 內自製程式編輯器 mod 的本體。Herdr 載入的是安裝到它 home 的那一份副本。

動手前先讀：

- `~/.config/herdr-app/AGENTS.md`：Herdr 的 mod 規則。
- `docs/spec.md`：目前的行為規格，每條標明已驗證或未驗證。
- `docs/internals.md`：內部結構、踩過的坑、要調整時改哪裡。

## 改這裡，不要改 Herdr 那邊

不要直接改 `~/.config/herdr-app/mods/aidea*` 或 Herdr `keys.json` 裡編輯器的鍵。在這裡改，再安裝：

```sh
scripts/install.sh            # 安裝並檢查
scripts/install.sh --dry-run  # 只印出會做什麼
scripts/install.sh --force    # 蓋掉 Herdr 那邊被改過的檔案與按鍵
scripts/install.sh --no-check # 略過 herdr-app check 與 status
```

目標是 `${HERDR_APP_HOME:-~/.config/herdr-app}`。只安裝 git 追蹤的檔案，所以新檔案要先 `git add`。

安裝腳本也會清掉不再安裝的東西：

- 上次安裝寫過、這次 repo 已經沒有的檔案，Herdr 那邊沒改過就刪掉。
- 上次裝過、repo 已經沒有任何檔案的 mod 資料夾：扣掉要刪的檔案後只剩 `gpui-kit.d.ts`、`jsconfig.json`、`.DS_Store` 就整個移除（清單印 `rmdir`）；還有別的東西就保留（清單印 `keep`）。
- `keys.json` 裡除了 `global` 以外的區段都整段由本 repo 管理。上次裝過、repo 已經沒有的區段，Herdr 那邊沒改過就移除，改過則是結束碼 2。

| 結束碼 | 意思 |
| --- | --- |
| 0 | 成功，或沒有東西要寫 |
| 1 | 用法或環境錯誤：找不到 Herdr home、`HERDR_APP_HOME` 是空字串、缺 `jq`、`keys.json` 不是合法 JSON、git 追蹤的檔案不在工作目錄。複製途中失敗（例如目標唯讀）也是 1，這時可能已寫入部分檔案，排除原因後重跑即可 |
| 2 | Herdr 那邊的檔案或按鍵被改過，什麼都沒寫 |
| 3 | 已寫入，但 `herdr-app check` 或 `herdr-app status` 回報錯誤 |

遇到結束碼 2：先看 Herdr 那邊改了什麼，把要留的改動搬回這裡，再決定要不要 `--force`。不要直接加 `--force`。

**安裝會讓開著的編輯器重載，未存檔的內容會消失。有寫入的安裝之前先問 Kay。** 先跑 `--dry-run` 就知道會不會寫入。

## 測試

安裝腳本：

```sh
bash tests/install.test.sh
```

全部在暫存目錄進行，不碰真正的 Herdr。

停靠面板的判斷邏輯（`mods/aidea/dock.js`）、檔案內尋找的邏輯（`mods/aidea/find.js`）、點擊跳轉的判斷（`mods/aidea/click.js`）、猜宣告位置的搜尋樣式（`mods/aidea/decl.js`）、把按鈕與面板加進 layout 的判斷（`mods/aidea/setup.js`）、專案樹右鍵選單的判斷（`mods/aidea/tree.js`）、檔案操作（`mods/aidea/fsops.js`，測試對暫存資料夾的真實檔案執行）、agita 的純邏輯（`mods/aidea/git.js`：組參數、解析輸出、分支樹、切換計畫，沒有任何 import）、agita 會改動 repo 的流程（`mods/aidea/gitflow.js`：切換、Smart Checkout、Keep Changes、Roll Back、cherry-pick、revert、merge、rebase、取回遠端分支（`fetchBranch`）、重設（`resetTo`）、`Force Checkout`（`forceCheckout`）、被丟掉的修改的放回與刪除、丟提交的檢查與 `Undo`（`dropChecks`、`undoDrop`）、改提交訊息與壓縮（`rewordCommit`、`squashCommits`）和它們的 `Undo`（`undoRewrite`）、本地分支的刪除（`deleteBranch`、`forceDeleteBranch`）、復原（`restoreBranch`）與改名（`renameBranch`）、合併視窗的讀取與寫回，只匯入 `git.js`）、agita 的推送流程（`mods/aidea/gitpush.js`：打開視窗時的快照、送出前重讀、推送與強制推送、被拒絕後的更新，只匯入 `git.js` 與 `gitflow.js`）、三方合併的區塊與結果（`mods/aidea/merge3.js`，沒有任何 import），都不匯入 Herdr 模組：

```sh
node --test tests/dock.test.mjs tests/find.test.mjs tests/click.test.mjs tests/decl.test.mjs tests/setup.test.mjs tests/tree.test.mjs tests/fsops.test.mjs tests/git.test.mjs tests/gitflow.test.mjs tests/gitpush.test.mjs tests/gitscript.test.mjs tests/merge3.test.mjs
```

`tests/gitflow.test.mjs` 在 `os.tmpdir()` 底下建暫存 repo，跑真正的 git，約需 3.5 分鐘；它不碰這個 repo，也不讀寫使用者的 git 設定。`tests/gitpush.test.mjs` 同樣在 `os.tmpdir()` 底下建暫存 repo 與 bare 遠端，跑真正的 git，約需 30 秒；不碰這個 repo，也不讀寫使用者的 git 設定。`tests/merge3.test.mjs` 同樣在 `os.tmpdir()` 建暫存 repo，與 `git merge-file` 對照合併結果，約需 1.5 分鐘。

agita（底部 git 面板）的右鍵選單與按鈕無法送點擊，用 `herdr-app do aidea.git-script`：它照面板目前 repo 的 `.git/aidea-script.json` 走同樣的點擊路徑，把每一步之後的畫面狀態寫進 `.git/aidea-script.out.json`。只在丟棄式的 repo 上用；步驟與輸出格式見 `docs/internals.md` 12.12。

編輯器行為無法送按鍵，用指令與截圖：

```sh
herdr-app status                       # 先記下 focused_pane
herdr-app do pane.split '{"direction":"right","mod":"aidea","props":{"root":"/path/to/project"}}'
herdr-app do aidea.structure
herdr-app shot /path/outside/this/repo/shot.png
herdr-app status                       # errors 要是空的
herdr-app check ~/.config/herdr-app/mods/aidea
```

- 截圖存到 repo 外。
- 測完用 `herdr-app do pane.close` 關掉測試窗格，再用 `herdr-app do pane.focus` 把焦點還給 Kay。
- 不要切換 layout，不要動 Kay 的空間與分頁。
- 存檔類的測試用專案外的暫存檔。

## 改動時要同步的地方

- 改了行為：更新 `docs/spec.md` 的對應條目。新行為寫成新條目並標〔未驗證〕；實際驗證過才改成〔已驗證〕。修掉「已知問題」就把那一條移除。
- 改快捷鍵：同時改 `mods/aidea/editor.js` 的 `KEYS` 與根目錄 `keys.json` 的 `mod:aidea`。兩者要一致。
- 改搜尋彈窗的尺寸：`mods/aidea/editor.js` 一處與四個 `aidea-*` 各一處，共五處。
- 改按鈕或面板的節點內容：`RECIPE.md` 的節點與 `mods/aidea/setup.js` 開頭的四個節點（`aidea` 按鈕、agita 按鈕、右側面板、agita 面板）以及 `wrapWithGit` 建立的容器節點 `aidea-git-split` 要一致。
- 內部做法變了：更新 `docs/internals.md`。
- 新的判斷邏輯盡量放進 `mods/aidea/dock.js`、`mods/aidea/find.js`、`mods/aidea/click.js`、`mods/aidea/tree.js`、`mods/aidea/fsops.js` 這類不匯入 Herdr 的模組，先寫測試再實作。

## 基本要件：做出來的東西要能加進其他 layout

這個 mod 是要給別人用的，不能只在 Kay 自己的 layout 上能用。凡是需要 layout 節點才會出現的東西（按鈕、面板，以及之後新增的任何區塊），都要滿足：

- 用 `aidea: Add to This Layout` 就能加進去，不需要使用者手動改 JSON。新增一種節點時，命令、`RECIPE.md` 的手動步驟、`mods/aidea/setup.js` 與它的測試要一起更新。
- 至少在標準型的 layout 上能加入並正常使用。標準型是指「側欄、分頁列、工作區、狀態列」這種結構，以 `pixel-hq` 與 Herdr 預設的 `main` 為準。`terminals`、`win98` 這類結構特殊的 layout 盡力支援，放不進去時用通知說明缺了什麼，不能亂插或弄壞版面。
- 「正常使用」包含該區塊本來該有的互動，例如面板的寬高能不能拖曳，不只是節點放得進去。
- 設計階段就要對這幾個 layout 的結構確認放得進去：把放置邏輯對 `~/.config/herdr-app/layouts/` 底下的檔案跑一遍（唯讀），並把這些形狀寫成 `tests/setup.test.mjs` 的案例。
- 收尾前要在 `pixel-hq` 的複製品上實機確認一次（複製品用完刪掉），不能只在 `herdr-skillshare` 上看過就算。做不到的項目列為已知限制，寫進 `docs/spec.md`，不能默默略過。

## layout 檔

停靠面板與按鈕要在 layout 檔裡加節點才會出現（節點內容見 `RECIPE.md`）。安裝腳本不碰 layout 檔，這是手動編輯：改之前先把 `~/.config/herdr-app/layouts/<名稱>.json` 備份到 repo 外，只新增節點，不動既有節點，改完在 `~/.config/herdr-app/AGENTS.local.md` 記一筆。

## 不能進 repo 的東西

工作專案的名稱、路徑、程式碼，以及含這些內容的截圖，都不能出現在 repo 的任何檔案或提交訊息裡。範例路徑一律寫 `/path/to/project`。

`gpui-kit.d.ts` 與 `jsconfig.json` 是 Herdr 自己寫進每個 mod 資料夾的，不進 repo。

## 程式風格

註解只寫為什麼，不寫做了什麼，不寫變更紀錄式的註解。
