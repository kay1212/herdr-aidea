# git-commit-editing Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** agita 的提交清單可以多選（cmd、shift、cmd-shift 點擊），提交選單多了 `Edit Commit Message…`、`Squash Commits…`（相鄰）與多個提交的 `Drop Commits`；改訊息與壓縮只用 git 物件重做提交鏈，最後以 `update-ref` 比對交換移動分支，不碰工作目錄與索引，之後照 `git rebase` 複製 notes 並跑 `post-rewrite` hook；失敗時打的訊息留成草稿，`Reopen Message…` 拿得回來；三個操作都有 `Undo`。

**Architecture:** 選取、選單狀態、提交物件解析、訊息整理與壓縮預設訊息、丟提交的參數與 sequence editor、shared 答案的清理判斷、git-script 的步驟與快照，全部是不匯入任何模組的 `git.js` 純函式。會動 repo 的流程（`editChecks`、`rewordCommit`、`squashCommits`、`undoRewrite`、多選的丟提交）放在只匯入 `git.js` 的 `gitflow.js`，用真實暫存 repo 測；執行環境以 `io = { isDir, sh, write }` 傳入。面板接線在 `gitactions.js`／`gitview.js`／`gitscript.js`；提交訊息視窗是 `aidea` 的 `view: "message"`（新檔 `messageview.js`），不執行 git，只把答案寫進 shared `aidea.message`。修飾鍵的取得方式與 `Textarea` 的按鍵由 Task 1 的實機探針決定。

**Tech Stack:** Herdr mod（JavaScript、gpui-kit 的 `TextareaState`／`Textarea`、虛擬清單）、`node --test`、git（`LC_ALL=C`）、`sh`／`awk`／`mv`。

**Spec:** `openspec/changes/git-commit-editing/`（`proposal.md`、`design.md` 的 D0–D11、`specs/git-commit-editing/spec.md`、`specs/git-reset-drop/spec.md`、`specs/git-panel/spec.md`、`tasks.md`）。`specs/` 與 openspec 檔案在執行期間唯讀；實作與情境衝突時停下來問 Kay。design.md 標「實測」的 git 行為照它實作，不要憑記憶改；畫面字串逐字照 design.md。

## tasks.md 對應

| Task | tasks.md 項目 | 檔案 |
| --- | --- | --- |
| 1 探針 | 1.1–1.4 | 暫時改 `gitview.js`、`main.js`，暫時的 `messageview.js`；控制者與 Kay |
| 2 純邏輯 | 2.1–2.2 | `mods/aidea/git.js`、`tests/git.test.mjs`、`tests/gitscript.test.mjs` |
| 3 改寫流程 | 3.1–3.2 | `mods/aidea/gitflow.js`、`tests/gitflow.test.mjs` |
| 4 提交訊息視窗 | 4.1 | 新檔 `mods/aidea/messageview.js`、`mods/aidea/main.js` |
| 5 面板接線 | 5.1–5.8 | `mods/aidea/gitview.js`、`mods/aidea/gitactions.js`、`mods/aidea/gitscript.js` |
| 6 文件 | 6.1–6.2 | `docs/spec.md`、`docs/internals.md`、`RECIPE.md`、`README.md`、`AGENTS.md` |
| 7 實機驗證 | 7.2–7.4 | 控制者與 Kay；開始前停下來問 Kay |

tasks.md 的 7.1（全部測試通過、`herdr-app check`）不是 Task：每個 Task 提交前跑自己的部分，收尾時由 finishing-a-development-branch 的 Step 1 再跑一次全部，到時打勾。Task 1 與 Task 7 由控制者自己做，不派給子代理。Task 5 交給最強的模型（三個檔、八個小項、草稿與答案清理的交錯最容易出錯）。

**偏離（執行時記進 ledger）**

- tasks 1.4 要把探針結果寫進 `docs/internals.md`：改成控制者先記在 SDD ledger（事件順序、選定的做法、`Textarea` 的按鍵、200 KiB props 是否傳得過去），Task 6 再寫進 `docs/internals.md`；探針期間不改文件，避免文件在 Task 2–5 之間跟程式不一致。
- Task 5 沒有自己的測試檔：驗收是 `node --check`、暫存 home 的 `herdr-app check` 與 Task 2 的純函式測試；接線由 Task 7 的 git-script 驗證（design D10 最後一項）。

**依賴 Task 1 的結果**：控制者把 ledger 裡的探針結果原文貼進 Task 4 與 Task 5 的 brief。Task 4 拿 1.3 的結果（`submit` 帶不帶 `secondary`、`Esc` 有沒有被 `Textarea` 吃掉、`capture_key_down` 有沒有），照 D8 的三條路選一條；Task 5 拿 1.2 選定的做法（主案、備案 A、備案 B，或降級）。降級時 Task 2 仍照做全部純函式（`pickClick` 等留著沒有呼叫端也無害），Task 5 照 tasks 1.2 跳過多選的部分。

**中間狀態**：Task 2 改 `dropArgs` 的簽名與回傳、`commitMenuState` 的欄位、`scriptSnapshot` 的參數；Task 3 改 `dropChecks`／`undoDrop` 的參數與回傳、`applyChange`／`applyWithChangesSaved` 多收 `env`。`gitactions.js`、`gitscript.js` 的呼叫端到 Task 5 才改，所以 Task 2–4 期間面板可能壞，只跑 node 測試；`herdr-app check` 從 Task 4 開始對暫存 home 跑。Task 1 之後到 Task 7 之前不安裝到 Herdr。

## Global Constraints

