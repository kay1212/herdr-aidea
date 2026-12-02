## Context

- Herdr 以 mod 的資料夾名稱當識別碼：layout 的 `content.mod`、`mod.open:<名稱>`、`<名稱>.<指令>`、`keys.json` 的 `mod:<名稱>` 區段、窗格沒有名字時的標題、圖檔路徑 `mods/<名稱>/…`、localStorage 的範圍（同一個 mod 才共用）。
- 目前的識別碼：主 mod `ide`，四個小 mod `ide-files`、`ide-symbols`、`ide-text`、`ide-recent`。它們出現在 `mods/` 的資料夾名稱、`mods/**/*.js` 與 `mod.json`、`keys.json`、`scripts/install.sh`（`mod:ide` 寫死三處）、`tests/` 五個檔、四份文件與三份 OpenSpec 規格。
- shared 狀態所有 mod 都看得到，鍵是 `ide.panes`、`ide.open`、`ide.recent`、`ide.named`。localStorage 的鍵是 `ide.tabs:<根目錄>` 與 `ide.dock:<根目錄>`，照 Herdr 的說明只在同一個 mod 內共用，資料夾改名後新的 mod 讀不到舊的。
- 上一個 change（`aidea-branding`）讓編輯窗格出現後被命名為 `aidea`，但命名之前標題會先顯示 `ide`（Kay 2026-12-02 實測看得到）。`pane.split` 不能帶名字，這個做法消不掉它。
- 安裝腳本的現況：
  - 檔案：複製 git 追蹤的 `mods/**`；上次裝過、現在不追蹤、Herdr 那邊沒被改過的檔案會移除。資料夾本身不會移除。Herdr 會在每個 mod 資料夾寫入 `gpui-kit.d.ts` 與 `jsconfig.json`，所以舊資料夾移除檔案後還會剩這兩個檔。
  - 按鍵：`global` 逐鍵合併，上次裝過而 repo 已經沒有、Herdr 那邊沒改過的鍵會移除。`mod:ide` 區段整段比對與取代，名稱寫死。上次安裝的內容記在 `.install-state/<雜湊>/keys.json`，形狀是 `{ global, "mod:ide" }`。
  - 不碰 layout 檔。
- Herdr 那邊目前有：五個舊 mod 資料夾；`keys.json` 的 `mod:ide` 與六個全域鍵；`layouts/herdr-skillshare.json` 的 `ide-toggle`、`ide-panel`、`ide` 三個節點與 `link_handlers: ["ide"]`；`layouts/pixel-hq.json` 的 `link_handlers: ["ide"]`。layout 的點擊狀態（面板寬度、顯示或隱藏）存在 `layouts/.state/`，以節點 id 為準，不能手動編輯。
- 沒有面板節點時按 ⌥⌘E 會跳失敗通知（上一個 change 實測），這次不處理。

## Goals / Non-Goals

**Goals:**

- repo 與 Herdr 那邊都不再有以 `ide` 為名的 mod、指令、按鍵區段、狀態鍵與 layout 節點。
- 編輯窗格的標題從出現起就是 `aidea`，移除事後命名的程式。
- 從舊版升級只要跑一次安裝腳本加上改 layout 檔，不留下舊資料夾與舊按鍵區段。
- 行為與快捷鍵完全不變。

**Non-Goals:**

- 搬移已存的分頁清單、最近檔案紀錄。
- 讓安裝腳本去改 layout 檔。
- 保留舊名稱的相容層（舊指令名稱、舊節點 id 同時可用）。
- 改已封存的 change 與 `docs/superpowers/plans/` 裡的舊計畫。
- 處理 ⌥⌘E 在沒有面板時的失敗通知。

## Decisions

### D1：名稱對照

