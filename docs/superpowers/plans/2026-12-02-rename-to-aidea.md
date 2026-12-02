# rename-to-aidea Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 把編輯器 mod 的所有識別碼從 `ide` 改成 `aidea`，並讓安裝腳本能清掉舊的按鍵區段與舊的 mod 資料夾。

**Architecture:** 先讓 `scripts/install.sh` 不寫死按鍵區段名稱、能移除不再安裝的 mod 資料夾（單獨提交，還原時要留著）；再做純改名與移除窗格命名；最後文件、Herdr 那邊切換、確認。

**Tech Stack:** bash、jq、Herdr mod（JavaScript）、`node --test`。

**Spec:** `openspec/changes/rename-to-aidea/`（`design.md` 的 D1–D7、`specs/*/spec.md`、`tasks.md`）。

自審建議：等級 1（安裝腳本有新的刪除行為、有新的規格條文）— 已由 Kay 送外部審查三輪並修完，不再另跑自審。

## tasks.md 分組 → Task

| tasks.md | Task | 說明 |
| --- | --- | --- |
| 1.1–1.4 | Task 1 | `scripts/install.sh` 與 `tests/install.test.sh`，單獨提交 |
| 2.1–2.6 | Task 2 | 改名。`tests/install.test.sh` 在這裡第二次被動到：1 組是新行為、2 組是字串替換，design 要求分開提交，所以不併成一個 Task |
| 3.1–3.5 | Task 3 | 四份文件 |
| 4.1–4.6 | Task 4 | Herdr 那邊切換，開始前停下來問 Kay |
| 5.1–5.3 | Task 5 | 截圖確認與 Kay 的手動清單 |
| 6.1 | Task 6 | 合併、封存之後的規格資料夾改名 |

Deviation: mixdd 的「同一個檔案併成一個 Task」— `tests/install.test.sh` 分屬 Task 1 與 Task 2，因為 design 的還原步驟要求安裝腳本的修改能獨立留下。

## Global Constraints

- 測試指令：`bash tests/install.test.sh`；`node --test tests/dock.test.mjs tests/find.test.mjs tests/click.test.mjs tests/decl.test.mjs`。
- 安裝測試只寫進暫存的 `HERDR_APP_HOME`。Task 4 之前不對真正的 Herdr 做任何寫入。
- 安裝測試的假資料用與真實名稱無關的名字：`mods/old-mod`、`mod:old-mod`、`mod:other-name`。
- 不改 `openspec/changes/rename-to-aidea/specs/` 與 `openspec/specs/`（Task 6 的資料夾改名除外）。
- 識別碼對照表以 design D1 為準。完成判準：`mods/`、`keys.json`、`scripts/`、`tests/` 裡 grep 不到獨立的 `ide`、`Ide`、`IDE`。
- 註解只寫為什麼。文件用繁體中文。repo 裡不出現工作專案的名稱與路徑。

## Review Focus

- 上次安裝中途中斷（舊檔已刪、資料夾還在）後重跑，資料夾仍要被移除。
- 舊資料夾裡有使用者放的隱藏檔或子資料夾時不能刪。
- `--dry-run` 要印出 `rmdir`，而且什麼都不動。
- 舊安裝紀錄的形狀（`{global, "mod:ide"}`）要能直接沿用。
- 被改過的舊按鍵區段要拒絕寫入（結束碼 2），不能默默刪掉。

---

### Task 1: 安裝腳本能清掉舊的識別碼

**Files:** Modify `scripts/install.sh`、`tests/install.test.sh`。依 design D4、規格 `aidea-identity`「安裝後不留下舊的識別碼」。

