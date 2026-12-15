# git-discard-ops Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** agita 可以把目前分支重設到某個提交（`Git Reset` 視窗，四種模式）、`Force Checkout`、丟掉一個提交並 `Undo`，以及在遠端分支 `Checkout` 而同名本地分支有自己的提交時選 `Rebase onto Remote` 或 `Drop Local Commits`；會丟掉未提交修改的操作先留備份，未追蹤的檔案絕不覆蓋。

**Architecture:** 參數、解析與所有判斷放在不匯入任何模組的 `git.js`（含路徑比對 `foldPath`／`pathClashes`、備份分類、`backupsBlocked`、自動放回的挑選）。會動 repo 的流程放在只匯入 `git.js` 的 `gitflow.js`，用真實暫存 repo 測。面板的接線在 `gitactions.js`／`gitview.js`／`gitscript.js`；`Git Reset` 視窗是 `aidea` 這個 mod 的 `view: "reset"`（新檔 `resetview.js`），不執行 git，只把答案寫進 shared。被丟掉的修改的備份放在新的 `refs/aidea/discarded/`，不會被別的操作自動放回。

**Tech Stack:** Herdr mod（JavaScript、gpui-kit）、`node --test`、git（`LC_ALL=C`）。

**Spec:** `openspec/changes/git-discard-ops/`（`proposal.md`、`design.md` 的 D0–D9、`specs/git-reset-drop/spec.md`、`specs/git-checkout/spec.md`、`tasks.md`）。`specs/` 在執行期間唯讀；實作與情境衝突時停下來問 Kay。design.md 裡標「實測」的 git 行為照它實作，不要憑記憶改；所有畫面字串以 design.md 為準，逐字照抄。

自審建議：等級 1（新的 ref 位置、未追蹤檔案檢查、備份讀取失敗的狀態、新規格）— 已經過 t1d、t2n 九輪外部審查，最後兩邊都給「可以進實作」；Kay 2026-12-14 指示略過自審。

## tasks.md 對應

| Task | tasks.md 項目 | 檔案 |
| --- | --- | --- |
| 1 參數、判斷與腳本步驟 | 1.1–1.2；3.4、3.8、3.9 裡的純函式與 `tests/gitscript.test.mjs` | `mods/aidea/git.js`、`tests/git.test.mjs`、`tests/gitscript.test.mjs` |
| 2 流程 | 2.1–2.2 | `mods/aidea/gitflow.js`、`tests/gitflow.test.mjs` |
| 3 面板 | 3.1–3.9 的接線 | `mods/aidea/gitactions.js`、`mods/aidea/gitview.js`、`mods/aidea/gitscript.js` |
| 4 `Git Reset` 視窗 | 4.1 | 新檔 `mods/aidea/resetview.js`、`mods/aidea/main.js` |
| 5 文件 | 5.1–5.2 | `docs/spec.md`、`docs/internals.md`、`RECIPE.md`、`README.md`、`AGENTS.md` |
| 6 安裝與實機確認 | 6.2–6.3 | 控制者與 Kay；開始前停下來問 Kay |

tasks.md 的 6.1（全部測試通過）不是 Task：每個 Task 提交前跑，收尾時由 finishing-a-development-branch 再跑一次，到時打勾。Task 6 由控制者自己做，不派給子代理。

**偏離（執行時記進 ledger）**

- tasks.md 把 `tests/gitscript.test.mjs` 放在第 3 組；這個檔只匯入 `git.js`，改放 Task 1，`git.js` 的全部改動（含 `parseScript`、`scriptSnapshot` 相關、`pickAutoRestore`、`noticeDisabled`）都在 Task 1。
- Task 3 沒有自己的測試檔：驗收是 `node --check`、`herdr-app check` 與 Task 1 的純函式測試；接線由 Task 6 的 git-script 驗證。

**中間狀態**：Task 1 會改 `commitMenuState` 的參數、讓 `remoteCheckoutPlan` 在領先時回傳 `choose`（沒有 `steps`）；Task 2 會讓 `settleApplying` 多一種結果。`gitactions.js` 的呼叫端到 Task 3 才改，所以 Task 1、2 期間面板可能壞，只跑 node 測試；`herdr-app check` 從 Task 3 開始才跑。整個期間不安裝到 Herdr（Task 6 才裝，先問 Kay）。

## Global Constraints

