# aidea mod 內部說明

Herdr 內的 JetBrains 風格程式編輯器。2026-11-27 建立，Kay 自用。

這份文件講實作：結構、踩過的坑、要調整時改哪裡。行為規格在 `docs/spec.md`，維護規則在 `AGENTS.md`。

這份文件的內容是 2026-11-27 建立時寫的。之後對照程式發現「檔案會開在最新的窗格」這句與實際行為不同，實際行為見 `docs/spec.md` 的 KI-05。

改動前先讀 `~/.config/herdr-app/AGENTS.md`（Herdr 的 mod 規則）與 `AGENTS.local.md`（這台機器的設定筆記）。

## 1. 檔案結構

以下路徑都相對於本 repo 的根目錄；`scripts/install.sh` 會把它們複製到 Herdr home 的同名位置。

```
mods/aidea/
  mod.json     manifest：focusable、連結處理規則、命令面板項目
  main.js      進入點，依 props().view 選擇畫面（編輯窗格、search、setup、confirm，另有 toggle、git-toggle、dock 與 git）
  editor.js    編輯窗格（EditorView）
  search.js    搜尋彈窗（SearchView）
  toggle.js    分頁列的兩顆按鈕（ToggleView：aidea 與 agita，見 1.5）；圖檔 aidea.svg、agita.svg 在同一個資料夾
  lib.js       共用函式：檔案清單、rg、CodeGraph、大綱解析、文字位置換算
  find.js      檔案內尋找的純邏輯，不匯入 Herdr 模組（測試在 tests/find.test.mjs）
  click.js     點擊跳轉的判斷邏輯，不匯入 Herdr 模組（測試在 tests/click.test.mjs）
  decl.js      沒有索引時猜宣告位置用的搜尋樣式，不匯入 Herdr 模組（測試在 tests/decl.test.mjs）
  link.js      終端機 cmd-click 檔案路徑的處理
  setup.js     把按鈕與面板加進 layout 的判斷邏輯，不匯入 Herdr 模組（測試在 tests/setup.test.mjs）
  setupview.js 命令面板「Add to This Layout」的執行流程：寫入、確認、通知
  tree.js      專案樹右鍵選單的判斷（項目、名稱檢查、貼上目的、路徑改寫、刪除的判斷、位置、鎖），不匯入 Herdr 模組（測試在 tests/tree.test.mjs）
  fsops.js     檔案操作（建立、精確搬移、複製、丟進垃圾桶），完全沒有 import，exec 由呼叫的人傳入（測試在 tests/fsops.test.mjs，對暫存資料夾的真實檔案執行）
  treemenu.js  右鍵選單的畫面、各項目的動作、操作後的同步（見 1.7）
  difftab.js   編輯窗格裡的 diff 分頁：開分頁、讀 diff、畫 diff、釋放捲動 handle（見 3 的「diff 分頁」與 12.11）
  gitview.js   agita（底部 git 面板，GitView）：畫面、每個 repo 的狀態、重新整理與輪詢（見 12）
  gitactions.js agita 的右鍵選單、新分支輸入列、訊息區與會改動 repo 的操作；把 Herdr 的 exec 包成執行函式（見 12）
  gitscript.js git-script 命令：照 .git/aidea-script.json 走面板的點擊路徑，把畫面狀態寫進 .git/aidea-script.out.json（見 12.12）
  git.js       agita 的純邏輯：組參數、解析輸出、分支樹、diff 列、切換計畫、git-script 的步驟檢查與畫面狀態；完全沒有 import（測試在 tests/git.test.mjs 與 tests/gitscript.test.mjs）
  gitflow.js   切換與 Smart Checkout 的流程（runPlan、smartCheckout、keepChanges、rollBack），以及 cherry-pick、revert、merge、rebase 的流程與取回（fetchBranch），只匯入 git.js（測試在 tests/gitflow.test.mjs，對暫存目錄的真 repo 執行）
  gitpush.js   推送的流程（快照、送出前重讀、push、syncReady、syncBranch，見 12.26），只匯入 git.js 與 gitflow.js（測試在 tests/gitpush.test.mjs，對暫存目錄的真 repo 與 bare 遠端執行）
  pushview.js  推送視窗（PushView，view: "push"，見 12.27）；匯入 Herdr，不能單元測
  confirmview.js 確認彈窗（ConfirmView）：只顯示訊息與兩個按鈕，把回覆寫進 shared 狀態，不碰檔案（專案樹的刪除見 1.7，agita 的 Drop Commit、Delete Backup 與 Editing Initial Commit 見 12.31）
  resetview.js Git Reset 視窗（ResetView，view: "reset"，見 12.31）：選模式，把答案寫進 shared 狀態，不執行 git；匯入 Herdr，不能單元測
  messageview.js 提交訊息視窗（MessageView，view: "message"，見 12.35）：多行輸入，把答案寫進 shared 的 aidea.message，不執行 git；匯入 Herdr，不能單元測
  renameview.js 改名視窗（RenameView，view: "rename"，見 12.41）：單行輸入與名稱整理，把答案寫進 shared 的 aidea.rename，不執行 git；匯入 Herdr，不能單元測

mods/aidea-files/  mods/aidea-symbols/  mods/aidea-text/  mods/aidea-recent/
               各只有 mod.json 與 main.js，功能是「開啟搜尋彈窗的某個模式後關掉自己」

mods/aidea-setup/
               同樣只有 mod.json 與 main.js，開 aidea 的 setup 畫面後關掉自己
```

為什麼需要四個 `aidea-*` 小 mod：`keys.json` 的按鍵只能用 `mod.open:<名稱>` 開一個 mod，不能帶 props，所以無法直接指定搜尋模式。

## 1.5 停靠面板（2026-12-01 新增）

- `main.js` 依 `props()` 多兩個分支：`role` 是 `"toggle"` 或 `"git-toggle"` 用 `toggle.js` 的 `ToggleView`；`role: "dock"` 仍是 `EditorView`，只是 `this.dock` 為真。
- `ToggleView` 一個 class、兩種設定：`init` 依 `props().role` 從 `BUTTONS` 取設定，沒認得的 role 退回 `toggle`。`toggle` 是元素 id `aidea-toggle-button`、圖檔 `mods/aidea/aidea.svg`、文字 `aidea`、面板 `aidea-panel`；`git-toggle` 是 `agita-toggle-button`、`mods/aidea/agita.svg`、`agita`、`aidea-git-panel`。外觀都由 `dock.js` 的 `panelState(layout(), 面板 id)` 決定（顯示是選取色、隱藏是一般色、layout 沒有那個節點是半透明且不能按），點擊執行 `layout.toggle` 帶那個面板的 id，與 ⌥⌘G、⌥⌘E 走同一個命令。不另寫 class，因為兩顆按鈕只差這四個值；也不把兩顆畫在同一個節點，因為已經裝好的 layout 裡 `aidea-toggle` 的寬度寫死 84px，得改既有節點。
- **工作區**：一個專案根目錄的全部狀態（`root`、`tabs`、`active`、`bar`、`panel`、`back`、`forward`、`cursor`、`tree`、`focusOn`）放在 `newWorkspace()` 產生的物件裡。`EditorView` 上同名的屬性是檔尾用 `Object.defineProperty` 定義的存取子，讀寫的都是 `this.ws`。換專案就是換 `this.ws`。
- 非同步工作跨過 `await` 之後不能再讀 `this.root` 或 `this.tree`（可能已經換了工作區）：先把 `this.ws`、`root`、`tree` 存進區域變數，回來後比對 `this.ws` 是否還是同一個。`loadDir`、`definition`、`usages` 都這樣做。
- 面板模式：`this.workspaces`（根目錄 → 工作區）、`this.order`（最近使用順序）、`this.blank`（沒有專案時的空工作區）。`follow()` 在 400ms 的 `tick` 裡算情境，變了才 `switchTo()`；`this.moves` 用來丟掉過期的非同步切換。
- `dock.js` 不匯入任何 Herdr 模組，放可以單獨測的判斷：找 layout 節點、情境、最近使用與釋放、開檔要求該由誰處理、面板開檔用哪個目錄（`requestDir`）、開檔後的情境（`contextAfterRequest`）、麵包屑切段（`crumbParts`）。測試在 `tests/dock.test.mjs`。
- 開檔要求多一個 `target` 欄位（`"dock"` 或 `"pane"`）。`lib.js` 的 `openFile` 看 layout 有沒有 `aidea-panel` 節點來決定；`editor.js` 的 `render` 用 `requestFor()` 判斷要不要處理。
- 開檔要求另外帶 `from`：終端機連結是 `source.cwd`，搜尋彈窗是它的 `root`。面板處理要求的順序：
  1. `requestDir(req, this.root)` 取目錄：依序 `from`、面板目前的根目錄、`req.root`。所以檔案在專案外時，面板不換專案，檔案開成目前工作區的分頁；`req.root` 只在面板沒有專案而且要求沒帶 `from` 時才用到。
  2. 同步（在任何 `await` 之前）用 `contextAfterRequest(焦點, 目前空間, 目錄)` 設 `this.context`，目錄依序取焦點的 `cwd`、上一步的目錄、空間的資料夾。不這樣做的話，`follow()` 會拿過期的情境和焦點比，400ms 內把面板拉走：面板隱藏過（情境停在上次）、從沒顯示過（`this.context` 是 `null`，退回空間的資料夾，而空間的資料夾不一定是終端機的專案）、點的是沒有焦點的終端機裡的連結。之後 `follow()` 用同一個焦點算 `nextContext` 會得到同一個物件，不切換。
  3. 查 git 根目錄（`this.roots` 快取）。回來後只檢查 `this.seen === req.n`，不檢查 `this.moves`：`switchTo` 對同一個根目錄也會遞增 `moves`，等待期間 `follow()` 只要切過一次（例如先查完同一個專案），要求就會被當成過期，而 `seen` 已記下，檔案永遠不開。只看 `seen` 時，兩個查詢誰先完成都一樣：檔案開在來源的專案。等待期間又來了新的要求時，舊的要求整個放棄、檔案不開：`aidea.open` 本來就只保留最後一個要求，而且只有目錄還沒進快取時才需要等。
  4. `switchTo(根目錄)`，再 `open`。目錄是 `null` 時跳過 3、4 的切換，直接在目前（空白）的工作區開檔。
- 專案外的檔案：`open`、存檔、磁碟檢查本來就用絕對路徑。用相對路徑的地方另外處理：麵包屑用 `crumbParts`（專案外第一段帶 `/`）；最近檔案清單裡專案外的檔案是絕對路徑，`search.js` 的 `pathOf` 讓預覽與開檔都原樣使用；`open` 在工作區沒有專案時不寫最近檔案清單。
- 面板的分頁清單存在 `aidea.dock:<根目錄>`，窗格用 `aidea.tabs:<根目錄>`。
- 實驗確認過的 Herdr 行為：隱藏的節點在 `layout()` 裡有 `hidden: true`；隱藏的區塊計時器照跑；鍵盤焦點在停靠的 mod 上時 `focused()` 不變；焦點在 mod 窗格上時 `focused().cwd` 是 `null`。

## 1.6 把 aidea 加進 layout（2026-12-02 新增）

命令面板的 `aidea: Add to This Layout` → `mod.open aidea-setup` → `aidea` 的 `setup` 畫面（`setupview.js`）。

**判斷（`setup.js`）**

- `planSetup(tree)`：輸入 `layout()` 的樹，回傳新的樹與 `added`（`button`、`gitButton`、`panel`、`git`、`gitSplit`、`links`）、`missing`、`changed`、`complete`。不改動輸入。
- 定位點：`aidea` 按鈕找 id 是 `tabs` 的區塊，面板找 `content.tab === "active"` 的區塊。不用 mod 名稱找，因為每個 layout 的分頁列 mod 都不同。
- 上一層是 `row` 就插在後面；是 `column` 就包一層 `row`，把定位點的尺寸欄位搬到外層；是 `stack` 或定位點是根節點就不加。`stack` 用 `active` 指著直接子節點的 id，包一層會讓它指到不存在的子節點；根節點被取代會丟掉 `titlebar`、`link_handlers` 這些視窗層級的欄位。
- 沒有地方放面板時其餘項目都不加：沒有面板，按鈕與連結登記都沒有用。
- agita 按鈕（`gitButton()`，節點 `agita-toggle`）的放置規則：
  - 加入的前提：layout 沒有 `agita-toggle`，而且這次執行之後 layout 會有 agita 面板，也就是 `hasGit || (!missing.panel && !missing.git)`。寫成這樣，右側面板放不進去（整批不加）時 `missing.gitButton` 也是假；agita 面板沒有地方放時按鈕不加，也不列為缺項，因為通知已經說 agita 沒有地方放。
  - 錨點是 `aidea-toggle`（已經有的，或這次剛加的），沒有時是 `tabs`。錨點要等 `aidea` 按鈕放完才找：`aidea` 按鈕可能剛把 `tabs` 包進新的 `row`，放之前找到的 `tabs` 位置已經過期。
  - 用同一個 `putBeside(錨點, gitButton(), { id: "aidea-tabs-row", fixed: true })`：上一層是 `row` 就插在錨點右邊，是 `column` 就包一個不可拖曳的 `row`。同一次加兩顆時，`aidea` 先放，agita 接在它右邊，兩顆在同一個 `row` 裡。
  - `missing.gitButton`（要加但錨點放不下：沒有錨點，或錨點的上一層是 `stack`／根節點）在任何東西移動之前就判斷：`aidea` 按鈕這次會加時，加完它一定在 `row` 裡，所以看 `tabs` 放不放得下；不會加時錨點就是現有的 `aidea-toggle`。
  - 每個回傳路徑的 `added` 與 `missing` 都帶 `gitButton`（輸入不是物件、沒有東西可加時是假）。
- `belowWork(tree)`：從工作區往上第一個 `column`（外層）與它裡面包含工作區的子節點（持有者）。它同時是「命令把 agita 面板放在哪裡」的定義：放置與補救都用它，所以補救的判斷與放置不會各自漂移。
- `wrapWithGit(column, holder, git, taken)`：唯一的包裝函式，放置與補救共用。建立 `aidea-git-split`（`freshId`，`type: "column"`，不寫 `resizable`），外層有 `gap` 就沿用，持有者的 `size`、`min`、`max` 搬到容器，容器取代持有者原本的位置，children 是持有者、agita 面板。共用同一個函式，補救的結果才會和全新加入的結果一樣。為什麼要包：Herdr 的 `resizable: false` 讓那一層的每條邊界都不能拖，但不影響子層，所以面板要放進一個新的、可以拖的 `column` 裡。
- 放置：外層 `resizable === false` 才呼叫 `wrapWithGit`，否則直接插在持有者後面、行為與以前相同；`added.gitSplit` 只在包了容器時為真（新加入或補救）。
- 補救（`misplacedGit`）：三個條件都成立才動手。(1) layout 已經有 `aidea-git-panel`；(2) 它的上一層就是 `belowWork(tree).column`，而且那個 `column` 是 `resizable: false`；(3) 外層裡緊接在它前面的子節點就是 `belowWork(tree).holder`。只看「前一個子節點包含工作區」不夠：使用者把面板搬到更外層的 `column`、緊接在整個工作區塊後面時也會成立，那不是命令放的位置，不該動。右側面板沒有地方放時（`missing.panel`）整個 `added` 是 `none`，也不補救。
- 定位的時機：agita 面板的放置與補救都排在按鈕與右側面板之後，並重新呼叫 `belowWork`。右側面板可能剛把工作區包進 `aidea-work` 這個 `row`，事先記下的持有者到那時已經不是外層的直接子節點；用更新後的樹，容器包的才是 `aidea-work`，工作區原本的尺寸最後落在容器上。
- `complete` 維持「五項都在」（含 `agita-toggle`），不看能不能拖。使用者自己把面板搬進拖不動的層是他的選擇，不該每次執行都被當成沒裝好。
- `landed` 多算 `gitButton`（`added.gitButton` 為真時寫入後要有 `agita-toggle`）；另外多一項：`added.gitSplit` 為真時，寫入後 `aidea-git-panel` 的上一層必須是 `resizable !== false` 的 `column`。只做補救時沒有新增任何一項，只有這一條能判斷寫入有沒有成功。
- 通知（`setupview.js`）：只做了補救（`gitSplit` 為真而其他 `added` 都為假）時標題是 `agita can now be resized in "<layout>"`，內文與等級仍用 `gaps(plan.missing)`；同時新增了別的項目（包含只補了 agita 按鈕）就照原本的標題 `aidea added to …`。`gaps` 依序輸出 `No place for the aidea button: use ⌥⌘E.`（`missing.button`）、`No place for the agita button: use ⌥⌘G.`（`missing.gitButton`）、`No place for agita.`（`missing.git`），空白分隔。
- `landed(tree, added)`：寫入後確認用。不能用「再跑一次 `planSetup` 看 `changed`」，沒有地方可加時 `changed` 也是假。
- 節點內容寫在 `setup.js` 開頭（按鈕、agita 按鈕、右側面板、agita 面板四個），要與 `RECIPE.md` 的節點一致；容器節點由 `wrapWithGit` 建立，`RECIPE.md` 的容器範例也要一致。

**流程（`setupview.js`）**

- `run()` 回傳 `null`，失敗也不丟例外（參數太深除外，見下），指令在呼叫返回後才套用。所以每一步都是「送出，然後每 50ms 重讀，最多 1 秒」。實測 `layout.set` 約 50ms、`layout.clone` 約 100ms。
- 寫入版面先用 `run("layout.set", { layout: tree })`（包在 `try/catch`），因為它在同一個時間點就把命令交給 Herdr，跟這個做法出現之前一樣，不會多出新的空窗（命令在 `run()` 回傳之後很短的時間內生效）。`layout.set` 不能指定 layout 名稱，它改的是執行當下顯示的那一個，所以任何拉長「送出到生效」的做法都會讓使用者在中間切換 layout 時改到別的 layout。
- Herdr 對 mod 傳給它的參數有巢狀深度上限，超過 16 層時 `run()` 丟 `TypeError: a host argument may not nest more than 16 levels deep`。2026-12-07 實測 `main` 的版面檔 15 層，加了容器之後送出的參數是 18 層，所以在 `main` 與它的複製品上會丟錯；`pixel-hq` 加了容器是 15 層，`herdr-skillshare` 15 層，`terminals` 與 `win98` 各 10、11 層。把版面轉成 JSON 字串交給 `run()` 不丟錯但也沒有寫入；`run()` 丟這個錯時沒有寫入任何東西，所以接著走第二條路不會寫兩次。
- 只有 `run()` 丟的例外訊息含 `nest` 時，才改用 `exec("herdr-app", setCommand(tree), { timeout: 5000 })`：命令列把版面當字串收，同一棵樹結束碼 0、stdout `{"ok": true}`，50ms 內寫入。走這條路之前先確認 `shared("layout")` 仍是目標，不是就回報「layout 換了」而不寫入。命令列要另外啟動程式，送出到生效之間仍有空窗，只能檢查加短逾時，列為已知問題（KI-37）。`depthOf()`（物件或陣列各算一層，基本型別 0）只用在測試與錯誤訊息。
- 命令列的結果由 `setFailure()` 判斷，讀 stdout 裡最後一段能解析的 JSON（從最後一個以 `{` 開頭的行讀到結尾；`herdr-app` 實際印出的是排版過、跨多行的 JSON，前面也可能多印警告）：`{"ok": true}` 才算成功；`error` 欄位、非 0 結束碼、找不到 JSON、空的回應都回傳原因字串，顯示在失敗通知的內文。成功之後仍然要等 `landed()` 成立才通知成功。
- `exec` 啟動不了或逾時時回報失敗（版面太深、`herdr-app` 無法執行，加上拒絕的訊息），不再退回 `run()`，因為它已經試過而且失敗。`run()` 丟出其他例外時回報失敗並帶上訊息。`layout.clone` 的參數很淺，仍然用 `run()`。
- `add()` 把整個流程包在 `try/catch`，任何沒預期到的例外都以 `Could not change "<layout>"` 的錯誤通知顯示，內文是例外訊息；`<layout>` 是命令開始時的那一個（內建 layout 複製之後是複製品），不是出錯當下顯示的。以前沒有這層，所以 `main` 上的寫入失敗是無聲結束。
- 每次重讀都先看 `shared("layout")` 還是不是目標。使用者在等待時切走就停止，不對切過去的 layout 做任何事。
- 內建 layout 用名稱判斷（`SHIPPED`：`main`、`terminals`、`win98`），在寫入之前就分流去複製。原因：`layout()` 沒有可以分辨內建 layout 的欄位，而對內建 layout 試寫會讓 Herdr 跳出 `layout.set failed` 的錯誤通知。Herdr 之後新增內建 layout 的話要把名稱加進 `SHIPPED`；沒加的後果是使用者看到 Herdr 的錯誤通知加上我們的寫入失敗通知，不會弄壞東西。
- 1×1 的 `popup` overlay 會活過 `layout.clone` 造成的 layout 切換（實測），所以複製之後可以接著寫入與通知。
- `init()` 開頭擋 `checking()`：`herdr-app check` 會載入每個畫面，不擋的話檢查時會真的去改 layout。

## 1.7 專案樹右鍵選單

三個檔案分工：`tree.js` 是不匯入 Herdr 的判斷（選單項目、名稱檢查、貼上目的、路徑改寫、刪除的判斷、選單位置、鎖），測試在 `tests/tree.test.mjs`；`fsops.js` 是檔案操作，也不匯入任何東西（連 `node:path` 都不用，因為要在 Herdr 的 QuickJS 裡跑），`exec` 由呼叫的人傳入，測試在 `tests/fsops.test.mjs`，對暫存資料夾的真實檔案執行；`treemenu.js` 是選單的畫面、各項目的動作與操作後的同步，匯入 Herdr，`editor.js` 只在幾處接上它。刪除的確認彈窗是第四個檔案 `confirmview.js`，另一個畫面，見下面的「刪除」。

**選單分組**

`tree.js` 的 `menuItems` 回傳項目，分隔線由分組決定，共五組：新增；剪貼與路徑（Paste 在最後）；搜尋；改名；刪除。Delete… 自成最後一組，和 Rename… 之間有分隔線，破壞性的項目自成一組放在最後（刪除本來就還有確認彈窗，分隔線是最小的改動）。分隔線由 `menuItems` 在組與組之間自動插入，`menuSize` 的高度依項目數與分隔線數計算。根目錄（空白處）的選單沒有 Rename… 與 Delete…，這兩組都不出現，也就沒有多出的分隔線。

**怎麼取得位置與對象**

- 三層右鍵處理器，都不停止冒泡：樹的每一列記下 `this.menuTarget = { path, dir }`；樹的容器在 `menuTarget` 還沒設時補上根目錄 `{ path: "", dir: true }`（點在空白處）；最外層 `aidea-root` 的處理器呼叫 `openTreeMenu`，有 `menuTarget` 才開，開完清掉。順序靠事件從內層往外層冒泡。
- 位置用最外層拿到的 `event.local_position`。事件座標與 `on_size_change` 的大小都是視窗像素，要除以 `settings().zoom`（沒有就當 1）才能與版面數值混用；`rootSize` 記的是除過的大小，交給 `menuPosition` 做翻轉與夾住。縮放 1.2 時實測位置正確；`on_size_change` 的單位在縮放不是 1 時沒有另外確認，它只影響靠近邊緣時的翻轉。
- 選單是 `aidea-root` 最後一個子元素；`aidea-root` 加了 `relative()` 當定位基準。選單分兩層：外層是普通的 `div`（`aidea-tree-menu`），帶 `absolute()`、`left`、`top`、寬高、邊框與滑鼠處理器；裡面才是可捲動的 `v_flex`（`aidea-tree-menu-list`）。外層比內容寬高各多 2px，容納 1px 的邊框。選單上的左右鍵都 `stop_propagation`，不然點選單會穿到下面的編輯元件。

**關閉時機與 Esc**

- 關閉的地方：選了項目、選單的 `on_mouse_down_out`、Esc、`switchTo`、`toggleTree`。
- Esc 改了兩處：`onKey` 開頭的提早返回條件多看 `this.menu`（否則選單單獨開著時 Esc 直接被丟掉）；`command("escape")` 最先呼叫 `closeTreeMenu`，關掉就返回，所以選單與結果面板都開著時只關選單。
- 開啟時 `this.handle.focus()`：焦點原本在終端機時，不把焦點拉過來，Esc 會送進終端機。

**為什麼不用 `mv -n` 與 `cp -R`**

Herdr 裡同時有多個終端機與代理程式在動專案檔案，「先 `test -e` 再執行」之間有東西出現不是純理論。macOS 上實測三個結果：

1. 檢查之後目的路徑被建立成資料夾，`mv -n a.js b.js` 把檔案搬成 `b.js/a.js`，結束碼 0，來源消失；結果落在錯的路徑，編輯器卻以為成功。
2. 目的是一般檔案時，`cp -R a.js t.js` 直接覆蓋它。
3. 只改大小寫（`foo.php` 改成 `Foo.php`）在預設不分大小寫的磁碟上，`test -e Foo.php` 為真、`mv -n` 不動，改不了。

**精確搬移（`fsops.js` 的 `movePath`）**

內嵌一段 Perl（`perl -e`，macOS 內建 `/usr/bin/perl`），路徑以參數陣列傳入，不組進程式字串。核心是系統呼叫 `rename`，它只認精確的目的路徑，不會把來源放進目的資料夾。步驟：

1. `lstat` 來源，不存在就結束碼 2（`missing`）。
2. `lstat` 目的。存在且與來源同裝置同 inode 時有兩種可能，要分開：只改大小寫（不分大小寫的磁碟上兩個名稱是同一個目錄項目），或硬連結（兩個目錄項目指向同一個檔案）。實測對兩個硬連結呼叫 `rename` 會回報成功但什麼都沒做。分辨方式是讀上層資料夾的項目清單：來源與目的不在同一個資料夾，或清單裡已有目的的名稱，就是硬連結，結束碼 17（`exists`）；清單裡只有來源的名稱才是只改大小寫，直接 `rename`，之後再讀一次清單，確認目的的名稱在、來源的名稱不在，否則失敗。
3. 其他情況先佔位：來源是資料夾就 `mkdir` 目的，否則以 `O_CREAT | O_EXCL` 建空檔。佔位失敗代表目的已存在，結束碼 17，什麼都沒動。佔位不跟隨符號連結，所以壞掉的符號連結也算已存在。
4. `rename(來源, 目的)`，取代的只有自己剛建立的佔位。失敗就移除佔位；原因是 `EXDEV` 時結束碼 18（`xdev`），其他是 1 並把錯誤印在 stderr。

佔位之後、`rename` 之前若有程式往空佔位檔寫入，內容會被取代；接受這個風險，因為那是幾毫秒前才由我們建立的空檔。資料夾佔位沒有這個問題，被放了東西 `rename` 會失敗。

各操作：New Directory 是 `mkdir --`（不加 `-p`）；New File 是 `sh -c 'set -C; : > "$1"'`（noclobber）；建立失敗時再檢查路徑是否存在，存在就回報 `exists`，不存在才是 `failed`。Rename 與 Cut 貼上都是精確搬移。Copy 貼上（`copyPath`）：先檢查目的已存在就拒絕（只為了不白白複製大資料夾，真正的保障是最後的精確搬移）；在目的資料夾裡建 `.aidea-paste-<隨機字串>` 暫存資料夾，`cp -R` 進去，把 `<暫存>/<名稱>` 精確搬移到目的，最後 `rmdir` 暫存資料夾；任何一步失敗就 `rm -rf` 暫存資料夾。複製中途 Herdr 被關掉會留下暫存資料夾（`docs/spec.md` KI-20）。

不支援跨磁碟區搬移：不退回成複製加刪除，搬移才一定是瞬間完成的單一步驟，沒有做到一半的狀態；編輯器沒有還原機制，也刻意不做任何刪除既有檔案的動作。

**操作進行中的鎖與 `perform`**

- `this.fsBusy = { paths: [絕對路徑…] } | null` 放在 view 上，不分工作區，因為停靠面板可能在操作途中換專案。`perform` 開頭已有就拒絕；改名、搬移、刪除前，受影響的分頁有 `tab.saving` 也拒絕（刪除由 `deleteBlocker` 擋在 `perform` 之前）；`save()` 開頭用 `lockedBy` 擋下操作開始之後才按的 ⌘S。解除在 `finally`，在同步做完之後：`loadDir` 回傳的 promise 在該資料夾的列表寫進 `tree.entries` 後才完成，`perform` 等它們都做完才 `persist`、關指令列、放掉鎖；同一資料夾較早送出的 `ls` 較晚回來時，靠 `tree.seq` 裡每個資料夾的序號丟棄，不會蓋掉較新的列表。
- `perform` 開頭先記下 `const ws = this.ws`，之後一律操作這個 `ws`、它的 `root` 與 `tree`，不讀 `this.ws`、`this.root`、`this.tabs`、`this.tree`：複製可能要幾十秒，等待期間焦點換到別的專案，面板會切工作區。`persist(ws)` 與 `loadDir(dir, cx, ws)` 因此接受工作區參數，預設是畫面上的那個。新檔案只在 `view.ws === ws` 時才開。

**成功之後要同步的狀態**

依序：改名與搬移時 `applyMove`（`tab.path`、`back`、`forward` 用絕對路徑；`tree.expanded`、`tree.entries` 的鍵、`clip.path` 用相對路徑，都經 `rewritePath`；分頁同時把 `missing` 設回 `false`、清掉 `outline`，因為副檔名可能變了）；Cut 貼上清掉 `clip`；`L.forgetFiles(root)` 清掉檔案清單快取，搜尋彈窗才不會在 30 秒內列出舊路徑；目的資料夾不是根目錄就加進 `tree.expanded`；重新讀取來源的上層與目的資料夾（先把 `loading` 標記刪掉，否則 `loadDir` 會直接返回）；新檔案開啟；`persist(ws)`。失敗時不動分頁與剪貼記錄，只顯示原因並重新讀取資料夾。最近檔案清單裡的舊路徑不改寫，點了只會顯示找不到檔案，之後自然被擠掉。

`applyMove` 的對象是這個 view 裡根目錄相符的所有工作區（畫面上的與背景的）。

**`pollDisk` 的兩處修正**

否則搬移的瞬間會留下關不掉的「This file was deleted on disk.」橫幅：讀檔前記下 `tab.path`，讀完發現路徑已經不同就丟棄這次結果；讀到的內容等於 `tab.disk` 時，也要把 `tab.missing` 設回 `false` 再返回（原本在這裡提早返回，`missing` 一旦為真就清不掉）。

**為什麼不同步其他編輯器實體**

同一個專案同時開在停靠面板與編輯窗格時，只有發動操作的那個跟上新路徑。要同步得有一份 `shared` 狀態的搬移紀錄、各實體在存檔、輪詢與計時器裡套用、再加跨實體的鎖，多出兩個共用狀態與一類跨實體時序問題，換來的情境目前用不到（只用停靠面板）。限制記在 `docs/spec.md` 的 KI-22。

**刪除（Delete…）**

- 為什麼用 `/usr/bin/trash -s`（macOS 15 起內建）：永久刪除救不回來，所以編輯器不用 `rm` 刪專案檔案，找不到 `trash` 也不退回成 `rm`（`fsops.js` 的 `rm -rf` 只清自己建立的 `.aidea-paste-…` 暫存資料夾）。不自己搬進 `~/.Trash`，因為那樣 Finder 的「放回原處」沒有原位置的記錄，同名檔案與外接磁碟各自的垃圾桶也要自己處理。不用 `osascript` 叫 Finder：比較慢，第一次還會跳出要求控制 Finder 的權限對話框。
- `trashPath(exec, path)`（`fsops.js`）先自己拒絕不該刪的路徑，不依賴呼叫的人：不是字串、不是 `/` 開頭、是 `/`、以 `/` 結尾（根目錄拼出來的 `<root>/`）都回傳 `failed`，訊息 `refusing to delete <path>`，不執行任何程式。接著用 `[ -e ] || [ -L ]` 看路徑在不在，不在是 `missing`；執行 `trash -s <path>`（限時 30 秒），結束碼非 0 是 `failed`；結束碼 0 之後再檢查一次，路徑還在也是 `failed`（`not moved to the Trash`），防止指令靜默地什麼都沒做。`path` 一律是絕對路徑，所以不會被當成 `trash` 的選項。
- 失敗訊息的擷取：`trash` 的 stderr 第一行很長（時間戳記、行程編號、完整路徑、一大段 `UserInfo`），不能直接顯示。取第一段 `Code=<數字> "<說明>"` 引號裡的說明；找不到就取第一行的前 200 個字元；是空的就用 `trash exited <結束碼>`。
- 確認彈窗：`act` 的 `delete` 產生隨機的 `token`，在 view 上記下 `view.pendingDelete = { token, ws, target }`（覆蓋前一個，編輯器同時只等一個），然後 `openOverlay({ mod: "aidea", kind: "dialog", frame: "none", width: 420, height: 170, props: { view: "confirm", token, title, detail, yes: "Delete" } })`，和搜尋彈窗同一種開法。`main.js` 在 `props().view === "confirm"` 時用 `confirmview.js` 的 `ConfirmView`。`detail` 是對象相對專案根目錄的路徑加 ` will be moved to the Trash.`，標題與 `detail` 各佔一行並截斷，按鈕不會被擠出彈窗。它在 `init` 取得鍵盤焦點，並在 120ms 後再要求一次（`init` 時元素還不存在，第一次要求不一定生效，搜尋彈窗也是這樣做），Enter 或點 `Delete` 時 `setShared("aidea.confirm", { token, at: Date.now() })` 再關閉自己，Esc 或點 `Cancel` 只關閉自己；它不知道編輯器的狀態，也不碰檔案。編輯器的 `render` 與 `tick`（每 400ms）都呼叫 `treemenu.js` 的 `takeConfirm(view, cx)`：讀 `shared("aidea.confirm")`，交給 `tree.js` 的純函式 `answersDelete(pending, answer, now)` 判斷，`pending` 與 `answer` 都是物件、`pending.token` 是非空字串、兩邊 `token` 相同、`answer.at` 是數字、`now - answer.at` 小於 `CONFIRM_TTL`（20 秒）才為真。為真就先把 `view.pendingDelete` 清成 `null`，再排一個非同步工作（先 `cx.sleep(1)`，`render` 當下不做耗時的事，做法和開檔請求相同）呼叫 `runDelete`，所以同一個回覆只會執行一次。`runDelete` 先確認 `view.ws === pending.ws`，不同（編輯器已換到另一個專案）就什麼都不做。`token` 讓回覆只會被開出彈窗的那個編輯器接受，不用分辨停靠面板或窗格；`shared` 狀態會存到磁碟，Herdr 重開後舊回覆還在，但 `pendingDelete` 只在記憶體裡，沒有東西對得上，20 秒的期限是第二層保護。編輯器的 `onKey` 沒有任何會執行刪除的分支，指令列也沒有 `confirm` 模式，`focusOn` 沒有 `"confirm"` 這個值：彈窗關閉之後編輯器裡的 Enter 和刪除無關。
- 為什麼確認不放在編輯器裡面：第一版把確認訊息放在指令列，Enter 由最外層的 `onKey` 判斷。但那個 Enter 和程式碼區、結果面板、右鍵選單共用，結果面板同樣把焦點放在最外層、同樣用 Enter，只能靠焦點與旗標去推斷「這個 Enter 是不是在確認」，補了條件之後仍殘留邊界情況（這是從程式結構推斷的，沒有在真實按鍵下逐一重現）。彈窗是另一個畫面，開著的時候鍵盤只歸它，編輯器不必判斷。也考慮過 Herdr 內建的 `confirm` mod，沒有採用：它確認時執行的是一個 Herdr 指令，而送給編輯器的指令只帶名稱，不能指定對象，也不能指定是哪一個編輯器。
- `runDelete` 在收到確認之後、`perform` 之前檢查，不在選 Delete… 的時候：呼叫 `tree.js` 的 `deleteBlocker(tabs, path)`，`tabs` 是 `{ path, dirty, saving }`，`dirty` 由 `isDirty` 算（有 `tab.state` 才算，旗標為真或目前內容不等於 `tab.disk`）；`tab.state` 是 `null`（還在讀取或開啟失敗）的分頁沒有內容可比，視為沒有修改。有擋就用 `say` 顯示訊息、不執行；沒擋才 `perform`。這時彈窗已經關了，被擋、`perform` 回報另一個操作還在跑、或執行失敗，原因都只顯示在狀態列，使用者要再選一次 Delete…；`pendingDelete` 已清，之後同名的檔案再出現也不會被刪。
- `perform` 的 `trash` 分支：`plan = { kind: "trash", from }`，沒有 `to`。`from` 是空字串或 `undefined` 時直接回傳失敗，不設鎖也不執行。鎖只有 `from` 一條路徑。`reload` 只收集有值的 `plan.to` 與 `plan.from` 的上層資料夾（成功與失敗兩條路都會跑）；展開目的資料夾只在有 `plan.to` 時做；`runPlan` 明確有 `trash` 的分支（預設分支是複製）。失敗訊息沿用：`missing` 是 `No longer exists: <名稱>`，其餘是 `Failed: <原因>`。成功後先 `applyRemoval`，再做清檔案清單快取、重新讀取上層資料夾、持久化；不展開任何資料夾。
- `applyRemoval(view, root, from)`（對象和 `applyMove` 同一批工作區）：用 `tree.js` 的 `afterRemoval(tabs, active, gone)` 算出 `{ keep, active }`。受影響而且此刻沒有未存檔修改的分頁釋放編輯狀態並移除；受影響但此刻有修改的分頁留著並把 `tab.missing` 設成真，顯示現有的「This file was deleted on disk.」橫幅。這種情況發生在按下確認之後、`trash` 回報之前：這段期間程式碼區照樣能打字（`fsBusy` 只擋存檔，擋不住編輯元件的輸入），關掉分頁會讓剛打的內容跟著消失，垃圾桶裡只剩磁碟上的舊版本，所以改成保留。保留的分頁存檔時，`save()` 拿 `tab.disk` 當預期內容，檔案已不在，第一次會被拒絕（`Not saved: the file changed on disk`，`tab.conflict` 設成真）；橫幅上的 `Overwrite with mine`（`save(cx, true)`）先讀磁碟上的現況當預期內容，再把分頁內容寫回原路徑。被丟進垃圾桶的是上層資料夾時，這一步可能仍然失敗，沒有試過。內容一直留在分頁裡。`active` 仍指向原本那個分頁；它被關掉就取前面最近一個還在的，沒有就取後面第一個，都沒有是 `-1`。目前分頁換成另一個分頁物件時清掉 `cursor`（比的是分頁物件，不是索引）。另外移除 `back`、`forward` 裡被刪的項目、`tree.expanded` 與 `tree.entries` 被刪的鍵、被刪的 `clip`。`removedBy(path, gone)` 判斷「等於或在底下」，以 `/` 為界，所以 `src2` 不受刪 `src` 影響。不呼叫 `closeTab`：它只處理畫面上的工作區，還會把焦點移到程式碼區。
- 成功訊息：`perform` 在 `plan.kind === "trash"` 且成功時，在 `applyRemoval`、重新讀取、`persist` 之後才 `view.say(\`Moved ${L.basename(plan.from)} to the Trash\`)`。被拒絕、`trash` 失敗的路徑都在更早回傳，所以不會顯示。只加在刪除：新增、改名、貼上成功後使用者在專案樹上直接看得到結果，不加。名稱是檔名（路徑最後一段），和失敗訊息 `No longer exists: <名稱>` 一致；刪除執行期間才被修改而留下來的分頁不影響訊息，因為檔案確實已經進了垃圾桶。
- `pollDisk` 在 `lockedBy(tab.path, this.fsBusy)` 為真時略過，免得 `trash` 執行的那一小段時間閃出已刪除的橫幅。`save()` 被鎖擋下的訊息是 `Not saved: a file operation is running`。
- 測試：`tests/fsops.test.mjs` 對應邏輯用假的 `exec`；唯一會真的丟進垃圾桶的測試（名稱帶隨機字串的小檔案）只在 `AIDEA_TEST_TRASH=1` 時執行，平常略過，不要設這個變數跑一般測試。
- 實測的 `trash -s` 行為（2026-12-03，macOS 26.6.2，repo 外的暫存資料夾）：一般檔案、含內容的資料夾、指向檔案或資料夾的符號連結、壞掉的符號連結結束碼都是 0，符號連結只移走連結本身；唯讀資料夾裡的檔案與不存在的路徑結束碼是 5，stderr 帶 `Code=513` 與 `Code=4`。項目在垃圾桶裡看得到、能放回原處：Kay 2026-12-03 在 Finder 看過（終端機列不出垃圾桶，受 macOS 隱私保護）。限制：外接磁碟上的行為沒有測。確認彈窗在真實操作下已確認（Kay 2026-12-03）：出現時焦點就在彈窗上；彈窗開著時編輯器的快捷鍵（⌘⌫、⌘D、⌘S、⌘W）不會傳到後面的編輯器；點彈窗外面符合預期。