| 類別 | 舊 | 新 |
| --- | --- | --- |
| 主 mod | `mods/ide/` | `mods/aidea/` |
| 小 mod | `mods/ide-files/`、`ide-symbols`、`ide-text`、`ide-recent` | `mods/aidea-files/`、`aidea-symbols`、`aidea-text`、`aidea-recent` |
| 指令 | `ide.<名稱>` | `aidea.<名稱>` |
| 按鍵區段 | `mod:ide` | `mod:aidea` |
| 全域鍵的值 | `mod.open:ide-files` 等四個、`pane.split { mod: "ide" }`、`layout.toggle:ide-panel` | `mod.open:aidea-files` 等、`mod: "aidea"`、`layout.toggle:aidea-panel` |
| layout 節點 id | `ide-panel`、`ide-toggle`、`ide` | `aidea-panel`、`aidea-toggle`、`aidea` |
| `link_handlers` | `"ide"` | `"aidea"` |
| shared 鍵 | `ide.panes`、`ide.open`、`ide.recent` | `aidea.panes`、`aidea.open`、`aidea.recent` |
| localStorage 鍵 | `ide.tabs:`、`ide.dock:` | `aidea.tabs:`、`aidea.dock:` |
| 圖檔 | `mods/ide/open-ide-bright.svg` | `mods/aidea/open-aidea.svg` |
| 命令面板 | `IDE: …` 五條 | `aidea: …` |
| `mod.json` 標題 | `IDE` | `aidea` |
| 程式內部 | 元件 id `ide-*`、按鍵情境 `HerdrIde`、`HerdrIdeCode`、類別 `Ide`、`IdeOpen`、按鍵動作的命名空間 `` `ide::${name}` ``、快取的全域鍵 `herdr.ide.cache.v1` | `aidea-*`、`HerdrAidea`、`HerdrAideaCode`、`Aidea`、`AideaOpen`、`` `aidea::${name}` ``、`herdr.aidea.cache.v1` |
| 註解與測試名稱 | 註解裡的 `ide pane`、`IDE's search dialog`；測試函式 `drift_in_mod_ide_keys` | `editor pane`、`the editor's search dialog`；`drift_in_mod_section_keys` |
| `RECIPE.md` 標題 | `# IDE` | `# aidea` |

資料夾用 `git mv` 搬，保留歷史。畫面上給人看的英文字（工具列的 Project、Files 等、狀態訊息）不動。

完成的判準是一條 grep：`mods/`、`keys.json`、`scripts/`、`tests/` 裡找不到獨立的 `ide`（前後不是英文字母，所以 `_ide_`、`ide::`、`.ide.` 都算）與 `Ide`、`IDE`。`side`、`hidden`、`provide`、`decide` 這類字不算。唯一允許留下的是安裝腳本測試裡用來模擬「舊版裝過的東西」的假資料，那些要用與真實名稱無關的名字（例如 `old-mod`），不寫 `ide`。

### D2：已存狀態歸零

不搬。Kay 2026-12-02 決定。新識別碼底下沒有任何已存資料，各專案第一次開是空白頁，最近檔案清單是空的。

舊資料不清除也不讀取：舊的 shared 鍵留在 Herdr 的狀態裡沒有人讀，舊 mod 的 localStorage 隨著 mod 不存在而讀不到。

搬移做得到（改名前讓舊 mod 把清單寫成檔案，新 mod 第一次啟動讀進來），但那是只用一次的程式，又多一個要驗證的環節，不值得。

### D3：移除窗格命名

刪掉 `dock.js` 的 `PANE_NAME`、`namingPlan` 與它們的測試，`lib.js` 的 `NAMED_KEY`，`editor.js` 的 `nameTitles()` 與 `tick()` 裡的呼叫。`tick()` 回到「停靠面板走 `follow`，否則 `claim`」。

改名前已經被命名為 `aidea` 的窗格會留著那個名字，與新的預設標題相同，看不出差別。使用者之後清掉名字，標題是資料夾名稱 `aidea`。

開檔時新開分頁的名稱 `aidea · <資料夾>` 是分頁名稱，與這個無關，保留。

### D4：安裝腳本要能清掉舊識別碼

兩處修改，都先寫測試（`tests/install.test.sh`）：

**按鍵區段不寫死名稱。** repo 的 `keys.json` 裡除了 `global` 以外的每個區段都當成「由本 repo 管理的區段」，逐一照現有的整段比對規則處理（相同就略過、Herdr 那邊沒有就寫入、與上次安裝相同就覆蓋、否則回報 drift）。另外，上次安裝的紀錄裡有、這次 repo 已經沒有的區段：Herdr 那邊與上次安裝相同就移除，不同就回報 drift（結束碼 2，`--force` 才移除），Herdr 那邊本來就沒有則略過。安裝紀錄的形狀改成「`global` 加上 repo 的所有其他區段」；舊紀錄的形狀（`{ global, "mod:ide" }`）剛好符合，不用轉換。

**移除不再安裝的 mod 資料夾。** 候選不看「這次有沒有刪到檔案」，而是從安裝紀錄來：上次安裝紀錄（`files.sha256`）裡出現過的 `mods/<名稱>/`，減去這次 repo 仍有追蹤檔案的資料夾。這樣上一次安裝刪完檔案、還沒刪資料夾就中斷，重跑時仍然找得到（安裝紀錄要到最後才更新）。

對每個候選，在印出清單之前就判斷（`--dry-run` 在動手之前就結束，所以不能等刪完檔案再看）：列出 `$home/mods/<名稱>/` 的全部項目，含隱藏檔，扣掉這次排定要移除的檔案。

