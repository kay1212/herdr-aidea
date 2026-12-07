## 1. 純邏輯與測試（`mods/aidea/dock.js`、`tests/dock.test.mjs`）

- [ ] 1.1 先寫測試再實作 `requestDir(req, currentRoot)`：依序取 `req.from`、`currentRoot`、`req.root`，第一個非空字串；都沒有回傳 `null`（design D1）
- [ ] 1.2 先寫測試再實作 `contextAfterRequest(focus, activeSpace, dir)`：`space` 取焦點的空間，沒有就取目前空間；`dir` 依序取焦點的 `cwd`、傳入的 `dir`、空間的資料夾。測試涵蓋：焦點在終端機（用它的 `cwd`，不用傳入的 `dir`）、焦點在沒有工作目錄的窗格（用傳入的 `dir`）、都沒有（用空間資料夾）；並測試以同一個焦點接著算 `nextContext` 會回傳同一個物件，也就是 `follow()` 不會再切換（design D1）
- [ ] 1.3 先寫測試再實作 `crumbParts(root, path)`：`root` 結尾的 `/` 先去掉再比對；在 `root` 底下回傳相對路徑的各段；在外面（含 `root` 是 `null`）回傳絕對路徑各段，第一段帶 `/`；直接在 `/` 底下的檔案（`/review.md`）回傳一段 `/review.md`；`src2` 不算在 `src` 底下（design D2）

## 2. 開檔要求帶來源（`mods/aidea/lib.js`、`mods/aidea/link.js`、`mods/aidea/search.js`）

- [ ] 2.1 `openFile` 多一個 `from` 參數，有值才寫進要求
- [ ] 2.2 `link.js` 傳 `source.cwd`；`search.js` 的 `pick` 傳彈窗的 `root`
- [ ] 2.3 `search.js`：`pick` 與 `loadPreview` 共用一個路徑解析，`r.file` 以 `/` 開頭時原樣使用，否則接在根目錄後面；`recent` 模式的資料夾提示，絕對路徑一律顯示資料夾（含 `/`）（design D3）

## 3. 面板處理要求（`mods/aidea/editor.js`）

- [ ] 3.1 `render` 處理 `aidea.open` 時（面板）：在進入等待之前，先用 `requestDir(req, this.root)` 取目錄，再把這個目錄傳給 `contextAfterRequest`（不是 `req.from`，舊格式沒有 `from` 的要求也涵蓋到）同步更新 `this.context`；經 `this.roots` 快取或 `L.gitRoot` 取根目錄；等待之後只在 `this.seen === req.n` 時才 `switchTo` 並 `open`，不檢查 `this.moves`；目錄是 `null` 時不查不切，直接開檔。編輯窗格不變。`aidea.diff` 不變（design D1）
- [ ] 3.2 `open`：工作區沒有專案時不呼叫 `pushRecent`（design D3）
- [ ] 3.3 `renderCrumbs` 改用 `crumbParts(this.root, tab.path)`（design D2）

## 4. 文件

- [ ] 4.1 `docs/spec.md`：DK-17 改成依來源決定工作區（標〔未驗證〕）；移除 DK-18；新增專案外檔案的條目（開成分頁、樹不變、麵包屑、最近檔案清單，標〔未驗證〕）；PN-04 補上 `from` 欄位；DK-22 補上隱藏期間點連結會用連結所在終端機的專案；UI-06 補上專案外的檔案從 `/` 開始顯示完整路徑；LK-04 補上要求同時帶終端機的工作目錄，停靠面板依 DK-17 用它；SR-11 補上也列出在該工作區開過的專案外檔案，預覽與開啟都用絕對路徑
- [ ] 4.2 `docs/internals.md`：開檔要求的欄位與面板處理要求的流程

## 5. 安裝與確認

- [ ] 5.1 `node --test` 全部通過；對暫存副本跑 `herdr-app check`；`scripts/install.sh --dry-run`；問過 Kay 後安裝；`herdr-app status` 無錯誤
- [ ] 5.2 交給 Kay 確認：在專案終端機點 `/tmp` 的檔案連結，檔案開成分頁、樹不變、麵包屑從 `/` 開始；面板隱藏時在另一個專案的終端機點連結，面板顯示那個專案；從 ⌘E 再開 `/tmp` 的檔案，預覽區顯示檔案內容而不是 `No text preview`；點沒有焦點的另一個終端機裡的連結，開檔之後面板不會在一秒內被拉回原本的專案；pixel-hq 的複製品上也確認一次（切 layout 前先問 Kay，測完切回並刪除複製品）
- [ ] 5.3 把 `docs/spec.md` 裡確認過的條目改成已驗證