**平台與以後替換**

只在 macOS 上設計與驗證。Linux 多數發行版有 `perl`，應該可用，沒測過；Windows 不可用（沒有內建 `perl`，也沒有同一套 `mkdir`、`cp`、`rm`），但專案樹與搜尋本來就依賴 `ls`、`sh`、`rg`、`git`，在 Windows 上原本就不能用。檔案操作全收在 `fsops.js`，對外只有 `makeFile`、`makeDir`、`movePath`、`copyPath`、`trashPath`，回傳 `{ ok: true }` 或 `{ ok: false, code, message }`（`code` 是 `exists`、`missing`、`xdev`、`failed`）。以後有兩條路，都只換這個模組的內部：Herdr 提供檔案操作給 mod（所有平台共用，Perl 可以拿掉，比較好，取決於 Herdr）；或依平台各寫一份（macOS 與 Linux 用 Perl，Windows 用 PowerShell，其搬移預設在目的已存在時失敗，邊界行為沒驗證過；兩份都要對真實檔案測試）。

**元件行為實測結果（限制清單）**

2026-12-03 用 repo 外的實驗 mod 確認：

- `relative()` 的父元素是 `absolute()` 子元素的定位基準；放在子元素清單最後的 `absolute()` 元素畫在兄弟元素（列與編輯元件）的上方。
- 浮動元素加上 `on_mouse_down("left")` 停止冒泡後，點在它蓋住編輯元件的地方，編輯元件的游標不動，點擊沒有穿透。
- 右鍵事件從列冒泡到最外層，最外層拿到的 `local_position` 是相對最外層的座標。
- 浮動元素裡的 `on_click` 收得到點擊；`on_mouse_down_out` 在它外面按下時觸發；它開著時在外面按右鍵，會先關閉再在新位置開啟。
- 縮放 1.2 時，`local_position` 除以 `settings().zoom` 正好是滑鼠處。

**Find in Files 的範圍**：`openSearch("text", "", scope)` 把 `scope` 放進 `props`；`SearchView` 在文字模式把它傳給 `L.searchText` 的 `opts.dir`；`rg` 的參數結尾是 `"--", opts.dir || "."`，加 `--` 是因為資料夾名稱可以用 `-` 開頭；仍在根目錄執行，結果路徑照樣相對根目錄。範圍標籤是獨立的 `aidea-scope` 元素，放在根目錄路徑左邊，自己有寬度上限並從左邊截斷；不接在根目錄路徑後面，那一段從右邊截斷，根目錄長時範圍會被切掉。

## 1.8 專案樹自動更新

專案樹跟上編輯器以外的變動。判斷邏輯在 `tree.js`（`worthRefresh`、`visibleDirs`、`goneDirs`、`nextDelay`、`REFRESH_DELAY`、`REFRESH_DELAY_MAX`），測試在 `tests/tree.test.mjs`；Herdr 相關的部分在 `editor.js` 的 `syncWatch`、`requestRefresh`、`refreshVisible`、`loadDir`。行為規格見 `docs/spec.md` 的 UI-42 至 UI-47。

**監看的生命週期（`syncWatch`）**

- `view.watch` 是 `{ root, handle } | null`，一個編輯器一個監看，對象是畫面上那個專案的根目錄。`tick`（每 400ms）呼叫 `syncWatch`，比對「應該監看的根目錄」與 `view.watch?.root`：`this.tree.open && this.shown() && this.root` 成立時應該監看 `this.root`，否則沒有。不同就取消舊的（`handle.cancel()`），有新的就啟動。
- 為什麼集中在 `tick` 比對：決定監看對象的三個條件（專案樹開關、面板顯示與否、畫面上的專案）分散在 `toggleTree`、`switchTo`、停靠面板的開關各處，分別處理容易漏；比對的成本只是一次字串比較。代價是最多晚 400ms 才反應。
- 啟動時先 `requestRefresh`，補上沒有監看期間的變動，再進入迴圈：`watchFolder(root)` 等到有變動、檢查 `this.watch` 還是不是自己（不是就結束）、`worthRefresh` 為真就 `requestRefresh`、再呼叫下一次 `watchFolder`。每次啟動建立一個新的 `watch` 物件並設給 `this.watch`；迴圈拿這個物件與 `this.watch` 比對是不是同一個，不是就表示已經被取代而結束。迴圈每一圈把新的 handle 寫進這個物件的 `handle`，所以 `syncWatch` 取消的永遠是目前那一個。
- `watchFolder` 丟出例外（超過 Herdr 同時 64 個的上限、平台不支援）時，`view.watch` 保留（`handle` 設成 `null`），`syncWatch` 因此不會每個 `tick` 都重試；要等監看對象改變才再試。這時專案樹靠視窗取得焦點時的重讀與展開時的重讀。程式沒有偵測「Herdr 靜默回收了監看」，這個情況沒有試過。
- `checking()` 為真（`herdr-app check` 載入畫面）時不啟動監看。
- 為什麼不監看每個展開的資料夾：上限是 64 個，而且 macOS 上 `watchFolder` 本來就是遞迴的，包含被 Git 忽略的資料夾。

**為什麼整個重讀而不判讀事件**

事件的內容依情況而異：實測改名是一個事件帶兩個路徑，搬移資料夾只報舊的與新的資料夾、底下的檔案沒有各自的路徑，大量建立時只報根目錄本身（意思是「全部重新整理」）。判讀得越細越容易出錯，所以事件只當成「有東西變了」的訊號，一律重讀樹上看得到的資料夾（通常十幾個，一輪十幾次 `ls`）。事件的數量因此不重要，不需要上限，也不丟棄。`worthRefresh(root, paths)` 只做一件事：路徑清單裡有任何一個等於根目錄、或在根目錄底下但不是根目錄自己的 `.git`，就為真；清單空（監看被取消）為假。

**合併與間隔（`requestRefresh`、`refreshVisible`）**

- 狀態在 `view.refresh = { scheduled, running, again, delay, lastEnd }`。`requestRefresh`：專案樹沒開、沒有根目錄或看不到時不做；有一輪在跑就只設 `again`；已經排定就不做；否則先算間隔，再排一個 `delay` 毫秒後執行的 `refreshVisible`。同一時間只跑一輪。
- 間隔在排程時決定：`nextDelay(delay, lastEnd > 0 && Date.now() - lastEnd < REFRESH_DELAY_MAX)`。距上一輪結束（`lastEnd`）不到 2000ms 就加倍、上限 `REFRESH_DELAY_MAX`（2000ms），所以連續的請求是 500 → 1000 → 2000 → 2000；超過 2000ms 才來的請求回到 `REFRESH_DELAY`（500ms，與 VS Code 檔案樹的等待相同）。為什麼不在一輪結束時看有沒有請求在等：小的樹一輪很快跑完，持續寫入時請求多半落在兩輪之間而不是一輪之中，間隔就一直停在 500ms，變成每 0.6、0.7 秒一輪。
- `refreshVisible` 對 `visibleDirs(expanded, entries.keys())` 的每個資料夾依序 `loadDir`（先把該資料夾的 `loading` 標記刪掉，否則 `loadDir` 會直接返回）。`visibleDirs` 回傳根目錄加上「自己與所有上層都展開、而且讀過」的資料夾；讀過但上層收合的不重讀，展開時才重讀。循序執行，不會同時開很多 `ls`。清單在一輪開始時算一次；輪到某個資料夾時它已經不在 `expanded`（同一輪稍早讀上層時被清掉）就跳過，否則它的 `ls` 失敗會把空的清單寫回去，留下沒有上層的孤兒。
- 一輪結束（`finally`）：記下 `lastEnd`，取出 `again`，有請求在等就再 `requestRefresh`（這時距 `lastEnd` 不到 2000ms，間隔加倍）。持續寫入某個資料夾時最多大約每兩秒一輪。
- 一輪開始時記下 `ws = this.ws`，`loadDir` 傳入它，所以一輪途中停靠面板換專案不會寫到別的專案的樹。結束時若有請求在等，一律再請求一輪，不管畫面上的工作區有沒有換；是否真的排程由 `requestRefresh` 用當下畫面上的工作區判斷（設計文件寫的是「換了就不排」，實作是這樣，效果相同：看不到就不排）。
- 與右鍵選單的操作同時發生時，兩邊都經過 `loadDir` 的序號，較舊的結果被丟掉。

**回到視窗時重讀**

`tick` 記下上一次的 `window()?.active`（`wasActive`），從不是作用中變成作用中就 `requestRefresh`。`window` 要從 `herdr` 匯入。它補的是監看漏掉或根本沒有的情況：在別的 app 動了檔案再切回來，或監看啟動失敗。VS Code 在視窗取得焦點時重新整理一次，原始碼註解寫明是為了彌補漏掉的檔案事件；JetBrains 預設在切回來時重新整理。

**展開時一律重讀**

`treeRows` 的點擊處理器展開資料夾時不再判斷 `entries.has(path)`，一律 `loadDir(path, cx)`，接著 `requestRefresh(cx)`。後者是因為收合時底下仍展開著的子資料夾不在 `visibleDirs` 裡、沒有跟著更新，展開後它們連同上層一起重新出現，要排一輪把它們也讀過。已經有內容時 `tree.entries` 保留舊的，新的讀完才換上，不閃空白。這讓收合的資料夾不必跟著監看更新，也是監看失效時的退路。`toggleTree` 仍只在根目錄沒讀過時讀；專案樹開著之後 `syncWatch` 啟動時的 `requestRefresh` 會再讀一次。

**`loadDir` 的清理（`goneDirs`）**

`loadDir` 在 `ls` 成功之後，用 `goneDirs(dir, names, expanded, loaded)` 算出 `dir` 底下、但第一層子資料夾已經不在 `names` 的所有路徑（`expanded` 與 `loaded` 裡的），從 `tree.expanded` 與 `tree.entries` 刪掉。這樣被刪掉又重建的同名資料夾是收合的，不帶舊的展開狀態與內容。放在 `loadDir` 裡，所以選單操作後的重讀、展開時的重讀也都會清；右鍵選單的 `applyMove`、`applyRemoval` 處理它們知道的路徑，這裡補上編輯器不知道的變動，兩者不衝突。只在 `ls` 成功（有結果而且結束碼為 0）時清：`ls` 失敗或逾時時 `rows` 是空的，照著清會把所有子資料夾當成消失，丟掉使用者的展開狀態。

`ls` 的結果分三種處理：

- 逾時或執行被拒（`r === null`）：已經有清單的資料夾保留原本的清單，不寫入、不清理、不重畫，只清掉 `loading`。每一輪都會重讀所有看得到的資料夾，一次暫時的失敗若寫入空清單，那個資料夾（是根目錄時就是整棵樹）會空到下一次變動為止。還沒讀過的資料夾照舊寫入空清單。
- 結束碼不是 0（資料夾真的不在或讀不到）：寫入空清單，不清理，重畫。
- 成功：一律清理，清單相同也一樣。新的清單與原本的完全相同（項目數相同，逐項的名稱與是否為資料夾都相同）時不寫入；有寫入或有清掉東西才呼叫 `cx.notify()` 重畫。一輪十幾個資料夾，若每個都重畫，使用者打字時會有十幾次整個畫面重畫。

  清單相同時也要清理，是因為讀取失敗時會記下空清單而不清理：之後成功讀到資料夾真的是空的，如果因為「和記下的空清單相同」就跳過，原本展開的子資料夾（它們的 `expanded` 與 `entries`）就永遠清不掉。

不論哪一種，序號是最新的那次呼叫都會清掉 `loading`，回傳的 promise 也都會 resolve，右鍵選單操作後 `await loadDir` 不會卡住。

**為什麼寫死忽略 `.git`**

`git status`、`git fetch`、編輯器自己的 Git 查詢都會改動 `.git` 裡的檔案（實測 `git status` 一次回報 `index`、`index.lock` 兩個路徑，`git add` 加 `git commit` 回報 29 個），不忽略的話樹會不停重讀。VS Code 靠使用者設定排除清單；這個編輯器沒有設定檔，而樹本來就不顯示 `.git`。只忽略專案自己的頂層 `.git`：子模組的 `.git` 可能改變樹上看得到的東西，不忽略（`docs/spec.md` 的 KI-29）。其他被忽略的資料夾（`node_modules`、`vendor`）也不排除：它們的變動也該反映在樹上，而一輪重讀的成本與事件數量無關。如果之後實測顯示這造成負擔，再考慮加排除清單。

**參考的其他編輯器（2026-12-03 查公開文件與原始碼）**

- VS Code：對開啟的資料夾做一個遞迴監看；監看端先合併 75ms 的事件，檔案樹再等 500ms，然後對外部變動做整棵樹的重新整理，不逐一套用事件；視窗取得焦點時重新整理一次。這個實作照這個模式。
- JetBrains：原生的監看程式接收系統通知，切回來時預設重新整理一次，只更新已經載入過的部分。
- Zed：依賴系統的檔案事件，沒有手動重新整理，事件漏掉時沒有退路，只能重載整個工作區。

**`watchFolder` 與視窗焦點的實測與限制**

2026-12-04（macOS 26.6.2），repo 外的實驗 mod，監看一個 `git init` 過的暫存資料夾，變動由終端機指令製造：

- 建立、刪除檔案：各一次，路徑是檔案本身；改名：一次，舊名與新名；建立資料夾：一次；刪除非空資料夾：一次，裡面的檔案與資料夾；搬移資料夾：一次，舊的與新的資料夾。
- `.git` 裡的變動回報成 `<根目錄>/.git/…`，`worthRefresh` 濾得掉。
- Herdr 已經合併過事件：兩次回報大約間隔 150ms，一次建立 3000 個檔案只回報兩次，各是根目錄本身。兩次 `watchFolder` 呼叫之間的變動沒有漏（間隔 10ms 連續建立 20 個檔案全部收到）。
- `window().active` 在切到別的 app 再切回來時確實在 `false` 與 `true` 之間變化，`tick` 抓得到。
- 沒有測的：有 `node_modules` 或 `vendor` 的大型專案在安裝套件、切換分支時的情況（實驗用的是空的暫存資料夾）；`watchFolder` 被 Herdr 回收或 reject 時的行為（程式碼的處理沒有實際觸發過）。

## 2. 畫面

`main.js` 的 `Aidea` 類別在 `init` 讀 `props()`：

| `props().view` | 畫面 | 怎麼開出來 |
| --- | --- | --- |
| 未設定 | 編輯窗格 | `tab.new { mod: "aidea", props: { root } }` 或 `pane.split { mod: "aidea", props: { root } }` |
| `"search"` | 搜尋彈窗 | `openOverlay({ mod: "aidea", kind: "dialog", props: { view: "search", mode, root?, seed? } })` |
| `"setup"` | 沒有畫面，把 aidea 加進目前的 layout（見 1.6） | `openOverlay({ mod: "aidea", kind: "popup", frame: "none", width: 1, height: 1, props: { view: "setup" } })` |
| `"confirm"` | 刪除的確認彈窗（見 1.7 的「刪除」） | `openOverlay({ mod: "aidea", kind: "dialog", frame: "none", width: 420, height: 170, props: { view: "confirm", token, title, detail, yes } })` |

注意：`init(props, cx)` 的第一個參數在這個版本的 Herdr 是 `undefined`，一律用 `props()` 取。

## 3. 編輯窗格（editor.js）

### 畫面由上到下

1. 分頁列（32px）：檔案分頁，右側工具列按鈕 Project / Files / Symbols / Find in Files / Structure / Save。
2. 麵包屑（22px）：相對路徑 › 類別 › 方法，右側行:列。
3. 指令列（有需要才出現）：尋找取代、跳到行、清單（結構大綱與補全共用）。
4. 衝突橫幅（有需要才出現）：檔案在磁碟上被改或被刪。
5. 主體：專案樹（230px，可開關）加編輯器。
6. 結果面板（230px，有需要才出現）：引用、多個定義候選。
7. 狀態列（20px）：訊息或專案路徑、存檔狀態、語言。

### 狀態

- `this.root`：專案根目錄，來自 `props().root`；沒給就用焦點窗格的 `cwd` 取 git toplevel。
- `this.tabs[]`：每個分頁 `{ path, state, disk, dirty, loading, error, conflict, theirs, missing, outline, at, land }`。
  - `state` 是 `EditorState`，每個分頁一個，關分頁時 `release()`。
  - `disk` 是上次讀到或寫入的磁碟內容，用來判斷 dirty 與當作 `writeTextFile` 的 `expected`。
- `this.bar`：指令列，`mode` 為 `find` / `goto` / `list`。
- `this.panel`：結果面板 `{ title, items, at }`。尋找時是符合處面板 `{ kind: "matches", title, items, start, total, capped, at }`，見下面「尋找與符合處面板」。
- `this.focusOn`：`editor` / `panel`，決定上下鍵與 Enter 給誰。
- `this.back` / `this.forward`：跳轉歷史堆疊，各存 `{ path, offset }`。
- 分頁清單、作用中分頁、專案樹開關存在 `localStorage` 的 `aidea.tabs:<root>`，重開後還原（最多 12 個）。

### 指令

所有功能都走 `command(name, cx)`。指令有三個來源：

1. `cx.bind_keys` 綁在 key context `HerdrIde` 上的動作（`aidea::<name>`），由根元素的 `on_action` 接收。
2. `keys.json` 的 `mod:aidea` 區段，經 `nextCommand()` 送達。
3. 從外部執行 `herdr-app do aidea.<name>`，同樣經 `nextCommand()`。

同一個鍵可能同時經 1 和 2 到達，所以 `command()` 對 60ms 內重複的同名指令去重。

程式編輯元件（`Editor`）內部有自己的按鍵綁定，位在比 `HerdrIde` 更深的 key context（`Input`），例如 ⌘F。同一個鍵兩邊都綁時，深的那一層贏，所以 `KEYS` 的每個鍵另外以 `HerdrIdeCode > Input` 再綁一次：`HerdrIdeCode` 掛在包住程式編輯區的那個元素上，後綁的同層綁定優先。只限程式編輯區，是為了讓尋找列、過濾欄等輸入框保有正常的文字編輯鍵（例如 ⌘⌫）。

| 指令 | 鍵 | 作用 |
| --- | --- | --- |
| `save` | ⌘S | 存檔 |
| `close` | ⌘W | 關閉分頁；有未存修改時先警告，4 秒內再按一次才關 |
| `find` / `replace` | ⌘F / ⌘R | 開尋找列／含取代 |
| `findNext` / `findPrev` | ⌘G / ⇧⌘G | 下一個／上一個，焦點移到程式編輯區 |
| `goto` | ⌘L | 跳到 `行[:列]` |
| `structure` | ⌘F12 | 檔案結構清單 |
| `complete` | ⌃Space | 補全清單 |
| `definition` | ⌘B | 跳到定義 |
| `usages` | ⇧⌘B、⌥F7、⇧F12 | 找引用 |
| `back` / `forward` | ⌘[ / ⌘] | 跳轉歷史 |
| `comment` | ⌘/ | 切換行註解 |
| `duplicate` | ⌘D | 複製行 |
| `deleteLine` | ⌘⌫ | 刪除行 |
| `moveUp` / `moveDown` | ⌥⇧↑ / ⌥⇧↓ | 上下移行 |
| `prevTab` / `nextTab` | ⇧⌘[ / ⇧⌘] | 切換分頁 |
| `tree` | ⌘1 | 開關專案樹 |
| `copyPath` | ⇧⌘C | 複製 `相對路徑:行號` |
| `files` / `symbols` / `text` / `recent` | 無（走全域鍵） | 開搜尋彈窗 |
| `escape` | Esc（`on_key_down`） | 先關專案樹右鍵選單（只關選單，焦點不動），再關指令列或結果面板，關指令列或結果面板時焦點回編輯器 |

### 點擊跳轉（⌘ 點擊、⇧⌘ 點擊）

編輯元件不回報滑鼠點在哪個字上，但點擊會移動游標，而外層 `div#aidea-editor` 的事件處理執行時元件已經改完選取了。所以做法是：按下時記錄，放開時用游標位置呼叫現有的 `definition` 或 `usages`。

- `this.press`：按下時記的 `{ state, mods, clicks, pos, before, down }`。它不是工作區欄位。三個作廢條件：放開時 `press.state` 不是目前分頁的編輯元件；在編輯區外按下任何滑鼠鍵（`on_mouse_down_out`）；`switchTo`。不作廢的話，在編輯區按下、拖到外面才放開留下的記錄，會跟之後不相干的一次放開配成對。
- `clickTarget`（`click.js`）決定要不要觸發：要按著 ⌘、不能有 ⌥ 或 ⌃、`click_count` 是 1、按下與放開的距離不超過 `DRAG_PX`、按下與放開的選取範圍相同。只比選取範圍不夠，因為拖捲軸或在行尾空白拖曳不會改選取。雙擊的第一下會照單擊觸發；擋第二下是因為第一下可能已經跳走，第二下會落在新位置上。
- ⇧ 點擊會把選取從原本的游標延伸到點擊處，`selected_range()` 不說哪一端是點擊處，所以要事先記下原本的游標：`tab.before`。不用 `tab.at`，它最多落後一個 `tick`，而且還負責判斷要不要更新麵包屑。
- `tab.before` 的更新時機：滑鼠在編輯區上移動而且沒按著按鍵、修飾鍵改變、放開事件處理結尾、`tick`（這四個經過 `noteBefore`，`tab.land` 存在時不寫入，免得記到跳轉的輔助行），以及 `settle` 選完最後一個位置之後。
- ⇧⌘ 按下時就用 `pressCollapse` 算出點擊的那一端並把選取收成游標，`press.down` 記的是收完之後的範圍；放開時 `clickTarget` 看到的是空的選取，直接用它的位置。等放開才收的話，按住滑鼠多久反白就留多久。分不出端點時不收，放開時 `clickTarget` 也會回傳 null。
- 游標落在一行最前面時不觸發（`atLineStart`）。按著 ⌘ 點行號，元件會把游標放到該行最前面，緊貼著第一個字；這和點在那個字第一個字母的左半邊分不出來，所以兩者一起放掉。
- 實測得到的元件行為：點摺疊箭頭會把游標移到該行最後面；捲軸的按下事件不會傳到外層，只有放開會，所以沒有記錄可配對。
- 觸發前先用 `L.wordAt` 確認位置上有識別字，沒有就靜靜不做事。`L.wordAt` 會把緊貼游標左邊的識別字算進來，這是刻意保留的（點在最後一個字母的右半邊游標就落在那裡），代價是行尾空白的誤觸發（`docs/spec.md` 已知問題）。
- `clickUp` 呼叫 `definition`、`usages` 之後要自己 `cx.notify()`；這兩個函式不要求重畫，鍵盤指令是靠 `on_action` 代勞。

### 尋找與符合處面板

`find.js` 的函式：`findMatches`（找位移）、`matchRows`（把一段符合處轉成面板的列，行號一趟算完）、`displayWidth`（欄寬，全形算 2）、`windowStart`（600 列的範圍起點）、`stepIndex`（下一個索引）、`keepsQuery`（再按 ⌘F 時要不要保留搜尋字）。常數 `MATCH_LIMIT`、`PANEL_ROWS`、`BEFORE_WIDTH`、`HIT_WIDTH`、`ROW_WIDTH`。

- 符合處面板與引用面板共用同一個位置，用 `panel.kind === "matches"` 區分，`renderPanel` 各有畫法。`panel.items` 只有畫出來的最多 600 列；`panel.start` 是第一列在全部符合處裡的索引。選取、點擊都用 `panel.start + i`，捲動用 `scroll_to_item(panel.at - panel.start)`。
- 符合處面板只由 `syncMatchPanel()` 建立，而它只在 `findUpdate`、`findStep`、`pickMatch` 的結尾被呼叫。關閉的地方另外還有 `setBar`（離開尋找列）、`findSync`（沒有分頁了）、Esc 與面板的 `×`。`findUpdate` 沒有會跳過它的提早返回。它不呼叫 `showPanel`，所以不搶搜尋列的焦點。
- 設定 `this.bar` 一律經過 `setBar()`（`listPick` 清掉清單列除外），由它在離開尋找列時關掉符合處面板。`closeMatchPanel()` 只關 `kind === "matches"` 的面板。
- `bar.state` 是這次計算所對的編輯元件。`bar` 屬於工作區而不是分頁，所以 `render` 開頭的 `findSync()` 比對它與目前分頁的編輯元件，不同就重算；這一處涵蓋切分頁、開檔、前進後退、關分頁，以及檔案從「還在讀」變成「讀完」。
- `bar.text` 是這次計算所對的內容。編輯元件的 `change` 處理只在內容不等於它時重算。`replaceOne` 是先改內容再自己重算；`change` 若晚一步才觸發，這個比對讓它不會在 `jumpOffset` 把游標暫放在別行的時候去覆寫 `bar.origin`。
- `findSync` 取游標位置時用 `landingStart(tab.land, 游標)`：換檔常伴隨一次跳轉，這時游標還停在 `jumpOffset` 的輔助行上，要用排隊中的最後一個位置才是使用者會落在的地方。
- `showPanel`（引用、定義候選）會先關掉尋找列。不關的話，下一次重算會用符合處清單蓋掉剛要來的清單，而且尋找列開著時清單收不到上下鍵。
- 不分大小寫時用 `foldCase`：整段轉小寫後長度不變就直接用；長度變了（檔案裡有 `İ` 這類字元）就逐字元轉，轉完長度不是 1 的保留原字元，位移才不會偏。
- `findStep` 先比對游標（`landingStart`）與 `bar.matches[bar.at]`，不同就用 `firstFrom` 重新定出 `bar.at` 並標成 `unvisited`，所以步進永遠從游標現在的位置開始。
- `bar.unvisited`：重算但沒有選取時為真，表示 `bar.at` 指的符合處還沒走到；`stepIndex` 這時往後走會停在原地。
- 焦點等落地完成才給：`handFocus(tab)` 先把焦點放到根元素並設 `tab.focusOnLand`；`settle()` 選完最後一個位置後，根元素仍有焦點（`this.handle.is_focused()`）才呼叫 `focusEditor()`。`jumpOffset` 開頭會清掉這個記號，所以 `handFocus` 要在 `jumpOffset` 之後呼叫。
- 搜尋輸入框 `this.inputs.find` 整個編輯器只有一個，停靠面板的所有工作區共用。`switchTo` 換工作區後把它設回該工作區的 `bar.query`；輸入框的 `change` 處理在內容等於 `bar.query` 時不做事，避免這次設定移動游標。取代輸入框沒有這樣處理。

**改快捷鍵要同時改兩處**：`editor.js` 的 `KEYS` 陣列，以及 `keys.json` 的 `mod:aidea` 區段。空白頁的提示文字在 `HINTS`。

### 跳到定義（`definition`）

1. `L.wordAt` 取游標下的識別字與它前面的 `->`、`::`、`.` 擁有者。
2. 若是 `$變數`（`$this` 除外）：用 `L.enclosingFunction` 以大括號計數找出所在函式，`L.occurrences` 找出現處。第一個出現處視為定義；游標已在定義上則改列出引用。
3. 否則查 `codegraph query <name> --json`，只留名稱完全相同的。沒有索引或查不到時，退回 `L.grepDeclarations`（用 `rg` 找 `function|class|const ... name`、指定給名稱的函式，以及沒有關鍵字的類別方法：以名稱開頭、參數列後面接 `{` 的行）。比對用的樣式由 `decl.js` 的 `declarationPattern` 產生，測試在 `tests/decl.test.mjs`。
4. 縮小範圍：擁有者是 `$this` / `self` / `static` 則只留同檔；擁有者是類別名則留 qualifiedName 含該名的；前面有 `new` 則只留 class。
5. 剩一個直接跳，多個列在結果面板。

### 找引用（`usages`）

- `$變數`：函式內的出現處。
- 其他：`codegraph callers <name> --json` 的 `edges`（有精確行列）加上 `rg -w <name>` 的全文結果，以 `檔案:行` 去重，索引結果排前面。

### 補全（`complete`）

候選為本檔中長度 3 以上的識別字（依出現次數排序），再非同步併入 `codegraph query <前綴>` 的符號名。選定後以 `set_selected_range` 選取前綴再 `replace`。

### 檔案與磁碟

- 讀檔：`readTextFile`，上限 1 MiB；含 `\0` 視為二進位不開。
- 縮排偵測：行首有 tab 用 hard tab；有 2 空白縮排且沒有 4 空白縮排則用 2；其餘用 4。
- 存檔：`writeTextFile(path, text, tab.disk)`，磁碟內容與 `disk` 不符會被拒絕並顯示衝突橫幅。
- 每 2 秒輪詢作用中分頁：磁碟有變且無未存修改則自動重載並保留游標；有未存修改則顯示衝突，可選「載入磁碟版本」或「用我的覆寫」。
- 每 400ms 輪詢游標位置以更新行列號與麵包屑，並執行 `claim()`。

### 窗格登記

mod 無法得知自己的窗格 id，所以：

- shared `aidea.panes`：`{ <root>: <pane id> }`。`claim()` 清掉已不存在的窗格，並把尚未被登記的 aidea 窗格登記給自己的 root。
- shared `aidea.open`：開檔請求 `{ root, file, line, column, n, at, target, from? }`（`from` 只有停靠面板用，見 1.5）。`L.openFile` 寫入後，若該 root 有存活的窗格就 `tab.select` 加 `pane.focus`，否則 `tab.new`。編輯窗格在 `render` 時看到 `n` 沒處理過、`root` 相符、且未超過 20 秒就開檔。
- shared `aidea.recent`：`{ <root>: [絕對路徑...] }`，最多 40 筆。

同一個 root 有多個 aidea 窗格時，最新開的那個接手登記（`this.mine` 記住自己認領的窗格），所以檔案會開在最新的窗格；它關掉後，仍存活的舊窗格會在下一次 `claim()` 重新登記。

已知弱點：背景建立但從未顯示過的分頁不會登記（mod 在第一次顯示時才 `init`）。

### diff 分頁

agita 要看某個提交的某個檔案時，編輯器開一個 diff 分頁（`difftab.js` 的 `openDiffTab`）。分頁物件是 `{ path: null, state: null, diff, dirty: false, ... }`，`diff` 存 `root`、`hash`、`path`（repo 內的相對路徑）、`file`（工作目錄裡的絕對路徑）、讀到的列、`canOpen`，以及這個分頁自己的兩個捲動 handle（`VirtualListScrollHandle` 給縱向的虛擬清單、`ScrollHandle` 給橫向捲動），關分頁或工作區被丟掉時 `releaseDiff` 釋放。同一個 `hash` 加 `path` 只開一個。

它沒有 `state`，所以編輯器裡以 `tab.state` 把關的地方都自然跳過它：存檔、尋找取代、跳到行、結構、補全、定義、引用、行操作、`tick` 的游標、`pollDisk`、點擊跳轉（編輯器元素根本不畫）、`here()`／`record()`（不進歷史）。另外明確排除的地方：

- `persist`：只存沒有 `diff` 的分頁，`active` 換算成在檔案分頁裡的位置（作用中的是 diff 分頁時存 0）。
- 分頁列：標題用 `diffTitle`；同名時的上一層資料夾取 `diff.file`。
- 麵包屑列：diff 分頁不畫（標題列已經有完整路徑）。
- `copyPath`：沒有 `path` 就不做事。
- `treemenu.js`：搬移時跳過沒有 `path` 的分頁；刪除時以空字串代替，`removedBy` 對空字串一律是假，所以 diff 分頁不會被關掉也不會被標成已刪除（`tests/tree.test.mjs` 有一條測這個前提）。
- 狀態列不顯示存檔狀態與語言；`open` 不會因為 diff 分頁而找錯分頁（比對的是 `path`）。

`Open File` 直接呼叫 `view.open(diff.file)`，在同一個工作區開一般分頁；能不能按是讀 diff 時以 `test -f` 判斷一次的結果，不能按時用 tooltip 說明檔案不在工作目錄。

`Open Repository Version` 用同一個 `openDiffTab`，帶 `mode: "file"`：分頁的 `tab.diff.mode` 是 `"diff"` 或 `"file"`，去重的鍵是雜湊、路徑、mode 三者。`file` 模式用 `git show <雜湊>:<路徑>`（`git.js` 的 `fileAtArgs`、`fileRows`），git 回報該提交裡沒有這個檔案（`absentAt`）時改讀 `<雜湊>^`，`diff.shown` 記下實際顯示的版本。判斷靠 git 的訊息文字，所以這裡的讀取也用 `env LC_ALL=C`。兩種模式共用同一個繪製函式，`file` 模式只畫新行號一欄、不畫 `+`/`-` 欄。增刪底色的透明度是 `TINT`（`55`）：內建 `changes` mod 用的 `18` 實測太淡。

### 窗格標題

Herdr 的窗格標題取 `pane.name`，沒有名字時取 `pane.title`；mod 窗格的 `title` 是 mod 資料夾名稱。資料夾叫 `aidea`，所以編輯窗格一出現標題就是 `aidea`，編輯器不需要也不會替窗格命名（`pane.rename`）。要換顯示的名稱就得改資料夾名稱，連帶所有識別碼都要跟著改。

從別處開檔時新開分頁的名稱（`aidea · <資料夾>`）是 `lib.js` 傳給 `tab.new` 的 `name`，那是分頁名稱，與窗格標題無關。

## 4. 搜尋彈窗（search.js）

四個模式，Tab 與 Shift-Tab 切換：

| 模式 | 資料來源 | 備註 |
| --- | --- | --- |
| `files` | `rg --files --hidden -g '!.git'`，失敗退回 `git ls-files` | 結果快取 30 秒；`L.fuzzy` 子序列比對，檔名命中優先 |
| `symbols` | `codegraph query`，無索引退回 `rg` | 至少 2 個字元 |
| `text` | `rg ... \| head -n 400` | Aa／W／.* 三個開關；預設不分大小寫、固定字串 |
| `recent` | shared `aidea.recent` | |

- 根目錄：`props().root`；沒給就看焦點窗格，若是 aidea 窗格用它登記的 root，否則用 `cwd` 的 git toplevel。
- 輸入防抖：檔案與最近 30ms，符號與全文 170ms；以 `this.seq` 丟棄過期結果。
- 清單是手動虛擬化：列高 24px，只畫可見範圍，`this.top` 為第一列索引。
- 下方預覽：選中結果所在檔案的 9 行，檔案內容快取最多 40 個。
- Enter 或點擊：關閉彈窗後呼叫 `L.openFile`。

`rg` 輸出一定要接 `head`，否則搜常見字會吐出整個專案。

## 5. 連結處理（link.js 與 mod.json）

`mod.json` 的 `link_handlers` 用副檔名正則宣告能處理的檔案。`handleLink` 只處理本機、路徑可解析的檔案，root 取該檔所在目錄的 git toplevel，然後 `L.openFile`；其餘回傳 `"pass"`。

Herdr 會在第一次看到時把 `aidea` 加進個人 layout 的 `link_handlers`，而且只會加進當時顯示的個人 layout。內建的 `main` layout 不會有。

## 6. keys.json

要改的是本 repo 根目錄的 `keys.json`（只含編輯器的鍵），再用 `scripts/install.sh` 合併進 Herdr 的 `keys.json`。

