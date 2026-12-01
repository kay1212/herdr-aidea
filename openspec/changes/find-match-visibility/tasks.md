## 1. 純邏輯與測試（`mods/ide/find.js`、`tests/find.test.mjs`）

- [ ] 1.1 先寫失敗的測試再實作 `findMatches(text, query, caseSensitive, limit)`：不重疊、由前往後、不分大小寫與區分大小寫、空搜尋字回傳空陣列、到上限為止
- [ ] 1.2 先寫失敗的測試再實作 `matchRow(text, offset, length)`：行號、去行首空白、符合處在行首與行尾、同一行的第二個符合處、符合處之前超過 40 個字元時以 `…` 截斷、整列不超過 240 個字元、檔案最後一行沒有換行
- [ ] 1.3 先寫失敗的測試再實作 `windowStart(at, total, size)`：總數不超過視窗大小、目前列在開頭附近、在中間、在結尾附近

## 2. 編輯器接線（`mods/ide/editor.js`）

- [ ] 2.1 `findUpdate` 改用 `findMatches`
- [ ] 2.2 新增更新符合處面板的函式：依 design D1 到 D3 建立 `this.panel`（`kind: "matches"`），不移動焦點；沒有符合處或搜尋字為空時關掉符合處面板
- [ ] 2.3 在 design D4 列出的每個時機呼叫它：`findOpen`、`findUpdate`、`findStep`、`replaceOne`、`replaceAll`、區分大小寫按鈕
- [ ] 2.4 `renderPanel`：列上有要標出的片段時依 design D2 畫（行號、去空白的文字、底色標出的片段）；符合處面板依 `windowStart` 只畫包含目前列的 600 列；標題顯示總數，達上限時加 `+`
- [ ] 2.5 點擊符合處面板的列：設定 `bar.at`、跳到該符合處、焦點移到程式編輯區、更新面板
- [ ] 2.6 關閉尋找列時，面板若是符合處面板就關掉；引用與定義候選的面板不動
- [ ] 2.7 `findNext`、`findPrev` 指令在尋找列開著時，`findStep` 之後把焦點移到程式編輯區；搜尋輸入框的 Enter 與尋找列的 `↑` `↓` 按鈕維持不移動焦點
- [ ] 2.8 編輯元件的 `change` 處理：尋找列開著時以目前游標位置為起點重算符合處並更新面板，不移動選取

## 3. 文件（`docs/spec.md`、`docs/internals.md`、`RECIPE.md`、`AGENTS.md`）

- [ ] 3.1 `docs/spec.md`：更新 CM-25 到 CM-30 與 CM-06，新增符合處面板的條目（都標未驗證），在元件限制一章補上「焦點不在編輯元件上時不畫選取反白」
- [ ] 3.2 `docs/internals.md`：`find.js`、符合處面板與結果面板共用的方式、`findNext` 的焦點
- [ ] 3.3 `RECIPE.md`：尋找的說明與注意事項
- [ ] 3.4 `AGENTS.md`：測試指令加上 `tests/find.test.mjs`

## 4. 安裝與確認

- [ ] 4.1 問過 Kay 後執行 `scripts/install.sh`；`herdr-app check` 與 `herdr-app status` 無錯誤；用 `herdr-app do ide.find` 加截圖確認尋找列仍會出現，截圖存到 repo 外
- [ ] 4.2 交給 Kay 一份手動確認的清單：輸入搜尋字後面板出現且有標出符合處、Enter 與 Shift-Enter 同步、`Aa`、點面板的列、⌘G 之後程式碼上有反白、⌘G 之後打字、取代一個與全部取代、Esc 關閉、窗格形式與停靠面板形式各試一次
- [ ] 4.3 依 Kay 回報的結果修正，並把 `docs/spec.md` 裡確認過的條目改成已驗證
