## 1. 純邏輯與測試（`mods/ide/find.js`、`tests/find.test.mjs`）

- [x] 1.1 先寫失敗的測試再實作 `findMatches(text, query, caseSensitive, limit)`：不重疊、由前往後、不分大小寫與區分大小寫、空搜尋字回傳空陣列、到上限為止
- [x] 1.2 先寫失敗的測試再實作 `matchRows(text, matches, length, start, count)`（design D2、D7）：行號、去掉符合處之前的行首空白、搜尋字是空白且符合處在行首縮排內、符合處在行首與行尾、同一行的第二個符合處、tab 先換成空白再截、符合處之前超過 20 欄寬以 `…` 截斷（含前面是 40 個中文字、前面是一串非行首 tab 兩種情況）、符合處超過 120 欄寬、三段合計不超過 240 欄寬、行尾的 `\r` 去掉、檔案最後一行沒有換行、只回傳 `start` 起 `count` 個、`start` 不是 0 時行號仍正確
- [x] 1.3 先寫失敗的測試再實作 `windowStart(at, total, size)`：總數不超過視窗大小、目前列在開頭附近、在中間、在結尾附近
- [x] 1.4 先寫失敗的測試再實作 `stepIndex(at, by, total, unvisited)`：往後、往前、頭尾繞回、`unvisited` 時往後停在原地而往前照常
- [x] 1.5 先寫失敗的測試再實作 `keepsQuery(selection, match)`：選取是空的、選取等於目前符合處（含大小寫不同的情況，因為只比範圍）、選取是別的範圍、沒有目前符合處
- [x] 1.6 先寫失敗的測試再實作 `displayWidth(text)`：英數、中文、全形符號、混合

## 2. 編輯器接線（`mods/ide/editor.js`）

- [x] 2.1 `findUpdate` 改用 `findMatches`；`bar.state`、`bar.text`、`bar.unvisited` 在一開始就寫入；分頁沒有編輯元件、搜尋字是空的、沒有符合處這三條路最後都要呼叫 `syncMatchPanel()`，不能提早返回跳過（design D4）；`findStep` 改用 `stepIndex`
- [x] 2.2 新增 `syncMatchPanel()`（design D1、D3、D4）：用 `windowStart` 與 `matchRows` 建立 `{ kind: "matches", title, items, start, total, capped, at }`，呼叫 `panelScroll.scroll_to_item(at - start)`，不移動焦點；沒有符合處、搜尋字為空或分頁未載入時只關掉 `kind === "matches"` 的面板。在 `findUpdate` 與 `findStep` 的結尾呼叫
- [x] 2.3 `renderPanel` 依 `panel.kind === "matches"` 分兩種畫法（design D2、D3）：符合處的列是固定寬靠右的行號加三段文字；選取狀態與點擊都用 `panel.start + i`；副標顯示 `N matches`，達上限時加 `+`；引用面板的畫法與副標不變
- [x] 2.4 點擊符合處面板的列（design D5）：位移從 `bar.matches[索引]` 取，不走 `panelPick` 的 `panel.items[索引]`；設定 `bar.at` 與 `bar.origin`、`bar.unvisited` 設為假、跳到該符合處、更新面板、依 2.7 的方式交出焦點
- [x] 2.5 抽出設定 `this.bar` 的小函式，`closeBar`、`goto`、`structureOpen`、`completeOpen` 都改用它，由它關掉符合處面板（design D4）
- [x] 2.6 目前檔案換了與重新載入（design D4）：`render` 開頭檢查 `bar.state` 是否仍是目前分頁的編輯元件，不是就分三種情況處理：沒有分頁時清掉 `this.bar` 與符合處面板而不動焦點；分頁沒有編輯元件時清空符合處並關面板；有編輯元件時以它的游標為起點執行 `findUpdate(false)`；`replaceBuffer` 重載目前分頁時執行 `findUpdate(false)`
- [x] 2.7 焦點等落地完成才給（design D6）：交出焦點時先把焦點放到 `this.handle` 並記下待辦；`settle` 選取完最後一個位置後，`this.handle.is_focused()` 為真而且分頁仍是目前分頁才呼叫 `focusEditor()`；待辦記號在 `jumpOffset` 開頭與 `settle` 結束時都清掉
- [x] 2.8 `findNext`、`findPrev` 指令在尋找列開著時，`findStep` 之後 `bar.at >= 0` 才依 2.7 交出焦點；搜尋輸入框的 Enter 與尋找列的 `↑` `↓` 按鈕維持不移動焦點
- [x] 2.9 編輯元件的 `change` 處理（design D6）：尋找列開著、是目前分頁、內容不等於 `bar.text` 時，以游標位置為起點執行 `findUpdate(false)` 並要求重畫
- [x] 2.10 `findOpen` 在尋找列已開著時不重建 `bar`，把焦點放到搜尋輸入框；只有 `selectionText()` 不是空的而且 `keepsQuery` 為假時，才設定 `bar.origin`、放入新搜尋字並直接執行 `findUpdate(true)`；其他情況不重算、不跳轉（design D6）
- [x] 2.11 停靠面板切換工作區（design D4）：`switchTo` 之後若該工作區的尋找列開著，把搜尋輸入框設回 `bar.query`；搜尋輸入框的 `change` 處理在內容等於 `bar.query` 時不做事