- 測試指令：`node --test tests/dock.test.mjs tests/find.test.mjs tests/click.test.mjs tests/decl.test.mjs tests/setup.test.mjs tests/tree.test.mjs tests/fsops.test.mjs tests/git.test.mjs tests/gitflow.test.mjs tests/gitpush.test.mjs tests/gitscript.test.mjs tests/merge3.test.mjs` 與 `bash tests/install.test.sh`。
- `git.js` 不匯入任何模組。`gitflow.js` 只匯入 `git.js`。兩者都不能出現 Herdr 的 API。
- 流程函式的 `run(args, opts?)` 回傳 `{ code, stdout, stderr }`、不丟例外（`-1` 是無法執行或逾時）。`isDir` 是 `(絕對路徑) => Promise<boolean>`，必填；丟例外時流程回 `failed`，不能當成乾淨。
- 會改工作目錄的指令（`reset --hard`、`reset --keep`、`switch --discard-changes`、`switch -C`）由 `gitflow.js` 自己在參數最前面加 `-c submodule.recurse=false`，不寫進計畫的 `steps`，不靠 `gitRunner` 的選項。
- 被丟掉的修改的備份只存在 `refs/aidea/discarded/<reset|checkout>-<代號>`，任何時候都不寫到 `refs/aidea/apply/saved/`。
- 讀備份 ref 一律用嚴格的 `readBackupRefs`／`readDiscarded`（失敗回 `{ ok: false, failed }`）；既有的 `readBackups` 失敗回空陣列，新程式不能用。
- 不確定就拒絕：未追蹤檔案檢查的任何指令失敗、輸出達 `OUTPUT_LIMIT`、`plan.targets` 缺漏，都回 `failed`、不動 repo。
- 指令回報失敗不等於沒有改動：備份只在 `settleDiscard` 確認 HEAD 與兩棵樹都沒變時才移除；結束碼 `-1` 直接保留。
- 交回 git 的路徑用原始字串並包 `literal()`；`foldPath` 的結果只用來比對。
- 工作專案的名稱、路徑、程式碼不能進 repo；範例路徑寫 `/path/to/project`。註解只寫為什麼。文件與提交訊息用繁體中文。
- 新行為在 `docs/spec.md` 標〔未驗證〕，實機確認後才改〔已驗證〕。
- 測試只在 `os.tmpdir()` 底下的暫存 repo 進行，不碰這個 repo 與使用者的 git 設定。

## Review Focus

1. 未追蹤資料夾裡包著巢狀 git repo、目標要寫進它裡面：必須拒絕（展開後回來的結尾 `/` 項目一律算擋路）。Task 2 的 `untrackedInTheWay` 測試。
2. 檔名只差檔案系統視為相同的字元（`Name`／`name`、`ſ`／`s`、NFC／NFD）：必須拒絕。Task 1 的 `foldPath`、Task 2 的真 repo 測試。
3. `post-checkout` hook 失敗或逾時：已經切過去，備份必須保留。Task 2 的 `forceCheckout` 測試。
4. 兩邊備份 ref 有一邊讀取失敗：不分類、不收尾、不自動放回、沒有按鈕，讀取恢復後回到正常。Task 1 的 `backupsBlocked`／`pickAutoRestore`／`backupsFingerprint`、Task 2 的 `readBackupRefs`／`freshStart`。
5. `Undo` 時索引裡有只存在於索引的版本：必須拒絕，索引不變。Task 2 的 `undoDrop` 測試。

---

### Task 1: 參數、判斷與腳本步驟（`git.js`）

**Files:**
- Modify: `mods/aidea/git.js`
- Test: `tests/git.test.mjs`、`tests/gitscript.test.mjs`

**滿足**：spec `git-reset-drop` 全部六條與 `git-checkout` 兩條裡屬於判斷的部分；design D1、D2（`clip`）、D3a（分類、指紋）、D3b（第 3、5 點）、D4（`targets`、`forcePlan`）、D5、D6、D7（按鈕停用）、D8。

**Interfaces（Produces）**

