# 專案樹右鍵選單 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 在專案樹上按右鍵出現選單，提供新增、剪下、複製、貼上、複製路徑、找引用、限定資料夾搜尋、改名十個項目。

**Architecture:** 判斷邏輯放在不匯入 Herdr 的 `tree.js`；檔案操作放在不匯入 Herdr 的 `fsops.js`（`exec` 由外部傳入，測試對真實暫存檔執行）；選單的畫面、各項目的動作與操作後的同步放在 `treemenu.js`，以 view 為參數；`editor.js` 只負責接線。

**Tech Stack:** Herdr mod（`gpui-kit`、`gpui-base`、`herdr`）、`node --test`、macOS 內建 `perl`。

**Spec:** `openspec/changes/tree-context-menu/`（`proposal.md`、`design.md`、`specs/tree-context-menu/spec.md`、`tasks.md`）。`specs/` 在執行期間唯讀；實作與情境衝突時停下來問 Kay。

## tasks.md 對應

| Task | tasks.md 項目 | 檔案 |
| --- | --- | --- |
| 1 元件行為實驗 | 1.1、1.2 | repo 外的實驗 mod；`design.md` Open Questions |
| 2 純邏輯 | 2.1–2.6 | `mods/aidea/tree.js`、`tests/tree.test.mjs` |
| 3 檔案操作 | 3.1–3.4 | `mods/aidea/fsops.js`、`tests/fsops.test.mjs` |
| 4 搜尋限定資料夾 | 5.3（彈窗與 `searchText`） | `mods/aidea/search.js`、`mods/aidea/lib.js` |
| 5 選單與動作 | 4.2、5.1、6.3、6.5、6.7、6.8 | `mods/aidea/treemenu.js`（新） |
| 6 編輯器接線 | 4.1、4.3、5.2、5.3（`openSearch`）、6.1、6.2、6.3a、6.4、6.6 | `mods/aidea/editor.js` |
| 7 文件 | 7.1–7.4、1.3 | `docs/spec.md`、`docs/internals.md`、`RECIPE.md`、`AGENTS.md` |
| 8 安裝與確認 | 8.1–8.4 | 無 |

`tasks.md` 8.1 的「`node --test` 全部通過」不成為步驟，收尾時依 finishing 的結果打勾。

**Deviation（執行時寫進 ledger，收尾寫回 design.md）：**

- `Deviation: Context/D1 — was 選單、動作、同步都在 editor.js → now 搬到新檔 mods/aidea/treemenu.js，editor.js 只接線 — tasks.md 第 4、5、6 組都改 editor.js，合成一個 Task 太大`
- `Deviation: tasks 1.3 — was 實驗結果記進 docs/internals.md → now Task 1 先記在 design.md Open Questions，Task 7 再寫進 docs/internals.md — 避免兩個 Task 改同一個檔案`
- `Deviation: D2 — was menuPosition(point, size, bounds) 回傳位置 → now 另有 menuSize(items)，menuPosition 回傳 { x, y, height } — 高度不夠時選單要捲動，需要夾過的高度`
- `Deviation: D2 — was 沒有 rewriteAll → now 新增 rewriteAll(paths, from, to) — 樹的 expanded 與 entries 的鍵要整批改寫，獨立出來才測得到`

## Global Constraints

- 測試指令：`node --test tests/dock.test.mjs tests/find.test.mjs tests/click.test.mjs tests/decl.test.mjs tests/setup.test.mjs tests/tree.test.mjs tests/fsops.test.mjs`，提交前全部要過。
- `tree.js`、`fsops.js` 不得匯入 `herdr`、`gpui-kit`、`gpui-base`。
- 不執行 `scripts/install.sh`（Task 8 除外），不碰 `~/.config/herdr-app`。
- repo 的任何檔案與提交訊息都不能出現工作專案的名稱、路徑、程式碼。範例路徑一律 `/path/to/project`。
- 註解只寫為什麼；不寫變更紀錄式的註解。介面文字用英文，文件用繁體中文。
- 不編輯 `openspec/changes/tree-context-menu/specs/` 與 `openspec/specs/`。
- 外部程式的路徑一律以參數陣列傳入，不組進 shell 或 Perl 的程式字串。
- 樹上的路徑是相對專案根目錄的字串，根目錄是 `""`；分頁、歷史、鎖用絕對路徑。

**型別（所有 Task 共用）：**

```js
// Target：選單的對象。根目錄（空白處）是 { path: "", dir: true }
{ path: string, dir: boolean }
// Clip：工作區的剪貼狀態
{ path: string, dir: boolean, cut: boolean } | null
// FsResult：fsops 每個函式的回傳
{ ok: true } | { ok: false, code: "exists" | "missing" | "xdev" | "failed", message: string }
// exec：與 Herdr 的 exec 相同。程式啟動不了時 reject
(cmd: string, args: string[], opts?: { cwd?: string, timeout?: number }) => Promise<{ code: number, stdout: string, stderr: string }>
```

**選單項目的 id 與文字（順序固定，`|` 是分隔線）：**

`newFile` "New File…"、`newDir` "New Directory…" | `cut` "Cut"、`copy` "Copy"、`copyPath` "Copy Path"、`copyRelPath` "Copy Relative Path"、`paste` "Paste" | `usages` "Find Usages"、`findInFiles` "Find in Files…" | `rename` "Rename…"

**介面訊息（原文照用）：**

| 情況 | 文字 |
| --- | --- |
| `code: "exists"` | `Already exists: <名稱>` |
| `code: "missing"` | `No longer exists: <名稱>` |
| `code: "xdev"` | `Can't move to another volume` |
| `code: "failed"` | `Failed: <message>` |
| 另一個檔案操作進行中 | `A file operation is still running` |
| 存檔被鎖擋下 | `Not saved: the file is being moved or copied` |
| 受影響的分頁正在存檔 | `Try again: a file is still being saved` |
| 把資料夾貼進自己 | `Can't paste a folder into itself` |
| 名稱是空字串 | `Name can't be empty` |
| 名稱是 `.` 或 `..` | `Name can't be . or ..` |
| 名稱含 `/` | `Name can't contain /` |
| 名稱含控制字元 | `Name can't contain control characters` |
| 名稱前後有空白 | `Name can't start or end with a space` |