- `global`：`cmd-shift-e` → `pane.split { direction: "right", mod: "aidea" }`（在目前窗格右邊開編輯器，root 取該窗格 `cwd` 的 git toplevel）、`cmd-shift-o` → `mod.open:aidea-files`、`cmd-o` → `mod.open:aidea-symbols`、`cmd-shift-f` → `mod.open:aidea-text`、`cmd-e` → `mod.open:aidea-recent`、`cmd-alt-e` → `layout.toggle:aidea-panel`（顯示或隱藏停靠面板）、`cmd-alt-g` → `layout.toggle:aidea-git-panel`（顯示或隱藏 agita）。分頁列的兩顆按鈕在 layout 沒有面板節點時不呼叫指令；按鍵沒有這層檢查，會照樣執行並由 Herdr 回報找不到節點。
- `mod:aidea`：24 個鍵對應 `aidea.<指令>`，目的是蓋過全域的 `cmd-w`（關 Herdr 分頁）、`cmd-d`、`cmd-b`、`cmd-[`、`cmd-]`、`cmd-1`、`cmd-/`。

安裝腳本不寫死區段名稱：repo 的 `keys.json` 裡除了 `global` 以外的每個區段都整段比對、整段寫入，安裝紀錄（`.install-state/<hash>/keys.json`）記下 `global` 與所有這些區段。紀錄裡有、repo 已經沒有的區段會從 Herdr 的 `keys.json` 移除（Herdr 那邊改過就回報 drift，結束碼 2）。

mod 資料夾也一樣跟著安裝紀錄走：`files.sha256` 裡出現過、repo 已經沒有任何追蹤檔案的 `mods/<名稱>/` 是移除的候選。候選從紀錄來而不是從「這次刪了哪些檔案」來，所以上次安裝刪完檔案就中斷，重跑仍然找得到。判斷在印清單之前做（`--dry-run` 才看得到 `rmdir`）；資料夾裡扣掉要刪的檔案後只剩 Herdr 寫入的 `gpui-kit.d.ts`、`jsconfig.json` 與 `.DS_Store` 才移除，而且只刪這三個檔名再 `rmdir`，不遞迴刪除。改識別碼（例如 2026-12 從 `ide` 改成 `aidea`）就是靠這兩件事清掉舊的區段與資料夾。

**尚未驗證**：`mod:aidea` 區段與 key context 綁定在真實按鍵下是否如預期蓋過全域鍵。建立時無法送按鍵，只驗證了指令本身。

## 7. Herdr 編輯器元件的限制

`EditorState` 只提供：`value` / `set_value`、`selected_range` / `set_selected_range`（UTF-16 位移）、`replace`、`on("change" | ...)`、`set_tab_size`、`set_soft_wrap`、`focus` / `blur`、`release`，以及建立時的 `language`、`syntax` 配色、行號、摺疊。

沒有游標螢幕座標、文字裝飾、滑鼠點擊位置、行號欄標記。因此做不到：

- 跟著游標的補全選單
- 錯誤波浪線
- 行內參數名提示
- 多游標的程式控制

實作時踩到的行為：

- `set_selected_range` 會把目標捲進可視範圍，但只捲到剛好看得見（貼在邊緣）。`jumpOffset` 先選目標下方 12 行，再隔 35ms 選上方 6 行，最後選目標，讓目標落在畫面內側。後兩步由 `settle()` 在 `render` 時排程。
- 對 `InputState` 呼叫 `set_value` 不一定觸發 `change` 事件，所以 `findStep` 會比對 `bar.query` 與輸入框內容，不同就重算。
- `overflow_y_scrollbar` 的清單需要明確高度，用 `max_h` 會塌成零高。
- 可捲動的區域沒有接 `ScrollHandle`（`track_scroll`）時，捲動位置跟著畫面元素存在主機那邊；元素只要有一段時間沒被畫出來（切到別的分頁、面板收起），位置就丟了，回來時從頂端開始。要保留位置就接一個自己持有的 `ScrollHandle`。專案樹的放在工作區的 `tree.scroll`，在 `newWorkspace` 建立，所以停靠面板裡每個專案各記各的。`ScrollHandle.new()` 不能在 `render` 裡呼叫，主機會直接報錯；要在 `init` 或事件處理器裡建立。
- `overflow_*_scrollbar` 和 `absolute()` 不能設在同一個元素：主機會把可捲動的元素包進一層照版面排列的容器，定位就失效，元素被排進一般的版面並把畫面撐開。要浮動又要捲動，就把可捲動的元素放進一個帶 `absolute()` 的普通 `div` 裡。
- `render` 執行期間不能呼叫 `set_selected_range`，Herdr 會拒絕並顯示「This view could not be re-rendered」。開檔請求是在 `render` 裡偵測到的，所以實際的開檔（對已載入的分頁會立刻移動選取）要丟到 `cx.spawn` 的工作裡做。`findSync` 留在 `render` 裡是因為它只讀不寫編輯元件。
- 程式呼叫 `EditorState.set_value` 是否觸發 `change` 沒有確認過，所以 dirty 用「目前內容是否等於 `disk`」判斷，不依賴旗標。
- QuickJS 是否支援 `findLast` 不確定，檔案內自備 `findLast` / `findLastIndex`。

## 8. 外部相依

| 程式 | 用途 | 缺少時 |
| --- | --- | --- |
| `rg` | 檔案清單、全文搜尋、無索引時找定義 | 檔案清單退回 `git ls-files`，全文搜尋無結果 |
| `codegraph` 加專案內 `.codegraph/` | 符號搜尋、定義、呼叫者 | 退回 `rg` 文字比對，引用只剩全文結果 |
| `git` | 找專案根目錄；agita 的讀取與操作（見 12） | 用目錄本身當根；agita 顯示 git 的錯誤訊息 |
| `ls` | 專案樹 | 專案樹為空；已經讀過的資料夾在 `ls` 逾時或執行失敗時保留原本的清單（見 1.8） |
| Herdr 的 `watchFolder` | 專案樹自動更新（見 1.8） | 監看不啟動，專案樹靠回到視窗與展開時的重讀更新 |
| `perl`、`mkdir`、`cp`、`rm`、`rmdir`、`sh` | 右鍵選單的建立、搬移、複製（見 1.7） | 對應的選單動作回報失敗，其餘功能不受影響 |
| `/usr/bin/trash`（macOS 15 起內建） | 右鍵選單的 Delete…（見 1.7 的「刪除」） | 回報 `Failed: …`，不刪除，不退回成 `rm` |

不連網路。寫入的檔案有使用者存檔的那個檔、右鍵選單建立／搬移／複製的檔案與資料夾、丟進垃圾桶的檔案與資料夾，以及 Herdr 的 shared 狀態與 localStorage。

## 9. 測試方法

改完先跑 `scripts/install.sh`，Herdr 載入的是安裝後的那一份。

無法送按鍵，用指令與截圖：

```sh
# 在某個終端窗格旁開一個測試窗格
herdr-app do pane.split '{"direction":"right","pane":"<pane id>","mod":"aidea","props":{"root":"/path/to/project"}}'

# 觸發指令
herdr-app do aidea.structure
herdr-app do aidea.usages

# 截圖與錯誤
herdr-app shot /path/to/out.png
herdr-app status          # 看 errors
herdr-app check ~/.config/herdr-app/mods/aidea

# 測完把焦點還回去並關掉測試窗格
herdr-app do pane.focus '{"terminal":"<terminal>"}'
herdr-app do pane.close '{"pane":"<測試窗格 id>"}'
```

需要指定游標位置、輸入框內容或開檔時，開發期間在 `command()` 暫時加一個 `debug` 指令，讀專案根目錄下的 JSON 檔來操作（`open`、`find` 定位游標、`input` 設輸入框、`search` 開彈窗、`request` 走 `L.openFile`）。做完要刪掉該指令與 JSON 檔。

存檔類測試用專案外的暫存檔，不要動到 repo。

## 10. 已驗證與未驗證

建立時以指令加截圖驗證過：開檔與 PHP 上色、麵包屑與行列號、跳到定義（含依類別名消歧）、找引用（索引呼叫點加全文）、區域變數引用、檔案結構、補全、尋找與計數、複製行／註解／移行、存檔、外部修改自動重載、專案樹、搜尋彈窗四個模式的結果與預覽、`L.openFile` 開到既有窗格、`aidea-files` 轉開彈窗。

未驗證：所有真實按鍵、滑鼠點擊、cmd-click 連結、取代與全部取代、衝突橫幅的兩個按鈕、淺色主題配色。

## 11. 之後可能想調的地方

| 想改什麼 | 改哪裡 |
| --- | --- |
| 快捷鍵 | `editor.js` 的 `KEYS` 加根目錄 `keys.json` 的 `mod:aidea`；搜尋鍵在根目錄 `keys.json` 的 `global` |
| 配色 | `lib.js` 的 `syntaxColors`（深色為 Darcula）；清單的種類顏色在 `KIND_COLOR`（`editor.js` 與 `search.js` 各一份） |
| 副檔名對應語言 | `lib.js` 的 `LANG` |
| 註解符號 | `lib.js` 的 `HASH_COMMENT`、`DASH_COMMENT`、`commentPrefix` |
| 大綱規則（新語言） | `lib.js` 的 `OUTLINE` |
| cmd-click 處理哪些檔案 | `mod.json` 的 `link_handlers` 正則 |
| 搜尋結果上限 | `search.js` 的 `query()`：檔案 300、符號 80、全文 400 |
| 彈窗大小 | `openOverlay` 的 `width: 860, height: 0.74`，共 5 處（`editor.js` 一處、四個 `aidea-*` 各一處） |
| 面板與專案樹尺寸 | `editor.js` 的 `renderPanel`（230）與 `render` 內的專案樹（230） |
| 右鍵選單的項目與文字 | `tree.js` 的 `LABELS` 與 `menuItems` |
| 右鍵選單的尺寸 | `tree.js` 開頭的 `MENU_WIDTH`、`ITEM_HEIGHT`、`SEPARATOR_HEIGHT`、`MENU_PADDING` |
| 專案樹更新的等待與上限 | `tree.js` 的 `REFRESH_DELAY`（500）與 `REFRESH_DELAY_MAX`（2000） |
| 輪詢頻率 | `editor.js` `init` 的兩個 `cx.timer.every` |
| agita 的輪詢與分批載入的間隔 | `gitview.js` `init` 的兩個 `cx.timer.every`（3000 與 250） |
| 提交清單每批的筆數、離尾端多近就載入 | `git.js` 的 `PAGE`（200）與 `NEAR_END`（50） |
| diff 的行數與單行長度上限 | `git.js` 的 `DIFF_MAX_LINES`（1500）與 `DIFF_MAX_LINE_LENGTH`（4000） |
| 會改動 repo 的指令的逾時 | `gitactions.js` 的 `OP_TIMEOUT`（60 秒）與 `FETCH_TIMEOUT`（120 秒） |
| agita 的右鍵選單項目與文字 | `gitactions.js` 的 `menuItems`；選單尺寸是同檔開頭的 `MENU_WIDTH`、`ITEM_HEIGHT`、`MENU_PADDING` |
| agita 的欄寬、列高 | `gitview.js` 的 `DEFAULT_COLS`（240、360）、`ROW`（22）與 `renderBody` 的 `size_range` |
| 底部面板的初始高度與位置 | `setup.js` 的 `gitPanel()` 與 `belowWork()`；`RECIPE.md` 的節點要同步 |

## 12. agita（底部 git 面板，2026-12-04 新增）

底部 git 視窗：分支樹、提交清單、提交詳情與 diff；切分支、checkout 提交、新分支、fetch、Smart Checkout，以及 cherry-pick、revert、merge 與它們的衝突處理（12.13 至 12.17）。行為見 `docs/spec.md` 的 GP 章。change 的設計在 `openspec/changes/git-log-panel/design.md`，這一節記的是實作與取捨。

### 12.1 原則：以 JetBrains 為準

行為、用詞、預設值能對齊 JetBrains 的 Git 視窗就對齊，之後幾批也適用；拿不準時先查 JetBrains 怎麼做，不自己發明。已經對齊的：切分支與建分支都從右鍵選單、選單用詞（`Checkout`、`New Branch from '<name>'…`、`Checkout Revision`）、新分支建立後切過去、fetch 固定帶 `--prune`、切遠端分支時把落後的同名本地分支更新到遠端的位置、分支樹分成 `HEAD`／`Local`／`Remote`、提交的檔案 diff 開在編輯區（原本試過整個詳情欄換成 diff，太窄）。

刻意沒對齊的（design D0）：

| JetBrains | 這裡 | 原因 |
| --- | --- | --- |
| 被未提交修改擋住時有 Smart Checkout、Force Checkout、Don't Checkout，在對話框 | 三個都有，顯示在面板的訊息區，`Force Checkout` 排在最後；`Force Checkout` 會先留備份（12.28、12.29） | 訊息區放得下 git 列出的完整檔案清單，只有一排按鈕；面板沒有 Local History 可以救回丟掉的修改 |
| Smart Checkout 是 stash、切換、unstash | `git switch --merge` 帶著修改切換，另留備份 | 結果相同；不必從使用者共用的 stash 清單移除東西（12.9） |
| 還原修改時衝突，開合併對話框 | 列出衝突的檔案，提供 `Keep Changes` 與 `Roll Back`，衝突在編輯器裡改 | 沒有三欄式合併工具 |
| 同名本地分支有自己的提交時問 Drop Local Commits 或 Rebase onto Remote | 同樣詢問，在面板的訊息區（12.28、12.31） | 與 Smart Checkout 的詢問同一個位置 |
| 新分支對話框有 Checkout branch 與 Overwrite existing branch | 一律建立後切過去，不覆蓋 | 輸入只有一列名稱 |
| 分支樹有最愛、線圖、篩選 | 沒有 | 之後的批次 |

### 12.2 檔案與角色

- `git.js`：沒有任何 import。每個 `*Args()` 回傳 `git` 後面的參數陣列；`parseRefs`、`parseLog`、`parseShow`、`parseNumstat` 解析輸出；`buildTree`／`flattenTree` 把分支攤平成列；`diffRows`、`fileDiffRows`、`diffFailure`、`diffTitle`（diff 分頁用）、`formatDate`、`nextPage`；`checkoutPlan`、`detachPlan`、`newBranchPlan` 產生計畫；`blockedBy`、`indexOnly`、`headState` 是 Smart Checkout 的判斷；`treeRowText`、`commitLabels` 是分支樹與提交清單每列顯示的文字（畫面與 git-script 共用）；`applyArgs`、`mergeArgs`、`blockedFiles`、`parseUnmerged`、`progressArgs`、`progressState`、`resolvable`、`hasConflictMarkers`、`backupRef`、`backupInfo`、`commitMenuState`、`mergeMenuState` 是 cherry-pick、revert、merge 的判斷（12.13 至 12.16）；`parseScript`、`pickLabel`、`pickCommit`、`scriptSnapshot` 是 git-script 的部分（12.12）。
- `gitflow.js`：只匯入 `git.js`。流程 `runPlan`、`smartCheckout`、`keepChanges`、`rollBack`，加上 12.13 的 `applyChange`、`applyWithChangesSaved`、`restoreChanges`、`finishRestore`、`keepSide`、`continueOp`、`endOp`、`readBackupRefs`、`settleApplying`、`stashBackup`，執行 git 的函式由呼叫者傳入。design D1 原本把它們寫在 `git.js`，實作時拆出來，讓 `git.js` 維持「沒有任何 import」。
- `gitactions.js`：右鍵選單（`menuItems`、`renderGitMenu`）、新分支輸入列、訊息區（`renderNotice`）、`checkout`／`smart`／`keep`／`roll`／`fetchAll` 這些把流程的結果翻成訊息的函式，以及把 `exec` 包成執行函式的 `gitRunner`。cherry-pick、revert、merge 的選單項目（`commitMenuState`、`mergeMenuState` 的結果）、流程按鈕（`applyFlow` 等，12.13）、進行中提示列（`progressPanel`、`renderProgress`）、`loadState`、祖先查詢也在這裡（12.15）。匯入 Herdr，不能單元測。
- `gitview.js`：`GitView`，畫面、每個 repo 的狀態、重新整理、輪詢、分批載入；點檔案時用 `lib.js` 的 `openDiff` 請編輯器開 diff 分頁，自己不畫 diff。匯入 `lib.js`（`gitRoot`、`openDiff`、`basename`）與 `dock.js`（`panelState`、`nextContext`、`touch`、`pickEviction`）。
- `gitpush.js`、`pushview.js`：推送（12.26、12.27）。`git.js` 另外多了 `parseUpstream`、`fetchBranchArgs`、`fetchIntoArgs`、`mergeOidArgs`、`rebaseArgs`、`changedFilesArgs`、`gitPathArgs`、`rebaseProgress`、`rebaseTitle`、`syncMenuState`、`pullLabel`、`menuWidth`、`pushTarget`、`trackingQueryArgs`、`pushUrlArgs`、`aheadBehindArgs`、`pushLogArgs`、`pushArgs`、`parsePush`、`pushState`、`setUpstreamSteps`；`gitflow.js` 多了 `readUpstream`、`fetchBranch`、`updateOther`、`inRebase`，`cleanStart` 等函式多收 `isDir`（12.22、12.23）。
- `main.js`：`p.role === "git"` 時用 `GitView`；`p.view === "push"` 時用 `PushView`。`mod.json` 的 `palette` 多一條 `agita: Toggle Git Panel`（`words` 含 `agita`；原本叫 `aidea: Toggle Git Panel`），根目錄 `keys.json` 的 `global` 多 `cmd-alt-g`。
- `setup.js`：多一個節點 `gitPanel()` 與 `belowWork()` 找位置；`planSetup` 的 `added`、`missing` 各多 `git` 欄位（見 1.6）。
- `merge3.js`、`mergeview.js`：合併視窗（12.18 至 12.21）；`git.js`、`gitflow.js` 也多了讀取三個版本與寫回的部分。
- `resetview.js`：`Git Reset` 視窗（12.31），匯入 Herdr，沒有單元測試。`git.js` 另外多了 `resetArgs`、`dropArgs`、`rebaseOntoArgs`、`forcePlan`、`dropLocalPlan`、`protectedIn`、`clip`、`foldPath`、`pathClashes`、`outputMayBeCut`、`discardedRef`、`discardedInfo`、`classifyBackups`、`backupsBlocked`、`backupsFingerprint`、`pickAutoRestore`、`discardedPanel`、`noticeDisabled`；`gitflow.js` 多了 `freshStart`、`readBackupRefs`、`readDiscarded`、`reconcileDuplicates`、`untrackedInTheWay`、`settleDiscard`、`resetTo`、`forceCheckout`、`restoreDiscarded`、`deleteDiscarded`、`refsUnchanged`、`dropChecks`、`undoDrop`（12.29、12.30）。
- `messageview.js`：提交訊息視窗（12.35），匯入 Herdr，沒有單元測試。`git.js` 為多選與改寫提交多了 `pickClick`、`pickRetain`、`pickedOf`、`selectionShape`、`parseParents`、`selectionMenuState`、`parseCommitObject`、`rewriteBlock`、`cleanMessage`、`squashMessage`、`rewriteMap`、`parseGitVersion`、`versionAtLeast`、`utf8Length`、`MESSAGE_LIMIT`、`DROP_EDITOR`、`dropNoticeLines`、`messageSweep`、`clearIfSame`、`orphanAnswer`、`withoutAction`、`repoKeep`，`dropArgs` 改回 `{ args, env }`，`commitMenuState` 多收 `many`、多回 `reword`；`gitflow.js` 多了 `editChecks`、`rewordCommit`、`squashCommits`、`undoRewrite`，`dropChecks` 改成呼叫 `editChecks`，`undoDrop` 多收 `base`（12.32 至 12.36）。
- `renameview.js`：改名視窗（12.41），匯入 Herdr，沒有單元測試。`git.js` 為分支的刪除與改名多了 `branchMenuState`、`cleanBranchTyping`、`cleanBranchName`、`validBranchName`、`renameError`、`caseTwin`、`targetClash`、`sourceClash`、`parseBranchList`、`parseWorktreeHeads`、`parseConfigValues`、`baseLabel`、`unmergedLines`、`deletedNotice`、`deleteFailure`、`restoreFailure`、`renameFailure`、`BUSY_STATUS`、`deletingStatus`、`renamingStatus`、`restoringStatus`、`renamedStatus`、`restoredStatus`，git-script 多一種步驟 `rename`，`scriptSnapshot` 的 `question` 在 `deleteBranch` 時多 `lines`；`gitflow.js` 多了 `readBranches`、`readWorktreeHeads`、`deleteBranch`、`forceDeleteBranch`、`restoreBranch`、`renameBranch`；`confirmview.js` 多了 `lines` 與 `window` 兩個 props；`main.js` 多了 `close()`（12.37 至 12.41）。

### 12.3 讀取指令

讀取都加 `--no-optional-locks`（不跟使用者在終端機裡的 git 搶鎖），`timeout` 10 秒，用 `gitview.js` 的 `read()` 執行：失敗或逾時回 `{ code: -1, … }`，不丟例外。

| 用途 | 指令（`git.js` 的函式） |
| --- | --- |
| 分支與標籤 | `for-each-ref --format=<refname, objectname, *objectname, upstream:short, upstream:track, HEAD> refs/heads refs/remotes refs/tags`（`refsArgs`） |
| 遠端名稱 | `remote`（`remotesArgs`） |
| 目前位置 | `symbolic-ref -q --short HEAD` 與 `rev-parse -q --verify HEAD`（`headArgs`，兩個指令一組，`headState` 判斷三種狀態：分支、分離 HEAD、`unborn`） |
| 提交清單 | `log --format=%H%x00%P%x00%an%x00%at%x00%s%x1e -n 200 --skip=<n> <ref> --`（`logArgs`；`<ref>` 是完整的 ref 名稱、`HEAD` 或雜湊） |
| 提交詳情 | `show -s --format=… <hash>`（`showArgs`） |
| 提交改的檔案 | `show --format= --numstat -z --no-renames --diff-merges=first-parent <hash>`（`filesArgs`） |
| 某個檔案的 diff | `show --format= --no-ext-diff --no-textconv --no-color --diff-merges=first-parent <hash> -- <path>`（`fileDiffArgs`） |
| 本地比遠端多幾個提交 | `rev-list --count <遠端>..<本地>`（`aheadArgs`，只有切同名遠端分支、兩邊雜湊不同時才問） |

- 欄位用 NUL、紀錄用 `%x1e` 分隔，訊息裡的任何字元都不會破壞解析。`%P`（父提交）畫面上還用不到，先存著給之後的線圖。
- 附註標籤的 `objectname` 是 tag 物件自己的雜湊，所以多取 `*objectname`，有值就用它。
- `--diff-merges=first-parent` 需要 git 2.31 以上（本機 2.50.1）；舊版會在詳情欄與 diff 分頁顯示 git 的錯誤。
- ref 的寫法：`git switch` 後面的分支名稱用短名稱（它拒絕完整的 `refs/heads/…`）；其餘位置一律完整的 ref 名稱或雜湊，分支與標籤同名時才沒有歧義。
- 切遠端分支而本地沒有同名分支時用 `switch -c <名稱> --track refs/remotes/<遠端>/<名稱>`，不用 `switch --track <遠端>/<名稱>`：遠端名稱含 `/` 時 git 只去掉第一個 `/` 之前的部分，會建出名稱錯誤的分支。

### 12.4 重新整理與輪詢

- `GitView.init()` 開頭 `if (checking()) return;`：`herdr-app check` 會真的執行 `init()`。
- 兩個計時器：250ms 的 `tick`（跟隨專案、分批載入、從隱藏回到顯示時重新整理）與 3 秒的 `poll`。畫面隱藏時計時器仍然在跑，所以每個計時器的開頭都先看面板是不是顯示中。`shown()` 是 `panelState(layout(), "aidea-git-panel") === "shown"`；`visible()` 另外要求 `window().active !== false`。`tick` 只看 `shown()`：視窗在背景時打開面板（例如從命令列切換）也要載入一次，否則會停在空白。`poll` 與 `finish()` 之後的重新整理看 `visible()`，視窗在背景時不重複執行 git。視窗回到前景時 `tick` 看到 `resumed` 會重新整理一次。
- 所在專案：`follow()` 用 `dock.js` 的 `nextContext` 決定情境，再用 `L.gitRoot` 找 repo；規則與右側面板相同（見 1.5）。`gitRoot` 回傳 `null` 顯示 `Not a git repository`。
- 重新整理（`refresh`）：同時讀 refs、remotes、symbolic-ref、rev-parse，每次帶遞增的 `repo.seq`，結果回來時序號已經不同就丟掉。觸發的時機：面板從隱藏變顯示、視窗回到前景、換專案、自己的操作結束（`finish()`，不帶 `force`：提交清單只在位置變了時重載，Fetch 或切換失敗之後捲動位置不跳；只在 `visible()` 時重新整理，隱藏或視窗在背景時不執行 git，等下一次從隱藏變顯示或視窗回到前景時 `tick` 的 `resumed` 那次重新整理）、`⟳` 按鈕。
- 滑過的底色：`hover()` 只在有 `id()` 的元件上生效，沒有 id 時不丟錯也不上色（2026-12-11 實機遇到）。虛擬清單的列可以帶 id；分支樹、提交清單、檔案清單的列各用 `aidea-git-tree-<key>`、`aidea-git-log-<雜湊>`、`aidea-git-file-<路徑>`。選取的列不加 `hover`，否則滑過時選取色會被蓋掉。
- 輪詢（`poll`）：顯示中、有載入過（或上一次讀取失敗、`repo.error` 有值）、沒有操作在跑、上一次輪詢已經回來時，讀 `for-each-ref` 與 `rev-parse HEAD`；讀完再看一次 `visible()`（讀取期間面板可能被隱藏），與 `repo.fingerprint` 不同或 `repo.error` 有值才呼叫 `refresh`；`fingerprint` 也含 `loadState` 的結果文字（進行中的操作、衝突檔案、備份 ref），見 12.15。第一次讀 refs 就失敗時 `loaded` 一直是假，靠這條才會重試。在終端機裡切分支、提交之後面板靠它跟上。它只讀 ref、不走歷史；大 repo 的耗時還沒量過（design Risks：超過 200 毫秒就拉長間隔）。
- 提交清單只在顯示的對象或對象的位置變了時重載（`syncLog`）；`⟳` 用 `force`。
- 目前位置有三種：分支、分離 HEAD、`unborn`（剛 `git init`）。`unborn` 時不執行 `git log`，清單顯示 `No commits yet`。

### 12.5 狀態與保存

- 每個 repo 一份狀態（`newRepo()`）：選取的分支、收合的資料夾、搜尋字、refs 與樹、已載入的提交、選取的提交與詳情、選取的檔案（`repo.file`，只用來標出那一列）、訊息區、`smart`（等著 `Keep Changes`／`Roll Back` 的結果）、`progress`、`unmerged`、`backup`、`otherBackups`（12.15）、`ancestry`、`ancestryPending`（祖先查詢）、兩個捲動 handle。捲動 handle（`VirtualListScrollHandle`）沒有「設定位置」的方法，不能共用一個再設回去，所以每個 repo 各持有一個。
- 最多保留 8 個 repo（`dock.js` 的 `touch`、`pickEviction`），超過時丟掉最久沒用的並呼叫兩個 handle 的 `release()`；有操作在跑或有 `smart` 在等的 repo 不丟。被丟掉的 repo 若還有非同步的結果回來，用 `repo.released` 擋掉，避免碰已經釋放的 handle。
- 記憶體：上面全部。`localStorage`（Herdr 重開後還在）：`aidea.git.cols`（左右兩欄的寬度，`[左, 右]`）、`aidea.git:<根目錄>`（`{ selected, collapsed }`）。選取的提交、選取的檔案、捲動位置不存。
- 欄寬：`h_resizable("aidea-git-cols")` 的 `on_resize` 回報三個數字，只存第一個與第三個，中間欄一律填滿。縮放比例不是 1 時回報的單位沒有確認過。
- 選取的分支已經不存在時（`refresh` 裡檢查）退回 `HEAD` 並存回去。

### 12.6 分批載入

虛擬清單沒有捲動事件，列產生函式在排版階段執行、不能要求重畫。所以 `renderLog` 的列產生函式只把這次畫到的範圍寫進 `repo.lastVisibleEnd`（一個普通欄位），由 250ms 的 `tick` 呼叫 `pageCheck`，拿 `{ loaded, visibleEnd, done, loading }` 問 `G.nextPage`：還沒到底、沒有在載入、而且 `visibleEnd >= loaded - 50` 才載入下一批（`--skip=<已載入的筆數>`）。回來的筆數少於 200 就是到底。換對象時 `lastVisibleEnd` 歸零並捲回最上面。

### 12.7 執行函式的約定（`gitview.js`／`gitactions.js` 與 `gitflow.js` 之間）

`gitflow.js` 不知道 Herdr，它收一個 `run`：

```
run(args, opts?) => Promise<{ code, stdout, stderr }>
```

- `args` 是 `git` 後面的參數陣列。
- 永遠 resolve，不丟例外：啟動不了或逾時回 `{ code: -1, stdout: "", stderr: <說明> }`。
- 會改動 repo 的指令由呼叫端加上 `LC_ALL=C`：`gitactions.js` 的 `gitRunner(root, { env, timeout })` 把它包成 `exec("env", ["LC_ALL=C", ...env, ...(opts.env ?? []), "git", ...args], { cwd: root, timeout })`（`opts.env` 是單次呼叫另加的環境變數，`--continue` 用它帶 `GIT_EDITOR=true`），`timeout` 預設 60 秒，連遠端的指令用 `netRunner(root)`（120 秒並多帶 `GIT_TERMINAL_PROMPT=0`，見 12.22）。固定成英文是因為 `blockedBy` 要從訊息文字判斷失敗的原因；git 改了訊息文字時最壞的結果是不出現 `Smart Checkout`，退回只顯示訊息。測試（`tests/gitflow.test.mjs`）用 `child_process` 的 `env` 做同樣的事。
- 流程的回傳值是純資料（`outcome`、`head`、`failed: { command, result }`、`backup: { ref, hash, kept }`、`conflicts`、`indexOnly`、`storedAs`…），畫面層（`gitactions.js` 的 `smart`、`keep`、`roll`）再把它翻成訊息。畫面層不重新判斷 git 的狀態。
- 同一時間只跑一個會改動 repo 的操作：`view.busy` 是鎖；`repo.smart` 不是 `null`（等衝突的選擇）時也算鎖（`blocked()`），選單、`Fetch`、新分支的送出都擋掉。這比 design 寫的更嚴，原因是衝突的訊息必須留到 `Keep Changes` 或 `Roll Back` 為止。

### 12.8 切換計畫

`checkoutPlan(target, { refs, remotes, ahead })` 回傳 `{ steps, note }` 或 `{ disabled: true }`；`steps` 是 git 參數陣列的陣列：

- 本地分支：`[["switch", name]]`；目前分支 `disabled`。
- 遠端分支而本地沒有同名分支：`[["switch", "-c", name, "--track", <完整 ref>]]`。
- 遠端分支而本地有：兩邊雜湊相同 → `[["switch", name]]`；不同就需要 `ahead`（回傳 `{ needsAhead }` 請畫面先問 `rev-list --count`）：0 → `switch` 加 `merge --ff-only <完整 ref>`；大於 0 → 只 `switch`，`note` 寫幾個提交。
- 提交：`[["switch", "--detach", hash]]`；新分支：`[["switch", "-c", name, start]]`，空白名稱 `disabled`。

`runPlan` 依序執行，第一個失敗就停，回傳 `failedAt`、`switched`（第一步之後的失敗代表已經切過去了）與結束時重讀的位置。畫面層依 `failedAt === 0` 且 `blockedBy(stderr) === "tracked"` 決定是否提供 `Smart Checkout`；`blockedBy` 先判斷未追蹤（`untracked working tree files would be overwritten by checkout`），再判斷已追蹤（`Your local changes to the following files would be overwritten by checkout`），因為 git 兩種都有時兩段訊息都印。

### 12.9 Smart Checkout

**為什麼是 `git switch --merge` 加備份 ref，不是 stash／pop。** 前兩版設計是「stash、切換、還原、移除 stash」。審查指出同一類問題：stash 清單是使用者與其他程式共用的，而 git 只能用位置移除 stash，「找位置」與「移除」之間清單一變就會移除到別筆，事後補救也有補不回來的情況。只要還要從共用的清單移除東西，這個問題就消不掉。所以不碰清單：

- `git switch --merge` 對目前分支、工作目錄、目標分支做三方合併，一個指令完成。
- 備份用 `git stash create`：只產生提交物件，不改工作目錄、索引，也不進 stash 清單；再用 `refs/aidea/smart-checkout/<代號>` 指著它（這個命名空間沒有別人會動）。
- 移除備份用 `git update-ref -d <ref> <雜湊>`：只有 ref 仍然指著那個雜湊時才刪，以內容為準，不是以位置為準。

**步驟（`smartCheckout`）**，全程佔用 `view.busy`：

1. 記下出發點（`probeHead`）：分支名稱可以是空的（分離 HEAD），HEAD 的雜湊一定要有，沒有就 `aborted`。
2. `git stash create "aidea: Smart Checkout from <出發點> to <目標>"`：**先看結束碼再看輸出**（repo 原本就有未解的衝突時，它以結束碼 1 失敗但 stdout 仍有文字）；輸出是空的是 `nothing-to-carry`。
3. `git update-ref refs/aidea/smart-checkout/<代號> <雜湊>`，失敗就 `aborted`，repo 沒有變動。
4. `git diff --cached --quiet`：0 沒有已暫存的修改，1 有，其他數字是 git 本身出錯（走失敗處理）。有已暫存的修改時，先用 `diff --cached --name-only -z` 與 `diff --name-only -z` 算 `indexOnly`（見下），再 `git reset -q`（`git switch --merge` 遇到已暫存的修改會拒絕）。
5. 計畫的第一個指令在 `switch` 後面加 `--merge --no-overwrite-ignore`。失敗（結束碼不是 0）→ `not-switched`，見下面「步驟 5 失敗」。`--no-overwrite-ignore` 的原因：步驟 4 的 `reset -q` 會把已暫存的新檔案變成未追蹤；那個檔案若符合 `.gitignore`（用 `git add -f` 加入的），git 預設直接覆蓋被忽略的檔案而不拒絕，它的已暫存版本與工作目錄相同，`indexOnly` 是空的，備份會被移除，檔案就沒了。加了之後 git 拒絕（結束碼 128，檔案不動）。
6. `git diff --name-only --diff-filter=U -z` 看有沒有衝突：`switch --merge` 有衝突時結束碼仍是 0，所以一定要做這一步；用 `-z` 而不是解析輸出，因為衝突訊息的格式依種類不同，非 ASCII 的檔名在一般輸出裡會被跳脫。有衝突 → `conflicts`，不做第 7 步（索引有未合併的檔案時 `merge --ff-only` 一定失敗）。這個列出衝突的指令本身失敗時也走 `conflicts`：`conflicts` 是空的、`failed` 是那個指令與結果、備份保留；訊息區顯示 `Could not list the conflicting files:` 與指令的輸出，照樣提供 `Keep Changes` 與 `Roll Back`。
7. 執行計畫剩下的指令（目前只有 `merge --ff-only`）。失敗 → `switched-update-failed`，修改已經在第 5 步帶到新分支。
8. 處理備份：沒有 `indexOnly` 就移除 ref；有就用 `keepChanges` 另存進 stash 清單（`git stash store -m "aidea: before Smart Checkout to <目標>" <雜湊>`）再移除 ref。結果是 `done`（或第 7 步失敗時的 `switched-update-failed`）。

任何一步失敗都不重試。

**各種結局**（`outcome`）：

| outcome | 狀態 | 備份 |
| --- | --- | --- |
| `done` | 在目標，修改都在工作目錄 | 移除；有 `indexOnly` 時改存進 stash 清單，訊息寫存在哪一筆 |
| `switched-update-failed` | 在目標，修改已帶過來，快轉失敗 | 同 `done` |
| `conflicts` | 在目標，衝突的檔案有標記 | 保留，等 `Keep Changes` 或 `Roll Back` |
| `not-switched` | 步驟 5 失敗，HEAD 沒有離開出發點；工作目錄不一定沒變 | 依 `state` 分，見下面「步驟 5 失敗」；只有 `unchanged` 移除備份 |
| `nothing-to-carry` | 沒有東西可帶 | 沒有備份 |
| `aborted` | 步驟 1–4 失敗 | 能還原的還原，備份移除；失敗了就保留並寫出 ref |

**`indexOnly`（只存在索引裡的內容）。** 同一個檔案可以有 HEAD、已暫存、工作目錄三個版本。已暫存的版本若與工作目錄不同（`git add` 之後又改了，或 `git add` 新檔案之後把它刪掉），那個版本只存在索引裡；取消暫存會把它清掉，`git switch --merge` 帶走的是工作目錄的版本，這時再移除備份就沒有任何地方留著它了。`indexOnly(cachedNames, worktreeNames)` 回傳同時出現在「有已暫存修改的檔案」與「索引與工作目錄不同的檔案」兩個清單裡的路徑；有的時候，所有原本會移除備份的成功結局都改成另存進 stash 清單。「步驟 5 失敗」不受影響：那條路用 `read-tree` 把索引原樣還原，確認與備份相同才移除備份。不選擇「遇到這種情況就拒絕」：這是 `git add -p` 之後很常見的狀態。

**步驟 5 失敗**（`not-switched` 的 `state`）。`git switch --merge` 不是只在動手之前拒絕：它先把工作目錄改成目標的內容，再把修改合併回去，最後才移動 HEAD。在這段期間結束（逾時被終止、git 當掉、磁碟滿）時 HEAD 沒動，工作目錄卻已經是目標的內容，本地的修改只剩備份裡有。所以 HEAD 沒動不能當成「什麼都沒變」：

| `state` | 什麼時候 | 處理 |
| --- | --- | --- |
| `interrupted` | 步驟 5 的結果是 `code === -1`（啟動不了、逾時、被終止） | 什麼都不還原、不比對，保留備份 |
| `unverified` | 重讀的位置與出發點不同（`headMoved`，別人動了 HEAD）；或 `read-tree` 還原索引失敗（`restoreFailed`）；或比對本身失敗（`checkFailed`） | 保留備份 |
| `changed` | git 回報失敗，還原索引之後比對發現與備份不同 | 保留備份 |
| `unchanged` | git 回報失敗，還原索引之後比對相同 | 移除備份；移除失敗時保留並設 `cleanupFailed` |

