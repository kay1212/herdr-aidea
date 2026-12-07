## Context

已確認的事實（2026-12-07，讀 `~/.config/herdr-app/AGENTS.md` 與 layout 檔）：

- Herdr 的 `row`／`column` 有 `resizable`（預設 `true`：邊界可以拖）。文件寫明「This applies to that row/column only」：設成 `false` 時，那一層的每條邊界都不能拖，但不影響它的子層。
- 子節點用 `size: { px }` 或 `{ weight }`，另有 `min`／`max`（px）。右側停靠面板 `aidea-panel` 就是「固定 px 加 `min`／`max`、放在可拖曳的 `row` 裡」，實機可以拖。
- 三個標準型 layout 放 git 面板的那一層都是 `resizable: false`：

  | layout | `work` 的子節點（由上到下） |
  | --- | --- |
  | `main` | `tabs`（46px）、`work-body`、`work-bottom`（8px） |
  | `pixel-hq` | `tabs`（42px）、`work-body`、`status`（28px） |
  | `herdr-skillshare` | `tabs-row`（42px）、`work-body`、`aidea-git-panel`（320px，已加過）、`status`（28px） |

- `terminals` 與 `win98` 放面板的那一層是根節點的 `column`，沒有關掉拖曳。
- 把 `setup.js` 目前的放置邏輯對五個 layout 檔跑過（唯讀）：五個都放得進去，位置都在包含工作區的節點正下方。
- Herdr 對 mod 傳給它的參數有巢狀深度的上限：超過 16 層時 `run()` 丟出 `TypeError: a host argument may not nest more than 16 levels deep`。加了容器會多兩層，`main` 因此超過上限（見 D4a）。這是實機在 `main` 上才發現的，不是事先讀文件得知。
- 現有的 `landed()`、`complete` 只看節點在不在，不看能不能拖。
- 有 `layout.resize {id, px}` 這個命令可以從命令列改尺寸，但它不受 `resizable` 影響，不能用來證明滑鼠拖得動。滑鼠拖曳只能由 Kay 確認。

## Goals / Non-Goals

**Goals**

- 在 `pixel-hq`、`main`、`herdr-skillshare` 上，git 面板的上緣可以用滑鼠上下拖。
- 不改變這些 layout 裡其他邊界的行為（分頁列、狀態列維持固定高度）。
- 已經加過 git 面板的 layout 再執行一次命令就能修好，不需要手動改 JSON。
- 在 `pixel-hq` 上實機確認 git 面板可以加入、顯示、拖曳。

**Non-Goals**

- 把原本那一層改成可拖曳（會讓分頁列與狀態列也變成可以拖）。
- 處理使用者自己搬過位置的 git 面板。
- 右側停靠面板、按鈕、連結登記的放置規則。
- `terminals`、`win98` 的版面調整。

## Decisions

### D1 容器節點

放 git 面板的那一層（以下稱「外層」）`resizable === false` 時，不直接把面板插進外層，而是：

```
外層（resizable: false）              外層（resizable: false）
├─ …                                  ├─ …
├─ 持有者（包含工作區的子節點）   →    ├─ aidea-git-split（column，可拖曳）
├─ …                                  │   ├─ 持有者
                                      │   └─ aidea-git-panel
                                      ├─ …
```

- 容器：`{ id: "aidea-git-split", type: "column", children: [持有者, git 面板] }`。不寫 `resizable`，用預設值（可拖）。id 已被占用時加數字（現有的 `freshId`）。
- 持有者原本的 `size`、`min`、`max` 搬到容器上（做法同現有把定位點包進 `row` 時的處理），這樣容器在外層裡占的空間跟持有者原本一樣。持有者在容器裡沒有尺寸設定，吃掉 git 面板以外的空間。
- 外層有 `gap` 時容器沿用；`divider` 不複製。`herdr-skillshare` 的 `divider` 在根節點的 `row` 上，不在放面板的那一層，標準 layout 裡沒有任何一個把 `divider` 放在放面板的那一層，所以容器不需要它。
- git 面板節點的內容不變（`size: { px: 320 }`、`min: 160`、`max: 900`、`hidden: true`）。面板隱藏時容器裡只剩持有者，版面跟沒加之前相同。這是對 Herdr 行為的假設，程式沒有保證；實機在 `pixel-hq` 的複製品上看過隱藏狀態，Kay 確認沒有多出間距或線。
- 外層 `resizable !== false`（沒寫或 `true`）時維持現在的做法，直接插在持有者正下方，不包容器。