**元素 id：** 選單容器 `aidea-tree-menu`，項目 `aidea-tm-<id>`。選單寬 200，項目高 24，分隔線佔高 9，上下內距各 4。

## Review Focus

1. 名稱含空白、引號、`$`、中文、以 `-` 開頭：檔案操作照常成功，不被當成選項或展開。→ Task 3 測試。
2. 專案樹是舊的（項目已在編輯器外被刪除或搬走）時操作它：回報 `missing`，不留下佔位檔。→ Task 3 測試。
3. 改名一個已展開、底下還有展開子資料夾的資料夾：所有展開狀態與已讀取的清單都跟著換到新路徑，名稱開頭相同的鄰居（`src` 與 `src2`）不受影響。→ Task 2 `rewriteAll` 測試。
4. 來源是指向資料夾的符號連結：當成一個連結搬移或複製，不跟進去，目的不會變成一個實體資料夾佔位後失敗。→ Task 3 測試。
5. 面板很矮或很窄時在角落開選單：選單整個在範圍內，高度被夾住。→ Task 2 `menuPosition` 測試。

---

### Task 1: 元件行為實驗

由主控者與 Kay 一起做，不派子代理。右鍵無法用指令送出，需要 Kay 實際操作。

**Files:**
- Create（repo 外）: `~/.config/herdr-app/mods/lab-treemenu/main.js`、`mod.json`（實驗完刪除）
- Modify: `openspec/changes/tree-context-menu/design.md`（Open Questions）

- [ ] **Step 1: 寫實驗 mod**

一個 view：最外層 `div().id("lab-root").relative().size_full()`，裡面左邊一欄十個有 id 的列、右邊一個 `Editor`。列的 `on_mouse_down("right")` 記下列號；外層的 `on_mouse_down("right")` 記下 `local_position`、`position`、`settings().zoom`；外層 `on_size_change` 記下大小。按下後在 `local_position / zoom` 畫一個 `absolute()` 的 200×120 方塊（最後一個子元素），方塊有 `on_mouse_down_out` 把自己關掉，方塊裡一個有 `on_click` 的列。畫面底部用文字顯示上述所有數值與「方塊內的點擊次數」「Editor 是否收到游標移動」。

- [ ] **Step 2: 跟 Kay 說明要裝什麼，取得同意後安裝**

實驗 mod 放進 `~/.config/herdr-app/mods/lab-treemenu/`。名稱不用 `aidea` 開頭，和安裝腳本管理的資料夾分開。先記下 `herdr-app status` 的 `focused_pane`，再 `herdr-app do pane.split '{"direction":"right","mod":"lab-treemenu"}'`。

- [ ] **Step 3: 請 Kay 操作，主控者截圖判斷**

請 Kay 依序：在第 3 列按右鍵；在方塊蓋住 Editor 的地方按左鍵；點方塊裡的列；點方塊外面。每一步後 `herdr-app shot <scratchpad>/lab-N.png`。

通過條件：
- 方塊畫在列與 Editor 的上方，左上角在滑鼠位置。
- 點方塊蓋住 Editor 的地方，Editor 的游標沒有移動。
- 點方塊外面，方塊關閉。
- 外層拿到的 `local_position` 是相對外層的座標。

- [ ] **Step 4: 縮放不是 1 時重做 Step 3 的第一項**

先問 Kay 能不能暫時改縮放。改之前記下原值，測完還原。通過條件：方塊左上角仍在滑鼠位置。

- [ ] **Step 5: 收拾**

`herdr-app do pane.close`、`herdr-app do pane.focus` 還原焦點，刪掉 `~/.config/herdr-app/mods/lab-treemenu/`，`herdr-app status` 的 errors 是空的。

- [ ] **Step 6: 記錄結果**

把每一項的結果寫進 `design.md` 的 Open Questions（改成已確認的敘述）。任何一項不通過就停下來找 Kay，不進 Task 2。`openspec validate tree-context-menu --strict`，然後提交：

```bash
git add openspec/changes/tree-context-menu/design.md
git commit -m "docs: tree-context-menu 元件行為實驗結果"
```

---

### Task 2: 純邏輯 `tree.js`

滿足 spec：「選單項目依對象而定」「名稱檢查」「複製路徑」的判斷部分。依 design D2。

**Files:**
- Create: `mods/aidea/tree.js`
- Test: `tests/tree.test.mjs`

**Interfaces:**
- Consumes: 無
- Produces（全部 named export）:
  - `usageName(name: string): string | null`
  - `menuItems(target: Target, clip: Clip): Array<{ id: string, label: string } | { separator: true }>`
  - `menuSize(items): { width: 200, height: number }`，高度 = 8 + 項目數 × 24 + 分隔線數 × 9
  - `menuPosition(point: {x, y}, size: {width, height}, bounds: {width, height}): { x: number, y: number, height: number }`
  - `copyPaths(root: string, target: Target): { absolute: string, relative: string }`
  - `containerOf(target: Target): string`
  - `joinPath(dir: string, name: string): string`（`dir` 是 `""` 時回傳 `name`）
  - `checkName(name: string): string | null`（錯誤訊息或 `null`）
  - `renameSelection(name: string, dir: boolean): { start: number, end: number }`
  - `pasteDestination(clip: Clip, target: Target): { from: string, to: string } | { same: true } | { error: string }`
  - `rewritePath(path: string, from: string, to: string): string`
  - `rewriteAll(paths: Iterable<string>, from: string, to: string): string[]`
  - `lockedBy(path: string, lock: { paths: string[] } | null): boolean`