比對（`sameAsBackup`）：用 `git stash create` 對目前的狀態另做一份快照，比較它與備份的工作目錄樹（`^{tree}`）與索引樹（`^2^{tree}`），兩者都相同才算相同；快照是空的（沒有任何修改了）算不同。快照與備份用同一個方法產生，相同表示工作目錄與索引擁有備份裡的一切。不用 `git diff --quiet <雜湊> --`：`git stash create` 會把「`git add` 之後又從工作目錄刪掉的新檔案」以已暫存的內容留在備份的工作目錄樹裡，這時 repo 明明與之前相同，`git diff` 卻回報不同（2.50.1 實測）。訊息區只有 `unchanged` 說「as before」；其餘都寫出備份的 ref、雜湊與 `git stash apply <雜湊>`。

**`Keep Changes`**（`keepChanges`）：`git stash store` 放進清單（只新增一筆）、用雜湊在 `git stash list --format=%H` 裡找出它是第幾筆（別的程式可能在這之間又 push 了一筆，所以不假設是 `stash@{0}`）、再移除 ref。`stash store` 失敗時保留 ref。

**`Roll Back`**（`rollBack`）：四個指令依序、全部成功才移除備份：`reset --hard`、`switch <出發的分支>`（分離 HEAD 用 `switch --detach <出發的雜湊>`）、`restore --source=<備份> --worktree -- .`、`read-tree <備份>^2`（備份提交的第二個父提交就是當時的索引）。任何一個失敗就停下，保留備份，訊息寫出 `Roll Back stopped at step n of 4` 與 ref。Smart Checkout 建立的分支（計畫第一個指令有 `-c`）不刪，成功的訊息寫出它的名稱（`createdBranch`）。

### 12.10 備份 ref 與取回

備份 ref 的命名空間是 `refs/aidea/smart-checkout/<代號>`（代號是時間加隨機字串，每次操作不同），指向一個 `git stash create` 產生的提交（第一個父提交是當時的 HEAD，第二個是當時的索引）。正常流程結束時會移除；Herdr 在中途被關掉、或清理失敗時會留下，不影響 repo 的運作，只是多一個 ref。訊息區在保留備份時會寫出 ref 名稱與雜湊。

`refs/aidea/apply/` 底下的備份（cherry-pick、revert、merge）見 12.14，列出與取回的方式相同。`Hard` 重設與 `Force Checkout` 丟掉的修改在 `refs/aidea/discarded/`，見 12.29。

列出與取回：

```sh
git for-each-ref refs/aidea                      # 列出所有留下來的備份
git stash apply <雜湊>                           # 把修改套回工作目錄
git update-ref -d refs/aidea/smart-checkout/<代號>   # 確定不需要之後移除
```

操作途中丟出例外、又沒有在等 `Keep Changes`／`Roll Back` 時，訊息區多一行 `If Smart Checkout made a backup, git for-each-ref refs/aidea/smart-checkout lists it.`，因為這時不知道備份有沒有留下。

`git stash apply <雜湊>` 可以直接用提交的雜湊，不需要它在 stash 清單裡。備份裡已暫存的狀態在第二個父提交（`<雜湊>^2`），`apply` 預設不還原索引；要連已暫存的狀態一起還原加 `--index`。

### 12.11 其他

- `Add to This Layout`：見 1.6；agita 面板放在「從顯示目前分頁的區塊往上找到的第一個 `column` 裡、包含該區塊的那個子節點」的正下方，右側面板先放、agita 面板後放並重新找定位點（右側面板可能把工作區包進了新的 `row`）。
- 右鍵選單：分支樹與提交清單的 `on_item_secondary_click` 只記下 `view.menuTarget`，根元素的 `on_mouse_down("right")` 才開選單（`openGitMenu`），因為列裡面的元素不能各自有 `on_click`／右鍵處理。選單自己畫，做法同 `treemenu.js`，位置換算用 `tree.js` 的 `menuPosition`。
- diff 開在編輯器的分頁裡（`difftab.js`），不在 agita。面板點檔案時呼叫 `L.openDiff(root, { hash, path, binary })`，寫 shared `aidea.diff`（`{ root, hash, path, binary, n, at, target }`）；它與 `openFile` 共用 `lib.js` 的 `request`，所以接手的編輯器、`layout.show`／`tab.select`／`tab.new` 的規則都相同。編輯器在 `render` 裡用同一個 `requestFor` 判斷，另用 `this.seenDiff` 記住處理過的 `n`（與開檔的 `this.seen` 分開，兩種要求不會互相吃掉）。
- diff 的畫法照 Herdr 內建 `changes` mod：`diffRows` 逐行轉成列（`@@`、`+`、`-` 各一種樣式，舊行號 `old` 與新行號 `new` 分開），用虛擬清單畫；mod 之間不能互相匯入，所以寫在 `git.js`。`diffRows` 對沒有 `@@` 的輸入回 `Binary file changed`，但 `fileDiffRows` 在呼叫它之前先擋掉沒有 `@@` 的輸出：檔案清單標了 `binary`（numstat 的 `-`）才顯示 `Binary file changed`，其他（空檔案、只改權限）顯示 `No text diff`。`exec` 被拒絕時由 `diffFailure` 判斷：訊息提到 `too large`、`exceed` 或 `MiB` 才當成超過 8 MiB 的上限（這個訊息的實際內容沒有確認過），其他照原文顯示。
- 沒有做的（design Non-Goals）：線圖、篩選、squash、暫存與提交、stash 管理、鍵盤上下鍵選取、遠端機器。reset、Force Checkout、pull、push 之後都做了（12.26、12.28 至 12.31），刪除與改名分支也做了（12.37 至 12.41）。
- 已驗證與未驗證：`git.js` 與 `gitflow.js` 有單元與流程測試；畫面都還沒有在實機上看過。右鍵選單與點擊無法用指令送出，原本要靠 Kay 手動操作（清單在 change 的 tasks.md 7.4）；現在可以用 `git-script`（12.12）走同樣的點擊路徑。

### 12.12 `git-script`：從腳本檔操作面板

`herdr-app do aidea.git-script` 送一個沒有參數的命令給每個顯示中的 aidea。編輯器不認得它（`command()` 的 `switch` 走到 `default`），agita（`GitView` 的 `nextCommand()` 迴圈）收到後，在面板顯示中而且有目前 repo 時執行一次。這個迴圈只認 `git-script` 與 `"focus"`（取焦點），其他命令（編輯器的也會送到這裡）一律不理。`herdr-app check` 時 `init()` 提早結束，迴圈不會啟動。

檔案（都在面板目前 repo 的根目錄底下）：

- 輸入 `<repo>/.git/aidea-script.json`，用 Herdr 的 `readTextFile` 讀。
- 輸出 `<repo>/.git/aidea-script.out.json`，用 `writeTextFile` 寫：先讀目前內容當 `expected`（沒有檔案時是 `null`，建立新檔）。寫入失敗（例如輸出超過 `readTextFile` 的 1 MiB 上限而讀不回來）時狀態列說明原因，刪掉輸出檔再跑一次即可。
- linked worktree 的 `.git` 是檔案，讀不到腳本，狀態列顯示 `git-script: no .git/aidea-script.json (…)`。

輸入的形狀是 `{ "steps": [ … ] }`。每一步只能有下表其中一種（`menu` 另帶 `item`），多出不認得的鍵就整份不執行：

| 步驟 | 等於 | 失敗的情況 |
| --- | --- | --- |
| `{ "select": "refs/heads/main" }`、`{ "select": "HEAD" }` | 點分支樹那一列（`clickTree`） | 那一列不在目前看得到的樹上（被收合、被搜尋濾掉；搜尋時沒有 `HEAD` 列） |
| `{ "commit": "abc1234" }`、`{ "commit": "abc1234", "with": "cmd" }` | 點提交清單那一列（`clickCommit`）；以開頭比對已載入的提交，4 到 40 個十六進位字元，不分大小寫。`with` 是 `cmd`、`shift` 或 `cmd-shift`，等於點的時候按住 cmd、shift 或兩者（`pickClick` 決定選取，見 12.32）；沒有 `with` 與以前相同 | 沒有相符或不只一個相符；`with` 不是這三種：腳本不執行 |
| `{ "file": "src/a.js" }` | 點提交詳情裡那個檔案（`clickFile`），會請編輯器開 diff 分頁 | 沒有選提交，或那個提交沒有這個檔案 |
| `{ "menu": "branch", "item": "Checkout" }`、`{ "menu": "commit", "item": "Checkout Revision" }` | 在目前選取的分支（必須是樹上看得到的列）或提交上按右鍵、選那一項（`menuItems` 與 `chooseMenuItem`） | 沒有選取、選取的是 `HEAD` 列、項目不存在或不能按 |
| `{ "name": "feature/x" }`、`{ "name": null }` | 在新分支輸入列填名稱按 Enter（`submitBranchName`）；`null` 是按 Esc（`closeBranchBar`） | 輸入列沒開；送出後輸入列還在（名稱是空的，或有操作擋住） |
| `{ "button": "Smart Checkout" }` | 按訊息區的按鈕（`noticeButtons`：`Smart Checkout`、`Don't Checkout`、`Force Checkout`、`Hard Reset`、`Don't Reset`、`Undo`、`Restore`、`Reopen Message…`、`Rebase onto Remote`、`Drop Local Commits`、`Cancel`、`Keep Changes`、`Roll Back`、關閉的 `✕`，也可寫 `Close`），或標題列的 `Fetch`、`⟳`（也可寫 `Refresh`） | 按鈕不存在或不能按 |
| `{ "conflict": "a.txt", "pick": "Accept Yours" }` | 按進行中提示（或放回衝突畫面）裡那個衝突檔案的按鈕（`conflictFiles` 的 `buttons`：`Open`、`Accept Yours`、`Accept Theirs`、`Keep My Changes`、`Keep Committed`）；`conflict` 是 repo 內的路徑 | 路徑不是目前的衝突檔案，或按鈕不存在或不能按 |
| `{ "reset": "soft" }`、`{ "reset": "mixed" }`、`{ "reset": "hard" }`、`{ "reset": "keep" }`、`{ "reset": null }` | 對前一步在提交選單選到 `Reset Current Branch to Here…` 的問題給答案：對選到的提交直接走重設（等同視窗選了那個模式再按 `Reset`），`null` 等同 `Cancel`（`gitactions.js` 的 `answerPending`，與視窗的答案走同一個函式） | 沒有等著回答的問題：`no Reset Current Branch to Here… is waiting for an answer`；值不是這五種：腳本不執行 |
| `{ "confirm": true }`、`{ "confirm": false }` | 回答 `Drop Commit`／`Drop Commits`、`Delete Backup`、`Editing Initial Commit` 或 `Branch Is Not Fully Merged` 的確認視窗（`true` 等同按 `Drop`／`Delete`／`Continue`，`false` 等同取消） | 沒有等著回答的問題：`no Drop Commit, Delete Backup, Editing Initial Commit or Branch Is Not Fully Merged is waiting for an answer`；值不是布林：腳本不執行 |
| `{ "rename": "<名稱>" }`、`{ "rename": "<名稱>", "unset": true }`、`{ "rename": null }` | 回答改名視窗（`Rename…`）：名稱先經 `cleanBranchName` 與 `renameError`（`old` 取自問題的 `request.name`，`locals`、`remotes` 取自問題，與視窗拿到的相同），沒有錯誤就以 `{ name, unset }` 交給 `answerPending`（`unset` 省略是 `false`），等同視窗按 `Rename`；`null` 等同 `Cancel`（清掉問題，不執行）。答案不經 shared，沒有 `token` 與 `at` | 沒有等著回答的改名問題（或問題在別的 repo）：`no Rename… is waiting for an answer`；名稱有錯誤：回報那句錯誤（例如 `Branch name x already exists`），問題留著；`rename` 不是字串也不是 `null`、`unset` 不是布林：腳本不執行 |
| `{ "message": "<文字>" }`、`{ "message": null }` | 回答提交訊息視窗（`Edit Commit Message…`、`Squash Commits…`，含 `Reopen Message…` 重新打開的）：文字等於視窗按 `OK` 時的內容，`null` 等於 `Cancel`（重新打開的會清掉草稿）。交給 `answerPending` 的一律是物件 `{ message }`，`Cancel` 是 `{ message: null }`，不是 `null`，否則 `gitscript.js` 的 `if (reply)` 不會呼叫它、草稿清不掉；沒有 `token` 與 `at`，所以不會清掉 shared 裡別人的答案（12.35） | 沒有等著回答的問題：`no Edit Commit Message… or Squash Commits… is waiting for an answer` |
| `{ "search": "fea" }` | 在分支搜尋框輸入（空字串是清掉） | 不會失敗 |

`item` 與 `button` 的比對：文字完全相同的優先，否則看開頭，只能有一個相符（`New Branch` 對到 `New Branch from 'main'…`；分支選單的 `Checkout` 對到 `Checkout`，提交選單的 `Checkout` 對到 `Checkout Revision`）。訊息區的按鈕先找，再找進行中提示的整體按鈕（`progressButtons`：`Continue`、`Skip`、`Abort`、`Done`、`Restore Changes`、`Move Backup to Stash List`、`Delete Backup`），最後找標題列的。`menu: "commit"` 在挑項目之前先等祖先查詢（12.15）：腳本不會右鍵，所以 `awaitAncestry` 自己呼叫 `queryAncestry`（已有答案或正在查就不重複），每 100ms 看一次結果，最多 30 秒，逾時回傳錯誤；`runStep` 因此是 async。目標是目前的選取（`pickedInOrder(repo)`，`hash` 是焦點），與在選取裡的列上按右鍵相同；多選時等 `ancestryOf(repo, hashes) !== undefined`（成功的答案與 `{ failed: true }` 都算回來了，不看 `.ancestor`，否則查詢失敗時會白等到逾時）。

腳本執行期間（`view.scripting`）點 `Reset Current Branch to Here…`、`Drop Commit(s)`、`Delete Backup`、`Edit Commit Message…`、`Squash Commits…`、`Rename…`，以及 `Delete` 遇到未合併的分支時，只記下問題（`view.pending`）、不開視窗，由下一步的 `reset`、`confirm`、`message` 或 `rename` 回答；問題記在哪個 repo 就只有那個 repo 能回答。

每一步都呼叫點擊時呼叫的同一個函式，`gitscript.js` 自己不執行 git、不讀寫 `.git/aidea-script*.json` 以外的檔案，所以只做得到選單與按鈕本來就做得到的事。原本寫在畫面裡的點擊處理改成具名函式，畫面與腳本共用：`gitview.js` 的 `clickCommit`、`clickFile`、`searchChanged`、`treeRows`、`headerButtons`、`headerText`、`statusText`，`gitactions.js` 的 `chooseMenuItem`、`noticeButtons`、`closeNotice`。

等待：每一步之後每 100ms 看一次，連續兩次看到「沒有操作在執行（`view.busy`）、沒有在讀提交訊息（`view.preparing === null`，`Edit Commit Message…`、`Squash Commits…`、`Reopen Message…` 開視窗之前的那一段讀取，讀完 `view.pending` 才出現）、最後一次 `refresh` 已讀完（`repo.refreshed === repo.seq`）、提交清單不在載入、提交詳情不在載入」才算完成。要連續兩次是因為很多點擊的工作在 `cx.spawn` 裡下一刻才開始，剛點完那一下看起來是閒著的。超過 30 秒記成逾時（算失敗）。開始前也照同樣的條件等一次；開始時有操作在執行就不跑，狀態列說明。一個腳本在跑的時候再收到 `git-script`（按鍵可能送兩次）不理會。

輸出的形狀：

```json
{
  "script": ".git/aidea-script.json",
  "ok": false,
  "before": { "…": "同 snapshot" },
  "steps": [
    { "step": { "select": "refs/heads/feature/x" }, "ok": true, "snapshot": { "…": "…" } },
    { "step": { "menu": "branch", "item": "Checkout" }, "ok": false, "error": "\"Checkout\" is disabled", "snapshot": { "…": "…" } },
    { "step": { "button": "Fetch" }, "ok": false, "skipped": true }
  ]
}
```

失敗的那一步之後的步驟都記成 `skipped`，不執行。`snapshot` 從 `render()` 畫的同一份狀態取（同樣的 `flattenTree`、`treeRowText`、`commitLabels`、標題與狀態列的文字）：

```json
{
  "visible": true,
  "head": { "kind": "branch", "branch": "main", "hash": "…40 碼…" },
  "selected": "refs/heads/feature/x",
  "commit": "…40 碼…",
  "picked": ["…40 碼…"],
  "question": null,
  "file": null,
  "header": "main",
  "status": "Checked out feature/x",
  "error": null,
  "notice": { "level": "error", "title": "Checkout blocked by local changes. On main.", "lines": ["$ git switch feature/x", "…"], "buttons": ["Smart Checkout", "Don't Checkout", "✕"] },
  "progress": null,
  "bar": null,
  "busy": null,
  "tree": [{ "label": "HEAD", "current": false }, { "label": "Local", "current": false }, { "label": "main", "current": true }],
  "commits": [{ "subject": "…", "labels": ["main", "origin/main"], "hash": "…40 碼…" }]
}
```

`progress` 是 `null` 表示沒有進行中的操作，否則是 `{ "kind": "cherry-pick", "target": "a1b2c3d", "conflicts": [{ "path": "a.txt", "stages": [1, 2, 3] }], "buttons": ["Continue", "Skip", "Abort"], "backup": { "phase": "saved", "ref": "refs/aidea/apply/saved/…" } }`（`files` 是每個衝突檔案的按鈕：`[{ "path": "a.txt", "buttons": [{ "label": "Merge…", "disabled": false }] }]`，用來檢查 `Merge…` 的停用，見 12.18；`kind` 是提示列的種類：`merge`、`cherry-pick`、`revert`、`rebase`，或只由備份推導出來的 `restore`（`restoring/`）、`applying`、`saved`，這三種的 `target` 是 `null`；`backup` 是 `null` 表示沒有備份；`buttons` 是提示列的整體按鈕，也是 `button` 步驟可以比對的，rebase 只在 `controls` 為真時有 `Continue`、`Skip`、`Abort`，否則是空的；rebase 的 `progress` 另有 `step`、`total`、`controls`，見 12.24）；`picked` 是選取的完整雜湊（`pickedOf(repo)`，依清單順序；`commit` 照舊是焦點）；`question` 在 `view.pending` 是這個 repo 的問題時是 `{ "kind": "reword" | "squash" | "rewordRoot" | "drop" | "reset" | "deleteBackup" | "rename" | "deleteBranch", "message": <提交訊息視窗的預設文字，其他是 null> }`，`deleteBranch` 另多 `"lines": [確認視窗列的行，`pending.lines`，沒有時 []]`（用來在實機確認未合併的清單），否則 `null`，用來在實機確認壓縮的預設訊息；`notice` 是目前顯示的那一則：`gitactions.js` 匯出 `shownNotice(repo)`（`repo.notice ?? draftNotice(repo)`），`gitscript.js` 把它傳給 `scriptSnapshot`，`renderNotice` 與 `noticeButtons` 也經過它，所以失敗訊息關掉之後快照看得到 `Commit message not applied` 那一列與它的按鈕（12.36）；`selected` 是 `null` 表示選的是 `HEAD` 列；`bar` 開著時是 `{ "from": "'main'" }`；`busy` 是執行中的操作的說明；`error` 是讀 ref 或提交清單的錯誤；`commits` 只取前 20 筆；`notice.level` 是 `info`、`error` 或 `conflict`。結束時狀態列顯示 `git-script: <通過數> of <步數> steps ok, wrote .git/aidea-script.out.json`。

`visible` 是 `false` 表示 Herdr 視窗在背景：操作結束時面板只在前景才重新整理（GP-08），所以之後的 `head`、`tree`、`commits` 可能還是舊的。從別的程式送命令時先讓 Herdr 在前景，或在操作後加一步 `{ "button": "Refresh" }`。

實機檢查的用法（在丟棄式的 repo 上）：

```sh
cat > /path/to/scratch-repo/.git/aidea-script.json <<'JSON'
{ "steps": [
  { "select": "refs/heads/feature" },
  { "menu": "branch", "item": "Checkout" },
  { "button": "Smart Checkout" }
] }
JSON
herdr-app do aidea.git-script      # 面板要顯示中，而且焦點終端機在這個 repo
cat /path/to/scratch-repo/.git/aidea-script.out.json
```

命令是非同步的：`herdr-app do` 送出就返回，輸出檔在全部步驟結束後才寫，要等狀態列出現 `git-script:` 或輸出檔更新。

### 12.13 cherry-pick、revert、merge 的流程（`applyChange` 等）

change `git-apply-changes` 的流程在 `gitflow.js`，跟 12.9 的 `smartCheckout` 同一個約定（12.7）：第一個參數是 `run`，永遠 resolve、不丟例外。回傳值都帶 `outcome`、`conflicts`（`parseUnmerged` 的形狀 `[{ path, stages }]`）、`backup`、`storedAs`、`failed: { command, result }` 與 `head`；`gitactions.js` 的 `applyFlow`、`continueFlow`、`endFlow`、`restoreFlow`、`doneFlow`、`stashFlow`、`acceptFlow` 把它們翻成訊息與提示列。

| 函式 | outcome |
| --- | --- |
| `applyChange(run, { op, args, label })` | `done`、`conflicts`、`already-applied`、`blocked`（帶 `kind`、`files`）、`failed` |
| `applyWithChangesSaved(run, { op, args, label, token })`（`Smart Merge`、`Stash Changes and Retry`） | `done-restored`、`restore-conflicts`、`waiting`（操作停在衝突，備份在 `saved/`）、`uncertain`、`saved`、`not-clean`、`failed`；`stash create` 沒有內容時直接改走 `applyChange`。操作做完之後放回的結果帶 `applied: true`，面板靠它分辨兩種 `not-clean`：沒帶的是 reset 之前就停下（見下面「起點乾淨」），帶的是放回時起點不乾淨 |
| `restoreChanges(run, backup)`（`Restore Changes`） | `done`、`restore-conflicts`、`saved`、`uncertain`、`not-clean`（起點不乾淨，ref 不動）、`wrong-phase`（備份不在 `saved/` 就什麼都不做） |
| `finishRestore(run, backup, entries)`（`Done`） | `done`、`refused`、`failed`、`wrong-phase`（不在 `restoring/` 就什麼都不做） |
| `keepSide(run, entry, side, mode)` | `{ ok, failed }` |
| `continueOp(run, op, { readFile })`、`endOp(run, op, "skip" \| "abort")` | `refused`、`empty`、`done`、`conflicts`、`failed` |
| `settleApplying(run, backup)`、`stashBackup(run, backup, op)`、`readBackupRefs(run)` | 見 12.14 |

- **`--continue`、`--skip`、`--abort` 要帶 `GIT_EDITOR=true`。** `run(args, { env: ["GIT_EDITOR=true"] })`：`opts.env` 是 `"NAME=value"` 字串的陣列，`gitRunner` 把它排在 `LC_ALL=C` 與建立時的 `env` 之後（12.7）。不帶的話 merge 的 `--continue` 會叫編輯器而卡住（實測）。`applyChange` 自動執行的 `--skip` 也一樣。測試的 `makeRun` 拿掉環境裡的 `GIT_EDITOR`，並把 `EDITOR`、`VISUAL` 設成 `false`，所以漏了 `env` 時是失敗而不是卡住。
- **merge 的對象用短名稱**（`mergeArgs(ref, { refs, current })`），理由與標籤同名時的 `-m` 格式見 design D1。
- **被擋住的判斷**：`blockedBy(stderr)` 回傳 `untracked`、`tracked` 或 `other`，只看訊息文字、不看結束碼（merge 依是否快轉是 1 或 2，cherry-pick 與 revert 是 128）。六種實測訊息：

  | 情況 | 訊息（`LC_ALL=C`） | 檔案清單 |
  | --- | --- | --- |
  | cherry-pick／revert，未暫存的修改 | `Your local changes to the following files would be overwritten by merge:` | 訊息裡，`\t` 縮排 |
  | cherry-pick／revert，有任何已暫存的修改 | `your local changes would be overwritten by cherry-pick.`（revert 換字），不列檔案 | `git diff --cached --name-only -z` |
  | cherry-pick／revert，未追蹤的檔案 | `The following untracked working tree files would be overwritten by merge:` | 只顯示訊息 |
  | merge，未暫存的修改 | 同第一列 | 訊息裡，`\t` 縮排 |
  | merge，有已暫存的修改 | 同第一列，後面接 `Merge with strategy ort failed.` | 訊息裡，兩個空白縮排 |
  | merge，未追蹤的檔案 | `The following untracked working tree files would be overwritten by merge:` | 只顯示訊息 |

  `blockedFiles(stderr)` 同時接受 `\t` 與兩個空白的縮排。未追蹤優先於已追蹤。
- **已經套用過**：cherry-pick 或 revert 一開始就停下、`ls-files -u` 是空的、`<OP>_HEAD` 存在、`git diff --cached --quiet` 為 0 時，自動 `--skip`，outcome 是 `already-applied`。
- **`Done` 之前要取消暫存的檔案。** 有衝突的 `git stash apply` 會把乾淨合併的檔案留在已暫存狀態（實測 git 2.50.1，見 12.17），design D3a 第 6 步只對衝突檔案 `git reset -q --`，這樣 `Done` 之後仍有已暫存的項目，不符合規格「`Done` 之後檔案是未暫存的修改」。實作：在保存規則之前，取「快照動過的路徑」（`git diff --name-only <快照>^ <快照>`）與「已暫存但不是新增的路徑」（`git diff --cached --name-only --diff-filter=a`）的交集，對它 `git reset -q --`；結果與沒有衝突的放回相同，新檔案維持已暫存。
- **起點乾淨（`cleanStart`）**：`git ls-files -u` 是空的，而且 `rev-parse -q --verify` 查 `MERGE_HEAD`、`CHERRY_PICK_HEAD`、`REVERT_HEAD` 都是結束碼 1。`restoreChanges` 在搬到 `applying/` 之前檢查：別的指令留下的未合併項目（例如終端機 `git stash pop` 衝突，沒有任何 `*_HEAD`）會讓 `stash apply` 失敗、`ls-files -u` 又不是空的，以前因此把 ref 搬到 `restoring/`，`Done` 再把它刪掉，而快照根本沒寫進工作目錄（審查者重現過）。不乾淨時回傳 `not-clean`，ref 留在 `saved/`；檢查本身失敗回傳 `saved` 帶 `failed`。`applyWithChangesSaved` 在 `git reset --hard` 之前做同一個檢查（reset 會清掉 `MERGE_HEAD` 等，等於默默結束那個操作）：不乾淨就刪掉剛建的 `saved/` ref（這時工作目錄還沒動過，快照的內容都還在工作目錄裡），刪不掉就留著並在 `backup`、`cleanupFailed` 回報。
- **git 先拒絕的放回**：`stash apply` 失敗而 `blockedBy(stderr)` 不是 `other`（`Your local changes … would be overwritten`）時，git 在寫入任何東西之前就停了，所以 ref 從 `applying/` 搬回 `saved/`，outcome `saved` 帶 git 的訊息；搬不回去才照原本的路走（未合併項目或 `settleApplying`）。
- **讀不到內容的衝突檔案**：`gitflow.js` 的 `checkEntry` 包在 `resolvable` 外面，同時有 stage 2 與 3 而內容是 `null`（讀取回傳 `null` 或丟例外）時回傳 `unreadable`，面板顯示 `could not be read: …`；其餘交給 `resolvable`。
- **保存規則（`settleBackup`）** 由放回成功（`restoreChanges`）與 `Done`（`finishRestore`）共用，做法同 design D3a 第 8 步。規則失敗時 outcome 仍是 `done`，`cleanupFailed` 不是 `null`，`backup.kept` 為真。

### 12.14 備份 ref 的三個階段

備份 ref 是 `refs/aidea/apply/<階段>/<操作>-<代號>`，`<階段>` 是 `saved`、`applying`、`restoring`，`<操作>` 是 `merge`、`cherry-pick`、`revert`，`<代號>` 同 12.10。指向的提交是 `git stash create` 的快照（第一個父提交是 HEAD，第二個是索引）。`backup` 的形狀是 `{ ref, hash, phase, op, token }`，經 `settleBackup` 之後多 `kept`。`git.js` 的 `backupRef(phase, op, token)` 與 `backupInfo(refname)` 組出與拆開名稱。

| 階段 | 意思 | 重啟之後顯示（`gitactions.js` 的 `progressPanel`） |
| --- | --- | --- |
| `saved/` | 修改收起來了，還沒有嘗試放回 | 有進行中的操作：進行中提示加一行備份說明；沒有：`Your changes from before <op> are saved in <ref>.` 與 `Restore Changes` |
| `applying/` | 已經嘗試放回，結果還沒確認 | 載入時 `settleLoaded` 呼叫 `settleApplying`：`git diff --quiet HEAD` 為 0 而且 `ls-files -u` 是空的就搬回 `saved/`（outcome `saved`）；否則留在 `applying/`（`uncertain`），只有 `Move Backup to Stash List`，沒有 `Restore Changes` 與 `Done` |
| `restoring/` | 起點乾淨、`git stash apply` 確定已寫入（有衝突） | 放回衝突畫面：`Your changes conflict with the result.`，每個 `ls-files -u` 的檔案有 `Open`、`Keep My Changes`、`Keep Committed`，整體 `Done`；沒有衝突檔案時只剩 `Done`；沒有 `Restore Changes` |

- **搬動規則**：`moveBackup` 一律先 `git update-ref <新> <快照>` 成功，才 `git update-ref -d <舊> <快照>`。刪舊 ref 失敗時不能直接撤回新 ref（刪除可能其實成功了、只是回報逾時），先 `git rev-parse -q --verify <舊>`：結束碼 1 且沒有輸出，舊 ref 已經不在，當成搬完；結束碼 0 且輸出等於快照雜湊，舊 ref 還在，撤回新 ref 並回報失敗；其他（檢查本身失敗，或舊 ref 指向別處）兩個 ref 都保留並回報失敗。重複的 ref 清得掉，弄丟的找不回來。
- **刪備份 ref 的只有五個地方，刪之前都確認修改已在工作目錄或 stash 清單**：`stash apply` 結束碼 0 之後的保存規則；`restoring/` 階段的 `Done`（只有起點乾淨的 `stash apply` 留下衝突才會進 `restoring/`，所以這時的衝突都是它寫入的）；`applyWithChangesSaved` 在 reset 之前發現起點不乾淨時刪掉剛建的 `saved/` ref（這時工作目錄還沒動過）；`stash store` 成功之後（`stashBackup`，`Move Backup to Stash List`）；`moveBackup` 加好新 ref 之後刪舊的。結果不明（結束碼 -1、沒有衝突也不是 git 先拒絕的失敗、`git diff --quiet HEAD` 本身失敗）一律留在 `applying/`。
- **階段檢查**：`restoreChanges` 只接受 `saved/`，`finishRestore` 只接受 `restoring/`，所以程式層面就擋住「`restoring/` 再套用一次」與「`applying/` 按 `Done`」。實測對還有衝突的索引再 `git stash apply` 會以 `needs merge` 失敗，衝突處理完之後再套用則會重複放回。
- **`readBackupRefs(run)`**：`git for-each-ref --sort=-committerdate --format=%(refname)%00%(objectname) refs/aidea/apply/`，最新的在前，成功回 `{ ok: true, items }`，失敗回 `{ ok: false, failed }`（不當成沒有備份）。committer date 只到秒，同一秒以內依 ref 名稱。面板只處理第一個，其餘存在 `repo.otherBackups`，列在 `Other backups`。
- **放回衝突的選邊（`keepSide`）**：不 `git add`。選 `Keep My Changes` 是 stage 3、`Keep Committed` 是 stage 2（`git stash apply` 的方向，與 12.17 的 merge 相反）：選的那一方有版本就 `git checkout --theirs|--ours -- <檔案>` 後 `git reset -q -- <檔案>`；那一方刪除了檔案就 `git rm -f -- <檔案>` 後 `git reset -q -- <檔案>`。`git restore --staged` 對刪除類衝突會以 `path is unmerged` 失敗，`git add` 則讓檔案變成已暫存。
- **取回**：見 `RECIPE.md` 的「備份取回」。`git stash apply <雜湊>` 可以直接用雜湊，不需要在 stash 清單裡。

### 12.15 進行中狀態的讀法

`gitactions.js` 的 `loadState(root)` 與 refs 的重新整理一起讀、也進輪詢（`gitview.js` 的 `refresh` 與 `poll` 都呼叫它）；它的結果文字進 `repo.fingerprint`，所以終端機裡開始或結束的 merge、cherry-pick、revert、備份 3 秒內面板會跟上。

| 用途 | 指令（`git.js` 的 `progressArgs()`） |
| --- | --- |
| 哪一種操作 | `rev-parse -q --verify MERGE_HEAD`、`CHERRY_PICK_HEAD`、`REVERT_HEAD`，各一個指令 |
| 衝突檔案與 stage | `ls-files -u -z`（`parseUnmerged`） |
| rebase | `rev-parse --git-path rebase-merge` 與 `rev-parse --git-path rebase-apply`，**分兩次**；再用 `exec("test", ["-d", 路徑], { cwd: root })` 確認目錄存在；`rebase-merge` 在時再讀它底下的七個檔案（`readRebase`，12.24），把結果傳給 `progressState` |
| merge 的對象 | `rev-parse --git-path MERGE_MSG` 取路徑再 `readTextFile`，取第一行第一組單引號裡的名稱；讀不到顯示 `MERGE_HEAD` 的短雜湊 |
| 備份 | `readBackupRefs`（12.14） |

- **rebase 要分兩次查**：一次給兩個 `--git-path` 時第二個被當成 revision，結束碼 128（實測）。沒有在 rebase 時 `--git-path` 也回傳路徑、結束碼 0，所以一定要 `test -d`，不能只看結束碼。`progressState` 先判斷 rebase：rebase 停在衝突時也會留下 `CHERRY_PICK_HEAD`，先判斷才不會把它當成 cherry-pick 而提供會弄亂 rebase 的按鈕。
- **提示列的產生**：`progressPanel(view, repo)` 是純資料（標題、行、按鈕），`renderProgress` 負責畫。標題是 `Merging <對象> into <目前分支>`、`Cherry-picking <短雜湊>`、`Reverting <短雜湊>`，後面接 ` · <n> conflicted file(s)` 或 ` · no conflicts left`；rebase 在 `controls` 為真時是 `Rebasing <分支> onto <對象> · <第幾個>/<共幾個>` 加同樣的後綴，否則是 `Rebase in progress · finish it in the terminal`（12.24）。優先順序見 12.14 的表（`restoring/`、`applying/` 先於其他）。提示列只由 `repo.backup`、`repo.progress`、`repo.unmerged` 推導，所以重啟或 repo 被釋放後重讀就回到原本的步驟。
- **進行中時的停用**：`inProgress(repo)` 為真（`repo.progress`，或備份在 `applying/`、`restoring/`）時，三個新選單項目與 `Checkout`、`Checkout Revision`、`New Branch from…`、`Update`、`Push…`、兩個 `Pull into` 都停用（`menuItems` 讀 `commitMenuState`／`mergeMenuState`／`syncMenuState`；rebase 進行中也算），`checkout()` 與 `submitBranchName()` 執行前再擋一次，訊息區的 `Smart Checkout`、`Smart Merge`、`Stash Changes and Retry` 也停用（`noticeButtons` 依按鈕 id `smart`、`retry`）；`smart()` 用 `locked(view, repo)`。停用項目的原因用 `.tooltip()` 顯示。
- **鎖**：會改 repo 的按鈕都走 `begin`／`guarded`／`finish`；`guarded` 在釋放鎖之前（面板可見時）先 `loadState` 一次。`settleLoaded(view, repo, state, cx)` 用 `view.busy` 當鎖，上鎖與在 `finally` 釋放時都 `cx.notify()`，按鈕才會在檢查期間顯示停用；搬回 `saved/` 時，若訊息區是同一個快照的 `uncertain` 訊息（notice 帶 `uncertainHash`）就清掉；`Open` 不改 repo，不經鎖。
- **祖先查詢（`queryAncestry`）**：右鍵提交時，`git merge-base --is-ancestor <提交雜湊> <HEAD 雜湊>`，結果存 `repo.ancestry["<HEAD 雜湊>:<提交雜湊>"]`，查詢中的鍵在 `repo.ancestryPending`；回來時只有 `view.menu` 還是當初那個物件才 `cx.notify()`。快取超過 500 筆就清空。結果非 0（含錯誤）一律記成「不是祖先」。HEAD 在選單開著時移動，這個選單的 `Cherry-Pick` 會停在「Checking…」直到重開。

### 12.16 衝突檔案與 `Continue`

