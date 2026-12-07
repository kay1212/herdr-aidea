## Context

- 分頁列的 `aidea` 按鈕是 layout 節點 `aidea-toggle`（`block`，84px，`props.role: "toggle"`）。`main.js` 依 `role` 選畫面，`toggle.js` 的 `ToggleView` 畫圖示 `mods/aidea/open-aidea.svg` 加文字 `aidea`，用 `dock.js` 的 `panelState(layout(), "aidea-panel")` 決定外觀，點擊執行 `layout.toggle`。
- 底部 git 面板是節點 `aidea-git-panel`，目前只能用 ⌥⌘G（`keys.json` 的 `layout.toggle:aidea-git-panel`）與命令面板 `aidea: Toggle Git Panel` 開關。面板標題寫 `Git`（`gitview.js`）。
- `setup.js` 的 `planSetup` 決定 `aidea: Add to This Layout` 加什麼、放哪裡。按鈕用 `putBeside(tabs, button(), { id: "aidea-tabs-row", fixed: true })`：`tabs` 的上一層是 `row` 就插在右邊，是 `column` 就包一個不可拖曳的 `row`。右側面板放不進去時整個命令不加任何東西。
- 各 layout 的分頁列（唯讀查過 `~/.config/herdr-app/layouts/`）：

  | layout | `tabs` 的上一層 | 現有 `aidea-toggle` |
  | --- | --- | --- |
  | `pixel-hq` | `work`（`column`，`resizable: false`） | 無 |
  | `main` | `work`（`column`，`resizable: false`） | 無 |
  | `terminals` | `root`（`column`） | 無 |
  | `win98` | 沒有 `tabs` | 無 |
  | `herdr-skillshare` | `tabs-row`（`row`，`resizable: false`） | 有，後面是 `skillshare-toggle` |

- Kay 新放進 repo 的圖檔：`mods/aidea/aidea.svg`、`mods/aidea/agita.svg`，都是 16×16、全彩、不連網路。

## Goals / Non-Goals

**Goals:**
- `aidea` 按鈕換上 `aidea.svg`。
- 分頁列有 `agita` 按鈕，點擊效果與 ⌥⌘G 相同，外觀反映 git 面板的狀態。
- `aidea: Add to This Layout` 在 `pixel-hq`、`main` 上會加 agita 按鈕；已經裝過 aidea 的 layout 再執行一次會補上。
- 使用者看得到的地方，git 面板都叫 agita。

**Non-Goals:**
- 改節點 id、`role`、檔名、規格名稱、`git-script` 命令、⌥⌘G。
- 讓 agita 按鈕出現在沒有 git 面板的 layout。
- 按鈕顯示分支名稱或其他狀態。

## Decisions

### D1 aidea 圖示

`toggle.js` 改用 `mods/aidea/aidea.svg`；`open-aidea.svg` 從 repo 刪除（Kay 的工作目錄已刪），安裝腳本會從 Herdr 那邊清掉這個檔案。

### D2 一個 `ToggleView`，兩種設定

`toggle.js` 的 `ToggleView` 改成依 `role` 取設定，不另寫一個 class：

| role | 元素 id | 圖檔 | 文字 | 面板 id |
| --- | --- | --- | --- | --- |
| `toggle` | `aidea-toggle-button` | `mods/aidea/aidea.svg` | `aidea` | `aidea-panel` |
| `git-toggle` | `agita-toggle-button` | `mods/aidea/agita.svg` | `agita` | `aidea-git-panel` |

外觀規則不變：面板顯示時選取色，隱藏時一般色，layout 沒有該面板時半透明、不能按。點擊執行 `run("layout.toggle", { id })`，與 ⌥⌘G 用同一個命令。`main.js` 把 `role === "toggle" || role === "git-toggle"` 都交給 `ToggleView`。

替代做法：兩顆按鈕畫在同一個節點裡。不採用，因為已經裝好的 layout 裡那個節點寬度寫死 84px，必須修改既有節點，兩顆按鈕也不能分開擺（Kay 選了獨立節點）。

### D3 新節點

