# 專案樹自動更新 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 專案樹自動反映編輯器以外的檔案變動：監看專案根目錄，有變動就把看得到的資料夾重讀一次；回到視窗時與展開資料夾時也重讀。

**Architecture:** 照 VS Code 的模式：變動的通知只當成「有東西變了」的訊號，不判讀內容。判斷邏輯（值不值得更新、哪些資料夾看得到、哪些狀態要清掉、下次等多久）放在不匯入 Herdr 的 `tree.js`；監看的生命週期與重讀的排程放在 `editor.js`，由現有的 `tick` 驅動。

**Tech Stack:** Herdr mod（`herdr` 的 `watchFolder`、`window()`）、`node --test`。

**Spec:** `openspec/changes/tree-auto-refresh/`（`proposal.md`、`design.md`、`specs/project-tree-refresh/spec.md`、`tasks.md`）。`specs/` 在執行期間唯讀；實作與情境衝突時停下來問 Kay。

## tasks.md 對應

| Task | tasks.md 項目 | 檔案 |
| --- | --- | --- |
| 1 `watchFolder` 與視窗焦點實測 | 1.1–1.5 | repo 外的實驗 mod；`design.md` Open Questions |
| 2 純邏輯 | 2.1–2.4 | `mods/aidea/tree.js`、`tests/tree.test.mjs` |
| 3 編輯器 | 3.1–3.5 | `mods/aidea/editor.js` |
| 4 文件 | 4.1–4.3 | `docs/spec.md`、`docs/internals.md`、`RECIPE.md` |
| 5 安裝與確認 | 5.1–5.4 | 無 |

`tasks.md` 5.1 的「`node --test` 全部通過」不成為步驟，收尾時依 finishing 的結果打勾。

## Global Constraints

- 測試指令：`node --test tests/dock.test.mjs tests/find.test.mjs tests/click.test.mjs tests/decl.test.mjs tests/setup.test.mjs tests/tree.test.mjs tests/fsops.test.mjs`，提交前全部要過。不要設 `AIDEA_TEST_TRASH`，不執行 `/usr/bin/trash`。
- `tree.js` 不得匯入任何模組。
- 不執行 `scripts/install.sh`（Task 5 除外），不碰 `~/.config/herdr-app`。
- repo 的任何檔案與提交訊息都不能出現工作專案的名稱、路徑、程式碼。範例路徑一律 `/path/to/project`。
- 註解只寫為什麼；不寫變更紀錄式的註解。文件用繁體中文。
- 不編輯 `openspec/changes/tree-auto-refresh/specs/` 與 `openspec/specs/`。
- 樹上的路徑是相對專案根目錄的字串，根目錄是 `""`；`watchFolder` 回報的是絕對路徑。
- 這次不新增任何介面文字（沒有新的訊息、按鈕、選單項目）。
- 右鍵選單、刪除、檔案操作的行為不得改變；`perform` 之後的重讀照舊。

**數值（原文照用）：** 合併的等待 `REFRESH_DELAY = 500`（毫秒）；上限 `REFRESH_DELAY_MAX = 2000`。

## Review Focus

1. 重讀失敗（`ls` 逾時或資料夾剛好消失）時，不能把整個子樹的展開狀態清掉。→ Task 3：只有 `ls` 成功才用 `goneDirs` 清理；Task 2 測試 `goneDirs` 在 `names` 是空陣列時的行為要明確。
2. 名稱開頭和 `.git` 相同的檔案（`.gitignore`、`.github/`）的變動要觸發更新。→ Task 2 `worthRefresh` 測試。
3. 資料夾 `src` 消失時，`src2` 的展開狀態不受影響。→ Task 2 `goneDirs` 測試。
4. 停靠面板在一輪重讀途中換到另一個專案：重讀寫進原本的工作區，不會寫到新的專案，也不會對新的專案漏掉第一次重讀。→ Task 3 的規則；Task 5 手動確認。
5. 專案樹關著時完全不監看、不重讀。→ Task 3 的條件；Task 5 截圖確認。

---

### Task 1: `watchFolder` 與視窗焦點實測

由主控者做，不派子代理；1.4 需要 Kay 切一次視窗。

**Files:**
- Create（repo 外，測完刪除）: `~/.config/herdr-app/mods/lab-watch/main.js`、`mod.json`
- Modify: `openspec/changes/tree-auto-refresh/design.md`（Open Questions）

