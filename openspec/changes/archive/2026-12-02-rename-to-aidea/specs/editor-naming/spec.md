## MODIFIED Requirements

### Requirement: 編輯窗格的標題
沒有 `role` 的編輯窗格還沒有名字時，窗格標題 SHALL 從它出現的那一刻起就顯示 `aidea`，中間不出現別的名稱；有沒有專案根目錄都一樣。這個標題來自 mod 的資料夾名稱，編輯器 SHALL NOT 為了標題去替任何窗格命名，也 SHALL NOT 改動使用者替窗格取的名字。

#### Scenario: 用 ⇧⌘E 分割出編輯窗格
- **WHEN** 使用者分割出一個編輯窗格，而且沒有替它取過名字
- **THEN** 窗格一出現標題就是 `aidea`，不會先顯示別的字再變

#### Scenario: 沒有專案根目錄的編輯窗格
- **WHEN** 焦點在沒有工作目錄的地方（例如另一個編輯窗格），使用者分割出一個編輯窗格，畫面顯示 `No project folder`
- **THEN** 這個窗格的標題也是 `aidea`

#### Scenario: 使用者替窗格取名
- **WHEN** 使用者把某個編輯窗格改成別的名字
- **THEN** 窗格維持使用者取的名字

#### Scenario: 使用者清掉名字
- **WHEN** 使用者把某個編輯窗格的名字清掉
- **THEN** 窗格標題顯示 `aidea`
