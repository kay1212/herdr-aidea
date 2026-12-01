# Herdr IDE mod 獨立成專案 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 把 Herdr 內自製的編輯器 mod 搬進這個 repo 當本體，寫出現況規格，並提供安全的安裝腳本把它複製回 Herdr。

**Architecture:** repo 排成 Herdr 官方的 mod 分享格式（`mods/<名稱>/`、`keys.json`、`RECIPE.md`）。`scripts/install.sh` 把受版本控管的檔案單向複製到 Herdr home，並用一份安裝紀錄偵測 Herdr 那邊被改過的檔案與按鍵。程式檔原樣搬入，這一輪不改任何行為。

**Tech Stack:** bash、jq、git、shasum；Herdr 0.1.18 的 `herdr-app` CLI。

**Spec:** `docs/superpowers/specs/2026-11-30-herdr-ide-mod-repo-design.md`

## Global Constraints

- Herdr home 是 `${HERDR_APP_HOME:-$HOME/.config/herdr-app}`，以下寫作 `<home>`。
- `mods/` 下的程式檔一個位元組都不改。不修 bug、不重構、不補驗證。
- Herdr 那邊 `mods/ide*` 下任何檔案的寫入或刪除都會讓開著的編輯器重載並丟掉未存檔內容。除了 Task 6 明列的步驟，任何 task 都不得寫入真正的 `<home>`；測試一律用暫存目錄當 `HERDR_APP_HOME`。
- 不得執行會送按鍵或切換 layout 的指令。用過 `herdr-app do pane.split` 之後要關掉測試窗格，並用 `herdr-app do pane.focus` 把焦點還給 Kay。
- repo 內任何檔案（含文件、範例、截圖、提交訊息）不得出現工作專案的名稱、路徑或程式碼，也不得出現 `/Users/kay/coding/` 底下本 repo 以外的路徑。範例路徑一律用 `/path/to/project`。
- `gpui-kit.d.ts`、`jsconfig.json` 不進 repo，安裝腳本不讀寫它們。
- 文件語言：`RECIPE.md` 英文，其餘繁體中文。
- 程式與腳本的註解只寫為什麼，不寫做了什麼；不寫變更紀錄式註解。
- 不設 git 遠端，不推送。

## Review Focus

1. `<home>/keys.json` 不是合法 JSON：腳本應報錯結束，不寫入任何檔案（含 mod 檔）。
2. `<home>` 路徑含空白：安裝結果應與不含空白時相同。
3. `<home>/mods/<名稱>/` 不存在（全新的 Herdr 或新增的 mod）：應建立資料夾並安裝，不當成被改過。
4. 檢查到一半才發現衝突（mod 檔沒事、按鍵有衝突）：應該什麼都沒寫，不留下只裝一半的狀態。
5. `<home>/keys.json` 沒有 `mod:ide` 或 `global` 區段：應新增區段，不報錯。

每一項的測試都在 Task 2。

## File Structure

| 檔案 | 責任 |
| --- | --- |
| `mods/ide/{editor,search,lib,link,main}.js`、`mods/ide/mod.json` | 編輯器主體，原樣搬入 |
| `mods/ide-{files,symbols,text,recent}/{main.js,mod.json}` | 開搜尋彈窗的小 mod，原樣搬入 |
| `keys.json` | 只含編輯器的鍵 |
| `scripts/install.sh` | 單向安裝與防蓋檢查 |
| `tests/install.test.sh` | 安裝腳本的測試，全部在暫存目錄進行 |
| `docs/internals.md` | 內部結構與調整對照表 |
| `docs/spec.md` | 逐項行為規格 |
| `RECIPE.md` | 官方格式的重建說明 |
| `AGENTS.md` | 維護規則 |
| `.gitignore` | 排除 Herdr 寫入的檔案與安裝紀錄 |

---

### Task 1: 建立 repo 並原樣匯入