- [ ] **Step 1: 實驗 mod**

一個 view：`props().dir` 是要監看的資料夾。`init` 裡 `cx.spawn` 一個迴圈 `for (;;) { const paths = await watchFolder(dir); … }`，每次記下：距離開始的毫秒數、路徑數、前三個路徑、是否包含 `dir` 本身、其中有幾個在 `.git/` 底下。另一個 `cx.timer.every(200, …)` 記下 `window()?.active` 每次變化的時間。畫面把最近 25 筆記錄列出來，最上面顯示總次數與總路徑數。

- [ ] **Step 2: 安裝並開一個臨時窗格**

先記下 `herdr-app status` 的 `focused_pane`。在 scratchpad 建一個暫存資料夾並 `git init`。`herdr-app do pane.split '{"direction":"down","mod":"lab-watch","props":{"dir":"<暫存資料夾>"}}'`。

- [ ] **Step 3: 用指令製造變動，每一步後截圖**

依序：建立一個檔案；刪除它；改名；建立資料夾；刪除一個非空資料夾；搬移資料夾；`git status`；`git add` 加 `git commit`；一次建立 3000 個檔案；一次刪除它們；在兩次變動之間只隔 10ms 連做 20 次（看會不會漏）。每一步等一秒再 `herdr-app shot`。

- [ ] **Step 4: 請 Kay 切到別的 app 再切回來一次**，截圖看 `active` 的變化有沒有被記到。

- [ ] **Step 5: 收拾**

`herdr-app do pane.close`、`pane.focus` 還原，刪掉 `~/.config/herdr-app/mods/lab-watch/` 與暫存資料夾，`herdr-app status` 的 errors 是空的。

- [ ] **Step 6: 記錄**

結果寫進 `design.md` 的 Open Questions（改成已確認的敘述）。停下來找 Kay 的條件：建立或刪除檔案沒有任何回報；`.git` 的路徑無法和一般路徑區分；`window()?.active` 不會變化。`openspec validate tree-auto-refresh --strict`，提交：

```bash
git add openspec/changes/tree-auto-refresh/design.md
git commit -m "docs: tree-auto-refresh 的 watchFolder 與視窗焦點實測結果"
```

---

### Task 2: 純邏輯 `tree.js`

滿足 spec：「大量或持續的變動不拖慢編輯器」（`.git`、間隔）、「清掉已經不存在的資料夾」、「專案樹自動跟上磁碟的變動」（哪些資料夾看得到）。依 design D2、D4、D6。

**Files:**
- Modify: `mods/aidea/tree.js`
- Test: `tests/tree.test.mjs`

**Interfaces:**
- Consumes: 無
- Produces（named export）:
  - `REFRESH_DELAY = 500`、`REFRESH_DELAY_MAX = 2000`
  - `worthRefresh(root: string, paths: unknown): boolean`
  - `visibleDirs(expanded: Iterable<string>, loaded: Iterable<string>): string[]`
  - `goneDirs(dir: string, names: string[], expanded: Iterable<string>, loaded: Iterable<string>): string[]`
  - `nextDelay(delay: number, pending: boolean): number`

- [ ] **Step 1: 寫失敗的測試**（加進 `tests/tree.test.mjs`，中文測試名稱）

