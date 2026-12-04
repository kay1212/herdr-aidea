## 1. 純邏輯與測試（`mods/aidea/tree.js`、`tests/tree.test.mjs`）

- [ ] 1.1 先改測試再改 `menuItems`：檔案與資料夾的結尾從 `| rename delete` 變成 `| rename | delete`；根目錄不變；`menuSize` 對檔案的選單多一條分隔線的高度（design D1）

## 2. 刪除成功的訊息（`mods/aidea/treemenu.js`）

- [ ] 2.1 `perform` 的 `trash` 成功路徑顯示 `Moved <名稱> to the Trash`；失敗與被拒絕時不顯示；其他四種操作不變（design D2）

## 3. 清單相同時仍然清理（`mods/aidea/editor.js`）

- [ ] 3.1 `loadDir`：`ls` 成功時一律清理；清單相同時不寫入；有寫入或有清掉東西才重畫；`ls` 失敗的兩種情況與序號過期的處理不變（design D3）

## 4. 文件

- [ ] 4.1 `docs/spec.md`：UI-27 的分組說明與表格下方的文字；刪除成功的訊息加進刪除的條目或新增一條（標未驗證）；UI-46 補上清單相同時也清理
- [ ] 4.2 `docs/internals.md`：`loadDir` 三種結果的說明更新；刪除的流程加上成功訊息
- [ ] 4.3 `RECIPE.md`：選單的說明反映 Delete… 自成一組

## 5. 安裝與確認

- [ ] 5.1 `node --test` 全部通過；對暫存副本跑 `herdr-app check`；`scripts/install.sh --dry-run`；問過 Kay 後安裝；`herdr-app status` 無錯誤
- [ ] 5.2 交給 Kay 確認：選單上 Rename… 與 Delete… 之間有分隔線、Delete… 在最後；刪除成功後狀態列出現 `Moved … to the Trash`；選單靠近底部時仍然整個在範圍內
- [ ] 5.3 把 `docs/spec.md` 裡確認過的條目改成已驗證
