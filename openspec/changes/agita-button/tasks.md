## 1. 放置規則（`mods/aidea/setup.js`、`tests/setup.test.mjs`）

- [x] 1.1 先寫測試：`pixel-hq`、`main`、`terminals` 的形狀加入後是 `tabs`、`aidea-toggle`、`agita-toggle` 依序在同一個不可拖的 `row`；`win98` 不加 agita 按鈕而 `missing.gitButton` 為真；`herdr-skillshare` 的形狀只補 `agita-toggle`，插在 `aidea-toggle` 與 `skillshare-toggle` 之間（design D3、D4）
- [x] 1.2 先寫測試：沒有 git 面板而且放不進去時不加 agita 按鈕、`missing.gitButton` 為假；有 `aidea-toggle` 但它的上一層是 `column` 時包 `row`；只缺 agita 按鈕；補容器與補 agita 按鈕同時發生；重複執行沒有變動；`complete`、`changed`、`landed` 算進 agita 按鈕；新節點內容與 D3 相同（design D4）
- [x] 1.3 實作 `setup.js`，測試全過

## 2. 按鈕與改名（`mods/aidea/toggle.js`、`main.js`、`gitview.js`、`setupview.js`、`mod.json`、圖檔）

- [ ] 2.1 `toggle.js` 依 `role` 取設定，`aidea` 用 `aidea.svg`，新增 `git-toggle`；`main.js` 把 `git-toggle` 交給 `ToggleView`（design D1、D2）
- [ ] 2.2 `git add` `mods/aidea/aidea.svg`、`mods/aidea/agita.svg`，`git rm` `mods/aidea/open-aidea.svg`（design D1）
- [ ] 2.3 面板標題改 `agita`；命令面板項目改 `agita: Toggle Git Panel`、`words` 加 `agita`；`setupview.js` 的 `gaps` 與補救標題改成 D5 的文字（design D5、D6）
- [ ] 2.4 把 `mods/aidea` 複製到暫存資料夾，對副本跑 `herdr-app check`，沒有錯誤

## 3. 文件

- [ ] 3.1 `RECIPE.md`：新節點與手動步驟、圖檔清單、命令面板項目；「git 面板」改用 agita（design D6）
- [ ] 3.2 `docs/spec.md`：DK-01 改圖檔並退回〔未驗證〕；GP 章新增 agita 按鈕條目（〔未驗證〕）、改命令面板與標題；KY-04 改命令面板項目名稱；KI-15 補上 agita 按鈕區塊有同樣的限制；LS 章開頭的項目數從四項改五項，改寫有變的條目（LS-01、LS-05、LS-07、LS-12、LS-13 等，改過的部分退回〔未驗證〕）；用詞改 agita
- [ ] 3.3 `docs/internals.md`：`ToggleView` 的兩種設定、放置規則；用詞改 agita
- [ ] 3.4 `AGENTS.md`：節點一致性那條改成四個節點加容器；用詞改 agita

## 4. 安裝與實機確認（開始前停下來問 Kay）

- [ ] 4.1 `scripts/install.sh --dry-run` 給 Kay 看，Kay 存檔後安裝
- [ ] 4.2 複製 `pixel-hq` 並執行命令：確認節點結構，截圖確認兩顆按鈕的圖示與文字都完整
- [ ] 4.3 Kay 在複製品上點 agita 按鈕開關面板，也按 ⌥⌘G 看按鈕外觀跟著變；命令面板搜 `agita` 找得到
- [ ] 4.4 切回 `herdr-skillshare`，刪掉複製品與它的 `.state` 檔
- [ ] 4.5 備份 Kay 的 `herdr-skillshare`，執行命令補上 agita 按鈕，確認只多了這個節點，在 `~/.config/herdr-app/AGENTS.local.md` 記一筆
- [ ] 4.6 `docs/spec.md` 把確認過的條目改成〔已驗證〕（含 4.2 截圖確認過的 DK-01）
- [ ] 4.7 清掉截圖與暫存檔
