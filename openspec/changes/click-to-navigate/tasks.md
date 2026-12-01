## 1. 純邏輯與測試（`mods/ide/click.js`、`tests/click.test.mjs`）

- [x] 1.1 先寫失敗的測試再實作 `clickTarget({ mods, clicks, moved, before, down, up })` 與常數 `DRAG_PX`（design D3）：`mods`、`down`、`up` 缺漏、沒有按 ⌘、同時按 ⌥ 或 ⌃、`clicks` 是 2、`moved` 缺漏或不是數字、移動超過與剛好等於門檻、`down` 與 `up` 不同、⌘ 點擊得到空選取、⌘ 點擊得到非空選取、⇧⌘ 點擊的起點是點擊處、終點是點擊處、點在原游標位置、沒有 `before`、兩端都對得上、兩端都對不上、`before` 本身是一段選取、`before` 過期時的結果（記錄這個已知限制的實際輸出）、完整的雙擊序列（第一下 `clicks: 1` 回傳動作，第二下 `clicks: 2` 回傳 null）

## 2. 編輯器接線（`mods/ide/editor.js`）

- [x] 2.1 `tab.before` 的五個更新時機（design D2）：外層 `on_mouse_move`（沒有按著按鍵時）、外層 `on_modifiers_changed`、放開事件處理結尾、`tick`，這四個經過同一個小函式，`tab.land` 存在時不寫入；另外 `settle` 選完最後一個位置之後寫入。不動 `tab.at`
- [x] 2.2 外層 `on_mouse_down("left")` 記下 `this.press`（`state`、`mods`、`clicks`、`pos`、`before`、`down`），原本記住焦點的行為保留；外層 `on_mouse_down_out` 與 `switchTo` 清掉 `this.press`（design D1）
- [x] 2.3 外層 `on_mouse_up("left")`：`press.state` 不符就作廢；用 `clickTarget` 判斷；位置上有識別字才觸發，`usages` 先把選取收成游標再呼叫，`definition` 直接呼叫；呼叫後 `cx.notify()`（design D1、D4）

## 3. 文件（`docs/spec.md`、`docs/internals.md`、`RECIPE.md`、`AGENTS.md`）

- [x] 3.1 `docs/spec.md`：新增點擊跳轉的條目（標未驗證）；元件限制一章拿掉「在程式碼上 cmd-click 跳轉」並說明是怎麼繞過的；已知問題加上行尾空白與摺疊箭頭的誤觸發、⇧⌘ 點擊極少數情況判斷錯端點
- [x] 3.2 `docs/internals.md`：檔案結構加上 `click.js`；限制清單更新；說明滑鼠事件的做法、`tab.before` 與 `tab.at` 的分工、按下記錄的作廢條件
- [x] 3.3 `RECIPE.md`：開頭「跳到定義與找引用用鍵盤操作」改掉；限制清單更新；加上點擊跳轉的說明
- [x] 3.4 `AGENTS.md`：測試指令加上 `tests/click.test.mjs`

## 4. 安裝與確認

- [ ] 4.1 `git add mods/ide/click.js` 後跑 `scripts/install.sh --dry-run` 確認它在清單裡；問過 Kay 後執行 `scripts/install.sh`；`herdr-app status` 無錯誤
- [ ] 4.2 交給 Kay 手動確認清單，窗格形式與停靠面板形式各試一次：
  - ⌘ 點函式名稱；⌘ 點類別名稱跳到別的檔案後按 ⌘[ 回來；⌘ 點查不到定義的名稱
  - ⇧⌘ 點函式名稱；⇧⌘ 連續點兩個不同的名稱；⇧⌘ 點游標原本所在的位置；用方向鍵移動游標後立刻 ⇧⌘ 點別的名稱
  - ⌘ 點空行與 `;` 之後的空白；按著 ⌘ 拖曳選字；按著 ⌘ 在行尾空白處拖曳；按著 ⇧⌘ 拖曳
  - ⌘ 雙擊（跳一次，不會連跳兩次）；⌥⌘ 點擊；⌃⌘ 點擊
  - 按著 ⌘ 點行號、摺疊箭頭、捲軸（看會不會誤跳）
  - 一般點擊、一般拖曳選取、雙擊選字、只按 ⇧ 點擊延伸選取都照常
  - 尋找列開著時 ⌘ 點擊
- [ ] 4.3 依 Kay 回報的結果修正，並把 `docs/spec.md` 裡確認過的條目改成已驗證
