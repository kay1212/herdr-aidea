# git-merge-window Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** agita 的衝突檔案可以按 `Merge…` 打開三方合併視窗，逐個區塊選邊或自己改，寫回並標成已解決。

**Architecture:** 切區塊、區塊狀態、結果組合、畫面的列與點擊換算放在不匯入任何模組的 `merge3.js`。git 的參數與解析在 `git.js`；讀三個版本與寫回的流程在只匯入 `git.js` 的 `gitflow.js`，用真實暫存 repo 測。視窗是 `aidea` 這個 mod 的 `view: "merge"`（`mergeview.js`），由 `gitactions.js` 用 `openOverlay({ kind: "window" })` 開出。視窗與面板之間不加鎖，靠「衝突的身分沒變」與「磁碟內容沒被改過才寫入」保護。

**Tech Stack:** Herdr mod（JavaScript、gpui-kit）、`node --test`、git（`LC_ALL=C`）。

**Spec:** `openspec/changes/git-merge-window/`（`proposal.md`、`design.md` 的 D0–D11、`specs/git-merge-window/spec.md`、`tasks.md`）。`specs/` 在執行期間唯讀；實作與情境衝突時停下來問 Kay。design.md 的 Context 有每個 git 與 Herdr 行為的查證結果，實作照它，不要憑記憶改。

自審建議：等級 1（新模組、新的判斷邏輯、新規格）— 已經過五輪外部審查（t1c、t1d、t2n），最後一輪結論是可以開始實作；Kay 2026-12-09 指示略過自審。

## tasks.md 對應

| Task | tasks.md 項目 | 檔案 |
| --- | --- | --- |
| 1 探針 | 4.1 | 丟棄式 mod（放在 Herdr home，不進 repo）；結果寫進 `openspec/changes/git-merge-window/design.md` 的 Open Questions |
| 2 切區塊與結果 | 1.1–1.3 | `mods/aidea/merge3.js`、`tests/merge3.test.mjs` |
| 3 衝突檔案的身分與路徑 | 2.1–2.2；4.2 的 `scriptSnapshot` | `mods/aidea/git.js`、`tests/git.test.mjs` |
| 4 讀取與寫入 | 3.1–3.2 | `mods/aidea/gitflow.js`、`tests/gitflow.test.mjs` |
| 5 入口 | 4.2（其餘） | `mods/aidea/gitactions.js`、`mods/aidea/gitscript.js`、`tests/gitscript.test.mjs` |
| 6 合併視窗 | 4.3–4.7；4.2 的 `main.js` | `mods/aidea/mergeview.js`、`mods/aidea/main.js`、`mods/aidea/confirmview.js` |
| 7 文件 | 5.1 | `docs/spec.md`、`docs/internals.md`、`RECIPE.md`、`AGENTS.md`（測試指令加上 `merge3`） |
| 8 安裝與實機確認 | 6.1–6.5 | 控制者與 Kay；`docs/spec.md` 只改驗證標記；開始前停下來問 Kay |

Task 1 與 Task 8 由控制者自己做（要動 Kay 的 Herdr、要 Kay 用滑鼠），不派給子代理。Task 1 開始前要先問 Kay。

## Global Constraints

- 測試指令：`node --test tests/dock.test.mjs tests/find.test.mjs tests/click.test.mjs tests/decl.test.mjs tests/setup.test.mjs tests/tree.test.mjs tests/fsops.test.mjs tests/git.test.mjs tests/gitflow.test.mjs tests/gitscript.test.mjs tests/merge3.test.mjs` 與 `bash tests/install.test.sh`，提交前全部要過。
- `merge3.js` 與 `git.js` 不匯入任何模組；`gitflow.js` 只匯入 `git.js`。`gitflow.js` 的函式第一個參數是 `run(args, opts?)`，回傳 `{ code, stdout, stderr }`、不丟例外（結束碼 -1 表示無法執行或逾時）。
- 所有 git 指令經 `gitRunner`（`env LC_ALL=C git …`，逾時 60 秒）。
- **路徑**：收 pathspec 的指令（`ls-files`、`add`、`reset`、`checkout`、`rm`）一律 `:(literal)<路徑>`，解析結果只取 `path` 完全相同的那筆。`git check-attr` 與 `git cat-file --path=` 收的是字面路徑，**不可加 `:(literal)`**。
- **比兩個 blob 的指令（原文照用）**：`git diff --no-color --no-ext-diff --no-textconv --text --no-indent-heuristic --inter-hunk-context=0 -U0 --diff-algorithm=histogram <共同祖先> <一邊>`。
- **屬性查詢（原文照用）**：`git check-attr -z filter working-tree-encoding ident -- <路徑>`，輸出是 NUL 分隔的「路徑、屬性、值」；值是 `unspecified` 或 `unset` 才算沒有指定。
- **衝突的身分**：三個 blob 雜湊加三個模式，照畫面順序 `[共同祖先, 左, 右]`。`accept` 模式左是 stage 2、右是 stage 3；`restore` 模式左是 stage 3、右是 stage 2。只差模式也算不同。
- **區塊**：`{ kind, base: [s, e], left: [s, e], right: [s, e] }`，半開區間、0 起算；`kind` 是 `same`、`left`、`right`、`both`、`conflict`。兩邊的修改在共同祖先上的範圍重疊或相接就併成一組。
- **區塊狀態**：`{ left, right, order, edited }`；`left`／`right` 是 `"none" | "applied" | "ignored"`；有沒有編輯一律用 `edited !== null` 判斷（空字串是合法的結果）。
- **寫入的結果名稱**：`done`、`changed`、`stale`、`superseded`、`failed`（帶 `written`）。
- 上限：每個版本 1 MiB、20000 行；工作目錄形式的結果 UTF-8 位元組數 1 MiB。
- 視窗：`openOverlay({ mod: "aidea", kind: "window", key: "aidea-merge", width: 0.9, height: 0.9, frame: "none", props: { view: "merge", root, path, mode, left, right } })`。
- `shared` 鍵：`aidea.merge`（`{ [root + "\n" + path]: { mode, identity, states, at } }`）、`aidea.merge.draft`（`{ [root + "\n" + path]: { identity, block, base, text, at } }`）；各最多 20 筆、30 天。
- `v_virtual_list` 的列繪製函式裡不能註冊任何事件處理器，也不能建立狀態（會丟例外）。事件的位置與 `bounds` 要除以 `settings().zoom`。
- 按鈕與標題文字（原文照用）：`Merge…`、`Apply Non-Conflicting`、`Left`、`All`、`Right`、`↑`、`↓`、`Show Base`、`Show Result`、`>>`、`<<`、`×`、`↺`、`Done`、`Cancel`、`Accept Left`、`Accept Right`、`Apply`、`Close`、`Discard`；欄標題 `Yours (<目前分支或短雜湊>)`、`Result`、`Theirs (<對象>)`，`restore` 模式是 `Your Changes`、`Result`、`Committed`；編輯區 `Editing change <k> of <n>`；計數 `<n> changes · <m> conflicts`、`All changes processed`。
- 訊息文字（原文照用）：
  - 停用原因：`Merge needs both sides and a common ancestor`、`Only regular files can be merged here`
  - `This file is no longer in conflict.`
  - 不能合併的原因：`Binary file`、`Not UTF-8 text`、`File is too large to merge here`、`The file in the working tree is too large or not UTF-8 text`、`Only regular files can be merged here`、`This file is converted by git when checked out`；下一行 `Use Accept Yours / Accept Theirs in agita to take one side.`（`restore` 模式 `Use Keep My Changes / Keep Committed in agita to take one side.`）
  - 確認：`Discard this merge?`；`Apply with unprocessed changes?` 加說明 `<n> changes are not processed (<m> conflicts). The file is written as the Result column shows it now.`；`Overwrite <檔名>?` 加說明 `It was changed outside this window since the merge started.`
  - `The result is larger than 1 MiB.`
  - `This file's conflict changed since the window opened. Close and open Merge… again.`
  - `This file was resolved elsewhere while the result was being written. Check it in agita.`
