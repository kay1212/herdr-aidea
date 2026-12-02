## Context

- 分頁列按鈕在 `mods/ide/toggle.js`：一張 16×16 的圖（`image("mods/ide/open-ide.svg")`）加文字 `ide`。面板節點存在時點了才執行 `layout.toggle { id: "ide-panel" }`；節點不存在時按鈕是停用外觀，點了不呼叫任何指令。它所在的區塊由 layout 節點 `ide-toggle` 決定寬度，`RECIPE.md` 寫的是 70px。
- 停靠面板本身沒有標題列，最上面就是工具列。
- 編輯窗格（⇧⌘E 分割出來的，或開檔時新開分頁裡的）上方有 Herdr 的窗格標題。標題取 `pane.name`，沒有名字時取 `pane.title`；mod 窗格的 `title` 是 mod 資料夾名稱，所以顯示 `ide`。
- 2026-12-02 用臨時窗格試過：對編輯窗格執行 `pane.rename { pane, name: "aidea" }` 之後，標題顯示 `aidea`。
- `panes()` 的每一筆有 `mod`（mod 窗格才有）與 `name`：有人用 `pane.rename` 取過名字就是那個字串，否則是 null。把名字改成空字串等於清掉名字。
- mod 不知道自己的窗格 id。`editor.js` 的 `claim()` 每 400ms 執行一次，認領還沒被登記的 `ide` 窗格，記在 `this.mine` 並登記到 `ide.panes`（根目錄 → 窗格 id）。**沒有專案根目錄的編輯窗格不認領**：`claim()` 開頭就是 `if (this.dock || !this.root) return`。焦點在沒有工作目錄的地方（例如另一個編輯窗格）按 ⇧⌘E，分割出來的就是這種窗格，畫面是 `No project folder`。
- `tick()` 每 400ms 執行一次，編輯窗格與停靠面板都有；Herdr 用 `checking()` 檢查 mod 時不啟動它。
- 開檔時該根目錄沒有登記的窗格，`lib.js` 會執行 `tab.new { mod: "ide", name: "IDE · <資料夾>" }`。這個 `name` 是分頁名稱，不是窗格標題。
- 根目錄 `keys.json` 的 `global` 有 5 個鍵，由 `scripts/install.sh` 合併進 Herdr 的 `keys.json`；合併是逐鍵處理的，多一個鍵不用改腳本。Herdr 目前的 `global`、`terminal`、`mod:ide` 都沒有用到 `cmd-alt-e`（2026-12-02 對過）。
- 2026-12-02 試過：`herdr-app do layout.toggle '{"id":"no-such-node"}'` 回傳 `{"error": "no node \"no-such-node\" in the shown layout"}`、結束碼 1，layout 沒有變化。Herdr 的說明寫「按鍵綁定的參數被拒絕時，按下去會顯示錯誤通知」。
- 安裝腳本會移除「上次安裝過、現在不再由 git 追蹤、而且 Herdr 那邊沒被改過」的檔案（`tests/install.test.sh` 的 `removes_dropped_file`）。它也要求每個 git 追蹤的檔案都在工作目錄裡。
- `mods/ide/open-ide-bright.svg` 已經由 Kay 放進工作目錄（尚未加入 git），`open-ide.svg` 已從工作目錄刪除但還在 git 裡。在這個狀態下 `bash tests/install.test.sh` 是 4 過 14 敗，原因是被追蹤的檔案不在工作目錄，與這個變更的程式無關。

## Goals / Non-Goals

**Goals:**

- 畫面上看得到的編輯器名稱是 `aidea`：分頁列按鈕、編輯窗格標題、開檔新開的分頁。
- 按鈕用新圖示。
- 停靠面板可以用鍵盤開關，做的事與點按鈕相同。

**Non-Goals:**

- 把 mod 資料夾、指令名稱、按鍵區段或既有的已存狀態改名。
- 改指令面板五個項目的 `IDE:` 前綴。
- 改 ⇧⌘E 的行為。
- 讓沒有面板節點的 layout 也能用 ⌥⌘E，或提供把節點加進 layout 的指令。
- 改 `claim()` 的認領方式。

## Decisions

### D1：圖示直接換檔名

`toggle.js` 改讀 `mods/ide/open-ide-bright.svg`，`open-ide.svg` 用 `git rm` 從 repo 刪除。不把新圖改名成舊檔名：Kay 給的檔名就是 `open-ide-bright.svg`，照用。

安裝時 Herdr 那邊舊的 `open-ide.svg` 會被安裝腳本移除，`--dry-run` 會列出來。

這一步要最先做：在它之前，安裝腳本的測試會因為被追蹤的檔案不在工作目錄而失敗。

### D2：按鈕文字與區塊寬度

文字改成 `aidea`。按鈕本身是 `flex_none`，寬度跟著內容；外面的區塊固定 70px。算起來放不下：區塊右邊距 6、按鈕左右內距各 8、圖示 16、間距 5，共 43px，12px 的 `aidea` 約 30px 出頭，合計超過 70px。所以要放寬，定為 84px：`RECIPE.md` 在寫文件時就先改成 84，安裝後再截圖確認。

