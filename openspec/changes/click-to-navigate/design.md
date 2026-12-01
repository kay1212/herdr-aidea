## Context

現有的跳轉在 `mods/ide/editor.js`：`definition(cx)` 與 `usages(cx)` 都以目前分頁的游標位置（`selected_range().start`）為準，用 `L.wordAt` 取游標下的識別字；游標下沒有識別字時顯示 `Nothing under the cursor`。兩者由 `command()` 的 `definition`、`usages` 兩個指令呼叫。

程式編輯區是 `div().id("ide-editor")` 包著 `Editor.new(tab.state)`，外層已經有一個 `on_mouse_down("left", …)` 用來記住焦點在編輯區。

`tick`（每 0.4 秒）會把目前分頁的選取範圍記在 `tab.at`。

2026-12-01 用臨時的實驗窗格（一個編輯元件、外層記錄滑鼠事件）由 Kay 實際點擊，得到：

- 外層的 `on_mouse_down("left")` 與 `on_mouse_up("left")` 都會收到事件，事件帶 `modifiers`（`platform` 是 ⌘、`shift`、`alt`、`control`）。
- 外層的按下事件處理執行時，編輯元件已經把游標移到點擊的位置了。
- 按著 ⌘ 點：游標正常移到點的字上，選取範圍是空的，元件沒有其他反應。
- 按著 ⇧⌘ 點：元件把選取範圍從「原本的游標」延伸到「點擊處」。原本游標在位移 145、點在位移 51，結果是 51 到 145。`selected_range()` 只給起點與終點，不說哪一端是點擊處。

## Goals / Non-Goals

**Goals:**

- 一個動作完成跳到定義或找引用。
- 一般的點擊、拖曳選取、⇧ 點擊延伸選取都照常運作。
- 判斷不出點在哪裡時寧可不動作，不對錯的名稱執行。

**Non-Goals:**

- 滑鼠移到名稱上時的提示（底線、手形游標）。
- 改變跳到定義或找引用本身的規則。
- 自己從滑鼠座標換算文字位置（元件不提供行高與捲動位置）。

## Decisions

### D1：在放開時觸發，按下時只記錄

外層的 `on_mouse_down("left")` 記下一筆「按下」：

```
{ mods, before: tab.at, down: 目前的選取範圍 }
```

`before` 是點擊之前最後一次記到的選取範圍（`tab.at`，由 `tick` 更新）。要在按下時就抄一份，因為按住超過 0.4 秒的話 `tick` 會把 `tab.at` 更新成點擊之後的值。

外層的 `on_mouse_up("left")` 取目前的選取範圍當作 `up`，連同那筆「按下」交給 D2 的函式判斷，然後清掉那筆記錄。沒有對應的「按下」記錄（按下時不在編輯區內）就不做事。

在放開時才觸發，是為了分辨點一下與拖曳：拖曳時按下與放開的選取範圍不同。

### D2：判斷邏輯放進純函式

`mods/ide/click.js`，不匯入 Herdr 模組：

```
clickTarget({ mods, before, down, up }) → null | { action: "definition" | "usages", offset }
```

- `mods.platform` 為假，或 `mods.alt`、`mods.control` 任一為真：回傳 null。
- `down` 與 `up` 的起點或終點不同（拖曳）：回傳 null。
- 沒有按 ⇧：動作是 `definition`。`up` 是空的選取（起點等於終點）才回傳它的位置；不是空的回傳 null（元件的行為與實驗時不同，不猜）。
- 有按 ⇧：動作是 `usages`，要找出點擊的那一端：
  - `up` 是空的選取：就是那個位置（點在原本游標的位置上）。
  - `before` 不存在：回傳 null。
  - `up` 的一端等於 `before` 的起點或終點、另一端不是：另一端是點擊處。
  - 兩端都對得上，或兩端都對不上：回傳 null。

### D3：觸發時做什麼

`clickTarget` 回傳結果之後，先用 `L.wordAt(內容, offset)` 確認那個位置有識別字，沒有就不做事、不顯示訊息（鍵盤指令在這種情況會顯示 `Nothing under the cursor`，但滑鼠誤點的機會多，不該每次都跳訊息）。

有識別字時：

- `usages`：先把選取範圍設成 `{ start: offset, end: offset }`，收掉 ⇧ 點擊拉出來的選取，再呼叫 `this.usages(cx)`。
- `definition`：直接呼叫 `this.definition(cx)`，游標已經在那裡。

之後的行為（找不到時的訊息、多個候選時開面板、跳轉歷史）都是現有函式的，不另外處理。

滑鼠事件處理不在 `render` 期間執行，可以改選取範圍。

### D4：不另外加按鍵或設定

不新增 `KEYS` 項目，不改 `keys.json`。這是滑鼠手勢，不經過指令系統。

### D5：驗證方式

- `click.js` 用自動測試。
- 實際點擊無法從指令列送出，由 Kay 手動確認，交付時給清單。`docs/spec.md` 的對應條目在 Kay 試過之前標未驗證。
- 安裝後用 `herdr-app status` 確認沒有錯誤。

## Risks / Trade-offs

- **⇧⌘ 點擊靠 `tab.at` 判斷點在哪一端，而 `tab.at` 最多落後 0.4 秒** → 用鍵盤移動游標後 0.4 秒內就 ⇧⌘ 點擊，兩端都對不上，這次點擊不動作（留下一段選取）。再點一次即可。寧可不動作也不對錯的名稱找引用。
- **元件未來改變 ⌘ 點擊的內建行為**（例如變成多游標）→ D2 在選取範圍不是空的時回傳 null，功能會失效但不會做錯事。
- **⇧⌘ 點擊會短暫出現一段選取再消失** → 放開滑鼠時就收掉，時間很短。
- **畫面部分沒有自動驗證** → 見 D5。
- **安裝會讓開著的編輯器重載** → 照現有規則，安裝前先問 Kay。

## Open Questions

（目前沒有。）