- [ ] **Step 1: 寫失敗的測試**

`tests/tree.test.mjs`，風格照 `tests/click.test.mjs`（`node:test`、`node:assert/strict`、測試名稱用中文）。每個函式至少涵蓋下列斷言：

```js
const ids = (items) => items.map((i) => (i.separator ? "|" : i.id)).join(" ");
const file = (path) => ({ path, dir: false }), dir = (path) => ({ path, dir: true }), ROOT = dir("");

// usageName
assert.equal(usageName("Foo.php"), "Foo");
assert.equal(usageName("a.test.js"), "a");
assert.equal(usageName("Makefile"), "Makefile");
assert.equal(usageName("docker-compose.yml"), null);
assert.equal(usageName(".env"), null);
assert.equal(usageName("9lives.js"), null);

// menuItems
assert.equal(ids(menuItems(file("src/Foo.php"), null)), "newFile newDir | cut copy copyPath copyRelPath | usages findInFiles | rename");
assert.equal(ids(menuItems(file("docker-compose.yml"), null)), "newFile newDir | cut copy copyPath copyRelPath | findInFiles | rename");
assert.equal(ids(menuItems(dir("src"), { path: "a.js", dir: false, cut: true })), "newFile newDir | cut copy copyPath copyRelPath paste | findInFiles | rename");
assert.equal(ids(menuItems(ROOT, null)), "newFile newDir | copyPath copyRelPath | findInFiles");
assert.equal(menuItems(file("a.js"), null).find((i) => i.id === "newFile").label, "New File…");

// menuSize / menuPosition
assert.deepEqual(menuSize(menuItems(ROOT, null)), { width: 200, height: 8 + 5 * 24 + 2 * 9 });
assert.deepEqual(menuPosition({ x: 10, y: 10 }, { width: 200, height: 100 }, { width: 800, height: 600 }), { x: 10, y: 10, height: 100 });
assert.deepEqual(menuPosition({ x: 10, y: 580 }, { width: 200, height: 100 }, { width: 800, height: 600 }), { x: 10, y: 480, height: 100 });
assert.deepEqual(menuPosition({ x: 700, y: 10 }, { width: 200, height: 100 }, { width: 800, height: 600 }), { x: 500, y: 10, height: 100 });
assert.deepEqual(menuPosition({ x: 50, y: 50 }, { width: 200, height: 300 }, { width: 150, height: 120 }), { x: 0, y: 0, height: 120 });

// copyPaths
assert.deepEqual(copyPaths("/path/to/project", file("src/a.js")), { absolute: "/path/to/project/src/a.js", relative: "src/a.js" });
assert.deepEqual(copyPaths("/path/to/project", ROOT), { absolute: "/path/to/project", relative: "." });

// containerOf / joinPath
assert.equal(containerOf(dir("src/lib")), "src/lib");
assert.equal(containerOf(file("src/a.js")), "src");
assert.equal(containerOf(file("a.js")), "");
assert.equal(containerOf(ROOT), "");
assert.equal(joinPath("", "a.js"), "a.js");
assert.equal(joinPath("src", "a.js"), "src/a.js");

// checkName
assert.equal(checkName(""), "Name can't be empty");
assert.equal(checkName("."), "Name can't be . or ..");
assert.equal(checkName(".."), "Name can't be . or ..");
assert.equal(checkName("a/b.js"), "Name can't contain /");
assert.equal(checkName("a\nb"), "Name can't contain control characters");
assert.equal(checkName(" a.js"), "Name can't start or end with a space");
assert.equal(checkName("a.js "), "Name can't start or end with a space");
for (const ok of ["a.js", "-tmp", "我的 檔案.md", ".gitignore"]) assert.equal(checkName(ok), null);

// renameSelection
assert.deepEqual(renameSelection("src", true), { start: 0, end: 3 });
assert.deepEqual(renameSelection("Makefile", false), { start: 0, end: 8 });
assert.deepEqual(renameSelection(".gitignore", false), { start: 0, end: 10 });
assert.deepEqual(renameSelection("a.js", false), { start: 0, end: 1 });
assert.deepEqual(renameSelection("a.test.js", false), { start: 0, end: 6 });
assert.deepEqual(renameSelection(".env.sample", false), { start: 0, end: 4 });

// pasteDestination
const cutFile = { path: "src/a.js", dir: false, cut: true }, copyFile = { ...cutFile, cut: false };
const cutDir = { path: "src", dir: true, cut: true };
assert.deepEqual(pasteDestination(cutFile, dir("lib")), { from: "src/a.js", to: "lib/a.js" });
assert.deepEqual(pasteDestination(cutFile, file("lib/b.js")), { from: "src/a.js", to: "lib/a.js" });
assert.deepEqual(pasteDestination(cutFile, ROOT), { from: "src/a.js", to: "a.js" });
assert.deepEqual(pasteDestination(cutFile, dir("src")), { same: true });
assert.deepEqual(pasteDestination(copyFile, dir("src")), { from: "src/a.js", to: "src/a.js" });
assert.deepEqual(pasteDestination(cutDir, dir("src")), { error: "Can't paste a folder into itself" });
assert.deepEqual(pasteDestination(cutDir, dir("src/lib")), { error: "Can't paste a folder into itself" });
assert.deepEqual(pasteDestination({ ...cutDir, cut: false }, file("src/lib/a.js")), { error: "Can't paste a folder into itself" });
assert.deepEqual(pasteDestination(cutDir, dir("src2")), { from: "src", to: "src2/src" });

// rewritePath / rewriteAll
assert.equal(rewritePath("src/a.js", "src/a.js", "src/b.js"), "src/b.js");
assert.equal(rewritePath("src/lib/a.js", "src", "source"), "source/lib/a.js");
assert.equal(rewritePath("src2/a.js", "src", "source"), "src2/a.js");
assert.equal(rewritePath("/path/to/project/src/a.js", "/path/to/project/src", "/path/to/project/lib"), "/path/to/project/lib/a.js");
assert.equal(rewritePath("a.js", "", "x"), "a.js");
assert.deepEqual(rewriteAll(new Set(["src", "src/lib", "src2", "docs"]), "src", "source"), ["source", "source/lib", "src2", "docs"]);

// lockedBy
assert.equal(lockedBy("/p/src/a.js", null), false);
assert.equal(lockedBy("/p/src/a.js", { paths: ["/p/src"] }), true);
assert.equal(lockedBy("/p/src", { paths: ["/p/lib", "/p/src"] }), true);
assert.equal(lockedBy("/p/src2/a.js", { paths: ["/p/src"] }), false);
```