- 測試指令：`node --test tests/dock.test.mjs tests/find.test.mjs tests/click.test.mjs tests/decl.test.mjs tests/setup.test.mjs tests/tree.test.mjs tests/fsops.test.mjs tests/git.test.mjs tests/gitflow.test.mjs tests/gitpush.test.mjs tests/gitscript.test.mjs tests/merge3.test.mjs` 與 `bash tests/install.test.sh`。
- 暫存 home 的檢查：`git add` 之後 `HERDR_APP_HOME=<暫存目錄> scripts/install.sh --no-check`，再 `herdr-app check <暫存 home>/mods/aidea`（不碰真正的 Herdr）。
- `git.js` 不匯入任何模組（連 `tree.js` 的 `CONFIRM_TTL` 也不行，見 `messageSweep`）。`gitflow.js` 只匯入 `git.js`。兩者都不能出現 Herdr 的 API。
- 跑 mod 的引擎沒有 `TextEncoder`：UTF-8 位元組數一律用 `git.js` 的 `utf8Length`（`outputMayBeCut` 改成呼叫它）。
- 從 `render` 開始的流程一律經 `afterRender`（先 `await cx.sleep(1)`）；`render` 裡不寫 shared、不開始流程。
- 流程的 `run(args, opts?)` 回傳 `{ code, stdout, stderr }`、不丟例外（`-1` 是無法執行或逾時），`opts.env` 是 `"K=V"` 字串陣列。`io.sh(args)` 同樣不丟例外，由 `gitactions.js` 以 `exec("env", ["LC_ALL=C", "sh", ...args], { cwd: repo.root, timeout: OP_TIMEOUT })` 提供；`io.write` 是 `writeTextFile`；`io.isDir` 照舊。
- 測試只在 `os.tmpdir()` 底下的暫存 repo 進行，不碰這個 repo；不讀寫使用者的 git 設定（`makeRun` 的 `ENV`；測試版的 `sh` 帶同一份 `ENV` 加 `GIT_AUTHOR_NAME=t`、`GIT_AUTHOR_EMAIL=t@t`、`GIT_COMMITTER_NAME=t`、`GIT_COMMITTER_EMAIL=t@t`，D3）。
- 提交訊息視窗：`openOverlay({ mod: "aidea", kind: "window", key: "aidea-message", frame: "none", width: 600, height: 420, props: { view: "message", token, title, label, message } })`。答案：shared `aidea.message` = `{ token, message: <字串> | null, at: Date.now() }`；`Cancel`／`Esc` 寫 `message: null`。
- 草稿按鈕：`{ id: "reopen", label: "Reopen Message…", safe: true, run }`；草稿列 `Commit message not applied`（`info`、`closable: false`）。
- 上限：`MESSAGE_LIMIT = 256 * 1024`（UTF-8 位元組）；答案有效期 20000 ms（等於 `CONFIRM_TTL`）。
- reflog 訊息：`agita: Edit Commit Message`、`agita: Squash Commits`、`agita: Undo`。對照表暫存檔：`<git rev-parse --absolute-git-dir>/aidea-rewritten-<token>`。
- 自己訂的字串（逐字）：`Select a single commit`；`<n> commits selected`；`Editing a commit message needs a checked-out branch`；`Squashing needs a checked-out branch`；`Checking whether the commit can be edited`；`Checking whether the commits can be edited`；`Could not check the commits`；`Only adjacent commits can be squashed here`；`Commit <短雜湊> has headers this panel cannot copy (<名稱>).`；`The message of commit <短雜湊> is not UTF-8 text.`；`The author of commit <短雜湊> is not UTF-8 text.`；`The message of commit <短雜湊> does not end with a newline.`；`The message of commit <短雜湊> is longer than 256 KB.`；`The message is longer than 256 KB.`；`i18n.commitEncoding is <值>; only UTF-8 is supported here.`；`A rewritten commit did not come out as expected. Nothing was changed.`；`Could not confirm that <分支> was moved. It was at <短雜湊>; the rewritten history ends at <短雜湊>; it now points to <短雜湊>.`（重讀失敗時最後一句 `its current position could not be read.`）；`Notes were not copied and the post-rewrite hook was not run.`；`Commit message edit undone`；`Squash undone`；`no Edit Commit Message… or Squash Commits… is waiting for an answer`；`no Drop Commit, Delete Backup or Editing Initial Commit is waiting for an answer`；`Reopen Message…`；`Commit message not applied`；`Copying notes to the rewritten commits failed.`；`The post-rewrite hook failed.`；`This repository has a post-rewrite hook; running it here needs git 2.40 or later (found <版本>).`；`Could not write the list of rewritten commits: <原因>`。
- JetBrains 原文的字串（逐字）：`Edit Commit Message…`、`Squash Commits…`、`Drop Commits`、`Edit Commit Message`、`Edit message for commit <短雜湊> by <作者>`、`Squashed Commit Message`、`Edit message for squashed commit`、`OK`、`Cancel`、`Commit message changed`、`Commits Squashed`、`Undo`、`Could not Edit Commit Message`、`Could not Squash Commits`、`Could not Drop Commits`、`Cannot undo commit message edit`、`Undo commit message edit failed`、`Cannot Undo Squash`、`Undo Squash Failed`、`Repository has already been changed`、`Commits from current branch have already been pushed to protected branch <名稱>`、`Cannot edit selected commit: repository state was changed`／`Cannot edit selected commits: repository state was changed`、`Editing Initial Commit`、`Are you sure you want to edit the initial commit?`、`Continue`、`Commit <短雜湊> has 0 parents`、`Do you want to drop <n> commits from the <分支> branch?`、`Dropped <n> commits`、`...`、`Rewording…`、`Squashing…`、`Dropping commit`／`Dropping commits`。單選 `Drop Commit` 的既有字串全部不變。
- 工作專案的名稱、路徑、程式碼不能進 repo；範例路徑寫 `/path/to/project`。註解只寫為什麼。文件與提交訊息用繁體中文。新行為在 `docs/spec.md` 標〔未驗證〕，實機確認後才改〔已驗證〕。
- 提交一律 `git -c user.email=8220111+kay1212@users.noreply.github.com commit`。

## Review Focus

1. `update-ref` 回報非 0 而分支其實已移動又被移走（`reference-transaction` hook 在 `committed` 階段移到第三個提交後 `kill -TERM "$PPID"`）：必須是 `uncertain`、帶 `current`、notes 與 hook 沒跑、暫存檔已刪、沒有 `Undo` 資料；新 HEAD 等於原本 HEAD 而回報 -1 必須是 `failed` 不是 `done`。Task 3 的 `rewordCommit`／`undoRewrite` 測試。
2. 解碼後相同、原始位元組不同的提交（作者名稱是 Latin-1 位元組、名字前後有空白、`encoding` 標頭）：必須拒絕、分支不動。Task 2 的 `rewriteBlock`（訊息合法而 `author` 行含 U+FFFD），Task 3 以 `hash-object -t commit -w` 建的真 repo 測試。
3. 使用者的 rebase 設定全開（`core.commentChar=;`、`rebase.abbreviateCommands`、`rebase.autoSquash`、`rebase.updateRefs`、`rebase.missingCommitsCheck=error`、`sequence.editor=false`、帶換行與 `exec` 的 `rebase.instructionFormat`）時丟提交：結果同沒設定、`exec` 沒跑、其他分支不動，`saved` 重試也是。Task 3 的丟提交測試。
4. shared 答案交錯：A 接到答案 → B 的視窗寫入 → A 清除時再讀是 B 的就不清；git-script 交的 `{ message: null }` 沒有 `token`／`at`，即使現在的值也缺欄位也不清；過期清理對再讀的值重跑 `messageSweep`。Task 2 的 `clearIfSame`／`messageSweep` 測試。
5. git 早於 2.40 的 hook 檢查：`test` 回 1 才照常；回 -1、127 或 `rev-parse --git-path` 失敗一律 `failed`、什麼都沒動；回 0 拒絕且 hook 沒跑。Task 3 以測試用的 `run` 讓 `git version` 回 `git version 2.39.5`、測試用的 `sh` 改結束碼。