```js
export const OUTPUT_LIMIT = 7 * 1024 * 1024;
export const outputMayBeCut = (stdout) => boolean;            // UTF-8 位元組數 >= OUTPUT_LIMIT
export const foldPath = (text) => string;                      // NFD → lower → upper → lower → ς→σ → NFC
export function pathClashes(untracked, { paths, gitlinks });   // → { clashes: string[], expand: string[] }，回傳的是原始字串
export const clip = (text, max) => string;                     // 超過 max 截斷加 "…"
export const resetArgs = (mode, hash) => ["reset", `--${mode}`, hash];
export const dropArgs = (hash) => ["rebase", "--merge", "--no-autostash", "--onto", `${hash}^`, hash];
export const rebaseOntoArgs = (remoteHash, local) => ["rebase", "--merge", "--no-autostash", remoteHash, local];
export function forcePlan(plan);                               // steps[0] 的 "switch" 後插入 "--discard-changes"，其餘不變
export function dropLocalPlan({ local, remote, localHash, remoteHash });  // design D6 的計畫，含 targets、moves、expect、note
export function protectedIn(names, remotes);                   // → 第一個受保護的遠端分支短名稱或 null；略過 */HEAD
export function commitMenuState(commit, { ancestor, blocked, inProgress, head, drop });
//   drop: undefined（還沒回來）| { failed: true } | { ancestor, protectedBy, mergesAfter }
//   多回傳 reset 與 drop（{ disabled, reason }）
export const discardedRef = (op, token) => `refs/aidea/discarded/${op}-${token}`;
export function discardedInfo(refname);                        // → { op, token } 或 null；op 只認 reset、checkout
export function classifyBackups(apply, discarded);             // → { backups, discarded, duplicates, backupConflicts }
export const backupsBlocked = (state) => boolean;              // backupsUnknown || duplicates.length || backupConflicts.length
export function backupsFingerprint(state);                     // → string；duplicates 與 backupConflicts 合併成 ref/雜湊配對，含 backupsUnknown
export function pickAutoRestore(state);                        // → 要自動放回的 saved 備份或 null
export function noticeDisabled(button, { busy, inProgress, backupsBlocked });  // → boolean
```

既有的改動：`BACKUP_REF` 的操作名稱加 `reset`、`checkout`；`detachPlan`、`newBranchPlan`、`checkoutPlan` 的每種計畫多帶 `targets`（完整 ref 或雜湊，兩步的計畫兩個）；`remoteCheckoutPlan` 在 `ahead > 0` 時回傳 `{ choose: { local, remote, ahead, localHash, remoteHash } }`；`parseScript` 認得 `{ "reset": "soft"|"mixed"|"hard"|"keep"|null }` 與 `{ "confirm": true|false }`。

- [ ] **Step 1: 寫失敗的測試（`tests/git.test.mjs`）**，照 design D9 第一項的清單，每一項一個 `test`。必須有的斷言：
  - `foldPath`：`foldPath("s") === foldPath("ſ")`、`"σ"`／`"ς"`、`"ß"`／`"ss"`、`"ẞ"`／`"ss"`、`"ΑΣ"`／`"ας"`、`"é"`／`"é"`、`"Name"`／`"name"` 相同；`"a"`／`"b"` 不同。
  - `outputMayBeCut`：`"a".repeat(OUTPUT_LIMIT)` 為真、`OUTPUT_LIMIT - 1` 個為假；三位元組的字元以位元組計（`"檔".repeat(Math.ceil(OUTPUT_LIMIT / 3))` 為真）。
  - `pathClashes`（design D3b 第 3 點的每一條規則各一例）：同名檔案；未追蹤檔案 `a` 對目標 `a/b`；目標 `a` 對未追蹤 `a/b` 與資料夾項目 `a/`；資料夾項目 `dir/` 底下有目標 `dir/x` → `expand: ["dir/"]`；無關路徑 → 兩個都空；只差大小寫與 `ſ`；`gitlinks: ["sub"]` 時未追蹤檔案 `sub` 與 `sub` 的上層檔案擋路、資料夾項目 `sub/` 不擋、資料夾項目 `a/` 對 `gitlinks: ["a/sub"]` 要展開；回傳的是未追蹤那邊的原始字串。
  - `commitMenuState`：`reset` 兩個停用原因與其餘可用（含 HEAD 分離、選的就是 HEAD）；`drop` 照 design D1 表格由上到下每一列一個案例，再加兩個優先順序案例（合併提交且 HEAD 分離 → 第一列的原因；`drop: { failed: true }` → `Could not check the commit`）。
  - `protectedIn(["origin/HEAD", "origin/feature", "origin/main"], ["origin"]) === "origin/main"`；遠端名稱含 `/`；都不受保護回 `null`。
  - `forcePlan`：第一步是 `["switch", "x"]`、`["switch", "--detach", h]`、`["switch", "-c", n, s]`、`["switch", "--no-track", "-C", l, h]` 各一例，`--discard-changes` 緊接在 `"switch"` 後；第二步不變；原計畫物件不被改動。
  - `dropLocalPlan`：`steps` 等於 `[["switch", "--no-track", "-C", local, remoteHash]]`、`targets: [remoteHash]`、`moves: local`、`expect: { local: localHash, remote: remoteHash }`、`note` 含原本的短雜湊。
  - 各計畫的 `targets`：本地分支 `["refs/heads/<名稱>"]`、標籤與遠端分支是完整 ref、`detachPlan(h).targets` 等於 `[h]`、`newBranchPlan(n, s).targets` 等於 `[s]`、同名本地分支落後遠端是兩個。
  - `remoteCheckoutPlan`：`ahead > 0` 回 `choose` 且沒有 `steps`；相同與落後的結果與改動前相同。
  - `backupInfo("refs/aidea/apply/applying/reset-x")`、`discardedInfo`（認得與不認得各一例）。
  - `classifyBackups`：正常；同代號同雜湊 → `duplicates`；同代號不同雜湊 → `backupConflicts`；後兩類不在 `backups`、`discarded`；排序不變。
  - `backupsBlocked`：三種為真、全空為假。`backupsFingerprint`：同一對 ref 在 `duplicates` 與在 `backupConflicts` 指紋相同；`backupsUnknown` 真假不同；清單不同就不同。
  - `pickAutoRestore`：最前面是 `saved` 的 `merge` → 回它；有進行中的操作、`backupsBlocked`、最前面不是 `saved`、操作名稱是 `reset`／`checkout` → `null`。
  - `noticeDisabled`：沒標 `safe` 的在 `inProgress` 時停用；標 `safe` 的在 `inProgress` 時可用；`writes: true` 的按鈕在 `backupsBlocked` 時即使標了 `safe` 也停用；`busy` 時全部停用。
  - `clip("abc", 40) === "abc"`、41 個字 → 40 個字加 `…`。`resetArgs`、`dropArgs`、`rebaseOntoArgs` 的確切陣列。
  - `parseScript`：兩個新步驟合法；`{ "reset": "bogus" }`、`{ "confirm": "yes" }` 回報錯誤。