- 註解只寫為什麼；不寫變更紀錄式的註解。工作專案的名稱、路徑、程式碼不能進 repo，範例路徑寫 `/path/to/project`。
- 不直接改 `~/.config/herdr-app/mods/aidea*`；安裝只在 Task 8、問過 Kay 之後。

## Review Focus

1. 檔名含 `[`、`*`、`?`、非 ASCII 字元或 `: `：讀取、寫入、屬性查詢都只作用在指定的那個檔案。→ Task 3、Task 4 的測試。
2. 換行：CRLF 檔、檔尾沒有換行、「兩邊都要」而先放的一邊沒有結尾換行、`core.autocrlf=true`。→ Task 2、Task 4 的測試。
3. 視窗開著時檔案或衝突被別處改掉（編輯器存檔、面板 `Accept Theirs`、`Abort`、只改模式）：不寫入或先問。→ Task 4 的測試。
4. 有 git filter 的檔案：不進合併畫面，檔案與索引不變。→ Task 4 的測試。
5. 縮放不是 100% 時點欄邊按鈕：命中的區域正確。→ Task 1 的探針、Task 2 的 `hitZone` 測試。

---

### Task 1: 探針（控制者，開始前問 Kay）

**Files:**
- Create（Herdr home，不進 repo，用完刪掉）：`~/.config/herdr-app/mods/merge-probe/main.js`、`mod.json`
- Modify：`openspec/changes/git-merge-window/design.md` 的 Open Questions

**Interfaces:**
- Produces：兩個結論，寫進 design：(a) 外層 `on_mouse_down` 加清單 `on_item_click` 能不能換算出點到的區域；(b) `writeTextFile` 是否保留執行權限。(a) 不成立時記 `Deviation:` 並把 Task 2 的 `hitZone` 與 Task 6 的欄邊按鈕換成 design D5 寫的替代做法（清單上方一排對目前區塊作用的按鈕）。

- [ ] **Step 1: 問 Kay**：說明要放一個名為 `merge-probe` 的丟棄式 mod 到 Herdr home、請 Kay 點幾下，用完刪掉。Kay 同意才往下。
- [ ] **Step 2: 寫探針 mod**：`kind: "window"` 的畫面，裡面一個 `v_virtual_list`（30 列、每列畫出「左文字｜`>> ×`｜中文字 `↺`｜`× <<`｜右文字」，按鈕區固定寬 56、`↺` 區 24），外層 `div` 註冊 `on_mouse_down("left")` 記下 `local_position.x / zoom` 與 `bounds.width / zoom` 並 `stop_propagation`，清單註冊 `on_item_click`。每次點擊把「列、x、寬度、換算出的區域、zoom」附加寫進 `/tmp/merge-probe.log`（`writeTextFile`）。畫面上另有一顆按鈕：對 `/tmp/merge-probe-exec.sh`（先用 `exec` 建成 `0755`）呼叫 `writeTextFile` 改內容，再 `exec("stat", ["-f", "%Lp", …])` 把權限寫進同一個 log。
- [ ] **Step 3: 開啟並請 Kay 操作**：`herdr-app do mod.open '{"name":"merge-probe"}'`；請 Kay 依序點某一列的 `>>`、`×`、中間文字、`↺`、右邊的 `×`、`<<`，再按權限那顆按鈕；然後把 Herdr 縮放調到不是 100% 再點一輪。
- [ ] **Step 4: 讀 log 判斷**：每次點擊換算出的區域與 Kay 點的一致、兩種縮放都對 → (a) 成立。權限仍是 `755` → (b) 保留。
- [ ] **Step 5: 寫回 design 並清理**：把兩個結論寫進 Open Questions 對應的兩條（改成已確認的敘述，含日期）；(a) 不成立時照上面 Produces 的說明在 ledger 記 `Deviation:`。刪掉 `~/.config/herdr-app/mods/merge-probe/`、`/tmp/merge-probe*`。`openspec validate git-merge-window --strict`。
- [ ] **Step 6: Commit**：`git add openspec/changes/git-merge-window/design.md && git commit -m "docs: git-merge-window 探針結果寫進 design"`

---

### Task 2: 切區塊與結果

**Files:**
- Create: `mods/aidea/merge3.js`
- Test: `tests/merge3.test.mjs`