- [ ] **Step 1：先寫失敗的案例**（`tests/install.test.sh`）
  - `drops_section_gone_from_repo`：安裝後在安裝紀錄與 Herdr 的 `keys.json` 都加上 `mod:old-mod` → 再跑：結束碼 0、印 `keys`、該區段不見、repo 的區段還在。
  - `drift_in_dropped_section`：同上但 Herdr 那邊的值改過 → 結束碼 2、stderr 有 `drift.*mod:old-mod`、區段還在。
  - `force_drops_edited_section`：同上加 `--force` → 結束碼 0、區段不見。
  - `any_section_name`：clone 一份、把 `keys.json` 的非 `global` 區段改名成 `mod:other-name` → 安裝後 Herdr 有 24 鍵的 `mod:other-name`；改掉其中一鍵再跑 → 結束碼 2、`drift.*mod:other-name`。
  - `removes_emptied_mod_dir`：安裝紀錄有 `mods/old-mod/main.js`，資料夾另有 `gpui-kit.d.ts`、`jsconfig.json`、`.DS_Store` → 印 `rmdir mods/old-mod`、資料夾不見。
  - `dry_run_lists_rmdir`：同上加 `--dry-run` → 印 `rmdir mods/old-mod`、資料夾與檔案都還在。
  - `keeps_dir_with_user_file`、`keeps_dir_with_hidden_file`、`keeps_dir_with_subdir`：印 `keep mods/old-mod`、資料夾與使用者的項目還在、舊檔已移除。
  - `drift_in_dropped_mod_file`：舊檔被改過 → 結束碼 2、`drift`、不印 `keep`、資料夾與檔案還在；加 `--force` → 資料夾不見。
  - `stale_record_removes_dir`：安裝紀錄有該檔但檔案已不在，只剩 Herdr 寫的兩個檔 → 資料夾不見。
  - `removes_dropped_file` 補上：資料夾還有 repo 追蹤的檔案 → 資料夾還在、沒有 `rmdir` 行。
  - `no_writes()` 的樣式加上 `rmdir`。
- [ ] **Step 2：** `bash tests/install.test.sh`，新案例失敗、既有 18 個照過。
- [ ] **Step 3：實作**
  - jq 計畫：`sections`（repo 每個非 `global` 區段各跑一次 `decide`）、`sec_drop`（紀錄有、repo 沒有、Herdr 有，而且與紀錄相同或 `--force`）、`sec_drift`（同上但不同且沒有 `--force`）。紀錄裡值是 `null` 的區段略過。
  - 安裝紀錄寫成 `{global} + 其餘所有區段`。
  - 候選資料夾與 `rmdir`/`keep` 的判斷放在「有 problem 就結束」之後、印清單之前；清單順序 `write`、`remove`、`rmdir`、`keys`、其餘。
  - 動手：`rm -f` 三個指名的檔名後 `rmdir`，失敗時 `die`。
- [ ] **Step 4：** `bash tests/install.test.sh` 全過。
- [ ] **Step 5：** 提交 `feat: 安裝腳本移除不再安裝的按鍵區段與 mod 資料夾`，`tasks.md` 1.1–1.4 打勾。

### Task 2: 改名

**Files:** `mods/**`（`git mv` 後修改）、`keys.json`、`tests/*`。依 design D1、D3，規格 `aidea-identity`、`editor-naming`、`ide-panel-toggle`。

- [ ] **Step 1：** `git mv` 五個資料夾與圖檔（D1）。
- [ ] **Step 2：** 依 D1 替換 `mods/**`、`keys.json`、`tests/**` 的識別碼；`drift_in_mod_ide_keys` 改名 `drift_in_mod_section_keys`。
- [ ] **Step 3：** 移除窗格命名（D3）：`dock.js` 的 `PANE_NAME`、`namingPlan`，`lib.js` 的 `NAMED_KEY`，`editor.js` 的 `nameTitles()` 與呼叫，`tests/dock.test.mjs` 的對應測試。
- [ ] **Step 4：** 兩組測試全過；`grep -rnwE 'ide|Ide|IDE' mods keys.json scripts tests` 沒有結果；五個新 mod 複製到 repo 外，`herdr-app check` 通過。
- [ ] **Step 5：** 提交 `refactor!: 識別碼 ide 全部改成 aidea，移除窗格命名`，`tasks.md` 2.1–2.6 打勾。

### Task 3: 文件

**Files:** `AGENTS.md`、`RECIPE.md`、`docs/spec.md`、`docs/internals.md`。依 design D6、`tasks.md` 3.1–3.5。

- [ ] **Step 1：** 逐份改完；`docs/spec.md` 的 PN-12 到 PN-14 併成一條並標〔未驗證〕。
- [ ] **Step 2：** grep 四份文件，剩下的 `ide` 只能是歷史說明；沒有工作專案的名稱或路徑。
- [ ] **Step 3：** 提交，`tasks.md` 3.1–3.5 打勾。

### Task 4: Herdr 那邊切換

開始前停下來問 Kay（要先存檔並關掉編輯窗格）。步驟照 `tasks.md` 4.1–4.6 與 design D5，不在這裡重寫。

### Task 5: 確認

照 `tasks.md` 5.1–5.3。

### Task 6: 封存之後

照 `tasks.md` 6.1。