- [ ] **Step 2: 寫失敗的測試（`tests/gitscript.test.mjs`）**：`scriptSnapshot` 帶兩份 `discarded/` 備份的提示列時只有一組 `Restore Changes`／`Delete Backup`；訊息區的新按鈕（`Force Checkout`、`Hard Reset`、`Don't Reset`、`Undo`、`Rebase onto Remote`、`Drop Local Commits`、`Cancel`）依 `noticeDisabled` 的結果出現在快照；既有每個按鈕（`Smart Checkout`、`Don't Checkout`、`Keep Changes`、`Roll Back`、`Show Files`、`Stash Changes and Retry`）在 `inProgress` 與 `backupsBlocked` 時的停用狀態各一個斷言。快照不加欄位。
- [ ] **Step 3: 跑測試確認失敗**：`node --test tests/git.test.mjs tests/gitscript.test.mjs`，新測試因為找不到匯出而失敗。
- [ ] **Step 4: 實作**。`pathClashes` 先把兩邊都過 `foldPath` 再比；上層關係用「折疊後的字串加 `/` 是另一個的開頭」判斷。
- [ ] **Step 5: 跑測試確認通過**：同一個指令全過；`node --check mods/aidea/git.js`。
- [ ] **Step 6: Commit**：`git add mods/aidea/git.js tests/git.test.mjs tests/gitscript.test.mjs`，訊息 `feat(git): 重設、丟提交與備份分類的判斷`。

---

### Task 2: 流程（`gitflow.js`）

**Files:**
- Modify: `mods/aidea/gitflow.js`
- Test: `tests/gitflow.test.mjs`

**滿足**：spec `git-reset-drop` 六條與 `git-checkout` 兩條的 git 行為；design D3、D3a、D3b、D3c、D4、D5、D6、D7。

**Interfaces**

Consumes（Task 1）：`resetArgs`、`dropArgs`、`rebaseOntoArgs`、`forcePlan`、`pathClashes`、`outputMayBeCut`、`literal`、`discardedRef`、`discardedInfo`、`backupRef`、`backupInfo`、`protectedIn`。

Produces：

```js
export async function freshStart(run, head, isDir);
//   → { ok: true } | { ok: false, outcome: "moved" | "not-clean" | "failed", failed? }
export async function readBackupRefs(run);    // → { ok: true, items } | { ok: false, failed }
export async function readDiscarded(run);     // 同上；items 是 { ref, hash, op, token }
export async function reconcileDuplicates(run, duplicates);   // → { settled, conflicts }
export async function untrackedInTheWay(run, target);
//   → { ok: true, paths: [] } | { ok: true, paths: [...] } | { ok: false, failed }
export async function settleDiscard(run, backup, head);       // → { kept: boolean }
export async function resetTo(run, { hash, mode, head, token }, isDir);
//   outcome: "done" | "moved" | "not-clean" | "untracked" | "blocked" | "failed"；done 帶 was、backup
export async function forceCheckout(run, plan, { head, token }, isDir);
//   outcome: "done" | "moved" | "not-clean" | "changed" | "untracked" | "failed"；帶 backup、switched、head
export async function restoreDiscarded(run, backup, isDir);   // 結果形狀同 restoreChanges
export async function deleteDiscarded(run, backup);           // update-ref -d <ref> <hash>
export async function dropChecks(run, { branch, hash }, isDir);   // → { ok: true, oldHead } | { ok: false, reason }
export async function undoDrop(run, { oldHead, newHead, branch }, isDir);
//   outcome: "done" | "changed" | "staged" | "failed"
export async function refsUnchanged(run, { local, remote, localHash, remoteHash });  // → boolean（D6 每次動手前）
```

