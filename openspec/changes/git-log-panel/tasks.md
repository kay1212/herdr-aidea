## 1. git 的判斷邏輯與流程（`mods/aidea/git.js`、`mods/aidea/gitflow.js`、`tests/git.test.mjs`、`tests/gitflow.test.mjs`）

- [x] 1.1 先寫測試：`parseRefs`（含附註標籤）、`splitRemote`、`refsByCommit`、`headState`（design D4、D5、D10）
- [x] 1.2 先寫測試：`buildTree`、`flattenTree`（收合、搜尋）
- [x] 1.3 先寫測試：`parseLog`、`parseNumstat`、`diffRows`（含截斷與二進位）、`formatDate`、`nextPage`
- [x] 1.4 先寫測試：`checkoutPlan` 與各操作的 git 參數，含遠端名稱有 `/`、同名本地分支的三種情況、完整的 ref 名稱（design D6）
- [x] 1.4a 先寫測試：`blockedBy`（含兩種同時發生）、`indexOnly`、Smart Checkout 各指令的參數（design D6a）
- [x] 1.4b 先寫測試（`tests/gitflow.test.mjs`）：`runPlan`、`smartCheckout`、`keepChanges`、`rollBack` 在暫存目錄的真 repo 上跑 design D10 列的每一種情況
- [x] 1.5 實作 `mods/aidea/git.js`（解析、計畫、判斷）與 `mods/aidea/gitflow.js`（四個流程），測試全過

## 2. `Add to This Layout` 多放底部面板（`mods/aidea/setup.js`、`mods/aidea/setupview.js`、`tests/setup.test.mjs`）

- [x] 2.1 先寫測試：底部面板的位置（含同一次先包了 `row` 再放底部面板）、沒有 `column` 時不放、只缺底部面板、`complete` 與 `landed` 含第四項（design D2、D9）
- [x] 2.2 實作 `setup.js`
- [x] 2.3 `setupview.js` 的通知改成 design D9 的表

## 3. 面板畫面與操作（`mods/aidea/gitview.js`、`mods/aidea/gitactions.js`、`mods/aidea/main.js`）

- [x] 3.1 `main.js` 依 `role: "git"` 選 `GitView`；`GitView` 骨架：`checking()` 時不啟動、顯示中才做事、跟著專案、不是 repo 的畫面、每個 repo 的狀態（design D4、D8）
- [x] 3.2 讀取與重新整理：分支、目前位置、每 3 秒的比對、序號（design D4、D5）
- [x] 3.3 三欄與分支樹：可拖曳欄寬並保存、樹、收合、搜尋、目前分支與領先落後（design D7）
- [x] 3.4 提交清單：欄位、分支標籤、分批載入（列產生函式記範圍、計時器觸發）、每個 repo 各自的捲動 handle 與釋放、空 repo 的畫面
- [x] 3.5 提交詳情：訊息、檔案清單、檔案 diff、`← Files`、`Open`
- [x] 3.6 右鍵選單、新分支名稱輸入列、執行操作、執行中的鎖、成功與失敗的呈現（design D6、D7）
- [x] 3.6a Smart Checkout：訊息區的 `Smart Checkout`／`Don't Checkout`、在 `gitactions.js` 把 `exec` 包成執行函式接到 `gitflow.js` 的流程、每一種結束方式各自的訊息、衝突時的 `Keep Changes`／`Roll Back`（design D6a）
- [x] 3.7 fetch 與重新整理按鈕
- [x] 3.8 `herdr-app check` 通過（複製到 repo 外的暫存 Herdr home）

## 4. 命令與按鍵（`mods/aidea/mod.json`、`keys.json`）

- [x] 4.1 命令面板加 `aidea: Toggle Git Panel`
- [x] 4.2 `keys.json` 的 `global` 加 `cmd-alt-g`；`tests/install.test.sh` 裡寫死的全域按鍵數量若有就一併調整

## 5. 文件

- [x] 5.1 `RECIPE.md`：底部面板的節點與手動步驟、命令面板第七條、⌥⌘G
- [x] 5.2 `docs/spec.md`：新增 git 面板的章節（每條標〔未驗證〕），LS 章依規格更新，已知限制（fetch 的互動認證、不支援遠端機器、Smart Checkout 之後已暫存的修改變成未暫存而已暫存的新檔案變成未追蹤（已暫存的版本與工作目錄不同時會另存一筆 stash）、沒有 Force Checkout）
- [x] 5.3 `docs/internals.md`：git 面板的結構、指令、重新整理、狀態保存、Smart Checkout 的備份 ref 與 Herdr 中途關掉時怎麼取回
- [x] 5.4 `AGENTS.md`：測試指令加 `tests/git.test.mjs`、節點一致性那條加第三個節點

## 6. 安裝到 Herdr（開始前停下來問 Kay）

- [x] 6.1 `scripts/install.sh --dry-run` 給 Kay 看，Kay 存檔後安裝（2026-12-04 先裝 760ac6a；之後每次重裝都先問過 Kay，最後一次是 bed28fc）
- [x] 6.2 備份 Kay 的 layout 到 repo 外，執行 `aidea: Add to This Layout`，確認只多了 `aidea-git-panel`，在 `~/.config/herdr-app/AGENTS.local.md` 記一筆（只加了 `aidea-git-panel`，位置在 `work-body` 與 `status` 之間；其他差異是 Herdr 自己寫入的目前尺寸）

