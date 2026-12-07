## 1. 放置規則（`mods/aidea/setup.js`、`tests/setup.test.mjs`）

- [x] 1.1 先寫測試：外層不可拖時包容器（`main`、`pixel-hq` 的形狀；持有者的尺寸搬到容器；外層與其他子節點不變）；外層可拖時不包（`terminals`、`win98` 的形狀）；先包 `row` 再放 git 面板而且外層不可拖（design D1、D6）
- [x] 1.2 先寫測試：補救（`herdr-skillshare` 現在的形狀；外層有 `gap`；持有者有尺寸）、補救與右側面板同時發生、四種不補救的情況（含面板在更外層的反例、右側面板沒有地方放）、容器 id 被占用、重複執行沒有變動、`landed` 與 `added.gitSplit`（design D2、D3）
- [x] 1.3 實作 `setup.js`，測試全過

## 2. 通知（`mods/aidea/setupview.js`）

- [x] 2.1 只做了補救時的通知，內文與等級沿用 `gaps(plan.missing)`（design D4）

## 3. 文件

- [x] 3.1 `RECIPE.md`：手動步驟補上容器與節點範例；改寫「不要為了它另外包一層節點」與「能不能拖曳還沒有驗證」兩處舊敘述
- [x] 3.2 `docs/spec.md`：改寫 LS-02（改過的部分退回〔未驗證〕）、LS-10、LS-12；LS 章新增條目（〔未驗證〕）；移除 KI-36；GP-34 改寫
- [x] 3.3 `docs/internals.md`：容器的規則與補救的條件
- [x] 3.4 `AGENTS.md`：節點一致性那條提到容器節點

## 3a. 寫入改用命令列程式（實機在 `main` 上發現的問題，design D4a）

- [x] 3a.1 先寫測試：`setCommand`、`setFailure`、`depthOf`；五種 layout 的形狀加了容器之後都產生得出參數
- [x] 3a.2 實作 `setup.js` 的三個函式；`setupview.js` 改用 `exec("herdr-app", …)` 寫入、找不到程式時退回 `run()`、任何失敗都通知
- [x] 3a.3 `docs/spec.md`、`docs/internals.md`、`RECIPE.md`：寫明深度限制、寫入的方式與失敗時的通知
- [x] 3a.4 重新安裝後在 `main` 上用命令從頭跑一次：出現 `main-aidea`、節點都在、有成功的通知（第一次重新安裝後通知是 `Could not change "main-aidea"`，內文 `{ "ok": true }`：`setFailure` 只讀最後一行，而 `herdr-app` 印的是跨多行的 JSON，節點其實已寫入；改成從最後一個以 `{` 開頭的行讀到結尾、補測試後重新安裝（06d7c16），第二次跑出現成功通知 `aidea added to "main-aidea" (a copy of "main")`）

## 4. 安裝與實機確認（開始前停下來問 Kay）

- [x] 4.1 `scripts/install.sh --dry-run` 給 Kay 看，Kay 存檔後安裝（共安裝三次：f6d30c6、3a 修好之後、06d7c16；每次都先問 Kay）
- [x] 4.2 複製 `pixel-hq` 並執行命令：確認節點結構與截圖，用 `git-script` 跑一個簡短的腳本（`git-script` 只跑了唯讀的 select 步驟；這一輪另外在 `main` 上跑出兩個問題並修掉：參數深度超過 16 層的限制、`herdr-app` 多行回應被誤判成失敗，見 3a）
- [x] 4.3 Kay 在複製品上用滑鼠拖一次 git 面板的高度（含拖到最小與最大）（Kay 也看了隱藏狀態與固定的分頁列、狀態列，都可以）
- [x] 4.4 切回 `herdr-skillshare`，刪掉複製品（`pixel-hq` 與 `main` 的複製品與各自的 `.state` 檔都刪了）
- [x] 4.5 備份 Kay 的 `herdr-skillshare`，執行命令（補救），確認只多了容器，Kay 拖一次高度，在 `~/.config/herdr-app/AGENTS.local.md` 記一筆（備份在 `~/herdr-layout-backups/`，記錄已寫入）
- [x] 4.6 `docs/spec.md` 把確認過的條目改成〔已驗證〕：實際拖過的有 `pixel-hq` 的複製品、`herdr-skillshare` 與 `main` 的複製品（原本計畫 `main` 寫明未驗證，後來也拖過）；整條仍混有沒看過的部分的條目維持〔未驗證〕並寫明看過哪一部分；Kay 實際拖過之後移除已知限制 KI-36（3.2 先保留並改寫，文件不在看到之前宣稱可以拖）
- [x] 4.7 清掉截圖與暫存檔（診斷用的暫時 mod 也已移除）