---

### Task 1: 探針（控制者與 Kay，實機）

**Files:**
- 暫時修改：`mods/aidea/gitview.js`、`mods/aidea/main.js`；暫時建立：`mods/aidea/messageview.js`（探針版）。全部不提交。

**滿足**：tasks 1.1–1.4；design D1「修飾鍵怎麼拿到」、D8「輸入用 gpui-kit 的 `TextareaState`」。

- [ ] **Step 1: 寫探針**。`gitview.js`：`renderLog` 外層容器加 `on_mouse_down("left", (e) => …)` 記 `e.modifiers`、`e.click_count`、`Date.now()`；`on_item_click` 與 `on_item_secondary_click` 各記一筆；根節點加 `on_modifiers_changed` 記一筆（備案 B 用）；三者依先後寫進 `repo.status`。提交選單暫時加一項 `Probe Message Window`，以 200 KiB 的預設訊息開 `view: "message"`。探針版 `messageview.js`：`init` 裡 `TextareaState.new({ value })`、`set_soft_wrap(true)`、`focus()`、`set_selected_range({ start: 0, end: 0 })`；`on("submit")` 記修飾鍵（`secondary`、`shift`）、`on("change")`、根節點 `on_key_down` 與 `capture_key_down`（有就加）各記一筆，顯示在視窗裡。`main.js` 接 `view: "message"`。`git add mods/aidea/messageview.js`（安裝只裝 git 追蹤的檔案）。
- [ ] **Step 2: 安裝（先問 Kay）**。安裝會讓開著的編輯器重新載入：`scripts/install.sh --dry-run` 給 Kay 看，Kay 同意後 `scripts/install.sh`；結束碼 2 先看 Herdr 那邊改了什麼，不直接 `--force`。
- [ ] **Step 3: Kay 實機操作**。在 `os.tmpdir()` 底下建丟棄式 repo（五個提交），開一個 cwd 在那裡的窗格讓面板跟過去。請 Kay 在提交列上一般點、cmd-點、shift-點、cmd-shift-點、右鍵各幾次，回報狀態列（或 `herdr-app shot` 存到 repo 外）；再按 `Probe Message Window`，在輸入區按 `Enter`、`Shift+Enter`、`Cmd+Enter`、`Esc`，回報各自觸發什麼，並確認 200 KiB 的內容有出現。
- [ ] **Step 4: 決定（design D1、tasks 1.2、D8）**。外層 `on_mouse_down` 對列上的按下會觸發、在 `on_item_click` 之前、帶得到 `platform`／`shift`，而且 cmd／shift 點擊沒被清單或 Herdr 拿去做別的事 → 主案；`on_item_click` 先到 → 備案 A；外層收不到列上的按下 → 備案 B（`on_modifiers_changed` 要真的帶得到修飾鍵，限制寫成 KI）；都不行 → 停下來回報 Kay，照 tasks 1.2 降級（只交 `Edit Commit Message…`）。`Textarea`：`submit` 帶 `secondary` → 以它當 `OK`；否則根節點 `on_key_down` 收 `cmd-enter`／`escape`；`Esc` 被吃掉 → `capture_key_down`，沒有就只留 `Cancel` 按鈕。
- [ ] **Step 5: 拿掉探針**。`git checkout -- mods/aidea/gitview.js mods/aidea/main.js`、`git rm --cached -q mods/aidea/messageview.js` 並刪掉檔案，`git status` 是乾淨的。Herdr 那邊的探針留到 Task 7 的安裝蓋掉（不為了拿掉探針再裝一次）。
- [ ] **Step 6: 記進 SDD ledger**：事件順序與每種點法的 `modifiers` 原文、選定的做法、`Textarea` 每個鍵的結果、200 KiB 是否傳得過去、`capture_key_down` 有沒有。Task 6 照它寫 `docs/internals.md`。

---

### Task 2: 純邏輯（`git.js`）

**Files:**
- Modify: `mods/aidea/git.js`
- Test: `tests/git.test.mjs`、`tests/gitscript.test.mjs`

**滿足**：spec `git-panel`「提交清單」「提交詳情與 diff」、`git-commit-editing`「多選時的提交選單」與各需求的停用原因、`git-reset-drop`「丟掉提交」的停用條件與完成訊息；design D1、D2、D3（`parseCommitObject`、`rewriteBlock`、`rewriteMap`、版本）、D5（`squashMessage`）、D6（`dropArgs`、`DROP_EDITOR`、`dropNoticeLines`）、D8（`cleanMessage`、`messageSweep`、`clearIfSame`）、D9、D11（`repoKeep`、`withoutAction`）。

**Interfaces（Produces）**

