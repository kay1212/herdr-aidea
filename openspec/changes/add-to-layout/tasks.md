## 1. 實測 Herdr 的行為（要先問 Kay，會暫時切換 layout）

- [x] 1.1 用一個臨時 mod 或 `herdr-app` 指令確認：`layout()` 回傳的形狀與能不能原樣送回 `layout.set`；在複製出來的個人 layout 上加一個節點是否生效、要等多久才讀得到；有沒有明確的訊號能分辨內建 layout；對內建 layout 送結構修改時的表現，會不會跳錯誤通知；`layout.clone` 的 `as` 與重名時的表現；`popup` overlay 在 `cx.spawn` 裡跨過 `layout.clone` 之後還能不能繼續執行 `layout.set` 與 `notify`；把包一層 `row` 的結果在 `main` 與 `terminals` 的複製品上實際看一次
- [x] 1.2 測完切回 Kay 原本的 layout，刪掉複製出來的 layout 檔與臨時 mod，確認 `herdr-app status` 沒有錯誤
- [x] 1.3 把結果寫進 design 的 Open Questions，並依結果定下 D4 第 5 步的做法；D2 到 D5 與實測不符就修改並給 Kay 看過再往下

## 2. 判斷邏輯

- [x] 2.1 `tests/setup.test.mjs` 先寫失敗的測試：兩個定位點的上一層是 `row`；上一層是 `column`（包一層、搬尺寸欄位、沿用 `gap`、按鈕外層 `resizable: false`、包裝用的 id 已存在時加數字）；上一層是 `stack`（不加，`active` 不變）；定位點是根節點；沒有 `tabs`；沒有工作區（三項都不加）；三項都已存在；只缺其中一項；已有面板與連結、沒有按鈕也沒有 `tabs`（`changed` 假、`complete` 假）；`link_handlers` 不存在、已有別的項目、已有 `aidea`；輸入的樹不被改動；`landed`：三項各自在與不在、`added` 為假的項目不檢查、樹裡完全沒有 aidea 而 `added` 有真值時為假（對應切到別的 layout 的情況）；`pickCloneName` 沒重名、重名一次、重名多次；`SHIPPED` 是 `main`、`terminals`、`win98`
- [x] 2.2 `mods/aidea/setup.js` 的 `planSetup(tree)`、`landed(tree, added)`、`pickCloneName(name, existing)`，2.1 全過

## 3. 接上 Herdr

- [x] 3.1 `mods/aidea/setupview.js` 與 `mods/aidea/main.js` 的分派：`init()` 先看 `checking()`；在 `cx.spawn` 裡依 D4 的流程記下目標 layout、寫入、等待後驗證（還在目標 layout 而且 `landed`）、layout 換了就停止、必要時複製，依 D5 通知，最後關掉自己
- [x] 3.2 `mods/aidea-setup/`（`main.js`、`mod.json`；`init()` 先看 `checking()`，overlay 用 `kind: "popup"`、`frame: "none"`、寬高各 1），`mods/aidea/mod.json` 的命令面板加第六條
- [x] 3.3 `tests/install.test.sh` 兩處標籤 `all 14 files installed` 改成不寫數字（檢查本身已經是照 git 追蹤的檔案走）；兩組測試全過

## 4. 文件

- [x] 4.1 `RECIPE.md`：加入命令的說明，手動步驟標成備案；指令表與「用什麼做的」補上 `layout.set`、`layout.clone`、`notify`、`layouts`，檔案清單補上 `setup.js`、`setupview.js`、`mods/aidea-setup`，完成的判斷裡「五個 mod」改成六個
- [x] 4.2 `docs/spec.md`：新條目標〔未驗證〕；KY-04 的命令面板項目數改成六；SC-01 的 mod 數改成六並列出 `aidea-setup`；SC-02 的 `view` 補上 `"setup"`
- [x] 4.3 `docs/internals.md`：定位點的規則、內建 layout 的處理、要調整節點內容時改哪裡；`AGENTS.md`：測試指令加上 `tests/setup.test.mjs`、不匯入 Herdr 的模組清單加上 `setup.js`、「改動時要同步的地方」補一條「節點內容改了，`RECIPE.md` 與 `setup.js` 要一致」

## 5. 安裝與確認

- [x] 5.1 新檔案先 `git add`，`scripts/install.sh --dry-run` 確認清單；問過 Kay 後安裝；`herdr-app check` 六個 mod、`status` 沒有錯誤
- [x] 5.2 在複製出來的 layout 上實測：個人 layout（複製 `pixel-hq`）、內建 layout（`main`、`terminals`，同時看包一層 `row` 之後的版面）、沒有分頁列的 `win98`、已經加過的 `herdr-skillshare`；另外做一次「執行後立刻切換 layout」，確認沒有誤報成功、切過去的 layout 沒被改。每個都截圖確認，測完切回原本的 layout 並刪掉測試用的 layout 檔
- [ ] 5.3 交給 Kay 手動確認：命令面板找得到這一條；在一個沒加過的 layout 執行後按鈕與 ⌥⌘E 可用（Kay 2026-12-02 決定不做這一步就收尾；LS 章沒有實機確認的條目維持〔未驗證〕）
- [x] 5.4 依結果把 `docs/spec.md` 的條目改成〔已驗證〕