- 資料夾不存在：略過。
- 剩下的只有 `gpui-kit.d.ts`、`jsconfig.json`（Herdr 自己寫入的）與 `.DS_Store`（macOS 在 Finder 開過資料夾就會留下），或什麼都不剩：排入移除，清單印 `rmdir mods/<名稱>`。
- 還有別的項目（這次安裝沒放過的檔案或子資料夾）：不動，清單印 `keep mods/<名稱> (has files this install did not put there)`。
- 舊檔在 Herdr 那邊被改過：走不到這裡。既有的移除判斷會先回報 `drift` 並以結束碼 2 離開，什麼都不寫，資料夾自然還在；加 `--force` 時該檔排入移除，資料夾照上面的規則一併移除。

動手時只 `rm -f` 上面那三個檔名，再 `rmdir`；不用 `rm -r`。`rmdir` 失敗（判斷之後有人放了新檔案）就當成複製途中失敗，結束碼 1，重跑即可。

`.DS_Store` 列為可以刪的是我的決定：它不是使用者的內容，不列的話在 Finder 開過舊資料夾就會讓清理卡住。

沒有採用的做法：升級時手動刪舊資料夾、手動改 `keys.json`。手動步驟容易漏，而且 `AGENTS.md` 規定不直接改 Herdr 那邊的編輯器檔案與按鍵。

### D5：Herdr 那邊的切換順序

安裝腳本不碰 layout，所以 layout 要手動改。安裝與改 layout 之間，layout 指向的 `ide` mod 已經不存在，那兩個區塊會是壞的；所以兩件事連著做，中間不停。

1. 請 Kay 先存檔，並關掉所有編輯窗格與編輯器開的分頁（它們記在各自的分頁裡，mod 是 `ide`，改名後打不開）。
2. 把 `keys.json`、`layouts/herdr-skillshare.json`、`layouts/pixel-hq.json` 備份到 repo 外。
3. `scripts/install.sh --dry-run`，確認清單是：五個新資料夾的寫入、舊檔案的移除、五行 `rmdir`、`keys`。結束碼 2 就停下來看原因。
4. `scripts/install.sh --no-check`，緊接著改兩個 layout 檔，再跑 `herdr-app check`（五個新 mod）與 `herdr-app status`。用 `--no-check` 是因為安裝腳本內建的檢查在 layout 還沒改之前跑，`status` 可能回報 layout 指向不存在的 mod。
5. layout 的修改只做對照表裡的替換：`herdr-skillshare` 改三個節點 id、兩處 `"mod": "ide"`、`link_handlers`；`pixel-hq` 只改 `link_handlers`。其餘不動。
   `link_handlers` 不能單純把 `"ide"` 換成 `"aidea"`：Herdr 第一次看到有連結規則的 mod 時，會自己把它加進目前顯示的個人 layout，時間點可能在我們改檔之前或之後。所以改之前先重新讀檔，目標是「沒有 `"ide"`、有而且只有一個 `"aidea"`」；改完等 2 秒再讀一次，確認沒有重複、也沒有被 Herdr 蓋回去，有的話再修一次。
6. 在 Herdr 的 `AGENTS.local.md` 更新那幾段對編輯器的描述，並記下這次改動與備份位置。

節點 id 改了之後，Herdr 存的點擊狀態（面板寬度、顯示或隱藏）對不上新 id，面板會回到 layout 檔寫的預設值（隱藏、620px）。那份狀態檔不能手動編輯，接受。

`pixel-hq` 是第三方的 layout，`AGENTS.local.md` 記的是「原樣安裝」。它的 `link_handlers` 是 Herdr 當初自動加的，改它不算動到作者的內容，但要在 `AGENTS.local.md` 註明。

### D6：規格與文件

- `openspec/specs/ide-panel-toggle`：需求文字裡的識別碼用 MODIFIED 換掉，第一條需求用 RENAMED 改名。資料夾名稱 OpenSpec 沒有改名的操作；封存之後用 `git mv` 改成 `aidea-panel-toggle`，並把檔案第一行的標題一起改，然後 `openspec validate --all`。
- `openspec/specs/editor-naming`：「編輯窗格的標題」改寫。
- `docs/spec.md`：所有識別碼；PN-12 到 PN-14 改成一條「標題來自資料夾名稱」；SC-01、KY-01、KY-03、KY-04、DK 章、KI-15 等提到名稱的條目。行為沒變的條目保留原本的驗證標記；內容實質改變的（窗格標題）標〔未驗證〕。
- `docs/internals.md`：檔案結構、「窗格標題」一節改成說明標題來自資料夾名稱、keys.json 一節、安裝腳本新增的兩個行為。
- `AGENTS.md`、`RECIPE.md`：路徑、指令範例、節點、鍵數。
- 已封存的 change 與 `docs/superpowers/plans/` 不改。

### D7：驗證方式