- `resolvable(entry, content)`（`git.js`）決定 `Continue` 能不能替使用者 `git add`：同時有 stage 2 與 3、`content` 前 8000 位元組（`BINARY_SCAN_BYTES`）沒有 NUL、`hasConflictMarkers` 為假（`/^<<<<<<< .*$[\s\S]*?^=======\r?$[\s\S]*?^>>>>>>> /m`，只認成對的區塊）。回傳 `markers`、`binary`、`deleted` 或通過；面板對應成訊息文字（`still has conflict markers`、`is binary: …`、`was deleted on one side: …`；放回衝突的 `Done` 把 `Accept Yours`／`Accept Theirs` 換成 `Keep My Changes`／`Keep Committed`，另有 `finishRestore` 自己的 `conflicted`：呼叫端給的 `entries` 沒涵蓋到、仍在 `ls-files -u` 的檔案）。
- 為什麼二進位與刪除類不自動標記：這兩種工作目錄裡的檔案沒有任何標記，git 只是留下其中一方的版本，直接 `git add` 等於默默選了那一方（二進位檔雙方都改、直接 `Continue` 時對方的內容就沒了；審查者在暫存 repo 重現過）。
- `continueOp(run, op, { readFile, isDir })`：`isDir` 見 12.23；`readFile` 收的是相對於 repo 根目錄的路徑（`ls-files` 的輸出），回傳 `null` 或丟例外時，兩邊都有的檔案回報 `unreadable`（`checkEntry`，見 12.13），缺一邊的仍是 `deleted`；都仍然拒絕。順序：全部檢查通過才 `git add`；cherry-pick／revert 再看 `git diff --cached --quiet`，為 0 就不執行 `--continue`（實測會結束碼 1 而且狀態留著）而回傳 `empty`；否則 `GIT_EDITOR=true git <op> --continue`（rebase 不做 `empty` 的判斷，見 12.23）。sequencer 停在下一個提交時回傳 `conflicts`；rebase 停在沒有衝突檔案的中途回傳 `stopped`。
- `Skip` 對 cherry-pick、revert 與 rebase（`controls` 為真時）一律顯示（design D5 只說 `empty` 之後提供）；merge 沒有 `--skip`。
- 衝突檔案的 `Accept Yours`／`Accept Theirs`（`acceptFlow`）：`git checkout --ours|--theirs -- <檔案>` 後 `git add -- <檔案>`；該方缺這個檔案時 `git rm -- <檔案>`。rebase 時兩邊對調（12.25）。
- 有 `saved/` 備份而且 `Continue`、`Skip`、`Abort` 之後沒有其他進行中的操作時，自動 `restoreChanges`，結果依 12.13 的表翻成訊息，句首是完成句。

### 12.17 實測的 git 行為（git 2.50.1）

寫程式時依賴的行為，git 改了這些就要重測：

- **已經套用過的 cherry-pick**：結束碼 1、留下 `CHERRY_PICK_HEAD`、`ls-files -u` 是空的；`--skip` 之後 `CHERRY_PICK_HEAD` 消失。
- **`stash apply` 衝突的方向**：stage 2（`--ours`）是剛完成的結果（檔案標記 `Updated upstream`），stage 3（`--theirs`）是原本的修改（`Stashed changes`）。與 merge、cherry-pick、revert 的 `Accept Yours`（stage 2 是我方）名稱方向相反，所以放回時不叫 `Accept Yours`／`Accept Theirs`。
- **有衝突的 `git stash apply` 把乾淨合併的檔案留在已暫存**：

  ```
  # 乾淨的 git stash apply:   " M b.txt", " D d.txt", "A  n.txt"
  # 有衝突的 git stash apply: "UU a.txt", "M  b.txt", "D  d.txt", "A  n.txt"
  ```

  `Done` 要取消這些的暫存（12.13）。
- **`git restore --staged` 對刪除類衝突失敗**（結果刪除了檔案時 `path is unmerged`），所以放回衝突的選邊與 `Done` 一律用 `git reset -q --`；`git add` 會讓檔案變成已暫存。
- **`index.lock` 存在時 `stash apply`**：回報 `could not write index`、結束碼 1、工作目錄不變、沒有衝突檔案。
- **`--continue` 沒有 `GIT_EDITOR` 會叫編輯器**（merge 實測）。
- **`git cherry-pick --continue` 在解完之後沒有差異時**：結束碼 1，狀態留著；所以先用 `git diff --cached --quiet` 判斷。
- **`rev-parse --git-path`**：一次給兩個時第二個被當成 revision（結束碼 128）；沒有在 rebase 時也印出路徑、結束碼 0。
- **被擋住的訊息都在 stderr**，六種見 12.13。
- **merge 的預設訊息**：給完整 ref（`refs/heads/feat`）時變成 `Merge branch 'refs/heads/feat'`，給短名稱才是 `Merge branch 'feat'`。

### 12.18 合併視窗的結構

合併視窗是 agita 的 `Merge…` 打開的三方合併畫面。行為見 `docs/spec.md` 的 GP-84 至 GP-95 與 KI-38、KI-41 至 KI-49；change 的設計在 `openspec/changes/git-merge-window/design.md`（D0 至 D11），這幾節記的是實作與取捨。

| 檔案 | 角色 |
| --- | --- |
| `merge3.js` | 沒有任何 import。切區塊與狀態的純邏輯：`splitLines`、`parseHunks`、`mergeBlocks`；區塊狀態 `initialStates`、`applySide`、`ignoreSide`、`resetBlock`、`setEdited`、`handled`、`applyNonConflicting`、`touched`、`counts`；結果 `blockResult`、`resultText`、`eolOf`；編輯器與工作目錄的換行 `toEditor`、`fromEditor`、`worktreeForm`、`toWorktree`、`utf8Bytes`；畫面用的 `displayRows`、`listItems`、`editorLineCount`、`applyGlyph`、`countsText`、`unprocessedText`、`hitZone`；進度與草稿的儲存 `mergeKey`、`sameIdentity`、`saveRecord`、`dropRecord`、`usableProgress`（`RECORD_DAYS` 30、`RECORD_MAX` 20） |
| `git.js` | 新增（仍沒有 import）：`literal`、`unmergedPathArgs`、`resolveArgs`、`conflictIdentity`、`mergeAvailability`、`blobSizeArgs`、`blobArgs`、`filteredBlobArgs`、`blobDiffArgs`、`attrArgs`、`parseAttrs`；`parseUnmerged` 每筆多 `oids` 與 `modes`；`acceptSteps` 的路徑改經 `literal`；`scriptSnapshot` 的 `progress.files` |
| `gitflow.js` | 只匯入 `git.js`。`readMergeInput(run, { path, mode }, readFile)` 讀三個版本並做所有「能不能合併」的檢查；`applyMerged(run, { path, identity, mode }, write, chmod)` 把結果寫回並標成已解決。`finishRestore` 的兩個 `reset` 與 `continueOp` 的 `add` 的路徑也改經 `literal` |
| `mergeview.js` | `MergeView`：畫面、點擊換算、原地編輯、確認、進度與草稿的存取，把 `readMergeInput`、`applyMerged` 接到 Herdr 的 `exec`、`readTextFile`、`writeTextFile`、`shared`。匯入 Herdr，不能單元測 |
| `gitactions.js` | `conflictRows` 的 `Merge…` 按鈕、`openMergeWindow`、`button()` 的 `tooltip` 選項；`withText` 的比對內容含 `oids` 與 `modes`，否則衝突內容換了而路徑與 stage 相同時輪詢不會重畫 |
| `confirmview.js`、`main.js` | `ConfirmView` 多 `wrap` 選項（說明可以換行，預設關）；`main.js` 在 `p.view === "merge"` 時用 `MergeView` |

`gitflow.js` 的函式第一個參數是 `run(args, opts?)`，回傳 `{ code, stdout, stderr }`，不丟例外（結束碼 -1 是無法執行或逾時）；`mergeview.js` 用 `gitRunner(root)`，所以 git 指令都是 `env LC_ALL=C git …`、逾時 60 秒。視窗用 `openOverlay({ mod: "aidea", kind: "window", key: "aidea-merge", width: 0.9, height: 0.9, frame: "none", props })`，`props` 是 `{ view: "merge", root, path, mode, left, right }`；`key` 固定所以同時只有一個。用 `kind: "window"` 而不是 `dialog`，是因為 dialog 的 Esc 由 Herdr 直接關掉、mod 攔不到。

### 12.19 讀取、切區塊與簽出轉換

`readMergeInput` 的順序（每一步不通過就回 `unmergeable`、`resolved` 或 `failed`，不往下）：

1. `ls-files -u -z -- :(literal)<路徑>`，只取 `path` 完全相同的那一筆。三個 stage 不全在是 `resolved`；任何一個模式不是 `100644`、`100755` 是 `unmergeable`。三個雜湊加三個模式合起來是這個衝突的**身分**，照畫面的左右排（`accept` 是 `[共同祖先, stage 2, stage 3]`，`restore` 是 `[共同祖先, stage 3, stage 2]`），只差模式也算不同。
2. `cat-file -s` 各問一次大小，超過 1 MiB 不讀內容。
3. `cat-file blob` 讀內容：前 8000 個字元有 NUL、含 `U+FFFD`（`exec` 把非 UTF-8 轉成字串時已經失真）、超過 20000 行都不進合併畫面。
4. `readTextFile` 讀工作目錄的檔案，當寫入時的比對基準；不存在記成 `null`，丟例外（超過 1 MiB 或不是 UTF-8）就沒有基準，不能安全寫回。三份各 650 KiB 時，帶衝突標記的檔案可以到 1.3 MiB，所以這一步要單獨檢查。
5. 簽出轉換：`check-attr -z filter working-tree-encoding ident -- <路徑>` 三項都要是 `unspecified` 或 `unset`（一定要 `-z`：沒有的話非 ASCII 的檔名會被加引號跳脫、含 `: ` 的檔名會切錯欄）；三個 stage 各做一次 `cat-file --filters --path=<路徑> <雜湊>` 與原始內容比較，交給 `worktreeForm` 判斷是 `same`、`crlf` 或 `other`。`check-attr` 與 `cat-file --path=` 收的是字面路徑，**不能加 `:(literal)`**：加了會被當成檔名的一部分，`.gitattributes` 的規則全部對不上，檢查等於沒做。
6. 兩次 `git diff --no-color --no-ext-diff --no-textconv --text --no-indent-heuristic --inter-hunk-context=0 -U0 --diff-algorithm=histogram <共同祖先> <一邊>`。輸出有內容卻沒有任何行首 `@@ ` 時當成 `failed`；真正切區塊在視窗裡用 `parseHunks` 與 `mergeBlocks`。

**那幾個旗標各擋一個會被使用者設定影響的行為**（git 2.50.1 上三個都重現過）：`--inter-hunk-context=0` 擋 `diff.interHunkContext`（會把相隔幾行的修改併成一個範圍）；`--no-indent-heuristic` 擋預設開啟的 indent heuristic（會把修改範圍滑到別的位置，而 git 合併時不用它）；`--text` 擋 `.gitattributes` 的 `* binary`（文字檔只輸出 `Binary files … differ`）。`--no-ext-diff`、`--no-textconv` 擋外部 diff 與 textconv。`--diff-algorithm=histogram` 固定演算法，測試與 `git merge-file -p --diff-algorithm=histogram` 對照時用的也是它。

**切區塊（`mergeBlocks`）**：`parseHunks` 只讀行首是 `@@ ` 的行（內容行一定以空白、`+`、`-` 開頭），轉成半開、0 起算的範圍（`b` 或 `d` 省略時是 1，是 0 時為空區間、起點是該行之後）。兩邊的修改在共同祖先上的範圍重疊或相接（一個的結尾等於另一個的開頭，包含同一個位置的純新增）就併成一組，併到沒有可併的為止；相接要併，是因為 git 把相鄰行各改一邊判成衝突。區塊是 `{ kind, base: [s, e], left: [s, e], right: [s, e] }`，由兩邊各自的累計位移算出兩邊的範圍，不直接用 hunk 的 side 欄位。**不細分**：git 判成衝突之後還會把兩邊相同的行移到衝突外、把相隔很近的衝突併成一個，這裡都不做，因為細分之後共同祖先那一段要分給哪個小塊沒有唯一的答案，而中欄在還沒處理時要顯示共同祖先。這個差別只影響區塊邊界，不影響整個檔案的結果：「不衝突的全部套用、衝突全取左（右）」與 `git merge-file --ours`（`--theirs`）逐位元組相同。

**狀態與結果**：每個不是 `same` 的區塊有 `{ left, right, order, edited }`，`left`、`right` 是 `"none" | "applied" | "ignored"`，`order` 記套用的先後，`edited` 是編輯後的文字或 `null`。**有沒有編輯一律用 `edited !== null` 判斷**，空字串是合法的結果（這一塊什麼都不留）。這一塊的結果：`edited !== null` 用它；否則把 `applied` 的那幾邊照 `order` 串起來；都沒有就是共同祖先。`resultText` 串接時，除了整個檔案的最後一行，任何沒有結尾換行的行都補上這個檔案的換行（`eolOf`：依序在左、共同祖先、右找第一個有結尾換行的行；都沒有用 `\n`），其餘逐位元組不變。

### 12.20 寫入、身分與五種結果

三個入口（`Apply`、`Accept Left`、`Accept Right`）都走 `applyMerged`，差別只在交給 `write` 的內容是合併結果還是某一邊的完整內容。`Accept` 不用 `git checkout --ours|--theirs`：checkout 沒有「內容沒被改過才寫入」，檢查之後、寫檔之前在編輯器存的內容會被蓋掉。交給 `write` 的內容先經 `toWorktree`（`crlf` 形式把換行換成 `\r\n`，已經是 `\r\n` 的不重複加），1 MiB 的檢查在轉換之後、用 UTF-8 位元組數算。

`applyMerged` 的步驟與回傳（`{ outcome, written, failed }`）：

| 步驟 | 結果 |
| --- | --- |
| 重讀 `ls-files -u`；執行失敗 | `failed`，`written: false` |
| 身分與開啟時不同，或已經不在衝突 | `changed`，什麼都不寫 |
| `write()`（視窗傳入；內容是 `writeTextFile(<絕對路徑>, 結果, 基準)`）；丟例外 | `failed`，`written: false` |
| `write()` 回 `false`（磁碟內容與基準不同，`writeTextFile` 不寫） | `stale`，索引不動 |
| 再讀 `ls-files -u`；執行失敗 | `failed`，`written: true` |
| 身分與步驟一不同 | `superseded`，`written: true`，不 `chmod`、不碰索引 |
| 整檔選邊的 `chmod`（`chmod` 失敗或丟例外） | `failed`，`written: true`，`command` 是 `null` |
| `accept`：`git add -- :(literal)<路徑>`；`restore`：`git reset -q -- :(literal)<路徑>`；失敗 | `failed`，`written: true` |
| 成功 | `done`，`written: true` |

- `failed` 帶 `written`：只有檔案已經寫入時視窗才把基準改成剛寫入的內容，否則基準不變；`write` 丟例外或 `chmod` 失敗時沒有 git 指令可報，`failed.command` 是 `null`，視窗只顯示輸出。第二次的 `ls-files` 是為了抓到「寫檔的這段時間裡衝突被別處結束」，不能把它執行失敗當成已經不在衝突。
- 視窗的 `write` 先重讀磁碟比對基準，相同才 `writeTextFile`；被拒時再讀一次磁碟，不同就回 `false`（`stale`），相同才把例外丟出去（變成 `failed`）。`stale` 的確認同意之後，以新讀到的內容當基準，用當初算好的那份內容再寫，不從區塊狀態重算。
- 整檔選邊的 `chmod` 一律依所選那一邊的模式（`100755` 就 `+x`，`100644` 就 `-x`），不看兩邊是否相同，因為工作目錄的檔案可能被另外 `chmod`；`Apply` 不動權限（`writeTextFile` 取代 `0755` 的檔案之後權限仍是 `755`，見 12.21 的探針）。
- 路徑一律照字面：新增與改動的指令（`ls-files`、`add`、`reset`）用 `:(literal)`，`acceptSteps`、`finishRestore`、`continueOp` 也改了，因為 pathspec 預設是 glob，`git add -- 'a[1].txt'` 會把有修改的 `a1.txt` 一起加進索引。唯讀的既有指令（`fileDiffArgs`、`fileAtArgs` 等）還是 glob，不會改動 repo，這次不處理。
- **不上鎖**：視窗與面板各自獨立，面板的 `view.busy` 管不到視窗。design 審查時試過在 `shared` 放共用的忙碌標記，結論是站不住：畫面被關掉之後已經啟動的 `exec` 還會跑，期限怎麼算都有空檔；接進面板要動 `begin`／`finish` 與十幾個直接看 `view.busy` 的地方；`shared` 沒有「比對後才寫入」，取得標記本身就不是不可分割的。所以靠三道檢查（身分、內容沒被改過才寫入、寫完再確認身分）；面板的 `Abort`、`Skip`、選邊、`Continue`、編輯器存檔、`index.lock` 各格的結果在 design D10 的表裡，已知的不完美寫在 KI-47、KI-48。

### 12.21 畫面、點擊、進度與探針

- **列與點擊**：`displayRows(blocks, states, lines, { showBase })` 算出每一列各欄的內容、行號、底色種類與按鈕，畫面只負責畫；清單是 `v_virtual_list`，行高是字級的 1.8 倍，列高是逐項的陣列（平常每項一行，編輯中的項目見下一條）。**清單的列繪製函式裡不能註冊事件處理器，也不能建立狀態**（`gpui-kit.d.ts` 說呼叫會丟例外），清單只有 `on_item_click(key)`、不給滑鼠位置，所以欄邊的 `>>`、`×`、`<<`、`↺` 只是畫出來的字。位置固定：左欄文字｜左按鈕區（固定寬）｜中欄文字與 `↺`（固定寬）｜右按鈕區（固定寬）｜右欄文字，三個文字欄平分剩下的寬度。包住清單的外層 `div` 用 `on_mouse_down("left")` 記下 `{ x, width }` 並擋住事件（否則 Herdr 會把按下當成拖動視窗），`on_item_click` 取出後清掉，`hitZone(x, width, { gutter: 56, reset: 24 })` 換成區域。`x` 是 `local_position.x`、`width` 是 `bounds.width`，**都要除以 `settings().zoom`**，才跟版面裡寫的固定寬度同一個單位（`gitactions.js` 的右鍵選單同樣這樣做）；兩個值任何一個不存在就不記錄。目前區塊的記號用文字格左緣的 3 px 色條，不用 border：border 會改變 flex 項目的外框寬度，讓 `hitZone` 偏掉。
- **原地編輯**：點中欄有修改的區塊時，`listItems(rows, edit)`（純函式，`merge3.js`）把這一塊的連續列併成一個 `kind: "edit"` 的項目，其餘仍是一列一項；項目的行數是 `max(這一塊原本的列數, edit.editorLines)`，回傳的 `lines` 就是清單的逐項列高（乘以行高）。`editorLineCount(value)` 是 `value.split("\n").length`：編輯器在結尾換行之後多顯示一行，空內容算一行；`d1505e1` 之前多留了一行空白，現在以這個函式為準。編輯項目的左右欄仍畫這一塊原本的行，中間格換成 `EditorState` 的 `Editor`（建立方式照 `editor.js` 的 `open`，在事件處理器或 `cx.spawn` 裡建，不在 render 裡）。清單的 key 以 `e` 開頭的是編輯項目，其餘是 `r<列號>`。**編輯項目裡的點擊**：編輯器在清單的列裡，所以 `on_item_click` 對編輯器裡的點擊也會觸發；`clickEditItem` 只處理第一行的按鈕：`按下的 y + this.scroll.offset().y - itemTop < 行高` 為真才用 `hitZone` 換算，是按鈕就先 `cancelEdit` 再做動作，否則什麼都不做（編輯器自己處理游標）。這個 y 換算用的是按下的 y 加上清單的捲動位移，不依賴列的繪製函式（裡面不能註冊事件）。`change` 事件每次改變就寫草稿。結束編輯時比較 `fromEditor(編輯器內容, eolOf(lines))` 與 `draft.base`（開始編輯前這一塊的結果；從上次的草稿接著編輯時用草稿裡存的 `base`），相同就等同 `Cancel`。`Editing change <k> of <n>`、`Cancel`、`Done` 只在編輯時出現在標題列，下方沒有編輯區。⌘Enter 與 Esc 用 `cx.bind_keys` 綁在 `HerdrAideaMergeEdit > Input`（程式編輯元件自己在更深的 context 綁了這兩個鍵，晚一點在同一個 context 再綁一次才會排在前面），由包住編輯器的元件的 `on_action`（`aidea::mergeDone`、`aidea::mergeCancelEdit`）處理，Enter 是換行。已知限制：編輯器自己畫行號，從 1 開始，不是檔案裡的行號。
- **欄邊的符號**：`applyGlyph(block, state, side)`：衝突區塊、這一邊還沒決定而另一邊已套用時是 `↘`（左）或 `↙`（右），表示它接在已套用的內容之後，其餘是 `>>`、`<<`。`countsText`、`unprocessedText` 做標題列的計數與 `Apply` 確認的說明，數量是 1 時用單數。`Apply`、`Accept Left`、`Accept Right` 進入時若 `busy` 為真就忽略，避免寫入進行中被再按一次；`Accept` 的確認標題是 `Replace your choices with the left side?`（右邊是 `… the right side?`），說明 `<路徑>: the whole file becomes the left side and is marked resolved.`。
- **確認**：用既有的 `ConfirmView`，開 `kind: "dialog"` 帶 `aidea.confirm` 的 token（照 `treemenu.js`，用 `tree.js` 的 `answersDelete` 判斷，20 秒期限）；視窗在 `render` 裡收到答案，用 `cx.spawn` 加 `sleep(1)` 後執行。`wrap` 為真時說明不加 `truncate().whitespace_nowrap()`，呼叫端把高度開到 200。
- **進度與草稿（`shared`）**：`aidea.merge` 是 `{ [root + "\n" + path]: { mode, identity, states, at } }`，區塊狀態每次改變就寫；`aidea.merge.draft` 是 `{ [root + "\n" + path]: { identity, block, base, text, at } }`，每個檔案最多一份、每次編輯器內容改變就寫自己那一筆、收回或放棄時只刪自己那一筆。分成兩個鍵，是因為每打一個字就寫一次，不該每次都重寫全部區塊的狀態；照檔案分開，是因為視窗被另一個檔案的 `Merge…` 換掉之後兩個檔案的草稿都要留著。草稿不能延後寫：畫面被關掉時計時器會被取消，延後寫會漏掉最後幾個字。兩個鍵寫入時都順便清掉 30 天以前的記錄，各最多留 20 筆（丟最舊的）。開啟時 `usableProgress` 比對 `mode`、身分、區塊數，不符就 `dropRecord`；草稿另外比對身分與區塊是否仍有效。`Apply` 成功、整檔選邊成功、`superseded`、確認過的 `Cancel` 呼叫 `forget()`（刪兩筆並設 `ended`），之後不再寫入，避免關閉途中又把進度寫回去。
- **探針（2026-12-09，Kay 實機）三項**：一，外層 `on_mouse_down` 先於清單的 `on_item_click`，`local_position` 與 `bounds` 都有值，除以 `settings().zoom` 之後縮放 100% 與 140% 下七個區域的判斷都與實際點的位置一致（縮放 140% 時原始寬度 1256、換算後 897，與 100% 時的 896 相符），所以欄邊按鈕照位置換算做，不需要「清單上方一排按鈕」的替代做法。二，`writeTextFile` 取代 `0755` 的檔案之後權限仍是 `755`，所以 `Apply` 不需要補權限。三，原地編輯：在 `v_virtual_list` 的列裡放狀態在 render 之外建立的 `Editor`、搭配逐項不同的列高可以正常運作；`on_item_click` 對點在這個編輯器裡的點擊也會觸發；綁在 `"<context> > Input"` 的 `cmd-enter`、`escape` 會送到包住編輯器的元件的 `on_action`，Esc 不會到根元素的按鍵處理；一般打字的按鍵仍會到根元素的按鍵處理。
- **測試**：`herdr-app check` 載入 mod 時 `props()` 是空的，只會建立 `EditorView`，所以它只驗得到 `mergeview.js` 的語法與匯入，驗不到畫面。`tests/merge3.test.mjs` 除了純邏輯案例，還在 `os.tmpdir()` 建暫存 repo 與 `git merge-file -p --diff-algorithm=histogram` 對照（手寫案例加固定種子隨機案例，各在乾淨設定與 `diff.interHunkContext=20` 加 `* binary` 的 `.gitattributes` 下跑一遍；只有探針的結束碼是 129（git 不認得該參數）時才跳過，探針的其他非預期結束碼都算失敗，每一組也斷言至少比對了 400 個案例），約需 1.5 分鐘。畫面與互動沒有自動化測試，靠 `git-script`（快照的 `progress.files` 帶出每個衝突檔案的按鈕與停用狀態）與實機。

### 12.22 選單、連遠端的指令與上游

行為見 `docs/spec.md` 的 GP-96 至 GP-109；change 的設計在 `openspec/changes/git-remote-sync/design.md`（D0 至 D11）。這一節到 12.27 記實作與取捨。

- **選單**：`menuItems` 在 `Merge …` 之後加項目，停用與原因由 `git.js` 的 `syncMenuState(ref, { head, blocked, inProgress, remotes })` 給（原因字串見 GP-96），本地分支多 `update`、`push`，遠端分支多 `pullMerge`、`pullRebase`；`chooseMenuItem` 分派到 `updateBranch`、`push`（只開視窗）、`pullInto(…, "merge" | "rebase")`。
- **選單寬度**：原本固定 260 而且文字會截斷，長分支名的 `Pull into '…' Using Merge` 與 `Using Rebase` 會被截成一樣。`menuWidth(labels)` 是 `min(480, max(260, 最長標籤字數 * 7 + 40))`（7 是估計的等寬字寬），`renderGitMenu` 用它算寬度再加兩點邊框；`openGitMenu` 只記滑鼠位置，不記寬度。超過上限時 `pullLabel(branch, how, max = 62)` 把分支名稱縮成 `前段…後段`，`Using …` 一定留在結尾。
- **連遠端的指令**：`netRunner(root)` 是 `gitRunner(root, { env: ["GIT_TERMINAL_PROMPT=0"], timeout: 120000 })`；`fetchAll`、`Update`、`Pull into` 與推送視窗的 `push`／取回都用它，其餘的讀取與 merge、rebase 用一般的 `gitRunner`。沒有終端機可以回答認證的問題，所以 https 的帳密詢問馬上失敗，SSH 的 passphrase 則等到逾時（KI-50）；逾時是結束碼 -1，推送時視窗多一行 `The push may have gone through. Fetch to check.`。流程函式把這個 runner 當第一個參數 `net`，其餘照 12.7 的 `run`；測試傳同一個 runner。
- **上游**：`readUpstream(run, branch, tracking)`（`gitflow.js`）用 `git config --get branch.<名稱>.remote` 與 `.merge` 讀（只有結束碼 1 是「沒設」；其他非 0 包含 -1 回 `{ failed }`，呼叫的一邊不能當成沒有上游）（遠端名稱本身可以含 `/`，不能從短名稱切），`tracking` 是 `REFS_FORMAT` 新加的最後一欄 `%(upstream)`，`parseRefs` 多一個 `tracking` 欄位；`parseUpstream` 回傳 `{ remote, name, tracking }`，`remote` 是 `.` 時回傳 `{ local: true }`，`merge` 不是 `refs/heads/…` 或沒有 `tracking` 時回傳 `null`（當成沒有上游）。完整的追蹤分支名稱只能來自 git（`%(upstream)`、選到的 ref、12.26 的 `resolveTracking`），不自己拼 `refs/remotes/<遠端>/<名稱>`：fetch 設定對應到別處的 repo 會拼錯。遠端分支拆成遠端與名稱用 `splitRemote`（從 repo 的遠端清單找最長的相符前綴）。
- **`fetchBranch(net, run, { remote, name, tracking })`**：`git fetch --write-fetch-head <遠端> refs/heads/<名稱>`（`--write-fetch-head` 是為了 `fetch.writeFetchHEAD=false`：沒有它 `FETCH_HEAD` 不更新，後面的比對會讀到舊值；`updateOther` 的指令同）；結束碼不是 0 就回 `{ ok: false, reason: "fetch" }`（git 在 fetch 被拒絕時仍會寫 `FETCH_HEAD`，所以不看它）。成功後比對 `git rev-parse FETCH_HEAD` 與 `git rev-parse --verify -q <tracking>`，相同才回 `{ ok: true, oid, short }`，不同回 `reason: "unmapped"`。為什麼要比對：只帶分支名稱的 fetch 只在遠端的 fetch refspec 對得到時才更新遠端追蹤分支；`remote.origin.fetch` 只對應 `main` 時 `git fetch origin refs/heads/topic` 成功、`FETCH_HEAD` 是新的提交，`refs/remotes/origin/topic` 卻不動，面板會顯示舊資料。為什麼之後只用雜湊：比對之後追蹤分支可能又被別的 fetch 移動，用名稱就不是確認過的那個位置；`mergeOidArgs(oid, short, current)` 與 `rebaseArgs(oid)` 的對象都是 `oid`，`short` 只進訊息（直接合併雜湊的預設訊息是 `Merge commit '<雜湊>'`，所以另外用 `-m` 寫成 git 對分支的寫法）。
- **`updateOther`**：非目前分支用 `git fetch <遠端> refs/heads/<名稱>:refs/heads/<本地>`。前後各讀一次 `refs/heads/<本地>` 的雜湊，相同就是 `up-to-date`；結束碼不是 0 而且訊息含 `(non-fast-forward)`（結束碼 -1 不算）時，用 `git merge-base --is-ancestor FETCH_HEAD refs/heads/<本地>` 分辨：結束碼 0 是「本地只是領先」（`up-to-date`），1 是真的不能快轉（`not-fast-forward`），其他是 `failed`；成功之後讀不到 `refs/heads/<本地>` 也是 `failed`。簽出在別處的分支被 git 拒絕（`refusing to fetch into branch`，結束碼 128）走一般失敗。
- **`runApply` 與鎖**：`applyFlow` 開頭會檢查鎖再 `begin`，在已經持鎖的情況下呼叫它會被自己擋掉。所以「取得鎖之後」的部分抽成 `runApply(view, repo, run, req, { saved })`（`req.branch` 有值時先用 `onBranch(run, req.branch)` 確認 HEAD：不是就設訊息 `<分支> is no longer checked out. Nothing was changed.` 並結束，確認失敗則 `Update failed.` 加 git 的輸出；再 `applyChange` 或 `applyWithChangesSaved`，再 `showApplied`），`applyFlow` 是「檢查鎖、`begin`、`guarded(runApply)`」；`Update`／`Pull into` 走 `startSync`：檢查鎖、`begin`、`cx.spawn` 裡 `guarded(fetchBranch → runApply)`，兩步之間鎖不放開。`Smart Merge`、`Stash Changes and Retry` 這些後續按鈕仍走 `applyFlow`（那時鎖已經放開），沿用同一個 `req`，所以也帶著 `branch` 而先做同一個確認；只有 `Update`（目前分支）與兩個 `Pull into` 的 `req` 有 `branch`，cherry-pick、revert 與一般 merge 沒有，行為不變。`onBranch(run, branch)`（`gitflow.js`）回 `{ ok }` 或 `{ failed }`，比的是 `git symbolic-ref -q HEAD` 與完整的 `refs/heads/<分支>`，與同名標籤無關；`syncReady` 的第一步也用它。`startSync` 在 spawn 之前取鎖，所以沒有別的點擊能在中間插進來；`updateBranch`、`pullInto` 的 `await` 之後只用 spawn 給的 `cx`。
- **merge 一律 `--no-autostash`**：`merge.autoStash=true` 時 git 會自己把修改收起來做完放回，繞過「先問再動使用者的修改」的規則；加了之後照既有的方式（`blockedBy`）擋下來問。改到三處：`mergeArgs`（兩種形式）、`mergeOidArgs`、遠端分支 checkout 計畫的 `merge --ff-only`。
- **`attempt` 的 `upToDate`**：結束碼 0 時多回傳 `upToDate`（`alreadyCurrent(op, result)`：merge 的輸出含 `Already up to date`、rebase 的含 `is up to date`），`showApplied` 與 `appliedIntro` 在 `upToDate` 時只設狀態列 `<分支> is up to date`，不開訊息區。
- **git-script**：新的選單項目走既有的 `menu` 步驟（`pickLabel` 以項目文字比對），所以 `Update`、`Pull into …` 可以在遠端是本地 bare repo 的丟棄式 repo 上跑；`Push…` 只能點開視窗，視窗裡沒有腳本可以操作（同合併視窗）。快照的 `progress` 在 rebase 時多 `step`、`total`、`controls`，`buttons` 只在 `controls` 為真時有 `Continue`、`Skip`、`Abort`。

### 12.23 `isDir` 與 `cleanStart`

- **`cleanStart` 要認得 rebase**（2a 就有的漏洞）：它原本只看 `MERGE_HEAD`、`CHERRY_PICK_HEAD`、`REVERT_HEAD` 與衝突檔案。rebase 停在「衝突已解完還沒 `Continue`」或 `edit` 時這些都不存在，會被當成乾淨，接著 `applyWithChangesSaved` 的 `git reset --hard` 與 `restoreChanges` 就會動到進行中的 rebase。現在多問 `rebase-merge` 與 `rebase-apply` 兩個目錄在不在（`gitflow.js` 的 `inRebase(run, isDir)`）。
- **`isDir` 的契約**：`isDir(絕對路徑) => Promise<boolean>`，查不出來就丟例外，**必填、沒有預設值**（省略時不能當成乾淨）。`gitflow.js` 只拿得到執行 git 的函式，目錄在不在沒有 git 指令可以問，所以 `cleanStart`、`restoreChanges`、`applyWithChangesSaved`、`applyChange`、`continueOp`、`endOp`、`syncReady` 都多收它。`inRebase` 把丟出來的例外轉成 `failed`，`cleanStart` 接著回報失敗、不往下做：「查不出來」不能當成「沒有 rebase」。面板的 `isDir(root)` 是 `gitactions.js` 的新函式：跑 `test -d`，結束碼 0 是真、1 是假、其他丟例外；既有的 `dirExists(root, located)` 參數與回傳值都不同（`loadState` 在用），不能直接傳。測試傳包著 `fs.statSync` 的函式。
- **為什麼路徑要絕對**：`inRebase` 用 `git rev-parse --path-format=absolute --git-path <名稱>`（`gitPathArgs`）問路徑。不加 `--path-format=absolute` 時 git 可能回相對於 repo 的 `.git/rebase-merge`，測試程序的工作目錄不是 repo 時就判成不存在（`tests/gitflow.test.mjs` 有「測試程序的 cwd 不是 repo 時仍判得出 rebase 進行中」的案例）；而且 linked worktree 的 rebase 狀態不在面板開啟的目錄底下，只有問 git 才對。`rev-parse` 一次只給一個 `--git-path`（見 12.15）。
- **`--no-autostash` 與 `--merge`**：rebase 一律 `git rebase --merge --no-autostash <雜湊>`。`rebase.autoStash=true` 時 git 不會拒絕有未提交修改的 rebase，而是自己收起來、做完放回；放回衝突時結束碼仍是 0、沒有 rebase 的目錄，面板會把它當成乾淨完成，而修改其實只在 stash 裡。`--no-autostash` 蓋過設定，照樣拒絕，由面板的 `Stash Changes and Retry` 走備份 ref 的路。`--merge` 蓋過 `rebase.backend=apply`，確保自己發起的 rebase 停下來時是面板處理得了的形式（不是 `rebase-apply`）。
- **`attempt` 對 rebase 的判斷順序**（結束碼不是 0 時）：先用 `inRebase` 看目錄：不在，照既有的規則（被修改擋住、其他失敗），repo 沒有被改動；在而且有衝突檔案是 `conflicts`；在而沒有衝突檔案是新的結果 `stopped`（HEAD 已經分離，不能當成「repo 沒有變」），面板顯示進行中提示與 git 的輸出。`blockedBy` 多認 `cannot rebase: You have unstaged changes` 與 `cannot rebase: Your index contains uncommitted changes`（`tracked`）；這兩句 git 不列檔案，`blockedList` 對 rebase 用 `changedFiles`：`git diff --cached --name-only --no-renames -z` 與 `git diff --name-only --no-renames -z` 的聯集（不用 `git diff HEAD`，加進索引後又在工作目錄刪掉的檔案對 `HEAD` 比沒有差異；也不用 `git status --porcelain -z`，它的更名項目是兩個欄位）。
- **`stoppedEmpty` 只對 cherry-pick 與 revert**：它讀的 `OP_HEAD[op]` 對 rebase 是 undefined；`continueOp` 的「沒有東西可提交就改提供 `Skip`」也只對這兩種，因為 rebase 解完之後內容與對象相同時 `git rebase --continue` 自己略過那個提交（實測）。
- **`stopped` 與備份**：`applyWithChangesSaved` 把 `stopped` 與 `conflicts` 一樣當成 `waiting`（備份留在 `saved/`，`conflicts` 是空陣列、`failed` 帶 git 的輸出）；`Continue`／`Skip`／`Abort` 結束之後才放回。`sequence()` 在 rebase 的 `--continue`／`--skip`／`--abort` 失敗時再用 `inRebase` 判斷：目錄還在而沒有衝突就回 `stopped`。rebase 在衝突之後才被未追蹤的檔案擋住時 `--abort` 要先移走那個檔案（`tests/gitflow.test.mjs` 固定）；一開始就被擋住時 `abort` 直接成功。

### 12.24 rebase 進行中的讀取與 `controls`