```js
export function pickClick({ picked, anchor }, hash, mods, order);  // mods = { platform, shift }；→ { picked, anchor, focus }（D1 表格）
export function pickRetain({ picked, anchor, focus }, order);      // → 同形；focus 不在 order 時 picked 是 []
export function pickedOf(repo);                                    // picked 空而 repo.commit 有值 → [repo.commit]
export function commitMenuState(commit, { ancestor, blocked, inProgress, head, drop, many = false });
//   多回傳 revision、newBranch、reword；many 為真時 reset/revision/newBranch/cherryPick/revert 都是 "Select a single commit"
export function selectionShape(commits, picked);                   // commits: [{ hash, parents }]（清單順序，新到舊）
//   → { merges: [{ hash, parents }], roots: [{ hash, parents }], adjacent, newest, oldest }；不相鄰時 newest/oldest 為 null
export function parseParents(text);                                // `rev-list --no-walk --parents` → [{ hash, parents }]
export function selectionMenuState(shape, answer, { blocked, inProgress, head });  // → { drop, squash }（D2 表格）
//   answer: undefined | { failed: true } | { ancestor, sameLine, oldest, protectedBy, mergesAfter }
export function parseCommitObject(text);  // → { tree, parents, author: { name, email, when }, authorLine, headers, message }
export function rewriteBlock(parsed, hash);                        // → D3 的句子或 null
export const MESSAGE_LIMIT = 256 * 1024;
export function utf8Length(text, stopAt = Infinity);              // 到 stopAt 就停；outputMayBeCut 改呼叫它
export function cleanMessage(text);                                // D8：只去行尾空格、\t、\r；全空白回 ""
export function squashMessage(messages);                           // D5 第 2 步；messages 依清單順序（新到舊）
export function rewriteMap(replaced, replacement, chain);          // replaced: 舊雜湊（舊到新）；chain: [[舊, 新], …]（舊到新）
export function parseGitVersion(text);                             // → [major, minor, patch] 或 null
export function versionAtLeast(version, [major, minor, patch]);
export const DROP_EDITOR = "f() { awk … }; f";                     // D6 那一行，逐字
export function dropArgs(hashes, oldest);                          // → { args, env }（D6 的 -c 與參數、三個環境變數）
export function dropNoticeLines(subjects);                         // → 每行 `"<clip(s, 40)>"`，最多 10 行，超過加 "..."
export function messageSweep(answer, now);                         // → boolean：要清
export function clearIfSame(current, received);                    // → boolean
export function withoutAction(notice, id);                         // → 原物件或去掉該按鈕的新物件
export function repoKeep(repos, { busyRoot, pendingRoot });        // → Set<root>：smart、執行中、pending、draft
```

既有的改動：`parseScript` 的 `commit` 步驟接受 `with: "cmd" | "shift" | "cmd-shift"`，新增 `{ "message": <字串> | null }`；`scriptSnapshot` 多收 `notice`（不再讀 `repo.notice`）與 `pending`，多輸出 `picked`（`pickedOf` 依清單順序）與 `question`（D9）。

- [ ] **Step 1: 寫失敗的測試（`tests/git.test.mjs`）**，照 design D10 第一項的清單，每一項一個 `test`。必須有的斷言：
  - `pickClick`（`order = [A, B, C, D, E]`）：一般點 C → `{ picked: [C], anchor: C, focus: C }`；`[B]` 再 cmd-點 D → `[B, D]`、焦點 D；`[B, D]` cmd-點 D → `[B]`、焦點 B；`[B]` cmd-點 B → `[]`、焦點 `null`；anchor B shift-點 E → `[B, C, D, E]`、anchor 仍 B；anchor D shift-點 B → `D, C, B` 且 B 在最後；anchor 不在 `order` 時 shift-點 = 一般點；cmd-shift 在 `[A]`、anchor C 點 D → `[A, C, D]`，已有的不重複。
  - `pickRetain`：拿掉不在 `order` 的；焦點不在了 → `picked: []`。`pickedOf`：`picked: []`、`commit: X` → `[X]`。
  - `commitMenuState`：`reword` 照 D2 表格每一列一例、優先順序兩例（合併提交而非 HEAD 且 HEAD 分離 → 第一列；`drop: { failed: true }` → `Could not check the commit`），HEAD 是合併提交時可用；`many: true` 時五項都是 `Select a single commit`；`many` 為假時既有欄位與原因不變。
  - `selectionShape`：B、C 相鄰 → `adjacent: true, newest: C, oldest: B`；B、D → `adjacent: false`、兩者 `null`；含合併提交、含第一個提交；兩個選取的父提交相同（分岔）→ 不相鄰。`parseParents`。
  - `selectionMenuState`：D2 第二張表每一列一例，`answer === undefined` 時前兩列（合併、第一個提交）照樣顯示；`Commit <短雜湊> has 0 parents` 只在 `squash`；不相鄰只影響 `squash`。
  - `parseCommitObject`：多行 `gpgsig`、沒有父提交、兩個父提交、訊息裡有空行與結尾空行（`message` 逐字）。`rewriteBlock`：D3 每種拒絕各一例，含 `encoding`、`mergetag`、訊息含 `�`、訊息合法而 `authorLine` 含 `�`、不以 `\n` 結尾、`"a".repeat(MESSAGE_LIMIT)` 加 `\n`；`\r\n` 不擋。
  - `cleanMessage`：`"a  \t\r\n\n\n b\n\n"` → `"a\n\n b\n"`；行尾 `\v`、`\f` 保留；`#` 行保留；`" \n\t\n"` → `""`。
  - `squashMessage`：`["C\n", "B\n"]` → `"C\n\n\nB"`；完全相同只留一則；`["fixup! Add parser\n", "Add parser\n"]` → `"Add parser"`；`amend! Add parser\n\nExtra body` 剩 `Extra body`；目標不在這批 → 原樣；去掉後空的整則略過。
  - `messageSweep`：正常且 20 秒內 → `false`；不是物件、缺字串 `token`、缺數字 `at`、`now - at >= 20000` → `true`；`message: null` 與字串相同。`clearIfSame`：`token` 與 `at` 都同才 `true`；任一不同、現在是 `null`、不是物件 → `false`；`received = { message: null }`、`current = { message: "x" }` → `false`。交錯：A 接到 `{ token: "a", at: 1 }`，current 換成 `{ token: "b", at: 2 }` → `false`（`message: null` 的答案同樣）；過期清理讀到過期值後再讀到 20 秒內的新答案，`messageSweep(新答案, now) === false`。
  - `withoutAction`：`null` 原樣、沒有 `reopen` 原樣（同一個物件）；有時只去掉它，`title`、`lines`、其他 `actions`、`closable` 不變，傳入的物件沒被改。
  - `repoKeep`：`smart`、`busyRoot`、`pendingRoot`、`draft` 各自留；以 `dock.js` 的 `touch`／`pickEviction` 依序切換十個 repo，第一個有 `draft` 時不是淘汰對象，`draft = null` 之後就是。
  - `rewriteMap`：改訊息 `chain` 空與非空、壓縮兩個與三個時每個舊的都對到同一個新的，再接 `chain`；每行 `"<舊> <新>\n"`。
  - `parseGitVersion`：`"git version 2.50.1 (Apple Git-155)\n"` → `[2, 50, 1]`、`"git version 2.39.5"`、`"git version 2.40.0.windows.1"` → `[2, 40, 0]`、`"git version 2.40"` → `[2, 40, 0]`、`"nope"` → `null`；`versionAtLeast([2, 39, 5], [2, 40, 0]) === false`、`[2, 40, 0]` → `true`。
  - `utf8Length("檔") === 3`、代理對 4；`outputMayBeCut` 既有測試照過。
  - `dropArgs([B, D], B)`：`args` 逐項等於 D6 的那串（四個 `-c` 後接 `rebase -i --empty=drop --no-autosquash --no-rebase-merges --no-update-refs --no-autostash <B>^`）；`env` 等於 `[`AIDEA_DROP=${B} ${D}`, "GIT_EDITOR=true", `GIT_SEQUENCE_EDITOR=${DROP_EDITOR}`]`；`DROP_EDITOR` 以 `"f() { awk -v drop=\"$AIDEA_DROP\""` 開頭、`"; f"` 結尾。
  - `dropNoticeLines`：1、10、11 個（第 11 行是 `...`），41 字的主旨截成 40 字加 `…`。
  - `parseScript`：`{ commit: "abc1234", with: "cmd-shift" }` 合法、`with: "alt"` 錯誤；`{ message: "x" }`、`{ message: null }` 合法、`{ message: 1 }` 錯誤。