**Files:**
- Create: `.gitignore`、`keys.json`、`mods/ide/*`、`mods/ide-files/*`、`mods/ide-symbols/*`、`mods/ide-text/*`、`mods/ide-recent/*`

**Interfaces:**
- Produces: repo 的 `keys.json`，形狀為 `{ "global": {5 個鍵}, "mod:ide": {23 個鍵} }`；`mods/` 下 14 個受版本控管的檔案。

- [ ] **Step 1: `git init -b main`**

- [ ] **Step 2: 寫 `.gitignore`**

```
gpui-kit.d.ts
jsconfig.json
.DS_Store
.install-state/
```

- [ ] **Step 3: 提交既有的設計與計畫文件**

提交 `.gitignore` 與 `docs/superpowers/`，訊息 `docs: 設計與實作計畫`。

- [ ] **Step 4: 複製程式檔**

從 `~/.config/herdr-app/mods/` 用 `cp -p` 複製：`ide/` 的 `editor.js`、`search.js`、`lib.js`、`link.js`、`main.js`、`mod.json`；四個 `ide-*` 各自的 `main.js`、`mod.json`。不複製 `README.md`、`gpui-kit.d.ts`、`jsconfig.json`。只讀不寫來源。

- [ ] **Step 5: 產生 `keys.json`**

```bash
jq '{global: (.global | with_entries(select(.key | IN("cmd-shift-o","cmd-o","cmd-shift-f","cmd-e","cmd-shift-e")))), "mod:ide": ."mod:ide"}' ~/.config/herdr-app/keys.json > keys.json
```

- [ ] **Step 6: 驗證**

```bash
for m in ide ide-files ide-symbols ide-text ide-recent; do
  for f in mods/$m/*; do cmp "$f" ~/.config/herdr-app/"$f" || echo "DIFF $f"; done
done
git ls-files -o --exclude-standard mods | wc -l
jq '(.global | length), (."mod:ide" | length)' keys.json
```

Expected：沒有 `DIFF`；檔案數 `14`；`5` 與 `23`。

- [ ] **Step 7: 提交**

`git add mods keys.json`，訊息 `feat: 匯入 2026-11-27 建立時的編輯器 mod 原樣`。

---

### Task 2: 安裝腳本

**Files:**
- Create: `scripts/install.sh`、`tests/install.test.sh`

**Interfaces:**
- Consumes: Task 1 的 `mods/` 與 `keys.json`。
- Produces: `scripts/install.sh [--dry-run] [--force] [--no-check]`
  - 來源檔案清單：`git ls-files mods`（未追蹤的檔案不安裝）。
  - 結束碼：`0` 成功（含沒有東西要寫）；`1` 用法或環境錯誤（找不到 `<home>`、缺 `jq`、`keys.json` 不是合法 JSON）；`2` 偵測到 Herdr 那邊被改過或按鍵衝突，沒有寫入；`3` 已寫入但 `herdr-app check` 或 `herdr-app status` 回報錯誤。
  - 安裝紀錄目錄：`.install-state/<home 絕對路徑的 sha256 前 12 碼>/`，內含 `files.sha256`（每行 `<sha256>  mods/<名稱>/<檔>`）與 `keys.json`（上次寫入的 `{global, "mod:ide"}`）。只在成功寫入或確認無需寫入後更新。
  - 標準輸出每個動作一行，開頭為 `write`、`remove`、`keys`、`skip` 之一；`--dry-run` 時同樣格式但不動任何東西。沒有任何 `write`、`remove`、`keys` 行即代表沒有寫入。
  - 衝突訊息寫到標準錯誤，每項一行，開頭 `drift`（mod 檔或 `mod:ide`）或 `conflict`（`global` 鍵）。
  - `keys.json` 寫入前備份成 `<home>/keys.json.bak`。
  - `--no-check` 略過 `herdr-app check` 與 `herdr-app status`。

