# git-remote-sync Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** agita 可以更新分支、把遠端分支用 merge 或 rebase 拉進目前分支、在面板裡收尾 rebase，並用推送視窗推送與強制推送。

**Architecture:** 參數、解析與判斷放在不匯入任何模組的 `git.js`。會動 repo 的流程分兩個檔：`gitflow.js`（取回、更新、rebase、`cleanStart`）與新的 `gitpush.js`（推送的快照、推送、被拒絕後的更新），都只匯入不含 Herdr 的模組，用真實暫存 repo 加 bare 遠端測。面板的接線在 `gitactions.js`；推送視窗是 `aidea` 這個 mod 的 `view: "push"`（`pushview.js`），由面板用 `openOverlay({ kind: "window" })` 開出，自己執行 git。視窗與面板之間不加鎖，靠「推送用快照的雜湊、送出前重讀、更新前後檢查、更新後不自動推送」。

**Tech Stack:** Herdr mod（JavaScript、gpui-kit）、`node --test`、git（`LC_ALL=C`）。

**Spec:** `openspec/changes/git-remote-sync/`（`proposal.md`、`design.md` 的 D0–D11、`specs/git-remote-sync/spec.md`、`specs/git-apply-changes/spec.md`、`tasks.md`）。`specs/` 在執行期間唯讀；實作與情境衝突時停下來問 Kay。design.md 的 Context 有每個 git 行為的實測結果，實作照它，不要憑記憶改。

自審建議：等級 1（新的操作種類、新檔案、新規格）— 已經過 t1d、t2n 三輪外部審查，Critical 歸零，第三輪的條目已修；Kay 2026-12-10 指示略過自審。

## tasks.md 對應

| Task | tasks.md 項目 | 檔案 |
| --- | --- | --- |
| 1 參數、解析與判斷 | 1.1–1.2；3.4 的 `scriptSnapshot` | `mods/aidea/git.js`、`tests/git.test.mjs` |
| 2 取回、更新、rebase | 2.1–2.2（更新與 rebase 的部分） | `mods/aidea/gitflow.js`、`tests/gitflow.test.mjs` |
| 3 推送的流程 | 2.1–2.2（推送的部分） | 新檔 `mods/aidea/gitpush.js`、新檔 `tests/gitpush.test.mjs` |
| 4 面板 | 3.1–3.4 | `mods/aidea/gitactions.js`、`mods/aidea/gitview.js`、`mods/aidea/gitscript.js`、`tests/gitscript.test.mjs` |
| 5 合併視窗的 rebase 模式 | 4.1 | `mods/aidea/mergeview.js` |
| 6 推送視窗 | 5.1–5.3 | 新檔 `mods/aidea/pushview.js`、`mods/aidea/main.js` |
| 7 文件 | 6.1 | `docs/spec.md`、`docs/internals.md`、`RECIPE.md`、`AGENTS.md` |
| 8 安裝與實機確認 | 7.1–7.5 | 控制者與 Kay；開始前停下來問 Kay |

Task 8 由控制者自己做，不派給子代理。

**偏離（執行時記進 ledger）**：design 把推送的流程放在 `gitflow.js`；`resolveTracking`、快照、推送、`syncReady`、`syncBranch` 改放新檔 `gitpush.js`，因為第 2 組一個 Task 做不完，而兩個 Task 不能改同一個檔。

**中間狀態**：Task 2 會改 `applyChange`、`applyWithChangesSaved`、`restoreChanges`、`continueOp`、`endOp` 的參數，`gitactions.js` 的呼叫端到 Task 4 才改。Task 2、3 期間面板載入會壞，只跑 node 測試；`herdr-app check` 從 Task 4 開始才跑。

## Global Constraints

- 測試指令（Task 3 之後）：`node --test tests/dock.test.mjs tests/find.test.mjs tests/click.test.mjs tests/decl.test.mjs tests/setup.test.mjs tests/tree.test.mjs tests/fsops.test.mjs tests/git.test.mjs tests/gitflow.test.mjs tests/gitpush.test.mjs tests/gitscript.test.mjs tests/merge3.test.mjs` 與 `bash tests/install.test.sh`。Task 1、2 還沒有 `gitpush.test.mjs`，去掉那一個。
- `git.js` 不匯入任何模組。`gitflow.js` 只匯入 `git.js`。`gitpush.js` 只匯入 `git.js` 與 `gitflow.js`。三者都不能出現 Herdr 的 API。
- 流程函式的 `run(args, opts?)` 回傳 `{ code, stdout, stderr }`、不丟例外（-1 是無法執行或逾時）。連遠端的指令走另一個參數 `net`，同樣的介面；面板與視窗傳 `gitRunner(root, { env: ["GIT_TERMINAL_PROMPT=0"], timeout: 120000 })`，測試傳同一個 runner。
- **`isDir`**：`(絕對路徑) => Promise<boolean>`，查不出來丟例外。必填、沒有預設值。問路徑一律 `git rev-parse --path-format=absolute --git-path <名稱>`。`isDir` 丟例外時流程回報 `failed`，不能當成乾淨。
- **完整的 ref**：指令裡的分支一律 `refs/heads/<名稱>`。遠端追蹤分支的名稱只能來自 git（`%(upstream)`、選到的 ref、`resolveTracking`），不可自己拼 `refs/remotes/<遠端>/<名稱>`。
- **merge 與 rebase 的對象是雜湊**：`fetchBranch` 回傳的 `oid`。名稱只拿來顯示。
- **指令原文**：
  - 取回：`git fetch <遠端> refs/heads/<名稱>`；非目前分支：`git fetch <遠端> refs/heads/<名稱>:refs/heads/<本地>`
  - merge：`git merge --no-autostash --no-edit -m "Merge remote-tracking branch '<短名稱>' into <目前分支>" <oid>`
  - rebase：`git rebase --merge --no-autostash <oid>`
  - 推送：`git push --porcelain [--force-with-lease=refs/heads/<名稱>:<追蹤分支的雜湊>] <遠端> <來源雜湊>:refs/heads/<名稱>`
  - 設上游：`git config branch.<分支>.remote <遠端>`、`git config branch.<分支>.merge refs/heads/<名稱>`
  - 沒有上游時算追蹤分支：`git -c branch.<分支>.remote=<遠端> -c branch.<分支>.merge=refs/heads/<名稱> for-each-ref --format=%(upstream) refs/heads/<分支>`
  - 有修改的檔案：`git diff --cached --name-only --no-renames -z` 與 `git diff --name-only --no-renames -z` 的聯集