- **讀取**：`loadState` 已經用 `test -d` 知道 `rebase-merge`、`rebase-apply` 在不在。`rebase-merge` 在時，`readRebase(run)` 讀 `REBASE_FILES`（`head-name`、`onto`、`msgnum`、`end`、`stopped-sha`、`done`、`git-rebase-todo`）：每個檔案先用 `gitPathArgs("rebase-merge/<檔名>")` 問絕對路徑，再用 `readTextFile` 讀，讀不到（`null` 或丟例外）一律記成 `null`；另外讀 `refsArgs()` 供 `onto` 找名稱。`rebase-apply` 在時回 `rebaseProgress({}, [], { apply: true })`（`controls` 為假）。
- **`rebaseProgress(files, refs, { apply })`**（`git.js`）回傳 `{ branch, onto, step, total, commit, controls }`：`branch` 是 `head-name` 去掉 `refs/heads/`（`detached HEAD` 原樣）；`onto` 是指著那個雜湊的遠端追蹤分支或本地分支的短名稱，找不到就是短雜湊；`step`、`total` 是 `msgnum`、`end`；`commit` 是 `stopped-sha`。
- **`controls` 為什麼這樣判斷**：只有 `Continue` 帶 `GIT_EDITOR=true` 不會跳過需要使用者處理的步驟時才給按鈕。所以要同時看兩個檔案：`done` 的最後一個非空行是停下來的那一步，要是 `pick`；`git-rebase-todo` 是還沒做的步驟，每個非空、不是 `#` 開頭的行的第一個字都要是 `pick` 或 `update-ref`（`rebase.updateRefs=true` 時 git 會把 `update-ref refs/heads/<名稱>` 寫進 todo，Continue 不需要編輯器就能做過去；`done` 的最後一行仍必須是 `pick`）。只看 `done` 不夠：終端機 `git rebase -i` 排了 `pick`、`reword` 兩步而停在第一步的衝突時，`done` 最後一行是 `pick`，但 `Continue` 會一路做過去，該編輯的訊息原樣帶過（實測），所以要看 `git-rebase-todo`。`git-rebase-todo` 是空字串（搬到最後一個提交時，實測）算讀得到、沒有剩下的步驟，`null`（讀不到）則 `controls` 為假：兩者不能混。`edit` 停下來時 `done` 最後一行是 `edit`（另有 `amend` 檔、沒有衝突檔案），`exec` 失敗是 `exec`（沒有 `stopped-sha`、沒有 `REBASE_HEAD`），`reword` 的提交衝突是 `reword`；`interactive` 這個檔案在一般的 rebase 也存在，不能拿來分辨。`head-name`、`onto`、`msgnum`、`end` 讀不到也為假。
- **面板怎麼用它**：`progressState` 對 `rebase-merge` 與 `rebase-apply` 都回 `kind: "rebase"`，並帶上 `branch`、`onto`、`step`、`total`、`commit`、`controls`。面板裡判斷要不要長出按鈕、要不要放行 `Continue`／`Skip`／`Abort`、要不要列衝突檔案、`acceptFlow` 要不要動手，一律看 `operable(progress)`（`kind` 是 sequence 種類，而且 rebase 時 `controls` 為真），不能只看 `kind`。`progressTitle`：`controls` 為真時 `rebaseTitle(progress)` 接 ` · <n> conflicted file(s)` 或 ` · no conflicts left`，否則 `Rebase in progress · finish it in the terminal`。
- **輪詢的比對**：`withText` 原本只把 `kind`、`target`、衝突檔案與備份算進去；rebase 推進到下一個提交時這些可能都沒變。現在 `branch`、`onto`、`step`、`total`、`commit`、`controls` 也算進去，提示列才會更新。

### 12.25 rebase 兩邊的對應與合併視窗

- **stage 的對應**：rebase 停在衝突時，stage 2 是對象那一邊（已經搬好的部分），stage 3 是正在搬的自己的提交，與 merge 的 `--ours`／`--theirs` 相反（有真 repo 的測試固定「`Accept Yours` 取到的是自己的提交」）。按鈕與欄標題都用 JetBrains 的說法：`Yours` 是自己的提交，`Theirs` 是對象那一邊。
- **`REBASE_ACCEPT`**（`gitactions.js`）：`Accept Yours` 的 `side` 是 `"theirs"`（`git checkout --theirs`，取 stage 3），`Accept Theirs` 是 `"ours"`（stage 2）；之後一樣 `git add`，缺 stage 時 `git rm`。`conflictRows` 的按鈕組由 `rebasing ? REBASE_ACCEPT : ACCEPT` 決定，`mode` 是 `"rebase"`。
- **合併視窗**：`openMergeWindow(repo, entry, "rebase")` 多傳 `commit`、`branch`、`onto`（取自 `repo.progress`，不傳 `left`、`right`）；`MergeView.titles()` 在 `rebase` 模式自己組欄標題：左 `Rebasing <7 碼> from <branch>`（`commit` 是 `null` 時 `Rebasing from <branch>`），右 `Already rebased commits and commits from <onto>`（JetBrains 的字串）。`git.js` 的 `conflictIdentity` 與 `resolveArgs` 多認 `rebase`：左右欄的對應同 `restore`（左 stage 3、右 stage 2），標成已解決同 `accept`（`git add`）。「不能在這裡合併」畫面的指引在 `rebase` 模式沿用 `Accept Yours / Accept Theirs`。合併視窗其餘不變，進度與草稿的 key 也沒動。
- **備份 ref**：`BACKUP_REF` 的操作名稱多 `rebase`（`refs/aidea/apply/<階段>/rebase-<代號>`），`Stash Changes and Retry` 對 rebase 走 `applyWithChangesSaved`，備份、`reset --hard`、重做、放回的規則同 12.13。

### 12.26 `gitpush.js`：推送的流程

只匯入 `git.js` 與 `gitflow.js`（不匯入 Herdr）。design 原本把這些寫在 `gitflow.js`，實作時拆出來，因為兩個 Task 不能改同一個檔案，`gitflow.js` 也已經夠大。測試是 `tests/gitpush.test.mjs`：在 `os.tmpdir()` 建暫存 repo 與 bare 遠端，另一個 clone 負責製造遠端的新提交。函式都收 `run`／`net` 與 `isDir`，不丟例外。

- **快照**（`readPushSnapshot(run, { branch })`）：一次讀完來源 `refs/heads/<分支>` 的雜湊與 `%(upstream)`、目標（`pushTarget`：有上游就是上游的遠端與名稱、`setUpstream` 為假；沒有上游時遠端取 `origin`、沒有 `origin` 取清單第一個，名稱與本地分支相同、`setUpstream` 為真）、推送位址（`remote get-url --push --all` 與 `remote get-url`）、追蹤分支與它的雜湊、領先與落後（`rev-list --left-right --count <追蹤分支雜湊>...<來源雜湊>`）、要推的提交（`pushLogArgs`）。回傳 `kind` 是 `ready`、`gone`（分支不見了）、`unsupported`（上游是本地分支、沒有遠端、多個 push URL）或 `failed`。清單、按鈕狀態（`pushState`）、推送的指令都以這份快照為準，不重新讀。
- **`resolveTracking` 的 `-c` 查法**：「是不是新的目標」與「有沒有上游的設定」是兩件事。有上游設定時追蹤分支是 `%(upstream)`；沒有時不自己拼 `refs/remotes/<遠端>/<名稱>`（fetch 對應到別處的 repo 會拼錯，審查時實測過），改成 `git -c branch.<分支>.remote=<遠端> -c branch.<分支>.merge=refs/heads/<名稱> for-each-ref --format=%(upstream) refs/heads/<分支>`，讓 git 照 fetch 設定算；`-c` 只對這個指令有效，不寫進設定（實測過）。算出來是空的（fetch 設定沒有涵蓋這個分支），或那個 ref 不存在（還沒取回過、遠端的分支被刪掉，後者設定還在、`%(upstream)` 卻指向不存在的 ref），就是新的目標（`tracking: null`）；ref 存在就不是，被拒絕時 `Merge`／`Rebase` 才有東西可用。
- **送出前重讀**：`push(net, run, snapshot, { force })` 先再讀一次快照，`sameTarget` 比對來源雜湊、目標的遠端與名稱、追蹤分支的雜湊，不同就回 `{ outcome: "changed", snapshot: fresh }`（重讀失敗回 `failed`），不推。`Force Push` 的確認視窗也只是在這之前多一步；確認之後仍走這一段。強制推送在快照的 `state.force.disabled` 時不執行（合成一個 `command: null` 的失敗）。
- **指令與結果**：`git push --porcelain [--force-with-lease=refs/heads/<名稱>:<快照的追蹤分支雜湊>] <遠端> <來源雜湊>:refs/heads/<名稱>`；來源用雜湊，推上去的一定是清單上那些提交，lease 的雜湊也是畫面上看到的那一個。`parsePush(stdout, code, name)` 先看結束碼，再找第二欄結尾是 `:refs/heads/<名稱>` 的那一行（用名稱而不是整個 ref 比，且只認這一行）；找不到或找到不只一行（多個 push URL 時 git 對每個位址各輸出一段）一律算失敗並顯示輸出；結束碼不是 0 而旗標是成功也算失敗。旗標 `!` 的原因取括號裡的字，`fetch first`、`non-fast-forward`、`stale info`、`failed to lock` 之外都歸 `other`。
- **為什麼設上游要直接寫設定**：`git push -u <遠端> <雜湊>:refs/heads/<名稱>` 推得上去但**不會設上游**，來源是 `refs/heads/<分支>` 才會；而推送的來源必須是雜湊。`git branch --set-upstream-to` 要的是追蹤分支的名稱，自訂 fetch 對應的 repo 拼不出來，有同名本地分支 `origin/<名稱>` 時還會設到本地分支上（審查時實測過）。所以 `setUpstreamSteps` 就是 `-u` 會寫的兩個設定：`git config branch.<分支>.remote <遠端>` 與 `git config branch.<分支>.merge refs/heads/<名稱>`；只在原本沒有上游設定（`setUpstream` 為真）時做，上游被刪掉的分支設定還在，不重設。
- **`syncReady(run, { branch, source }, isDir)`**：`git symbolic-ref -q HEAD` 是 `refs/heads/<分支>`（`not-current`）、`cleanStart` 乾淨（12.23）而且沒有停在 `applying/`、`restoring/` 的備份（`in-progress`）、`rev-parse refs/heads/<分支>` 仍是快照的 `source`（`changed`）。備份用 `git for-each-ref refs/aidea/apply/` 自己列，列表失敗就是 `failed`。每一步都是按下去當時重新讀的，不用打開視窗時的狀態。
- **`syncBranch(net, run, snapshot, how, isDir)`**：新的目標直接失敗（沒有東西可以更新）。`syncReady` → `fetchBranch`（最長 120 秒，連網路）→ **`syncReady` 第二次**（取回期間使用者可能在面板做了別的事）→ `applyChange`（`op: "merge"` 或 `"rebase"`，對象是取回的雜湊，不走「先收起修改」）。`done` 之後再問一次 `HEAD`，不在原本的分支回 `moved`，否則回 `updated` 加重讀的快照。`conflicts`、`stopped`、`blocked` 原樣回；其他失敗回 `failed`。
- **為什麼更新後不自動再推**：JetBrains 會自動再推，最多 10 次。這裡不做，因為更新期間使用者在同一個分支上又提交的東西，會跟著更新後的分支一起被推出去，而他沒有在清單上看過（審查時實測過）。合併的結果可以用父提交驗證，rebase 的結果沒有可靠的驗法，所以兩種都改成換上新的清單、由使用者再按一次 `Push`（KI-55）。
- **與面板同時操作**（GP-109、KI-56）：視窗與面板之間不加鎖。合併視窗那一輪試過共用的忙碌標記，每一版都有漏洞，最後拿掉；畫面被 Herdr 關掉之後已經啟動的指令還會跑完，也沒有可靠的期限。這裡靠的是：推出去的內容由快照的雜湊、送出前重讀與 lease 保證；`syncReady` 檢查兩次；更新後不自動推送。留下的空檔是第二次 `syncReady` 到 git 的 merge、rebase 真正開始之間。

### 12.27 `pushview.js`：推送視窗

- `main.js` 在 `p.view === "push"` 時用 `PushView`；`Push…` 以 `openOverlay({ mod: "aidea", kind: "window", key: "aidea-push", width: 760, height: 0.6, frame: "none", props: { view: "push", root, branch } })` 開出（`branch` 是本地分支的短名稱）。`key` 固定，同時只有一個。視窗自己讀資料、自己執行推送（`gitRunner(root)`、`netRunner(root)`、`isDir(root)`），做法同合併視窗；開啟時 `cx.focus_handle()` 加 `focus()`，120 ms 後再取一次焦點。
- **階段**：`loading` → `ready`（GP-103）／`unsupported`／`message`（只剩 `Close`）／`failed`；`ready` → `pushing` → 成功關閉、`rejected`、`message`，或回 `ready` 並在清單下方顯示輸出；`rejected` → `syncing` → `ready`（更新成功，換新的快照與 `Updated from …` 那一行）或 `message`。`settle(snapshot, note)` 統一處理新快照：`ready` 進 `ready`，`unsupported` 與 `failed` 與初次讀取一樣，`gone` 顯示 `<分支> no longer exists.`。`pushing` 與 `syncing` 時按鈕全停用、Esc 與 `Cancel` 不關視窗；`Force Push` 從 `rejected` 出發時，推送期間仍畫 `Push Rejected` 的畫面。
- **`Force Push` 的確認**：開 `ConfirmView`（`kind: "dialog"`、`wrap: true`、高度 200，`props` 是 `{ view: "confirm", token, yes, title, detail, wrap }`），`pending = { token, snapshot }`；`render` 裡的 `takeAnswer` 用 `tree.js` 的 `answersDelete` 與 `shared("aidea.confirm")` 收答案，收到時快照已經換過或階段不是 `ready`／`rejected` 就丟掉。`startPush(cx, true)` 只有這一條路會呼叫，沒有繞過確認的入口。
- **畫面的限制**：提交清單是 `v_virtual_list("aidea-push-rows", …)`，行高是字級的 1.8 倍，key 是提交雜湊，配同名的 `Scrollbar.vertical`；**繪製函式裡只有 `h_flex`／`div` 與文字，沒有處理器或狀態**（`gpui-kit.d.ts` 說呼叫會丟例外），所以沒有 `on_item_click`，列上沒有動作。根元素是 `v_flex().id(…).key_context(…).track_focus(handle)`，標題列不擋按下（只有它能拖動視窗），body 與清單外層的 `on_mouse_down("left")` 取焦點並 `stop_propagation`；按鈕用 `gitactions.js` 的 `button()`。`failureLines` 用 `gitactions.js` 匯出的那一份（`command` 是 `null` 時不印 `git null`）。`unsupported` 畫面除了 `Close` 還有停用的 `Force Push` 與 `Push`；訊息畫面的 `show(lines, mono, plain)` 用 `plain` 指定前幾行不用等寬字（`Pushed, but the upstream was not set.` 是一般文字，後面 git 的輸出才是等寬）。`startPush` 的 `pushed(...)` 也包在 try/catch 裡，丟例外時顯示訊息，視窗不會停在 `pushing`；`takeAnswer` 在開始強制推送前也檢查 `forceState().disabled`。所有 `await` 之後的程式都在 `cx.spawn(async (cx) => …)` 裡，用 spawn 給的 `cx`。
- **實機要確認的**（`herdr-app check` 只建立 `EditorView`，驗不到視窗的畫面與互動）：焦點與 Esc、只有標題列能拖動、清單繪製與捲動沒有執行期錯誤、`notify` 在各 layout 上的樣子、`Force Push` 確認視窗的文字完整顯示、確認視窗開著時在推送視窗按 `Push` 的情形（答案應被丟掉）、`pushing`／`syncing` 時 Esc 確實沒有關窗、layout 切換關掉視窗時進行中的推送結束後呼叫 `closeOverlay` 與 `notify` 會不會丟錯。

### 12.28 丟東西的操作：與 JetBrains 的差異

會丟東西的四個操作：`Reset Current Branch to Here…`、`Force Checkout`、`Drop Commit`、遠端分支 `Checkout` 時的 `Drop Local Commits`（另有 `Rebase onto Remote`）。JetBrains 的行為由 intellij-community 的原始碼核對（2026-12-11，`plugins/git4idea` 的 `GitResetAction`、`GitNewResetDialog`、`GitResetOperation`、`GitSmartOperationDialog`、`GitCheckoutOperation`、`GitDropLogAction`、`GitCommitEditingActionBase`、`GitRemoteBranchCheckoutUtil`，字串在 `GitBundle.properties`），沒有查官方說明頁。行為見 `docs/spec.md` GP-111 至 GP-136。

與 JetBrains 的差異（design D0）：

| JetBrains | 這裡 | 原因 |
| --- | --- | --- |
| `Hard` 重設、`Force Checkout` 直接丟掉修改 | 先 `git stash create` 留備份，之後有 `Restore Changes` 與 `Delete Backup` | 面板沒有 Local History 可以救回來 |
| `Hard` 重設會覆蓋擋路的未追蹤檔案 | 會覆蓋就拒絕並列出檔案 | 未追蹤的檔案不在備份裡，覆蓋了救不回來 |
| `Keep` 被擋住：`Smart Reset`、`Hard Reset`、`Don't Reset` | 只有 `Hard Reset`、`Don't Reset` | `Hard Reset` 之後按 `Restore Changes` 就是 Smart 的結果，不另做一條流程 |
| `Drop Local Commits` 被修改擋住：Smart／Force／Don't | 只有 `Force Checkout` 與 `Don't Checkout` | `Smart Checkout` 衝突後的 `Roll Back` 只切回分支名稱，不會把已經被改指向的分支放回去（`gitflow.js` 的 `rollBack`） |
| reset 視窗的預設模式存在設定裡 | 只在這次 Herdr 執行期間記住 | 記在面板的記憶體裡；shared 會跨重啟保留，不用它 |
| reset 有操作進行中時不擋 | 停用 | 與面板其他操作一致；merge 進行中 reset 會直接放棄那次 merge |
| `Force Checkout` 是對話框左下角分開的按鈕 | 訊息區第三個按鈕，排在 `Don't Checkout` 後面 | 訊息區只有一排按鈕 |
| `Drop Commit` 在 HEAD 分離、第一個提交時可用；rebase 進行中不擋 | 都停用 | 面板的 rebase 提示列以分支為準；`--root` 是另一條路；進行中不能再起一個 rebase |
| 之後有合併提交時在執行時報錯 | 選單上就停用 | 不讓使用者按了才知道 |
| 確認視窗的按鈕是 OK／Cancel，可勾「不再詢問」 | `Drop`／`Cancel`，每次都問 | 沿用既有的確認視窗 |
| 丟提交時自動收起未提交的修改再放回 | 被擋住時問 `Stash Changes and Retry` | 不在使用者沒選的情況下暫存修改（同 rebase） |
| `Undo` 在通知上，repo 一變就消失 | 在訊息區，訊息關掉就沒有；按下去時才檢查 | 訊息區不會自己更新 |
| `Undo` 是 `git reset --keep`，不管索引 | 有已暫存的修改時拒絕 | `--keep` 會把索引改回提交的內容，只存在索引裡的版本會消失 |
| 遠端分支切換的三選一是對話框 | 訊息區 | 與 `Smart Checkout` 的詢問相同的位置 |
| `Rebase onto Remote` 自動收起修改 | 被擋住時問 `Stash Changes and Retry` | 同上 |

實作時與 design 不同的地方（以程式為準）：

- `-c submodule.recurse=false` 由 `gitflow.js` 加在 `resetTo`、`undoDrop` 的 `reset`，與 `runPlan` 裡含 `-C` 或 `--discard-changes` 的 `switch` 步驟；一般切換不加。計畫的 `steps` 不含它，`forcePlan` 找 `switch` 的位置不受影響。
- `Drop Local Commits` 計畫的 `expect` 除了兩個雜湊，還帶遠端分支的完整 ref 名稱（`remoteRef`，就是被點的那個 ref）；`forceCheckout` 在 `expect` 缺 `remoteRef` 或計畫缺 `moves` 時失敗，絕不只驗一邊。
- 面板在 `render` 與 `tick` 都接收視窗的答案（`GitView.takeAnswers`）：視窗答完時面板可能被隱藏，等到再顯示可能已過 20 秒（`CONFIRM_TTL`）而漏掉。`pending` 在交出去之前先清掉，兩處不會重複處理。
- 訊息區按鈕除了 `safe`（不動 repo）還有 `writes`（會動 repo）旗標：`Keep Changes`、`Roll Back` 標 `safe`（出現時 `repo.smart` 已擋住其他操作）也標 `writes`（備份讀不到時一樣停用）。
- `Force Checkout` 的 `Checkout and overwrite local changes` 與 `Stash Changes and Retry` 的 `Your changes will be put back on <本地>.` 是按鈕的滑鼠提示（`tooltip`），不是訊息區裡的文字，git-script 的快照看不到。
- design 沒有訂、程式裡有的字串：`Force Checkout` 時 HEAD 已移動 `HEAD has changed since the message was shown. Nothing was changed.`；被未追蹤檔案擋住 `Checkout blocked by untracked files. On <位置>.`；`Delete Backup failed.`；答案進來時面板已被鎖住 `An operation is in progress. Nothing was changed.`。
- design 的目標寫「丟提交的訊息寫出被丟掉的提交的雜湊」，程式的 `Dropped 1 commit` 只寫主旨；找回靠 `Undo` 或 reflog。

**多選、改提交訊息與壓縮的差異**（change `git-commit-editing`，design D0）。JetBrains 的行為由 intellij-community 的原始碼核對（2026-12-15，`plugins/git4idea` 的 `GitCommitEditingActionBase`、`GitSingleCommitEditingAction`、`GitMultipleCommitEditingAction`、`GitSquashLogAction`、`GitSquashedCommitsMessage`、`GitRewordAction`、`GitRewordService`、`GitInMemoryRewordOperation`、`GitInMemoryCommitEditingOperation`、`GitDropLogAction`、`GitCommitEditingOperationResult`、`GitNewCommitMessageActionDialog`），沒有查官方說明頁。行為見 `docs/spec.md` GP-137 至 GP-150。

| JetBrains | 這裡 | 原因 |
| --- | --- | --- |
| `Squash Commits…` 接受不相鄰的選取：把後面被選的提交搬到最舊那個後面再併（會重排歷史，可能衝突） | 只接受在目前分支第一父提交鏈上相鄰的選取；不相鄰時停用並說明 | Kay 2026-12-15 決定；相鄰的壓縮最後的樹不變，不會衝突、不碰工作目錄 |
| 先在記憶體裡用 git 物件做，做不到（衝突、不支援的情況）就改跑真的 `git rebase -i` | 改訊息與壓縮只用 git 物件；做不到就拒絕並說明，不改跑 rebase | 改跑 rebase 會碰工作目錄、可能停在 `reword`／`squash` 步驟，面板的提示列不支援（KI-39） |
| 樹會變的操作（丟提交）用 `GitPreservingProcess` 自動收起未提交的修改再放回 | 被擋住時照舊問 `Show Files`／`Stash Changes and Retry` | 沿用上一批的決定：不在使用者沒選的情況下暫存修改 |
| `Undo` 一律 `git reset --keep <原本的 HEAD>`（HEAD 仍是改寫後的提交、最舊被改寫的提交沒有進受保護的遠端分支） | 條件相同（三個操作都查受保護分支），但只在按下 `Undo` 時查，JetBrains 在 repo 每次變動時重查並讓 `Undo` 消失；改訊息與壓縮的 `Undo` 是 `git update-ref <分支> <原本的 HEAD> <改寫後的 HEAD>`（比對交換）；丟提交照舊 `reset --keep` 加「有已暫存的修改就拒絕」 | 改訊息與壓縮前後的樹相同，不需要碰索引；實測 `reset --keep` 即使樹相同也會把只存在索引裡的版本丟掉 |
| 在記憶體裡做的改寫會跑 `git notes copy --for-rewrite=rebase` 與 `post-rewrite` hook | 照做：分支移動成功之後先複製 notes、再跑 hook（參數 `rebase`），順序與 `git rebase` 相同；git 早於 2.40 而 repo 有生效的 hook 時，動手前就拒絕 | Kay 2026-12-15 決定。`exec` 沒有 stdin，「舊 新」的對照寫成 git 資料夾裡的暫存檔，hook 由 `git hook run --to-stdin`（2.40 起才有）讀，notes 由 `sh` 把檔案導進 stdin（12.34）。丟提交走 git 的 rebase，由 git 自己處理 |
| `Edit Commit Message…`：rebase 進行中而選的是 HEAD 時可用；`Drop`／`Squash` 在 merge、cherry-pick、revert 進行中也可用 | 有任何操作進行中都停用 | 與面板其他操作一致；進行中的狀態由面板的提示列處理 |
| HEAD 分離時三個操作都可用 | 都停用 | 沿用 `Drop Commit` 的決定；改寫後舊的提交只剩 reflog，而 `Undo` 與完成訊息都以分支為準 |
| 多選時詳情欄的內容（沒有讀 `VcsLogDetailsPanel`，未查證） | 顯示最後點的那個提交，上方加一行 `<n> commits selected` | 詳情欄與檔案 diff 都以一個提交為單位 |
| 多選時 `Cherry-Pick`、`Revert Commit` 可用 | 停用，原因 `Select a single commit` | 這兩個的多選另一批做 |
| 對話框是非 modal，`OK` 前在對話框裡驗證 HEAD 沒變、沒推到受保護分支；不通過時對話框不關，打好的訊息還在 | 視窗只收訊息；按 `OK` 之後面板在 `gitflow.js` 裡檢查，不通過時訊息區說明，視窗已關；打好的訊息留成草稿，訊息區的 `Reopen Message…` 帶著它重新開窗（12.36） | 視窗不執行 git（沿用 `Git Reset` 視窗的分工）；草稿是 Kay 2026-12-15 的決定，讓訊息像 JetBrains 一樣不會因為失敗而不見 |
| 改完訊息的通知若改的是 HEAD 還有 `Edit again` | 只有 `Undo` | Kay 2026-12-15 列為不做 |
| 對話框關閉時把改過的訊息存進提交訊息歷史；改完後把相同內容的 changelist 註解換掉 | 都不做 | 面板沒有提交訊息歷史與 changelist |
| 丟提交的確認按鈕是 `OK`／`Cancel`，可勾「不再詢問」，內文的分支名稱是粗體 | `Drop`／`Cancel`，每次都問，純文字（既有） | 沿用既有的確認視窗 |
| 失敗標題 `Could not Drop Commits`（不分單複數） | 多選用 `Could not Drop Commits`；單選維持既有的 `Could not Drop Commit` | 單選的字串不改，避免既有行為變動 |
| `rebase.updateRefs` 開著時：記憶體路徑只移動目前分支 | 丟提交的 rebase 一律帶 `--no-update-refs`（單選也是） | `Undo` 只放回目前分支；其他分支被一起移動就沒有回頭路 |
| 確認 `OK` 的快捷鍵：提交訊息編輯器的慣例（原始碼沒有查到綁定） | `Cmd+Enter` 等於 `OK`，`Enter` 換行，`Esc` 等於 `Cancel` | 多行輸入裡 `Enter` 必須是換行 |

沒有在 JetBrains 原始碼查證、照推論寫的：右鍵在選取外時改選那一列；`OK` 的快捷鍵；多選時詳情欄的內容；壓縮預設訊息「最新在前」（由程式註解推得，沒有實跑）；`amend!` 去掉標題時連後面的空行一起去掉；記憶體路徑寫入訊息前有沒有整理空白（這裡照 `git commit -F` 的預設整理，所以壓縮預設訊息的兩個空行存進去是一個）。

實作時與 design 不同的地方（以程式為準）：

- `editChecks` 在 `HEAD` 與打開視窗時不同時，改訊息與壓縮的 `reason` 是 `changed`，丟提交沿用既有的 `moved`（`dropChecks` 的呼叫端與既有測試用的是 `moved`）；`dropChecks` 的參數是 `{ branch, hashes }`，回傳多一個 `oldest`；`dropArgs(hashes, oldest)` 回 `{ args, env }`（`hashes` 只用在環境變數 `AIDEA_DROP`）。
- `git.js` 自己有 `MESSAGE_TTL = 20000`（與 `tree.js` 的 `CONFIRM_TTL` 同值，兩者要同步）：`git.js` 不能匯入任何模組。`utf8Length(text, stopAt)` 也在 `git.js`，`outputMayBeCut` 改成呼叫它。
- `pickClick` 的修飾鍵參數是 `{ platform, shift }`；`selectionShape` 的 `merges`、`roots` 是 `{ hash, parents }` 的陣列；多選查詢的答案是 `{ ancestor, sameLine, oldest, protectedBy, mergesAfter }`；`rewriteMap` 的 `chain` 是 `[舊, 新]` 的陣列（由舊到新）；`parseGitVersion` 回 `[major, minor, patch]`。
- `commitMenuState` 多收 `many`、多回 `reword`（判斷從 `menuItems` 搬進來，讓「多選時前五項停用」可以單元測試）。
- 改訊息與壓縮在被拒絕時回 `{ outcome: "refused", reason, text? }`，`changed` 也是一種 `refused`；多一種 `reason: "empty"`（整理後訊息是空的，視窗已經擋，這是 git-script 才會走到的路徑），這時訊息區只有標題、沒有說明行。改寫後比對不符回 `failed`，帶 `text` 與 `commit`，面板把短雜湊另起一行 `Commit <短雜湊>`；暫存檔寫不了回 `failed` 帶 `text`；`uncertain` 帶 `current` 與 `rereadFailed`。
- 壓縮的預設訊息結尾不加換行（照 JetBrains 的 `fullMessage`），存進提交之前一律經 `cleanMessage` 補上。
- `view.pending` 的 `reword`、`squash` 多帶 `message`、`title`、`label`；`repo.draft` 多帶 `action`（`Reopen Message…` 的按鈕定義）；`scriptSnapshot` 多收 `pending` 與 `notice`。
- 失敗指令裡超過 80 字或含換行的參數，顯示時截成前 60 字加 `…`；經 `sh` 跑的指令不加 `git` 前綴。
- `request.head` 取面板最後讀到的 `repo.head`（過期就是 `changed`，草稿留著）；一般點擊已經有焦點的列不再重讀詳情、不清檔案的反白；讀原訊息失敗一律寫訊息區（不管這時訊息區是什麼）。

### 12.29 `refs/aidea/discarded/`：被丟掉的修改的備份

- **用途與位置**：`Hard` 重設與 `Force Checkout` 動手前的 `git stash create` 快照存成 `refs/aidea/discarded/<reset|checkout>-<代號>`（代號是時間加隨機字串，`update-ref <ref> <oid> ""` 建立，所以不會蓋掉同名的）。工作目錄乾淨時快照是空的，不建 ref。與 `refs/aidea/apply/saved/`（12.14）分開的原因：`apply/saved/` 的備份是「等一下要放回去」的，`afterSequence` 會在 `Continue`、`Skip`、`Abort` 之後自動放回（`pickAutoRestore` 對 `reset`、`checkout` 的操作回 `null`），提示列也沒有丟掉備份的按鈕；使用者決定丟掉的修改任何時候都不能停在那裡。
- **與 `apply/` 的關係**：`BACKUP_REF` 認得 `reset`、`checkout`，是為了 `Restore Changes` 的中間階段：`restoreDiscarded` 把 ref 從 `discarded/` 搬到 `apply/applying/<操作>-<代號>`（`update-ref <新> <oid> ""` 再 `update-ref -d <舊> <oid>`），之後走既有的 `applying/`、`restoring/` 畫面；放回不成功、工作目錄沒變時搬回 `discarded/`（`settleApplying` 回 `outcome: "discarded"`）。退回的方向用 `update-ref <discarded 的 ref> <oid>`（不帶舊值）再 `update-ref -d <applying 的 ref> <oid>`，兩處並存的殘留因此能收斂成單一的 `discarded/` ref。
- **取回與清掉（終端機）**：

```sh
git for-each-ref refs/aidea/discarded/                 # 列出備份與雜湊
git stash apply <雜湊>                                 # 放回工作目錄（沒有進行中的操作時）
git stash store -m "<訊息>" <雜湊>                     # 或收進 stash 清單
git update-ref -d <完整 ref 名稱> <雜湊>               # 取回或確定不要之後移除
```

  手動取回之後一定要移除 ref，否則面板會一直在提示列顯示它。備份也可能停在 `refs/aidea/apply/applying/reset-<代號>` 這類位置（放回途中被打斷）；處理方式同 `docs/internals.md` 12.14。
- **讀取**：`loadState` 只讀不寫。`readBackupRefs(run)`（讀 `apply/`）與 `readDiscarded(run)`（讀 `discarded/`，`--sort=-committerdate`）成功回 `{ ok: true, items }`、失敗回 `{ ok: false, failed }`；`git.js` 的 `classifyBackups(apply, discarded)` 把兩份清單分成 `backups`、`discarded`、`duplicates`（同名同雜湊，搬移被打斷）、`backupConflicts`（同名不同雜湊）。
- **讀取失敗**：任何一邊失敗（含逾時）都不能當成沒有備份，也不能只拿成功的一邊去分類（`apply/` 讀不到時，同名而雜湊不同的 `discarded/` 會被當成普通備份）。`loadState` 回 `backupsUnknown: true`、`backupsError` 與空的清單；`applyState` 寫進 `repo.backupsUnknown`、`repo.backupsError`，清單保留上一次完整讀到的，只用來顯示。`backupsBlocked(state)`（`backupsUnknown`、有 `duplicates` 或 `backupConflicts`）讓 `inProgress` 為真，`progressPanel` 先看它再看備份的階段，提示列先顯示說明、沒有任何備份按鈕；`repo.progress`（git 自己的 merge、cherry-pick、revert、rebase）存在時，說明放在 `panel.warning`，下面照常是 `sequencePanel` 組出的進行中提示（`Continue`、`Skip`、`Abort`、衝突檔案列與 `Merge…`），`backup` 設成 null，不印備份清單的任何文字。進行中與否只看 `repo.progress`，不看快取的備份階段，因為快取可能已經不是磁碟上的樣子；`afterSequence` 不自動放回，`doneFlow`、`stashFlow`、`Keep Changes`、`Roll Back`、`Restore Changes`、`Delete Backup` 開頭各自再擋一次（git-script 可以直接按按鈕）。`backupsFingerprint` 編進輪詢指紋（`withText`）：成功與失敗的指紋一定不同，所以兩個方向各重新整理一次，持續失敗不會每三秒重新整理。
- **同名備份**：收斂在 `settleLoaded`、同一把 `view.busy` 鎖底下做（輪詢本身不改任何 ref）。進入的條件是有 `duplicates` 或 `applying/` 的備份：`reconcileDuplicates` 對每一對 `duplicates` 先 `rev-parse -q --verify <apply 的 ref>`，確認它還在而且仍是同一個雜湊，才做 `update-ref -d <discarded 的 ref> <oid>`，成功就回到 `backups`；`apply/` 那一份不在、換了雜湊或刪除失敗都改列進 `backupConflicts`，`discarded/` 不動。讀取與收斂之間可能隔著一次操作（面板隱藏時讀到的狀態，等操作結束才收斂），那時 `apply/` 可能已經被放回或搬走，`discarded/` 是僅存的一份；之後對 `applying/` 的備份（所有，不只排最前面的）跑 `settleApplying`。`backupConflicts` 的兩個 ref 原封不動，提示列只說明。指紋把 `duplicates` 與 `backupConflicts` 合在一起算（只看兩個 ref 與雜湊），否則刪除一直失敗時存下的是「在 `backupConflicts`」、只讀的 `loadState` 回報的是「在 `duplicates`」，指紋永遠不同，輪詢會每三秒重新整理、反覆搶鎖。
- **刪除**：`deleteDiscarded(run, backup)` 是 `git update-ref -d <ref> <雜湊>`，雜湊不符（備份已被換掉）就不刪。

### 12.30 重設、`Force Checkout` 與未追蹤檔案檢查（`gitflow.js`）

- **`freshStart(run, head, isDir)`**：`git symbolic-ref -q HEAD` 與 `git rev-parse HEAD` 組出 HEAD 身分，與預期不同回 `moved`；`cleanStart`（12.23）不乾淨、或 `refs/aidea/apply/` 底下有 `applying/`、`restoring/` 的備份回 `not-clean`；用嚴格的 `readBackupRefs` 讀備份，讀取失敗回 `failed`，不放行。`resetTo`、`forceCheckout`、`dropChecks`、`undoDrop` 都先過它。面板的 `repo.progress` 是輪詢來的，可能落後終端機幾秒，所以這裡自己再確認一次。
- **`resetTo(run, { hash, mode, head, token }, isDir)`**：`freshStart` → 只有 `hard`：`untrackedInTheWay`、`keepDiscarded`（`stash create` 加 `update-ref`）→ `git -c submodule.recurse=false reset --<模式> <雜湊>`。結果 `done`（帶 `was` 與 `backup`）、`moved`、`not-clean`、`untracked`（帶 `paths`）、`blocked`（只有 `keep`，stderr 有 `not uptodate` 或 `would be overwritten`，而且沒有 `Untracked working tree file`）、`failed`。
- **`forceCheckout(run, plan, { head, token }, isDir)`**：計畫必須有非空的 `steps` 與 `targets`；`freshStart` → `expect` 檢查（`refsUnchanged`，兩個 ref 都要驗）→ 每個 `target` 一次 `untrackedInTheWay` → `keepDiscarded` → `runPlan(forcePlan(plan))`。`checkoutPlan` 的每種計畫都帶 `targets`：本地分支 `refs/heads/<名稱>`、遠端分支與標籤的完整 ref、提交與 `Drop Local Commits` 是雜湊。「落後遠端的同名本地分支」的計畫有兩步，`targets` 是兩個：只查最後的遠端那棵樹會漏掉只存在本地分支那棵樹裡的檔案（實測：被忽略的同名檔案在第一步就被覆蓋）。
- **`untrackedInTheWay(run, target)`**：步驟與規則見 `docs/spec.md` GP-119。實作上的要點：未追蹤清單不帶排除規則（`git switch --discard-changes` 與 `reset --hard` 實測都會覆蓋被忽略的檔案）；子模組以索引的 `160000` 項目當作巢狀 repo 資料夾加進清單，因為上層的未追蹤清單與 `git stash create` 都看不到子模組裡的修改；`git ls-tree` 帶 `--full-tree`；`git.js` 的 `pathClashes(untracked, { paths, gitlinks })` 回 `{ clashes, expand }`，比對前兩邊過 `foldPath`；展開只做一輪，不帶 `--directory` 的 `ls-files --others` 會把一般子資料夾完全展開、只有巢狀 repo 以結尾 `/` 的項目回來（可能是原本那個資料夾，也可能是它裡面的某一層，例如展開 `a/` 得到 `a/nest/`），第二輪落進展開資料夾的 `/` 項目一律算擋路；任一指令失敗或 `outputMayBeCut(stdout)`（UTF-8 位元組數達 `OUTPUT_LIMIT`，7 MiB）算失敗。
- **`foldPath`**：`normalize("NFD")` → `toLowerCase()` → `toUpperCase()` → `toLowerCase()` → `ς` 換 `σ` → `normalize("NFC")`。只做 NFC 加轉小寫不夠：檔案系統把 `s` 與 `ſ`、`σ` 與 `ς`、`ß` 與 `ss` 也當成同一個路徑，JavaScript 的 `toLowerCase` 不會讓它們相同；中間轉大寫會把 `ſ` 變成 `S`、`ß` 變成 `SS`，最後一步是因為 `toLowerCase` 依位置把字尾的 `Σ` 轉成 `ς`。它與檔案系統實際的對照表不保證逐字相同，方向是寧可多擋（KI-60）。
- **`settleDiscard(run, backup, head)`**：失敗之後備份留不留（GP-121），回 `{ kept }`。比對用的 `sameAsBackup(run, hash)` 是 `smartCheckout` 與它共用的函式。`resetTo` 與 `forceCheckout` 在結束碼 -1 時直接保留；`forceCheckout` 在第一步之後的步驟失敗時也保留。
- **實測的 git 行為（git 2.50.1）**：`switch -C <本地> <遠端 ref>` 會把本地分支原本的上游改成那個遠端分支，所以 `Drop Local Commits` 用確認過的雜湊與 `--no-track`；目標把子模組的位置換成普通檔案時，git 不遞迴也會把那個資料夾清掉；`rebase` 記的是 `<本地>`，`Rebase onto Remote` 衝突後 `Abort` 人在 `<本地>` 上。
- **`exec` 的輸出上限**：Herdr 的 `exec` 只回 `code`、`stdout`、`stderr`，沒有截斷標記，超過 8 MiB 時的行為 2026-12-14 在實機上觀察過：`git ls-tree -r -z` 的清單有 15,340,000 位元組，`exec` 沒有拒絕（`gitRunner` 若收到拒絕會回 `code: -1`，沒有出現），結束碼是 0，7 MiB 的檢查讓重設停下，訊息 `The output is too large to be sure it is complete`，repo 不變。stdout 是在 8 MiB 被截斷還是完整回來，沒有觀察到。所以自己算大小，達 7 MiB 就拒絕。`git.js` 的註解與 `diffFailure` 假設 `exec` 在輸出超過 8 MiB 時拒絕，這個觀察與它矛盾：很大的 diff 可能是被截斷而不是顯示 `Diff is too large to show`（這一批沒有改）。
- **Herdr 執行 mod 的引擎沒有 `TextEncoder`**（Node 底下的單元測試有）：`outputMayBeCut` 自己數 UTF-8 位元組。用 `TextEncoder` 算大小時，重設在實機上當掉，錯誤訊息列出 `git for-each-ref refs/aidea/discarded`。