- [ ] **Step 2: 寫失敗的測試（`tests/gitscript.test.mjs`）**：`scriptSnapshot` 的 `picked` 依清單順序；`question` 在 `pending.root` 相符時是 `{ kind, message }`（`reword`／`squash` 帶 `pending.message`，其他 `null`），不相符是 `null`；`notice` 以傳入的為準（`repo.notice` 是 `null` 而傳入 `Commit message not applied` 那一列時快照照樣有它）。D10 列的「沒有等著的問題時的錯誤」是 `gitscript.js` 的 `runStep` 產生的，這個測試檔只匯入 `git.js` 測不到，改由 Task 7 的 git-script 確認句子。
- [ ] **Step 3: 跑測試確認失敗**：`node --test tests/git.test.mjs tests/gitscript.test.mjs`，新測試因為找不到匯出而失敗。
- [ ] **Step 4: 實作**。`messageSweep` 用 git.js 自己的 `const MESSAGE_TTL = 20000`（不能匯入 `tree.js`），註解說明要與 `CONFIRM_TTL` 相同。`selectionShape` 的相鄰條件照 D2：每個選取恰好一個父提交、父提交彼此不同、恰好一個選取的父提交不在選取裡。`DROP_EDITOR` 逐字照 D6。
- [ ] **Step 5: 跑測試確認通過**：同一個指令全過；`node --check mods/aidea/git.js`。
- [ ] **Step 6: Commit**：`git add mods/aidea/git.js tests/git.test.mjs tests/gitscript.test.mjs`，訊息 `feat(git): 多選、改寫提交的判斷與提交訊息的整理`。

---

### Task 3: 改寫流程（`gitflow.js`）

**Files:**
- Modify: `mods/aidea/gitflow.js`
- Test: `tests/gitflow.test.mjs`

**滿足**：spec `git-commit-editing`「改提交訊息」「壓縮相鄰的提交」「改寫之後複製 notes 並執行 post-rewrite hook」「復原改訊息與壓縮」、`git-reset-drop`「丟掉提交」「復原丟掉的提交」的 git 行為；design D3、D4（第 1 步）、D5、D6、D7。

**Interfaces**

Consumes（Task 2）：`selectionShape`、`parseParents`、`parseCommitObject`、`rewriteBlock`、`cleanMessage`、`rewriteMap`、`parseGitVersion`、`versionAtLeast`、`MESSAGE_LIMIT`、`utf8Length`、`protectedIn`、`dropArgs`。

Produces：

```js
export async function editChecks(run, { branch, head, hashes, kind }, isDir);
//   kind: "reword" | "squash" | "drop"；→ { ok: true, oldHead, oldest, chain } | { ok: false, reason, failed?, protectedBy?, parents? }
//   reason: "changed"（drop 時沿用 "moved"）| "not-clean" | "failed" | "not-ancestor" | "protected" | "merges" | "merge-commit" | "root" | "not-adjacent"
export async function rewordCommit(run, { branch, head, hash, message, token }, io);
export async function squashCommits(run, { branch, head, hashes, message, token }, io);
//   → { outcome: "done", oldHead, newHead, base, notes, hook, updateRef }
//   | { outcome: "refused", reason, text?, … }（reason 是 editChecks 的代號，或 "blocked" 帶 D3 的句子 text）
//   | { outcome: "failed", failed } | { outcome: "uncertain", oldHead, newHead, current, failed }
export async function undoRewrite(run, { branch, oldHead, newHead, base }, isDir);
//   → { outcome: "done" } | { outcome: "changed" | "pushed" | "failed", protectedBy?, failed? } | { outcome: "uncertain", current, failed }
export async function dropChecks(run, { branch, hashes }, isDir);      // = editChecks(kind: "drop")，→ { ok: true, oldHead, oldest } | 拒絕
export async function undoDrop(run, { oldHead, newHead, branch, base }, isDir);  // 多一個 "pushed"（D7 第 2 步）
```

既有的改動：`attempt`、`applyChange`、`applyWithChangesSaved` 收 `req.env` 並傳給每次 `run(args, { env })`（重試帶同一份）。`dropChecks` 原本的 `{ branch, hash }` 改成 `{ branch, hashes }`，回傳多 `oldest`；既有測試的呼叫與 `deepEqual` 跟著改，案例本身全部保留。

