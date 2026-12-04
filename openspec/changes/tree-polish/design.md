## Context

- `mods/aidea/tree.js` 的 `menuItems(target, clip)` 用一個「組的陣列」產生項目，組與組之間自動插入分隔線；最後一組目前是 `["rename", "delete"]`，根目錄沒有這一組。`menuSize` 依項目數與分隔線數計算高度。
- `mods/aidea/treemenu.js` 的 `perform(view, cx, plan)` 是所有檔案操作的共用流程；`plan.kind === "trash"` 成功時呼叫 `applyRemoval`，之後清快取、重讀、持久化、回傳 `true`。成功時目前沒有任何訊息；失敗時用 `view.say(failureText(result, plan))`。
- `mods/aidea/editor.js` 的 `loadDir`，在 `ls` 成功而且新的清單與原本的相同（`sameRows`）時，清掉 `loading` 就返回：不寫入、不清理、不重畫。這是為了自動更新每一輪重讀十幾個資料夾時不要每個都重畫。清理（`goneDirs`）只在寫入之後做。
- `ls` 失敗（結束碼不是 0）時寫入空清單而且不清理。

## Goals / Non-Goals

**Goals:**

- 三個項目各自以最小的改動完成，不動其他行為。

**Non-Goals:**

- proposal 列的不在範圍內項目。

## Decisions

### D1 Delete… 獨立成最後一組

`menuItems` 的組從 `[…, ["rename", "delete"]]` 改成 `[…, ["rename"], ["delete"]]`（根目錄兩組都沒有）。分隔線由現有的邏輯自動插入，`menuSize` 的高度自動多 9px。不需要改 `treemenu.js` 或 `editor.js`。

**為什麼不是把 Delete… 移到別的位置或加確認的延遲**：分隔線是最小的改動，和其他編輯器的慣例一致（破壞性的項目自成一組放在最後）。刪除本來就還有一個確認彈窗。

### D2 刪除成功的訊息放在 `perform`

`perform` 的成功路徑裡，`plan.kind === "trash"` 時 `view.say(\`Moved ${L.basename(plan.from)} to the Trash\`)`，放在 `applyRemoval` 與重讀之後、回傳之前。

- 名稱用檔名（路徑最後一段），和失敗訊息 `No longer exists: <名稱>` 一致。
- 刪除執行期間才被修改而留下來的分頁（顯示「已刪除」橫幅）不影響訊息：檔案確實已經進了垃圾桶。
- 只有 `trash` 加訊息；新增、改名、貼上成功後使用者在樹上直接看得到結果，不加。

### D3 清單相同時仍然清理，只是不重畫

`loadDir` 在 `ls` 成功（`ok` 為真）時一律做清理；「清單相同」只決定要不要寫入與重畫：

1. `ok` 而且 `sameRows`：不寫入 `entries`。
2. `ok`：用 `goneDirs` 清理，記下有沒有清掉任何東西。
3. 重畫（`cx.notify()`）的條件：有寫入，或有清掉東西。

`ls` 失敗的兩種情況（`r === null` 與 `r.code !== 0`）不變：`ok` 為假，不會進清理分支，即使連續兩次失敗都是空清單也不會清掉展開狀態。

這樣原本「相同就什麼都不做」的省事效果還在（沒有東西要清時不重畫），而讀取失敗後變空的情況會在下一次成功讀取時清乾淨。

**替代方案**：只在原本的清單不是空的時候才提早返回。它也修得好這個情況，但空的資料夾（很常見）每一輪都會寫入並重畫，等於把先前省掉的重畫又加回來一部分。

## Risks / Trade-offs

- [選單高 9px，靠近底部時翻轉的位置略有不同] → `menuPosition` 用的是 `menuSize` 算出來的高度，自動跟上。
- [`goneDirs` 每一輪對每個看得到的資料夾都跑一次] → 它只是掃過 `expanded` 與 `entries` 的鍵，數量是幾十個的等級。
- [刪除成功的訊息蓋掉同時出現的其他狀態列訊息] → 狀態列本來就只顯示最新的一則，四秒後消失。