行為規則（設計文件 6.3）：

- mod 檔的三方比對，以 H 表示 `<home>` 現況、R 表示 repo、S 表示安裝紀錄：H 不存在 → 寫入；H = R → `skip`；H ≠ R 且 H = S → 寫入；H ≠ R 且（沒有 S 或 H ≠ S）→ `drift`。
- 紀錄裡有、repo 已沒有的檔案：H = S 則 `remove`；H ≠ S 則 `drift`。
- `mod:ide`：同樣的三方比對，整段當成一個值，用 `jq -S` 正規化後比較。
- `global`：只看 repo `keys.json` 列出的鍵，每個鍵各做三方比對，衝突開頭用 `conflict`。紀錄裡有、repo 已沒有的鍵：H = S 則移除，否則留著並印 `skip`。
- 所有比對先做完，只要有任何 `drift` 或 `conflict` 且沒有 `--force`，就以 `2` 結束、不寫入任何東西。
- `--force`：把 `drift` 與 `conflict` 當成可寫入。

- [ ] **Step 1: 寫測試骨架與第一批失敗測試**

`tests/install.test.sh` 是純 bash，不依賴測試框架。每個案例用 `mktemp -d` 建一個假的 `<home>`，以 `HERDR_APP_HOME=<它>` 加 `--no-check` 執行腳本，結束時刪除暫存目錄與對應的安裝紀錄。假 home 的 `keys.json` 起始內容：

```json
{"global":{"cmd-q":"app.quit","cmd-w":"tab.close"},"terminal":{"cmd-f":"terminal.search"}}
```

案例與斷言：

| 名稱 | 做法 | 斷言 |
| --- | --- | --- |
| `fresh_install` | 空的假 home | 結束碼 0；14 個檔案都在且 `cmp` 相同；`global` 有 `cmd-q`、`cmd-w` 與 repo 的 5 個鍵；`mod:ide` 有 23 個鍵；`terminal` 不變；有 `keys.json.bak` |
| `second_run_writes_nothing` | 安裝兩次 | 第二次結束碼 0；輸出沒有 `write`、`remove`、`keys` 開頭的行 |
| `keeps_app_written_files` | 先在假 home 的 `mods/ide/` 放 `gpui-kit.d.ts` 與 `jsconfig.json` | 安裝後兩個檔內容不變 |
| `first_run_identical_home` | 先把 repo 的檔案與按鍵手動放進假 home，且沒有安裝紀錄 | 結束碼 0；沒有寫入行 |
| `drift_in_mod_file` | 安裝後改假 home 的 `mods/ide/lib.js` | 結束碼 2；標準錯誤有 `drift` 與 `mods/ide/lib.js`；該檔仍是改過的內容 |
| `drift_first_run` | 沒有紀錄，假 home 的 `mods/ide/lib.js` 內容不同 | 結束碼 2 |
| `drift_in_mod_ide_keys` | 安裝後把假 home 的 `mod:ide` 的 `cmd-s` 改成 `ide.close` | 結束碼 2；標準錯誤有 `drift` 與 `mod:ide`；值仍是 `ide.close` |
| `global_key_conflict` | 假 home 起始 `global` 加 `"cmd-o":"other.thing"` | 結束碼 2；標準錯誤有 `conflict` 與 `cmd-o`；`mods/ide/` 不存在 |
| `force_overwrites` | 承 `drift_in_mod_file` 加 `--force` | 結束碼 0；該檔與 repo 相同 |
| `dry_run_changes_nothing` | 空的假 home 加 `--dry-run` | 結束碼 0；輸出有 `write` 行；假 home 沒有 `mods/`；`keys.json` 位元組不變；沒有產生安裝紀錄 |
| `invalid_keys_json` | 假 home 的 `keys.json` 內容為 `{` | 結束碼 1；`mods/` 不存在 |
| `home_with_space` | 假 home 路徑為 `<tmp>/my home` | 同 `fresh_install` |
| `no_sections` | 假 home 的 `keys.json` 為 `{}` | 結束碼 0；有 `global` 5 個鍵與 `mod:ide` 23 個鍵 |
| `missing_home` | `HERDR_APP_HOME` 指向不存在的路徑 | 結束碼 1 |