替代方案：

- 把外層改成 `resizable: true`。沒選：分頁列、狀態列的邊界也會變成可以拖，改變了 layout 作者的設計，而且是修改既有節點的內容。
- 一律包容器，不管外層能不能拖。沒選：外層能拖時多一層沒有作用，而且 `terminals`、`win98` 的根節點不能被包（現有規則），那兩個本來就可以拖。

### D2 判斷「git 面板能不能拖」

`setup.js` 新增一個判斷：找到 `aidea-git-panel` 的上一層，它是 `column` 而且 `resizable !== false` 就算可以拖。

- `planSetup` 的結果多一個欄位 `added.gitSplit`（這次有沒有新增容器）。`changed` 把它算進去。
- `complete` 維持「四項都在」。能不能拖不算進 `complete`：使用者自己把面板搬到別處（例如放進不可拖曳的層）是他的選擇，不該每次執行都被當成沒裝好。
- `landed()` 多檢查：`added.gitSplit` 為真時，寫入後 `aidea-git-panel` 的上一層必須可以拖。只做補救時沒有新增任何一項，「寫入有沒有成功」就靠這一條判斷，通過了才通知。
- 沒有東西可加時回傳的那個 `none` 物件要包含 `gitSplit: false`。

### D3 補救已經加過的 layout

條件全部成立才動手，判斷直接用放置時的同一個函式 `belowWork(tree)`（它回傳「從工作區往上的第一個 `column`」與「那個 `column` 裡包含工作區的子節點」，也就是外層與持有者）：

1. layout 已經有 `aidea-git-panel`。
2. 它的上一層就是 `belowWork(tree).column`，而且那個 `column` 的 `resizable === false`。
3. 在那個 `column` 裡，緊接在它前面的子節點就是 `belowWork(tree).holder`。

這三項合起來，剛好等於「面板還在舊版命令放的位置」。只看「前一個子節點包含工作區」不夠：使用者把面板搬到更外層的 `column`、放在整個工作區塊後面時，前一個子節點也包含工作區，但那不是命令放的位置，不該動（審查指出的反例）。

動作與 D1 共用同一段包裝邏輯（`wrapWithGit`）：只把 `aidea-git-panel` 從外層取出，再把持有者就地換成 `aidea-git-split`，children 是持有者與面板，結果等於「兩者取出、包進容器、放回持有者原本的位置」；持有者的 `size`、`min`、`max` 搬到容器上；外層有 `gap` 時容器沿用（`pixel-hq` 的 `work` 有 `gap: 8`，不沿用的話補救的結果會跟全新加入的不同）。git 面板節點原樣搬進去，包含使用者目前的高度與顯示狀態。`added.gitSplit` 為真，`added.git` 為假。

定位的時機：在按鈕與右側面板都放完之後，才從更新後的樹重新呼叫 `belowWork` 來定位。同一次執行可能先把工作區包進 `aidea-work` 這個 `row`（layout 有 git 面板但還沒有右側面板時），事先記下的節點到那時已經不是外層的直接子節點。

條件不成立（面板被搬過、外層可以拖、右側面板沒有地方放所以什麼都不加）時不處理，也不通知；`added.gitSplit` 為假。

這是命令第一次會移動一個它自己以前放的節點。規格原本寫「不移除、不修改既有節點」，節點的 id 與內容確實沒變，只是多了一層容器；規格的條文會把這個例外寫清楚。

替代方案：只修新加入的，舊的請使用者手動改。沒選：目前唯一的使用者是 Kay，手動改也行，但這個 mod 要給別人用，「更新之後再跑一次命令就好」比「去改 JSON」合理，而且這條路徑幾行就能做完、可以測試。