`setup.js` 開頭加第四個節點，與 `RECIPE.md` 一致：

```js
const gitButton = () => ({ id: "agita-toggle", type: "block", size: { px: 84 }, content: { mod: "aidea", props: { role: "git-toggle" } } });
```

84px 與 `aidea` 按鈕相同：兩者都是 16px 圖示加五個字母。

### D4 放置規則

`planSetup` 的 `added` 與 `missing` 各多一個 `gitButton`：

- 加入的前提：layout 沒有 `agita-toggle`，而且這次執行之後 layout 會有 git 面板，也就是 `hasGit || (!missing.panel && !missing.git)`。寫成這樣，右側面板放不進去（整批不加）時 `missing.gitButton` 也是假。沒有 git 面板時不加，也不列為缺少：通知已經會說 agita 沒有地方放。
- 錨點：`aidea-toggle`（已經有的，或這次剛加的）；沒有時用 `tabs`。
- 錨點在 `aidea` 按鈕放完之後才找（`aidea-toggle`，找不到才用 `tabs`），不能沿用放之前找到的 `tabs`：`aidea` 按鈕可能剛把 `tabs` 包進新的 `row`。
- 用現有的 `putBeside(錨點, gitButton(), { id: "aidea-tabs-row", fixed: true })`：錨點的上一層是 `row` 就插在錨點右邊；是 `column` 就包一個不可拖曳的 `row`。這次同時加 `aidea` 與 `agita` 時，`aidea` 先放，`agita` 接在它右邊，兩顆在同一個 `row` 裡。
- `missing.gitButton`：要加但錨點不能放（沒有錨點，或錨點的上一層是 `stack`／根節點）。判斷在任何東西移動之前就能做：`aidea` 按鈕這次會加時，加完它一定在 `row` 裡；不會加時，錨點就是現有的 `aidea-toggle` 或 `tabs`。
- 右側面板放不進去時整個命令不加任何東西的規則不變，agita 按鈕也不加。
- `complete` 多檢查 `agita-toggle`；`changed` 與 `landed` 多算 `gitButton`；`none` 與輸入不是物件時回傳的 `missing` 都帶 `gitButton: false`。

各 layout 的結果：

| layout | agita 按鈕的位置 |
| --- | --- |
| `pixel-hq`、`main` | 與 `aidea` 按鈕一起包進新的 `aidea-tabs-row`（`tabs`、`aidea-toggle`、`agita-toggle`），不可拖曳 |
| `terminals` | 同上，`row` 在 `root` 裡 |
| `win98` | 沒有分頁列，不加；通知說明可以用 ⌥⌘G |
| `herdr-skillshare` | 插在 `aidea-toggle` 與 `skillshare-toggle` 之間 |

### D5 通知

`setupview.js` 的 `gaps`：

- `missing.git`：`No place for agita.`（原本是 `No place for the git panel.`）
- `missing.gitButton`：`No place for the agita button: use ⌥⌘G.`
- `missing.button`：`No place for the button: use ⌥⌘E.` 改成 `No place for the aidea button: use ⌥⌘E.`，兩句並排時才分得出是哪顆。

只補了容器的標題 `aidea git panel can now be resized in …` 改成 `agita can now be resized in …`。只補了 agita 按鈕（或同時補了容器與按鈕）時，標題照新增項目的規則是 `aidea added to …`。

### D6 改名 agita 的範圍

改：

- `mod.json`：`aidea: Toggle Git Panel` → `agita: Toggle Git Panel`，`words` 加 `agita`。
- `gitview.js` 面板標題 `Git` → `agita`。
- D5 的通知文字。
- 文件：`docs/spec.md`、`docs/internals.md`、`RECIPE.md`、`AGENTS.md` 裡指這個功能的「git 面板」改成「agita」（例如「agita（底部 git 面板）」第一次出現時說明一次，之後用 agita）。指 git 本身的地方（git 指令、git repo）不改。
- OpenSpec：只改這次行為有變的條目（`git-panel` 的「底部 git 面板的顯示與隱藏」定義 agita 這個名稱，`layout-setup` 的四條）。其他條目沿用「git 面板」的寫法：OpenSpec 的 delta 只能整條替換，為了換用詞把十幾條沒變的規格整條重寫，審查時看不出哪裡是真的改了行為。`docs/spec.md` 等說明文件則全部改用 agita。