```js
const R = "/path/to/project";

// worthRefresh
assert.equal(worthRefresh(R, [R]), true);
assert.equal(worthRefresh(R, [`${R}/src/a.js`]), true);
assert.equal(worthRefresh(R, [`${R}/a.js`]), true);
assert.equal(worthRefresh(R, [`${R}/.git`]), false);
assert.equal(worthRefresh(R, [`${R}/.git/index`, `${R}/.git/objects/ab/cd`]), false);
assert.equal(worthRefresh(R, [`${R}/.gitignore`]), true);
assert.equal(worthRefresh(R, [`${R}/.github/workflows/ci.yml`]), true);
assert.equal(worthRefresh(R, [`${R}/.gitlab-ci.yml`]), true);
assert.equal(worthRefresh(R, [`${R}/vendor/lib/.git/index`]), true);          // 子模組的 .git 不忽略
assert.equal(worthRefresh(R, [`${R}/.git/index`, `${R}/src/a.js`]), true);    // 只要有一個算數
assert.equal(worthRefresh(R, ["/path/to/other/a.js"]), false);
assert.equal(worthRefresh(R, ["/path/to/project2/a.js"]), false);             // 名稱開頭相同的另一個專案
assert.equal(worthRefresh(R, []), false);
assert.equal(worthRefresh(R, null), false);
assert.equal(worthRefresh(R, undefined), false);
assert.equal(worthRefresh(R, "x"), false);
assert.equal(worthRefresh(R, [null, 42, `${R}/a.js`]), true);                 // 不是字串的項目略過
assert.equal(worthRefresh("", [`/a.js`]), false);                            // 沒有根目錄

// visibleDirs
assert.deepEqual(visibleDirs(new Set(), [""]), [""]);
assert.deepEqual(visibleDirs(new Set(["src"]), []), []);                      // 根目錄還沒讀過
assert.deepEqual(visibleDirs(new Set(["src"]), ["", "src"]), ["", "src"]);
assert.deepEqual(visibleDirs(new Set(["src"]), [""]), [""]);                  // 展開但還沒讀過
assert.deepEqual(visibleDirs(new Set(["src/lib"]), ["", "src", "src/lib"]), [""]);              // 上層收合
assert.deepEqual(visibleDirs(new Set(["src", "src/lib", "docs"]), ["", "src", "src/lib", "docs"]), ["", "docs", "src", "src/lib"]);
assert.deepEqual(visibleDirs(new Set(["src", "src/lib/deep"]), ["", "src", "src/lib", "src/lib/deep"]), ["", "src"]);  // 中間一層收合

// goneDirs
const exp = new Set(["src", "src/lib", "src/lib/deep", "src2", "docs"]);
const ld = ["", "src", "src/lib", "src/lib/deep", "src2", "docs"];
assert.deepEqual(goneDirs("", ["src", "src2", "docs"], exp, ld), []);
assert.deepEqual(goneDirs("", ["src2", "docs"], exp, ld).sort(), ["src", "src/lib", "src/lib/deep"]);
assert.deepEqual(goneDirs("src", [], exp, ld).sort(), ["src/lib", "src/lib/deep"]);
assert.deepEqual(goneDirs("src", ["lib"], exp, ld), []);
assert.deepEqual(goneDirs("src", ["other"], exp, ld).sort(), ["src/lib", "src/lib/deep"]);
assert.deepEqual(goneDirs("docs", [], exp, ld), []);                          // 底下本來就沒有東西
assert.deepEqual(goneDirs("", [], new Set(), [""]), []);                      // 根目錄自己不會被回傳
assert.deepEqual(goneDirs("", ["src"], new Set(["src2"]), ["", "src2"]), ["src2"]);  // 只在 expanded 或只在 loaded 的都算

// nextDelay
assert.equal(REFRESH_DELAY, 500);
assert.equal(REFRESH_DELAY_MAX, 2000);
assert.equal(nextDelay(500, true), 1000);
assert.equal(nextDelay(1000, true), 2000);
assert.equal(nextDelay(2000, true), 2000);
assert.equal(nextDelay(500, false), 500);
assert.equal(nextDelay(2000, false), 500);
```

- [ ] **Step 2: 跑測試確認失敗**

Run: `node --test tests/tree.test.mjs`
Expected: FAIL（新的 export 不存在）

- [ ] **Step 3: 實作**

- `worthRefresh`：`root` 是空的或 `paths` 不是陣列 → `false`。對每個字串項目：等於 `root` → 算數；以 `root + "/"` 開頭時取相對路徑，它不是 `.git` 也不以 `.git/` 開頭 → 算數。
- `visibleDirs`：`loaded` 沒有 `""` → `[]`。結果是 `""` 加上每一個「在 `loaded` 裡、在 `expanded` 裡、而且每一層上層資料夾都在 `expanded` 裡」的路徑；`""` 排最前面，其餘依字串排序。
- `goneDirs`：候選是 `expanded` 與 `loaded` 的聯集裡位於 `dir` 底下的路徑（`dir` 是 `""` 時是所有非空路徑；不含 `dir` 自己）。對每個候選，取它在 `dir` 底下的第一層名稱；不在 `names` 裡就回傳。結果不重複。
- `nextDelay`：`pending ? Math.min(delay * 2, REFRESH_DELAY_MAX) : REFRESH_DELAY`。

- [ ] **Step 4: 跑測試確認通過**

Run: `node --test tests/tree.test.mjs`
Expected: PASS

- [ ] **Step 5: 提交**