### D4 通知

`setupview.js`：

| 情況 | 標題 | 內文與等級 |
| --- | --- | --- |
| 這次只做了補救（沒有新增任何一項） | `aidea git panel can now be resized in "<layout>"` | 沿用現有的 `gaps(plan.missing)`：沒有缺項時沒有內文、success；有缺而且沒有地方放的項目（例如沒有按鈕）時內文說明、warning |
| 新增了項目（不論有沒有同時補救或包容器） | 照現有規則（`aidea added to …`） | 照現有規則 |

- 補救與新增其他項目同時發生時只用 `aidea added to …`，不另外提可以調整高度。
- 新增 git 面板時包不包容器不另外通知，使用者不需要知道。

### D4a 寫入的方式：先用 `run()`，深度被拒絕時才走 `herdr-app`

實機在 `main` 上發現（2026-12-07）：Herdr 對 mod 傳給它的參數有巢狀深度的上限，超過時 `run()` 會丟出 `TypeError: a host argument may not nest more than 16 levels deep`。`main` 的版面樹本來就深，加了容器之後超過上限：

| layout | layout 檔 | 加容器之前送出的 | 加容器之後送出的 |
| --- | --- | --- | --- |
| `main` | 15 | 16 | 18（超過） |
| `pixel-hq` | 12 | 13 | 15 |
| `herdr-skillshare` | 14 | 15 | 15 |
| `terminals` | 7 | 10 | 10 |
| `win98` | 10 | 11 | 11 |

（數字是物件與陣列的層數，量的是送給 `layout.set` 的整個參數。）`setupview.js` 的 `add()` 沒有接例外，所以命令在 `main` 與它的複製品上無聲結束：沒有寫入，也沒有通知。

用暫時的診斷 mod 在 `main` 的複製品上試過兩種送法：

- 把版面轉成 JSON 字串再交給 `run("layout.set", …)`：不丟錯，但沒有寫入。
- `exec("herdr-app", ["do", "layout.set", JSON.stringify({ layout: tree })])`：結束碼 0、回傳 `{"ok": true}`，50 毫秒內寫入，複製品的 `cloned_from` 保留。

決定：

- 先照原本的方式寫入：`run("layout.set", { layout: tree })`，包在 try/catch 裡。版面不深時走的是這個 change 之前的同一條路，沒有新增空窗。
- `run()` 丟出巢狀深度的錯誤時（訊息含 `nest`），才改用 `exec("herdr-app", ["do", "layout.set", <JSON>])`。實測 `run()` 丟錯時什麼都沒有寫入，所以改走第二條路不會寫兩次。
- 走命令列之前先確認目前顯示的仍然是要改的那個 layout，不是就停下來回報「layout 換了」。`layout.set` 不能指定 layout 名稱，它改的是執行當下顯示的那一個；命令列要另外啟動一個程式，從送出到生效之間有一段時間（實測約 50 毫秒，逾時上限設 5 秒；逾時之後會等多久取決於子程序有沒有被終止，沒有驗證），使用者在這段時間切換 layout 的話，寫入會落在切過去的那一個。這個空窗無法完全消除，只能在送出前檢查並把逾時設短，列為已知問題（KI-37）。這種情況下「layout 換了」通知的建議（再執行一次）不對：被換掉的是切過去的那個 layout，那裡的版面已經被覆蓋，不是沒做完。
- `exec` 啟動不了或逾時（找不到 `herdr-app` 等）時回報失敗，內文說明版面太深、`herdr-app` 無法執行與原因，並指向 `RECIPE.md` 的手動步驟。不再退回 `run()`：它已經試過而且失敗了。逾時時子程序有沒有被終止，要看 Herdr 沒有文件的行為，沒有驗證。
- `run()` 丟出其他例外時回報失敗並帶上訊息。
- `layout.clone` 的參數很淺，維持用 `run()`。
- 寫入之後的確認不變：仍然等 `landed()` 成立才通知成功。
- `add()` 的任何失敗都要通知，不能無聲結束：命令列回傳非 0 或錯誤訊息、`run()` 丟例外、以及其他沒預期到的例外，都顯示錯誤通知，內文帶上原因。通知標題裡的 layout 名稱用命令開始時記下的那一個，不用出錯當下顯示的。
- 組參數與判斷結果的部分寫成 `setup.js` 的純函式（`setCommand(tree)`、`setFailure(result)`、`depthOf(value)`），可以測試。`setFailure` 讀命令列輸出裡最後一段能解析的 JSON（從最後一個以 `{` 開頭的行讀到結尾）。`herdr-app` 實際印出的是排版過、跨多行的 JSON（`{`、`  "ok": true`、`}` 各占一行）；原本的寫法只讀最後一行，在 `main` 上實機執行時讀到 `}`，把成功判成失敗，通知了 `Could not change "main-aidea"` 與內文 `{ "ok": true }`，節點其實已經寫入。現在前面多印了警告也不受影響；認不得的輸出一律當成失敗。`{"ok": true}` 之後才多印警告的情況會被誤判成失敗（不會誤判成成功），沒有處理。`tests/setup.test.mjs` 另外加一個跟 `main` 一樣深的版面形狀，確認產生得出合法的參數。