不改：節點 id `aidea-git-panel`、`aidea-git-split`、`role: "git"`、`GitView`、`git*.js`、`git-script`、規格名稱 `git-panel`、程式註解、⌥⌘G。理由：id 與 role 寫在使用者的 layout 檔裡，改了已經裝好的 layout 會找不到；其餘只是內部名稱，改了沒有使用者看得到的差別。

### D7 驗證

- `tests/setup.test.mjs` 加案例：`pixel-hq`、`main`、`terminals`、`win98`、`herdr-skillshare` 的形狀；同時加兩顆按鈕的順序；只缺 agita 按鈕的補上；沒有 git 面板時不加；錨點在 `column` 裡時包 `row`；`landed` 與 `complete`。
- 實機：`pixel-hq` 的複製品執行命令，看兩顆按鈕的位置、點 agita 開關面板（「layout 沒有 git 面板時停用」沿用 `aidea` 按鈕同一段程式，不另做實機確認）；Kay 的 `herdr-skillshare` 執行命令補上按鈕（先備份）。按鈕的點擊由 Kay 實際點。
- 圖示：截圖確認兩個圖示都完整顯示（截圖存 repo 外，用完刪除）。

## Risks / Trade-offs

- [`main` 的寫入深度] 分頁列被包進新的 `row`，`main` 原本就超過 mod 參數的 16 層限制，會走命令列路徑 → 已有的 D4a 路徑處理，沒有新風險；KI-37 的空窗照舊。
- [舊的 `open-aidea.svg`] 安裝腳本會刪掉 Herdr 那邊的舊檔；若有人手動在 layout 或其他 mod 引用它會失效 → 只有 `toggle.js` 引用，可接受。
- [改名的範圍] 文件裡「git 面板」出現約 56 處，逐一判斷是指功能還是指 git → 實作時逐處看，不用全域取代。

## Open Questions

- 外部審查 2026-12-07：0 Critical、2 Important、3 Minor。採納：`docs/spec.md` 漏列的同步項目（KY-04、KI-15、DK-01 退回、LS 項目數）、放置判斷的三個實作細節、`No place for the aidea button`、`herdr-app check` 對副本跑。未採納：`agita.svg` 綠色節點的位置（圖是 Kay 畫的，放大看線端與圓圈相接，是否調整由 Kay 決定）。

- 最終審查 2026-12-07（整個分支）：0 Critical、0 Important；三項清理已修（RECIPE.md 過時的附註、LS-02 的驗證附註、`toggle.js` 改用 `init(p)`）。留下不改的：
  - `docs/spec.md` DK 章開頭寫「加兩個節點」：DK 講的是停靠面板本身，仍然正確。
  - DK-02、DK-03 沒有註明 `ToggleView` 改寫過：`toggle` 的設定就是原本的值，程式路徑沒變。
  - GP-72 不在數字順序上，只影響閱讀順序。
  - `tests/setup.test.mjs` 的 `terminals`、`win98` 形狀是近似的：審查者對真正的 layout 檔跑過 `planSetup`，結果相同。
  - `aidea.svg`、`agita.svg` 裡的 `<!-- ... -->` 註解寫的是「是什麼」：圖是 Kay 畫的，要不要清掉由 Kay 決定。
  - `"aidea-git-panel"` 在 `toggle.js`、`gitview.js`、`setup.js` 各寫一次；可以考慮在 `dock.js` 匯出常數。
  - 已經有 `aidea-toggle` 但它的上一層是 `stack` 或根節點時，agita 按鈕記成缺項，不會退回放在 `tabs` 右邊。符合規格；有人回報再考慮改，屆時要同步改規格。
  - 停用外觀（layout 沒有 `aidea-git-panel`）與 `main`、`terminals`、`win98` 上的放置沒有實機確認（GP-72、LS-19 維持〔未驗證〕）。
