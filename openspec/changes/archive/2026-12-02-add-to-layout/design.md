## Context

Herdr 的規則（`~/.config/herdr-app/AGENTS.md`）：

- mod 要有 layout 節點指向它才會出現在畫面上。按鈕與面板各要一個節點，節點內容見 `RECIPE.md`。
- mod 讀得到目前的 layout（`layout()`），能用 `layout.set {layout}` 換掉個人 layout 的樹；內建 layout（`main`、`terminals`、`win98`）只接受外觀與點擊欄位，不接受結構。
- 內建 layout 要先 `layout.clone {name, as}` 才能改結構，複製後 Herdr 會切到複製出來的那一份。
- 命令面板的項目只能執行 app 指令，要跑 mod 的程式得用 `mod.open {name}` 開一個 mod。

- `run()` 送出的指令多數在呼叫返回之後才套用（`herdr.d.ts`），所以寫入後不能在同一拍讀 `layout()`。
- 通知用 `notify({ title, body?, level?, timeout? })`，`level` 是 `info`、`success`、`warning`、`error`。
- mod 在執行時不能讀別的 mod 的程式，所以小 mod 不能匯入 `mods/aidea/` 的檔案，只能開 `aidea` 的 overlay。
- `herdr-app check` 會載入 mod；有副作用的 `init()` 要先看 `checking()`。

已安裝的五個 layout（`main`、`terminals`、`win98`、`pixel-hq`、`herdr-skillshare`）都有一個 `content.tab` 是 `"active"` 的區塊（工作區），其中四個有 id 是 `tabs` 的區塊（分頁列，內容的 mod 各不相同）。`win98` 沒有分頁列區塊。layout 檔的最外層本身就是根節點，視窗層級的欄位（`titlebar`、`link_handlers` 等）與它的 `children` 放在一起。分頁列的上一層：`main`、`pixel-hq`、`terminals` 是 `column`，`herdr-skillshare` 是 `row`。工作區的上一層：`terminals` 是根節點的 `column`，其餘是 `row`。

## Goals / Non-Goals

**Goals:**
- 使用者不改檔案就能在自己的 layout 得到按鈕與面板。
- 不綁任何特定的 layout，不要求安裝別的 mod。
- 做不到時說清楚，不留下改到一半的 layout。

**Non-Goals:**
- 支援任何結構的 layout。只認下面 D2 的兩個定位點。
- 從 layout 移除 aidea。
- 附 aidea 自己的 layout。

## Decisions

### D1：判斷邏輯放在不匯入 Herdr 的模組

`mods/aidea/setup.js`，先寫 `tests/setup.test.mjs` 再實作。兩個函式都不改動輸入的物件。

`planSetup(tree)` 回傳：

```js
{
  tree,                              // 新的樹；changed 為假時與輸入內容相同
  added: { button, panel, links },   // 這次加了哪些
  missing: { button, panel },        // 沒有地方放而沒加的（已經存在的不算 missing）
  changed,                           // added 有任何一個為真
  complete,                          // 套用 tree 之後，按鈕、面板、連結三項是否都在
}
```

`missing.panel` 為真而且 layout 原本也沒有面板時，`added` 三項都是假、`changed` 是假：沒有面板，按鈕與連結登記都不加。

`landed(tree, added)`：`added` 裡為真的每一項是否都在 `tree` 裡（`aidea-toggle` 節點、`aidea-panel` 節點、`link_handlers` 裡的 `"aidea"`）。寫入後的驗證用它，不用再跑一次 `planSetup`：重新規劃在「沒有地方可加」時 `changed` 也是假，分不出是加好了還是根本沒加。

`pickCloneName(name, existing)`：回傳 `<name>-aidea`；已經在 `existing` 裡就依序試 `-aidea-2`、`-aidea-3`…。

### D2：定位點與插入方式