既有的改動：`sameAsBackup` 從 `smartCheckout` 抽成檔案內共用的函式（`smartCheckout` 行為不變）；`settleApplying` 對操作名稱是 `reset`、`checkout` 而且工作目錄沒變的備份搬回 `discarded/`，回 `outcome: "discarded"`；`runPlan` 對 `switch` 步驟加 `-c submodule.recurse=false`。

- [ ] **Step 1: 寫失敗的測試**，照 design D9 `tests/gitflow.test.mjs` 的清單逐項，粗體的每一項都要有。沿用檔案裡既有的 `makeRun`、`git`、`write`、`read`、`commitAll`。分成這幾組：
  - `freshStart`：HEAD 相同通過；兩個分支指向同一個提交、換到另一個 → `moved`；`MERGE_HEAD` 存在但沒有未合併檔 → `not-clean`；`refs/aidea/apply/applying/…` 存在 → `not-clean`；讀 `apply/` 的指令失敗（包一層 `run`，對 `for-each-ref … refs/aidea/apply/` 回 `{ code: -1 }`）→ `failed`。
  - `untrackedInTheWay` 與 `resetTo("hard")`：design D9 `resetTo` 那一項裡所有拒絕與通過的情況；每個拒絕的案例都斷言分支沒動、擋路的檔案逐位元組不變、沒有留下 `refs/aidea/discarded/` 的 ref。`ſ` 對 `s` 先探測暫存目錄是否把兩者當成同一個檔案，不是就 `t.skip`。子模組的案例用第二個暫存 repo 當子模組（`git -c protocol.file.allow=always submodule add`）。輸出達到上限的案例用包一層的 `run` 把 `ls-tree` 的 `stdout` 換成 `"a".repeat(OUTPUT_LIMIT)`、`code: 0`。
  - `resetTo` 其餘：四種模式之後的索引與工作目錄；`hard` 有修改時備份在 `refs/aidea/discarded/reset-<代號>`、含已暫存的內容；乾淨時沒有備份；`keep` 被已追蹤的修改擋住 → `blocked` 且沒有備份；`keep` 被未追蹤的檔案擋住 → `failed`；`submodule.recurse=true` 而且子模組裡有修改 → 重設後還在。
  - `forceCheckout`：design D9 那一項全部。hook 的案例寫一個 `exit 1` 的 `.git/hooks/post-checkout`；`-1` 的案例用包一層的 `run`；`plan.targets` 缺漏或空陣列 → `failed`，沒有跑任何 `switch`。
  - 備份：`restoreDiscarded` 的每個分支（成功、被擋住回 `discarded/`、衝突到 `restoring/`、含只存在索引裡的內容另存 stash、搬 ref 第二步失敗）；`discarded/` 的備份在之後的 merge 衝突 `endOp(…, "abort")` 與 `continueOp` 之後還在原處；`readBackupRefs`／`readDiscarded` 失敗回 `ok: false`；`reconcileDuplicates` 成功後只剩 `apply/`、接著 `settleApplying` 回 `discarded`、最後只剩一個 `discarded/` 的 ref；刪除失敗 → 在 `conflicts`、兩個 ref 與雜湊都不變；雜湊不同的一對不交給 `reconcileDuplicates`（由 `classifyBackups` 排除）時兩個 ref 都不變；`deleteDiscarded` 在備份已被換掉時不刪。
  - `dropChecks` 與丟提交（`applyChange`／`applyWithChangesSaved` 配 `dropArgs`）：中間的提交、HEAD 那個提交、衝突後 `Abort`、被修改擋住後以 `saved` 重做、受保護分支追上來、換了分支。
  - `undoDrop`：成功（帶著未暫存的修改）、HEAD 已移動 → `changed`、有只存在索引裡的修改 → `staged` 且索引不變、有操作進行中 → `changed`。
  - D6：`rebaseOntoArgs` 從別的分支出發，完成後在本地分支上；衝突後 `Abort` 在本地分支上、它回到原本的提交；收起修改後重做再 `Abort`，修改放回在本地分支上。`dropLocalPlan` 用 `runPlan` 跑完：本地分支指向 `remoteHash`；本地分支就是目前分支時；本地分支原本追蹤別的遠端分支、原本沒有上游、`branch.autoSetupMerge=false` 三種，操作前後 `git config --get branch.<本地>.remote` 與 `.merge` 相同。`refsUnchanged` 在任一 ref 變了時回 `false`。
