## 1. 純邏輯與測試（`mods/ide/click.js`、`tests/click.test.mjs`）

- [ ] 1.1 先寫失敗的測試再實作 `clickTarget({ mods, before, down, up })`（design D2）：沒有按 ⌘、同時按 ⌥ 或 ⌃、拖曳、⌘ 點擊得到空選取、⌘ 點擊得到非空選取、⇧⌘ 點擊的起點是點擊處、終點是點擊處、點在原游標位置、沒有 `before`、兩端都對得上、兩端都對不上、`before` 本身是一段選取

## 2. 編輯器接線（`mods/ide/editor.js`）

- [ ] 2.1 程式編輯區外層的 `on_mouse_down("left")` 記下按下時的修飾鍵、`tab.at` 與選取範圍（design D1），原本記住焦點的行為保留
- [ ] 2.2 外層加 `on_mouse_up("left")`：用 `clickTarget` 判斷，位置上有識別字才觸發；`usages` 先把選取收成游標再呼叫，`definition` 直接呼叫（design D3）

## 3. 文件（`docs/spec.md`、`docs/internals.md`、`RECIPE.md`、`AGENTS.md`）

- [ ] 3.1 `docs/spec.md`：新增點擊跳轉的條目（標未驗證）；元件限制一章拿掉「在程式碼上 cmd-click 跳轉」並說明是怎麼繞過的
- [ ] 3.2 `docs/internals.md`、`RECIPE.md`：同樣更新限制清單，說明 `click.js` 與滑鼠事件的做法、⇧⌘ 點擊判斷端點的方式與 0.4 秒的限制
- [ ] 3.3 `AGENTS.md`：測試指令加上 `tests/click.test.mjs`

## 4. 安裝與確認

- [ ] 4.1 問過 Kay 後執行 `scripts/install.sh`；`herdr-app status` 無錯誤
- [ ] 4.2 交給 Kay 手動確認清單，窗格形式與停靠面板形式各試一次：⌘ 點函式名稱、⌘ 點類別名稱跳到別的檔案後按 ⌘[ 回來、⇧⌘ 點函式名稱、⌘ 點空白處、按著 ⌘ 拖曳、一般點擊與一般拖曳選取、只按 ⇧ 點擊延伸選取、尋找列開著時 ⌘ 點擊
- [ ] 4.3 依 Kay 回報的結果修正，並把 `docs/spec.md` 裡確認過的條目改成已驗證