- **rebase 的兩邊**：stage 2 是對象那一邊，stage 3 是正在搬的自己的提交。`Accept Yours` 取 stage 3，合併視窗左欄是 stage 3。
- **`controls`**：只在 `rebase-merge` 目錄、`head-name`／`onto`／`msgnum`／`end` 都讀得到、`done` 最後一個非空行的第一個字是 `pick`、`git-rebase-todo` 讀得到（空字串算讀得到）而且每個非空非 `#` 行的第一個字都是 `pick` 時為真。面板要不要給按鈕、要不要執行 `Continue`／`Skip`／`Abort` 一律看它。
- 既有的所有測試要保持通過；merge 參數多了 `--no-autostash`，既有測試的期望值跟著改。
- 畫面上的英文字串照 design 原文，一個字都不改。
- 註解只寫為什麼。不可出現工作專案的名稱、路徑或程式碼；範例路徑寫 `/path/to/project`。
- 不要動 `openspec/changes/git-remote-sync/specs/`。不要安裝（`scripts/install.sh`）、不要碰 `~/.config/herdr-app`。

## Review Focus

1. 使用者設了 `rebase.autoStash` 或 `merge.autoStash`：修改不能在沒問過的情況下被收起來（Task 2 的測試）。
2. rebase 停在「衝突已解完、還沒 Continue」時按別的操作：`cleanStart` 要回報不乾淨，不能 `reset --hard`（Task 2）。
3. 推送視窗開著時分支被移動：不能推出清單上沒有的提交（Task 3）。
4. 終端機排的互動式 rebase（後面有 `reword`）：面板不能給 `Continue`（Task 1 的 `rebaseProgress`、Task 2 的真實 repo 測試）。
5. fetch 設定特殊的 repo（只對應部分分支、對應到 `refs/remotes/cache/*`）：不能合併舊的位置、不能設錯上游（Task 2、3）。

---

### Task 1: 參數、解析與判斷

**Files:**
- Modify: `mods/aidea/git.js`
- Test: `tests/git.test.mjs`

**Interfaces（Produces，後面的 Task 都用這些名稱）:**