- [ ] **Step 2: 跑測試確認失敗**

Run: `node --test tests/tree.test.mjs`
Expected: FAIL，找不到 `../mods/aidea/tree.js`

- [ ] **Step 3: 實作 `mods/aidea/tree.js`**

`menuPosition` 的規則：`height = min(size.height, bounds.height)`；`y` 超出下緣就改成 `point.y - height`（往上翻），再夾在 `[0, bounds.height - height]`；`x` 超出右緣就改成 `point.x - size.width`（往左翻），再夾在 `[0, bounds.width - size.width]`。兩個方向都是下限 0 優先。分隔線只出現在兩個非空的組之間。

- [ ] **Step 4: 跑測試確認通過**

Run: `node --test tests/tree.test.mjs`
Expected: PASS

- [ ] **Step 5: 提交**

```bash
git add mods/aidea/tree.js tests/tree.test.mjs
git commit -m "feat: 專案樹右鍵選單的純邏輯"
```

---

### Task 3: 檔案操作 `fsops.js`

滿足 spec：「不覆蓋既有的檔案」「改名」（只改大小寫）「剪下、複製與貼上」（單一步驟、跨磁碟區）「操作失敗不留下半套狀態」。依 design D5、D11。

**Files:**
- Create: `mods/aidea/fsops.js`
- Test: `tests/fsops.test.mjs`

**Interfaces:**
- Consumes: 無（`exec` 由呼叫的人傳入）
- Produces（named export，全部回傳 `Promise<FsResult>`，不 throw）:
  - `makeFile(exec, path: string)`
  - `makeDir(exec, path: string)`
  - `movePath(exec, from: string, to: string)`
  - `copyPath(exec, from: string, to: string)`

- [ ] **Step 1: 寫失敗的測試**

`tests/fsops.test.mjs`。測試用的 `exec`：

```js
import { execFile } from "node:child_process";
const exec = (cmd, args, opts = {}) => new Promise((resolve, reject) => {
  execFile(cmd, args, { cwd: opts.cwd, timeout: opts.timeout }, (err, stdout, stderr) => {
    if (err && typeof err.code !== "number") return reject(err);
    resolve({ code: err ? err.code : 0, stdout, stderr });
  });
});
```

每個測試用 `fs.mkdtempSync(path.join(os.tmpdir(), "aidea-fsops-"))` 建暫存資料夾，`t.after` 用 `fs.rmSync(dir, { recursive: true, force: true })` 清掉。輔助函式 `snapshot(dir)` 回傳排序過的 `相對路徑 → 類型與內容` 清單（檔案記內容、符號連結記 `readlink`、資料夾記 `dir`），用它斷言「兩邊都不變」。

案例（每一條一個 `test`）：

`movePath` 成功，結果正好在目的路徑、來源不在：
- 來源是檔案；是含巢狀內容的資料夾；是指向檔案的符號連結（`readlink` 不變）；是指向資料夾的符號連結（目的仍是符號連結）；是壞掉的符號連結。
- 名稱 `-a.js` → `-b.js`；`a b.js` → `c d.js`；`it's "x" $HOME.js` → `我的.js`。
- 只改大小寫，檔案 `foo.php` → `Foo.php` 與資料夾 `lib` → `Lib`：`fs.readdirSync` 裡有新名稱、沒有舊名稱。

`movePath` 失敗，`snapshot` 前後相同：
- 目的是既有的一般檔案、空資料夾、非空資料夾、符號連結、壞掉的符號連結：`{ ok: false, code: "exists" }`。
- 來源是檔案而目的是既有資料夾：`code: "exists"`，資料夾裡沒有多出東西。
- 目的是來源的硬連結，同資料夾（`fs.linkSync`）與不同資料夾：`code: "exists"`，兩個名稱都還在。
- 只差大小寫的兩個獨立硬連結：先試著建 `a.js` 與 `A.js` 兩個檔，`readdirSync` 只有一項（磁碟不分大小寫）就 `t.skip()`；否則斷言 `code: "exists"`。
- 來源不存在：`code: "missing"`，目的路徑沒有被建立。
- 目的的上層資料夾不存在：`ok: false`，沒有多出任何東西。

`copyPath`：
- 檔案、含巢狀內容與符號連結的資料夾：成功，來源不變，目的內容相同，符號連結仍是符號連結。
- 目的是既有的檔案、資料夾、壞掉的符號連結：`code: "exists"`，`snapshot` 前後相同。
- 每個案例（成功與失敗）結束後，目的所在的資料夾裡沒有名稱以 `.aidea-paste-` 開頭的項目。
- 來源不存在：`code: "missing"`，沒有殘留。

`makeFile`、`makeDir`：
- 成功：`makeFile` 建出長度 0 的檔；`makeDir` 建出空資料夾。名稱 `-x` 也成功。
- 目的是既有的檔案、資料夾、壞掉的符號連結：`code: "exists"`，`snapshot` 前後相同。

找不到 `perl`：傳入一個 `cmd === "perl"` 時 reject 的 `exec`，`movePath` 與 `copyPath` 都回傳 `{ ok: false, code: "failed" }`，`snapshot` 前後相同，沒有 `.aidea-paste-` 殘留。