- [ ] **Step 1: 寫失敗的測試**，照 design D10 `tests/gitflow.test.mjs` 的清單逐項，每一項都要有。沿用 `makeRun`、`git`、`write`、`read`、`commitAll`、`before`、`record`；加一個 `makeSh(cwd)`（`execFile("sh", args, { cwd, env: { ...ENV, GIT_AUTHOR_NAME: "t", … } })`，不丟例外）與 `io = { isDir, sh: makeSh(dir), write: (p, text) => fs.writeFileSync(p, text) }`。分組：
  - `editChecks`：每個 `reason`；`head: null` → `changed`；`kind: "drop"` 不傳 `head` 只比分支名稱。
  - `rewordCommit`：D10 第一項全部，含中間、HEAD、第一個提交、HEAD 是合併提交（兩個父提交不變）；未暫存、已暫存、只在索引、未追蹤的修改前後 `git diff`、`git diff --cached` 逐位元組相同；`update-ref` 的四種重讀結果（測試用的 `run` 對 `update-ref` 不執行回 -1 → `failed`、執行後回 -1 → `done` 且 `updateRef` 不是 `null`、回 -1 而重讀也失敗 → `uncertain` 且 `current: null`、執行後移到第三個提交並回 1 → `uncertain` 且 `current` 是第三個）；給 `commit-tree` 相同的 `GIT_COMMITTER_DATE` 使新 HEAD 等於原本的 HEAD 再回 -1 → `failed`；`reference-transaction` hook 的反例（`before` 在 `update-ref` 前才放 hook）；名字前後空白、Latin-1 作者（`hash-object -t commit -w`）、`encoding`、`\r\n` 原樣、不以換行結尾、超過 256 KiB；`commit.gpgSign=true` 配假 `gpg.program`（成功有 `-S`、失敗分支不變）；`i18n.commitEncoding=ISO-8859-1`；`commit-tree` 中途失敗。
  - `squashCommits`：相鄰兩個與三個、含與不含 HEAD；作者與作者時間是最舊的、樹是最新的；`squashMessage` 預設訊息經 `squashCommits` 到 `cat-file` 只剩一個空行；不相鄰、含第一個、含合併 → `refused`；未提交的修改不變。
  - notes 與 hook（改訊息與壓縮都測）：hook 收到 `rebase` 與逐字等於 `rewriteMap` 的 stdin；`core.hooksPath`；沒有 hook → `hook: null`；hook `exit 1` → 分支已移動、`hook` 帶失敗；`notes.rewriteRef=refs/notes/commits` 帶過去、沒設時 `refs/notes/commits` 不變；成功、拒絕、失敗後 git 資料夾裡沒有 `aidea-rewritten-*`；linked worktree；`changed`／`failed` 時 hook 沒跑；`git version 2.39.5` 加可執行 hook → 拒絕、hook 沒跑，hook 不可執行或沒有 → 完成；`sh` 檢查回 -1、127、`rev-parse --git-path` 失敗 → `failed` 什麼都沒動，回 1 → 完成。
  - `undoRewrite`：成功（已暫存的修改還在）、HEAD 已移動、有操作進行中、推到 bare 遠端 `main` → `pushed` 帶 `origin/main`、推到別的名稱可以復原、`update-ref` 回 -1 的三種、被移到第三個提交 → `uncertain`；不跑 hook。
  - `cleanMessage` 對 `git stripspace` 逐字比對一組固定輸入。
  - 丟提交：把 `dropOf(hash)` 改成 `{ op: "rebase", ...dropArgs([hash], hash), label }`，單選既有案例全部照過；多選不相鄰兩個、含 HEAD 的全部（`noop`）、停在衝突時 `rebaseProgress` 的 `controls` 為真並能 `Continue`；D6 所有設定全開（含 `saved` 重試）；之後變空的提交略過、原本空的保留；雜湊對不到什麼都沒變；`rebase.updateRefs=true` 其他分支不動；`undoDrop` 多選、推送後 `pushed`、只丟 HEAD 後推送照常復原。
- [ ] **Step 2: 跑測試確認失敗**：`node --test tests/gitflow.test.mjs`。
- [ ] **Step 3: 實作**，照 design D3 的順序：設定（`commit.gpgSign`、`i18n.commitEncoding`、`git version` 與舊版的 hook 檢查）→ 讀提交與 `rewriteBlock` → `commit-tree`（作者三個變數、`-S`）→ 逐一 `cat-file` 比對 → 樹相同 → 寫暫存檔 → 再確認起點 → `update-ref -m <reflog> refs/heads/<分支> <新> <舊>` → 非 0 時只看重讀（先比原本 HEAD 再比新 HEAD；`undoRewrite` 先比 `newHead`）→ `done` 才 notes（`sh -c 'exec git notes copy --for-rewrite=rebase --stdin < "$1"' sh <檔案>`）再 hook（`git hook run --ignore-missing --to-stdin=<檔案> post-rewrite -- rebase`）→ `rm -f --` 暫存檔。`base` 取目標（壓縮是最舊的選取）的 `parents[0]`，第一個提交是 `null`。`dropChecks` 呼叫 `editChecks`，`undoDrop` 與 `undoRewrite` 共用 D7 第 2 步的受保護分支檢查。
- [ ] **Step 4: 跑測試確認通過**：`node --test tests/gitflow.test.mjs`，既有測試全過；`node --check mods/aidea/gitflow.js`。
- [ ] **Step 5: Commit**：`git add mods/aidea/gitflow.js tests/gitflow.test.mjs`，訊息 `feat(gitflow): 用 git 物件改訊息與壓縮、多個提交的丟棄與復原`。

---

### Task 4: 提交訊息視窗（`messageview.js`、`main.js`）

**Files:**
- Create: `mods/aidea/messageview.js`
- Modify: `mods/aidea/main.js`

**滿足**：spec `git-commit-editing`「提交訊息視窗」；design D8。

**Interfaces**：Consumes Global Constraints 的 props 與答案格式、`git.js` 的 `cleanMessage`、`utf8Length`、`MESSAGE_LIMIT`。Produces：`export class MessageView`，`main.js` 在 `props.view === "message"` 時建立它（與 `view: "reset"` 同一處）。

Brief 必須附上：Task 1 ledger 裡 `Textarea` 的按鍵結果與選定的那一條路（D8 按鍵那一點的三種做法之一）。