**Interfaces:**
- Consumes：Task 1 的結論（`hitZone` 是否需要）。
- Produces（全部具名匯出，沒有任何 import）：
  - `splitLines(text: string): string[]`：每行帶自己的結尾；`""` 回 `[]`。
  - `parseHunks(stdout: string): { baseStart, baseEnd, sideStart, sideEnd }[] | null`：只讀行首 `@@ ` 的行；`stdout` 有內容卻沒有任何 `@@` 回 `null`；空字串回 `[]`。
  - `mergeBlocks(base: string[], left: string[], right: string[], leftHunks, rightHunks): Block[]`
  - `initialStates(blocks): (State | null)[]`（`same` 是 `null`）；`applySide(states, i, side)`、`ignoreSide(states, i, side)`、`resetBlock(states, i)`、`setEdited(states, i, text)`、`applyNonConflicting(blocks, states, which: "left" | "right" | "all")`：都回傳新的陣列，不改傳入的。
  - `handled(block, state): boolean`、`touched(states, draft): boolean`、`counts(blocks, states): { changes, conflicts }`
  - `blockResult(block, state, lines: { base, left, right }): string`
  - `eolOf(lines: { base, left, right }): "\n" | "\r\n"`
  - `resultText(blocks, states, lines): string`
  - `toEditor(text): string`（`\r\n` → `\n`）、`fromEditor(text, eol): string`（`eol` 是 `\r\n` 時 `\n` → `\r\n`）
  - `worktreeForm(raw: string[], filtered: string[]): "same" | "crlf" | "other"`、`toWorktree(text, form): string`（`crlf` 時 `/\r?\n/g` → `\r\n`）
  - `utf8Bytes(text): number`
  - `displayRows(blocks, states, lines, { showBase }): Row[]`，`Row = { block, first, kind, handled, edited, left: { n, text } | null, mid: { n, text } | null, right: { n, text } | null }`；`text` 已去掉結尾換行。
  - `hitZone(x, width, { gutter, reset }): "left-text" | "left-apply" | "left-ignore" | "middle" | "reset" | "right-ignore" | "right-apply" | "right-text"`：三個文字欄平分 `width - 2 * gutter`；左按鈕區前半是 `left-apply`、後半 `left-ignore`；右按鈕區前半 `right-ignore`、後半 `right-apply`；中欄最右 `reset` 寬是 `reset`。
  - `mergeKey(root, path): string`（`root + "\n" + path`）、`sameIdentity(a, b): boolean`、`saveRecord(map, key, record, now): object`（清掉 30 天以前的、最多留 20 筆、丟最舊的）、`dropRecord(map, key): object`、`usableProgress(record, { mode, identity, blockCount }): boolean`

- [ ] **Step 1: 寫純邏輯的失敗測試**（`tests/merge3.test.mjs`），涵蓋 design D11 第一段列的每一項。必含這些確切的案例：

```js
test("splitLines keeps each line's own ending", () => {
  assert.deepEqual(splitLines(""), []);
  assert.deepEqual(splitLines("a\nb"), ["a\n", "b"]);
  assert.deepEqual(splitLines("a\r\nb\n"), ["a\r\n", "b\n"]);
});

test("parseHunks reads only the @@ lines", () => {
  assert.deepEqual(parseHunks("@@ -2 +2 @@ a\n-b\n+B\n"), [{ baseStart: 1, baseEnd: 2, sideStart: 1, sideEnd: 2 }]);
  assert.deepEqual(parseHunks("@@ -4,0 +5,2 @@\n+x\n+y\n"), [{ baseStart: 4, baseEnd: 4, sideStart: 4, sideEnd: 6 }]);
  assert.deepEqual(parseHunks("@@ -1,2 +0,0 @@\n-a\n-b\n"), [{ baseStart: 0, baseEnd: 2, sideStart: 0, sideEnd: 0 }]);
  assert.deepEqual(parseHunks(""), []);
  assert.equal(parseHunks("Binary files a/x and b/y differ\n"), null);
});

test("adjacent changes from the two sides are one conflict", () => {
  const blocks = mergeBlocks(L("a\nb\nc\nd\n"), L("a\nB\nc\nd\n"), L("a\nb\nC\nd\n"),
    [{ baseStart: 1, baseEnd: 2, sideStart: 1, sideEnd: 2 }], [{ baseStart: 2, baseEnd: 3, sideStart: 2, sideEnd: 3 }]);
  assert.deepEqual(blocks.map((b) => b.kind), ["same", "conflict", "same"]);
  assert.deepEqual(blocks[1], { kind: "conflict", base: [1, 3], left: [1, 3], right: [1, 3] });
});

test("the same change on both sides is one both block, applied once", () => { /* left 與 right 都把 b 改成 B：kind "both"，applySide 任一邊後 resultText 只有一個 B */ });

test("a conflict keeps identical neighbouring lines inside it", () => { /* base a b c、left A B c、right a B c：一個 conflict，base [0,2]、left [0,2]、right [0,2] */ });

test("both sides in click order", () => { /* 先 right 再 left：結果是 right 的行接 left 的行 */ });

test("a side without a final newline does not glue to the next piece", () => {
  // base "a\n"、left "foo"、right "bar\n"，先左後右
  assert.equal(resultText(blocks, states, lines), "foo\nbar\n");
});

test("eolOf looks for the first line that has an ending", () => {
  assert.equal(eolOf({ left: ["only-one-line"], base: ["a\r\n", "b\r\n"], right: ["a\r\n"] }), "\r\n");
  assert.equal(eolOf({ left: ["x"], base: [], right: ["y"] }), "\n");
});

test("an empty edit is a result, not the absence of one", () => { /* setEdited(states, i, "")：handled 為真，blockResult 是 "" */ });

test("toWorktree does not double an existing CR", () => {
  assert.equal(toWorktree("a\r\nb\n", "crlf"), "a\r\nb\r\n");
  assert.equal(toWorktree("a\nb\n", "same"), "a\nb\n");
});

test("worktreeForm", () => {
  assert.equal(worktreeForm(["a\n", "b\n", "c\n"], ["a\n", "b\n", "c\n"]), "same");
  assert.equal(worktreeForm(["a\n", "b\n", "c\n"], ["a\r\n", "b\r\n", "c\r\n"]), "crlf");
  assert.equal(worktreeForm(["a\n", "b\n", "c\n"], ["a\r\n", "b\n", "c\r\n"]), "other");
  assert.equal(worktreeForm(["a\n", "b\n", "c\n"], ["A\n", "b\n", "c\n"]), "other");
});

test("utf8Bytes counts bytes, not characters", () => { assert.equal(utf8Bytes("中a"), 4); });

test("hitZone", () => {
  const layout = { gutter: 56, reset: 24 };   // width 1000：文字欄各 296
  assert.equal(hitZone(10, 1000, layout), "left-text");
  assert.equal(hitZone(300, 1000, layout), "left-apply");
  assert.equal(hitZone(340, 1000, layout), "left-ignore");
  assert.equal(hitZone(400, 1000, layout), "middle");
  assert.equal(hitZone(640, 1000, layout), "reset");
  assert.equal(hitZone(660, 1000, layout), "right-ignore");
  assert.equal(hitZone(690, 1000, layout), "right-apply");
  assert.equal(hitZone(900, 1000, layout), "right-text");
});
```

  其餘照 design D11 補齊：`counts`（含衝突只處理一邊：仍算未處理而 `blockResult` 是那一邊）、`touched`、`applyNonConflicting` 三種、`resetBlock`、兩個相隔三行的衝突是兩塊、共同祖先是空的、`displayRows`（三欄補齊、空區塊至少一列、行號、`showBase`）、`fromEditor`／`toEditor`、`saveRecord` 的 20 筆與 30 天、`dropRecord` 只刪自己的、`usableProgress`（身分、模式或區塊數不同回 `false`）。