「紀錄裡有、repo 已沒有」的移除規則用同一個腳本測：案例 `removes_dropped_file` 在安裝後往安裝紀錄的 `files.sha256` 加一行指向假 home 內一個額外檔案 `mods/ide/old.js`（雜湊相符），再跑一次，斷言該檔被刪且輸出有 `remove`；`keeps_changed_dropped_file` 則讓雜湊不符，斷言結束碼 2 且檔案還在。

- [ ] **Step 2: 跑測試確認失敗**

Run: `bash tests/install.test.sh`
Expected: 全部 FAIL，原因是 `scripts/install.sh` 不存在。

- [ ] **Step 3: 實作 `scripts/install.sh`**

`set -euo pipefail`。腳本以自己的位置找 repo 根目錄，不依賴目前工作目錄。雜湊用 `shasum -a 256`。`keys.json` 的合併用 `jq`，寫入採「寫到同目錄暫存檔再 `mv`」。先完成全部比對並收集動作清單，再一次執行。

- [ ] **Step 4: 跑測試確認通過**

Run: `bash tests/install.test.sh`
Expected: 16 個案例全部 PASS，結束碼 0。

- [ ] **Step 5: 確認沒碰到真正的 Herdr**

Run: `ls -la ~/.config/herdr-app/mods/ide ~/.config/herdr-app/keys.json`
Expected: 修改時間都早於本 task 開始的時間；沒有 `keys.json.bak`。

- [ ] **Step 6: 提交**

訊息 `feat: 安裝腳本與防蓋檢查`。

---

### Task 3: `docs/internals.md`

**Files:**
- Create: `docs/internals.md`

- [ ] **Step 1: 搬內容**

以 `~/.config/herdr-app/mods/ide/README.md` 為底。只做這些改動，其餘文字不增刪：

- 標題改為 `# IDE mod 內部說明`，開頭加一句說明行為規格在 `docs/spec.md`。
- 檔案結構圖改成 repo 內的位置，拿掉 `README.md` 那一行。
- 第 6 節與第 11 節提到 `keys.json` 的地方，註明要改的是 repo 根目錄的 `keys.json`，再用安裝腳本合併。
- 第 9 節的 `herdr-app check ~/.config/herdr-app/mods/ide` 保留（檢查的是安裝後的那份），並在節首加「改完先跑 `scripts/install.sh`」。
- 第 5 節「目前在 `layouts/pixel-hq.json`」改成「只會加進當時顯示的個人 layout」。

- [ ] **Step 2: 檢查**

Run: `grep -c '^## ' docs/internals.md`
Expected: `11`

- [ ] **Step 3: 提交**

訊息 `docs: 內部說明搬入 repo`。

---

### Task 4: `docs/spec.md`

**Files:**
- Create: `docs/spec.md`

**Interfaces:**
- Consumes: `mods/` 下的程式、repo 的 `keys.json`、`docs/internals.md`。
- Produces: 條目編號格式 `<章代碼>-<兩位數>`（例如 `ED-03`），`RECIPE.md` 與 `AGENTS.md` 以此引用。

- [ ] **Step 1: 完整讀過五個程式檔**

`mods/ide/editor.js`、`search.js`、`lib.js`、`link.js`、`main.js`，加上四個小 mod 與 `mod.json`。規格從程式寫，不從說明文件抄。

- [ ] **Step 2: 寫規格**

開頭一段說明範圍、狀態標記的定義、以及「這份規格描述 2026-11-27 建立時的行為」。狀態只有兩種：