替代方案：

- 直接寫 layout 檔。沒選：Herdr 自己也會寫這個檔，有互相覆蓋的風險。
- 一律走命令列。原本選的是這個，審查指出它讓「送出到生效」的空窗從 `run()` 的那一個時間點變成命令列要另外啟動程式的那一段，使用者在這段時間切換 layout 時，另一個 layout 會被整個換掉，違反規格「不對切過去的 layout 寫入」。改成只有 `run()` 真的因為深度被拒絕時才走命令列，不深的 layout 跟以前相比沒有新增空窗（`run()` 回傳之後命令仍要稍後才生效，這一點跟這個 change 之前相同，所以不是「完全沒有窗口」）。
- 自己計算深度來決定走哪一條路。沒選：算法與 Herdr 的算法差一層就會判斷錯；直接試 `run()`、看它丟不丟錯，不需要猜。
- 不包容器以免變深。沒選：沒有容器面板就不能拖，那是這個 change 的目的。

### D5 文件

- `RECIPE.md`：手動步驟補上「那一層有 `resizable: false` 時，把包含工作區的節點與 git 面板包進一個 `column`」，附節點範例。現有兩處與新行為矛盾的敘述要改寫：「不要為了它另外包一層節點」，以及「底部邊界能不能用滑鼠拖曳還沒有驗證，不能拖的話高度要改 layout 檔」。
- `docs/spec.md`：
  - LS-02（目前〔已驗證〕）寫「底部 git 面板不包任何節點，不搬任何尺寸」，要改寫，改過的部分退回〔未驗證〕。
  - LS-10 寫「不新增包裝節點」，改寫成兩種情況。
  - LS-12 寫通知標題只有兩款，補上第三款。
  - 新增條目：外層不可拖時的容器、補救的條件、補救的通知（都標〔未驗證〕）。
  - 新增條目也包含寫入的方式與失敗通知（LS-17、LS-18）與已知限制 KI-37（深度被拒絕時走命令列的空窗）。
  - GP-34（高度拖曳）依實機結果改寫。已知限制 KI-36 先保留並改寫，文件不在看到之前宣稱可以拖；Kay 實際拖過之後才移除（2026-12-07 已移除）。
- `docs/internals.md`：setup 那一節補上容器的規則與補救的條件。
- `AGENTS.md`：節點一致性那條提到容器節點。

### D6 測試與實機確認

`tests/setup.test.mjs`（先寫測試）：