- [ ] **Step 2: 跑測試確認失敗**：`node --test tests/merge3.test.mjs`，預期因為模組不存在而失敗。

- [ ] **Step 3: 寫與 git 對照的測試**（同一個檔案）。在 `os.tmpdir()` 建暫存 repo（環境照 `tests/gitflow.test.mjs` 的 `ENV`），`git hash-object -w` 寫入三個版本，用 Global Constraints 的 `git diff` 取兩邊的修改範圍，餵給 `mergeBlocks`：
  - 先用一組已知輸入試 `git merge-file -p --diff-algorithm=histogram`：結束碼 129 才 `t.skip`；255 或其他錯誤讓測試失敗。
  - 案例：手寫的邊界案例（相鄰、同位置各自新增、一邊刪一邊改、檔尾有沒有換行、CRLF、共同祖先是空的），加上固定種子（自己寫的線性同餘產生器，不用 `Math.random`）產生至少 400 組；行的內容取自 `["", "}", "a", "  a", "b", "return x;"]` 這種小字彙，每組隨機做 1–4 個新增、刪除、改行。
  - 每組三個斷言，逐位元組：`applyNonConflicting(all)` 加每個衝突 `applySide(left)` 再 `ignoreSide(right)` 的 `resultText` 等於 `git merge-file -p --ours`；換邊等於 `--theirs`；git 結束碼 0 時這裡沒有 `conflict` 而且 `all` 之後等於 git 的輸出，大於 0 時至少一個 `conflict`。
  - 同樣的案例在 `git config diff.interHunkContext 20` 加 `.gitattributes` 含 `* binary` 的 repo 再跑一遍。
  - 結束時 `t.diagnostic` 印出 git 版本與實際比對的組數；沒有被跳過而組數是 0 算失敗。

- [ ] **Step 4: 實作 `mods/aidea/merge3.js`**：照 Interfaces 與 design D3、D4、D5（`displayRows`）、D8（`toWorktree`、位元組數）、D9（紀錄的規則）。`resultText` 串接時，除了整個檔案的最後一行，沒有結尾換行的行補上 `eolOf` 的結果。

- [ ] **Step 5: 跑測試**：`node --test tests/merge3.test.mjs`，全過；對照那一組實際有執行（看 diagnostic 的組數）。再跑 Global Constraints 的完整測試指令。

- [ ] **Step 6: Commit**：`git add mods/aidea/merge3.js tests/merge3.test.mjs && git commit -m "feat: 三方合併的區塊、狀態與結果（merge3.js）"`

---

### Task 3: 衝突檔案的身分與路徑

**Files:**
- Modify: `mods/aidea/git.js`（`parseUnmerged`、`acceptSteps`、`scriptSnapshot`；新增匯出）
- Test: `tests/git.test.mjs`

**Interfaces:**
- Produces：
  - `parseUnmerged(stdout)`：每筆多 `oids: { 1?, 2?, 3? }` 與 `modes: { 1?, 2?, 3? }`（字串）；既有的 `path`、`stages` 不變。
  - `literal(path): string`（`:(literal)${path}`）
  - `unmergedPathArgs(path): string[]`（`["ls-files", "-u", "-z", "--", literal(path)]`）
  - `conflictIdentity(entry, mode: "accept" | "restore"): { oids: [base, left, right], modes: [base, left, right] } | null`（三個 stage 不齊回 `null`）
  - `mergeAvailability(entry): { ok: boolean, reason: string | null }`（原因用 Global Constraints 的兩句）
  - `blobSizeArgs(oid)`（`["cat-file", "-s", oid]`）、`blobArgs(oid)`（`["cat-file", "blob", oid]`）、`filteredBlobArgs(path, oid)`（`["cat-file", "--filters", `--path=${path}`, oid]`）、`blobDiffArgs(baseOid, sideOid)`（Global Constraints 的指令）、`attrArgs(path)`（Global Constraints 的指令）
  - `parseAttrs(stdout, path): { converted: boolean } | null`：三個屬性都是 `unspecified` 或 `unset` 時 `converted: false`；輸出裡找不到這個路徑的三筆回 `null`。
  - `acceptSteps(side, entry, mode)`：所有路徑參數改成 `literal(path)`，其餘不變。
  - `resolveArgs(path, mode)`：`accept` 是 `["add", "--", literal(path)]`，`restore` 是 `["reset", "-q", "--", literal(path)]`。
  - `scriptSnapshot({ …, progressFiles = [] })`：`progress` 多一個 `files: [{ path, buttons: [{ label, disabled }] }]`。

- [ ] **Step 1: 寫失敗測試**。必含：