- **已驗證**：`docs/internals.md` 第 10 節列為已驗證的行為。
- **未驗證**：該節列為未驗證的，以及程式裡有但該節沒有驗證紀錄的。

章節與代碼：

| 代碼 | 章 | 必含內容 |
| --- | --- | --- |
| `SC` | 範圍與相依 | 兩個畫面與開啟方式、`rg`/`codegraph`/`git`/`ls` 各自的用途與缺少時的退路、只處理本機檔案、不連網路 |
| `UI` | 編輯窗格畫面 | 七個區域由上到下，各自的尺寸與出現條件 |
| `CM` | 指令與快捷鍵 | 每個指令一條：名稱、鍵、作用；`close` 的兩段式關閉；60ms 去重 |
| `DF` | 跳到定義 | 區域變數、索引查詢、`rg` 退路、依擁有者縮小範圍、單一結果直接跳與多個結果列面板 |
| `US` | 找引用 | 區域變數；索引呼叫點加全文結果、去重與排序 |
| `CP` | 補全 | 候選來源、排序、套用方式 |
| `FS` | 檔案與磁碟 | 1 MiB 上限、二進位判斷、縮排偵測、存檔衝突、2 秒輪詢與自動重載、衝突橫幅的兩個選項 |
| `PN` | 窗格登記與開檔 | `ide.panes`、`ide.open`（含 20 秒時效）、`ide.recent`（40 筆）、分頁還原（12 個）、同 root 多窗格的接手規則 |
| `SR` | 搜尋彈窗 | 四個模式的資料來源、上限（檔案 300、符號 80、全文 400）、防抖時間、開關、預覽、root 的決定方式 |
| `LK` | 終端機連結 | 副檔名規則、root 的決定方式、前提「使用中的 layout 的 `link_handlers` 要有 `ide`」 |
| `KY` | 按鍵設定 | `global` 5 個鍵、`mod:ide` 23 個鍵、四個小 mod 存在的原因 |
| `LM` | 元件限制 | `EditorState` 提供什麼、因此做不到的五件事 |
| `KI` | 已知問題 | 見 Step 3 |

每條只寫一個可觀察的行為，句尾標 `〔已驗證〕` 或 `〔未驗證〕`。數值照程式寫（像素、毫秒、筆數）。

- [ ] **Step 3: 寫「已知問題」**

至少包含：

- `link_handlers` 只登記在建立時顯示的那個 layout，其他 layout 下 cmd-click 不會開到編輯器。
- 背景建立但從未顯示過的分頁不會登記窗格。
- `mod:ide` 與 key context 綁定在真實按鍵下是否蓋過全域鍵，沒有驗證過。
- Step 1 讀程式時發現的、與 `docs/internals.md` 描述不一致之處，逐條列出「文件怎麼說、程式實際怎麼做」。沒有發現就寫明「逐檔比對後沒有發現不一致」。

- [ ] **Step 4: 一致性檢查**

```bash
diff <(sed -n '/^const KEYS = \[/,/^\];/p' mods/ide/editor.js | grep -o '\["[^"]*", "[^"]*"\]' | sed -E 's/\["([^"]*)", "([^"]*)"\]/\1 ide.\2/' | sort) \
     <(jq -r '."mod:ide" | to_entries[] | "\(.key) \(.value)"' keys.json | sort)
grep -c '〔已驗證〕\|〔未驗證〕' docs/spec.md
grep -n '^- ' docs/spec.md | grep -v '〔已驗證〕\|〔未驗證〕' | head
```

Expected：`diff` 沒有輸出（`KEYS` 與 `keys.json` 的 `mod:ide` 一致，共 23 組）；這 23 組的每個指令都在 `CM` 章有一條且鍵相同；`CM` 章沒有程式裡不存在的指令；`SC` 到 `LK` 各章的條列都帶狀態標記（`KY`、`LM`、`KI` 的說明性條列可以不帶）。