```bash
git add mods/aidea/tree.js tests/tree.test.mjs
git commit -m "feat: 專案樹自動更新的純邏輯"
```

---

### Task 3: 編輯器 `editor.js`

滿足 spec 的全部六個 Requirement。依 design D1–D3、D5、D6。這個檔案匯入 Herdr，沒有單元測試。

**Files:**
- Modify: `mods/aidea/editor.js`

**Interfaces:**
- Consumes: Task 2 的 `worthRefresh`、`visibleDirs`、`goneDirs`、`nextDelay`、`REFRESH_DELAY`；`herdr` 的 `watchFolder`（加進現有的匯入）；現有的 `loadDir(dir, cx, ws)`、`shown()`、`tick(cx)`、`window()`、`cx.spawn`、`cx.sleep`。
- Produces: 無（沒有其他模組依賴這次新增的成員）

- [ ] **Step 1: 狀態**

`init` 加：`this.watch = null;`（`{ root, handle } | null`）、`this.refresh = { scheduled: false, running: false, again: false, delay: REFRESH_DELAY };`、`this.wasActive = true;`。

- [ ] **Step 2: `loadDir` 清掉消失的資料夾（design D6）**

只有 `ls` 成功（`r` 不是 `null` 而且 `r.code === 0`）時，在 `tree.entries.set(dir, rows)` 之後：用 `goneDirs(dir, rows.filter((e) => e.dir).map((e) => e.name), tree.expanded, tree.entries.keys())` 算出路徑，從 `tree.expanded` 與 `tree.entries` 刪掉。`ls` 失敗時照現在的行為寫入空清單，但不做清理：一次逾時不該把整個子樹的展開狀態清光；真的消失的資料夾會在它的上層重讀時被清掉。

- [ ] **Step 3: 展開時一律重讀（design D3）**

`treeRows` 裡展開資料夾的那一行，拿掉 `if (!this.tree.entries.has(path))`，一律 `this.loadDir(path, cx)`。`toggleTree` 開啟時的根目錄讀取不改（開啟後由 Step 5 的監看啟動負責重讀）。

- [ ] **Step 4: `requestRefresh(cx)` 與 `refreshVisible(cx)`（design D2）**

```js
requestRefresh(cx) {
  if (!this.tree.open || !this.root || !this.shown()) return;
  const r = this.refresh;
  if (r.running) { r.again = true; return; }
  if (r.scheduled) return;
  r.scheduled = true;
  cx.spawn(async (cx) => {
    await cx.sleep(r.delay);
    r.scheduled = false;
    await this.refreshVisible(cx);
  });
}

async refreshVisible(cx) {
  const r = this.refresh, ws = this.ws;
  if (!ws.root || !ws.tree.open) return;
  r.running = true;
  try {
    for (const dir of visibleDirs(ws.tree.expanded, ws.tree.entries.keys())) {
      ws.tree.loading.delete(dir);
      await this.loadDir(dir, cx, ws);
    }
  } finally {
    r.running = false;
    const pending = r.again;
    r.again = false;
    r.delay = nextDelay(r.delay, pending);
    if (pending && this.ws === ws) this.requestRefresh(cx);
    cx.notify();
  }
}
```

`ws.tree.loading.delete(dir)` 是為了讓這次重讀一定發生（`loadDir` 遇到正在讀取的資料夾會直接返回）；較舊那次讀取的結果會被序號丟掉。這和右鍵選單操作後的重讀是同一個做法。

- [ ] **Step 5: 監看由 `tick` 比對（design D1）**

`tick(cx)` 裡呼叫 `this.syncWatch(cx)`：

```js
syncWatch(cx) {
  const want = this.tree.open && this.shown() && this.root ? this.root : null;
  if ((this.watch?.root ?? null) === want) return;
  this.watch?.handle?.cancel();
  this.watch = null;
  if (!want) return;
  const watch = { root: want, handle: null };
  this.watch = watch;
  this.requestRefresh(cx);
  cx.spawn(async (cx) => {
    for (;;) {
      if (this.watch !== watch) return;
      let paths;
      try {
        watch.handle = watchFolder(want);
        paths = await watch.handle;
      } catch {
        watch.handle = null;
        return;
      }
      if (this.watch !== watch) return;
      if (worthRefresh(want, paths)) this.requestRefresh(cx);
    }
  });
}
```