放寬要改兩處：`RECIPE.md` 的節點，以及 `herdr-skillshare` layout 的 `ide-toggle` 節點。layout 那邊照 `AGENTS.md` 的規矩：先備份到 repo 外、只改這一個數字、改完在 Herdr 的 `AGENTS.local.md` 記一筆。2026-12-02 安裝後的結果：70px 時圖示與文字看得到；改成 84px 後放大截圖確認圖示、文字與選取底色兩側的圓角都完整。備份在 `~/herdr-layout-backups/`。

### D3：窗格標題用 `pane.rename`，每個窗格只判斷一次

命名不靠 `claim()` 的 `this.mine`。理由：沒有專案根目錄的編輯窗格不會被認領，靠 `this.mine` 的話那種窗格的標題永遠是 `ide`；而 `ide.panes` 以根目錄為鍵，沒有根目錄的窗格登記不進去，硬把認領拆出來也分不清哪個是自己。命名其實不需要知道「哪個是我」：所有 `mod` 是 `ide` 的窗格都該叫 `aidea`，名字相同。

做法是記下「已經判斷過的窗格」，放在 shared 的 `ide.named`（窗格 id 的陣列），所有編輯器共用。`dock.js` 加一個純函式：

```
PANE_NAME = "aidea"
namingPlan(panes, decided) → { rename: [窗格 id], decided: [窗格 id], changed: boolean }
```

- 只看 `mod` 是 `"ide"` 的窗格。
- `rename`：不在 `decided` 裡、而且沒有名字（`!pane.name`，null、undefined、空字串都算沒有）的窗格。
- 回傳的 `decided`：目前所有活著的 `ide` 窗格的 id。新出現的不論有沒有名字都記進去；已經關掉的自然被去掉。
- `changed`：回傳的 `decided` 與傳入的內容不同。
- `panes` 或 `decided` 缺漏時當成空陣列。

編輯窗格（不是停靠面板）在每次 `tick()` 呼叫它，位置在 `claim()` 之前、不受「沒有專案根目錄」的限制：對 `rename` 裡的每個 id 執行 `run("pane.rename", { pane, name: PANE_NAME })`，`changed` 為真時把新的 `decided` 寫回 `ide.named`。`changed` 為假時不寫（`setShared` 會讓所有 mod 重畫）。

這樣得到的行為：

- 新的編輯窗格在 400ms 內被命名，有沒有專案根目錄都一樣。由哪個編輯器動手不重要。
- 出現時已經有名字的窗格（使用者取的，或上次留下的 `aidea`）直接記成判斷過，不動它。之後使用者清掉名字，也不會被改回去。
- 被命名之後使用者改名或清掉名字，不會被改回去。
- mod 重載（例如安裝）不影響：`ide.named` 在 shared 裡，新的編輯器看到的是同一份。
- 兩個編輯器同一拍都看到同一個新窗格時會各改一次名，結果相同。

停靠面板不做這件事。只有停靠面板、沒有任何編輯窗格時，本來就沒有窗格要命名。

已知的例外：`ide.named` 會不會保留到 Herdr 重新啟動之後，沒有驗證過。如果不保留，重啟後「名字被使用者清掉的編輯窗格」會再被命名成 `aidea` 一次；已經有名字的不受影響。接受。

沒有採用的做法：

- 把 mod 資料夾改名成 `aidea`。那會連帶改掉 `ide.<指令>`、`mod:ide`、`ide.panes` 等 shared 鍵、localStorage 鍵、四個 `ide-*` 小 mod 對 `mod: "ide"` 的引用與安裝腳本，為了一個標題不值得。
- 每個編輯器只替自己認領的窗格命名、用旗標記「要求過」（這份設計的第一版）。兩個問題：沒有專案根目錄的窗格不會被命名；旗標只在真的執行命名時才設，重載後遇到已經有名字的窗格不會設，之後使用者清掉名字就會被改回去。

### D4：新分頁名稱

`lib.js` 裡 `tab.new` 的 `name` 改成 `` `aidea · ${basename(root)}` ``。這是 Kay 沒有點名、由我提出並經 Kay 同意的一處。

### D5：全域鍵 ⌥⌘E

根目錄 `keys.json` 的 `global` 加一筆：

```json
"cmd-alt-e": "layout.toggle:ide-panel"
```

用字串形式（值填進指令的第一個參數 `id`），與 Herdr 內建的 `"cmd-b": "layout.toggle:sidebar"` 相同，macOS 選單列也只認得字串形式。

這是全域鍵，不經過編輯器的指令系統，所以不動 `editor.js` 的 `KEYS` 與 `keys.json` 的 `mod:ide`。

**與按鈕不同的地方**：目前的 layout 沒有 `ide-panel` 節點時，按鈕根本不呼叫指令；按鍵則會照樣執行 `layout.toggle`，Herdr 回報找不到節點。面板不會出現、也不會開任何窗格，Herdr 在視窗右下角跳出一則失敗通知（Kay 2026-12-02 實測）。規格只承諾前半（不改變 layout、不開窗格）；通知的事記在 `docs/spec.md` 的 DK-24。Kay 決定維持現狀。要完全沒有通知，得改成由一個小 mod 先檢查節點再決定要不要呼叫，這次不做（見 Open Questions）。