- [ ] **Step 2: 跑測試確認失敗**：`node --test tests/gitflow.test.mjs`。
- [ ] **Step 3: 實作**，照 design D3、D3a、D3b、D3c、D4、D5、D7 的步驟順序。`moveDiscarded` 往 `applying/` 的方向建立時帶 `""` 舊值，退回的方向不帶。`untrackedInTheWay` 展開只做一輪。
- [ ] **Step 4: 跑測試確認通過**：`node --test tests/gitflow.test.mjs`，既有的測試也全過；`node --check mods/aidea/gitflow.js`。
- [ ] **Step 5: Commit**：`git add mods/aidea/gitflow.js tests/gitflow.test.mjs`，訊息 `feat(gitflow): 重設、Force Checkout、丟提交與被丟掉的修改的備份`。

---

### Task 3: 面板（`gitactions.js`、`gitview.js`、`gitscript.js`）

**Files:**
- Modify: `mods/aidea/gitactions.js`、`mods/aidea/gitview.js`、`mods/aidea/gitscript.js`

**滿足**：spec 兩份裡所有畫面上的訊息與按鈕；design D1（選單與 `queryAncestry`）、D2（面板這邊）、D3 的訊息、D3a、D4、D5、D6、D7、D8。

**Interfaces**

Consumes：Task 1 與 Task 2 的全部匯出。視窗的 props 與答案（Task 4 照這個做）：

```js
openOverlay({ mod: "aidea", kind: "dialog", frame: "none", width: 560, height: 380,
  props: { view: "reset", token, branch, head, hash, subject, author, mode } });
// 答案：shared "aidea.reset" = { token, mode, at }；確認視窗沿用 shared "aidea.confirm" = { token, at }
```