- 安裝腳本的兩個新行為：`tests/install.test.sh` 新增案例，先看它們失敗。
- 改名本身：既有的測試全部照過（路徑改了而已）；D1 的 grep 沒有結果。
- 五個新 mod 在 repo 外的副本上 `herdr-app check` 通過（安裝之前）。
- 安裝後：`herdr-app status` 沒有錯誤；`herdr-app do aidea.structure` 有反應；截圖確認分頁列按鈕、停靠面板、編輯窗格標題。
- 窗格標題不閃：無法用截圖證明「從來沒出現過 `ide`」，由 Kay 實際分割一次來看。
- 真實按鍵由 Kay 確認，清單在 tasks。

## Risks / Trade-offs

- **安裝與改 layout 之間畫面有兩個壞掉的區塊** → 兩步連著做，幾秒內完成；備份在手，出錯可以還原 layout 檔。
- **改名當下還開著的編輯窗格會壞掉** → 事前請 Kay 關掉；漏掉的事後關掉重開即可，沒有資料在裡面（未存檔的內容在安裝重載時本來就會消失）。
- **其他空間裡存著編輯窗格的分頁** → 同上，切過去時會看到壞掉的窗格，關掉即可。無法從指令列列出來，請 Kay 留意。
- **面板寬度與顯示狀態重設** → 接受（D5）。
- **分頁清單與最近檔案歸零** → Kay 已同意（D2）。
- **安裝腳本刪資料夾** → 只刪「上次裝過、repo 已不追蹤任何檔案、裡面只剩 Herdr 寫入的檔案與 `.DS_Store`」的資料夾；只刪指名的三個檔名再 `rmdir`，不遞迴刪除；有測試；`--dry-run` 會先列出來。
- **替換時誤傷含 `ide` 的一般英文字**（`side`、`hidden`、`provide`）→ 只替換對照表列出的具體字串，不做全域的字串取代；改完跑測試與 grep。
- **Herdr 第一次看到新資料夾時會自己改 layout 的 `link_handlers`**，與我們的修改撞在一起可能重複或互相蓋掉 → 見 D5 第 5 步：以結果為準、改完等 2 秒再確認。`mod.json` 的 `place` 是 `none`，不會自動停靠。
- **舊的 shared 鍵與安裝紀錄留著** → 沒有人讀，不影響。

## Migration Plan

見 D5。還原方法：在 repo 用 `git revert` 還原「改名」那幾個提交，但保留安裝腳本的修改（任務第 1 組是獨立的提交，就是為了這個），然後 `scripts/install.sh --no-check`，緊接著把備份的兩個 layout 檔放回去。新版的安裝腳本會把五個 `aidea*` 資料夾與 `mod:aidea` 區段當成「上次裝過、現在沒有」而移除，舊資料夾與 `mod:ide` 重新寫入。不要直接把備份的 `keys.json` 蓋回去：安裝腳本會依安裝紀錄處理按鍵，手動蓋回去反而讓它與紀錄對不上。

不能用「切回改名前的提交」來還原：那個版本的安裝腳本不會刪資料夾，五個 `aidea*` 資料夾會留在 Herdr 那邊，得手動刪。

## Open Questions

- 切換時先安裝再改 layout，兩步連著做，過程中 `herdr-app status` 沒有回報錯誤。Herdr 對「layout 指向不存在的 mod」停留較久時的反應仍然沒有實測過。
- `herdr-app` 沒有找到能列出其他分頁裡編輯窗格的指令（`status` 只有目前的畫面），切換前是請 Kay 自己關。
- 切換時 Herdr 自己重寫了 `herdr-skillshare.json`，欄位順序與備份不同；排序後比對，內容只差 D5 列的那幾行。
- 執行計畫把 `tests/install.test.sh` 分在兩個 Task 修改（安裝腳本的新行為、改名的字串替換），因為 Migration Plan 要求安裝腳本能單獨提交。
- 外部審查 2026-12-02：審查者甲 1 條（P2），審查者乙 6 條（Important 4、Minor 2），其中 1 條兩邊重複。逐條對照程式與 Herdr 的說明後都成立，已修：
  - 清理資料夾的候選原本是「這次有刪到檔案的資料夾」，中斷後重跑會漏掉 → 改成從安裝紀錄推出來。
  - 原本寫「刪完檔案之後再判斷」，但 `--dry-run` 在動手之前就結束 → 改成印清單之前判斷；檢查含隱藏檔；不遞迴刪除。
  - 還原步驟寫錯：改名前的安裝腳本不會刪資料夾 → Migration Plan 改成還原改名的提交、保留新的安裝腳本。
  - `link_handlers` 與 Herdr 的自動附加有先後問題 → D5 第 5 步。
  - 提案寫五個全域鍵，實際是六個 → 已改。
  - 對照表漏了按鍵動作的命名空間、快取的全域鍵、註解與測試函式名稱 → 已補進 D1。
  - 清掉窗格名字後回到 `aidea` 可以順手測、`editor-naming` 的 Purpose 要跟著 PN 條目合併更新 → 已補進任務。