選 ⌥⌘E 的理由：沒被占用；與 ⌘E（最近檔案）、⇧⌘E（分割出編輯窗格）成一組。Kay 問過 ⌥E：它在 macOS 是打重音符號的死鍵，綁了會讓 Herdr 裡打不出那組字，而且死鍵由系統的文字輸入處理，Herdr 不一定收得到，所以沒有採用。

### D6：驗證方式

- `namingPlan` 用自動測試（`tests/dock.test.mjs`），先寫測試。「已經有名字的不動」「判斷過的不再命名」這兩條規則以自動測試為準。
- `tests/install.test.sh` 裡「5 global keys」的檢查改成 6。
- 按鈕外觀用 `herdr-app shot` 截圖確認（存到 repo 外，看完刪掉）。
- 窗格標題用臨時窗格實測三件事：新窗格變成 `aidea`；之後改成別的名字，等 1 秒以上仍是那個名字；再把名字清掉，等 1 秒以上標題回到 `ide` 而且不會變回 `aidea`。不測「開窗格後搶在 400ms 內先取名」：搶不搶得到不一定，搶不到時這個檢查不論程式對錯都會過。
- 沒有專案根目錄的窗格：把焦點放在一個編輯窗格上再分割出另一個，確認標題也是 `aidea`。
- ⌥⌘E 是真實按鍵，無法從指令列送出，由 Kay 手動確認；`layout.toggle` 指令本身可以用 `herdr-app do` 確認。
- `docs/spec.md` 的新條目先標〔未驗證〕，確認過才改。

## Risks / Trade-offs

- **窗格標題在第一次 `tick` 之前（最多約 400ms）仍顯示 `ide`** → Kay 實測看得到閃一下，不滿意。`pane.split` 不能帶名字，所以這個做法消不掉它。Kay 決定下一個 change 把 mod 資料夾改名成 `aidea`，屆時標題天生就是 `aidea`，這裡的窗格命名與 `ide.named` 會整個移除。
- **Herdr 重啟後，名字被清掉的編輯窗格可能再被命名一次** → 見 D3，接受。
- **沒有面板的 layout 按 ⌥⌘E 會跳失敗通知** → 見 D5，維持現狀。
- **⌥⌘E 可能被輸入法或系統先攔走** → 由 Kay 實際按過才算數；不行的話備案是 ⌥⌘B。
- **按鈕區塊放寬會動到 Kay 的 layout 檔** → 照既有的備份與記錄規矩，只改一個數字。
- **`setShared` 會讓所有 mod 重畫** → 只在編輯窗格出現或關閉的那一拍寫一次。
- **安裝會讓開著的編輯器重載** → 安裝前先問 Kay。

## Open Questions

- 沒有面板的 layout 按 ⌥⌘E 要完全無聲的話，做法是把鍵改綁到一個小 mod（與 `ide-files` 同樣的形式），由它先看 layout 有沒有 `ide-panel` 節點。這次沒做。
- `ide.named` 是否保留到 Herdr 重啟之後，沒有驗證。
- 外部審查 2026-12-02：審查者甲 2 條（P2），審查者乙 6 條（Critical 2、Important 3、Minor 1），其中 2 條兩邊重複。逐條對照程式後都成立，已修進本文件、規格與任務：
  - 旗標只在真的命名時才設，重載後清掉名字會被改回去 → D3 改成每個窗格判斷一次、記在 shared。
  - 沒有專案根目錄的窗格不會被認領，所以不會被命名 → D3 不再依賴認領。審查者建議把認領與登記拆開；沒有照做，理由寫在 D3。
  - 規格漏改「加進 layout 的方式」裡的按鈕名稱 → 已補。
  - 按鈕在沒有面板時不呼叫指令，按鍵會呼叫並被拒絕 → 實測確認會回報錯誤，D5 與規格已改。
  - 「開窗格後立刻取名」的檢查可能假通過 → D6 換成不會假通過的檢查。
  - 舊圖檔安裝時會被移除、目前工作目錄讓安裝測試失敗 → 寫進 Context 與 D1，任務順序調整。
  - 70px 放不下、手動清單少了編輯窗格、`RECIPE.md` 與 KI-15 的漏改、沒有名字的判斷要含空字串 → 已補。
- 沒有現場測到的：出現時已經有名字的編輯窗格不被改動（只有自動測試）；mod 重載之後、Herdr 重啟之後的命名行為。
- 為了縮短標題閃 `ide` 的時間，寫過一版「啟動 20ms 後先命名一次」，沒有安裝就捨棄了，因為改名之後整段不需要。
- 沒有做最終的整分支審查：設計已經由兩位外部審查者看過，唯一不單純的程式（窗格命名）下一個 change 就會移除。
- 後續：另開 change 把 mod 資料夾與所有識別碼由 `ide` 改成 `aidea`（Kay 2026-12-02 決定）。已存的分頁清單與最近檔案紀錄歸零，不搬。