**面板**的定位點：`content.tab === "active"` 的區塊。**按鈕**的定位點：id 是 `tabs` 的區塊。兩者用同一套規則，依定位點上一層的類型決定：

- 上一層是 `row`：新節點插在定位點的正後面。
- 上一層是 `column`：用一個新的 `row` 取代定位點，子節點是定位點與新節點。定位點的 `size`、`min`、`max` 搬到新的 `row`，定位點自己不留尺寸（佔滿剩下的空間）。新的 `row` 沿用上一層的 `gap`。面板用的 `row` id 是 `aidea-work`；按鈕用的 id 是 `aidea-tabs-row`，並設 `resizable: false`（`row` 預設可以拖曳邊界，分頁列與按鈕之間不該有）。id 已經被用掉就加數字。
- 上一層是 `stack`，或定位點就是根節點：不加，記成 `missing`。`stack` 用 `active` 指著直接子節點的 id，包一層會讓它指到不存在的子節點；根節點被取代會丟掉視窗層級的欄位。這兩種請使用者照 `RECIPE.md` 手動加。
- 找不到定位點：記成 `missing`。

`missing.panel` 時整個命令不寫入。`missing.button` 時面板照加，通知裡說明沒有按鈕、可以用 ⌥⌘E。

**連結**：根節點的 `link_handlers` 沒有 `"aidea"` 就加在最後面。

節點內容與 `RECIPE.md` 相同：按鈕 `{ id: "aidea-toggle", type: "block", size: { px: 84 }, content: { mod: "aidea", props: { role: "toggle" } } }`；面板是 id `aidea-panel` 的 `column`，`hidden: true`、`size: { px: 620 }`、`min: 380`、`max: 1400`，裡面一個 id `aidea` 的區塊（`props: { role: "dock" }`）。實作時以 `RECIPE.md` 的節點為準，兩邊要一致。

已經有 id `aidea-toggle` 或 `aidea-panel` 的節點就不再加那一個，也不檢查它的位置與內容。

沒有採用的做法：用 mod 名稱找分頁列（每個 layout 的分頁列 mod 都不同）；讓使用者指定位置（違背這個功能的目的）；遇到 `stack` 時連 `active` 一起改（那是在改別人的節點，而且沒有實際的 layout 可以驗證）。

### D3：由誰執行

命令面板項目 `{ title: "aidea: Add to This Layout", command: "mod.open", args: { name: "aidea-setup" } }`。`mods/aidea-setup/` 與四個搜尋用的小 mod 相同做法：開 `aidea` 的 overlay 之後關掉自己。overlay 用 `{ mod: "aidea", kind: "popup", frame: "none", width: 1, height: 1, props: { view: "setup" } }`，不然預設是置中、讓視窗變暗的對話框，畫面會閃一下。`mods/aidea/main.js` 依 `view` 分派到 `setupview.js`。

`aidea-setup/main.js` 與 `setupview.js` 的 `init()` 開頭都是 `if (checking()) return;`，否則 `herdr-app check` 會真的去改 layout。

### D4：流程

在 `cx.spawn` 裡執行，因為指令要等呼叫返回後才套用：

1. 記下目標：`target = shared("layout")`（目前 layout 的名稱），`plan = planSetup(layout())`。
2. `plan.missing.panel` 而且沒有東西可加：通知「沒有工作區」，結束。這一步要在看 `changed` 之前，否則會被當成已經加過。
3. `!plan.changed`：通知「已經加過」；`!plan.complete`（缺按鈕又沒地方放）時用另一段文字說明沒有按鈕。結束。
4. 寫入 `plan.tree`，用短間隔重讀，最多約 1 秒。每次重讀都要兩件事同時成立才算成功：`shared("layout")` 仍然是 `target`，而且 `landed(layout(), plan.added)` 為真。不能只看 `aidea-panel` 在不在（只補按鈕或連結時面板本來就在），也不能重新跑 `planSetup` 看 `changed`（見 D1）。
   任何一次重讀發現 `shared("layout")` 不是 `target`：使用者在等待期間切走了。立刻停止，不再寫入、不複製，通知「layout 換了」。