- 外層不可拖：`main`、`pixel-hq` 的形狀各一個案例，確認容器的位置、子節點順序、持有者的尺寸搬到容器、外層仍是 `resizable: false`、其他子節點不動。
- 外層可拖（`terminals`、`win98` 的形狀）：不包容器，結果與現在相同。新加的測試用的是「外層是巢狀、不固定的工作欄」的形狀；根節點就是 `column` 的那兩個形狀由先前的測試涵蓋，這次沒有另外加。
- 同一次先把工作區包進 `row`（右側面板）再放 git 面板，而且外層不可拖：容器包的是那個新的 `row`，工作區原本的 `size`、`min`、`max` 最後落在容器上，不留在 `aidea-work` 或工作區。
- 補救：`herdr-skillshare` 現在的形狀 → 只多容器，git 面板的高度與 `hidden` 保留，`added` 只有 `gitSplit`；外層有 `gap` 時容器沿用；持有者有 `size` 時搬到容器。
- 補救與右側面板同時發生：layout 有不可拖的 git 面板、沒有右側面板、工作區直接在外層裡 → 先包 `aidea-work`，容器包的是 `aidea-work` 與 git 面板。
- 不補救：面板在更外層的 `column`、前一個子節點是整個工作區塊（審查的反例）；面板前一個子節點不是持有者；面板的上一層可以拖；右側面板沒有地方放（`added.gitSplit` 為假、`changed` 為假）。
- 容器 id 已被占用時加數字。
- 重複執行（已經包過）：沒有變動。
- `landed`：`added.gitSplit` 為真而面板的上一層仍不可拖時回傳 `false`。

實機確認（依 `AGENTS.md` 的基本要件，2026-12-07 實際做過的順序與結果）：

1. `layout.clone` 複製 `pixel-hq`（會切過去），執行命令，確認節點結構（讀 `layout()` 寫回的檔案）與截圖：面板在工作區與狀態列之間，分頁列與狀態列的高度沒變。
2. 用 `git-script` 在那個 layout 上跑一個簡短的腳本，確認面板在別的 layout 上功能正常。
3. Kay 用滑鼠拖一次高度，含拖到最小與最大，也看隱藏狀態。結果：三項都可以，分頁列與狀態列的高度沒變、邊界仍然拖不動。再執行一次命令沒有變動；拖過之後 layout 檔本身沒變，尺寸記在 `layouts/.state`。
4. 切回 `herdr-skillshare`，刪掉複製品。
5. Kay 的 `herdr-skillshare`：備份後執行命令（補救），確認只多了容器，Kay 拖一次高度，在 `~/.config/herdr-app/AGENTS.local.md` 記一筆。補救的結果除了容器與 Herdr 自己寫的尺寸與隱藏數字之外與備份相同，面板的高度與顯示狀態保留。
6. 在 `main` 上執行：第一次執行時什麼都沒寫、也沒有通知（深度上限，見 D4a）。修好之後在 `main` 上用命令從頭跑一次：複製成 `main-aidea`、節點都在、`cloned_from` 保留、`main.json` 沒動、通知 `aidea added to "main-aidea" (a copy of "main")`。另外在 `main` 的複製品上用命令列路徑寫入節點，Kay 拖得動，面板在圓角卡片下方佔滿寬度的位置，Kay 認為可以接受。

## Risks / Trade-offs

- **補救會移動既有節點** → 只在三個條件都成立時做，節點的 id 與內容不變；`setup.test.mjs` 涵蓋不該動的情況。Kay 的 layout 先備份。實機補救 `herdr-skillshare` 時只多了容器。
- **`layout.set` 寫回時 Herdr 會把目前拖過的尺寸一起寫進檔案**（上次執行命令時看過）→ 與這個 change 無關，比對 layout 檔時要忽略尺寸數字的差異。這次實機看到拖過之後 layout 檔本身沒變，尺寸記在 `layouts/.state`；補救後的檔案也只有 Herdr 的尺寸與隱藏數字不同。
- **只有三個標準 layout 與它們的複製品驗證過** → `pixel-hq`（`work` 有 `gap: 8`）的複製品、`herdr-skillshare` 與 `main` 的複製品都拖過。`herdr-skillshare` 的容器沒有 `gap`、也沒有 `divider`（`divider` 在根節點的 `row`），跟 `main` 同一種情況，所以有 `divider` 的外層沒有任何一個 layout 驗證過；標準 layout 裡也沒有這種外層。`terminals`、`win98`（外層可拖、不包容器）這次沒有在實機上試。
- **KI-37 的窗口** → 只有 `run()` 因為深度被拒絕時才會碰到：命令送出後到命令列程式套用之前切換 layout，寫入落在切過去的那一個。送出前會檢查並把逾時設為 5 秒，空窗無法消除；實機沒有重現。
- **`exec` 逾時時的行為** → 逾時之後子程序有沒有被終止，Herdr 沒有文件說明，沒有驗證；子程序在逾時之後才套用的話，通知說失敗但版面已經寫入。
- **拒絕時的輸出形狀** → `setFailure` 只對成功的輸出（排版過、跨多行的 `{"ok": true}`）用真實輸出測過；`herdr-app` 拒絕時印出什麼，實機沒有看過，認不得的輸出一律當失敗。
- **`shared("layout")` 的更新時機** → 送出前的檢查與寫入後等待「layout 沒換」都依賴它即時反映目前顯示的 layout；它落後時檢查會誤判，沒有量過。
- **實機確認要暫時切換 layout** → 會動到 Kay 的畫面，開始前先問；每次都切回 `herdr-skillshare` 並刪掉複製品。