- [ ] **Step 2: 跑測試確認失敗**

Run: `node --test tests/fsops.test.mjs`
Expected: FAIL，找不到 `../mods/aidea/fsops.js`

- [ ] **Step 3: 實作 `mods/aidea/fsops.js`**

`movePath` 執行 `exec("perl", ["-e", MOVE_SCRIPT, "--", from, to], { timeout: 10000 })`，依結束碼對應：0 → `ok`；17 → `exists`；2 → `missing`；18 → `xdev`；其餘 → `failed`，`message` 取 stderr 第一行。`exec` reject → `failed`。

`MOVE_SCRIPT` 的演算法（design D5，這段的行為測試無法完全決定，照這個寫）：

```perl
use strict; use Fcntl; use File::Basename; use Errno qw(EXDEV);
my ($from, $to) = @ARGV;
my @f = lstat($from) or exit 2;
my @t = lstat($to);
sub names { opendir(my $d, $_[0]) or exit 1; my %n = map { $_ => 1 } readdir($d); closedir($d); \%n }
if (@t && $t[0] == $f[0] && $t[1] == $f[1]) {
  exit 17 unless dirname($from) eq dirname($to);
  my $n = names(dirname($from));
  exit 17 if $n->{basename($to)} || !$n->{basename($from)};
  rename($from, $to) or do { print STDERR "$!\n"; exit 1 };
  $n = names(dirname($to));
  exit(($n->{basename($to)} && !$n->{basename($from)}) ? 0 : 1);
}
exit 17 if @t;
my $isdir = -d $from && !-l $from;
if ($isdir) { mkdir($to) or exit($!{EEXIST} ? 17 : do { print STDERR "$!\n"; 1 }); }
else { sysopen(my $h, $to, O_WRONLY | O_CREAT | O_EXCL) or exit($!{EEXIST} ? 17 : do { print STDERR "$!\n"; 1 }); close($h); }
if (!rename($from, $to)) {
  my $xdev = $!{EXDEV}; my $e = "$!";
  $isdir ? rmdir($to) : unlink($to);
  print STDERR "$e\n"; exit($xdev ? 18 : 1);
}
```

`copyPath(exec, from, to)` 的順序：
1. `exec("sh", ["-c", '[ -e "$1" ] || [ -L "$1" ]', "sh", to])`：結束碼 0 → `exists`。同樣方式檢查 `from`，不存在 → `missing`。
2. 暫存資料夾 `<to 的上層>/.aidea-paste-<Date.now().toString(36)><6 個隨機英數字>`，`exec("mkdir", ["--", tmp])`。
3. `exec("cp", ["-R", "--", from, tmp + "/"], { timeout: 120000 })`。
4. `movePath(exec, tmp + "/" + basename(from), to)`。
5. `exec("rmdir", ["--", tmp])`。
6. 第 3、4 步失敗：`exec("rm", ["-rf", "--", tmp])`，回傳該步的結果（第 3 步失敗是 `failed`）。

`makeDir`：`exec("mkdir", ["--", path])`。`makeFile`：`exec("sh", ["-c", 'set -C; : > "$1"', "sh", path])`。兩者結束碼非 0 時，用第 1 步同樣的方式看路徑是否存在來決定 `exists` 或 `failed`。

- [ ] **Step 4: 跑測試確認通過**

Run: `node --test tests/fsops.test.mjs`
Expected: PASS（不分大小寫的磁碟上有一個 skip）

- [ ] **Step 5: 提交**

```bash
git add mods/aidea/fsops.js tests/fsops.test.mjs
git commit -m "feat: 不覆蓋的檔案操作（建立、精確搬移、複製）"
```

---

### Task 4: 搜尋限定資料夾（`search.js`、`lib.js`）

滿足 spec：「限定資料夾的檔案內搜尋」。依 design D10、D6 第 2 步。

**Files:**
- Modify: `mods/aidea/lib.js`（`searchText`，約 129–144 行；檔案清單快取，約 85–95 行）
- Modify: `mods/aidea/search.js`（`init` 讀 props、文字搜尋的呼叫約 77 行、標題列約 197 行）

**Interfaces:**
- Consumes: 無
- Produces:
  - `searchText(root, query, opts, limit)`：`opts.dir`（相對根目錄的資料夾，可省略）有值時只搜尋該資料夾。
  - `forgetFiles(root: string): void`（`lib.js` 新 export）：清掉這個根目錄的檔案清單快取。
  - `SearchView` 接受 `props().scope: string | undefined`。

- [ ] **Step 1: `lib.js`**

`searchText` 的參數結尾從 `args.push("-e", query, ".")` 改成 `args.push("-e", query, "--", opts.dir || ".")`。`rg` 仍在 `root` 執行，解析輸出的正則不變。新增 `forgetFiles(root)`，刪掉 `cache.files` 裡這個根目錄的項目。

- [ ] **Step 2: `search.js`**

`init` 記下 `this.scope = p.scope || null`。文字搜尋呼叫 `L.searchText` 時，`this.mode === "text" && this.scope` 才把 `dir: this.scope` 併進 opts。標題列：`this.mode === "text" && this.scope` 時，在根目錄路徑的左邊多一個獨立的標籤 `in <scope>`，id `aidea-scope`，`max_w(260)`，文字顏色 `t.accent`，超過 40 個字元時顯示 `…` 加最後 39 個字元（保留路徑尾端）。其他模式不顯示。

- [ ] **Step 3: 驗證**

Run: `node --check mods/aidea/lib.js && node --check mods/aidea/search.js`
Expected: 無輸出