- [ ] **Step 1: 寫視窗**，以 `mods/aidea/resetview.js` 為範本。內容由上到下照 D8：標題列（標題與右上的 `Esc`，只有它能拖）、標籤、`Textarea`（`.flex_1()`）、右下 `Cancel`／`OK`。`init` 裡建 `TextareaState`、`set_soft_wrap(true)`、`focus()`、`set_selected_range({ start: 0, end: 0 })`，`cx.timer.after(120, …)` 再取一次焦點；`on("change")` 時 `cx.notify()`。標題列以下的內容 `on_mouse_down("left")` 只 `stop_propagation()`，不呼叫 `this.handle.focus()`。`OK` 停用：`cleanMessage(value) === ""`，或 `utf8Length(value, MESSAGE_LIMIT + 1) > MESSAGE_LIMIT`（後者在輸入下方顯示 `The message is longer than 256 KB.`）。`OK`：`setShared("aidea.message", { token, message: state.value(), at: Date.now() })` 後關閉；`Cancel`／`Esc`：寫 `message: null` 後關閉。關閉時 `state.release()`。視窗不執行 git。
- [ ] **Step 2: 接上 `main.js`**。
- [ ] **Step 3: 驗證**：`node --check mods/aidea/messageview.js mods/aidea/main.js`；`git add` 新檔後照 Global Constraints 裝到暫存 home 跑 `herdr-app check`。
- [ ] **Step 4: Commit**：`git add mods/aidea/messageview.js mods/aidea/main.js`，訊息 `feat(agita): 提交訊息視窗`。

---

### Task 5: 面板接線（`gitview.js`、`gitactions.js`、`gitscript.js`）——交給最強的模型

**Files:**
- Modify: `mods/aidea/gitview.js`、`mods/aidea/gitactions.js`、`mods/aidea/gitscript.js`

**滿足**：spec 三份裡所有畫面上的選取、選單、訊息與按鈕；design D1、D2、D4、D5、D6、D7（顯示）、D8（面板這邊）、D9、D11。

**Interfaces**

Consumes：Task 2、Task 3 的全部匯出；Task 4 的視窗 props 與答案；Task 1 選定的修飾鍵做法（brief 附上）。Produces：

```js
export function shownNotice(repo);                 // gitactions.js：repo.notice ?? draftNotice(repo)
export function ancestryOf(repo, hashOrHashes);    // 單一雜湊與一個元素的陣列用同一個鍵
export function queryAncestry(view, repo, hashOrHashes, cx, menu = null);
// GitView.clickCommit(repo, hash, cx, mods = { platform: false, shift: false })
// view.pending（reword）= { kind: "reword", token, root, request: { branch, head, hash, subject }, message, title, label, reopened?, at }
// view.pending（squash）= { kind: "squash", token, root, request: { branch, head, hashes }, message, title, label, reopened?, at }
// view.pending（drop）  = { kind: "drop", token, root, request: { branch, hashes, subjects }, at }
// repo.draft = { kind, message, request, title, label } | null；repo.picked = []；repo.anchor = null
```

- [ ] **Step 1: 多選（tasks 5.1，D1）**。`newRepo` 加 `picked: []`、`anchor: null`、`draft: null`。照 Task 1 選定的做法取得修飾鍵，`clickCommit(repo, hash, cx, mods)` 經 `pickClick`，焦點變了才 `selectCommit`；焦點是 `null` 時清掉 `repo.commit`、`repo.detail`、`repo.file`。`commitRow` 的底色改成「在 `pickedOf(repo)` 裡」；hover 只給沒選的列。`renderDetail` 在 `pickedOf(repo).length >= 2` 時最上面加 `<n> commits selected`（`t.dim`）。`loadLog(…, true)` 的結果回來時套 `pickRetain`。
- [ ] **Step 2: 右鍵與查詢（tasks 5.2，D1、D2）**。`on_item_secondary_click`：在選取裡 → `menuTarget = { kind: "commit", hash, hashes: pickedOf(repo) 依清單順序 }`；不在 → 先照一般點擊改選那一列，`hashes = [hash]`。`queryAncestry` 接受陣列：鍵 `<HEAD 雜湊>:<逗號連接>`，兩個以上時跑 D2 的四個指令，答案 `{ ancestor, sameLine, oldest, protectedBy, mergesAfter }`；快取、失敗不快取、`ancestryGen` 照舊。
- [ ] **Step 3: 選單（tasks 5.3，D2）**。`menuItems` 照 D2 的順序：單選 6 `Edit Commit Message…`、7 `Drop Commit`；多選 6 `Drop Commits`、7 `Squash Commits…`，前五項 `many: true`。多選的 `drop`／`squash` 由 `selectionShape(repo.log.commits, hashes)` 與 `selectionMenuState` 算。降級時只做單選部分。
- [ ] **Step 4: `Edit Commit Message…`（tasks 5.4，D4、D7、D8）**。第一個提交先 `ask` 確認（`rewordRoot`：標題 `Editing Initial Commit`、內容 `Are you sure you want to edit the initial commit?`、`yes: "Continue"`）。讀原訊息照 D4 第 2 步的 `view.prepareSeq`／`view.preparing` 序號規則與開窗條件（`locked` 為假）。`takeAnswers` 依 `pending.kind` 選 shared 鍵（`reset` → `aidea.reset`；`reword`、`squash` → `aidea.message`；其餘 `aidea.confirm`）；`message` 不是字串也不是 `null`、或超過 `MESSAGE_LIMIT` → 當作沒有答案。`answerPending` 的 `afterRender` 裡再讀 `aidea.message`，`clearIfSame(現在, 接到的)` 才 `setShared("aidea.message", null)`。`GitView.init` 與 `tick` 讀 `aidea.message`，`messageSweep` 為真時再讀一次、對再讀的值重跑，仍為真才清。`rewordFlow`：第 0 步 `refusedWhileLocked(view, repo, "Could not Edit Commit Message", [NOT_CLEAN], [reopen])`（新的 `actions` 參數只用在寫進 `repo.notice` 的那一種），`guarded(…, "Rewording")`，`io` 由這裡組（`sh` 照 Global Constraints、`write: writeTextFile`、`isDir(repo.root)`）；結果的訊息照 D4 的表；`Undo` 呼叫 `undoRewrite`，訊息照 D7 的表。
- [ ] **Step 5: `Squash Commits…`（tasks 5.5，D5、D7）**。讀每個選取的 `cat-file commit`（同一套序號規則），`squashMessage` 依清單順序，開視窗（`Squashed Commit Message`／`Edit message for squashed commit`）；`squashFlow`（`guarded(…, "Squashing")`）與訊息照 D5 的「顯示」，`Undo` 照 D7 右欄。
- [ ] **Step 6: `Drop Commits`（tasks 5.6，D6、D7）**。`askDrop` 的 `request` 改成 `hashes`、`subjects`；多選的確認標題 `Drop Commits`、內容 `Do you want to drop <n> commits from the <分支> branch?`。`dropFlow` 用 `dropChecks(run, { branch, hashes })` 的 `oldest` 組 `{ op: "rebase", ...dropArgs(hashes, oldest), label }`，`label` 單選短雜湊、多選 `<n> commits`；`guarded` 的狀態列說明 `Dropping commit`／`Dropping commits`。`showDropped` 的標題 `Dropped 1 commit`／`Dropped <n> commits`、內文 `dropNoticeLines`；多選的拒絕標題 `Could not Drop Commits`。`Undo` 的資料帶 `base`（最舊的丟掉的提交的 `parents[0]`），`pushed` 時 `Cannot undo drop`，下一行 `Commits from current branch have already been pushed to protected branch <名稱>`。單選的字串與行為不變。
- [ ] **Step 7: git-script（tasks 5.7，D9）**。`commit` 步驟的 `with` 轉成 `{ platform, shift }` 交給 `clickCommit`；`menu: "commit"` 的目標是 `pickedOf(repo)`（`hash` 是焦點），多選等到 `ancestryOf(repo, hashes) !== undefined`（100ms、最多 30 秒）；`message` 步驟回答 `reword`／`squash`，交給 `answerPending` 的是 `{ message }`；`confirm` 加上 `rewordRoot` 與新的錯誤句；`idle` 多看 `view.preparing === null`；`snapshot` 傳 `notice: shownNotice(repo)` 與 `pending: view.pending`。
- [ ] **Step 8: 草稿（tasks 5.8，D11）**。`rewordFlow`／`squashFlow` 的結果不是 `done` 就存 `repo.draft`（視窗交回來的原文）並在訊息加 `Reopen Message…`；`noticeButtons`、`renderNotice` 改用 `shownNotice(repo)`。`Reopen Message…` 的處理函式：`repo.draft` 是 `null` 就返回；共用序號規則，開窗條件只看 `view.busy`；讀目前 HEAD，分支 → `request.head` 是它，分離或讀不到 → `null`；`pending.reopened = true`。`clearDraft(repo)`：`repo.draft = null`、`repo.notice = withoutAction(repo.notice, "reopen")`；在重新打開後成功、重新打開的視窗 `message: null` 時呼叫。`GitView.show` 的保留集合改用 `repoKeep([...this.repos.values()], { busyRoot: this.busy?.root, pendingRoot: this.pending?.root })`。
- [ ] **Step 9: 驗證**：`node --check` 三個檔；照 Global Constraints 裝到暫存 home 跑 `herdr-app check`；Global Constraints 的測試指令全過。
- [ ] **Step 10: Commit**：`git add mods/aidea/gitview.js mods/aidea/gitactions.js mods/aidea/gitscript.js`，訊息 `feat(agita): 多選、Edit Commit Message…、Squash Commits… 與 Drop Commits`。