- [ ] **Step 1: 選單與查詢（D1）**。`renderGitMenu` 的提交選單照 D1 的順序六項；`commitMenuState` 傳 `head: repo.head` 與 `drop`。`queryAncestry` 照 D1「丟提交的查詢」：三個結果都回來才一次寫 `repo.ancestry[鍵] = { ancestor, protectedBy, mergesAfter }`，任何指令失敗不寫快取、這一次以 `{ failed: true }` 顯示；`ancestryOf` 的每個呼叫端改讀 `.ancestor`（cherry-pick 的判斷、`gitscript.js` 的等待）。`gitview.js` 的 `refresh` 在 refs 的輸出與上次不同時清掉 `repo.ancestry`。
- [ ] **Step 2: 答案的接收（D2）**。`GitView` 加 `takeAnswers(cx)`，在 `render` 開頭呼叫：讀 `shared("aidea.reset")` 與 `shared("aidea.confirm")`，用 `tree.js` 的 `answersDelete` 比對 `view.pending`；相符就清掉 `pending`、用 `pending.root` 從 `this.repos` 找 repo 再分派（`reset` → 重設流程並記 `view.resetMode`；`drop` → `dropFlow`；`deleteBackup` → 刪除）。`show` 的保留清單加上 `view.pending?.root`。`view.scripting` 為真時點這兩個選單項目只記 `pending`、不開視窗。
- [ ] **Step 3: 重設（D3）**。`act` 的 `reset` 分支記 `pending` 並開視窗。答案回來後過 `locked`，`begin`／`guarded` 呼叫 `resetTo`，六種結果的訊息逐字照 D3「面板的訊息」；`blocked` 的按鈕 `Hard Reset`（以同一個 `head` 重跑）與 `Don't Reset`（`safe`）。
- [ ] **Step 4: 備份的讀取與提示列（D3a 第 5–7 點）**。`loadState` 改用 `readBackupRefs` 與 `readDiscarded`：兩邊都成功才交給 `classifyBackups`；任一失敗回 `backupsUnknown: true`、`backupsError` 與四個空清單。`withText` 的指紋加上 `backupsFingerprint(state)`。`applyState` 寫 `repo.backupsUnknown`、`repo.backupsError`；`backupsUnknown` 時四個清單保留面板原有的。`inProgress(repo)` 加上 `backupsBlocked(repo)`。`settleLoaded`：`backupsUnknown` 時什麼都不做；否則在 `view.busy` 鎖內先 `reconcileDuplicates`（失敗的一對移進 `backupConflicts`），再對 `backups` 裡每一份 `applying/` 跑 `settleApplying`，`outcome: "discarded"` 時把它從 `backups` 移到 `discarded` 並清掉 `uncertainHash` 相符的訊息。`progressPanel` 先看 `backupsBlocked(repo)`：成立就只顯示 `Could not read the backups.` 加 git 原文，或 `Two backups share the name <操作>-<代號>.` 那一段，沒有按鈕；否則照 D3a「讀取與顯示」畫最新一份的 `Restore Changes`／`Delete Backup` 與 `Older discarded changes:` 那一行。`Restore Changes` 用自己的 `begin`／`guarded` 呼叫 `restoreDiscarded` 再交給 `showRestored`。`Delete Backup` 記 `pending = { kind: "deleteBackup", … }` 並開確認視窗（標題、內容、按鈕照 D3a）。`afterSequence` 用這一次 `loadState` 的結果呼叫 `pickAutoRestore`；回 `null` 而且是因為 `backupsBlocked` 時加 D3a 第 4 點的那一行。`doneFlow`、`stashFlow` 開頭加 `backupsBlocked(repo)` 就返回。
- [ ] **Step 5: `Force Checkout`（D4）**。`runSteps` 被已追蹤檔案的修改擋住時按鈕是 `Smart Checkout`、`Don't Checkout`、`Force Checkout`（說明文字 `Checkout and overwrite local changes`）；計畫帶 `moves` 時沒有 `Smart Checkout`。按下後呼叫 `forceCheckout(run, plan, { head, token }, isDir)`，`head` 是訊息出現時記下的 HEAD 身分；結果訊息照 D4。
- [ ] **Step 6: 丟提交（D5）**。`runApply` 拆成「執行並回傳結果」與 `showApplied`，既有呼叫端行為不變。`dropFlow(view, cx, repo, request, { saved })` 照 D5 的三步與結果表；`Stash Changes and Retry` 接回 `dropFlow(…, { saved: true })`。`Undo` 呼叫 `undoDrop`，訊息照 D5。
- [ ] **Step 7: 遠端分支的三選一（D6）**。`checkout()` 先看 `plan.choose`：不切換，訊息區的標題、內容與三個按鈕逐字照 D6。`Rebase onto Remote` → `rebaseOntoFlow(view, cx, repo, request, { saved })`；`Drop Local Commits` → `dropLocalPlan` 交給 `runSteps`。兩者按下時與每次重試前先 `refsUnchanged`，變了就顯示 D6 的那句。出發的分支不是 `<本地>` 時 `Stash Changes and Retry` 的說明文字加 `Your changes will be put back on <本地>.`
- [ ] **Step 8: 按鈕的停用（D7）**。`noticeButtons` 改用 `noticeDisabled`；不動 repo 的按鈕標 `safe`，`Keep Changes`／`Roll Back` 標 `safe` 與 `writes`，它們的處理函式開頭自己檢查 `backupsBlocked(repo)`。
- [ ] **Step 9: git-script（D8）**。`gitscript.js` 處理 `reset` 與 `confirm` 步驟：沒有對應的 `view.pending` 就回報錯誤；有就等同視窗送出答案（`reset: null`、`confirm: false` 等同取消）。新按鈕走既有的 `button` 步驟。
- [ ] **Step 10: 驗證**：`node --check` 三個檔；`git add` 之後 `HERDR_APP_HOME=<暫存目錄> scripts/install.sh --no-check` 裝到暫存的 home，再對它跑 `herdr-app check <暫存 home>/mods/aidea`（不碰真正的 Herdr）；Global Constraints 的測試指令全過。
- [ ] **Step 11: Commit**：`git add mods/aidea/gitactions.js mods/aidea/gitview.js mods/aidea/gitscript.js`，訊息 `feat(agita): 重設、Force Checkout、Drop Commit 與遠端切換的三選一`。

---

### Task 4: `Git Reset` 視窗（`resetview.js`、`main.js`）

**Files:**
- Create: `mods/aidea/resetview.js`
- Modify: `mods/aidea/main.js`

**滿足**：spec `git-reset-drop`「把目前分支重設到某個提交」裡視窗的部分；design D2。

**Interfaces**：Consumes Task 3 的 props 與答案格式、`git.js` 的 `clip`。Produces：`export class ResetView`，`main.js` 在 `props.view === "reset"` 時建立它（與既有的 `view: "confirm"` 同一處）。

- [ ] **Step 1: 寫視窗**，以 `mods/aidea/confirmview.js` 為範本（開啟時取得焦點、按鍵處理後 `stop_propagation()`）。內容、四個選項的名稱與說明、按鈕逐字照 D2；第一行用 `clip(subject, 40)`，HEAD 分離時開頭是 `HEAD (<短雜湊>)`。初始選項取 `props.mode`。鍵盤：上下鍵、`s`／`m`／`h`／`k`、Enter、Esc。選項列用 `.id()`，選到的用面板的選取底色，其餘有 hover 底色。`Reset`：`setShared("aidea.reset", { token, mode, at: Date.now() })` 後關閉；`Cancel`：只關閉。視窗不執行 git。
- [ ] **Step 2: 接上 `main.js`**。
- [ ] **Step 3: 驗證**：`node --check mods/aidea/resetview.js mods/aidea/main.js`；`git add` 新檔後照 Task 3 Step 10 的做法裝到暫存 home 跑 `herdr-app check`。
- [ ] **Step 4: Commit**：訊息 `feat(agita): Git Reset 視窗`。