Run（確認 `--` 與資料夾範圍的輸出格式；在 repo 外的暫存資料夾）:
```bash
d=$(mktemp -d) && mkdir -p "$d/-tmp" "$d/src" && echo needle > "$d/-tmp/a.txt" && echo needle > "$d/src/b.txt" \
  && (cd "$d" && rg --line-number --column --no-heading --color never -F -e needle -- -tmp); rm -rf "$d"
```
Expected: 只有一行 `-tmp/a.txt:1:1:needle`

- [ ] **Step 4: 提交**

```bash
git add mods/aidea/lib.js mods/aidea/search.js
git commit -m "feat: 檔案內搜尋可限定資料夾"
```

---

### Task 5: 選單與動作 `treemenu.js`

滿足 spec：「右鍵開啟選單」（位置）「新增檔案與資料夾」「改名」「剪下、複製與貼上」「開著的分頁跟著新路徑」「複製路徑」「從檔案找引用」「操作失敗不留下半套狀態」。依 design D1、D3、D4、D6、D7、D8。

這個檔案匯入 Herdr 模組，沒有單元測試；它呼叫的 view 成員由 Task 6 提供，名稱以下方 Consumes 為準。

**Files:**
- Create: `mods/aidea/treemenu.js`

**Interfaces:**
- Consumes:
  - Task 2 的所有 export；Task 3 的四個函式；Task 4 的 `L.forgetFiles(root)`。
  - `herdr`：`exec`、`settings`。`gpui-kit`：`div`。`gpui-base`：`v_flex`、`h_flex`。
  - view（`EditorView`，Task 6 完成後具備）:
    - 狀態：`view.ws`（目前工作區：`root`、`tabs[]`、`active`、`back[]`、`forward[]`、`tree: { open, entries: Map, expanded: Set, loading: Set }`、`clip`）、`view.workspaces: Map<root, ws>`、`view.menu`、`view.menuTarget`、`view.fsBusy`、`view.rootSize: { width, height } | null`（已除以 zoom）、`view.bar`、`view.inputs.name`（`InputState`）、`view.handle`。
    - 方法：`view.say(text)`、`view.open(file, line, column, cx)`（`file` 相對根目錄）、`view.setBar(bar)`、`view.closeBar()`、`view.persist(ws)`、`view.loadDir(dir, cx, ws)`、`view.usagesOf(name, cx)`、`view.openSearch(mode, text, scope)`。
    - 分頁：`tab.path`（絕對）、`tab.saving`、`tab.missing`、`tab.outline`。`back`、`forward` 的元素是 `{ path, offset }`，`path` 是絕對路徑。
- Produces（named export）:
  - `openTreeMenu(view, event)`：`view.menuTarget` 是 `null` 或 `view.ws.root` 是空的就不做事。否則 `view.menu = { target, x, y }`，`x`、`y` 是 `event.local_position` 除以 `settings().zoom ?? 1`；清掉 `view.menuTarget`；`view.handle.focus()`。
  - `closeTreeMenu(view): boolean`：有選單就關掉並回傳 `true`。
  - `renderTreeMenu(view, t)`：沒有選單回傳 `null`；否則回傳選單元素。
  - `submitName(view, cx)`：指令列 `name` 模式按 Enter 時呼叫。
  - `applyMove(view, root, from, to)`：`from`、`to` 是相對根目錄的路徑。

- [ ] **Step 1: `renderTreeMenu`**

項目來自 `menuItems(view.menu.target, view.ws.clip)`，大小來自 `menuSize`，位置來自 `menuPosition({ x, y }, size, view.rootSize ?? size)`。容器：`v_flex().id("aidea-tree-menu").absolute().left(x).top(y).w(200).h(height).py(4).overflow_y_scrollbar().rounded(6).border_1().border_color(t.border).bg(t.popover).text_size(12)`，加上 `on_mouse_down("left", stop_propagation)`、`on_mouse_down("right", stop_propagation)`、`on_mouse_down_out` 關閉選單並 `cx.notify()`。項目：`aidea-tm-<id>`，高 24，`px(12)`，`hover` 用 `t.hover`，`on_click` 先關選單再呼叫內部的 `act(view, id, target, cx)`，最後 `cx.notify()`。分隔線：高 1 的線，上下各留 4。

- [ ] **Step 2: 不動檔案的動作**

`act` 裡：
- `copyPath`、`copyRelPath`：`copyPaths(view.ws.root, target)`，`cx.write_to_clipboard`，`view.say("Copied path")`。
- `usages`：`view.usagesOf(usageName(basename), cx)`。
- `findInFiles`：`view.openSearch("text", "", containerOf(target) || undefined)`。
- `cut`、`copy`：`view.ws.clip = { path, dir, cut }`。
- `newFile`、`newDir`、`rename`：`view.setBar({ mode: "name", action: id, target, title })`，`title` 分別是 `New file in <資料夾或 .>`、`New directory in <資料夾或 .>`、`Rename <名稱>`。`rename` 把輸入框設成目前的名稱並用 `renameSelection` 選取（`set_selected_range`）；其餘清空。最後 `view.inputs.name.focus()`。

- [ ] **Step 3: `submitName`**

依 design D3 的順序：`rename` 且名稱與原本相同 → `view.closeBar()`，結束；`checkName` 回傳訊息 → `view.say(訊息)`，留在指令列；否則執行（Step 4），成功才 `view.closeBar()`。

- [ ] **Step 4: 會動檔案的流程**

一個內部的 `async function perform(view, cx, plan)`，`plan` 是 `{ kind: "newFile" | "newDir" | "move" | "copy", from?, to, cutClip? }`（相對路徑）。順序：