### 12.31 面板接線、`Drop Commit`、`Undo` 與 `Git Reset` 視窗

- **問題與答案**（`gitview.js`、`gitactions.js`）：點選單項目時 `ask(view, pending, overlay)` 記下 `view.pending`（`{ kind: "reset" | "drop" | "deleteBackup" | "rewordRoot" | "reword" | "squash", token, root, …, at }`；後三種見 12.35、12.36）並用 `openOverlay({ mod: "aidea", kind: "dialog", frame: "none", … })` 開視窗（`Git Reset` 視窗改成 `kind: "window"`，見下）；`view.scripting` 時只記不開。答案寫進 shared：`aidea.reset`（`{ token, mode, at }`）、`aidea.confirm`（`{ token, at }`）或 `aidea.message`（`{ token, message, at }`，12.35）；`takeAnswers` 依 `pending.kind` 選鍵。`GitView.takeAnswers(cx)` 用 `tree.js` 的 `answersDelete` 比對代號與時限，相符就清掉 `pending`，用 `pending.root` 找回 repo，交給 `answerPending`（`reset` 檢查模式後設 `view.resetMode`，再走 `resetFlow`／`dropFlow`／`deleteBackupFlow`）。`takeAnswers` 也在 `render` 裡呼叫，`cx.spawn` 的工作第一段會在這次 render 當中執行，`begin()` 在那裡 `cx.notify()` 會讓工作在進入 `guarded` 之前就中斷，`view.busy` 永遠不解除（實機遇到：狀態列停在 `Running: git reset --soft …`，repo 沒變）；所以 `answerPending` 的工作先 `cx.sleep(1)` 再走流程，同 `takeConfirm`。這個分支新增的流程（`force`、`rebaseOntoFlow`、`dropLocalFlow`、`dropFlow`、`undoFlow`、`resetFlow`、`restoreDiscardedFlow`、`deleteBackupFlow`）把標籤交給 `guarded(view, repo, cx, body, label)`，由它在 try 裡面呼叫 `begin()`，`begin()` 本身出錯也會走到 `finish`；既有的流程仍是先 `begin()` 再 `guarded`。`pending` 存在時它的 repo 不會被快取淘汰（`refresh` 的保留清單）。同時只有一個 `pending`。答案進來時面板被鎖住由 `refusedWhileLocked` 處理：有 `repo.smart` 時寫狀態列，不蓋掉 `Keep Changes`、`Roll Back`；`view.busy` 時也寫狀態列，並記在 `view.busy.refused`（只限同一個 repo），`finish` 在操作結束後把它接回狀態列，因為操作自己的結果會蓋掉訊息區與狀態列；其餘（進行中的操作、備份讀不到）寫訊息區。
- **選單判斷**：`commitMenuState(commit, { ancestor, blocked, inProgress, head, drop })` 多回 `reset` 與 `drop`。`queryAncestry`／`askAncestry` 一次問三件事（祖先、`for-each-ref --contains refs/remotes`、`rev-list --count --merges`），三個都成功才寫 `repo.ancestry[鍵]`（值是 `{ ancestor, protectedBy, mergesAfter }`，呼叫端讀 `.ancestor`），失敗寫進 `repo.ancestryMiss`（只是這一輪的結果，下次右鍵重問）。`protectedIn(names, remotes)` 是純函式，名稱用 `splitRemote` 拆。`refresh` 比對 `refsText`，refs 有變時清掉 `ancestry`、`ancestryMiss`、遞增 `ancestryGen`，進行中的查詢發現世代變了就重問。
- **`Drop Commit`／`Drop Commits`**：`dropChecks(run, { branch, hashes }, isDir)`（`gitflow.js`，單選與多選共用，是 `editChecks(…, kind: "drop")` 的包裝，見 12.34）回 `{ ok: true, oldHead, oldest }` 或 `{ ok: false, reason }`，`reason` 是 `moved`、`not-clean`、`not-ancestor`、`protected`、`merges`、`merge-commit`、`root`、`failed`。指令改成 `rebase -i` 加 sequence editor（12.33），`dropFlow` 因此組 `dropArgs(hashes, oldest)` 回來的 `{ args, env }`，`env` 經 `executeApply` 與 `applyWithChangesSaved` 傳給 `run(args, { env })`，`Stash Changes and Retry` 重跑時帶同一份。`view.pending` 的 `drop` 從 `hash` 改成 `hashes`（一個元素也是陣列）與 `subjects`。`dropFlow` 把 `runApply` 拆出來的 `executeApply`（執行並回傳結果）與 `showApplied`（顯示）串起來，`saved` 為真走 `applyWithChangesSaved`；`showDropped` 決定要不要 `Undo`。`runApply` 也是這兩段串起來的。
- **`undoDrop(run, { oldHead, newHead, branch, base }, isDir)`**：回 `done`、`changed`（分支換了、HEAD 不是 `newHead`、有操作進行中）、`pushed`（丟掉之後被重新接上的最舊提交已經在遠端的 `main` 或 `master` 追蹤分支裡，帶 `protectedBy`；`base` 是最舊被丟掉的提交的父提交，只丟 HEAD 而沒有被重新接上的提交時略過）、`staged`、`failed`。與 `undoRewrite` 共用 `rewrittenProtected`（12.34）。`base` 不是字串（`undefined`、`null`）時直接回 `failed`，不查受保護分支、不動 repo：根提交不能被丟，所以丟提交一定有 `base`，沒有就是 `gitactions.js` 的 `parentOf` 讀不到父提交，不能當作「從整段歷史查」。
- **遠端分支的三選一**：`remoteCheckoutPlan` 在 `ahead > 0` 時回 `{ choose: { local, remote, ahead, localHash, remoteHash } }`（沒有 `steps`），`checkout()` 先看 `choose`，`chooseNotice` 把被點的完整 ref 當 `remoteRef` 一起帶著。`rebaseOntoFlow`（`rebaseOntoArgs(remoteHash, local)`）與 `dropLocalFlow`（`dropLocalPlan(choice)` 交給 `runSteps`，帶 `changed` 字串）都先 `refsUnchanged`。`runSteps` 的訊息在 `plan.moves` 存在時不放 `Smart Checkout`。
- **`Git Reset` 視窗**（`resetview.js`，`view: "reset"`）：`main.js` 在 `p.view === "reset"` 時用 `ResetView`；props 是 `{ view: "reset", token, branch（HEAD 分離時是 null）, head（HEAD 雜湊）, hash, subject, author, mode }`，`width: 560, height: 520`，`kind: "window"`、`key: "aidea-reset"`、`frame: "none"`。只有標題列能拖：標題列以下的內容（說明、選項、按鈕）包在一個 `on_mouse_down("left")` 裡，取焦點後 `stop_propagation()`，同推送視窗。視窗不會被 Herdr 的 Esc 關掉（那只對 dialog 與 popup），Esc 與 Enter 都由視窗自己的 `on_key_down` 處理。視窗不執行 git，只寫 shared 的答案；模式選項列用 `.id()`，選到的列用 `t.selected`，其餘 hover 用 `t.hover`；按鍵處理後 `stop_propagation()`，開啟時與 120 毫秒後各取一次焦點（同 `ConfirmView`）。
- **實機要確認的**（`herdr-app check` 驗不到視窗的畫面與互動）：`resetview.js` 的按鍵名稱（`up`、`down`、單一字母，來自 `editor.js` 與 `search.js` 的用法）與修飾鍵的處理、`on_click` 裡的 `cx.notify()` 是否重繪、視窗在 `pixel-hq` 上開得出來且置中、`Drop Commit` 的確認視窗文字完整顯示、推送之後同一個提交的 `Drop Commit` 變成停用（快取失效）、`s`／`m`／`h`／`k` 與 Enter 的按鍵、拖過之後記住位置與切換 layout 關掉視窗、Herdr 的 `exec` 超過 8 MiB 時 stdout 是否被截斷。
- **2026-12-14／15 已在實機確認**：`Git Reset` 視窗的大小與位置（含 `pixel-hq` 的複製品）、方向鍵與 Esc、滑鼠點選項之後鍵盤仍可用、只有標題列能拖；`on_click` 的 `cx.notify()` 會重繪；`Soft`、`Mixed`、`Keep` 被擋住、`Hard` 的備份與 `Restore Changes`、`Delete Backup`；`Force Checkout`；`Drop Commit` 與 `Undo`；遠端分支的三選一（`Rebase onto Remote` 只試了本地已在遠端之上的情況）。

### 12.32 多選與修飾鍵（change `git-commit-editing`，2026-12-16 的探針結果）

- **狀態**（`repo`，只在記憶體，不寫 localStorage）：`repo.commit` 是焦點提交，詳情欄與檔案 diff 照舊只看它；`repo.picked` 是選取的雜湊，依點擊的先後排列，不變式是「空的，或 `repo.commit` 在其中而且是最後一個」；`repo.anchor` 是 shift 範圍的起點。`pickedOf(repo)`：`picked` 是空的而 `repo.commit` 有值時當作 `[repo.commit]`，選單、git-script、列的底色都經過它，不直接讀 `picked`。
- **規則**：`git.js` 的 `pickClick({ picked, anchor }, hash, { platform, shift }, order)` 回傳新的 `{ picked, anchor, focus }`（`order` 是 `repo.log.commits` 的雜湊順序）。一般點擊（含 alt、ctrl）`picked = [hash]`；cmd 把 `hash` 加到最後或移出，移出後焦點是剩下的最後一個，全部移出時焦點是 `null`；shift 把 `picked` 換成 `anchor` 到 `hash` 之間（含兩端，依 `order`，`hash` 排最後），`anchor` 不在 `order` 裡時等於一般點擊；cmd-shift 同 shift 但加進原本的選取。焦點變了才呼叫 `selectCommit`（讀詳情、清掉 `repo.file`），所以一般點擊與以前完全相同；一般點擊已經有焦點的那一列時不再重讀詳情、不清檔案的反白。清單從頭重讀（`loadLog(…, true)`）時，`pickRetain` 只留仍在清單裡的雜湊。
- **修飾鍵怎麼拿到**：gpui-kit 虛擬清單的 `on_item_click` 只給 `(key, cx)`，沒有修飾鍵，列裡也不能註冊 handler。做法是清單外層容器的 `on_mouse_down("left")` 記下 `e.modifiers` 的 `platform` 與 `shift`（`view.downMods`），`on_item_click` 用 `takeDownMods()` 取用一次、用完清掉。右鍵的 `on_item_secondary_click` 不經過左鍵的按下事件。
- **探針結果**（Kay 在 `pixel-hq` 上以探針版實機量到；探針已拿掉，這一段取代 tasks 1.4 原本要寫的紀錄）：
  - 清單外層容器的 `on_mouse_down("left")` 對列上的按下會觸發，而且在 `on_item_click` 之前約 100 ms；事件順序固定是 DOWN → ITEM。
  - DOWN 的 `modifiers`：一般 `----`、cmd `P---`、shift `-S--`、cmd-shift `PS--`（依序是 platform、shift、control、alt），`click_count` 是 1。四種點法之後 `on_item_click` 都照常到，沒被清單或 Herdr 攔走。
  - 使用者可能在 ITEM 之前就放開修飾鍵（實測 DOWN `P---` → 修飾鍵變成 `--` → ITEM），所以一律取 DOWN 那一刻的，不取 ITEM 當下的。
  - 右鍵：`on_item_secondary_click` 每次都到（帶 hash 與 event），不觸發左鍵的 DOWN 與 ITEM。
  - 根節點的 `on_modifiers_changed` 收得到（`P-`、`PS`、`-S`、`--`），所以備案 B（根節點持續記修飾鍵）可行，但不需要；D1 的主案（外層 `on_mouse_down`）沒有降級。備案 B 的限制（面板沒有焦點時先按住 cmd 再點，第一次讀不到）因此沒有寫進已知問題。
  - 提交訊息視窗：props 傳 204,855 字元（約 200 KiB）成功，`Textarea` 顯示正常。
  - `Textarea` 的按鍵：`Enter` 先觸發 `change`（插入換行）再 `submit { secondary: false, shift: false }`；`Shift+Enter` 先 `change`（插入換行）再 `submit { shift: true }`；`Cmd+Enter` 先 `change`（也插入一個換行）再 `submit { secondary: true }`；`change` 與 `submit` 在同一毫秒、`change` 在前。`Esc` 沒被 `Textarea` 吃掉，視窗根節點的 `on_key_down` 收到 `keystroke "escape"`；`Enter` 類的按鍵不會到根節點的 `on_key_down`。`gpui-kit.d.ts` 沒有 `capture_key_down`。
  - 選定：`OK` 的快捷鍵用 `submit` 的 `secondary === true`，`Esc` 用根節點的 `on_key_down`。因為 `Cmd+Enter` 會先插入換行，視窗在每次 `change` 記下前一個值，`secondary` 的 `submit` 取前一個值當訊息（12.35）。
- **畫面**：`commitRow` 的底色在 `pickedOf(repo)` 裡就用 `t.selected`，焦點那一列不另外標；詳情欄在選取兩個以上時多一行 `<n> commits selected`（`t.dim`），為了放這一行，詳情欄與它的本體改成 `flex_1`（`detailBody`）。
- **右鍵**：`on_item_secondary_click` 收到的列在 `pickedOf(repo)` 裡就保持選取，`menuTarget = { kind: "commit", hash, hashes: pickedInOrder(repo) }`（`hashes` 依清單順序）；不在選取裡時先照一般點擊改成只選那一列。這是與以前不同之處：原本右鍵不改選取。
- **選單**（`menuItems`）：單選時 `Reset Current Branch to Here…`、`Checkout Revision`、`New Branch from <短雜湊>…`、`Cherry-Pick`、`Revert Commit`、`Edit Commit Message…`、`Drop Commit`；多選時前五項、`Drop Commits`、`Squash Commits…`。單選的狀態來自 `commitMenuState`（已有的欄位不動，多回 `reword`；多選時前五項是 `single` 的 `Select a single commit`），多選的 `drop`、`squash` 來自 `selectionMenuState(shape, answer, { blocked, inProgress, head })`，`shape` 是 `selectionShape(commits, picked)` 對 `repo.log.commits` 已載入的父提交同步算出的 `{ merges, roots, adjacent, newest, oldest }`（`adjacent` 為真的條件：每個選取恰好一個父提交、父提交彼此不同、恰好一個選取的父提交不在選取裡）。多選的查詢是 `queryAncestry` 接受雜湊陣列（`askSelection`，鍵 `<HEAD 雜湊>:<依清單順序以逗號連接的雜湊>`），最多四個指令，順序與短路規則見 `docs/spec.md` GP-138；`editChecks` 動手前向 git 重查父提交（`git rev-list --no-walk --parents <選取…>`，`parseParents`）再交給同一個 `selectionShape`。
- **`repoKeep(repos, { busyRoot, pendingRoot })`**（`git.js`）：`GitView.show` 淘汰 repo 物件（`MAX_WORKSPACES` 是 8）時保留的集合：`r.smart`、正在執行的、`pending` 的、有 `r.draft` 的都留。

### 12.33 `Drop Commits`：sequence editor 與每個 `-c` 的理由

丟提交（單選與多選走同一條）是一次 `git rebase -i`，由 sequence editor 把要丟的提交那幾行從待辦清單刪掉：

```
git -c rebase.missingCommitsCheck=ignore -c rebase.abbreviateCommands=false -c core.commentChar=# \
    -c rebase.instructionFormat=%s \
    rebase -i --empty=drop --no-autosquash --no-rebase-merges --no-update-refs --no-autostash <最舊>^
```

環境變數（`dropArgs` 回的 `env`，經 `run(args, { env })` 傳入）：`AIDEA_DROP=<要丟的完整雜湊，以空白分隔>`；`GIT_EDITOR=true`（待辦清單只剩 `pick`，不會開編輯器；以防萬一不卡住）；`GIT_SEQUENCE_EDITOR=<DROP_EDITOR>`，那一行是 `git.js` 的常數：

```sh
f() { awk -v drop="$AIDEA_DROP" 'BEGIN { n = split(drop, d, " ") } /^pick / { for (i = 1; i <= n; i++) if (length($2) >= 4 && index(d[i], $2) == 1) { hit++; next } } $0 !~ /^#/ && $0 !~ /^[ \t]*$/ { kept++; if ($0 !~ /^pick /) bad++ } { print } END { if (bad || hit != n) exit 3; if (kept == 0) print "noop" }' "$1" > "$1.aidea" && mv "$1.aidea" "$1"; }; f
```

git 以 `sh -c '<值> "$@"' <值> <待辦清單的路徑>` 執行它。不寫任何腳本檔：程式整段在變數裡，`exec` 傳給 `env` 的是參數，不經過 shell 的引號處理。`awk` 以待辦清單裡的短雜湊比對要丟的完整雜湊的開頭（git 寫的短雜湊在 repo 裡唯一）；刪掉的行數不等於要丟的個數，或留下來的步驟有 `pick` 以外的指令，就以 3 結束，git 放棄這次 rebase；全部刪光時寫 `noop`（否則 git 會以 `nothing to do` 結束）。

每個設定擋一個使用者設定（都實測過，git 2.50.1）：

- `rebase.missingCommitsCheck=ignore`：設定是 `error` 時，刪掉行會讓 git 停在 rebase 中途、HEAD 分離在 `<最舊>^`，等使用者 `--edit-todo`。命令列的 `-c` 蓋過 repo 的設定。
- `rebase.abbreviateCommands=false`：設定為真時待辦清單寫 `p`；`awk` 只認 `pick`，會放棄，而且停在衝突時剩下的待辦清單會是 `p`，`rebaseProgress` 只認 `pick`，提示列就沒有按鈕。
- `core.commentChar=#`：設定是 `;` 時說明行以 `;` 開頭，`awk` 會把它們當成留下來的步驟，丟不了任何提交。
- `rebase.instructionFormat=%s`：這個設定的值會照原樣寫進每個 `pick` 行，值裡有換行時就多出步驟。實測設成 `%s%nexec printf RAN > marker` 時，沒有這個 `-c` 的丟提交結束碼 0，但跑了兩次 `exec`、工作目錄多出 `marker`。帶了之後待辦清單是 `pick <短雜湊> # <主旨>`；`awk` 遇到 `pick` 以外的指令就放棄是第二道防線。
- `--empty=drop`：`rebase -i` 預設是 `--empty=stop`，與原本非互動的 `--onto` 不同。實測 A 新增 `x.txt`、B 刪掉它、C 再加回同樣內容、D 新增 `y.txt`，丟掉 B：不帶時 C 變成空的，git 停在 rebase 中途；帶了之後略過 C，結果是 A、D。原本就是空的提交（`--allow-empty`）兩種都保留。
- `--no-autosquash`：`rebase.autoSquash=true` 時 `-i` 會把 `fixup! …` 的提交搬到目標後面改成 `fixup`，歷史被重排、提示列也不認 `fixup`。
- `--no-rebase-merges`：`rebase.rebaseMerges` 會讓待辦清單出現 `label`、`reset`、`merge`。
- `--no-update-refs`：`rebase.updateRefs=true` 時會一起移動指向這些提交的其他分支，`Undo` 放不回去。這一條同時解掉上一批「`rebase.updateRefs=true` 時其他分支被移動」的待處理項目。
- `GIT_SEQUENCE_EDITOR` 蓋過 `sequence.editor` 設定（實測設成 `false` 時仍用變數的值）。

實測：丟兩個不相鄰的提交完成；只丟 HEAD 時寫 `noop`；要丟的雜湊不在待辦清單裡時 `awk` 以 3 結束，git 回 `error: there was a problem with the editor`、結束碼 1，分支、HEAD、工作目錄不變，沒有 `rebase-merge` 資料夾；停在衝突時 `done` 的最後一行是 `pick <完整雜湊> # <主旨>`，`git-rebase-todo` 只剩 `pick` 行，所以 `rebaseProgress` 的 `controls` 為真，`Continue`／`Skip`／`Abort` 可用；工作目錄有未提交的修改時與以前相同的 `error: cannot rebase: You have unstaged changes.`，沒有留下 rebase 狀態，所以 `blockedBy` 與 `Show Files`／`Stash Changes and Retry` 照常接手。

單選也走同一條：帶 `--empty=drop` 後單一提交的結果與以前的 `--onto <雜湊>^ <雜湊>` 相同（實測），但單選也得到 `--no-update-refs` 與上面那些設定的保護，而且只有一條要測。狀態列的說明從整串指令改成 `Dropping commit`／`Dropping commits`（顯示成 `Running: Dropping commit…`），因為指令前面多了四個 `-c`；訊息區被擋住時顯示的指令仍是實際的參數。完成訊息 `showDropped`：標題 `Dropped <n> commits`（單選 `Dropped 1 commit`），內文每個主旨一行，最多 10 行（`dropNoticeLines`），`Undo` 的條件與以前相同（當場完成、沒有留下待處理的備份）；檢查不通過的標題單選 `Could not Drop Commit`、多選 `Could not Drop Commits`。依賴 `sh`、`awk`、`mv`：macOS 內建；找不到時 git 回報編輯器失敗，什麼都沒變。

### 12.34 用 git 物件改寫提交（`gitflow.js`，改訊息與壓縮共用）

做法等同 JetBrains 的記憶體路徑：新的提交 = 同樣的樹、父提交、作者，換掉的只有訊息（或壓縮的範圍）；它之後第一父提交鏈上的每個提交用同樣的樹、作者、訊息，接到新的父提交上重做一次；最後才移動分支。工作目錄與索引從頭到尾不碰。行為與字串見 `docs/spec.md` GP-142 至 GP-147。

- **讀提交**：`git cat-file commit <雜湊>`，原始的物件內容（不經過 mailmap、不重新編碼）。`parseCommitObject(text)` 回 `{ tree, parents, author: { name, email, when }, authorLine, headers, message }`：標頭到第一個空行為止，以空白開頭的行是上一個標頭的延續（`gpgsig` 是多行的，`headers` 是 `[{ name, value }]`），`when` 是 `"<秒> <時區>"`，`message` 是空行之後的全部原文。
- **拒絕**（`rewriteBlock(parsed, hash)`，回原因或 `null`，任何一個提交不通過整個操作不做）：標頭除了 `tree`、`parent`、`author`、`committer`、`gpgsig`、`gpgsig-sha256` 之外還有別的；訊息或 `author` 那一行含 `\0` 或 U+FFFD（`exec` 把非 UTF-8 的位元組解成 U+FFFD，原文已經救不回來）；訊息不以換行結尾；訊息超過 256 KiB（`MESSAGE_LIMIT`，UTF-8 位元組，用 `utf8Length` 逐字算）。作者行要另外擋，因為下面的逐一比對比的是解碼後的字串：實測作者名稱是 Latin-1 的 `Andr\xe9`、訊息是 UTF-8 的提交，解碼後的名稱以 `GIT_AUTHOR_NAME` 交給 `commit-tree`，寫出的是 `Andr\xef\xbf\xbd`，新舊 `author` 行解碼後相同、原始位元組不同。
- **組新的提交**：`git commit-tree <樹> [-p <父>]… -m <訊息> [-S]`，作者以 `GIT_AUTHOR_NAME`、`GIT_AUTHOR_EMAIL`、`GIT_AUTHOR_DATE=@<秒數> <時區>` 傳入（`run(args, { env })`），提交者照 git 的設定。訊息走參數（`exec` 沒有 stdin）：實測 `env git commit-tree -m <900 KiB 的訊息>` 成功、逐字相同，1100 KiB 時 `E2BIG`（`getconf ARG_MAX` 為 1048576）；上限訂在 256 KiB，留給環境變數與其他參數。每做出一個就 `cat-file commit` 讀回來比對樹、父提交、`author` 那一行（逐字）、訊息（逐字）；實測 git 會修掉名字前後的特殊字元（`GIT_AUTHOR_NAME=" Ann"` 寫出來是 `Ann`），靠這一步擋下來。`commit-tree -m` 只在訊息結尾沒有換行時補一個，其餘逐字保留（含 `\r\n` 與行中的 `\r`，實測），所以以換行結尾的訊息都能原樣重做。
- **設定**（`rewriteSettings`，建任何物件之前讀）：`commit.gpgSign`（`git config --type=bool --get`，為真時每個 `commit-tree` 帶 `-S`；實測 `commit-tree` 本身不看這個設定；結束碼 1 當作假，其他結束碼是讀取失敗）；`i18n.commitEncoding`（有設定而且不是 `utf-8`／`utf8` 就拒絕：實測 `commit-tree` 會照這個設定寫 `encoding` 標頭，但參數裡的訊息是 UTF-8，標錯編碼）；`git version`（`parseGitVersion`、`versionAtLeast` 與 2.40.0 比較，見 `docs/spec.md` GP-146）。`commit-tree -m` 不刪 `#` 開頭的行（實測），所以不需要處理 `core.commentChar`。
- **共用的檢查**（`editChecks(run, { branch, head, hashes, kind }, isDir)`，`kind` 是 `reword`、`squash`、`drop`）：1. 目前 HEAD 是 `branch` 而且雜湊等於 `head`（`head` 是 `null` 或沒給、而 `kind` 不是 `drop` 時一律 `changed`；丟提交不傳 `head`，只比對分支名稱）；2. `freshStart`；3. `rev-list --no-walk --parents` 重查父提交，再交給 `selectionShape`，依序檢查合併提交（改訊息時 HEAD 本身除外）、第一個提交（只對壓縮與丟提交）、不在 HEAD 的歷史裡（單選 `merge-base --is-ancestor`；多選 `rev-list --count <選取…> ^<HEAD>`，再 `merge-base --octopus` 確認在同一條線上）、受保護分支（`for-each-ref --contains` 加 `git remote`，經 `protectedIn`）、最舊之後的合併提交、壓縮要相鄰；4. `chain`（只對改訊息與壓縮）：`git rev-list --first-parent --reverse <最新的選取>..<HEAD>`。`reason` 是 `changed`（丟提交是 `moved`）、`not-clean`、`merge-commit`、`root`、`not-ancestor`、`protected`、`merges`、`not-adjacent`、`failed`。
- **移動分支**：全部做完、確認新 HEAD 的樹與原本 HEAD 的樹相同之後，寫對照表的暫存檔，再 `startsFrom` 確認一次起點（HEAD 仍指著 `branch`、雜湊仍是原本的 HEAD、`freshStart` 通過），緊接著 `git update-ref -m "agita: Edit Commit Message"（壓縮是 "agita: Squash Commits"、`Undo` 是 "agita: Undo"） refs/heads/<分支> <新 HEAD> <原本的 HEAD>`。實測第三個參數（舊值）不符時 git 拒絕並說出現在的值，分支不動；成功時 HEAD 的 reflog 也記一筆。`update-ref` 只比對它要改的那個 ref 的雜湊：實測 `main` 在 B 時 `git switch -c other`（`other` 也在 B），`update-ref refs/heads/main <B2> <B>` 結束碼 0、`main` 被移到 B2、目前分支是 `other`；`main` 上開始合併（`MERGE_HEAD` 存在）之後 `update-ref` 同樣成功。所以要靠上面那次再確認，它與 `update-ref` 之間仍有一小段時間（KI-66）；`exec` 沒有 stdin，不能用 `update-ref --stdin` 的 `verify`；換成更新 `HEAD` 也不行（另一個分支剛好在同一個提交時會改到它）。
- **`update-ref` 結果不明**（`swapBranch`）：實測 `reference-transaction` hook 在 `committed` 階段停住時，呼叫端在逾時後中止 git（結束碼 142），分支已經是新的雜湊；審查實測 hook 在 `committed` 階段把分支再移到第三個提交、然後以 `SIGTERM` 結束 `update-ref`，呼叫端拿到非 0，重讀是第三個提交，reflog 先有 `agita: …` 再有移到第三個提交的那一筆，也就是比對交換其實成功了。所以結束碼是 0 才直接算完成；其餘一律先重讀 `git rev-parse --verify --quiet refs/heads/<分支>`，只看重讀的值：原本的 HEAD → `failed`；新 HEAD → `done`（帶 `updateRef` 指令與原文）；第三個值或重讀失敗 → `uncertain`（帶 `current`、`failed`、`rereadFailed`）。先比原本的 HEAD 再比新 HEAD，因為新 HEAD 可能等於原本的 HEAD（只改 HEAD、訊息整理後相同、提交者與時間也相同時，`commit-tree` 寫出同一個雜湊）。`undoRewrite` 同一條規則，角色對調。
- **對照表與暫存檔**：`rewriteMap(replaced, replacement, chain)` 組出一行一個 `<舊> <新>` 的文字。`exec` 沒有 stdin，所以寫成 `<git rev-parse --absolute-git-dir>/aidea-rewritten-<token>`（經 `io.write`，要絕對路徑；`token` 是 `view.pending` 的代號），在提交鏈建好、樹比對通過之後、再確認起點之前寫；寫不了就 `failed`，分支還沒動，不必善後。之後不論結果都在 `finally` 以 `sh -c 'exec rm -f -- "$1"' sh <檔案>` 刪掉；刪不掉不影響結果。
- **notes 與 hook**（只在 `done` 時，`afterMove`）：`sh -c 'exec git notes copy --for-rewrite=rebase --stdin < "$1"' sh <檔案>`（`git notes copy --stdin` 只從 stdin 讀，所以經 `sh` 導進去；git 自己照 `notes.rewriteRef`、`notes.rewrite.rebase`、`notes.rewriteMode`、`GIT_NOTES_REWRITE_REF` 決定要不要複製，面板一律執行、不解析；實測有設時新的提交帶著舊提交的 note，沒設時什麼都不做、結束碼 0）；再 `git hook run --ignore-missing --to-stdin=<檔案> post-rewrite -- rebase`（實測 hook 收到參數 `rebase`、stdin 是對照表，照 `core.hooksPath` 找，沒有 hook 時不帶 `--ignore-missing` 是結束碼 1，帶了是 0）。`--to-stdin` 從 git 2.40.0 才有（對 git 原始碼 `builtin/hook.c` 逐個 tag 查：v2.36 至 v2.39 沒有，v2.40 起有）。早於 2.40 或讀不出版本號時，在動任何東西之前查 hook：`git rev-parse --git-path hooks/post-rewrite`，再 `sh -c 'test -f "$1" && test -x "$1"' sh <路徑>`；結束碼 0 拒絕、1 照常（hook 略過）、其他是讀取失敗。實測 `commit-tree` 與 `update-ref` 都不跑 `post-rewrite`、不複製 notes，所以由面板自己跑。兩者失敗都不回滾，`done` 多帶 `notes`、`hook`（`null`，或失敗的指令與原文）。
- **執行環境**：`rewordCommit`、`squashCommits` 的第三個參數是 `io = { isDir, sh, write }`。`sh(args)` 由 `gitactions.js` 以 `exec("env", ["LC_ALL=C", "sh", ...args], { cwd: repo.root, timeout: OP_TIMEOUT })` 提供，與 `gitRunner` 同一個工作目錄、同樣不丟例外（啟動失敗或逾時是結束碼 -1）；`write` 是 `writeTextFile`。測試傳入 node 版的 `sh` 與 `write`，帶與 `makeRun` 相同的隔離環境（`tests/gitflow.test.mjs` 的 `ENV`）加 `GIT_AUTHOR_NAME`、`GIT_AUTHOR_EMAIL`、`GIT_COMMITTER_NAME`、`GIT_COMMITTER_EMAIL`（`t`、`t@t`），因為 `makeRun` 的身分是 `-c user.name=t -c user.email=t@t` 參數，`sh` 裡的 git 拿不到。
- **`undoRewrite(run, { branch, oldHead, newHead, base }, isDir)`**：`startsFrom`（`changed`／`failed`）→ `rewrittenProtected`（最舊被改寫的提交是 `git rev-list --reverse --first-parent <base>..<newHead>` 的第一行，`base` 是 `null` 時不帶 `<base>..`；沒有任何一行時略過；對它跑 `for-each-ref --contains`，在受保護分支裡回 `pushed`）→ 兩邊的樹相同 → 再 `startsFrom` → `swapBranch(newHead → oldHead)`。回 `done`、`changed`、`pushed`、`failed`、`uncertain`。實測 `reset --keep` 在兩邊樹相同時仍會把索引改回提交的內容，只存在索引裡的版本會不見，這裡不用它；`Undo` 不跑 hook、不動 notes（與 `git reset` 相同）。

### 12.35 提交訊息視窗（`messageview.js`）與 `aidea.message`

- **開法**：`openOverlay({ mod: "aidea", kind: "window", key: "aidea-message", frame: "none", width: 600, height: 420, props: { view: "message", token, title, label, message } })`；`main.js` 在 `p.view === "message"` 時用 `MessageView`。與 `ResetView` 相同：只有標題列（標題與右上的 `Esc`）能拖，拖過之後 Herdr 依 key 記住位置（KI-57）；根節點用 `track_focus(this.handle)`：沒有可以接焦點的根節點時，按標題列（沒有被擋下、留給 Herdr 拖視窗的那一下）會讓後面的窗格拿走焦點，鍵盤就跑到那個終端機（2026-12-16 實機看到）。與 `ResetView` 不同的一點：焦點要留在 `Textarea` 而不是根節點，所以根節點與標題列以下的內容的 `on_mouse_down("left")` 都呼叫 `keepFocus`（`state.focus()`，60 ms 後再一次，蓋過根節點因為這次按下取得的焦點），標題列以下另外 `stop_propagation()`。視窗不會被 Herdr 的 Esc 關掉（那只對 dialog 與 popup）。
- **`Textarea`**（gpui-kit 的 `TextareaState`／`Textarea`，這個 repo 第一次用）：`init` 裡 `TextareaState.new({ value: p.message })`（不能在 `render` 建立）、`set_soft_wrap(true)`，元素用 `.flex_1().min_h(0)` 給高度（不給高度只有一行）；`init` 裡 `state.focus()`，再 `set_selected_range({ start: 0, end: 0 })`（游標在開頭），`cx.timer.after(120, …)` 再取一次焦點，防止視窗剛開時焦點被拿走；`on("change")` 記下 `previous` 與 `current` 並 `cx.notify()`，讓 `OK` 的停用跟上；`on("submit")` 在 `e.secondary === true` 時以 `previous` 當答案（`Cmd+Enter` 先插入一個換行才送出，見 12.32 的探針結果）；`Esc` 由根節點的 `on_key_down` 收（`keystroke === "escape"`）；關閉時 `state.release()`。`release()` 在 `closeOverlay` 之前，所以 `render` 開頭在 `this.done` 時回傳空白的 `div()`，不再碰已釋放的 `state`。
- **`OK` 的條件**：`cleanMessage(value) !== ""` 而且 `utf8Length(value, MESSAGE_LIMIT + 1) <= MESSAGE_LIMIT`；超過時輸入下方顯示 `The message is longer than 256 KB.`。props 的大小沒有文件上限（`herdr.d.ts` 與 Herdr 的 `AGENTS.md` 沒寫，`shared.json` 是整份原子寫入）：預設訊息超過 256 KiB 時仍照樣傳入，使用者要縮短才能按 `OK`；200 KiB 的 props 已實機確認可行。
- **答案**：`OK` 時 `setShared("aidea.message", { token, message: state.value(), at: Date.now() })` 並關閉；`Cancel` 與 `Esc` 寫 `message: null`；`token` 是空的就不寫。面板的 `takeAnswers` 依 `pending.kind` 選鍵：`reset` 讀 `aidea.reset`，`reword`、`squash` 讀 `aidea.message`，其餘讀 `aidea.confirm`；答案的 `message` 是 `null` 當作 `Cancel`（`pending.reopened` 時經 `clearDraft` 清掉草稿，否則不做事）；不是字串也不是 `null`、或超過 256 KiB 當作沒有答案（`view.pending` 已清）。面板自己 `cleanMessage`，視窗交的是 `Textarea` 的原文。
- **`cleanMessage(text)`**（`git.js`，照 `git commit -F` 的預設整理）：每行去掉結尾的空格、`\t`、`\r`（git 的 `isspace` 只認這幾個與 `\n`；實測 `git stripspace` 保留行尾的 `\v`、`\f`），連續的空行併成一行，去掉開頭與結尾的空行，結尾補一個換行；全部是空白時回傳空字串；`#` 開頭的行保留。`tests/gitflow.test.mjs` 對一組固定的輸入與 `git stripspace` 逐字比對。
- **`aidea.message` 的清理**：shared 的值會存進 `shared.json` 並跨重啟保留，所以不能只靠「接到答案」（面板重載或 Herdr 關掉時 `view.pending` 已不在，`takeAnswers` 在沒有 `pending` 時直接返回；`pending` 換成別的問題或答案過了 20 秒，`answersDelete` 也一直不成立）。`messageSweep(answer, now)` 決定要不要清：答案不是 `null`，而它不是物件、沒有字串的 `token` 或數字的 `at`，或 `now - at` 已達 `MESSAGE_TTL`（20 秒）。接到答案時：`answerPending` 在 `afterRender` 的 `await cx.sleep(1)` 之後重新讀 `aidea.message`，只在 `clearIfSame(現在的值, 接到的答案)` 為真（接到的答案的 `token` 是字串、`at` 是數字，現在的值是物件，兩者的 `token` 與 `at` 都相同）時 `setShared("aidea.message", null)`；`sleep(1)` 只是最短的等待，不是互斥，接到之後、清掉之前另一個面板的視窗可能已經寫進自己的答案，這時現在的值不同，留著給那個面板接。沒人接的答案：面板的 `init` 與 `tick`（不是 `render`）呼叫 `sweepMessage`：`messageSweep` 為真時再讀一次，對再讀到的值重跑 `messageSweep`，仍然要清才清成 `null`，再讀與清除之間不 `await`；20 秒內的答案不清（可能是另一個面板在等的）。git-script 的 `message` 步驟不經過 shared，交給 `answerPending` 的是 `{ message }`，沒有 `token` 與 `at`，所以不會清掉 shared 裡別人的答案。