---

### Task 5: 文件

**Files:**
- Modify: `docs/spec.md`、`docs/internals.md`、`RECIPE.md`、`README.md`、`AGENTS.md`

**滿足**：tasks 5.1、5.2；AGENTS.md「改動時要同步的地方」。

- [ ] **Step 1: `docs/spec.md`**。新條目接在現有 GP 編號之後、全部標〔未驗證〕：`Git Reset` 視窗與四種模式、`Hard` 的備份與未追蹤檔案檢查、被丟掉的修改的提示列（`Restore Changes`／`Delete Backup`、同名備份、讀取失敗）、`Keep` 被擋住、`Force Checkout`、`Drop Commit` 的停用原因與結果、`Undo`、遠端分支的三選一（含 `Abort` 之後人在本地分支上）。改寫 GP-39（領先時改成詢問）與 GP-48（多了 `Force Checkout`）。移除 KI-34。新的 KI：design Non-Goals 裡不做的項目、子模組位置檢查只涵蓋 `Hard` 重設與 `Force Checkout`、`foldPath` 是近似、路徑清單達 7 MiB 時拒絕、受保護分支只看本地的追蹤分支。
- [ ] **Step 2: `docs/internals.md`**。與 JetBrains 的差異表（design D0）；`refs/aidea/discarded/` 的用途、與 `apply/` 的關係、怎麼從終端機取回（`git stash apply <雜湊>`）與清掉；備份讀取失敗與同名備份的處理；12.12 補上 `reset` 與 `confirm` 兩個步驟。
- [ ] **Step 3: 其餘**。`RECIPE.md`：模組清單加 `resetview.js`、`view: "reset"` 的 props、新的 ref 位置。`README.md` 的 git 面板一節：提交的右鍵選單多了重設與丟提交、被擋住時的 `Force Checkout`、遠端分支的三選一。`AGENTS.md` 的測試說明只在 `gitflow.js` 涵蓋的範圍那一句補上新流程。
- [ ] **Step 4: Commit**：訊息 `docs: git-discard-ops 的規格、內部說明與使用說明`。

---

### Task 6: 安裝與實機確認（控制者與 Kay）

**滿足**：tasks 6.2、6.3；AGENTS.md「做出來的東西要能加進其他 layout」。

開始前停下來問 Kay：安裝會讓開著的編輯器重新載入。

- [ ] **Step 1**：`scripts/install.sh --dry-run` 給 Kay 看，Kay 同意後 `scripts/install.sh`；結束碼 2 先看 Herdr 那邊改了什麼，不直接 `--force`。`herdr-app status` 的 `errors` 是空的。
- [ ] **Step 2**：在 `os.tmpdir()` 底下建丟棄式 repo 與 bare 遠端，用 `herdr-app do aidea.git-script` 走：四種模式的重設（`hard` 帶修改 → 提示列 → `Restore Changes`；另一次 → `Delete Backup` 加 `confirm`）；`keep` 被擋住 → `Hard Reset`；未追蹤檔案擋住的重設；`Checkout` 被擋住 → `Force Checkout`；`Drop Commit` → `Undo`；推送之後同一個提交的 `Drop Commit` 變成停用；遠端分支的 `Rebase onto Remote` 與 `Drop Local Commits`。每一步的 `.git/aidea-script.out.json` 對照 design 的字串。
- [ ] **Step 3**：用一個輸出超過 8 MiB 的 git 指令確認 Herdr 的 `exec` 是拒絕還是回一部分，結果寫進 `docs/internals.md`。
- [ ] **Step 4**：請 Kay 手動確認 `Git Reset` 視窗（點選、上下鍵、字母鍵、Enter、Esc、焦點）與各個新按鈕。
- [ ] **Step 5**：複製 `pixel-hq` 的 layout（先備份到 repo 外、在 `~/.config/herdr-app/AGENTS.local.md` 記一筆），在複製品上確認重設視窗開得出來、位置與大小正常、新選單項目正常；用完刪掉複製品。切換 layout 之前先問 Kay。
- [ ] **Step 6**：把驗證過的 `docs/spec.md` 條目改成〔已驗證〕，沒驗到的維持〔未驗證〕並說明；Commit：訊息 `docs: git-discard-ops 的實機驗證結果`。