1. `const ws = view.ws, root = ws.root`。之後不讀 `view.ws`、`view.root`、`view.tabs`、`view.tree`。
2. `view.fsBusy` 已存在 → `view.say("A file operation is still running")`，回傳 `false`。
3. `kind` 是 `move`：`ws.tabs` 裡有 `tab.saving` 且 `rewritePath(tab.path, absFrom, absTo) !== tab.path` 的分頁 → `view.say("Try again: a file is still being saved")`，回傳 `false`。
4. `view.fsBusy = { paths: [absFrom, absTo].filter(Boolean) }`。
5. `try`：呼叫 `fsops` 對應的函式（傳入 Herdr 的 `exec`，路徑是絕對路徑）。
6. 失敗：依 Global Constraints 的表 `view.say`；重新讀取來源的上層與目的的上層（`view.loadDir(dir, cx, ws)`）；回傳 `false`。
7. 成功：`move` → `applyMove(view, root, from, to)`，`cutClip` 為真就 `ws.clip = null`。然後 `L.forgetFiles(root)`；目的的上層不是 `""` 就加進 `ws.tree.expanded`；重新讀取來源的上層與目的的上層；`newFile` 且 `view.ws === ws` → `view.open(to, null, null, cx)`；`view.persist(ws)`；回傳 `true`。
8. `finally`：`view.fsBusy = null`，`cx.notify()`。

呼叫它的地方用 `cx.spawn(async (cx) => …)`。`paste` 的 `act`：`pasteDestination(ws.clip, target)`；`{ same: true }` 不做事；`{ error }` → `view.say(error)`；否則 `perform`，`kind` 依 `clip.cut` 是 `move` 或 `copy`。`rename` 的 `to` 是 `joinPath(來源的上層, 新名稱)`。

`loadDir` 在資料夾正在讀取時會直接返回；`perform` 呼叫前先 `ws.tree.loading.delete(dir)`，確保重新讀取一定發生。

- [ ] **Step 5: `applyMove`**

對 `view.workspaces` 裡根目錄等於 `root` 的工作區，加上 `view.ws`（根目錄相符且不在 Map 裡時）：
- `tabs[]`：`rewritePath(tab.path, root + "/" + from, root + "/" + to)`；有變就同時 `tab.missing = false`、`tab.outline = null`。
- `back`、`forward`：同樣改寫 `path`。
- `tree.expanded = new Set(rewriteAll(tree.expanded, from, to))`。
- `tree.entries`：鍵用 `rewritePath` 改寫，重建一個新的 `Map`。
- `clip`：`clip.path` 用 `rewritePath` 改寫。

- [ ] **Step 6: 驗證**

Run: `node --check mods/aidea/treemenu.js`
Expected: 無輸出

- [ ] **Step 7: 提交**

```bash
git add mods/aidea/treemenu.js
git commit -m "feat: 專案樹右鍵選單的畫面、動作與操作後同步"
```

---

### Task 6: 編輯器接線 `editor.js`

滿足 spec：「右鍵開啟選單」「關閉選單」「開著的分頁跟著新路徑」（存檔的鎖、不出現已刪除的提示、操作途中換了專案）「從檔案找引用」「限定資料夾的檔案內搜尋」（開啟）。依 design D1、D3、D4、D6、D7、D9。

**Files:**
- Modify: `mods/aidea/editor.js`

**Interfaces:**
- Consumes: Task 5 的 `openTreeMenu`、`closeTreeMenu`、`renderTreeMenu`、`submitName`；Task 2 的 `lockedBy`。
- Produces: Task 5 的 Consumes 列出的所有 view 成員，名稱與參數完全照那份清單。

- [ ] **Step 1: 狀態**

- `WORKSPACE_FIELDS` 加 `"clip"`；`newWorkspace` 加 `clip: null`。
- `init`：`this.menu = null; this.menuTarget = null; this.fsBusy = null; this.rootSize = null;`；`this.inputs.name = InputState.new({ placeholder: "name" })`，`submit` 事件呼叫 `submitName(this, cx)` 後 `cx.notify()`。

- [ ] **Step 2: 接受工作區參數（tasks 6.3a）**

- `storeKey(root = this.root)`、`persist(ws = this.ws)`：用 `ws.root`、`ws.tabs`、`ws.active`、`ws.tree.open`。
- `loadDir(dir, cx, ws = this.ws)`：用 `ws.root`、`ws.tree`。
- 既有的呼叫不改。

- [ ] **Step 3: 鎖與 `pollDisk`（design D6、D7）**

- `save()` 開頭，在 `tab.saving` 的檢查之後：`lockedBy(tab.path, this.fsBusy)` 為真就 `return this.say("Not saved: the file is being moved or copied")`。
- `pollDisk`：`cx.spawn` 裡第一行 `const path = tab.path`，用它讀檔；讀完後 `tab.path !== path` 就返回。原本的提早返回條件拿掉 `text === tab.disk`；改成在 `text === null` 的分支之後：`text === tab.disk` 時，若 `tab.missing` 為真就設回 `false` 並 `cx.notify()`，然後返回。

- [ ] **Step 4: 找引用與搜尋（design D9、D10）**

- 從 `usages(cx)` 拆出 `usagesOf(name, cx)`：內容是原本取得 `name` 之後的部分（`const ws = this.ws` 起）。`usagesOf` 開頭檢查 `this.root`。`usages` 的區域變數分支留在原處，最後呼叫 `this.usagesOf(name, cx)`。
- `openSearch(mode, text, scope)`：`scope` 有值時放進 `props`。

- [ ] **Step 5: 關閉時機與 Esc（design D1）**

- `switchTo` 開頭與 `toggleTree` 開頭：`this.menu = null; this.menuTarget = null;`
- `onKey`：`if (!this.bar && !this.panel) return;` 改成 `if (!this.menu && !this.bar && !this.panel) return;`
- `command("escape")`：最前面 `if (closeTreeMenu(this)) return;`

- [ ] **Step 6: 畫面**