`catch` 之後不清掉 `this.watch`：`root` 留著，所以 `syncWatch` 不會每 400ms 重試一次；要等監看對象改變才會再試。`cancel()` 會讓 `await` 以空清單完成，迴圈下一圈發現 `this.watch !== watch` 就結束。

`checking()`（Herdr 的檢查模式）時不啟動監看：`syncWatch` 開頭 `if (checking()) return;`。

- [ ] **Step 6: 回到視窗時重讀（design D5）**

`tick(cx)` 裡：`const active = window()?.active !== false; if (active && !this.wasActive) this.requestRefresh(cx); this.wasActive = active;`。

- [ ] **Step 7: 驗證**

Run: `node --check mods/aidea/editor.js`
Expected: 無輸出

Run: `grep -n "tree.entries.has(path)) this.loadDir" mods/aidea/editor.js`
Expected: 無輸出

Run: `grep -c "watchFolder" mods/aidea/editor.js`
Expected: `2`（匯入一處、呼叫一處）

- [ ] **Step 8: 提交**

```bash
git add mods/aidea/editor.js
git commit -m "feat: 專案樹監看專案並自動重讀"
```

---

### Task 4: 文件

**Files:**
- Modify: `docs/spec.md`、`docs/internals.md`、`RECIPE.md`

**Interfaces:**
- Consumes: 前三個 Task 的實際結果；`design.md`（含 Open Questions 的實測結果與「其他編輯器的做法」一節）。

- [ ] **Step 1: `docs/spec.md`**

「專案樹」一節：UI-20 的「第一次展開時才讀取內容」改成「每次展開都重新讀取」。在該節最後新增條目，編號接續（先 `grep -n "UI-4" docs/spec.md`），每條標〔未驗證〕，一條對應 spec.md 的一個 Requirement，共六條。SC-06 的外部相依如果列了 Herdr 的 API，加上 `watchFolder`。已知問題新增：監看啟動失敗或被 Herdr 回收時不會自己恢復，靠回到視窗時與展開時的重讀；子資料夾裡的 `.git`（子模組）的變動不會被忽略。依 Task 1 的結果補上其他沒有驗證的情況。

- [ ] **Step 2: `docs/internals.md`**

專案樹的部分新增一節：監看的生命週期（`syncWatch` 由 `tick` 比對三個條件、為什麼集中比對）；為什麼整個重讀而不判讀事件；`requestRefresh` 與 `refreshVisible` 的合併與間隔規則；回到視窗時重讀與它補的是什麼；`loadDir` 的清理與為什麼只在 `ls` 成功時做；為什麼寫死忽略 `.git`；參考的其他編輯器做法（VS Code 的 75ms 與 500ms、取得焦點時重新整理；JetBrains 切回來時重新整理；Zed 沒有退路）。Task 1 的實測結果寫進限制清單。

- [ ] **Step 3: `RECIPE.md`**

專案樹的說明加上：會自動跟上編輯器以外的變動；展開時與回到視窗時也會重讀。

- [ ] **Step 4: 檢查並提交**

Run: `grep -rn -E "/Users/|coding/" docs/spec.md docs/internals.md RECIPE.md | grep -v "/path/to/project" | grep -v "~/.config/herdr-app"`
Expected: 沒有新增的工作專案路徑（與 `git diff` 對照）

```bash
git add docs/spec.md docs/internals.md RECIPE.md
git commit -m "docs: 專案樹自動更新的規格條目、內部說明與使用說明"
```

---

### Task 5: 安裝與確認

由主控者與 Kay 一起做，不派子代理。

- [ ] **Step 1:** `scripts/install.sh --dry-run`，確認清單只有 `mods/aidea/editor.js` 與 `mods/aidea/tree.js`。
- [ ] **Step 2:** 問過 Kay 後 `scripts/install.sh`；`herdr-app status` 的 errors 是空的；`herdr-app check ~/.config/herdr-app/mods/aidea` 通過。
- [ ] **Step 3:** 還原沙盒並開沙盒窗格；主控者用終端機指令加截圖確認 `tasks.md` 5.2 的各項（建立、刪除、改名；收合的資料夾展開後是新的；專案樹關著時的變動在開啟後看得到；只動 `.git` 時不重讀）。
- [ ] **Step 4:** 把 `tasks.md` 5.3 的清單給 Kay。依回報修正，確認過的 `docs/spec.md` 條目改成〔已驗證〕並提交。