---

### Task 6: 文件

**Files:**
- Modify: `docs/spec.md`、`docs/internals.md`、`RECIPE.md`、`README.md`、`AGENTS.md`（有變才改）

**滿足**：tasks 6.1、6.2；AGENTS.md「改動時要同步的地方」；Task 1 的偏離。

- [ ] **Step 1: `docs/spec.md`**，照 tasks 6.1 逐項：新條目接在現有 GP 編號之後、標〔未驗證〕；改寫 GP-35、GP-111、GP-112、GP-129、GP-130、GP-131（`Undo` 加受保護分支）；KI-58 移掉多選、`Squash Commits…`、改提交訊息並補上 Non-Goals；tasks 6.1 列的每一條新 KI（用了備案 B 才加修飾鍵的那一條）；SC-02 加 `"message"`、SC-05 加三個操作、SC-06 加 `awk`、`mv`、`sh`。
- [ ] **Step 2: `docs/internals.md`**：新小節（多選與 Task 1 的探針結果、用 git 物件改寫與實測的 git 行為、丟提交的 sequence editor 與每個 `-c` 的理由、提交訊息視窗與 `Textarea` 的按鍵、`aidea.message` 的清理）；12.12 的 `with`、`message` 步驟與 `picked`、`question` 欄位；12.28 的差異表（design D0）；12.31 的 `Drop Commit`。
- [ ] **Step 3: 其餘**。`RECIPE.md`：模組清單加 `messageview.js`、`view: "message"` 的 props。`README.md` 的 git 面板一節：多選、三個新項目、草稿。`AGENTS.md`：`gitflow.js` 涵蓋範圍那一句補上改訊息、壓縮、改寫的 `Undo`；`tests/gitflow.test.mjs` 的時間有明顯變長才改。
- [ ] **Step 4: Commit**：訊息 `docs: git-commit-editing 的規格、內部說明與使用說明`。

---

### Task 7: 實機驗證（控制者與 Kay）

**滿足**：tasks 7.2–7.4；AGENTS.md「做出來的東西要能加進其他 layout」。

開始前停下來問 Kay：安裝會讓開著的編輯器重新載入，未存檔的內容會消失。

- [ ] **Step 1**：`scripts/install.sh --dry-run` 給 Kay 看，Kay 同意後 `scripts/install.sh`；結束碼 2 先看 Herdr 那邊改了什麼（Task 1 的探針是上次安裝寫的，不算被改過），不直接 `--force`。`herdr-app status` 的 `errors` 是空的。
- [ ] **Step 2**：在 `os.tmpdir()` 底下建丟棄式 repo 與 bare 遠端，用 `herdr-app do aidea.git-script` 走 tasks 7.2 的每一項，`.git/aidea-script.out.json` 對照 design 的字串（含 `picked`、`question`、草稿的兩種取消、有 merge 停在衝突時 `Reopen Message…` 照樣開窗、`post-rewrite` hook 的輸出與 note）。
- [ ] **Step 3**：請 Kay 手動確認 tasks 7.3：cmd／shift 點擊、視窗的打字、換行、`Cmd+Enter`、`Esc`、拖曳與記住位置、`OK` 的停用。
- [ ] **Step 4**：複製 `pixel-hq` 的 layout（先備份到 repo 外、在 `~/.config/herdr-app/AGENTS.local.md` 記一筆），在複製品上確認多選、選單與提交訊息視窗的位置與大小；用完刪掉複製品。在 Herdr 預設的 `main` layout 上開一次提交訊息視窗。切換 layout 之前先問 Kay；測完關掉測試窗格並把焦點還給 Kay。
- [ ] **Step 5**：驗證過的 `docs/spec.md` 條目改成〔已驗證〕，沒驗到的維持〔未驗證〕並說明；Commit：訊息 `docs: git-commit-editing 的實機驗證結果`。
