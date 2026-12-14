## 1. 參數、選單狀態與切換計畫（`mods/aidea/git.js`、`tests/git.test.mjs`）

- [ ] 1.1 先寫測試：`commitMenuState` 的 `reset` 與 `drop`（每個停用原因與優先順序）、`protectedIn`、`foldPath`（`ſ`、`ς`、`ß`、`ẞ`、NFC／NFD）、`outputMayBeCut`、`pathClashes`、`clip`、`resetArgs`、`forcePlan`、`dropArgs`、`remoteCheckoutPlan` 在領先時回傳 `choose`（相同與落後不變）、`Drop Local Commits` 的計畫（`--no-track`、雜湊起點、`moves`、`expect`）、各種計畫的 `targets`（含 `detachPlan`、`newBranchPlan`）、`BACKUP_REF` 認得 `reset` 與 `checkout`、`discardedInfo`、`classifyBackups`、`backupsBlocked`、`backupsFingerprint`、`pickAutoRestore`、`parseScript` 的 `reset` 與 `confirm` 步驟（design D1、D2、D3a、D3b、D4、D5、D6、D8）
- [ ] 1.2 實作，測試全過

## 2. 流程（`mods/aidea/gitflow.js`、`tests/gitflow.test.mjs`）

- [ ] 2.1 先寫測試（真實暫存 repo），照 design D9 的 `tests/gitflow.test.mjs` 清單逐項：`freshStart`、`untrackedInTheWay`、`settleDiscard`、`resetTo`、`forceCheckout`、`discarded/` 備份的讀取、`restoreDiscarded`（不經過 `saved/`）與刪除（含之後的 merge `Abort`／`Continue` 不會放回）、子模組不遞迴（參數由 `gitflow.js` 加）與子模組位置的各種情況、`readBackupRefs` 與 `readDiscarded`（失敗不回空）、`freshStart` 讀 `apply/` 失敗時不放行、`reconcileDuplicates`（接著跑 `settleApplying`）、未追蹤資料夾裡的巢狀 repo、`dropChecks` 與丟提交、`undoDrop`、`Rebase onto Remote` 的指令、`Drop Local Commits` 的計畫（design D3、D3a、D3b、D3c、D4、D5、D6、D7）
- [ ] 2.2 實作（`sameAsBackup` 抽成共用），測試全過

## 3. 面板（`mods/aidea/gitactions.js`、`mods/aidea/gitview.js`、`mods/aidea/gitscript.js`、`tests/gitscript.test.mjs`）

- [ ] 3.1 提交選單的兩個新項目與順序；丟提交的查詢併入 `queryAncestry`（短名稱、略過 `*/HEAD`、用 HEAD 的雜湊、一次寫入、失敗不快取），`ancestryOf` 的呼叫端跟著改；`refresh` 在 refs 變了時清快取（design D1）
- [ ] 3.2 `GitView` 的 `takeAnswers`、`view.pending`、`view.resetMode`、`pending.root` 的 repo 不被淘汰（design D2）
- [ ] 3.3 reset：開視窗、各種結果的訊息、`Hard Reset`／`Don't Reset`（design D2、D3）
- [ ] 3.4 被丟掉的修改的備份：`loadState` 只讀，用 `readBackupRefs`、`readDiscarded` 與 `classifyBackups`（任何一邊讀取失敗就設 `backupsUnknown`、不分類不收尾、沒有按鈕）分出 `discarded`、`duplicates`、`backupConflicts`，後兩者合併成一組納入輪詢指紋；`settleLoaded` 在鎖內跑 `reconcileDuplicates` 再對每一份 `applying/` 跑 `settleApplying`；`backupsUnknown` 由 `loadState` 回傳、編進指紋、由 `applyState` 寫進面板；`inProgress` 納入 `backupConflicts` 與 `backupsUnknown`；`backupConflicts` 的提示列（沒有按鈕）；`progressPanel` 先看 `backupsBlocked` 再看備份的階段；提示列（最新一份有按鈕，其餘列成一行）、`Restore Changes`（自己的一層鎖，呼叫 `restoreDiscarded`）、`Delete Backup` 與確認、`afterSequence` 略過 `reset`／`checkout`，備份讀取失敗或有同名備份時不自動放回（design D3a）
- [ ] 3.5 `Force Checkout` 按鈕與流程；計畫帶 `moves` 時不提供 `Smart Checkout`（design D4）
- [ ] 3.6 `runApply` 拆成執行與顯示；`dropFlow`：確認、檢查、各種結果的訊息、重試接回、`Undo`（design D5）
- [ ] 3.7 遠端分支切換的三選一：`checkout()` 處理 `choose`、訊息、`rebaseOntoFlow`（含跨分支重試時的說明文字）、`Drop Local Commits`、`Cancel`、每次動手前確認兩個 ref（design D6）
- [ ] 3.8 `noticeButtons` 改成預設在操作進行中停用、不動 repo 的按鈕標 `safe`；`safe` 不豁免 `backupsBlocked`，`Keep Changes`／`Roll Back` 的處理函式自己也檢查；既有按鈕逐一確認（design D7）
- [ ] 3.9 git-script：`view.scripting` 時不開視窗、`reset` 與 `confirm` 步驟、新按鈕，`tests/gitscript.test.mjs` 補上（含沒有 `pending` 時報錯、既有按鈕在進行中的狀態）（design D8、D9）

## 4. `Git Reset` 視窗（`mods/aidea/resetview.js`、`mods/aidea/main.js`）

- [ ] 4.1 視窗（`kind: "dialog"`）：標題列、提交那一行、說明、四個選項（點選、上下鍵、字母鍵、選取與 hover 底色）、`Reset`／`Cancel`、Enter／Esc、焦點、把答案寫進 shared；`main.js` 接上 `view: "reset"`（design D2）

## 5. 文件

- [ ] 5.1 `docs/spec.md`：新條目（標〔未驗證〕）、改寫 GP-39 與 GP-48、移除 KI-34、不做的項目與子模組檢查的範圍列進 KI
- [ ] 5.2 `docs/internals.md`（與 JetBrains 的差異表、12.12 的新步驟、`refs/aidea/discarded/` 與取回的方法）、`RECIPE.md`（模組與 props、新的 ref 位置）、`README.md` 的 git 面板一節、`AGENTS.md` 的測試說明（有變才改）

## 6. 驗證

- [ ] 6.1 `node --test tests/*.test.mjs` 與 `bash tests/install.test.sh` 全綠
- [ ] 6.2 丟棄式 repo 上實機驗證：git-script 走四個操作的主要路徑（含推送之後 `Drop Commit` 變成停用），用一個超過 8 MiB 的輸出確認 Herdr `exec` 實際怎麼處理並記進 `docs/internals.md`；Kay 手動確認 reset 視窗與各個按鈕；結果寫回 `docs/spec.md`
- [ ] 6.3 在 `pixel-hq` 的複製品上確認 reset 視窗與新選單項目正常（複製品用完刪掉）
