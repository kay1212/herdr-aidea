# Herdr IDE mod 獨立成專案：設計

日期：2026-11-30
狀態：待 Kay 核准

## 1. 目的

Kay 在 2026-11-27 做了一個 Herdr 內的 JetBrains 風格程式編輯器 mod。程式目前只存在 `~/.config/herdr-app/mods/` 底下，那裡不是 git repo，說明文件與筆記散在三個地方。

Kay 打算長期維護與修正它，所以要：

1. 把所有相關資料集中到 `~/coding/kay/herdr-mod`，納入版本控管。
2. 先把「目前已做好的東西」寫成清楚的規格，之後的修正都以它為基準。

## 2. 目標、非目標、反目標

**目標**

- 這個資料夾成為編輯器 mod 的唯一本體，排成 Herdr 官方的 mod 分享格式。
- 一份逐項的行為規格，每項標明已驗證或未驗證。
- 一個安裝腳本，把本體複製到 Herdr 並檢查。
- 搬完後 Herdr 內的編輯器行為與搬之前完全相同。

**非目標（這一輪不做）**

- 不改任何編輯器行為，不修 bug，不重構。
- 不補做「未驗證」項目的驗證。
- 不公開到 GitHub 或 herdr.dev。
- 不搬執行時狀態（`data/ide/`、`shared.json` 裡的 `ide.*`）。
- 不建自動化測試框架。

**反目標（做了就算失敗）**

- 安裝腳本動到 Kay 其他的按鍵，或無聲蓋掉 Herdr 那邊臨時改過的檔案。
- 規格寫了實際上沒做到的功能，或把沒驗證過的寫成已驗證。
- repo 裡出現工作專案的名稱、路徑或程式碼。文件、範例、截圖都算，截圖裡的側欄空間名稱與分頁名稱也算。

## 3. 現況

Herdr 版本 0.1.18，home 在 `~/.config/herdr-app`。

layout 會變動：2026-11-27 建立編輯器時用的是 `pixel-hq`，2026-11-30 另一個工作階段裝了 `herdr-skillshare` 並切了過去。`link_handlers` 裡有 `ide` 的只有 `layouts/pixel-hq.json`，所以在其他 layout 下 cmd-click 檔案路徑不會開到編輯器。

| 位置 | 內容 | 處理 |
| --- | --- | --- |
| `mods/ide/` 的 `editor.js`（871 行）、`search.js`（230）、`lib.js`（292）、`link.js`、`main.js`、`mod.json` | 編輯器主體 | 原樣複製進 repo |
| `mods/ide/README.md`（239 行） | 實作說明 | 搬進 repo 成為 `docs/internals.md`，Herdr 那邊刪除 |
| `mods/ide-files`、`ide-symbols`、`ide-text`、`ide-recent` 各自的 `main.js`、`mod.json` | 開搜尋彈窗的小 mod，四份只差模式名稱 | 原樣複製進 repo |
| 各 mod 內的 `gpui-kit.d.ts`（每份約 800KB）、`jsconfig.json` | Herdr 自己寫入的型別檔 | 不進 repo，不由腳本管理 |
| `keys.json` 的 `global` 內 5 個鍵與整個 `mod:ide` 區段（23 個鍵） | 編輯器按鍵，和 Herdr 其他按鍵同檔 | 抽出這些鍵成為 repo 的 `keys.json` |
| `AGENTS.local.md` 內關於 ide 的段落 | 這台機器的筆記 | 改寫成指向 repo |
| 建立編輯器時所在的那個工作專案的 Claude 記憶 `herdr-ide-mod.md` | Claude 記憶筆記 | 更新成指向 repo |
| `data/ide/`、`shared.json` 的 `ide.panes` / `ide.open` / `ide.recent`、`seen.json`、各 layout 的 `link_handlers` | 執行時狀態與 Herdr 的登記 | 留在原地不動 |