- [ ] **Step 5: 提交**

訊息 `docs: 現況行為規格`。

---

### Task 5: `RECIPE.md` 與 `AGENTS.md`

**Files:**
- Create: `RECIPE.md`、`AGENTS.md`

**Interfaces:**
- Consumes: `docs/spec.md` 的條目編號；`scripts/install.sh` 的旗標與結束碼。

- [ ] **Step 1: 寫 `RECIPE.md`（英文）**

依序六段，標題照 Herdr `AGENTS.md` 的規定：

1. `# IDE`，一段描述使用者看到什麼。`preview.png` 的圖片語法先不放，Task 6 取得截圖後才加。
2. **What you see:** 七個區域的尺寸與內容，搜尋彈窗 860 寬、0.74 高。
3. **How it behaves:** 指令與鍵的表、定義與引用的規則摘要、存檔與衝突、搜尋四個模式。這個 mod 不顯示 agent 狀態，寫明這一點。
4. **Built from:** 五個 mod 與 `props` 的用法、用到的 `herdr` 函式與指令、執行的外部程式（`rg`、`codegraph`、`git`、`ls`）、shared 與 localStorage 的鍵。
5. **Watch out:** `docs/internals.md` 第 7 節的元件限制與踩到的行為、`init` 的第一個參數是 `undefined`、`rg` 輸出要接 `head`、改快捷鍵要改兩處。
6. **Done when:** 可用 `herdr-app do` 與 `herdr-app shot` 檢查的條件，只列規格裡〔已驗證〕的行為。

只寫實際做到的行為，細節指向 `docs/spec.md`。

- [ ] **Step 2: 寫 `AGENTS.md`（繁體中文）**

內容：

- 這個 repo 是本體。不要直接改 `<home>/mods/ide*`；改完跑 `scripts/install.sh`。列出三個旗標與四個結束碼的意思。
- 安裝會讓開著的編輯器重載，未存檔內容會消失；跑之前先問 Kay。
- 先讀 `~/.config/herdr-app/AGENTS.md`。
- 測試方法：`bash tests/install.test.sh`；編輯器行為用 `herdr-app do ide.<指令>`、`herdr-app shot`、`herdr-app status`、`herdr-app check <home>/mods/<名稱>`。截圖存到 repo 外。測完關掉測試窗格並 `herdr-app do pane.focus` 把焦點還回去。
- 改行為時同步更新 `docs/spec.md` 的對應條目與狀態；驗證過的項目把〔未驗證〕改成〔已驗證〕。
- 改快捷鍵要同時改 `mods/ide/editor.js` 的 `KEYS` 與根目錄的 `keys.json`。
- 不得把工作專案的名稱、路徑、程式碼或含這些內容的截圖放進 repo。

- [ ] **Step 3: 提交**

訊息 `docs: RECIPE 與維護規則`。

---

### Task 6: 安裝到 Herdr、驗收、更新舊指標

這個 task 會寫入真正的 `<home>`，由主工作階段執行，不交給子代理。

**Files:**
- Modify: `~/.config/herdr-app/AGENTS.local.md`（ide 相關的四個段落）
- Delete: `~/.config/herdr-app/mods/ide/README.md`
- Modify: 建立編輯器時所在那個專案的 Claude 記憶 `herdr-ide-mod.md` 與本專案的 Claude 記憶
- Create（視情況）: `preview.png`

- [ ] **Step 1: 預演**

Run: `scripts/install.sh --dry-run`
Expected: 結束碼 0，沒有 `write`、`remove`、`keys` 行。若有任何一行，停下來查原因，不繼續。

- [ ] **Step 2: 記下搬遷前的狀態**

把 `jq -S . ~/.config/herdr-app/keys.json` 的輸出與 14 個 mod 檔的 `shasum -a 256` 存到 scratchpad。

- [ ] **Step 3: 正式安裝**