5. 個人 layout 驗證不過：通知寫入失敗，不複製，免得每次失敗都多出一個 layout。

**內建 layout 在第 4 步之前就分流。** 實測（見 Open Questions）：`layout()` 沒有能分辨內建 layout 的欄位，而對內建 layout 試寫會跳出 Herdr 自己的錯誤通知（`layout.set failed`），所以不能用試寫當訊號。改用名稱：Herdr 的說明文件列出它內建的是 `main`、`terminals`、`win98`，`setup.js` 匯出 `SHIPPED = ["main", "terminals", "win98"]`。

`target` 在 `SHIPPED` 裡時，第 2、3 步照做（沒有地方放面板就不複製），然後：`copy = pickCloneName(target, layouts())`，`layout.clone { name: target, as: copy }`，等到 `shared("layout")` 變成 `copy`（實測約 0.1 秒，最多等 1 秒），把 `target` 換成 `copy`，對 `layout()` 重新 `planSetup`，再做第 4 步。等不到就停止並通知失敗。實測確認 `popup` overlay 的非同步工作會跨過這次切換繼續執行，所以不需要「直接寫新 layout 檔」的備案。

Herdr 之後若新增內建 layout 而這份名單沒跟上：那個 layout 會走個人 layout 的路，寫入被拒，使用者看到 Herdr 的錯誤通知（內容就是「請先複製」）加上我們的寫入失敗通知。不會弄壞東西。

### D5：通知的內容

英文（與 mod 其他介面文字一致），用 `notify()`：

| 情況 | `level` | 文字 |
| --- | --- | --- |
| 全部加好 | `success` | `aidea added to "<layout>"` |
| 加了面板，沒有地方放按鈕 | `warning` | `aidea panel added to "<layout>". No place for the button: use ⌥⌘E.` |
| 已經加過 | `info` | `aidea is already in "<layout>"` |
| 已經加過，但沒有按鈕也沒地方放 | `info` | `aidea is already in "<layout>" (no button: use ⌥⌘E)` |
| 沒有地方放面板 | `warning` | `This layout has no place to dock aidea. Nothing was changed.` |
| 等待期間 layout 換了 | `warning` | `The layout changed while aidea was being added to "<layout>". Run the command again there.` |
| 寫入失敗 | `error` | `Could not change "<layout>". See RECIPE.md to add aidea by hand.` |

前兩種成功的通知，用的是複製出來的 layout 時都在後面加上 `(a copy of "<原名>")`。

## Risks / Trade-offs

- [`layout()` 回傳的形狀、`layout.set` 的參數與失敗時的表現都沒有實測過] → 任務第 1 組先實測，結果不符就回頭改 D3、D4 再給 Kay 看。
- [實測要複製並切換 layout] → 在 Kay 同意後做，用複製出來的 layout 測，測完切回原本的 layout 並刪掉複製檔。
- [第三方 layout 的分頁列區塊 id 不叫 `tabs`，或定位點在 `stack` 裡] → 只加面板或不加，並說明；`RECIPE.md` 保留手動步驟。
- [個人 layout 寫入失敗與「內建 layout 不准改結構」分不出來] → D4 先找明確的訊號；個人 layout 失敗一律不複製。
- [包一層 `row` 可能改變原本的版面比例] → 尺寸欄位移到外層；在 `terminals`（複製後）實際看一次。
- [`layout.set` 寫入後 Herdr 存的點擊狀態對不上] → 只新增節點、不改既有節點的 id，既有的狀態不受影響。

## Migration Plan

純新增。還原：`git revert` 後重新安裝；已經被加進節點的 layout 不會自動還原，使用者要自己刪節點或用備份。

## Open Questions