現有 `README.md` 自己列出的未驗證項目：所有真實按鍵、滑鼠點擊、cmd-click 連結、取代與全部取代、衝突橫幅的兩個按鈕、淺色主題配色，以及 `mod:ide` 按鍵是否真的蓋過全域鍵。

## 4. 限制

- Herdr 只載入 `<home>/mods/<名稱>/` 下的 mod，所以 Herdr 那邊必須有一份實體檔案。
- Herdr 對 `mods/` 下的檔案存檔即熱重載；它自己寫的檔案（`jsconfig.json`、`.d.ts`、隱藏檔）不觸發重載。
- `keys.json` 是整個 Herdr 共用的單一檔案，裡面有 Kay 其他的按鍵與 `company-music` 等第三方 mod 的鍵。
- Herdr 規定合併別人的 `keys.json` 時，要取代使用者已在用的鍵必須先問。
- 無法對 Herdr 送按鍵。能用的只有 `herdr-app do <指令>`、`herdr-app shot`、`herdr-app status`、`herdr-app check <mod 資料夾>`。
- 機器上有 `bash`、`jq`、`git`、`rg`、`codegraph`。
- 程式註解規則依 Kay 的全域設定：只寫為什麼，不寫做了什麼。
- Herdr 那邊 `mods/ide*` 下任何檔案的寫入或刪除都會讓開著的編輯器窗格重載，未存檔的內容會消失，而且從外面看不出哪個分頁有未存修改。

## 5. 考慮過的做法

**repo 怎麼排**

- 採用：Herdr 官方的 mod 分享格式（資料夾長得跟 Herdr home 一樣，加 `RECIPE.md` 與 `preview.png`）。複製時路徑一對一，日後要公開不用重排。Kay 選定。
- 不採用：自訂的扁平結構。沒有好處，還得在腳本裡做路徑對應。

**兩邊怎麼同步**

1. **repo 是本體，安裝腳本複製到 Herdr。Kay 選定。** Herdr 那邊是實體檔案，與官方安裝方式一致，一定可行。代價是改完要跑一次腳本。
2. repo 是本體，Herdr 那邊用符號連結。改了立刻生效，但 Herdr 是否跟隨連結、熱重載是否有效都沒有文件保證，升級後可能壞。
3. 在 Herdr 那邊改，用腳本抓回 repo。開發時有熱重載，但本體變成不受版本控管的那一份。

## 6. 設計

### 6.1 資料夾結構

```
herdr-mod/
  mods/
    ide/           editor.js search.js lib.js link.js main.js mod.json
    ide-files/     main.js mod.json
    ide-symbols/   main.js mod.json
    ide-text/      main.js mod.json
    ide-recent/    main.js mod.json
  keys.json        只含編輯器的鍵：global 5 個、mod:ide 23 個
  RECIPE.md        官方格式的重建說明
  preview.png      編輯器截圖
  docs/
    spec.md        逐項行為規格
    internals.md   內部結構、踩過的坑、調整對照表
    superpowers/   設計與計畫文件
  scripts/
    install.sh
  AGENTS.md        給之後維護的 agent 看的工作規則
  .gitignore
```

`.gitignore`：`gpui-kit.d.ts`、`jsconfig.json`、`.DS_Store`、安裝狀態目錄。

### 6.2 搬遷

1. `git init`，分支 `main`。不設遠端。
2. 把第 3 節表列的程式檔原樣複製進來，一個位元組都不改。
3. 第一個含程式的提交就是「2026-11-27 建立時的原樣」，之後所有修正都能對它比對。
4. `mods/ide/README.md` 的內容移到 `docs/internals.md`，路徑與「改哪裡」的描述改成 repo 內的相對位置，內容不增刪。這是搬遷時手動做的一次性步驟，Herdr 那邊的 `README.md` 在確認 repo 內已有完整內容後刪除。（我的決定：留著會變成一份過時的說明。）刪除會觸發重載，所以動手前先問 Kay 編輯器裡有沒有未存檔的東西，得到回覆才刪。
5. 跑一次安裝腳本，確認第 8 節的驗收條件。