```js
test("parseUnmerged carries each stage's blob and mode", () => {
  const out = "100644 aaa 1\tf.txt\x00100755 bbb 2\tf.txt\x00100644 ccc 3\tf.txt\x00";
  assert.deepEqual(parseUnmerged(out), [{ path: "f.txt", stages: [1, 2, 3], oids: { 1: "aaa", 2: "bbb", 3: "ccc" }, modes: { 1: "100644", 2: "100755", 3: "100644" } }]);
});

test("conflictIdentity is in screen order", () => {
  assert.deepEqual(conflictIdentity(entry, "accept"), { oids: ["aaa", "bbb", "ccc"], modes: ["100644", "100755", "100644"] });
  assert.deepEqual(conflictIdentity(entry, "restore"), { oids: ["aaa", "ccc", "bbb"], modes: ["100644", "100644", "100755"] });
  assert.equal(conflictIdentity({ ...entry, stages: [2, 3] }, "accept"), null);
});

test("mergeAvailability", () => {
  assert.deepEqual(mergeAvailability(entry), { ok: true, reason: null });
  assert.deepEqual(mergeAvailability(twoStages), { ok: false, reason: "Merge needs both sides and a common ancestor" });
  assert.deepEqual(mergeAvailability(symlinkOnOneSide), { ok: false, reason: "Only regular files can be merged here" });
});

test("pathspec commands take the path literally, attribute commands take it as is", () => {
  assert.deepEqual(unmergedPathArgs("a[1].txt"), ["ls-files", "-u", "-z", "--", ":(literal)a[1].txt"]);
  assert.deepEqual(attrArgs("a[1].txt"), ["check-attr", "-z", "filter", "working-tree-encoding", "ident", "--", "a[1].txt"]);
  assert.deepEqual(filteredBlobArgs("a[1].txt", "abc"), ["cat-file", "--filters", "--path=a[1].txt", "abc"]);
  assert.deepEqual(acceptSteps("ours", entry, "accept"), [["checkout", "--ours", "--", ":(literal)f.txt"], ["add", "--", ":(literal)f.txt"]]);
});

test("parseAttrs", () => {
  const z = (...parts) => parts.join("\x00") + "\x00";
  assert.deepEqual(parseAttrs(z("中: 文.txt", "filter", "unspecified", "中: 文.txt", "working-tree-encoding", "unspecified", "中: 文.txt", "ident", "unset"), "中: 文.txt"), { converted: false });
  assert.deepEqual(parseAttrs(z("f", "filter", "lfs", "f", "working-tree-encoding", "unspecified", "f", "ident", "unspecified"), "f"), { converted: true });
  assert.equal(parseAttrs("", "f"), null);
});
```

  另外：`blobDiffArgs` 的完整參數逐項比對；`sameIdentity` 不在這裡（在 `merge3.js`）；`acceptSteps` 的 `restore` 模式與缺 stage 的 `rm` 也是 `literal`；`scriptSnapshot` 帶 `progressFiles` 時 `progress.files` 的形狀，沒帶時是 `[]`；既有測試裡比對 `acceptSteps` 與 `parseUnmerged` 結果的斷言照新形狀更新。

- [ ] **Step 2: 跑測試確認失敗**：`node --test tests/git.test.mjs`。
- [ ] **Step 3: 實作**（`git.js`）。
- [ ] **Step 4: 跑完整測試指令**。`tests/gitflow.test.mjs` 裡比對 `parseUnmerged` 結果或 `acceptSteps` 指令文字而失敗的斷言，在這個 Task 一併更新（只改預期值，不改流程）。
- [ ] **Step 5: Commit**：`git add mods/aidea/git.js tests/git.test.mjs tests/gitflow.test.mjs && git commit -m "feat: 衝突檔案的身分、Merge… 的可用判斷，路徑一律照字面"`

---

### Task 4: 讀取與寫入

**Files:**
- Modify: `mods/aidea/gitflow.js`（新增 `readMergeInput`、`applyMerged`；`finishRestore` 與 `continueOp` 的路徑改成 `literal`）
- Test: `tests/gitflow.test.mjs`

**Interfaces:**
- Consumes：Task 3 的匯出；`merge3.js` 的 `parseHunks`、`splitLines`、`worktreeForm` 由呼叫端（測試、Task 6）使用——`gitflow.js` 只匯入 `git.js`，所以 `readMergeInput` 回傳原始資料，不自己切區塊。
- Produces：
  - `readMergeInput(run, { path, mode }, readFile): Promise<Input>`，`readFile(path)` 回傳字串、`null`（不存在）或丟例外（讀不了）。`Input` 是：
    - `{ kind: "resolved" }`
    - `{ kind: "unmergeable", reason }`（原因是 Global Constraints 的六句之一）
    - `{ kind: "failed", failed: { command, result } }`
    - `{ kind: "ready", identity, texts: { base, left, right }, filtered: { base, left, right }, diffs: { left, right }, disk }`（`diffs` 是兩次 `git diff` 的 stdout；`filtered` 是三次 `cat-file --filters` 的 stdout；`disk` 是 `readFile` 的結果）
    - 順序照 design D2：`ls-files`（身分與模式）→ `cat-file -s`（任何一份超過 1 MiB 就不讀內容）→ `cat-file blob`（NUL、`�`、行數）→ `readFile` → `check-attr` 與 `cat-file --filters` → `git diff`。是否 `same`／`crlf`／其他由呼叫端用 `worktreeForm` 判斷；`check-attr` 顯示有指定時 `readMergeInput` 直接回 `unmergeable`（`This file is converted by git when checked out`）。
  - `applyMerged(run, { path, identity, mode }, write, chmod = null): Promise<{ outcome, written, failed }>`
    - `write(): Promise<boolean>`：寫入成功回 `true`，磁碟內容與基準不同回 `false`；丟例外算 `failed`（`written: false`）。
    - `chmod: null | (() => Promise<{ code, stdout, stderr }>)`。
    - 步驟照 design D8：重讀身分（不同 → `changed`；`ls-files` 失敗 → `failed`、`written: false`）→ `write`（`false` → `stale`）→ 再讀身分（不同 → `superseded`；失敗 → `failed`、`written: true`）→ `chmod`（有才做；失敗 → `failed`、`written: true`）→ `resolveArgs`（失敗 → `failed`、`written: true`）→ `done`。