Run: `scripts/install.sh`
Expected: 結束碼 0，沒有寫入行；`herdr-app check` 五個 mod 都通過；`herdr-app status` 的 `errors` 為空。再跑一次，結果相同。與 Step 2 的紀錄比對，`keys.json` 正規化後相同、14 個雜湊相同。

- [ ] **Step 4: 開編輯器確認**

先用 `herdr-app status` 記下目前的 `focused_pane`，並用 `herdr-app ls` 取得自己所在的終端。接著：

```bash
herdr-app do pane.split '{"direction":"right","mod":"ide","props":{"root":"/Users/kay/coding/kay/herdr-mod"}}'
herdr-app do ide.structure
herdr-app shot <scratchpad>/accept.png
```

讀截圖，確認編輯器窗格出現且指令有反應。然後 `herdr-app do pane.close` 關掉測試窗格、`herdr-app do pane.focus` 把焦點還回去。

- [ ] **Step 5: `preview.png`**

看 Step 4 的截圖。只有在整張圖（含側欄與分頁列）都沒有工作專案的名稱或內容時，才把它複製成 repo 的 `preview.png`，並在 `RECIPE.md` 第一段後加上 `![IDE](preview.png)`。否則不放，記下來在交付時告訴 Kay。不為了截圖切換 layout 或動任何空間與分頁。

- [ ] **Step 6: 問 Kay 再刪 README**

問 Kay：「接下來要刪 `<home>/mods/ide/README.md`，會讓開著的編輯器重載，裡面有沒有未存檔的東西？」得到可以的回覆後才刪。刪完跑 `herdr-app status` 確認 `errors` 為空，再跑 `scripts/install.sh` 確認結束碼 0。

- [ ] **Step 7: 更新 `AGENTS.local.md`**

先重新讀檔（別的工作階段今天改過它）。只替換關於 `mods/ide`、`mods/ide-*`、`keys.json` 的 ide 按鍵、`ide.panes` 與「詳細說明」這幾個段落，換成一段：編輯器 mod 的本體在 `~/coding/kay/herdr-mod`，在那裡改再跑 `scripts/install.sh`；規格在該 repo 的 `docs/spec.md`。其他段落原樣保留。

- [ ] **Step 8: 更新 Claude 記憶**

- 舊專案的 `herdr-ide-mod.md`：位置改成 repo，測試方法保留，說明「不要直接改 Herdr 那邊」。
- 本專案的記憶目錄：新增一則同主題的 `reference`，並在 `MEMORY.md` 加一行。

- [ ] **Step 9: 隱私檢查**

```bash
names=$(ls ~/coding | grep -v '^kay$' | paste -sd'|' -)
git grep -n -i -E "$names" -- . ; git log --format=%B | grep -n -i -E "$names"
git grep -n '/Users/kay/coding/' -- . | grep -v '/Users/kay/coding/kay/herdr-mod'
```

Expected: 三個指令都沒有輸出。

- [ ] **Step 10: 提交**

有 `preview.png` 或 `RECIPE.md` 變動才提交，訊息 `docs: 預覽截圖`。最後 `git status` 應為乾淨。

---

## 驗收對照（設計文件第 8 節）

| 條件 | 由哪一步證明 |
| --- | --- |
| 1 程式檔逐位元組相同 | Task 1 Step 6 |
| 2 第一次安裝不改變 Herdr 那邊 | Task 6 Step 3 |
| 3 再跑一次沒有寫入 | Task 2 `second_run_writes_nothing`、Task 6 Step 3 |
| 4 防蓋 | Task 2 `drift_in_mod_file`、`drift_in_mod_ide_keys` |
| 5 `check` 與 `status` | Task 6 Step 3 |
| 6 開出編輯器 | Task 6 Step 4 |
| 7 規格的狀態標記與指令一致 | Task 4 Step 4 |
| 8 沒有工作專案的名稱與路徑 | Task 6 Step 9 |