### 6.3 安裝腳本 `scripts/install.sh`

用 `bash` 加 `jq`。目標是 `${HERDR_APP_HOME:-~/.config/herdr-app}`。

**複製 mod**

- 對 repo `mods/` 下每個 mod，把受版本控管的檔案複製到 `<home>/mods/<名稱>/`。
- 不碰 Herdr 自己寫的 `gpui-kit.d.ts`、`jsconfig.json` 與隱藏檔。
- 內容相同的檔案不重寫，避免無謂的熱重載。
- 每次成功安裝後記下「裝了哪些檔案、各自的雜湊」，存在 repo 內一個不進版本控管的狀態目錄。

**防止蓋掉 Herdr 那邊的修改**

- 複製前，逐檔比對 Herdr 那邊的現況。如果某檔與上次安裝時記下的雜湊不同，而且也不等於 repo 現在的內容，就代表有人在 Herdr 那邊改過。
- 遇到這種情況：列出檔案、不做任何寫入、以非零狀態結束。要蓋掉必須加 `--force`。
- 沒有上次安裝紀錄時（第一次跑），直接拿 Herdr 那邊與 repo 比，有差異同樣停下。
- repo 裡刪掉的檔案：只移除「上次安裝紀錄裡有、repo 現在沒有」的檔案，不清其他東西。

**合併按鍵**

- `mod:ide` 區段整個屬於編輯器，以 repo 的內容取代。但它和 mod 檔案一樣要防蓋：記下上次安裝寫入的內容，如果 Herdr 那邊的 `mod:ide` 與紀錄不同、也不等於 repo 現在的內容，就停下列出差異，要取代必須加 `--force`。（我的決定：Kay 最可能直接在 `keys.json` 試按鍵，不能無聲洗掉。）
- `global` 區段只設定 repo `keys.json` 列出的鍵，其他鍵不動。
- 如果 `global` 裡某個鍵已存在、值不同、而且不是上次安裝時由本腳本設的，就停下並列出衝突，不寫入。要取代必須加 `--force`。
- 寫入前備份 `keys.json`。結果與現況相同時不寫入。

**檢查**

- 複製完對每個 mod 跑 `herdr-app check <資料夾>`，再看 `herdr-app status` 有無錯誤，任何一個失敗就以非零狀態結束並印出內容。
- 提供 `--dry-run`：只印出會做什麼。
- 目標 home 不是正在執行的那個 Herdr 時（例如測試用的暫存目錄），要能略過 `herdr-app check` 與 `herdr-app status`，旗標名稱由實作者決定。

### 6.4 文件

全部從實際程式寫，不只是改寫現有 README。

**`docs/spec.md`（主要交付物）**

- 繁體中文。寫行為，不寫實作。
- 章節：範圍與相依、編輯窗格畫面、指令與快捷鍵、跳到定義、找引用、補全、檔案與磁碟、窗格登記與開檔請求、搜尋彈窗四個模式、終端機連結處理、按鍵、元件限制與做不到的事、已知問題。
- 每一條行為帶一個狀態：
  - **已驗證**：2026-11-27 以指令加截圖驗證過，依現有 README 第 10 節的紀錄。
  - **未驗證**：README 列為未驗證的，以及程式裡有但 README 沒提到驗證紀錄的。
- 寫規格時若發現程式行為與 README 描述不一致，以程式為準寫進規格，並記在「已知問題」一節。這一輪不修。
- 規格不綁定特定 layout。連結處理一章寫明前提：使用中的 layout 的 `link_handlers` 要有 `ide`，Herdr 只在第一次看到這個 mod 時自動加進當時的個人 layout。「目前只有 `pixel-hq` 有登記」記在「已知問題」，這一輪不去改任何 layout。（我的決定）

**`RECIPE.md`**