## Migration Plan

1. 合併前：安裝（先問 Kay），在 `pixel-hq` 的複製品上確認，Kay 的 layout 備份後執行命令，再在 `main` 上從頭跑一次。這些在 2026-12-07 都做完了。
2. 還原：用備份蓋回 layout 檔（備份在 `~/herdr-layout-backups/`）；repo 還原後重新安裝。

## Open Questions

- 外部審查 2026-12-07：一位判定通過；另一位 4 條 Important、4 條 Minor，逐條對照程式與 layout 檔確認後全部成立，已修：補救的條件改成直接用 `belowWork`（原條件會誤動被搬到更外層的面板）、補救沿用外層的 `gap` 並在右側面板放完之後才定位、通知的內文與等級沿用 `gaps(plan.missing)` 並與規格對齊、文件清單補上 LS-02／LS-10／LS-12 與 `RECIPE.md` 兩處舊敘述、`main` 不算進已驗證、三個測試案例。

- 補救成功的通知文字（`aidea git panel can now be resized in "<layout>"`）是我的用詞，Kay 可以改。實機補救 `herdr-skillshare` 時沒有看到實際的通知文字。

沒有修的 Minor（審查與收尾時留下的）：

- 「輸入的樹不被改動」的測試沒有經過 `wrapWithGit`／補救（只用實驗確認過）。
- 沒有「補上容器時仍然缺按鈕」（只加了 `gitSplit`、`missing.button` 為真）的計畫層級測試。
- `aidea-git-panel` 的查找在 `setup.js` 裡寫了兩次，可以抽成小函式。
- `docs/spec.md` 的 LS-12 第三款內文的措辭不順。
- `RECIPE.md` 的「工作區那一列」對持有者來說不夠精確（精確定義在後面）。
- `installed()` 這個測試輔助函式把 git 面板的插入位置寫死在索引 2，依賴 fixture 的子節點順序。
- `herdr-app` 在 `{"ok": true}` 之後才印警告時，`setFailure` 會誤報失敗（不會誤報成功）。
- 容器不複製 `divider`、隱藏狀態下有尺寸的持有者、被選項改過 `gap` 的外層，審查認為不必處理，沒有處理。
- `docs/internals.md` 有兩條講「落地」的說明重複。
- `docs/internals.md` 說 `run()` 路徑「中間沒有空窗」，但命令在 `run()` 回傳之後才套用；應改成跟這個 change 之前相同。

實機沒有試過：

- 修補後的 `exec` 路徑的失敗與逾時通知、KI-37 的窗口、拒絕時的輸出。
- 補救（只補容器）的通知文字。
- `terminals`、`win98`（外層可拖、不包容器；寫入深度 10、11 層，走 `run()`）。
- 容器 id 被占用時加數字、持有者原本有 `size`／`min`／`max` 時搬到容器。
- `main` 本身（不是複製品）沒有被改過，`main-aidea` 是複製品。
- 同一次先包 `aidea-work` 再包容器的形狀。