- [ ] **Step 1: 寫失敗測試**（真實暫存 repo；沿用檔案裡的 `ENV`、`git`、`makeRun`、`write`、`read`）。先加一個建立衝突的 helper：`conflictRepo(t, { base, ours, theirs, name = "f.txt", config = [], attributes = null })`，回傳 `{ dir, run }`，repo 停在 merge 的衝突上；另一個 `restoreConflict(t, …)` 用 `git stash apply` 做出放回修改的衝突（stage 2 是 HEAD、stage 3 是 stash）。測試清單（每一項一個 `test`）：
  - `readMergeInput`：
    - 正常：`kind` 是 `ready`，`texts` 是三個版本的內容，`identity` 等於 `conflictIdentity(parseUnmerged(…)[0], "accept")`，`disk` 是帶衝突標記的檔案內容，`diffs.left` 含 `@@`。
    - `git add` 之後：`resolved`。
    - 一邊是 symlink（用 `git update-index --index-info` 做 stage）：`unmergeable`、`Only regular files can be merged here`。
    - 內容有 NUL：`Binary file`。內容是 `Buffer.from([0xff, 0xfe, 0x41])`：`Not UTF-8 text`。
    - 20001 行：`File is too large to merge here`。blob 超過 1 MiB：同一句，而且 `run` 的紀錄裡沒有對那個 oid 的 `cat-file blob`。
    - `readFile` 丟例外：`The file in the working tree is too large or not UTF-8 text`。
    - `core.autocrlf=true`：`ready`，`worktreeForm(Object.values(texts), Object.values(filtered))` 是 `crlf`。`core.autocrlf=input`：`same`。`.gitattributes` 的 `f.txt eol=crlf`：`crlf`。
    - `.gitattributes` 的 `filter=up`（config 設 `filter.up.clean`／`smudge`）：`unmergeable`、`This file is converted by git when checked out`；檔名換成 `a[1].txt` 與 `中文.txt` 各再一次。`working-tree-encoding=UTF-16`：同一句。
  - `applyMerged`（`write` 用測試自己的實作：讀檔比對基準後寫入，模擬 `writeTextFile`）：
    - `accept`：`done`；檔案是結果；`git ls-files -u` 是空的；接著 `continueOp` 完成 merge。
    - `restore`：`done`；`git status --porcelain` 是 ` M f.txt`；接著 `finishRestore` 回 `done`。
    - 開啟之後在終端機 `git checkout --theirs f.txt && git add f.txt`：`changed`，檔案不變。
    - 只用 `git update-index --index-info` 把 stage 2 的模式改成 `100755`：`changed`。
    - `write` 回 `false`：`stale`，`ls-files -u` 仍是三筆。
    - `write` 在被呼叫時先把檔案改成別的內容再照規則比對：`stale`，後改的內容還在。
    - `write` 寫完後順便 `git merge --abort`：`superseded`；`chmod` 沒被呼叫；`git status --porcelain` 是空的。
    - `git add` 失敗（測試的 `run` 對 `add` 回 `code: 1`）：`failed`、`written: true`；換回正常的 `run` 再呼叫一次（`write` 的基準改成結果）得到 `done`。`restore` 模式的 `reset` 失敗同樣測一次。
    - 第一個 `ls-files` 失敗：`failed`、`written: false`，檔案不變。
    - `chmod` 回 `code: 1`：`failed`、`written: true`。
  - 整檔選邊與 `keepSide` 對照：helper `bothWays(t, setup, { mode, side })` 把同一個 repo 做兩份，一份跑 `keepSide`，一份跑 `applyMerged`（結果是那一邊 `toWorktree` 後的內容，`chmod` 照那一邊的模式用 `fs.chmodSync`），比對檔案位元組、`fs.statSync(…).mode & 0o111`、`git ls-files -s`、`git status --porcelain`。矩陣：`accept`／`restore` × 左／右 ×（沒有轉換、`core.autocrlf=true`、`eol=crlf`）；權限另測兩邊都是 `100755` 而工作目錄 `0644`、兩邊都是 `100644` 而工作目錄 `0755`、兩邊不同。
  - `crlf` 形式的 `Apply`：工作目錄是 CRLF，`git cat-file blob :f.txt` 是 LF。
  - `a1.txt` 與 `a[1].txt` 同時衝突：`readMergeInput`、`applyMerged`、`keepSide`、`finishRestore`、`continueOp`（另一個檔案仍有衝突標記時不被加入索引）都只動到指定的那一個。

- [ ] **Step 2: 跑測試確認失敗**：`node --test tests/gitflow.test.mjs`。
- [ ] **Step 3: 實作**（`gitflow.js`）。`finishRestore` 的兩個 `reset` 與 `continueOp` 的 `add`，路徑都經 `literal`。
- [ ] **Step 4: 跑完整測試指令**。
- [ ] **Step 5: Commit**：`git add mods/aidea/gitflow.js tests/gitflow.test.mjs && git commit -m "feat: 合併視窗的讀取與寫回流程，Continue 與 Done 的路徑照字面"`

---

### Task 5: 入口

**Files:**
- Modify: `mods/aidea/gitactions.js`（`button`、`conflictRows`、`renderProgress`、`withText`；新增 `openMergeWindow`）
- Modify: `mods/aidea/gitscript.js`（把檔案按鈕傳進快照）
- Test: `tests/gitscript.test.mjs`

**Interfaces:**
- Consumes：`mergeAvailability`、`scriptSnapshot` 的 `progressFiles`（Task 3）。
- Produces：
  - `button(t, id, label, onClick, { disabled, active, tooltip })`：`tooltip` 有值時掛 `.tooltip(tooltip)`。
  - `conflictRows` 的每個檔案在 `Open` 後面多一個 `{ id: "merge", label: "Merge…", disabled, reason, run }`；`disabled` 只看 `mergeAvailability(entry)`，不看 `view.busy`。
  - `openMergeWindow(repo, entry, mode)`：照 Global Constraints 的 `openOverlay` 呼叫。`mode` 是 `"accept"`（提示列）或 `"restore"`（放回衝突畫面）；`left`／`right` 是欄標題：`accept` 用 `Yours (${where 的目前分支或短雜湊})` 與 `Theirs (${repo.progress.target})`，`restore` 用 `Your Changes` 與 `Committed`。
  - `withText` 的比對內容加上每個衝突檔案的 `oids` 與 `modes`。
  - `gitscript.js`：組快照時傳 `progressFiles: conflictFiles(view, repo).map((f) => ({ path: f.path, buttons: f.buttons.map((b) => ({ label: b.label, disabled: Boolean(b.disabled) })) }))`；`conflict`／`pick` 步驟可以點 `Merge…`（停用時照既有規則回報）。

