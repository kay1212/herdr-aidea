# aidea-identity Specification

## Purpose
編輯器 mod 的識別碼：資料夾、指令、按鍵區段、layout 節點與狀態的鍵一律用 `aidea`；從舊名稱 `ide` 升級時，安裝腳本清掉舊的資料夾與按鍵區段，已存的狀態不搬移。
## Requirements
### Requirement: 識別碼一律是 aidea
編輯器的主 mod SHALL 位於 `mods/aidea/`，四個搜尋小 mod SHALL 位於 `mods/aidea-files/`、`mods/aidea-symbols/`、`mods/aidea-text/`、`mods/aidea-recent/`。編輯器的指令 SHALL 以 `aidea.` 開頭，按鍵區段 SHALL 是 `mod:aidea`，shared 狀態與 localStorage 的鍵 SHALL 以 `aidea.` 開頭，命令面板的項目 SHALL 以 `aidea:` 開頭。本 repo 的 `mods/`、`keys.json`、`scripts/`、`tests/` 裡 SHALL NOT 留有以 `ide` 為名的 mod、指令、按鍵區段或狀態鍵。

#### Scenario: 用新的指令名稱
- **WHEN** 執行 `herdr-app do aidea.structure`，而且有顯示中的編輯器
- **THEN** 編輯器開啟檔案結構清單

#### Scenario: 舊的指令名稱
- **WHEN** 執行 `herdr-app do ide.structure`
- **THEN** 沒有編輯器回應這個指令

#### Scenario: 全域鍵
- **WHEN** 使用者按 ⇧⌘O、⌘O、⇧⌘F、⌘E、⇧⌘E 或 ⌥⌘E
- **THEN** 各自的作用與改名之前相同

#### Scenario: 編輯器裡的鍵
- **WHEN** 鍵盤焦點在編輯器裡，使用者按 `mod:aidea` 區段裡的任何一個鍵
- **THEN** 作用與改名之前 `mod:ide` 區段裡的同一個鍵相同

### Requirement: 安裝後不留下舊的識別碼
在已經裝過舊版的 Herdr home 執行 `scripts/install.sh` 之後，舊的五個 mod 資料夾（`mods/ide`、`mods/ide-files`、`mods/ide-symbols`、`mods/ide-text`、`mods/ide-recent`）SHALL 不存在，Herdr 的 `keys.json` SHALL 沒有 `mod:ide` 區段。要移除的資料夾 SHALL 由上次的安裝紀錄決定（上次裝過、這次 repo 已經沒有任何檔案的 mod 資料夾），不取決於這次有沒有實際刪到檔案。安裝腳本 SHALL 只在資料夾裡扣掉這次要移除的檔案之後，剩下的都是 `gpui-kit.d.ts`、`jsconfig.json`、`.DS_Store`（含隱藏檔一起檢查）或什麼都不剩時才移除它，而且 SHALL NOT 遞迴刪除；還有別的項目就保留資料夾並說明。`--dry-run` SHALL 列出會移除與會保留的資料夾。上次安裝寫入的按鍵區段被改過時 SHALL 照既有的規則拒絕寫入（結束碼 2），加 `--force` 才移除。安裝腳本 SHALL NOT 讀寫 layout 檔。

#### Scenario: 從舊版升級
- **WHEN** Herdr home 裡有上次安裝的五個舊 mod 資料夾與 `mod:ide` 區段，都沒被改過，執行 `scripts/install.sh`
- **THEN** 五個新資料夾寫入，五個舊資料夾消失，`keys.json` 有 `mod:aidea` 而沒有 `mod:ide`，結束碼 0

#### Scenario: 舊資料夾裡有別的檔案
- **WHEN** 舊的 mod 資料夾裡除了上次安裝的檔案與 Herdr 寫入的檔案，還有使用者自己放的檔案
- **THEN** 安裝腳本移除它裝過的檔案，保留資料夾與那個檔案，並印出一行說明

#### Scenario: 舊資料夾裡有隱藏檔
- **WHEN** 舊的 mod 資料夾裡除了上次安裝的檔案與 Herdr 寫入的檔案，還有一個使用者放的隱藏檔（例如 `.env`）
- **THEN** 資料夾與那個隱藏檔都保留

#### Scenario: 上次安裝中斷後重跑
- **WHEN** 舊的 mod 資料夾裡上次安裝的檔案已經不在了，只剩 `gpui-kit.d.ts` 與 `jsconfig.json`，而安裝紀錄還是舊的，執行 `scripts/install.sh`
- **THEN** 舊資料夾被移除

#### Scenario: 先看會做什麼
- **WHEN** 在從舊版升級的情況下執行 `scripts/install.sh --dry-run`
- **THEN** 清單裡每個舊 mod 資料夾各有一行 `rmdir`，而 Herdr home 沒有任何東西被改動

#### Scenario: 舊的按鍵區段被改過
- **WHEN** Herdr 的 `keys.json` 裡 `mod:ide` 區段與上次安裝時不同，不加 `--force` 執行安裝
- **THEN** 什麼都沒寫入，結束碼 2

#### Scenario: 全新安裝
- **WHEN** Herdr home 從來沒有裝過這個編輯器，執行 `scripts/install.sh`
- **THEN** 只寫入五個新資料夾與按鍵，不移除任何東西

### Requirement: 已存的狀態不搬移
改名之後，舊識別碼底下已存的分頁清單、專案樹開關與最近檔案紀錄 SHALL NOT 被讀取或搬移；新識別碼從空的狀態開始。

#### Scenario: 改名後第一次開某個專案
- **WHEN** 改名之前某個專案開著三個檔案分頁，改名並安裝之後第一次開這個專案的編輯器
- **THEN** 編輯器沒有開著的分頁，顯示空白頁

#### Scenario: 最近檔案
- **WHEN** 改名並安裝之後第一次按 ⌘E
- **THEN** 最近檔案清單是空的