```js
// refs
// REFS_FORMAT 最後多一欄 %(upstream)；parseRefs 的每個 ref 多 tracking（完整 ref 或 ""）
export const upstreamConfigArgs = (branch) => [[...READ, "config", "--get", `branch.${branch}.remote`], [...READ, "config", "--get", `branch.${branch}.merge`]];
export function parseUpstream({ remote, merge, tracking })   // → { remote, name, tracking } | { local: true } | null
export const fetchBranchArgs = (remote, name) => ["fetch", remote, `refs/heads/${name}`];
export const fetchIntoArgs = (remote, name, local) => ["fetch", remote, `refs/heads/${name}:refs/heads/${local}`];
export const mergeOidArgs = (oid, short, current)            // Global Constraints 的 merge 原文
export const rebaseArgs = (oid) => ["rebase", "--merge", "--no-autostash", oid];
export const changedFilesArgs = () => [["diff", "--cached", "--name-only", "--no-renames", "-z"], ["diff", "--name-only", "--no-renames", "-z"]];
export const gitPathArgs = (name) => [...READ, "rev-parse", "--path-format=absolute", "--git-path", name];

// rebase 進行中
export const REBASE_FILES = ["head-name", "onto", "msgnum", "end", "stopped-sha", "done", "git-rebase-todo"];
export function rebaseProgress(files, refs, { apply = false } = {})
// files: { "head-name": string|null, … }；→ { branch, onto, step, total, commit, controls }
// 讀不到的欄位是 null；apply 為真時 controls 一律 false
export const rebaseTitle = (p) => `Rebasing ${p.branch} onto ${p.onto} · ${p.step}/${p.total}`;
// progressState 多收 rebase（rebaseProgress 的結果或 null）：kind 是 "rebase" 時把它的六個欄位展開在回傳值上，沒有就 controls: false

// 選單
export function syncMenuState(ref, { head, blocked, inProgress, remotes })
// 本地分支 → { update: { disabled, reason }, push: { disabled, reason } }
// 遠端分支 → { pullMerge: { label, disabled, reason }, pullRebase: { label, disabled, reason } }
export function pullLabel(branch, how, max = 62)   // how: "Merge" | "Rebase"
export const menuWidth = (labels) => Math.min(480, Math.max(260, Math.max(0, ...labels.map((l) => l.length)) * 7 + 40));

// 推送
export const PROTECTED_BRANCHES = ["main", "master"];
export function pushTarget({ branch, upstream, remotes })   // upstream 是 parseUpstream 的結果；→ { remote, name, setUpstream } | null（沒有遠端）
export const trackingQueryArgs = (branch, target)            // Global Constraints 的 -c 原文
export const pushUrlArgs = (remote) => [[...READ, "remote", "get-url", "--push", "--all", remote], [...READ, "remote", "get-url", remote]];
export const aheadBehindArgs = (trackingOid, source) => [...READ, "rev-list", "--left-right", "--count", `${trackingOid}...${source}`];
export function parseAheadBehind(stdout)                     // "2\t3\n" → { behind: 2, ahead: 3 }
export const PUSH_LIST_MAX = 500;
export function pushLogArgs(source, { trackingOid = null, remote })  // 既有 LOG_FORMAT；-n 501；有 trackingOid 用 `${trackingOid}..${source}`，沒有用 source --not `--remotes=${remote}/*`；結尾 "--"
export function pushArgs({ remote, name, source, lease = null })
export function parsePush(stdout, code, name)
// → { ok: true, flag: " " | "*" | "=" | "+" } | { ok: false, reason: "fetch first" | "non-fast-forward" | "stale info" | "failed to lock" | "other" }
export function pushState({ branch, remote, name, source, trackingOid, ahead, behind, isNew, separatePush })
// → { kind: "new" | "same" | "ahead" | "diverged" | "behind", line: string|null, push: { disabled, reason }, force: { disabled, reason } }
export const setUpstreamSteps = (branch, target) => [["config", `branch.${branch}.remote`, target.remote], ["config", `branch.${branch}.merge`, `refs/heads/${target.name}`]];
```

另外改既有的：`mergeArgs` 的兩個回傳值與 `remoteCheckoutPlan` 的 `merge --ff-only` 都在 `"merge"` 後面加 `"--no-autostash"`；`blockedBy` 認 rebase 的兩句並回 `"tracked"`；`BACKUP_REF` 的操作名稱加 `rebase`；`conflictIdentity(entry, "rebase")` 的左右同 `restore`；`resolveArgs(path, "rebase")` 同 `accept`（`git add`）；`scriptSnapshot` 的 `progress` 在 rebase 時多 `step`、`total`、`controls`。`sequenceArgs("rebase", "continue")` 既有的實作已經會回 `["rebase", "--continue"]`，只補測試。

**規則（測試要釘住的值）:**

- `parseUpstream`：`remote === "."` → `{ local: true }`；`merge` 不以 `refs/heads/` 開頭、`remote` 空、`tracking` 空 → `null`；否則 `name` 是 `merge` 去掉 `refs/heads/`。
- `syncMenuState` 的原因字串：`Another operation is running`、`Finish the operation in progress first`（既有兩句，`blocked` 優先）、`No tracking branch`（`ref.tracking` 是空的）、`Tracks a local branch`（`ref.tracking` 以 `refs/heads/` 開頭）、`No remotes`（`remotes` 是空的）、`Check out a branch first`（`head.kind === "detached"`）、`The current branch has no commits yet`（`head.kind === "unborn"`）。`Push…` 的檢查順序：忙碌、進行中、`No remotes`、`Tracks a local branch`；沒有上游時 `Push…` 不停用。遠端分支就是目前分支的上游時兩個 Pull 不停用。
- `pullLabel("main", "Merge")` → `Pull into 'main' Using Merge`。整句超過 `max` 時把分支名稱縮成 `前段…後段`，使整句剛好 `max` 個字，結尾的 `Using Merge`／`Using Rebase` 完整保留。
- `rebaseProgress`：`branch` 是 `head-name` 去掉 `refs/heads/`，其他值（`detached HEAD`）原樣；`onto` 先找 `hash` 相同的遠端追蹤分支的 `short`，再找本地分支，都沒有就是前 7 碼；`step`／`total` 是數字；`commit` 是 `stopped-sha` 去掉空白或 `null`；`controls` 照 Global Constraints。
- `pushState`（`remote/name` 寫成 `<遠端>/<名稱>`）：

  | 條件 | kind | line | push.disabled | force.disabled |
  | --- | --- | --- | --- | --- |
  | `isNew` | `new` | `null` | 否 | 是（`reason: null`） |
  | `source === trackingOid` | `same` | `Everything is up to date` | 是 | 是 |
  | `ahead > 0 && behind === 0` | `ahead` | `null` | 否 | 依保護 |
  | `ahead > 0 && behind > 0` | `diverged` | `<遠端>/<名稱> has <n> commit(s) that are not in <分支>.` | 否 | 依保護 |
  | `ahead === 0 && behind > 0` | `behind` | `Nothing to push. <遠端>/<名稱> has <n> commit(s) that are not in <分支>.` | 是 | 依保護 |

  `<n> commit(s)` 用既有的 `plural` 寫法（`1 commit`、`2 commits`）。保護：`PROTECTED_BRANCHES.includes(name)` → `disabled: true, reason: 'Force push to "<名稱>" is prohibited.'`。`separatePush` 為真時 `same` 與 `behind` 的 `push.disabled` 是否。
- `parsePush`：一行是 `<旗標>\t<來源>:<目標>\t<摘要>`；只看第二欄以 `:refs/heads/<名稱>` 結尾的行。剛好一行、旗標是 ` `／`*`／`=`／`+` 而且 `code === 0` → `ok: true`。旗標 `!` → 從摘要的括號取原因，不在四種之內是 `other`。其餘（沒有那一行、不只一行、`code !== 0` 而旗標是成功）→ `{ ok: false, reason: "other" }`。

- [ ] **Step 1: 寫失敗的測試**（`tests/git.test.mjs`，每個上面的函式一個 `test`，名稱用函式名）。必須包含的斷言：

```js
assert.deepEqual(parseUpstream({ remote: "origin", merge: "refs/heads/main", tracking: "refs/remotes/origin/main" }), { remote: "origin", name: "main", tracking: "refs/remotes/origin/main" });
assert.deepEqual(parseUpstream({ remote: ".", merge: "refs/heads/main", tracking: "refs/heads/main" }), { local: true });
assert.equal(parseUpstream({ remote: "origin", merge: "refs/tags/v1", tracking: "" }), null);
assert.deepEqual(rebaseArgs("abc"), ["rebase", "--merge", "--no-autostash", "abc"]);
assert.deepEqual(mergeOidArgs("abc", "origin/main", "main"), ["merge", "--no-autostash", "--no-edit", "-m", "Merge remote-tracking branch 'origin/main' into main", "abc"]);
assert.equal(blockedBy("error: cannot rebase: You have unstaged changes.\n"), "tracked");
assert.equal(blockedBy("error: cannot rebase: Your index contains uncommitted changes.\n"), "tracked");
assert.deepEqual(pushArgs({ remote: "origin", name: "topic", source: "aaa", lease: "bbb" }), ["push", "--porcelain", "--force-with-lease=refs/heads/topic:bbb", "origin", "aaa:refs/heads/topic"]);
assert.deepEqual(parsePush("To ../r.git\n*\taaa:refs/heads/topic\t[new branch]\nDone\n", 0, "topic"), { ok: true, flag: "*" });
assert.deepEqual(parsePush("To ../r.git\n!\taaa:refs/heads/topic\t[rejected] (fetch first)\nDone\n", 1, "topic"), { ok: false, reason: "fetch first" });
assert.deepEqual(parsePush("To a\n \taaa:refs/heads/topic\tx..y\nDone\nTo b\n!\taaa:refs/heads/topic\t[rejected] (non-fast-forward)\nDone\n", 1, "topic"), { ok: false, reason: "other" });
assert.deepEqual(parsePush("To a\n \taaa:refs/heads/topic\tx..y\nDone\n", 1, "topic"), { ok: false, reason: "other" });
assert.equal(pullLabel("main", "Rebase"), "Pull into 'main' Using Rebase");
const long = pullLabel("feature/a-very-long-branch-name-for-testing-the-menu-width", "Merge", 40);
assert.equal(long.length, 40); assert.ok(long.endsWith("' Using Merge")); assert.ok(long.includes("…"));
assert.equal(menuWidth(["Checkout"]), 260); assert.equal(menuWidth(["x".repeat(100)]), 480);
```

  `rebaseProgress` 的案例：一般（`done` 是 `pick aaa # one\n`、todo 是 `pick bbb # two\n`）→ `controls: true`；todo 是 `""` → `true`；todo 是 `null` → `false`；todo 含 `reword bbb # two` → `false`；`done` 最後一行是 `edit …`／`exec false`／`reword …` → `false`；todo 只有 `# comment` 行 → `true`；缺 `onto` → `false`；`apply: true` → `false`；`head-name` 是 `detached HEAD`；`onto` 對到遠端追蹤分支、對到本地分支、對不到。`pushState` 的五列各一個，加受保護、加 `separatePush`。`syncMenuState` 的每一個原因各一個。`parseRefs` 多一欄 `tracking`（既有的測試資料補一欄）。`conflictIdentity`／`resolveArgs` 的 `rebase`。`backupInfo("refs/aidea/apply/saved/rebase-abc")`。merge 參數與 `remoteCheckoutPlan` 含 `--no-autostash`。

- [ ] **Step 2: 跑測試確認失敗**：`node --test tests/git.test.mjs`，新測試因為函式不存在而失敗。
- [ ] **Step 3: 實作**
- [ ] **Step 4: 跑測試**：`node --test tests/git.test.mjs tests/gitscript.test.mjs` 全過（`gitflow.test.mjs` 裡比對 merge 參數的斷言若因 `--no-autostash` 失敗，也在這個 Task 改掉期望值）。
- [ ] **Step 5: Commit**：`feat(git): 遠端同步的參數、解析與選單狀態`

---

### Task 2: 取回、更新、rebase

**Files:**
- Modify: `mods/aidea/gitflow.js`
- Test: `tests/gitflow.test.mjs`

**Interfaces:**
- Consumes（Task 1）：`gitPathArgs`、`fetchBranchArgs`、`fetchIntoArgs`、`mergeOidArgs`、`rebaseArgs`、`changedFilesArgs`、`upstreamConfigArgs`、`parseUpstream`、`REBASE_FILES`、`rebaseProgress`。
- Produces：

```js
export async function inRebase(run, isDir)        // → { active: boolean } | { failed }；看 rebase-merge 與 rebase-apply
export async function cleanStart(run, isDir)      // 既有的檢查之外，rebase 進行中 → { clean: false }；改成 export
export async function applyChange(run, { op, args, label }, isDir)
export async function applyWithChangesSaved(run, { op, args, label, token }, isDir)
export async function restoreChanges(run, backup, isDir)
export async function continueOp(run, op, { readFile, isDir })
export const endOp = (run, op, action, isDir) => …
export async function readUpstream(run, branch, tracking)   // 跑 upstreamConfigArgs，回 parseUpstream 的結果
export async function fetchBranch(net, run, { remote, name, tracking })
// → { ok: true, oid, short } | { ok: false, reason: "fetch" | "unmapped", failed, short }；short 是 tracking 去掉 refs/remotes/
export async function updateOther(net, run, { remote, name, local })
// → { outcome: "updated" | "up-to-date" | "not-fast-forward" | "failed", failed? }
```

  內部呼叫 `restoreChanges`、`cleanStart` 的既有函式（`finishRestore` 等）若需要 `isDir`，一路多收一個必填參數並在這裡列入報告，Task 4 要照著改呼叫端。

**行為:**

- `attempt(run, op, args, isDir)`：
  - 結束碼 0：`{ outcome: "done", upToDate }`，`upToDate` 是 merge 的輸出含 `Already up to date`、或 rebase 的輸出含 `is up to date`（stdout 與 stderr 都看）。`applyChange` 的結果帶著這個欄位。
  - `op === "rebase"` 而且結束碼不是 0、不是 -1：先 `inRebase`。不在進行中 → 照既有規則（`blockedBy`、其他失敗）。在進行中、有衝突檔案 → `conflicts`；沒有 → `{ outcome: "stopped", failed }`。
  - rebase 被修改擋住時的檔案清單：`changedFilesArgs()` 兩個結果的聯集、去重複。
  - `stoppedEmpty` 只對 `cherry-pick` 與 `revert`。
- `continueOp`：「沒有東西可提交就回 `empty`」只對 `cherry-pick` 與 `revert`；rebase 直接 `--continue`。
- `sequence`（`Continue`／`Skip`／`Abort` 共用）對 rebase：結束碼不是 0、沒有衝突檔案、`inRebase` 為真 → `stopped`。
- `applyWithChangesSaved` 在 `waiting`（停在衝突）之外，rebase 的 `stopped` 也照 `waiting` 處理（備份留在 `saved/`，結束後放回）。
- `fetchBranch`：`net(fetchBranchArgs)` 失敗 → `reason: "fetch"`。成功後 `run(["rev-parse", "FETCH_HEAD"])` 與 `run(["rev-parse", "--verify", "-q", tracking])`，兩個雜湊相同 → `ok`；任何一個讀不到或不同 → `reason: "unmapped"`。
- `updateOther`：`net(fetchIntoArgs)` 成功 → `updated`（輸出含 `up to date` 或 ref 沒有移動 → `up-to-date`：比較前後的 `rev-parse refs/heads/<local>`）。輸出含 `(non-fast-forward)` → `run(["merge-base", "--is-ancestor", "FETCH_HEAD", `refs/heads/${local}`])` 結束碼 0 → `up-to-date`，否則 `not-fast-forward`。其他 → `failed`。

- [ ] **Step 1: 寫失敗的測試**。先加測試用的輔助：`remoteRepo()` 建一個 bare repo、一個工作用的 clone（設好 `user.name`／`user.email`，不讀使用者設定，照檔案裡既有的做法）、一個「另一個人」的 clone 用來在遠端製造新提交；`isDir = async (p) => fs.statSync(p, { throwIfNoEntry: false })?.isDirectory() ?? false`。每個測試一個情境：

  1. `fetchBranch`：一般 → `ok`、`oid` 等於遠端的新提交。
  2. `fetchBranch`：`git config remote.origin.fetch +refs/heads/main:refs/remotes/origin/main`，`refs/remotes/origin/topic` 是舊的 → `reason: "unmapped"`，`refs/remotes/origin/topic` 沒有變。
  3. `fetchBranch`：遠端同時有分支 `v1` 與標籤 `v1` → `oid` 是分支的提交。
  4. `updateOther`：可以快轉 → `updated`，`HEAD` 與工作目錄不變；各有新提交 → `not-fast-forward`，分支不動；只領先 → `up-to-date`，分支不動。
  5. rebase 乾淨完成 → `done`，歷史是遠端的提交在前、沒有合併提交；已經是最新 → `done` 而且 `upToDate: true`。
  6. merge 已經是最新 → `upToDate: true`。
  7. rebase 停在衝突 → `conflicts`；`keepSide(run, entry, "theirs", "accept")` 再 `continueOp` → `done`，檔案是**自己提交裡的內容**。
  8. rebase 衝突後 `endOp(run, "rebase", "skip", isDir)` → 那個提交不在歷史裡；`abort` → 分支回到開始前的雜湊、`inRebase` 為假。
  9. 三個提交、第一與第三個衝突：解完第一個 `continueOp` → `conflicts`（停第二次）。
  10. 解成與上游相同的內容後 `continueOp` → `done`（不是 `empty`）。
  11. 未暫存的修改、已暫存的修改各一：`applyChange` rebase → `blocked`，`files` 含那個檔案，`HEAD` 不變。另一個案例：索引裡改了、工作目錄還原成 `HEAD` 的內容 → `files` 仍含那個檔案。
  12. `applyWithChangesSaved` rebase：完成後修改回到工作目錄、`refs/aidea/apply/` 底下沒有 ref；停在衝突時備份在 `saved/`，`abort` 後 `restoreChanges` 放回。
  13. `git config rebase.autoStash true` 加未提交的修改 → `blocked`，`git stash list` 是空的。`git config merge.autoStash true` 加會被覆蓋的修改，用 `mergeOidArgs` → `blocked`，stash 是空的。
  14. `cleanStart`：rebase 衝突已 `git add` 還沒 continue → `{ clean: false }`；這時 `applyWithChangesSaved` 回 `not-clean`，`inRebase` 仍為真（沒有被 reset 掉）。
  15. `cleanStart`：`isDir` 丟例外 → 回傳有 `failed`。
  16. `inRebase`：用 `process.chdir` 以外的方式確認與工作目錄無關：測試程序的 cwd 不是 repo，rebase 進行中仍回 `active: true`。
  17. rebase 被未追蹤的檔案擋在中途（要搬的提交新增 `x`，工作目錄有未追蹤的 `x`）→ `stopped`，`inRebase` 為真；`abort` 後回到原本的分支。
  18. 終端機式的互動 rebase：`GIT_SEQUENCE_EDITOR` 把第二行改成 `reword`，停在第一個提交的衝突；讀 `REBASE_FILES`（路徑用 `gitPathArgs("rebase-merge/<檔名>")`）餵給 `rebaseProgress` → `controls: false`。同樣的 repo 不改 todo → `controls: true`。
  19. `applyMerged` 的 `rebase` 模式：`identity` 的左是 stage 3，寫回後 `git add` 過（`ls-files -u` 沒有那個檔）。
  20. `readUpstream`：一般、上游是本地分支（`{ local: true }`）、沒有上游（`null`）。

- [ ] **Step 2: 跑測試確認失敗**：`node --test tests/gitflow.test.mjs`
- [ ] **Step 3: 實作**。既有測試裡呼叫 `applyChange`、`applyWithChangesSaved`、`restoreChanges`、`continueOp`、`endOp` 的地方補上 `isDir`。
- [ ] **Step 4: 跑測試**：`node --test tests/git.test.mjs tests/gitflow.test.mjs tests/merge3.test.mjs` 全過。
- [ ] **Step 5: Commit**：`feat(gitflow): 取回、更新、rebase 與 cleanStart 認得 rebase`

---

### Task 3: 推送的流程

**Files:**
- Create: `mods/aidea/gitpush.js`
- Test: `tests/gitpush.test.mjs`（新檔；暫存 repo 的輔助照 `tests/gitflow.test.mjs` 的寫法，各自一份，不互相匯入）

**Interfaces:**
- Consumes：Task 1 的推送函式；Task 2 的 `readUpstream`、`fetchBranch`、`applyChange`、`cleanStart`、`readBackups`；`git.js` 的 `parseLog`、`headArgs`、`remotesArgs`、`mergeOidArgs`、`rebaseArgs`。
- Produces：

```js
export async function resolveTracking(run, { branch, target, upstream })
// → { tracking: string|null, oid: string|null }；有上游用 upstream.tracking，沒有就跑 trackingQueryArgs；ref 不存在或算不出來 → 兩個都是 null
export async function readPushSnapshot(run, { branch })
// → { kind: "ready", branch, source, target, tracking, trackingOid, isNew, separatePush, ahead, behind, commits, more, state }
//   | { kind: "unsupported", reason }   // "No remotes" | "Tracks a local branch" | "<遠端> has several push URLs. Push from the terminal."
//   | { kind: "gone" }                  // 本地分支不存在了
//   | { kind: "failed", failed }
// commits 是 parseLog 的結果，最多 PUSH_LIST_MAX 筆；more 是超過的筆數是否存在（boolean）；state 是 pushState 的結果
export async function push(net, run, snapshot, { force = false } = {})
// → { outcome: "pushed", flag, upstreamFailed: failure|null }
//   | { outcome: "changed", snapshot }      // 來源或目標與快照不同；snapshot 是重讀的
//   | { outcome: "rejected", reason, isNew }  // fetch first | non-fast-forward
//   | { outcome: "stale" }
//   | { outcome: "failed", failed }
export async function syncReady(run, { branch, source }, isDir)
// → { ok: true } | { ok: false, why: "not-current" | "in-progress" | "changed" | "failed", failed? }
export async function syncBranch(net, run, snapshot, how, isDir)   // how: "merge" | "rebase"
// → { outcome: "updated", snapshot } | { outcome: "not-current" | "in-progress" | "changed" | "unmapped" | "conflicts" | "stopped" | "blocked" | "moved" } | { outcome: "failed", failed }
```

**行為:**

- `readPushSnapshot`：讀 `refs/heads/<分支>` 的雜湊與 `%(upstream)`（`for-each-ref`）；`readUpstream`；`{ local: true }` → `unsupported`；`pushTarget` 是 `null` → `unsupported`（`No remotes`）；`pushUrlArgs` 第一個結果超過一行 → `unsupported`；只有一行而且與第二個結果不同 → `separatePush`；`resolveTracking`；`isNew = trackingOid === null`；不是新的才跑 `aheadBehindArgs`；`pushLogArgs` 取 501 筆判斷 `more`。
- `push`：
  1. 重讀快照；`source`、`target.remote`、`target.name`、`trackingOid` 任何一個不同 → `changed`。
  2. `force` 而 `snapshot.state.force.disabled` → `failed`（不該被呼叫到）。`lease` 是 `snapshot.trackingOid`。
  3. `net(pushArgs(…))`，`parsePush`。`ok` → 若 `target.setUpstream`，依序跑 `setUpstreamSteps`，任何一個失敗 → `upstreamFailed`。
  4. `fetch first`／`non-fast-forward` → `rejected`（帶 `isNew`）；`stale info` → `stale`；其餘 → `failed`。
- `syncReady`：`symbolic-ref HEAD` 不是 `refs/heads/<分支>` → `not-current`；`cleanStart(run, isDir)` 不乾淨，或 `readBackups` 有 `applying`／`restoring` 的備份 → `in-progress`；`rev-parse refs/heads/<分支>` 不是 `source` → `changed`。
- `syncBranch`：`snapshot.isNew` → `failed`（視窗不該提供按鈕）。`syncReady` → `fetchBranch(net, run, { remote, name, tracking })`（`unmapped`／失敗照回）→ 再 `syncReady` → `applyChange`（merge 用 `mergeOidArgs(oid, short, branch)`，rebase 用 `rebaseArgs(oid)`）。`done` → `symbolic-ref HEAD` 仍是那個分支則重讀快照回 `updated`，否則 `moved`。`conflicts`／`stopped`／`blocked` 照回。**不推送。**

- [ ] **Step 1: 寫失敗的測試**（每個一個情境，遠端的狀態用 `git --git-dir=<bare> rev-parse refs/heads/<名稱>` 驗）：

  1. 有上游、領先 3：快照 `commits.length === 3`、`state.kind === "ahead"`；`push` → `pushed`，遠端等於本地。
  2. 新分支（沒有上游、沒有追蹤分支）：`isNew`；`push` → `pushed`，`branch.topic.remote` 是 `origin`、`branch.topic.merge` 是 `refs/heads/topic`。
  3. 沒有東西可推：`state.kind === "same"`。
  4. 被拒絕：另一個 clone 先推 → `rejected`，`reason` 是 `fetch first`；遠端不變。
  5. 強制推送：本地 rebase 後分歧 → `push(…, { force: true })` → `pushed`，`flag` 是 `+`，遠端等於本地。
  6. 只落後時強制推送：本地 `reset --hard HEAD~1` → `state.kind === "behind"`、`state.force.disabled === false`；強制推送後遠端退回本地的位置。
  7. lease 過期：讀快照後另一個 clone 又推 → 強制推送 → `stale`，遠端是別人推的內容。
  8. 遠端的位址不存在 → `failed`，`failed.result.stderr` 有內容。
  9. 兩個 push URL → 快照 `unsupported`。
  10. push URL 與 fetch URL 不同（同一個 bare repo 的兩種寫法，例如相對與絕對路徑）→ `separatePush: true`，可以推。
  11. 來源移動：讀快照後多一個提交 → `push` 回 `changed`，遠端不變，回傳的快照多一筆。
  12. 上游已被刪掉：另一個 clone 刪掉遠端分支、本地 `fetch --prune` → 快照 `isNew`，`push` → `pushed`，遠端又有那個分支，沒有重設上游（設定值不變）。
  13. 沒有上游但追蹤分支存在、兩邊各有提交：快照 `isNew === false`、`state.kind === "diverged"`；`push` → `rejected`；`syncBranch(…, "merge")` → `updated`；再 `push` → `pushed`，上游設好。
  14. 同 13，但 `remote.origin.fetch` 是 `+refs/heads/*:refs/remotes/cache/*`：`tracking` 是 `refs/remotes/cache/topic`，流程一樣成立。
  15. 新目標被拒絕（遠端已有同名分支、本地沒取回過）→ `rejected` 而且 `isNew: true`。
  16. 設上游：本地另有一個分支叫 `origin/new`，推新分支 `new` → `branch.new.remote` 是 `origin`（不是 `.`）。
  17. `syncBranch` merge：`updated`，新快照的 `source` 是合併提交，**遠端沒有變**；rebase：同樣，歷史沒有合併提交。
  18. `syncBranch`：有衝突 → `conflicts`；被未提交的修改擋住（rebase）→ `blocked`，`HEAD` 不變；不是目前分支 → `not-current`；已有 merge 進行中 → `in-progress`，repo 不動。
  19. 取回期間同一個分支多一個提交：包一層 `net`，在真正的 fetch 完成後、回傳前在 repo 提交一次 → `changed`，沒有合併。
  20. 取回期間切到別的分支（同樣的包法）→ `not-current`，兩個分支都不動。
  21. 比對之後追蹤分支被移動：包一層 `run`，在 `applyChange` 的 merge 指令之前把追蹤分支 `update-ref` 到別處 → 合併進來的仍是 `fetchBranch` 確認過的雜湊（合併提交的第二個父提交）。
  22. `resolveTracking`：有上游、沒有上游而 ref 存在、沒有上游而 fetch 設定不涵蓋（結果是 `null`）。

- [ ] **Step 2: 跑測試確認失敗**：`node --test tests/gitpush.test.mjs`
- [ ] **Step 3: 實作**
- [ ] **Step 4: 跑測試**：`node --test tests/git.test.mjs tests/gitflow.test.mjs tests/gitpush.test.mjs` 全過。
- [ ] **Step 5: Commit**：`feat(gitpush): 推送的快照、推送與被拒絕後的更新`

---

### Task 4: 面板

**Files:**
- Modify: `mods/aidea/gitactions.js`、`mods/aidea/gitview.js`、`mods/aidea/gitscript.js`
- Test: `tests/gitscript.test.mjs`

**Interfaces:**
- Consumes：Task 1 的 `syncMenuState`、`pullLabel`、`menuWidth`、`rebaseProgress`、`rebaseTitle`、`REBASE_FILES`、`gitPathArgs`、`mergeOidArgs`、`rebaseArgs`、`splitRemote`；Task 2 的全部（含新的 `isDir` 參數）。
- Produces（Task 5、6 用）：
  - `openOverlay` 的 props：合併視窗 `{ view: "merge", root, path, mode: "rebase", commit, branch, onto }`；推送視窗 `{ view: "push", root, branch }`，其餘照 design D7（`kind: "window"`、`key: "aidea-push"`、`width: 760`、`height: 0.6`、`frame: "none"`）。
  - `export const isDir = (root) => async (path) => …`：跑 `test -d <path>`，結束碼 0 → `true`、1 → `false`、其他丟例外。Task 6 匯入它。
  - `export const netRunner = (root) => gitRunner(root, { env: ["GIT_TERMINAL_PROMPT=0"], timeout: FETCH_TIMEOUT })`；`fetchAll` 改用它。

**要做的事:**

1. 所有呼叫 `applyChange`、`applyWithChangesSaved`、`restoreChanges`、`continueOp`、`endOp`（以及 Task 2 報告裡列出多收 `isDir` 的函式）的地方補上 `isDir(repo.root)`。
2. `OPS` 加 `rebase: { noun: "Rebase", gerund: "Rebasing" }`。`doneTitle` 對 rebase：`Rebased <目前分支> onto <label>.`。`showApplied`：`res.upToDate` → `repo.status = "<目前分支> is up to date"`，不出訊息；`stopped` → `repo.status = "Rebase stopped"`，訊息區顯示 git 的輸出。`blockedNotice` 對 rebase：標題 `Rebase failed. You have uncommitted changes.`，按鈕 `Show Files` 與 `Stash Changes and Retry`（走 `applyFlow(…, { saved: true })`）。
3. 抽出 `runApply(view, repo, run, req, { saved })`，`applyFlow` 改成「檢查鎖、`begin`、`guarded(runApply)`」。
4. 新的動作（都是「檢查鎖、`begin`、`cx.spawn(guarded(…))`」，鎖只取一次）：
   - `update`（本地分支）：`readUpstream`；目前分支 → `fetchBranch` → `runApply`（`op: "merge"`、`args: mergeOidArgs(oid, short, 目前分支)`、`label: short`）；非目前分支 → `updateOther`，訊息照 D3。
   - `pullMerge`／`pullRebase`（遠端分支）：`splitRemote(ref.short, repo.remotes)` 得到遠端與名稱，`tracking` 是 `ref.name` → `fetchBranch` → `runApply`（merge 同上；rebase：`op: "rebase"`、`args: rebaseArgs(oid)`、`label: short`）。
   - 取回失敗：`reason: "fetch"` → 訊息區 `Update failed.` 加 git 的輸出；`unmapped` → `Update failed.` 加 `Fetch did not update <short>. This repository's fetch settings do not cover it; update it from the terminal.`。
   - `push`（本地分支）：不取鎖、不跑 git，直接 `openOverlay`。
5. `menuItems`：本地分支加 `Update`、`Push…`；遠端分支加兩個 Pull（`label` 用 `pullLabel`）。`renderGitMenu` 的寬度改用 `menuWidth(items.map((i) => i.label))`，`openGitMenu` 算位置時用同一個值。
6. `loadState`：`rebase-merge` 在的時候，用 `gitPathArgs("rebase-merge/<檔名>")` 問七個檔案的路徑、用 `readTextFile` 讀（丟例外或 `null` 都當 `null`，但空字串保留），傳給 `rebaseProgress`；`rebase-apply` 傳 `{ apply: true }`。結果經 `progressState` 進 `repo.progress`。`withText` 把 `branch`、`onto`、`step`、`total`、`commit`、`controls` 算進去。
7. `progressTitle`：rebase 而且 `controls` → `rebaseTitle(progress)` 加既有的衝突數後綴；否則維持 `Rebase in progress · finish it in the terminal`。
8. `progressPanel`：rebase 而且 `controls` 才有 `Continue`、`Skip`、`Abort` 與衝突檔案；`continueFlow`、`endFlow`、`acceptFlow` 的入口對 rebase 也要檢查 `controls`（不符就不執行）。衝突檔案的按鈕組用新的 `REBASE_ACCEPT`：`Accept Yours` → `keepSide(…, "theirs", "accept")`、`Accept Theirs` → `"ours"`；`Merge…` → `openMergeWindow(repo, entry, "rebase")`。繼續後又停下：訊息 `Rebase stopped again on the next commit.`。
9. git-script（`gitscript.js`）：`menu` 步驟不用改就能點新項目，確認即可；快照的 `progress` 帶 `step`、`total`、`controls`。

- [ ] **Step 1: 寫失敗的測試**（`tests/gitscript.test.mjs`）：`scriptSnapshot` 的選單快照含四個新項目與停用原因；rebase 進行中的 `progress` 含 `kind: "rebase"`、`step`、`total`、`controls` 與三個按鈕；`controls: false` 時沒有按鈕、`files` 是空的。
- [ ] **Step 2: 跑測試確認失敗**
- [ ] **Step 3: 實作**
- [ ] **Step 4: 檢查**：`node --test tests/git.test.mjs tests/gitscript.test.mjs` 全過；把 `mods/aidea` 複製到 scratch 目錄後 `herdr-app check <副本>` 沒有錯誤（`pushview.js` 還不存在，`main.js` 這時不要引用它）。
- [ ] **Step 5: Commit**：`feat(agita): Update、Pull into Current 與 rebase 進行中的處理`

---

### Task 5: 合併視窗的 rebase 模式

**Files:**
- Modify: `mods/aidea/mergeview.js`

**Interfaces:**
- Consumes：props `{ mode: "rebase", commit, branch, onto }`（Task 4）；`conflictIdentity`／`resolveArgs` 的 `rebase`（Task 1）；`applyMerged` 的 `rebase` 模式（Task 2 已測）。

**要做的事:** `mode === "rebase"` 時：左欄標題 `Rebasing <commit 前 7 碼> from <branch>`（`commit` 是 `null` 時 `Rebasing from <branch>`），右欄標題 `Already rebased commits and commits from <onto>`；讀取與寫回把 `mode` 原樣傳給 `readMergeInput`／`applyMerged`；「不能在這裡合併」畫面的指引用 `Accept Yours / Accept Theirs`（與 `accept` 模式相同的那一句）。草稿與進度的 key 不變。其他模式的行為不可改變。

- [ ] **Step 1: 實作**
- [ ] **Step 2: 檢查**：`node --test tests/merge3.test.mjs tests/gitflow.test.mjs` 全過；`herdr-app check <副本>` 沒有錯誤。
- [ ] **Step 3: Commit**：`feat(merge): rebase 模式的欄位標題與左右對應`

---

### Task 6: 推送視窗

**Files:**
- Create: `mods/aidea/pushview.js`
- Modify: `mods/aidea/main.js`（`props.view === "push"` → `PushView`）

**Interfaces:**
- Consumes：Task 3 的 `readPushSnapshot`、`push`、`syncBranch`；Task 4 的 `gitRunner`、`netRunner`、`isDir`、`button`；`confirmview.js` 的確認視窗（用法照 `mergeview.js` 關閉前確認的寫法，含 `wrap`）；`git.js` 的 `formatDate`、`PUSH_LIST_MAX`。

**畫面與狀態（字串照 design D7、D8 原文）:**

- 視窗的骨架、標題列拖動、取得焦點、Esc、按下事件的攔截，照 `mergeview.js` 的做法。
- `phase`：`loading` → `ready` | `unsupported` | `failed`；`pushing`；`rejected`；`syncing`；`message`（只剩 `Close`）。
- `ready`：標題 `Push Commits`，右邊 `<n> commit(s)`（`more` 時 `500+ commits`）；第二行 `<分支> → <遠端> : <名稱>`，新的目標後面多 `New`；`state.line` 有值就顯示；`separatePush` 多一行 `The push URL differs from the fetch URL. This list is based on the last fetch.`；提交清單（`v_virtual_list`，每列：短雜湊、標題、作者、`formatDate`；列上沒有動作；`more` 時最後一列 `More commits are not shown.`）；按鈕 `Cancel`、`Force Push`、`Push`，停用與 tooltip 照 `state`。
- `Push`：`pushing`（顯示 `Pushing…`，按鈕停用，Esc 不關）→ 照 `push` 的結果：
  - `pushed`：`notify`，內容 `Pushed <n> commit(s) to <遠端>/<名稱>`（`flag` 是 `=` 時 `Everything is up to date`；強制推送 `Force-pushed <分支> to <遠端>/<名稱>`），關視窗。`upstreamFailed` → 不關，`message`：`Pushed, but the upstream was not set.` 加 git 的輸出。
  - `changed`：換上回傳的快照，回 `ready`，多一行 `<分支> changed since this window was opened. Review the commits and push again.`。
  - `rejected`：`isNew` → `message`：`<遠端> already has a branch named <名稱> with commits that are not in <分支>. Fetch, look at it, then push again.`；否則 `rejected`。
  - `stale`：`message`：`The remote changed since it was last fetched. Fetch, look at what changed, then force push again.`
  - `failed`：回 `ready`，顯示指令與 git 的輸出，可以再按。逾時（結束碼 -1）時多一句 `The push may have gone through. Fetch to check.`
- `Force Push`：先開確認（標題 `Force push to <遠端>/<名稱>?`、說明 `Commits on the remote that are not in <分支> will be dropped.`、按鈕 `Force Push`），確認後同 `Push` 但 `force: true`；取消就什麼都不做。
- `rejected`：標題 `Push Rejected`，兩行訊息，按鈕 `Merge`、`Rebase`、`Force Push`、`Cancel`。`Force Push` 在 `reason === "fetch first"` 時停用，tooltip `Fetch first to see what changed on the remote.`；其餘照 `state.force`。
- `Merge`／`Rebase`：`syncing`（顯示 `Updating…`）→ `syncBranch` 的結果：
  - `updated`：換快照、回 `ready`，多一行 `Updated from <遠端>/<名稱>. Review the commits, then push.`
  - `changed`：同上面 `changed` 的處理。
  - `not-current`：`<分支> is not checked out. Check it out, update it, then push again.`
  - `in-progress`：`Finish the operation in progress first.`
  - `conflicts`／`stopped`：`The update stopped. Finish it in agita, then push again.`
  - `blocked`：`You have uncommitted changes. Update the branch in agita (it can stash them), then push again.`
  - `moved`：`The repository changed during the update. Check agita, then push again.`
  - `unmapped`：`Fetch did not update <追蹤分支的短名稱>. This repository's fetch settings do not cover it; update it from the terminal.`
  - `failed`：指令與 git 的輸出。
  - 以上除了 `updated`、`changed` 都是 `message`，只剩 `Close`。
- `unsupported`：顯示 `reason`，只剩 `Close`。快照是 `gone` → `message`：`<分支> no longer exists.`

- [ ] **Step 1: 實作** `pushview.js` 與 `main.js` 的分支。
- [ ] **Step 2: 檢查**：全部 node 測試通過；`herdr-app check <副本>` 沒有錯誤。
- [ ] **Step 3: Commit**：`feat(agita): 推送視窗`

---

### Task 7: 文件

**Files:**
- Modify: `docs/spec.md`、`docs/internals.md`、`RECIPE.md`、`AGENTS.md`

- [ ] **Step 1: `docs/spec.md`**：GP 章新增條目，每條〔未驗證〕，對應 spec 的六個 Requirement（`Update`、`Pull into Current`、rebase 進行中、推送、強制推送、推送被拒絕）；GP-81／GP-82 與 KI-39 改寫（rebase 停在搬提交的步驟時有按鈕，其他形式只顯示狀態）；既有的 merge 條目補一句不受 `merge.autoStash` 影響。已知限制新增：要輸入的認證（https 立即失敗、SSH passphrase 等到 120 秒逾時）、沒有進度條、`rebase-apply` 與停在或排有 `pick` 以外步驟的 rebase、多個 push URL、push 與 fetch 位址不同時清單的依據、fetch 設定沒有涵蓋的分支、上游是本地分支、推送視窗與面板之間留下的空檔（design D9 最後一點）、更新後要再按一次 `Push`（與 JetBrains 不同）。
- [ ] **Step 2: `docs/internals.md` 第 12 節**：連遠端的指令怎麼跑（`netRunner`）；`fetchBranch` 為什麼比對 `FETCH_HEAD` 又只用雜湊；rebase 兩邊的對應與 `REBASE_ACCEPT`；`controls` 的判斷與為什麼看 `done` 和 `git-rebase-todo`；`isDir` 的契約與為什麼要絕對路徑；`cleanStart` 認得 rebase；`--no-autostash` 的原因；`gitpush.js` 的快照、送出前重讀、`syncReady` 兩次、為什麼更新後不自動推送；`resolveTracking` 的 `-c` 查法；設上游為什麼直接寫設定；選單寬度。
- [ ] **Step 3: `RECIPE.md`**：新的選單項目與按鈕、模組清單加 `gitpush.js` 與 `pushview.js`、`aidea` 這個 mod 的 `view: "push"` props、用到的 git 子指令。
- [ ] **Step 4: `AGENTS.md`**：測試指令加 `tests/gitpush.test.mjs`；說明段落提到 `gitpush.js`（只匯入 `git.js` 與 `gitflow.js`，測試在 `os.tmpdir()` 建暫存 repo 與 bare 遠端）。
- [ ] **Step 5: Commit**：`docs: 遠端同步的規格、內部做法與測試指令`

---

### Task 8: 安裝與實機確認（控制者與 Kay）

開始前停下來問 Kay。

- [ ] 8.1 `scripts/install.sh --dry-run` 給 Kay 看，Kay 存檔後安裝。
- [ ] 8.2 丟棄式 repo（遠端是本地的 bare repo，放在 repo 外）用 git-script 跑：`Update`（目前分支：快轉、合併、已是最新；非目前分支：快轉、不能快轉）、兩種 `Pull into Current`、rebase 衝突的 `Accept Yours` 與 `Continue`、`Abort`、被修改擋住的 `Stash Changes and Retry`；把 `Push…` 點開截圖。每一步對照 repo 的實際狀態。
- [ ] 8.3 Kay 用滑鼠：推送、新分支的推送、被拒絕後 `Merge` 再 `Push`、`Force Push` 的確認、`main` 上 `Force Push` 停用、rebase 衝突用合併視窗解、長分支名的選單。控制者對照本地與遠端的狀態。
- [ ] 8.4 `pixel-hq` 的複製品上打開推送視窗確認顯示正常，複製品用完刪掉。
- [ ] 8.5 `docs/spec.md` 把確認過的寫進附註；清掉暫存 repo、截圖與暫存檔。