- 依 Herdr `AGENTS.md` 規定的六段順序：名稱與一段描述加截圖、看到什麼、怎麼運作、用什麼做的、注意事項、完成條件。
- 英文（我的決定：這個格式是給 herdr.dev 與其他 agent 讀的，官方範例都是英文）。
- 比 `spec.md` 短，細節指向 `spec.md`。

**`docs/internals.md`**

- 現有 README 搬過來，見 6.2 第 4 步。

**`AGENTS.md`**

- 這是本體，不要直接改 Herdr 那邊的檔案；改完跑 `scripts/install.sh`。
- 測試方法：`herdr-app do ide.<指令>`、`herdr-app shot`、`herdr-app status`、`herdr-app check`，測完把焦點還給 Kay。
- 改行為時同步更新 `docs/spec.md` 的對應條目與狀態。
- 改快捷鍵要同時改 `editor.js` 的 `KEYS` 與 repo 的 `keys.json`。
- 先讀 Herdr 的 `~/.config/herdr-app/AGENTS.md`。

**`preview.png`**

- 用 `herdr-app shot` 擷取。`herdr-app shot` 拍的是整個視窗，含側欄。畫面上只能有以本 repo 為 root 的編輯器窗格、不含工作內容的終端，側欄與分頁列也不能出現工作專案的名稱。
- 在當下顯示的 layout 拍，不為了截圖切換 layout 或動 Kay 的空間與分頁。
- 做不到乾淨的畫面，這一輪就不放 `preview.png`，並在交付時說明。（我的決定：寧可缺圖，不冒險把工作內容放進版本紀錄。）

### 6.5 更新舊的指標

- `~/.config/herdr-app/AGENTS.local.md`：ide 段落改成簡短說明加「本體在 `~/coding/kay/herdr-mod`，從那裡改再安裝」。
- 那個工作專案的 Claude 記憶 `herdr-ide-mod.md`：更新位置與做法。
- 本專案的 Claude 記憶：新增一則同樣內容的指標。

## 7. 留給實作者決定

- 安裝狀態的檔案格式與目錄名稱。
- `install.sh` 的輸出格式、旗標以外的細節。
- repo 裡刪掉某個 `global` 鍵時，是否自動從 Herdr 的 `keys.json` 移除（建議：只在該鍵的值仍等於上次安裝設定的值時移除）。
- `spec.md` 各章的小節切法與條目編號方式。
- 提交的切分方式。

## 8. 驗收條件

1. repo 內 `mods/` 的程式檔與搬遷前 Herdr 那邊的檔案逐位元組相同。
2. 第一次跑 `scripts/install.sh` 後：Herdr 那邊的程式檔內容沒變；`keys.json` 以 `jq -S` 正規化後與搬遷前相同。
3. 再跑一次 `scripts/install.sh`：沒有任何寫入。
4. 防蓋測試在暫存的 `HERDR_APP_HOME` 進行，不碰真正的 Herdr：先安裝到暫存目錄，改其中一個 mod 檔案與 `mod:ide` 的一個鍵，再跑腳本，腳本要列出兩者、不寫入、非零結束。（我的決定：在真的 Herdr 上測會讓開著的編輯器重載。）
5. `herdr-app check` 對五個 mod 都通過，`herdr-app status` 無錯誤。
6. `herdr-app do pane.split` 開出以本 repo 為 root 的編輯器、`herdr-app do ide.structure` 有反應，截圖確認。在當下顯示的 layout 做，截圖存到 repo 外。測完關掉測試窗格並把焦點還回去。
7. `docs/spec.md` 的每條行為都有狀態標記，指令表與 `editor.js` 的 `KEYS`、repo 的 `keys.json` 三者一致。
8. 整個 repo（含本設計文件）以不分大小寫搜尋，找不到工作專案的名稱，也找不到 `/Users/kay/coding/` 底下本 repo 以外的路徑。要搜的名稱清單不寫進 repo，實作時從 `~/coding` 的目錄名稱取得。