- 實測 2026-12-02（臨時 mod，測完已刪，Kay 的 layout 檔沒有變動）：
  - `layout()` 回傳整個根節點，含視窗層級的欄位，改過之後可以原樣送給 `layout.set { layout }`。
  - `run()` 回傳 `null`，失敗也不丟例外；同一拍讀不到結果。`layout.set` 約 50ms 後讀得到，`layout.clone` 約 100ms 後 `shared("layout")` 變成新名稱。
  - `popup` overlay 的 `cx.spawn` 跨過 `layout.clone` 的 layout 切換後繼續執行，之後的 `layout.set`、`notify`、`layout.switch` 都有作用。
  - 複製出來的 layout 根節點有 `cloned_from`；內建的 `main` 沒有任何可分辨的欄位，第三方的 `pixel-hq` 也沒有 `cloned_from`，所以沒有明確的訊號。
  - 在 mod 裡對內建 layout 送結構修改：沒有生效，Herdr 自己跳出錯誤通知 `layout.set failed`。從指令列送則是回傳錯誤、不跳通知。
  - 複製剛完成後有一小段時間 `layouts()` 不含新的 layout（檔案其實在）。`pickCloneName` 只在複製之前用它，不受影響。
  - 包一層 `row` 的實際樣子沒有在這一組看，留到 5.2 用真正的實作看。
- 實機確認 2026-12-02：個人 layout（`pixel-hq` 的複製品）、`main`、`terminals`、`win98`、`herdr-skillshare` 各執行一次，結果與預期相同，測試用的 layout 都已刪除，原本五個 layout 檔沒有變動。「等待期間切換 layout」沒有重現出來：從指令列連著送兩個指令時，切換先完成，命令是在切過去的 layout 上從頭判斷。那條路只有 `landed` 的單元測試與程式裡的名稱檢查在保護。
- `terminals` 的複製品上，按鈕區塊的底色與分頁列略有不同（分頁列的底色是它自己的 mod 畫的，按鈕區塊沒有）。沒有處理。
- 外部審查第二輪 2026-12-02：1 條（P2），成立，已修：寫入後用「重新規劃沒有變動」當成功的判斷，使用者在等待期間切到沒有工作區的 layout 時會誤報成功 → 記下目標 layout 的名稱與這次要加的項目，驗證改成「還在目標 layout 而且那些項目都在」（`landed`），切走就停止。
- 外部審查 2026-12-02：審查者甲 3 條（P2），審查者乙 6 條（Critical 3、Important 2、Minor 1），重複的合併後逐條對照 `herdr.d.ts`、Herdr 的 `AGENTS.md` 與五個 layout 檔，都成立，已修：
  - 找不到工作區時 `changed` 也是假，會被誤報成「已經加過」→ D4 先判斷 `missing.panel`；`planSetup` 多回傳 `complete`，「已經加過但沒有按鈕」有自己的通知。
  - 寫入後只檢查面板在不在，只補按鈕時會誤報成功 → 改成重新跑一次 `planSetup` 驗證。
  - 指令不是同步套用，同一拍讀會把個人 layout 誤判成內建的 → 在 `cx.spawn` 裡等待後再讀。
  - 個人 layout 寫入失敗不該被當成內建 layout 而複製 → 分開處理。
  - 複製後 overlay 可能已經被關掉 → 列為實測項目，並準備了不靠 `layout.clone` 的做法。
  - 上一層是 `stack` 或定位點是根節點時包一層會弄壞 layout → 這兩種不加。
  - 按鈕外層的 `row` 要 `resizable: false`、沿用上一層的 `gap`、id 不能重複 → 已補進 D2。
  - 「只加了面板」的通知漏了複製的說明 → D5。
  - overlay 沒指定樣式會閃出變暗的對話框、`init()` 沒擋 `checking()` → D3。
  - 通知函式的參數與跨 mod 匯入其實文件裡有答案 → 移到 Context。
  - 任務漏了安裝前的 `git add` 與 `--dry-run`、幾處文件要同步 → 已補。
