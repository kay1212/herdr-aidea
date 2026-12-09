## Why

2a 之後，agita 的衝突只能整個檔案選一邊（`Accept Yours`／`Accept Theirs`、`Keep My Changes`／`Keep Committed`），或在編輯器裡手改衝突標記。Kay 在 JetBrains 解衝突用的是三方合併視窗：左右兩邊是完整的原始檔案，中間是結果，逐個區塊選邊。這是 `git-log-panel` 規劃第 2 批的後半（2b）。原則照舊：行為、用詞、預設值對齊 JetBrains。

## What Changes

- 進行中提示列與放回修改的衝突畫面上，每個衝突檔案多一個 `Merge…`，打開合併視窗。缺共同祖先或缺任一邊的檔案（兩邊都新增、一邊刪除）與不是一般檔案的項目 `Merge…` 停用；二進位、不是 UTF-8、太大、或簽出時會被 git 做換行以外轉換（filter 等）的檔案，打開後只說明原因，整檔選邊回面板做。
- 合併視窗是 Herdr 的獨立視窗（不是 layout 節點）：置中、約畫面九成大、可拖動、記得位置；按 Esc 時若已經選過東西先確認。
- 三個版本照 JetBrains 的做法向 git 要（衝突留下的 stage 1、2、3），不讀帶衝突標記的檔案；兩邊各自相對共同祖先改了哪些行也向 git 要，再自己切出區塊：只有一邊改過的是「不衝突的修改」，兩邊改到同一段或相鄰的行而內容不同的是「衝突」。整個檔案的結果與 git 一致；衝突區塊的範圍可能比 git 的衝突標記多包幾行兩邊相同的內容。
- 版面：左邊你這邊、中間結果、右邊對方，左右唯讀。中間一開始是共同祖先，照 JetBrains 預設不自動套用不衝突的修改。
- 每個區塊有 `>>`／`<<`（放進結果，兩邊都放時照按的先後）與 `×`（不要這一邊）；點中間有修改的區塊，那一塊原地變成編輯框，可以自己改；衝突處一邊已經放進結果時，另一邊的箭頭換成斜的，表示會接在後面。工具列有 `Apply Non-Conflicting Changes`（左、全部、右）、上一個與下一個修改、`Show Base`。下方有 `Accept Left`、`Accept Right`、`Apply`、`Cancel`。
- `Apply` 寫回檔案並標成已解決：merge、cherry-pick、revert 時加入索引；放回修改時的衝突留成未暫存（與 2a 的 `Keep My Changes` 一致）。還有沒處理的修改時先提醒。`Apply`、`Accept Left`、`Accept Right` 寫入前都確認檔案仍是同一個衝突、內容沒被別處改過，否則拒絕或先問。視窗與面板之間不加鎖，同時操作的各種結果列在 design D10。
- 選到一半視窗被關掉（例如切換 layout），再按 `Merge…` 會接著上次的進度，包含打到一半的編輯。
- 順便修掉 2a 的一個 bug：檔名含 `[`、`*`、`?` 時，`Accept Yours`／`Accept Theirs`、`Continue`、放回修改的 `Done` 會連名稱符合的其他檔案一起動到；改成路徑一律照字面。

不做：魔杖（自動解掉簡單衝突）、整個結果欄一起編輯、逐字標出差異、rebase 時對調兩邊（rebase 目前只顯示狀態）、作業系統層級的視窗、Smart Checkout 留下的衝突（沒有進行中提示列）。

## Capabilities

### New Capabilities
- `git-merge-window`: agita 衝突檔案的三方合併視窗：入口、版本來源與區塊切法、選邊與自己編輯、寫回與收尾、中斷後續做。

### Modified Capabilities

（無；`Merge…` 是加在既有的衝突檔案列上的新按鈕，不改 `git-apply-changes` 既有的要求。）

## Impact

- 新增：`mods/aidea/merge3.js`（切區塊、結果組合、畫面的列與點擊位置換算，沒有任何 import）、`mods/aidea/mergeview.js`（合併視窗）、測試 `tests/merge3.test.mjs`。
- 修改：`mods/aidea/main.js`（`view: "merge"`）、`mods/aidea/git.js`（衝突檔案的 blob 雜湊與模式、`Merge…` 的停用判斷、路徑照字面、快照多出檔案按鈕）、`mods/aidea/gitflow.js`（讀取、寫回、整檔選邊的流程）、`mods/aidea/gitactions.js`（`Merge…` 按鈕、按鈕的提示）、`mods/aidea/gitscript.js`（把檔案按鈕放進快照）、`mods/aidea/confirmview.js`（說明可以換行的選項）、測試 `tests/git.test.mjs`、`tests/gitflow.test.mjs`、`tests/gitscript.test.mjs`、文件 `docs/spec.md`、`docs/internals.md`、`RECIPE.md`。
- 會改使用者的 repo：只在合併視窗按 `Apply`、`Accept Left`、`Accept Right` 時寫一個檔案並改它的索引狀態。
- 不需要改 layout；Herdr 的 `shared` 多兩個鍵：`aidea.merge`（未完成的合併）與 `aidea.merge.draft`（各檔案編輯到一半的內容）。