### 12.36 改訊息與壓縮的面板接線、草稿與 `Reopen Message…`

- **點選單項目**：`Edit Commit Message…`（只在單選時出現）：第一個提交先開確認視窗（`view.pending = { kind: "rewordRoot", … }`，`Editing Initial Commit`、`Continue`／`Cancel`），`Continue` 之後才接下面；讀原訊息（`git cat-file commit`，經 `parseCommitObject` 與 `rewriteBlock`，不取鎖），讀取失敗或被擋：訊息區 `Could not Edit Commit Message` 加原因，不開視窗；`repo.smart` 或 `view.busy` 時（`refusedWhileLocked` 寫狀態列的那兩種）改寫 `repo.status`，不蓋掉 `Keep Changes`／`Roll Back` 的訊息或執行中操作的結果（`refusedToRead`）。`Squash Commits…` 讀每個選取的原訊息，預設訊息 `squashMessage(messages)`（輸入順序是清單順序，最新的在最前面）。開視窗的標籤 `Edit message for commit <短雜湊> by <作者名稱>`、`Edit message for squashed commit`。
- **序號**（`view.prepareSeq`、`view.preparing`）：讀的過程是非同步的，所以開始時 `prepareSeq` 加一、記下 `seq`、`view.preparing = seq`；`ask` 也會把 `prepareSeq` 加一；讀完時（`finally`）只在 `view.preparing === seq` 時把它清成 `null`，不會清掉後來那次讀取的標記。開視窗的條件是 `prepareSeq === seq`、提交訊息視窗沒開著（`messageOpen(view)`：`view.orphaned` 有值，或 `view.pending?.kind` 是 `reword` 或 `squash`；被取代但還開著的視窗也算，否則第二個視窗會用同一個 overlay key `aidea-message`，蓋掉第一個打的字或讓 `pending` 卡住）、面板沒被鎖住（`locked`，含有操作進行中）：期間又點了一次、問了別的問題（`ask` 把序號加一），或另一個提交訊息視窗還開著，這次就不開。不看 `view.pending` 本身：確認視窗與 `Git Reset` 視窗的 `Cancel`／`Esc` 只 `closeOverlay`、不寫答案，`view.pending` 會一直留著，用它擋的話取消任何一個確認視窗之後這三個項目都開不了窗。git-script 的等待看 `view.preparing`（12.12）。
- **答案之後**（`rewriteFlow`，依 `pending.kind` 選 `REWRITE` 表裡的字串，在 `guarded(…, "Rewording")`／`"Squashing"` 裡，狀態列 `Running: Rewording…`／`Running: Squashing…`）：面板被鎖住時拒絕，標題 `Could not Edit Commit Message`／`Could not Squash Commits`，下一行 `An operation is in progress. Nothing was changed.`（`refusedWhileLocked`，多收一個 `actions` 參數：寫進 `repo.notice` 的那一種（有操作進行中）帶上 `Reopen Message…`；寫進 `repo.status` 的兩種（`Keep Changes`／`Roll Back` 等著、面板在執行別的操作）不動那則訊息，草稿等訊息區空出來後由 `Commit message not applied` 那一列拿回）；否則呼叫 `rewordCommit`／`squashCommits`，把結果翻成訊息（表格見 `docs/spec.md` GP-142 至 GP-147）。`request.head` 取面板最後讀到的 `repo.head`，過期就是 `changed`（草稿留著）。`Undo`（`undoRewriteFlow`，`showRewritten` 組的按鈕）記著 `{ branch, oldHead, newHead, base }`，完成訊息與 `Undo` 的字串依操作種類選（`reword` 與 `squash` 各一組）。
- **草稿**：`repo.draft = { kind, message, request, title, label, action }`，`request` 是原本的請求（分支、HEAD、`hash` 或 `hashes`），`action` 是 `{ id: "reopen", label: "Reopen Message…", safe: true, run }`。完成以外的結果都留（含面板被鎖住；`keepDraft` 寫進 `repo.draft`，`rewriteFlow` 丟出例外時也先留）。留草稿的失敗訊息帶 `action`；那則訊息被關掉或換掉之後，`repo.draft` 還在而 `repo.notice` 是 `null` 時，`shownNotice(repo)` 回 `draftNotice(repo)`，是一列 `Commit message not applied`（`info`，`closable: false`，沒有 `✕`：它不存在 `repo.notice`，`✕` 清掉 `repo.notice` 之後同一列會馬上再畫出來，是沒有作用的按鈕）。`renderNotice`、`noticeButtons` 與 git-script 的快照都經過 `shownNotice`。
- **`Reopen Message…`**：標 `safe: true`，按下只讀目前的分支與 HEAD、開視窗，不寫 repo；開窗條件只看 `view.busy` 與 `messageOpen(view)`，不用 `locked`（它含 `inProgress` 與 `repo.smart`，用了會讓按得下去的按鈕在有操作進行中時點了沒反應）；與上面的序號共用 `prepareSeq`／`preparing`。讀到的 HEAD 是分支：`view.pending = { kind: draft.kind, token, root, request: { ...draft.request, head: <目前的 HEAD 雜湊> }, reopened: true, at }`；HEAD 分離或讀取失敗：`request.head` 是 `null`，視窗照樣開。對象與分支照草稿原本的，不看面板現在選了什麼。按 `OK` 走第一次的同一條流程，`editChecks` 對重新打開時讀到的 HEAD 與原本的選取重跑全部檢查。處理函式開頭先看 `repo.draft`，已經是 `null` 就不做事（防呆）。
- **清掉**：只有兩種：重新打開後的操作成功；重新打開的視窗按 `Cancel`（含 `Esc`，答案 `message: null`）。都經 `clearDraft(repo)`：`repo.draft = null`，再把 `repo.notice` 換成 `withoutAction(repo.notice, "reopen")`（`notice` 是 `null` 或沒有這個按鈕時原樣回傳；有的話回傳去掉它的新物件，標題、內文、其他按鈕與 `closable` 不變，不改動傳入的物件）。第一次打開的視窗按 `Cancel` 不碰草稿。
- **被取代的提交訊息視窗**（`view.orphaned`）：提交訊息視窗開著時 `ask` 記下新的問題，`view.pending` 被換掉，那個視窗的答案原本沒人接、20 秒後被 `sweepMessage` 清掉，打的訊息無聲消失。所以 `ask` 在舊的 `pending` 是 `reword`／`squash` 而且不是 `view.scripting` 時，先把它存進 `view.orphaned`（只留最後一個；舊的 `pending` 不是訊息視窗時不動既有的 orphan）。git-script 不開視窗，在那裡記下的 orphan 永遠等不到答案，又會擋住之後所有的訊息視窗，所以不記。`GitView.takeAnswers` 開頭呼叫 `takeOrphan`：讀 `aidea.message`，交給 `git.js` 的純函式 `orphanAnswer(orphaned, answer, now)`：代號不符、沒有 `token`／`at` 回 `null`（繼續等）；過了 `MESSAGE_TTL` 回 `expire`（忘掉 `view.orphaned`，答案留給 `sweepMessage`）；`message` 是 256 KiB 以內的字串回 `draft`，其餘（`null`、不是字串、太長）回 `discard`。後兩種先清掉 `view.orphaned` 再交給 `gitactions.js` 的 `answerOrphaned`，它在 `afterRender` 之後照 `clearIfSame` 清 shared，`draft` 時 `keepDraft`（不執行改寫：面板已經在處理別的問題），`message` 是 `null` 而那個視窗是 `Reopen Message…` 開的就 `clearDraft`（同 D11 的清掉規則）。`tick` 裡 `takeAnswers` 在 `sweepMessage` 之前，所以剛過期的答案仍會被看到、`view.orphaned` 跟著忘掉。`view.orphaned` 在視窗按 `OK` 或 `Cancel` 之前讓 `messageOpen` 為真；視窗被 Herdr 關掉而沒有寫答案時（切換 layout、重啟）會一直擋住，直到面板重新載入。
- **多選的點擊與右鍵**：見 12.32。**兩個 repo 各一份草稿**：每個 repo 有自己的 `repo` 物件，所以不互蓋；同一個 repo 只留一份，新的失敗蓋掉舊的。
- **實機結果**（2026-12-16，`pixel-hq`，丟棄式 repo）：git-script 與 Kay 親手試過的項目寫在 `docs/spec.md` GP-137 到 GP-151 各條的括號裡。仍沒有試的：超過 256 KB 的提示、linked worktree（git-script 讀不到 `.git` 是檔案的 repo 的腳本檔）、舊版 git、各種拒絕與結果不明、被取代的視窗按 `OK` 留成草稿。

### 12.37 本地分支的刪除與改名：與 JetBrains 的差異（change `git-branch-ops`）

JetBrains 的做法查自 intellij-community master（2026-12-23）：`GitDeleteBranchOperation.java`、`GitRenameBranchOperation`、`GitNewBranchDialog.kt`、`GitRefNameValidator`、`GitBranchValidator.kt`、`intellij.vcs.git.backend.xml`、`GitBundle.properties`；git 的訊息與結束碼在 git 2.50.1 上實測。行為規格是 `docs/spec.md` 的 GP-152 至 GP-160。

| JetBrains | 這裡 | 原因 |
| --- | --- | --- |
| 未合併的分支直接強制刪除，之後在通知上提供 `View Commits` 與 `Restore` | 先開確認視窗列出未合併的提交，按 `Delete` 才刪；刪除後照樣有 `Restore` | Kay 2026-12-23 決定：只有訊息區的一行字不夠明顯。視窗的文字改寫自 JetBrains 刪除後那個視窗（`Branch Was Not Fully Merged`）的原文，改成現在式 |
| 完成是 IDE 的通知 | 刪除用訊息區（有 `Restore` 按鈕），改名用狀態列 | 面板既有的慣例：有按鈕的結果在訊息區，沒有的在狀態列 |
| 通知上有 `Delete Tracked Branch` | 沒有 | 刪遠端分支另一批做 |
| 受保護的遠端分支、多 repo 的回滾 | 沒有 | 這次只有本地分支，一個 repo |
| 空格換成設定裡的字元（預設 `-`） | 固定換成 `-` | 沒有設定畫面 |
| `Delete` 在沒有任何提交的 repo 停用 | 不處理 | 沒有提交時沒有分支可以按右鍵 |
| 改名視窗與確認是 IDE 的對話框 | 兩個都是可以拖曳的獨立視窗（`kind: "window"` 加 key） | Kay 2026-12-23 實機：探針時彈窗擋住畫面又不能移動 |
| `Restore` 用 `--set-upstream-to` 之類恢復上游 | 把 `branch.<名稱>.remote`、`.merge` 的值原樣寫回 repo 自己的設定檔 | 短名稱 `origin/feature` 在遠端追蹤分支被 prune、本地剛好有 `refs/heads/origin/feature` 時會成功地追蹤到錯的分支；寫回設定值不經過名稱解析（12.38） |
| 只差大小寫的名稱交給 git | 四個流程一律保守拒絕（`twin`） | 不分大小寫的檔案系統上一個名稱可能查到另一種拼法的 ref（12.38） |

名稱的規則（`cleanBranchTyping` 等）照 `GitRefNameValidator` 與 `GitBranchValidator.kt`，但有兩處不同：JetBrains 的「空的」與「`HEAD`」兩句是按了 `Rename` 才顯示，這裡按鈕停用時按不到，所以改成輸入時立刻顯示；「別的本地分支是它的上層」那一半 JetBrains 的原始碼沒有確認到，這裡加上是因為那個 ref 還在時 git 會拒絕。JetBrains 沒有確認到的：`button.delete` 的值（推定 `Delete`）、`findRemoteBranch` 是否只比對完整的遠端分支名稱（推定是）。

### 12.38 四個流程共用的檢查與每一項的原因（`gitflow.js`）

刪除（`deleteBranch`）、強制刪除（`forceDeleteBranch`）、復原（`restoreBranch`）、改名（`renameBranch`）都是 `(run, 請求, isDir)`，回傳 `{ outcome, failed, other, …欄位 }`；`failed` 沒有 git 原文時是 `null`，有時是 `{ command, result }`；`other` 只有 `twin`、`exists`、`dir`、`symref` 有值；`run` 回 `{ code, stdout, stderr }`、不丟例外。`outcome` 有 `done`、`unmerged`、`changed`、`busy`、`twin`、`exists`、`dir`、`symref`、`partial`、`uncertain`、`failed`，以及 `restoreBranch` 的 `upstream`、`differs`（`unchecked` 區分讀不到）與 `renameBranch` 的 `unset`。`gitflow.js` 只匯入 `git.js`（`parseBranchList`、`parseWorktreeHeads`、`parseConfigValues`、`sourceClash`、`targetClash`）。順序與原因：

1. **面板的鎖**（`gitactions.js` 的 `refusedBranchOp`，不在 `gitflow.js`）：鎖住時寫 `repo.status`（`BUSY_REASON` 或 `PROGRESS_REASON`，與選單停用時的兩句相同）並 `cx.notify()`，不動 `repo.notice`。同一個 repo 有 `view.busy` 時另把句子加進 `view.busy.refused`（同 `refusedWhileLocked`）：這時狀態列只顯示 `Running: …`，操作結束時自己的狀態又會蓋掉 `repo.status`，只寫 `repo.status` 的話按了沒反應也沒有說明；`finish` 在操作結束後把它接在操作自己的狀態後面再說一次（`… · Another operation is running`）。只有 `repo.progress`、備份那一種鎖（沒有 `view.busy`）時照舊只寫 `repo.status`。不用既有的 `refusedWhileLocked`：它在只有 `repo.progress` 時會換掉訊息區，而規格要求進行中的操作的訊息不受影響；`guarded` 的 `begin` 也會蓋掉別人的 `view.busy`。選單當時沒鎖不代表答案回來時沒鎖，所以兩個答案都經 `afterRender`，流程開頭才看鎖（`takeAnswers` 先清 `pending` 再交給 `answerPending`，被拒絕的答案就丟掉）。
2. **repo 是不是乾淨**（`branchStart`）：`cleanStart(run, isDir)` 加上備份 ref 沒有 `saved` 以外的階段（`applying`、`restoring`），與 `freshStart` 相同的兩項但不比對 HEAD。面板輪詢 3 秒一次，終端機剛開始的 merge 或 rebase 可能還沒被看到，選單的停用擋不住。不乾淨是 `busy`；讀取失敗是 `failed`，不當成空的，也不說成「repo 已經改變」。`begin` 已經把 `repo.notice` 清掉，所以面板在 `begin` 之前記下原本的訊息（`kept`），`busy` 時 `nothingChanged` 放回去並把狀態列寫成 `BUSY_STATUS`。
3. **分支清單與所有 worktree 的 HEAD**（`readBranches`、`readWorktreeHeads`、`readUsedNames`）：`for-each-ref --format=%(refname)%00%(objectname)%00%(symref) refs/heads/`；`worktree list --porcelain -z` 取 `branch refs/heads/<名稱>` 欄位，欄位以 NUL 分開（路徑可能有換行），這個 worktree 自己的 HEAD 另用 `symbolic-ref -q HEAD` 讀（結束碼 1 是分離，其他非 0 是 `failed`；清單的第一筆是主 worktree，不一定是自己）。「用到的名稱」是清單與 worktree HEAD 的聯集。要把 worktree HEAD 算進來是因為：`git switch --orphan Topic` 之後 `refs/heads/Topic` 不在 `for-each-ref` 裡，但那個 worktree 的 HEAD 指著它；把分支建立或改名成那個名稱會成功，那個本來要開始全新歷史的 worktree 就接到了搬來的提交上，建立 `topic/sub` 則會讓那個 worktree 之後做不了第一次提交（`refs/heads/topic/sub exists; cannot create refs/heads/topic`）。
4. **來源**（`checkSource`）：只比對拼法完全相同的原字串，不用 `git rev-parse <名稱>`，也不看 `core.ignorecase`（它可以被改寫，不等於檔案系統）。大小寫不分的檔案系統上實測（git 2.50.1）：`Feature` 改名成 `feature` 之後舊拼法仍然解析得到；`MyCase` 在 `packed-refs` 而 `MYCASE` 是鬆散的 ref 時清單同時有兩個，`git branch -D MyCase` 刪掉的卻是被簽出的 `MYCASE`；另一個 worktree 以 `git worktree add <路徑> feature` 簽出 `Feature` 時清單只有 `Feature`，那個 worktree 的 HEAD 卻記成 `refs/heads/feature`，`git branch -d Feature` 的 worktree 保護只比對原拼法，照刪不誤，那個 worktree 的 HEAD 就失效了；`git branch MYCASE <hash>` 會寫出鬆散的 ref 蓋住 `packed-refs` 裡的 `MyCase`。所以清單沒有該名稱或雜湊不符是 `changed`；刪除時 `symref` 不是空的是 `symref`（`refs/heads/alias` 是指向 `refs/heads/main` 的 symbolic ref 而且被簽出時，`symbolic-ref -q HEAD` 與 worktree 清單回的都是 `main`，面板看不出 `alias` 是目前分支，`git branch -d alias` 結束碼 0，HEAD 就失效了）；`sourceClash` 有 `twin` 是 `twin`；刪除時這個 worktree 的 HEAD 就是它是 `changed`（別的 worktree 以相同拼法簽出時 git 自己拒絕）。折疊用 `git.js` 既有的 `foldPath`（Unicode 正規化、大小寫折疊、`ς` 當 `σ`），不用 `toLowerCase()`：`Σ` 與 `ς` 在檔案系統上是同一個名稱，`git worktree add <路徑> ς` 能簽出 `Σ`，兩者的小寫卻不同。`caseTwin(name, names)` 只算拼法不同的；原字串本來就互為上下層資料夾的（`topic` 與 `topic/sub`）不算 `twin`，那是 `dir`。「拼法相同」與「扣掉來源自己」一律用原字串。
5. **目標**（`targetClash`）：依序 `exists`（拼法相同，含只是某個 worktree 還沒有提交的 HEAD）、`twin`、`dir`（拼法相同的上層或下層資料夾）。改名時 `except: [old]` 扣掉來源自己；HEAD 在來源上的 worktree 的名稱拼法與 `old` 相同，一起被扣掉；HEAD 以另一種拼法在來源上的 worktree 已經在來源檢查回 `twin`。只改自己的大小寫（`mycase` 改成 `MyCase`）因此不擋，交給 git：ref 在 `packed-refs` 時成功而且所有 worktree 的 HEAD 都跟著更新，是鬆散的 ref 時被當成已存在。
6. **`--` 與 `--end-of-options`**：所有帶分支名稱的指令都加 `--`：少了它，`-f` 這種名稱會被當成選項，`git branch -m old -f` 等於 `git branch -M old`，結束碼 0，把目前分支強制改名成 `old` 並蓋掉原本的 `old`。`rev-list` 與 `log` 的範圍之後加 `--`。另外兩個 `rev-parse`（`<名稱>@{upstream}` 與 `<基準>^{commit}`）用 `--end-of-options`：名稱是 `-f` 時沒有它，git 印 `fatal: '-f' is not a valid branch name`、結束碼 1，和「沒有上游」一樣，基準就默默變成 `HEAD`。`git branch -- -f` 不能建立（invalid），但 `update-ref refs/heads/-f` 造出的分支可以用 `git branch -d -- -f` 刪掉；`git branch -m -- x -f` 與 `--no-track -- -f <hash>` 結束碼 128。
7. **上游設定只讀寫 repo 自己的設定檔**（`readUpstreamSettings`）：`config --local --no-includes --null --get-all -- branch.<名稱>.remote|merge`（結束碼 1 是沒有設定；`--get-all` 因為 `merge` 有兩個值時 `--get` 只回最後一個，而 git 認的上游是第一個；順序與空值照記）。`git branch -d` 清掉的只有那一份，從 `include.path` 或全域設定來的值刪除後還在，照著有效值寫回會多出一份；linked worktree 與 `extensions.worktreeConfig` 之下 `--local` 讀寫的都是主 repo 的 `.git/config`。記的是設定本身，不是解析出來的 ref：遠端追蹤分支已被 prune 時設定還在，`<名稱>@{upstream}` 卻解析不到，那不是「沒有上游」。不帶 `--local --no-includes` 再讀一次的有效值只用來在 `Restore` 之後比對。
8. **設定檔被鎖住**：`branch -d`／`-D` 結束碼 0 而 stderr 有 `update of config-file failed`（分支刪了，設定沒清）：`done` 帶 `warning`；`branch -m` 結束碼 128，stderr `fatal: branch is renamed, but update of config-file failed`：`partial`（12.40）。都不回滾（回滾會蓋掉另一個程序正在寫的設定）。
9. **gitflow 的結果可信度**：不從 `-d` 的警告推斷基準（那句 `even though it is merged to HEAD` 只在「合併進 HEAD 但沒進上游」時才出現）；基準自己決定：`rev-parse --symbolic-full-name --verify --quiet --end-of-options <名稱>@{upstream}`，結束碼 0 時基準是印出的完整名稱，1（沒有設定或已經不在）時是 `HEAD`，其他是 `failed`，不退回 `HEAD`。不能改用完整 ref：`refs/heads/x@{upstream}` 在有上游時也是結束碼 1，只有 `x@{upstream}` 解析得到。再讀基準雜湊（`rev-parse --verify --quiet --end-of-options <基準>^{commit}`：0 記下，1 是 `HEAD` 還沒有提交記成 `null`，其他 `failed`）；基準是 `HEAD` 時另記 `baseHead`（當時是哪個分支，分離是 `null`）：字串 `HEAD` 永遠相同，切到另一個剛好在同一個提交上的分支也要認得出來。

### 12.39 刪除、確認視窗與 `Restore`

- **`deleteBranch` 的順序**：`branchStart` → 上游設定（12.38 第 7 點）→ 基準（第 9 點）→ `checkSource`（緊貼在 `git branch -d -- <名稱>` 之前，中間不跑別的指令）→ `-d`。結束碼 0 是 `done`（`forced: false`、`upstream`、`effective`、`warning`）；非 0 而 stderr 有 `is not fully merged` 是 `unmerged`：讀 `rev-list --count <baseHash>..<hash> --` 與 `log --format=%h%x00%s -n 10 <baseHash>..<hash> --`，範圍用記下的雜湊，這樣視窗列的清單、數目與之後核對的 `baseHash` 是同一份；`baseHash` 是 `null` 或讀取失敗時 `count`、`commits` 是 `null`，`failed` 帶那個讀取的原文（面板不顯示，視窗只說 `Could not read the list of unmerged commits.`），仍然是 `unmerged`。其他非 0 是 `failed`。只認 `is not fully merged` 與 `update of config-file failed` 兩段 git 訊息，認不出來時落到 `failed` 或沒有警告的 `done`，不會誤刪。
- **`forceDeleteBranch`**（`unmerged` 之後按 `Delete`）：`branchStart` → 重讀上游設定，要與請求的 `upstream` 逐值相同 → 重讀基準，`base`、`baseHash`、`baseHead` 要與請求相同（視窗列的清單是對那個基準算的，使用者同意的是那一份；`-D` 會把現在的設定清掉，`Restore` 寫回的卻是當時記下的）→ **最後**才 `checkSource`，緊接著 `git branch -D -- <名稱>`。任何一項不同是 `changed`。`done` 的 `effective` 是這次重讀的值，不是請求帶的（`upstream` 已核對相同，`effective` 取最接近刪除當下的一份，`Restore` 的比對比較準；請求的 `effective` 不使用）。
- **面板接線**（`gitactions.js`）：`act` 的 `delete` 在 `cx.spawn` 裡跑 `deleteBranchFlow(view, cx, repo, { name: ref.short, hash: ref.hash })`；四個流程都在 `guarded(…, label)` 裡，標籤是 `deletingStatus`、`restoringStatus`、`renamingStatus`（狀態列 `Running: …`，與其他流程相同）。`unmerged` 時 `guarded` 的 body 只把結果記下來，等 `guarded` 結束（`finally` 的 `loadState` 與 `finish` 都做完、鎖已經放掉）才問：在鎖裡面問的話，視窗一打開就按 `Delete` 會被 `refusedBranchOp` 擋下，答案作廢。問之前再看一次 `refusedBranchOp`：`finish` 與這裡之間若有別的流程開始了，訊息區歸它，清單也可能不再成立，就不問（狀態列是拒絕的原因）。沒被擋就把 `begin` 之前記下的訊息（`kept`）放回 `repo.notice`，因為還什麼都沒改，`Cancel` 之後面板要跟按 `Delete` 之前一樣（含前一則刪除訊息的 `Restore`）；`finish` 觸發的重新整理不碰 `repo.notice`、`repo.status`。git-script 的 `idle` 要等 `view.busy` 清掉而且重新整理讀完，`pending` 是在 `finish` 之後同一輪同步設好的，所以腳本下一步看得到這個問題。`askDeleteBranch`：`pending = { kind: "deleteBranch", token, root, request: { name, hash, upstream, effective, base, baseHash, baseHead }, lines, at }`，開 `kind: "window"`、key `aidea-delete-branch`、520 × 320 的確認視窗；`unmergedLines` 的基準名稱用結果的 `baseHead`／`baseHash` 組（`baseHeadState`），不用面板的 `repo.head`（面板的可能還沒輪詢到，git 比對時的 HEAD 才是視窗要說的）。答案走 `aidea.confirm`（`takeAnswers` 的預設鍵，`answersDelete` 比對），`answerPending` 的 `deleteBranch` 分支經 `afterRender` → `forceDeleteFlow(pending.request)`；`Cancel` 不寫答案。`showDeleted` 的 `done`：`deletedNotice` 組訊息，按鈕 `Restore`（不是 `safe`，由 `noticeDisabled` 在有操作時停用）帶 `{ name, hash, upstream, effective }`；`busy`：`nothingChanged`；其他：`deleteFailure(outcome, …)`，認不得的 outcome 退回 `failed` 的形式。
- **`ConfirmView` 的 `lines` 與 `window`**（`confirmview.js`）：`lines`（字串陣列）有的時候 `detail` 改 `flex_none`，`lines` 的區塊 `flex_1().min_h(0).overflow_y_scrollbar()`，一行一個、`truncate().whitespace_nowrap()`（原本 `detail` 自己是 `flex_1`，不改會兩個平分高度）；有 `lines` 或 `window` 而且 `detail` 含 `\n` 時分成多個 `div`（`unmergedLines` 的 `detail` 是兩行）；其他呼叫端的 `detail` 照原樣一個字串放進去。`window` 為真時 `Enter` 不等於確認，只能按按鈕（`Esc` 照舊等於取消）：視窗打開時會搶焦點（當下一次、120 ms 後再一次），而按下選單到視窗出現之間要跑十來個 git 指令，使用者這段時間回到編輯器打字的話，剛好按下的 `Enter` 會在還沒看到清單時就強制刪除。沒有 `window` 的確認照舊 `Enter` 等於確認。`window` 為真時標題列與內容分開，內容區 `on_mouse_down("left")` 取焦點並 `stop_propagation()`，只有標題列能拖（照 `ResetView`）。沒有 `lines`、沒有 `window` 時，元素、樣式與按鍵和原本相同，`Drop Commit` 等既有的確認不變。
- **`restoreBranch`**：`branchStart` → `readUsedNames` → `targetClash`（`exists`、`twin`、`dir`）→ `git branch --no-track -- <名稱> <hash>`（不帶 `-f`；起點是雜湊本來就不會設上游，`--no-track` 明寫是防 `branch.autoSetupMerge` 之類的設定）→ `writeUpstream`：每個鍵的第一個值 `config --local --replace-all -- branch.<名稱>.<鍵> <值>`，其餘 `--add`。用 `--replace-all`：刪除時設定檔被鎖住的話舊的多個值還留著，單純的 `git config <鍵> <值>` 會以結束碼 5 拒絕（`cannot overwrite multiple values with a single value`），`--replace-all` 把殘留的換掉。名稱含 `.`、`/`、`'`、`#` 時鍵照樣可用。寫入失敗是 `upstream`（分支已建回，`failed` 是那個指令）→ 再讀有效值與 `effective` 比對，不同是 `differs`（`unchecked: false`），讀取失敗是 `differs` 加 `unchecked: true` 與 `failed`，不當成空的。會 `differs` 的情況：同一個鍵同時有 repo 自己的值與 `include.path` 來的值，刪除拿掉了原本的 `[branch]` 區段，寫回的新區段排到 include 的後面，git 認的上游就換成 include 的那一個；這裡不去改別的檔案。`restoreBranchFlow`：`differs` 且 `unchecked` 轉成 `restoreFailure("uncertain")`。
- **不恢復的東西**：`branch.<名稱>.*` 裡上游以外的設定（`rebase`、`pushRemote`、`description`）與分支的 reflog。

### 12.40 改名（`renameBranch` 與 `renameFlow`）

- **順序**：`branchStart` → `checkSource`（`deleting: false`，HEAD 可以就是它）→ `targetClash(新名稱, 用到的名稱, { except: [old] })` → `git branch -m -- <舊> <新>`。成功且 `unset` 時 `git branch --unset-upstream -- <新>`；stderr 有 `has no upstream information`（`fatal: branch '<名>' has no upstream information`，結束碼 128）當作成功，與 JetBrains 相同；其他失敗是 `unset`（分支已改名）。名稱的最後一道檢查在 git（`fatal: a branch named '<新>' already exists`、`'<新>' is not a valid branch name`、`'refs/heads/a' exists; cannot create 'refs/heads/a/b'`，都是結束碼 128）。
- **`-m` 失敗之後**（`afterFailedRename`）：結束碼非 0 不證明沒改（git 先改 ref，再搬設定），所以重讀 `readBranches`，只依讀到的清單判斷：舊名稱還在而且雜湊沒變是 `failed`；舊名稱不在、新名稱在而且雜湊等於原本的、stderr 有 `update of config-file failed` 是 `partial`；其他（兩個名稱都不在、新名稱指向別的提交）是 `uncertain`，清單讀不到時也是 `uncertain`，另帶 `rereadFailed`。
- **訊息**（`showRenamed`）：`done` 只寫狀態列 `renamedStatus`，不動訊息區；`busy` 是 `nothingChanged`；其他都是 `error` 的訊息，標題與內文來自 `renameFailure`，git 原文用 `failureLines`，`uncertain` 另接 `rereadFailed` 的原文。`twin` 的標題一律用新名稱組（`Could not rename <舊> to <新>`），內文要看是哪一邊：`renameBranch` 的結果沒有標，面板用 `caseTwin(舊名稱, [res.other]) !== null` 判斷：來源的檢查先做，而且用的是全部用到的名稱（目標檢查用的是它扣掉舊名稱的子集），所以 `other` 是舊名稱的 `twin` 時一定是來源那一邊回的，內文用舊名稱組；`renameFailure("twin", …)` 的內文用 `context.name`，所以來源那一邊傳 `name: 舊名稱` 再取 `lines`。這是推論，要更明確可以讓 `renameBranch` 的 `twin` 多帶 `side`。
- **`pending` 與答案**：`askRename` 記 `pending = { kind: "rename", token, root, request: { name, hash }, locals, remotes, at }`；`locals`、`remotes` 同時給視窗與 git-script 的 `rename` 步驟，兩者用同一份清單檢查。`takeAnswers` 在 `pending.kind === "rename"` 時讀 `aidea.rename`；`answerPending` 的 `rename` 分支在答案的 `name` 不是非空字串時直接返回，否則經 `afterRender` → `renameFlow({ old, name, unset: answer.unset === true, hash })`。
- 改名之後的分支樹與提交清單由 `guarded` 結束時的重新整理更新，不另外處理。

### 12.41 改名視窗（`renameview.js`）、名稱規則與探針結果

- **開法**：`openOverlay({ mod: "aidea", kind: "window", key: "aidea-rename", frame: "none", width: 460, height: 200 | 170, props })`（`ask` 的 overlay 參數蓋掉它預設的 `kind: "dialog"`）。`main.js` 在 `p.view === "rename"` 時用 `RenameView`，並多了 `async close()`：Herdr 切換 layout 關掉視窗時叫它，只轉給 `RenameView`（其他 view 的 `close()` 是它們自己的關閉按鈕，會呼叫 `closeOverlay`，不能在拆掉時被叫到）。
- **做法照 `MessageView`**：根節點 `track_focus(this.handle)`（沒有可以接焦點的根節點時，按標題列會讓後面的窗格拿走焦點）；根節點的 `on_mouse_down("left")` 把焦點還給輸入（當下一次、60 ms 後再一次，`keepFocus`）但不停止事件，Herdr 靠到達根節點的按下拖動視窗；標題列以下的區塊在 `on_mouse_down("left")` 做同一件事再 `stop_propagation()`，所以只有標題列能拖。`InputState` 在 `init` 建立（不能在 `render`），`confirm()`、`cancel()` 與 `close()` 都 `release()`，`released` 旗標讓重複呼叫安全；`done` 為真時 `render` 回空的 `div()`，計時器與 `keepFocus` 也不再 `focus()`。
- **按鍵**：`Enter` 觸發輸入的 `submit` 事件，根節點的 `on_key_down` 也收到同一個 `enter`，所以 `Enter` 只在 `submit` 處理；`Esc` 由根節點的 `on_key_down` 收（`keystroke === "escape"`）。
- **輸入**：`InputState.new({ value: 舊名稱 })` 後 `focus()` 與 `set_selected_range` 全選，`cx.timer.after(120, …)` 再取一次焦點。`change` 裡 `cleanBranchTyping(value)`，只有結果不同時才 `set_value` 並把游標放到結尾，然後 `touched = true`、`notify`。錯誤是 `renameError(cleanBranchName(值), { old, locals, remotes })`；`touched` 之前不顯示，`Rename` 停用。勾選框 `gpui-base` 的 `Checkbox` 在 d.ts 只寫「controlled toggle, draw the indicator yourself」，`on_click`／`checked` 的組合沒有範例，所以自己畫（方框加 `✓` 加文字的可點列，整列可點，點下去 `keepFocus`）。
- **答案**：`finish(answer)`：`answer` 非 null 且 `token` 是非空字串才 `setShared("aidea.rename", answer)`，再 `release()` 與 `closeOverlay`。`confirm()` 在 `done` 或 `!canConfirm()` 時直接返回。
- **探針結果**（探針，Kay 2026-12-23 實機，`kind: "window"`、key、`frame: "none"`、根節點 `track_focus`、標題列以下 `stop_propagation` 並把焦點還給輸入）：
  - `InputState.new({ value })` 後 `set_selected_range({ start: 0, end: 長度 })` 成功，打字會取代整段（全選有效）。
  - `on("change")` 裡 `set_value(新值)` 再 `set_selected_range` 到結尾可行：會再觸發一次 `change`（那一次內容已經乾淨，不再改寫，沒有無限迴圈）；打 `ab cd` 得 `ab-cd`，貼上 `hello world test` 得 `hello-world-test` 接在游標處，游標在結尾（range 21,21）。
  - `Enter` 觸發 `submit`（`secondary` 與 `shift` 都是 `false`），根節點的 `on_key_down` 也收到 `enter`，還收到每個打的字與 `space`、`escape`。
  - 視窗可拖標題列；拖完打字仍進輸入框。
  - 選定打字時就地改寫（原本準備的備案是不改輸入、只顯示會改成什麼，不需要）。
- **名稱規則的實作**：`cleanBranchTyping` 是一個不動點迴圈（第 1 段把空白與控制字元換成 `-`、拿掉禁用字元；第 2 段重複套用拿掉 `@{`、`//`→`/`、`..`→`.`、`/.`→`/`、`./`→`/` 與開頭的 `.`、`-`、`/`，直到不再變），順序不影響結果，所以 `~-f` 不剩 `-f`、`a@@{{b` 不剩 `a@{b`；`cleanBranchName` 再重複拿掉結尾的 `.`、`/`、`.lock`；`foo/.lock/` 因為 `/.` 先被換成 `/` 而得 `foo/lock`。`validBranchName` 涵蓋整理規則管不到的情況（以 `-` 開頭、空的段、中間一段以 `.lock` 結尾等）；單獨一個 `@` 不另擋，交給 git。`renameError` 的 `HEAD` 比對用 `foldPath`；`topic` 在 `topic/sub` 的舊名稱以外有別的分支占著時先落在第 4 條（`dir`），不是第 5 條（`exists`）。
- **還沒在實機確認的**：`InputState.new` 本身若觸發一次 `change`，視窗一打開就是 `touched` 並顯示 `already exists`；Herdr 對同 key 再開一次的行為；高度 200／170 是否放得下；切換 layout 關掉視窗時 `close()` 沒有錯誤（`herdr-app status` 的 errors）。見 `docs/spec.md` GP-158。