- [ ] **Step 1: 寫失敗測試**（`tests/gitscript.test.mjs`，照檔案裡既有的假畫面寫法）：merge 衝突的快照裡 `progress.files[0].buttons` 的 `label` 依序是 `Open`、`Merge…`、`Accept Yours`、`Accept Theirs`；一邊刪除的檔案 `Merge…` 的 `disabled` 是 `true`；放回衝突的畫面是 `Open`、`Merge…`、`Keep My Changes`、`Keep Committed`。
- [ ] **Step 2: 跑測試確認失敗**：`node --test tests/gitscript.test.mjs`。
- [ ] **Step 3: 實作**。`renderProgress` 畫檔案按鈕時把 `b.reason` 當 `tooltip` 傳給 `button`（只在 `disabled` 時）。
- [ ] **Step 4: 跑完整測試指令**；`node --check mods/aidea/gitactions.js mods/aidea/gitscript.js`。
- [ ] **Step 5: Commit**：`git add mods/aidea/gitactions.js mods/aidea/gitscript.js tests/gitscript.test.mjs && git commit -m "feat: 衝突檔案的 Merge… 按鈕與停用原因"`

---

### Task 6: 合併視窗

**Files:**
- Create: `mods/aidea/mergeview.js`
- Modify: `mods/aidea/main.js`（`p.view === "merge"` 用 `MergeView`）
- Modify: `mods/aidea/confirmview.js`（`wrap` 選項）

**Interfaces:**
- Consumes：`merge3.js` 全部匯出（Task 2）；`readMergeInput`、`applyMerged`（Task 4）；`conflictIdentity`、`unmergedPathArgs` 等（Task 3）；Task 1 的結論（欄邊按鈕用位置換算，或改用清單上方的一排按鈕）；`gitactions.js` 的 `button` 與 `gitRunner`（若 `gitRunner` 沒有匯出，在 `mergeview.js` 用同樣的寫法包 `exec("env", ["LC_ALL=C", "git", …], { cwd, timeout: 60000 })`，不要改 `gitactions.js`）。
- Produces：`export class MergeView { init(p, cx); render(cx) }`；`ConfirmView` 接受 `p.wrap`（真時說明可以換行，預設維持單行截斷）。

這個 Task 沒有 `node --test` 能跑的畫面測試；可測的邏輯都已經在 `merge3.js` 與 `gitflow.js`。交付的檢查是 `node --check`、完整測試指令仍然全過、對暫存副本跑 `herdr-app check`（只驗語法與匯入）。畫面由 Task 8 在實機確認。

- [ ] **Step 1: `confirmview.js` 的 `wrap`**：`p.wrap` 為真時說明那個 `div` 不加 `truncate().whitespace_nowrap()`；其餘不變。
- [ ] **Step 2: 載入（design D2）**：`init` 取得焦點（同 `ConfirmView`），`cx.spawn` 呼叫 `readMergeInput`（`readFile` 用 `readTextFile`）。依結果進四種畫面之一：載入中、`resolved`（`This file is no longer in conflict.` 加 `Close`）、`unmergeable`（原因、一行指引、`Close`）、`failed`（指令與輸出、`Close`）、`ready`。`ready` 時：`splitLines` 三個版本、`parseHunks` 兩個 diff（任何一個回 `null` 當成 `failed`）、`worktreeForm`（`other` 當成 `unmergeable`：`This file is converted by git when checked out`）、`mergeBlocks`、`initialStates`；再讀 `shared("aidea.merge")` 與 `shared("aidea.merge.draft")`，`usableProgress` 為真就接著用，草稿身分相符就讓那個區塊回到編輯中。
- [ ] **Step 3: 三欄清單（design D5）**：`displayRows` 的結果用 `v_virtual_list` 畫，列高與字級照 `difftab.js`（`Math.ceil(size * 1.8)`、等寬字、tab 補成空白）。底色：`conflict` 用 `${t.ansi1}55`、`left`／`right`／`both` 用 `${t.ansi4}55`，左右欄只在那一邊有修改的區塊上色；處理過的不上底色、行號旁一個淡色記號；`edited` 另標；目前的區塊欄邊加粗。欄邊的 `>>`、`×`、`<<`、`↺` 只畫在區塊第一列。**列的繪製函式裡不註冊任何事件**。
- [ ] **Step 4: 點擊**（Task 1 成立時）：外層 `div` 的 `on_mouse_down("left")` 在 `e.local_position && e.bounds` 都有時記下 `{ x: e.local_position.x / zoom, width: e.bounds.width / zoom }` 並 `cx.stop_propagation()`；清單的 `on_item_click(key)` 取出記錄後清掉，用 `hitZone` 得到區域：
  - 沒有記錄：只把那一列的區塊設成目前的區塊。
  - 該列是區塊第一列而且區域是按鈕：`left-apply`／`right-apply` → `applySide`，`left-ignore`／`right-ignore` → `ignoreSide`，`reset` → `resetBlock`（只對該邊還沒處理的、或已處理過的區塊有作用，與畫出來的按鈕一致）。
  - 區域是 `middle`、區塊不是 `same`、不是 `Show Base`：開啟編輯。
  - 其他：設成目前的區塊。
  - 正在編輯時：點的是編輯中那一塊自己的按鈕，先放棄編輯再做動作；其他情況先收回編輯再做動作。
  - Task 1 不成立時，改成清單上方一排對目前區塊作用的按鈕（`>>`、`×`、`Edit`、`↺`、`×`、`<<`），點列只選取區塊。