- `treeRows` 的每一列加 `.on_mouse_down("right", () => { this.menuTarget = { path, dir: entry.dir }; })`。`this.clip?.cut && this.clip.path === path` 的列，名稱的文字顏色用 `t.dim`。
- 樹的容器 `aidea-tree` 加 `.on_mouse_down("right", () => { this.menuTarget ??= { path: "", dir: true }; })`。
- `aidea-root`：加 `.relative()`；`.on_size_change((size, cx) => { const z = settings().zoom ?? 1; this.rootSize = { width: size.width / z, height: size.height / z }; cx.notify(); })`；`.on_mouse_down("right", (e, cx) => { openTreeMenu(this, e); cx.notify(); })`。
- `render` 回傳的最外層元素最後加一個子元素：`renderTreeMenu(this, t)` 有值時才加（用 `.when`）。
- `renderBar`：`bar.mode === "name"` 時回傳 `frame(h_flex().items_center()).child(bar.title).child(field(this.inputs.name, 320)).child(div().text_color(t.dim).child("Enter to confirm · Esc to cancel"))`。

Task 1 的實驗若顯示做法要調整（例如 `absolute()` 的疊放需要別的寫法），以 `design.md` Open Questions 記下的結果為準。

- [ ] **Step 7: 驗證**

Run: `node --check mods/aidea/editor.js`
Expected: 無輸出

Run: `grep -n "on_mouse_down(\"right\"" mods/aidea/editor.js | wc -l`
Expected: `3`

- [ ] **Step 8: 提交**

```bash
git add mods/aidea/editor.js
git commit -m "feat: 專案樹接上右鍵選單"
```

---

### Task 7: 文件

**Files:**
- Modify: `docs/spec.md`、`docs/internals.md`、`RECIPE.md`、`AGENTS.md`

**Interfaces:**
- Consumes: 前六個 Task 的實際結果；`design.md`（含 Open Questions 的實驗結果）。
- Produces: 無

- [ ] **Step 1: `docs/spec.md`**

「專案樹」一節在 UI-21 之後新增條目，每條標〔未驗證〕，編號接續該節（先 `grep -n "UI-2" docs/spec.md` 看用到哪一號）。一條對應 spec.md 的一個 Requirement，共十三條，文字用現在式描述行為。SC-05 的「寫入的只有使用者存檔的那個檔案」改成「寫入的有使用者存檔的那個檔案，以及專案樹右鍵選單建立、搬移、複製的檔案與資料夾」。「已知問題」加三條：複製中途 Herdr 被關掉會在目的資料夾留下 `.aidea-paste-…`；不支援跨磁碟區搬移；同一個專案同時開在另一個編輯器時，那一邊不會跟上新路徑。

- [ ] **Step 2: `docs/internals.md`**

檔案結構加上 `tree.js`、`fsops.js`、`treemenu.js` 與各自的責任。新增一節說明：三層右鍵處理器與 zoom 換算；選單的關閉時機與 Esc 的兩處修改；為什麼不用 `mv -n` 與 `cp -R`（三個實測結果）、佔位再改名、硬連結與只改大小寫的分辨；操作進行中的鎖；`perform` 為什麼先記下工作區；操作後要同步的狀態清單；`pollDisk` 的兩處修正；為什麼不同步其他編輯器實體；只支援 macOS 與以後替換 `fsops.js` 的兩條路。Task 1 的實驗結果寫進限制清單。

- [ ] **Step 3: `RECIPE.md`**

使用說明加上右鍵選單的十個項目與共通規則（不覆蓋、分頁跟著新路徑、不支援跨磁碟區）。「用什麼做的」的檔案清單加上三個新檔；外部程式清單加上 `perl`、`mkdir`、`cp`、`rm`、`rmdir`。

- [ ] **Step 4: `AGENTS.md`**

測試一節：不匯入 Herdr 的模組清單加上 `mods/aidea/tree.js`（專案樹右鍵選單的判斷）與 `mods/aidea/fsops.js`（檔案操作，測試對暫存資料夾的真實檔案執行）；指令加上 `tests/tree.test.mjs tests/fsops.test.mjs`。「改動時要同步的地方」的最後一條模組清單加上這兩個。

- [ ] **Step 5: 檢查並提交**

Run: `grep -rn -E "/Users/|coding/" docs/spec.md docs/internals.md RECIPE.md AGENTS.md | grep -v "/path/to/project" | grep -v "~/.config/herdr-app"`
Expected: 沒有新增的工作專案路徑（與 `git diff` 對照）

```bash
git add docs/spec.md docs/internals.md RECIPE.md AGENTS.md
git commit -m "docs: 專案樹右鍵選單的規格條目、內部說明與使用說明"
```

---

### Task 8: 安裝與確認

由主控者與 Kay 一起做，不派子代理。

- [ ] **Step 1: 安裝前檢查**

Run: `scripts/install.sh --dry-run`
Expected: 清單裡有 `mods/aidea/tree.js`、`mods/aidea/fsops.js`、`mods/aidea/treemenu.js`，沒有結束碼 2。

- [ ] **Step 2: 問過 Kay 後安裝**

安裝會讓開著的編輯器重載，未存檔的內容會消失。得到同意後 `scripts/install.sh`，`herdr-app status` 的 errors 是空的，`herdr-app check ~/.config/herdr-app/mods/aidea` 通過。

- [ ] **Step 3: 暫存專案**

在 repo 外建一個暫存專案（幾個檔案、兩層資料夾、一個 `.php` 類別檔與引用它的檔、一個 `-tmp` 資料夾），`git init`。之後所有手動確認都在這裡做。

- [ ] **Step 4: 交給 Kay 手動確認**

把 `tasks.md` 8.3 的清單原樣給 Kay，在停靠面板上逐項試。Kay 回報後，有問題的項目進修正流程。

- [ ] **Step 5: 更新驗證狀態並提交**

Kay 確認過的 `docs/spec.md` 條目從〔未驗證〕改成〔已驗證〕（註明日期與「Kay 實測」）。

```bash
git add docs/spec.md
git commit -m "docs: tree-context-menu 實機確認的條目改成已驗證"
```