## 3. 文件（`docs/spec.md`、`docs/internals.md`、`RECIPE.md`、`AGENTS.md`）

- [x] 3.1 `docs/spec.md`：更新 CM-25 到 CM-30 與 CM-06，新增符合處面板的條目（都標未驗證），在元件限制一章補上「焦點不在編輯元件上時不畫選取反白」
- [x] 3.2 `docs/internals.md`：`find.js`、符合處面板與結果面板共用的方式、焦點等落地完成才給、`bar.text` 的用途
- [x] 3.3 `RECIPE.md`：尋找的說明與注意事項
- [x] 3.4 `AGENTS.md`：測試指令加上 `tests/find.test.mjs`

## 4. 安裝與確認

- [ ] 4.1 問過 Kay 後執行 `scripts/install.sh`；`herdr-app check` 與 `herdr-app status` 無錯誤；用 `herdr-app do ide.find` 加截圖確認尋找列仍會出現，截圖存到 repo 外
- [ ] 4.2 交給 Kay 一份手動確認的清單，窗格形式與停靠面板形式各試一次：
  - 輸入搜尋字後面板出現、文字起點對齊、有標出符合處
  - Enter 與 Shift-Enter 同步，`Aa`
  - 點面板的列；符合處超過 600 個時跳到第 600 個之後再點其中一列；切分頁後點一列再按 ⌘G
  - 停靠面板拉到最窄，搜尋一個前面有很多中文字的字，符合處仍看得到
  - 尋找列開著時開一個打不開的檔案（二進位檔），面板消失、沒有錯誤
  - 尋找列開著時選另一個字按 ⌘F，以及選好幾行按 ⌘F
  - ⌘G 之後程式碼上有反白；⌘G 之後立刻打字；⌘G 之後打字再按 ⌘G
  - 沒有符合處時按 ⌘G，焦點留在搜尋列
  - ⌘G 之後再按 ⌘F，搜尋字不變（用大小寫不同的符合處試）
  - ⌘G 之後焦點在程式碼上時按 Esc，尋找列與面板關閉
  - 取代一個與全部取代，面板、計數、選取位置一致
  - 引用清單開著時開尋找（不輸入或輸入無符合的字）再按 Esc，引用清單還在
  - 尋找列開著時切分頁、關分頁、按 ⌘L
  - 停靠面板：兩個專案各搜不同的字，來回切換
- [ ] 4.3 依 Kay 回報的結果修正，並把 `docs/spec.md` 裡確認過的條目改成已驗證
