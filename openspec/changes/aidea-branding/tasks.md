## 1. 圖檔與按鈕

- [x] 1.1 `git add mods/ide/open-ide-bright.svg`、`git rm --cached mods/ide/open-ide.svg`（工作目錄裡已經刪掉了）。做完後 `bash tests/install.test.sh` 要回到全過；在這一步之前它會因為被追蹤的檔案不在工作目錄而失敗
- [x] 1.2 `mods/ide/toggle.js` 改讀 `mods/ide/open-ide-bright.svg`，文字改成 `aidea`

## 2. 窗格標題與分頁名稱

- [x] 2.1 在 `tests/dock.test.mjs` 先寫 `namingPlan` 的測試，確認先失敗：沒有名字的新 `ide` 窗格進 `rename`；有名字的新窗格不進 `rename` 但進 `decided`；已在 `decided` 裡、名字是 null 的窗格不進 `rename`（「原本叫 `aidea`、後來清掉」與「原本是自訂名稱、後來清掉」各一個案例）；名字是空字串或 undefined 當成沒有名字；不是 `ide` 的窗格與終端機窗格完全忽略；關掉的窗格從 `decided` 去掉；`decided` 沒變時 `changed` 為 false；`panes` 或 `decided` 缺漏時不出錯
- [x] 2.2 在 `mods/ide/dock.js` 加上 `PANE_NAME` 與 `namingPlan(panes, decided)`，測試通過
- [x] 2.3 `mods/ide/lib.js` 加上 shared 鍵 `ide.named` 的常數；`mods/ide/editor.js` 的 `tick()` 在編輯窗格形式下、`claim()` 之前依 `namingPlan` 執行 `pane.rename`，`changed` 為真才寫回 `ide.named`。停靠面板形式不執行
- [x] 2.4 `mods/ide/lib.js` 的新分頁名稱改成 `aidea · <資料夾>`

## 3. 按鍵

- [ ] 3.1 根目錄 `keys.json` 的 `global` 加上 `"cmd-alt-e": "layout.toggle:ide-panel"`
- [ ] 3.2 `tests/install.test.sh` 裡數 `global` 鍵數的檢查由 5 改成 6，`bash tests/install.test.sh` 通過

## 4. 文件

- [ ] 4.1 `docs/spec.md`：DK-01 改成新圖檔與 `aidea`，PN-09 改成 `aidea · <根目錄名稱>`，KY-01 改成 6 個鍵並加上 ⌥⌘E，KI-15 裡的按鈕名稱改成 `aidea`；新增窗格標題的條目（含沒有專案根目錄的窗格、只命名一次）與 ⌥⌘E 的條目（含沒有面板節點時的行為）。行為改了的條目與新條目都標〔未驗證〕
- [ ] 4.2 `docs/internals.md`：keys.json 一節加上 `cmd-alt-e`；補上窗格命名的做法、為什麼不靠 `claim()`、為什麼記在 shared
- [ ] 4.3 `RECIPE.md`：按鈕文字、圖檔名稱、全域鍵、新分頁名稱、`global` 的鍵數、「執行的 app 指令」加上 `pane.rename`、shared 狀態加上 `ide.named`；確認沒有工作專案的名稱或路徑

## 5. 安裝與確認

- [ ] 5.1 `node --test tests/dock.test.mjs tests/find.test.mjs tests/click.test.mjs tests/decl.test.mjs` 與 `bash tests/install.test.sh` 全過；`scripts/install.sh --dry-run` 的清單裡有新圖檔，並列出要移除舊圖檔
- [ ] 5.2 問過 Kay 後執行 `scripts/install.sh`；`herdr-app status` 沒有錯誤
- [ ] 5.3 截圖看分頁列按鈕：新圖示與 `aidea` 是否完整顯示。放不下就決定新的寬度，改 `RECIPE.md` 的節點；`herdr-skillshare` layout 的 `ide-toggle` 節點先備份到 repo 外再改寬度，並在 Herdr 的 `AGENTS.local.md` 記一筆。改完再截一次圖確認
- [ ] 5.4 用 `herdr-app do pane.split` 開臨時編輯窗格，依序確認並各截一張圖：等 1 秒後標題是 `aidea`；用 `pane.rename` 改成別的名字，等 1 秒以上仍是那個名字；用 `pane.rename` 把名字清成空字串，等 1 秒以上標題是 `ide` 而且沒有變回 `aidea`
- [ ] 5.5 把焦點放在 5.4 的編輯窗格上再分割出一個編輯窗格（沒有專案根目錄，顯示 `No project folder`），確認它的標題也是 `aidea`。測完關掉兩個臨時窗格、把焦點還給 Kay、刪掉截圖
- [ ] 5.6 `herdr-app do layout.toggle '{"id":"ide-panel"}'` 確認指令能開關面板，測完還原成原本的顯示狀態
- [ ] 5.7 交給 Kay 手動確認：點 aidea 按鈕開關面板；焦點在終端機、在編輯窗格、在停靠面板裡各按一次 ⌥⌘E；⇧⌘E 仍然分割出編輯窗格而且標題是 `aidea`；切到沒有面板的 layout 按 ⌥⌘E，看有沒有跳通知、有沒有開出任何東西；在沒有面板的 layout 從搜尋彈窗開檔，新分頁名稱是 `aidea · <資料夾>`
- [ ] 5.8 依 Kay 回報的結果修正，把 `docs/spec.md` 裡確認過的條目改成〔已驗證〕，並把沒有面板時按 ⌥⌘E 的實際表現寫進對應條目
