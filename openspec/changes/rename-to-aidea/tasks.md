## 1. 安裝腳本能清掉舊的識別碼

- [x] 1.1 在 `tests/install.test.sh` 先寫失敗的案例：上次安裝有某個按鍵區段、這次 repo 沒有、Herdr 那邊沒改過 → 區段被移除；同樣情況但 Herdr 那邊改過 → 結束碼 2、什麼都沒寫；加 `--force` → 移除；repo 的區段名稱不是 `mod:ide` 時照樣寫入與比對
- [x] 1.2 `scripts/install.sh`：按鍵區段不寫死名稱，並移除上次裝過而 repo 已經沒有的區段；安裝紀錄記下 repo 的所有區段。1.1 的案例通過，既有案例照過
- [x] 1.3 在 `tests/install.test.sh` 先寫失敗的案例（假資料用與真實名稱無關的 mod 名）：某個 mod 資料夾的檔案全部從 repo 移除、Herdr 那邊另有 `gpui-kit.d.ts`、`jsconfig.json`、`.DS_Store` → 資料夾消失；`--dry-run` 印 `rmdir` 而且什麼都沒動；資料夾裡還有使用者的一般檔案、隱藏檔、子資料夾（各一個案例）→ 保留並印 `keep`；舊檔在 Herdr 那邊被改過 → 結束碼 2、印 `drift`、資料夾與檔案都還在（不會印 `keep`），加 `--force` → 資料夾消失；資料夾還有 repo 追蹤的檔案 → 不動；安裝紀錄是舊的、但檔案已經不在、只剩 Herdr 寫入的兩個檔 → 資料夾消失。`no_writes()` 的判斷加上 `rmdir`
- [x] 1.4 `scripts/install.sh`：依 design D4，從安裝紀錄推出候選資料夾，在印清單之前判斷 `rmdir` 或 `keep`，動手時只刪指名的三個檔名再 `rmdir`。1.3 的案例通過。第 1 組單獨提交，不與改名混在同一個提交

## 2. 改名

- [x] 2.1 `git mv` 五個 mod 資料夾與圖檔（`mods/ide` → `mods/aidea`，四個 `ide-*` → `aidea-*`，`open-ide-bright.svg` → `open-aidea.svg`）
- [x] 2.2 依 design D1 的對照表替換 `mods/**` 裡的識別碼：`mod.json`（標題、命令面板、`link_handlers` 不含識別碼的部分不動）、指令前綴、`mod: "ide"` 與 `mod === "ide"`、shared 與 localStorage 的鍵、`PANEL_ID`、圖檔路徑、元件 id、按鍵情境、類別名稱、按鍵動作的命名空間（`ide::`）、快取的全域鍵（`herdr.ide.cache.v1`）、註解裡的 `ide` 與 `IDE`
- [x] 2.3 移除窗格命名：`dock.js` 的 `PANE_NAME` 與 `namingPlan`、`lib.js` 的 `NAMED_KEY`、`editor.js` 的 `nameTitles()` 與 `tick()` 裡的呼叫、`tests/dock.test.mjs` 對應的測試
- [x] 2.4 `keys.json`：區段改成 `mod:aidea`、24 個值改成 `aidea.<指令>`、六個全域鍵的值依對照表改
- [x] 2.5 `tests/` 五個檔：匯入路徑、`PANEL_ID` 相關的字串、安裝測試裡的路徑、區段名稱與測試函式名稱（`drift_in_mod_ide_keys`）
- [x] 2.6 `node --test tests/dock.test.mjs tests/find.test.mjs tests/click.test.mjs tests/decl.test.mjs` 與 `bash tests/install.test.sh` 全過；design D1 的 grep 在 `mods/`、`keys.json`、`scripts/`、`tests/` 沒有結果；五個新 mod 複製到 repo 外之後 `herdr-app check` 通過

## 3. 文件

- [x] 3.1 `AGENTS.md`：路徑、指令範例、`mod:aidea`、四個 `aidea-*`；補上安裝腳本會移除舊區段與空資料夾
- [x] 3.2 `RECIPE.md`：標題、節點（id 與 `mod`）、指令表、全域鍵、用什麼做的、完成的判斷
- [x] 3.3 `docs/spec.md`：所有識別碼；PN-12 到 PN-14 改成一條「窗格標題來自 mod 資料夾名稱」並標〔未驗證〕；其餘行為沒變的條目保留驗證標記
- [x] 3.4 `docs/internals.md`：檔案結構、窗格標題一節、keys.json 一節、安裝腳本的兩個新行為
- [x] 3.5 確認四份文件裡沒有殘留的舊識別碼（提到「舊名稱是 `ide`」的歷史說明除外），也沒有工作專案的名稱或路徑

## 4. Herdr 那邊切換

- [ ] 4.1 查 `herdr-app commands` 有沒有辦法列出 mod 是 `ide` 的窗格；請 Kay 存檔並關掉所有編輯窗格與編輯器開的分頁
- [ ] 4.2 把 Herdr 的 `keys.json`、`layouts/herdr-skillshare.json`、`layouts/pixel-hq.json` 備份到 repo 外
- [x] 4.3 `scripts/install.sh --dry-run`：清單是五個新資料夾的寫入、舊檔案的移除、五行 `rmdir`、`keys`，結束碼 0
- [ ] 4.4 問過 Kay 後執行 `scripts/install.sh --no-check`，緊接著改兩個 layout 檔（只做 design D5 列的替換；`link_handlers` 先重新讀檔，改成沒有 `"ide"`、有而且只有一個 `"aidea"`），等 2 秒再讀一次確認沒有重複也沒有被 Herdr 蓋回去，再對五個新 mod 跑 `herdr-app check`，`herdr-app status` 沒有錯誤
- [ ] 4.5 確認 Herdr 那邊沒有 `mods/ide*` 資料夾、`keys.json` 沒有 `mod:ide`、兩個 layout 檔與備份的差異只有預期的那幾行
- [ ] 4.6 更新 Herdr 的 `AGENTS.local.md`：編輯器的描述改用新名稱，記下這次改動與備份位置

## 5. 確認

- [ ] 5.1 `herdr-app do aidea.structure` 等指令有反應；截圖確認分頁列按鈕（圖示與 `aidea`）、停靠面板開關、編輯窗格標題是 `aidea`；把臨時窗格改成別的名字再清成空字串，確認標題回到 `aidea`。臨時窗格測完關掉，焦點還給 Kay，截圖刪掉
- [ ] 5.2 交給 Kay 手動確認：⇧⌘E 分割出的窗格標題從一開始就是 `aidea`、沒有閃；⌥⌘E 與按鈕開關面板；⇧⌘O、⌘O、⇧⌘F、⌘E 四個搜尋彈窗；編輯器裡 ⌘S、⌘B、⌘F、⌘W 各一次；終端機裡 ⌘ 點檔案路徑會開在編輯器；命令面板找得到 `aidea:` 開頭的五條；各專案的分頁清單是空的
- [ ] 5.3 依 Kay 回報的結果修正，把 `docs/spec.md` 裡確認過的條目改成〔已驗證〕

## 6. 封存之後

- [ ] 6.1 合併並 `openspec archive` 之後，`git mv openspec/specs/ide-panel-toggle openspec/specs/aidea-panel-toggle`，改掉檔案第一行的標題與 `docs/` 裡指向它的路徑；`openspec/specs/editor-naming/spec.md` 的 Purpose 裡「PN-12 到 PN-14」改成合併後的條目編號；`openspec validate --all` 通過