## 7. 實機確認

- [x] 7.1 在 repo 外建暫存 git repo（數個分支、名稱含 `/`、一個本地 bare repo 當遠端、一個合併提交、一個二進位檔），用截圖確認：三欄、分支樹、提交清單、詳情與 diff、不是 repo 的畫面（部分：截圖確認了三欄、分支樹、提交清單、合併提交變淡、中欄填滿、詳情欄、視窗在背景時也會載入；diff 改成編輯器分頁後由 Kay 實機確認。不是 repo 的畫面、二進位檔與只改權限的檔案的 diff 沒有確認）
- [x] 7.2 確認：隱藏再顯示後狀態還在；切到另一個 repo 再切回來捲動位置還在；底部面板的高度能不能拖曳；縮放比例不是 1 時欄寬存取正確（部分：底部面板在 `h_resizable` 裡拿得到高度；Kay 確認拖欄寬可用、長歷史分批載入到底、每個 diff 分頁各自記得捲動位置。高度拖曳在 Kay 的 layout 上做不到（放面板的 `column` 是 `resizable: false`），移到另一個 change。隱藏再顯示後的狀態、切 repo 再切回來的捲動位置、縮放比例不是 1 都沒有確認）
- [x] 7.3 確認在終端機切分支後面板會跟上；量 `for-each-ref` 在大 repo 的耗時（部分：在終端機切分支後面板跟上的時間沒有另外量，只有面板自己的操作之後的更新由 `git-script` 對照 `git status` 確認過；`for-each-ref` 在大 repo 的耗時沒有量）
- [x] 7.4 Kay 的手動清單（右鍵選單送不出去）：切本地分支、切遠端分支（有與沒有本地同名分支）、Checkout Revision、新分支（送出、取消、名稱重複）、fetch、未提交修改擋住切換時的訊息與兩個按鈕、Don't Checkout、Smart Checkout（乾淨帶過去、有衝突後 Keep Changes、有衝突後 Roll Back、原本就有 stash、從分離 HEAD 出發）、未追蹤檔案擋住時沒有 Smart Checkout、搜尋分支、拖欄寬（改用 `git-script` 在丟棄式的 repo 上跑，每一步對照 `git status`、`git stash list` 與 ref，全部通過；搜尋分支、拖欄寬、點分支只選取、焦點在搜尋框時編輯器的鍵不誤觸由 Kay 實際操作確認。Smart Checkout 從分離 HEAD 出發只有真 repo 的流程測試，沒有在實機上跑）
- [x] 7.5 `docs/spec.md` 把確認過的條目改成〔已驗證〕，沒確認的保留〔未驗證〕並寫明原因（只看過一部分的條目仍是〔未驗證〕，附註寫明看過哪些）
- [x] 7.6 清掉暫存 repo、截圖、測試用的窗格

## 8. 計畫之外的後續工作（實機確認與整體審查之後）

- [x] 8.1 整體審查的修正：Smart Checkout 的切換加 `--no-overwrite-ignore`；切換失敗時依 `interrupted`／`unverified`／`changed`／`unchanged` 處理，比對與備份相同才移除備份；操作結束後的重新整理不強制重載提交清單；Fetch 在 `cx.spawn` 之前取鎖；輪詢在讀完後再確認可見、讀取失敗後會重試；當機訊息提示怎麼找備份；Roll Back 說明 Smart Checkout 建立的分支還在；三種計畫形狀的流程測試；文件同步（design D6a）
- [x] 8.2 實機發現：視窗在背景時打開面板會停在空白 → `tick` 只看面板是否顯示，輪詢與操作後的重新整理另外要求視窗在前景；`Keep Changes`／`Roll Back` 執行後選擇立即關閉，按鈕不再出現（design D4、D6a）
- [x] 8.3 提交的檔案 diff 改在 `aidea` 編輯器的唯讀分頁顯示（`mods/aidea/difftab.js`、`lib.js` 的 `openDiff`），詳情欄一直是檔案清單；規格改動經 Kay 同意（design D7）
- [x] 8.4 diff 分頁的增刪底色加深並加上 `+`/`-` 一欄；`Open File` 移到路徑旁並加框，不能按時用提示說明原因（design D7）
- [x] 8.5 diff 分頁加上 `Open Repository Version`：唯讀的整檔分頁，該提交刪除了檔案時顯示父提交的內容，最多 20000 行（design D7）
- [x] 8.6 分離 HEAD 時在標題、分支樹的 `HEAD` 列與提交清單的 `HEAD` 標籤標出目前所在的提交（design D7）
- [x] 8.7 `aidea.git-script` 命令：從 `.git/aidea-script.json` 重演點擊並把畫面狀態寫進 `.git/aidea-script.out.json`，用來在實機上跑 7.4 的清單（`mods/aidea/gitscript.js`、`tests/gitscript.test.mjs`，design D10）
- [x] 8.8 最後一輪審查的修正：整檔分頁加上行數上限、面板被隱藏後 `git-script` 停止、命令迴圈不因例外而中斷