- [ ] **Step 5: 工具列**：標題列（路徑、計數）、`Apply Non-Conflicting` 的 `Left`／`All`／`Right`、`↑`／`↓`（跳到上一個或下一個還沒處理的修改並 `scroll_to_item`；都處理完就在所有修改之間跳）、`Show Base`／`Show Result`。所有按鈕的 `on_mouse_down` 都 `stop_propagation`（`button()` 已經這樣做）；只有標題列留給 Herdr 拖動視窗。
- [ ] **Step 6: 編輯區（design D6）**：在清單與下方按鈕之間；`EditorState.new({ language: langOf(path), value: toEditor(blockResult(…)), … })`（建立方式照 `editor.js` 的 `open`），`Done`、`Cancel`、⌘Enter、Esc。`Done` 時取 `fromEditor(value, eol)`：與 `draft.base` 相同就等同 `Cancel`，否則 `setEdited`。編輯器的 `change` 事件每次都把草稿寫進 `aidea.merge.draft`（自己的 key），收回或放棄時刪掉自己那一筆。
- [ ] **Step 7: 下方按鈕與 Esc（design D7、D8）**：
  - `Cancel` 與 Esc（沒有在編輯）：`touched` 為假直接關；為真開 `ConfirmView`（標題 `Discard this merge?`、說明是檔名、按鈕 `Discard`），確認後刪掉進度與草稿、關視窗。確認的收發照 `treemenu.js` 刪除確認的寫法（`token` 與 `aidea.confirm`）。
  - `Apply`：`counts.changes > 0` 時先確認（`wrap: true`、高度 200）；`toWorktree(resultText(…), form)`；`utf8Bytes` 超過 1 MiB 顯示訊息不寫；呼叫 `applyMerged`，`write` 是 `writeTextFile(abs, text, disk)` 包成「成功回 `true`、因內容不符而拒絕回 `false`」（先重讀磁碟比對再寫；`writeTextFile` 自己丟的 stale 例外也回 `false`）。
  - `Accept Left`／`Accept Right`：`touched` 時先確認；結果是那一邊的原始內容經 `toWorktree`；`chmod` 是 `exec("chmod", [模式是 100755 ? "+x" : "-x", abs])`；同樣呼叫 `applyMerged`。
  - 各結果照 design D8：`done` 刪進度關視窗；`changed` 與 `superseded` 顯示訊息、只留 `Close`（`superseded` 也刪進度）；`stale` 重讀磁碟後確認覆蓋（重讀失敗就只說明原因），同意後以新內容當基準再做一次；`failed` 顯示指令與輸出，`written` 為真才把基準改成剛寫入的內容。
  - 執行期間所有按鈕停用。
- [ ] **Step 8: 記住進度（design D9）**：區塊狀態每次改變用 `saveRecord` 寫 `aidea.merge`；結束（`done`、`superseded`、確認過的 `Cancel`）之後設一個「已結束」旗標，之後不再寫。
- [ ] **Step 9: `main.js`**：`p.view === "merge"` 用 `MergeView`。
- [ ] **Step 10: 檢查**：`node --check mods/aidea/mergeview.js mods/aidea/main.js mods/aidea/confirmview.js`；完整測試指令；把 repo 的 mod 安裝到暫存的 `HERDR_APP_HOME`（`scripts/install.sh --no-check`，照 `tests/install.test.sh` 的做法建暫存 home）後對它跑 `herdr-app check <暫存 home>/mods/aidea`，沒有錯誤。不碰真正的 Herdr home。
- [ ] **Step 11: Commit**：`git add mods/aidea/mergeview.js mods/aidea/main.js mods/aidea/confirmview.js && git commit -m "feat: 三方合併視窗"`

---

### Task 7: 文件

**Files:**
- Modify: `docs/spec.md`、`docs/internals.md`、`RECIPE.md`、`AGENTS.md`

- [ ] **Step 1: `docs/spec.md`**：GP 章從 GP-84 起新增條目，全部標〔未驗證〕並寫明只有哪些測試涵蓋：入口與停用；視窗與各種不能合併的畫面；版本來源與區塊（含與 git 標記的差別）；選邊、`×`、`↺`、Apply Non-Conflicting、`Show Base`、上一個與下一個；編輯區；`Apply`／`Accept`／`Cancel` 與五種結果；記住進度與草稿；與面板同時操作的結果（照 design D10 的表）。GP-82 補上路徑照字面（原本的 bug 已修）。KI-38 改寫成合併視窗的限制，另加已知限制：過長的行截斷、含 U+FFFD 的檔案、中間欄不是整欄可編輯、欄邊按鈕沒有提示、有 filter 等轉換的檔案不能合併、衝突區塊的範圍與 git 標記不同、寫檔後到標成已解決之前編輯器存檔會被加入索引、與面板或終端機同時操作不上鎖。
- [ ] **Step 2: `docs/internals.md`** 第 12 節新增小節：合併視窗的結構（`mergeview.js`、`merge3.js`、`gitflow.js` 的兩個函式各管什麼）、切區塊的規則與 `git diff` 的旗標為什麼要那幾個、身分與五種結果、簽出轉換的判斷、清單裡不能註冊事件所以用位置換算（或 Task 1 的替代做法）、進度與草稿的存法、Task 1 的兩個探針結果。
- [ ] **Step 3: `RECIPE.md`**：衝突按鈕那一段加 `Merge…` 與合併視窗；模組清單加 `merge3.js`、`mergeview.js`；props 加 `{ view: "merge", root, path, mode, left, right }` 與 `ConfirmView` 的 `wrap`；git 子指令與外部程式清單加 `cat-file`、`check-attr`、`diff`（blob）、`chmod`；shared 鍵加 `aidea.merge`、`aidea.merge.draft`。
- [ ] **Step 4: `AGENTS.md`**：測試那一節的模組說明加上 `mods/aidea/merge3.js`（三方合併的區塊與結果，沒有任何 import），`node --test` 的指令加上 `tests/merge3.test.mjs`。
- [ ] **Step 5: 檢查**：文件裡沒有工作專案的名稱或路徑；`openspec validate git-merge-window --strict`。
- [ ] **Step 6: Commit**：`git add docs/spec.md docs/internals.md RECIPE.md AGENTS.md && git commit -m "docs: 合併視窗的規格、內部結構與 RECIPE"`

---

### Task 8: 安裝與實機確認（控制者，開始前停下來問 Kay）

照 `tasks.md` 的 6.1–6.5，不另外跑完整測試（finishing 的 Step 1 會跑）。

- [ ] **Step 1**：`scripts/install.sh --dry-run` 的輸出給 Kay 看；Kay 存檔並同意後 `scripts/install.sh`。
- [ ] **Step 2**：在 `/tmp` 的丟棄式 repo 做出三種衝突檔案（一般文字、二進位、一邊刪除），用 git-script 把一般文字檔的 `Merge…` 點開，`herdr-app shot` 存到 repo 外看初始畫面；二進位檔同樣點開看畫面（只有說明與 `Close`）；一邊刪除的檔案看快照裡 `Merge…` 是停用的。
- [ ] **Step 3**：請 Kay 用滑鼠照 `tasks.md` 6.3 的清單做，我每一步對照 `git status`、`git ls-files -u`、檔案內容。
- [ ] **Step 4**：`pixel-hq` 的複製品（`layout.clone`）上打開一次合併視窗，截圖確認；複製品刪掉、切回原本的 layout、焦點還給 Kay。
- [ ] **Step 5**：`docs/spec.md` 把實機看過的部分寫進各條的附註（整條都確認過才改成〔已驗證〕）；刪掉暫存 repo 與截圖；`tasks.md` 6.x 打勾；commit。
