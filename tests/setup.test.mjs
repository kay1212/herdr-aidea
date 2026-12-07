import { test } from "node:test";
import assert from "node:assert/strict";
import { SHIPPED, planSetup, landed, pickCloneName, setCommand, setFailure, depthOf } from "../mods/aidea/setup.js";

const tabs = (extra = {}) => ({ id: "tabs", type: "block", content: { mod: "any-tabs" }, ...extra });
const main = (extra = {}) => ({ id: "main", type: "block", content: { tab: "active" }, ...extra });
const find = (n, id) => {
  if (!n || typeof n !== "object") return null;
  if (n.id === id) return n;
  for (const c of n.children ?? []) { const hit = find(c, id); if (hit) return hit; }
  return null;
};
const ids = (n) => (n.children ?? []).map((c) => c.id);

const rows = () => ({
  id: "root", type: "column", titlebar: "none", children: [
    { id: "tabs-row", type: "row", resizable: false, children: [tabs({ size: { weight: 1 } }), { id: "other", type: "block" }] },
    { id: "work-body", type: "row", gap: 8, children: [main(), { id: "files-panel", type: "column", hidden: true }] },
  ],
});
const columns = () => ({
  id: "root", type: "column", gap: 6, titlebar: "none", link_handlers: ["browser"],
  children: [tabs({ size: { px: 42 }, window_drag: true }), main({ size: { weight: 3 }, min: 200, max: 900 })],
});

test("上一層是 row：按鈕與面板各插在定位點的正後面", () => {
  const plan = planSetup(rows());
  assert.deepEqual(ids(find(plan.tree, "tabs-row")), ["tabs", "aidea-toggle", "agita-toggle", "other"]);
  assert.deepEqual(ids(find(plan.tree, "work-body")), ["main", "aidea-panel", "files-panel"]);
  assert.deepEqual(ids(plan.tree), ["tabs-row", "work-body", "aidea-git-panel"]);
  assert.deepEqual(plan.added, { button: true, gitButton: true, panel: true, git: true, gitSplit: false, links: true });
  assert.deepEqual(plan.missing, { button: false, gitButton: false, panel: false, git: false });
  assert.equal(plan.changed, true);
  assert.equal(plan.complete, true);
});

test("加進去的節點內容與 RECIPE.md 相同", () => {
  const plan = planSetup(rows());
  assert.deepEqual(find(plan.tree, "aidea-toggle"), {
    id: "aidea-toggle", type: "block", size: { px: 84 }, content: { mod: "aidea", props: { role: "toggle" } },
  });
  assert.deepEqual(find(plan.tree, "agita-toggle"), {
    id: "agita-toggle", type: "block", size: { px: 84 }, content: { mod: "aidea", props: { role: "git-toggle" } },
  });
  assert.deepEqual(find(plan.tree, "aidea-panel"), {
    id: "aidea-panel", type: "column", hidden: true, size: { px: 620 }, min: 380, max: 1400,
    children: [{ id: "aidea", type: "block", content: { mod: "aidea", props: { role: "dock" } } }],
  });
  assert.deepEqual(find(plan.tree, "aidea-git-panel"), {
    id: "aidea-git-panel", type: "column", hidden: true, size: { px: 320 }, min: 160, max: 900,
    children: [{ id: "aidea-git", type: "block", content: { mod: "aidea", props: { role: "git" } } }],
  });
  assert.deepEqual(plan.tree.link_handlers, ["aidea"]);
});

test("上一層是 column：包一層 row，尺寸欄位搬到外層，沿用上一層的 gap", () => {
  const plan = planSetup(columns());
  assert.deepEqual(ids(plan.tree), ["aidea-tabs-row", "aidea-work", "aidea-git-panel"]);
  const bar = find(plan.tree, "aidea-tabs-row");
  assert.equal(bar.type, "row");
  assert.equal(bar.resizable, false);
  assert.equal(bar.gap, 6);
  assert.deepEqual(bar.size, { px: 42 });
  assert.deepEqual(ids(bar), ["tabs", "aidea-toggle", "agita-toggle"]);
  assert.deepEqual(find(plan.tree, "tabs"), { id: "tabs", type: "block", content: { mod: "any-tabs" }, window_drag: true });
  const work = find(plan.tree, "aidea-work");
  assert.equal(work.type, "row");
  assert.equal("resizable" in work, false);
  assert.equal(work.gap, 6);
  assert.deepEqual([work.size, work.min, work.max], [{ weight: 3 }, 200, 900]);
  assert.deepEqual(ids(work), ["main", "aidea-panel"]);
  assert.deepEqual(find(plan.tree, "main"), { id: "main", type: "block", content: { tab: "active" } });
  assert.equal(plan.tree.titlebar, "none");
});

test("上一層沒有 gap 時，外層的 row 也不設 gap", () => {
  const tree = columns();
  delete tree.gap;
  assert.equal("gap" in find(planSetup(tree).tree, "aidea-work"), false);
});

test("包裝用的 id 已經存在就加數字", () => {
  const tree = columns();
  tree.children.push({ id: "aidea-work", type: "block" }, { id: "aidea-tabs-row", type: "block" }, { id: "aidea-work-2", type: "block" });
  const plan = planSetup(tree);
  assert.deepEqual(ids(plan.tree), ["aidea-tabs-row-2", "aidea-work-3", "aidea-git-panel", "aidea-work", "aidea-tabs-row", "aidea-work-2"]);
});

test("上一層是 stack：不加，active 不變", () => {
  const tree = {
    id: "root", type: "column", children: [
      { id: "bar", type: "stack", active: "tabs", children: [tabs(), { id: "alt", type: "block" }] },
      { id: "body", type: "stack", active: "main", children: [main(), { id: "alt2", type: "block" }] },
    ],
  };
  const plan = planSetup(tree);
  assert.deepEqual(plan.tree, tree);
  assert.deepEqual(plan.added, { button: false, gitButton: false, panel: false, git: false, gitSplit: false, links: false });
  assert.deepEqual(plan.missing, { button: true, gitButton: false, panel: true, git: false });
  assert.equal(plan.changed, false);
  assert.equal(plan.complete, false);
});

test("只有分頁列在 stack 裡：加面板與連結，按鈕記成 missing", () => {
  const tree = {
    id: "root", type: "column", children: [
      { id: "bar", type: "stack", active: "tabs", children: [tabs()] },
      { id: "body", type: "row", children: [main()] },
    ],
  };
  const plan = planSetup(tree);
  assert.deepEqual(plan.added, { button: false, gitButton: false, panel: true, git: true, gitSplit: false, links: true });
  assert.deepEqual(plan.missing, { button: true, gitButton: true, panel: false, git: false });
  assert.equal(find(plan.tree, "bar").active, "tabs");
  assert.deepEqual(ids(find(plan.tree, "bar")), ["tabs"]);
  assert.equal(plan.complete, false);
});

test("定位點就是根節點：不加", () => {
  const tree = main({ id: "root", titlebar: "none" });
  const plan = planSetup(tree);
  assert.deepEqual(plan.tree, tree);
  assert.equal(plan.missing.panel, true);
  assert.equal(plan.changed, false);
});

test("沒有 tabs：只加面板與連結", () => {
  const tree = { id: "root", type: "row", children: [{ id: "desktop", type: "block" }, main()] };
  const plan = planSetup(tree);
  assert.deepEqual(ids(plan.tree), ["desktop", "main", "aidea-panel"]);
  assert.deepEqual(plan.added, { button: false, gitButton: false, panel: true, git: false, gitSplit: false, links: true });
  assert.deepEqual(plan.missing, { button: true, gitButton: false, panel: false, git: true });
  assert.equal(plan.changed, true);
  assert.equal(plan.complete, false);
});

test("沒有工作區：三項都不加，連按鈕與連結也不加", () => {
  const tree = { id: "root", type: "row", children: [tabs()] };
  const plan = planSetup(tree);
  assert.deepEqual(plan.tree, tree);
  assert.deepEqual(plan.added, { button: false, gitButton: false, panel: false, git: false, gitSplit: false, links: false });
  assert.deepEqual(plan.missing, { button: false, gitButton: false, panel: true, git: true });
  assert.equal(plan.changed, false);
  assert.equal(plan.complete, false);
});

test("五項都已存在：沒有變動，complete", () => {
  const tree = planSetup(rows()).tree;
  const plan = planSetup(tree);
  assert.deepEqual(plan.tree, tree);
  assert.deepEqual(plan.added, { button: false, gitButton: false, panel: false, git: false, gitSplit: false, links: false });
  assert.deepEqual(plan.missing, { button: false, gitButton: false, panel: false, git: false });
  assert.equal(plan.changed, false);
  assert.equal(plan.complete, true);
});

test("只缺按鈕：只加按鈕，面板節點維持原樣", () => {
  const tree = planSetup(rows()).tree;
  const row = find(tree, "tabs-row");
  row.children = row.children.filter((c) => c.id !== "aidea-toggle");
  const panel = find(tree, "aidea-panel");
  panel.hidden = false;
  panel.size = { px: 700 };
  const plan = planSetup(tree);
  assert.deepEqual(plan.added, { button: true, gitButton: false, panel: false, git: false, gitSplit: false, links: false });
  assert.deepEqual(find(plan.tree, "aidea-panel"), panel);
  assert.equal(plan.complete, true);
});

test("只缺連結：只加連結", () => {
  const tree = planSetup(rows()).tree;
  tree.link_handlers = ["browser"];
  const plan = planSetup(tree);
  assert.deepEqual(plan.added, { button: false, gitButton: false, panel: false, git: false, gitSplit: false, links: true });
  assert.deepEqual(plan.tree.link_handlers, ["browser", "aidea"]);
});

test("已有面板與連結、沒有按鈕也沒有 tabs：沒有變動，但不算 complete", () => {
  const tree = planSetup({ id: "root", type: "row", children: [main()] }).tree;
  const plan = planSetup(tree);
  assert.deepEqual(plan.added, { button: false, gitButton: false, panel: false, git: false, gitSplit: false, links: false });
  assert.deepEqual(plan.missing, { button: true, gitButton: false, panel: false, git: true });
  assert.equal(plan.changed, false);
  assert.equal(plan.complete, false);
});

test("已有面板但工作區找不到：不算 missing.panel，缺的按鈕與連結照補", () => {
  const tree = { id: "root", type: "row", children: [tabs(), { id: "aidea-panel", type: "column" }] };
  const plan = planSetup(tree);
  assert.deepEqual(plan.added, { button: true, gitButton: false, panel: false, git: false, gitSplit: false, links: true });
  assert.deepEqual(plan.missing, { button: false, gitButton: false, panel: false, git: true });
});

test("link_handlers：已有別的項目時加在最後，已有 aidea 時不動", () => {
  assert.deepEqual(planSetup(columns()).tree.link_handlers, ["browser", "aidea"]);
  const tree = { ...rows(), link_handlers: ["aidea", "browser"] };
  assert.deepEqual(planSetup(tree).tree.link_handlers, ["aidea", "browser"]);
  assert.equal(planSetup(tree).added.links, false);
});

test("輸入的樹不被改動", () => {
  const gitPanelInPlace = () => installed({ git: { id: "aidea-git-panel", type: "column", hidden: true, size: { px: 320 }, children: [{ id: "aidea-git", type: "block" }] } });
  for (const make of [rows, columns, mainShape, gitPanelInPlace]) {
    const tree = make();
    const before = JSON.stringify(tree);
    planSetup(tree);
    assert.equal(JSON.stringify(tree), before);
  }
});

test("不是物件的輸入當成沒有工作區", () => {
  for (const bad of [null, undefined, "text"]) {
    const plan = planSetup(bad);
    assert.equal(plan.changed, false);
    assert.equal(plan.missing.panel, true);
    assert.equal(plan.missing.gitButton, false);
    assert.equal(plan.added.gitButton, false);
  }
});

test("landed：added 裡為真的每一項都要在樹裡", () => {
  const all = { button: true, gitButton: true, panel: true, git: true, links: true };
  const done = planSetup(rows()).tree;
  assert.equal(landed(done, all), true);
  assert.equal(landed(rows(), all), false);
  assert.equal(landed({ id: "root", type: "row", children: [] }, all), false);
  assert.equal(landed(null, all), false);
  for (const [key, strip] of [
    ["button", (t) => { const r = find(t, "tabs-row"); r.children = r.children.filter((c) => c.id !== "aidea-toggle"); }],
    ["gitButton", (t) => { const r = find(t, "tabs-row"); r.children = r.children.filter((c) => c.id !== "agita-toggle"); }],
    ["panel", (t) => { const r = find(t, "work-body"); r.children = r.children.filter((c) => c.id !== "aidea-panel"); }],
    ["git", (t) => { t.children = t.children.filter((c) => c.id !== "aidea-git-panel"); }],
    ["links", (t) => { t.link_handlers = []; }],
  ]) {
    const tree = planSetup(rows()).tree;
    strip(tree);
    assert.equal(landed(tree, all), false, key);
    assert.equal(landed(tree, { ...all, [key]: false }), true, `${key} not asked for`);
  }
});

const draggableWork = () => ({
  id: "root", type: "row", children: [
    { id: "sidebar", type: "column" },
    {
      id: "work", type: "column", children: [
        { id: "tabs-row", type: "row", size: { px: 42 }, children: [tabs()] },
        { id: "work-body", type: "row", children: [main()] },
        { id: "status", type: "block", size: { px: 28 } },
      ],
    },
  ],
});

test("工作欄可以拖曳的 layout（沒有 resizable: false）：底部面板插在 work-body 與 status 之間，不新增包裝", () => {
  const plan = planSetup(draggableWork());
  assert.deepEqual(ids(find(plan.tree, "work")), ["tabs-row", "work-body", "aidea-git-panel", "status"]);
  assert.deepEqual(ids(find(plan.tree, "work-body")), ["main", "aidea-panel"]);
  assert.deepEqual(plan.added, { button: true, gitButton: true, panel: true, git: true, gitSplit: false, links: true });
  assert.equal(plan.complete, true);
});

test("同一次先包 row 再放底部面板：插在新 row 的正後面", () => {
  const tree = {
    id: "root", type: "row", children: [
      { id: "work", type: "column", children: [tabs({ size: { px: 42 } }), main({ size: { weight: 1 } }), { id: "status", type: "block" }] },
    ],
  };
  const plan = planSetup(tree);
  assert.deepEqual(ids(find(plan.tree, "work")), ["aidea-tabs-row", "aidea-work", "aidea-git-panel", "status"]);
  assert.deepEqual(ids(find(plan.tree, "aidea-work")), ["main", "aidea-panel"]);
  assert.equal(plan.added.git, true);
});

test("中間隔著 stack：底部面板放在 stack 外面的 column，stack 不動", () => {
  const stack = { id: "pages", type: "stack", active: "body", children: [{ id: "body", type: "row", children: [main()] }] };
  const tree = { id: "root", type: "column", children: [stack, { id: "status", type: "block" }] };
  const plan = planSetup(tree);
  assert.deepEqual(ids(plan.tree), ["pages", "aidea-git-panel", "status"]);
  assert.equal(find(plan.tree, "pages").active, "body");
  assert.deepEqual(ids(find(plan.tree, "pages")), ["body"]);
  assert.equal(plan.added.git, true);
});

test("沒有任何 column：其他照加，git 記成 missing", () => {
  const tree = { id: "root", type: "row", children: [tabs(), main()] };
  const plan = planSetup(tree);
  assert.deepEqual(plan.added, { button: true, gitButton: false, panel: true, git: false, gitSplit: false, links: true });
  assert.deepEqual(plan.missing, { button: false, gitButton: false, panel: false, git: true });
  assert.equal(find(plan.tree, "aidea-git-panel"), null);
  assert.equal(plan.changed, true);
  assert.equal(plan.complete, false);
});

test("只缺底部面板：只加它，其他節點維持原樣", () => {
  const tree = planSetup(draggableWork()).tree;
  const work = find(tree, "work");
  work.children = work.children.filter((c) => c.id !== "aidea-git-panel");
  const plan = planSetup(tree);
  assert.deepEqual(plan.added, { button: false, gitButton: false, panel: false, git: true, gitSplit: false, links: false });
  assert.deepEqual(ids(find(plan.tree, "work")), ["tabs-row", "work-body", "aidea-git-panel", "status"]);
  assert.equal(plan.changed, true);
  assert.equal(plan.complete, true);
});

test("已有底部面板但沒有 column 可放：不算 missing.git", () => {
  const tree = { id: "root", type: "row", children: [main(), { id: "aidea-git-panel", type: "block" }] };
  assert.equal(planSetup(tree).missing.git, false);
});

test("已經有按鈕、面板與連結、沒有底部面板：只加底部面板", () => {
  const tree = planSetup(draggableWork()).tree;
  const work = find(tree, "work");
  work.children = work.children.filter((c) => c.id !== "aidea-git-panel");
  const before = JSON.stringify(find(tree, "work-body"));
  const plan = planSetup(tree);
  assert.equal(JSON.stringify(find(plan.tree, "work-body")), before);
});

test("landed：底部面板在樹裡才算", () => {
  const added = { button: false, gitButton: false, panel: false, git: true, gitSplit: false, links: false };
  assert.equal(landed(planSetup(draggableWork()).tree, added), true);
  assert.equal(landed(draggableWork(), added), false);
});

test("pickCloneName：沒重名、重名一次、重名多次", () => {
  assert.equal(pickCloneName("main", ["main", "terminals"]), "main-aidea");
  assert.equal(pickCloneName("main", ["main", "main-aidea"]), "main-aidea-2");
  assert.equal(pickCloneName("main", ["main-aidea", "main-aidea-2", "main-aidea-3"]), "main-aidea-4");
  assert.equal(pickCloneName("main", undefined), "main-aidea");
});

test("SHIPPED 是 Herdr 內建的三個 layout", () => {
  assert.deepEqual(SHIPPED, ["main", "terminals", "win98"]);
});

const SPLIT = "aidea-git-split";
const fixedWork = ({ gap, bottom, body = {} }) => ({
  id: "root", type: "row", children: [
    {
      id: "work", type: "column", resizable: false, ...(gap === undefined ? {} : { gap }), children: [
        tabs({ size: { px: gap === undefined ? 46 : 42 } }),
        { id: "work-body", type: "row", ...body, children: [main()] },
        bottom,
      ],
    },
  ],
});
const mainShape = (body) => fixedWork({ bottom: { id: "work-bottom", type: "block", size: { px: 8 } }, body });
const hqShape = (body) => fixedWork({ gap: 8, bottom: { id: "status", type: "block", size: { px: 28 } }, body });

test("外層不可拖（main 的形狀）：工作區那一列與 git 面板包進可拖曳的容器", () => {
  const plan = planSetup(mainShape());
  const work = find(plan.tree, "work");
  assert.deepEqual(ids(work), ["aidea-tabs-row", SPLIT, "work-bottom"]);
  assert.equal(work.resizable, false);
  const split = find(plan.tree, SPLIT);
  assert.equal(split.type, "column");
  assert.equal("resizable" in split, false);
  assert.equal("gap" in split, false);
  assert.deepEqual(ids(split), ["work-body", "aidea-git-panel"]);
  assert.deepEqual(find(plan.tree, "work-bottom"), { id: "work-bottom", type: "block", size: { px: 8 } });
  assert.deepEqual(plan.added, { button: true, gitButton: true, panel: true, git: true, gitSplit: true, links: true });
  assert.equal(plan.changed, true);
  assert.equal(plan.complete, true);
});

test("外層不可拖（pixel-hq 的形狀）：容器沿用外層的 gap，狀態列不變", () => {
  const plan = planSetup(hqShape());
  const work = find(plan.tree, "work");
  assert.deepEqual(ids(work), ["aidea-tabs-row", SPLIT, "status"]);
  assert.equal(work.resizable, false);
  assert.equal(work.gap, 8);
  assert.equal(find(plan.tree, SPLIT).gap, 8);
  assert.deepEqual(find(plan.tree, "status"), { id: "status", type: "block", size: { px: 28 } });
  assert.equal(plan.added.gitSplit, true);
});

test("持有者的 size、min、max 搬到容器，持有者上不再有", () => {
  const plan = planSetup(mainShape({ size: { weight: 3 }, min: 200, max: 900 }));
  const split = find(plan.tree, SPLIT);
  assert.deepEqual([split.size, split.min, split.max], [{ weight: 3 }, 200, 900]);
  const body = find(plan.tree, "work-body");
  assert.deepEqual([body.size, body.min, body.max], [undefined, undefined, undefined]);
});

test("外層可拖（工作欄沒有 resizable: false）：不包容器", () => {
  const plan = planSetup(draggableWork());
  assert.equal(find(plan.tree, SPLIT), null);
  assert.deepEqual(ids(find(plan.tree, "work")), ["tabs-row", "work-body", "aidea-git-panel", "status"]);
  assert.equal(plan.added.gitSplit, false);
  const explicit = draggableWork();
  find(explicit, "work").resizable = true;
  assert.equal(planSetup(explicit).added.gitSplit, false);
});

test("同一次先包 aidea-work 再放 git 面板、外層不可拖：容器包 aidea-work，尺寸落在容器上", () => {
  const tree = {
    id: "root", type: "row", children: [
      {
        id: "work", type: "column", resizable: false, children: [
          tabs({ size: { px: 42 } }), main({ size: { weight: 1 }, min: 300, max: 1200 }), { id: "status", type: "block" },
        ],
      },
    ],
  };
  const plan = planSetup(tree);
  assert.deepEqual(ids(find(plan.tree, "work")), ["aidea-tabs-row", SPLIT, "status"]);
  assert.deepEqual(ids(find(plan.tree, SPLIT)), ["aidea-work", "aidea-git-panel"]);
  const split = find(plan.tree, SPLIT);
  assert.deepEqual([split.size, split.min, split.max], [{ weight: 1 }, 300, 1200]);
  for (const id of ["aidea-work", "main"]) {
    const node = find(plan.tree, id);
    assert.deepEqual([node.size, node.min, node.max], [undefined, undefined, undefined], id);
  }
});

test("容器 id 已被占用時加數字", () => {
  const tree = mainShape();
  tree.children.push({ id: SPLIT, type: "block" });
  const plan = planSetup(tree);
  assert.deepEqual(ids(find(plan.tree, "work")), ["aidea-tabs-row", `${SPLIT}-2`, "work-bottom"]);
});

const installed = ({ gap, body, git } = {}) => {
  const tree = gap === undefined ? mainShape(body) : hqShape(body);
  const work = find(tree, "work");
  const row = { id: "tabs-row", type: "row", children: [work.children[0], { id: "aidea-toggle", type: "block" }, { id: "agita-toggle", type: "block" }] };
  work.children[0] = row;
  find(tree, "work-body").children.push({ id: "aidea-panel", type: "column", hidden: true });
  tree.link_handlers = ["aidea"];
  if (git) work.children.splice(2, 0, git);
  return tree;
};
const withoutGitLook = (tree) => {
  const git = find(tree, "aidea-git-panel");
  delete git.size;
  delete git.hidden;
  return tree;
};

test("補救：只多容器，git 面板的 size 與 hidden 保留，added 只有 gitSplit", () => {
  const git = { id: "aidea-git-panel", type: "column", hidden: false, size: { px: 250 }, min: 160, max: 900, children: [{ id: "aidea-git", type: "block", content: { mod: "aidea", props: { role: "git" } } }] };
  const plan = planSetup(installed({ git }));
  assert.deepEqual(plan.added, { button: false, gitButton: false, panel: false, git: false, gitSplit: true, links: false });
  assert.equal(plan.changed, true);
  assert.equal(plan.complete, true);
  assert.deepEqual(find(plan.tree, "aidea-git-panel"), git);
  assert.deepEqual(ids(find(plan.tree, "work")), ["tabs-row", SPLIT, "work-bottom"]);
  assert.deepEqual(ids(find(plan.tree, SPLIT)), ["work-body", "aidea-git-panel"]);
});

test("補救時仍然缺按鈕：容器照補，按鈕記成 missing", () => {
  const git = { id: "aidea-git-panel", type: "column", hidden: true, size: { px: 320 }, min: 160, max: 900, children: [{ id: "aidea-git", type: "block", content: { mod: "aidea", props: { role: "git" } } }] };
  const tree = installed({ git });
  const work = find(tree, "work");
  work.children[0] = { id: "heading", type: "block", size: { px: 46 } };
  const plan = planSetup(tree);
  assert.deepEqual(plan.added, { button: false, gitButton: false, panel: false, git: false, gitSplit: true, links: false });
  assert.equal(plan.missing.button, true);
  assert.equal(plan.missing.gitButton, true);
  assert.equal(plan.changed, true);
  assert.deepEqual(ids(find(plan.tree, SPLIT)), ["work-body", "aidea-git-panel"]);
});

test("補救與全新加入的樹相同（git 面板的高度與 hidden 除外）", () => {
  const git = { id: "aidea-git-panel", type: "column", hidden: false, size: { px: 250 }, min: 160, max: 900, children: [{ id: "aidea-git", type: "block", content: { mod: "aidea", props: { role: "git" } } }] };
  for (const options of [{}, { gap: 8 }, { body: { size: { weight: 2 }, min: 100 } }, { gap: 8, body: { max: 800 } }]) {
    const fresh = planSetup(installed(options));
    assert.equal(fresh.added.gitSplit, true);
    const repaired = planSetup(installed({ ...options, git }));
    assert.equal(repaired.added.gitSplit, true);
    assert.equal(repaired.added.git, false);
    assert.deepEqual(withoutGitLook(repaired.tree), withoutGitLook(fresh.tree), JSON.stringify(options));
  }
});

test("補救與右側面板同時發生：容器包的是新的 aidea-work", () => {
  const tree = {
    id: "root", type: "row", children: [
      {
        id: "work", type: "column", resizable: false, gap: 4, children: [
          tabs({ size: { px: 42 } }), main({ size: { weight: 1 } }),
          { id: "aidea-git-panel", type: "column", hidden: false, size: { px: 250 } }, { id: "status", type: "block" },
        ],
      },
    ],
  };
  const plan = planSetup(tree);
  assert.deepEqual(plan.added, { button: true, gitButton: true, panel: true, git: false, gitSplit: true, links: true });
  assert.deepEqual(ids(find(plan.tree, "work")), ["aidea-tabs-row", SPLIT, "status"]);
  assert.deepEqual(ids(find(plan.tree, SPLIT)), ["aidea-work", "aidea-git-panel"]);
  assert.deepEqual(find(plan.tree, SPLIT).size, { weight: 1 });
  assert.deepEqual(find(plan.tree, "aidea-git-panel"), { id: "aidea-git-panel", type: "column", hidden: false, size: { px: 250 } });
});

test("不補救：面板在更外層的不可拖 column、前一個子節點是整個工作區塊", () => {
  const tree = installed();
  delete tree.link_handlers;
  const outer = { id: "outer", type: "column", resizable: false, link_handlers: ["aidea"], children: [{ id: "all", type: "column", children: [tree] }, { id: "aidea-git-panel", type: "column", hidden: true }] };
  const plan = planSetup(outer);
  assert.deepEqual(plan.tree, outer);
  assert.equal(plan.added.gitSplit, false);
  assert.equal(plan.changed, false);
});

test("不補救：面板前一個子節點不是持有者", () => {
  const tree = installed({ git: { id: "aidea-git-panel", type: "column", hidden: true } });
  const work = find(tree, "work");
  work.children.splice(2, 0, { id: "note", type: "block" });
  const plan = planSetup(tree);
  assert.deepEqual(plan.tree, tree);
  assert.equal(plan.added.gitSplit, false);
  assert.equal(plan.changed, false);
});

test("不補救：面板的上一層可以拖", () => {
  const tree = installed({ git: { id: "aidea-git-panel", type: "column", hidden: true } });
  delete find(tree, "work").resizable;
  const plan = planSetup(tree);
  assert.deepEqual(plan.tree, tree);
  assert.equal(plan.added.gitSplit, false);
  assert.equal(plan.changed, false);
});

test("不補救：右側面板沒有地方放時什麼都不加", () => {
  const tree = {
    id: "root", type: "column", resizable: false, children: [
      { id: "pages", type: "stack", active: "body", children: [{ id: "body", type: "block", content: { tab: "active" } }] },
      { id: "aidea-git-panel", type: "column", hidden: true },
    ],
  };
  const plan = planSetup(tree);
  assert.deepEqual(plan.tree, tree);
  assert.equal(plan.added.gitSplit, false);
  assert.equal(plan.changed, false);
  assert.equal(plan.missing.panel, true);
});

test("重複執行：包過之後沒有變動", () => {
  const git = { id: "aidea-git-panel", type: "column", hidden: true };
  for (const tree of [planSetup(mainShape()).tree, planSetup(installed({ git })).tree]) {
    const again = planSetup(tree);
    assert.deepEqual(again.tree, tree);
    assert.equal(again.added.gitSplit, false);
    assert.equal(again.changed, false);
  }
});

test("landed：gitSplit 為真時面板的上一層必須可以拖", () => {
  const added = { button: false, gitButton: false, panel: false, git: false, gitSplit: true, links: false };
  const before = installed({ git: { id: "aidea-git-panel", type: "column", hidden: true } });
  assert.equal(landed(before, added), false);
  assert.equal(landed(planSetup(before).tree, added), true);
  assert.equal(landed(null, added), false);
  assert.equal(landed({ id: "root", type: "row", children: [] }, added), false);
  assert.equal(landed(before, { ...added, gitSplit: false }), true);
});

const deepShape = () => {
  let inner = mainShape();
  for (let i = 0; i < 6; i++) inner = { id: `nest-${i}`, type: "row", children: [inner] };
  return inner;
};

test("depthOf：基本型別 0、空物件 1、每多一層物件或陣列加 1", () => {
  assert.equal(depthOf("x"), 0);
  assert.equal(depthOf(null), 0);
  assert.equal(depthOf({}), 1);
  assert.equal(depthOf([]), 1);
  assert.equal(depthOf({ a: [] }), 2);
  assert.equal(depthOf({ a: 1, b: { c: [{ d: 1 }] } }), 4);
});

test("setCommand：參數是 do、layout.set 與包著 layout 的 JSON", () => {
  const tree = { id: "root", type: "row", children: [] };
  const args = setCommand(tree);
  assert.equal(args.length, 3);
  assert.deepEqual(args.slice(0, 2), ["do", "layout.set"]);
  assert.deepEqual(JSON.parse(args[2]), { layout: tree });
});

test("setCommand：五種 layout 的形狀與很深的樹都產生得出能還原成規劃結果的參數", () => {
  const shapes = { rows: rows(), columns: columns(), draggableWork: draggableWork(), main: mainShape(), pixelHq: hqShape(), deep: deepShape() };
  for (const [name, input] of Object.entries(shapes)) {
    const { tree } = planSetup(input);
    const args = setCommand(tree);
    assert.equal(args.length, 3, name);
    assert.ok(args.every((a) => typeof a === "string"), name);
    assert.deepEqual(JSON.parse(args[2]), { layout: tree }, name);
  }
});

test("很深的樹：加了容器之後比 Herdr 對參數的上限 16 層還深，仍然產生得出參數", () => {
  const { tree } = planSetup(deepShape());
  assert.ok(depthOf({ layout: tree }) >= 18);
  assert.deepEqual(JSON.parse(setCommand(tree)[2]), { layout: tree });
});

test("setFailure：結束碼 0 且 stdout 是 ok 才算成功", () => {
  assert.equal(setFailure({ code: 0, stdout: '{"ok": true}', stderr: "" }), null);
  assert.equal(setFailure({ code: 0, stdout: '{"ok":true}\n', stderr: "" }), null);
});

test("setFailure：非 0 結束碼回報原因，優先用 stdout 的 error，其次 stderr", () => {
  assert.match(setFailure({ code: 1, stdout: "", stderr: "boom" }), /boom/);
  assert.match(setFailure({ code: 2, stdout: '{"error": "nope"}', stderr: "" }), /nope/);
  assert.match(setFailure({ code: 3, stdout: "", stderr: "" }), /3/);
});

test("setFailure：結束碼 0 但 stdout 有 error 欄位", () => {
  const reason = setFailure({ code: 0, stdout: '{"error": "Only supported click/look fields can change"}', stderr: "" });
  assert.match(reason, /Only supported click\/look fields can change/);
});

test("setFailure：stdout 不是 JSON、空的 stdout 配 stderr、全空", () => {
  assert.match(setFailure({ code: 0, stdout: "garbage", stderr: "" }), /garbage/);
  assert.match(setFailure({ code: 0, stdout: "", stderr: "warn text" }), /warn text/);
  assert.equal(typeof setFailure({ code: 0, stdout: "", stderr: "" }), "string");
  assert.equal(typeof setFailure(null), "string");
});

test("setFailure：JSON 但不是 ok 也不是 error 時不算成功", () => {
  assert.equal(typeof setFailure({ code: 0, stdout: '{"ok": false}', stderr: "" }), "string");
  assert.equal(typeof setFailure({ code: 0, stdout: "[]", stderr: "" }), "string");
});

test("setFailure：只看 stdout 最後一個非空白行，前面的警告不影響", () => {
  assert.equal(setFailure({ code: 0, stdout: 'warning: stale cache\n{"ok": true}\n\n', stderr: "" }), null);
  assert.equal(setFailure({ code: 0, stdout: 'warning: stale cache\n{"error": "x"}\n', stderr: "" }), "x");
  const onlyWarning = setFailure({ code: 0, stdout: "warning: stale cache\n", stderr: "" });
  assert.equal(typeof onlyWarning, "string");
  assert.match(onlyWarning, /warning: stale cache/);
});

test("setFailure：herdr-app 實際印出的是排版過、跨多行的 JSON", () => {
  assert.equal(setFailure({ code: 0, stdout: '{\n  "ok": true\n}\n', stderr: "" }), null);
  assert.equal(setFailure({ code: 0, stdout: 'warning: something\n{\n  "ok": true\n}\n', stderr: "" }), null);
  assert.match(setFailure({ code: 1, stdout: '{\n  "error": "nope"\n}\n', stderr: "" }), /nope/);
  assert.match(setFailure({ code: 0, stdout: 'warning: something\n{\n  "error": "nope"\n}\n', stderr: "" }), /nope/);
});

test("agita 按鈕：pixel-hq、main、terminals 的形狀排在 aidea 按鈕後面，列不可拖", () => {
  for (const [name, make] of [["pixel-hq", hqShape], ["main", mainShape], ["terminals", columns]]) {
    const plan = planSetup(make());
    const bar = find(plan.tree, "aidea-tabs-row");
    assert.deepEqual(ids(bar), ["tabs", "aidea-toggle", "agita-toggle"], name);
    assert.equal(bar.resizable, false, name);
    assert.equal(plan.added.gitButton, true, name);
  }
});

test("agita 按鈕：沒有 tabs 的形狀（win98）不加，兩顆按鈕都記成 missing", () => {
  const tree = {
    id: "root", type: "column", children: [
      { id: "desktop", type: "row", children: [{ id: "icons", type: "block" }, main()] },
      { id: "taskbar", type: "block", size: { px: 30 } },
    ],
  };
  const plan = planSetup(tree);
  assert.equal(find(plan.tree, "agita-toggle"), null);
  assert.equal(plan.missing.gitButton, true);
  assert.equal(plan.missing.button, true);
  assert.equal(plan.added.gitButton, false);
});

test("agita 按鈕：已有 aidea 與 skillshare 按鈕時只加 agita，排在 aidea 後面", () => {
  const skillshare = { id: "skillshare-toggle", type: "block", size: { px: 100 }, content: { mod: "skillshare" } };
  const tree = planSetup(draggableWork()).tree;
  const row = find(tree, "tabs-row");
  row.children = row.children.filter((c) => c.id !== "agita-toggle");
  row.children.push(skillshare);
  const plan = planSetup(tree);
  assert.deepEqual(ids(find(plan.tree, "tabs-row")), ["tabs", "aidea-toggle", "agita-toggle", "skillshare-toggle"]);
  assert.deepEqual(plan.added, { button: false, gitButton: true, panel: false, git: false, gitSplit: false, links: false });
  assert.deepEqual(find(plan.tree, "skillshare-toggle"), skillshare);
});

test("agita 按鈕：git 面板放不進去（沒有 column）時不加按鈕", () => {
  const plan = planSetup({ id: "root", type: "row", children: [tabs(), main()] });
  assert.equal(find(plan.tree, "agita-toggle"), null);
  assert.equal(plan.added.gitButton, false);
  assert.equal(plan.missing.gitButton, false);
  assert.equal(plan.missing.git, true);
});

test("agita 按鈕：右側面板放不進去時什麼都不加", () => {
  const plan = planSetup({ id: "root", type: "row", children: [tabs()] });
  assert.equal(plan.missing.gitButton, false);
  assert.equal(plan.changed, false);
});

test("agita 按鈕：aidea 按鈕的上一層是 column 時，兩顆一起包進新的 row", () => {
  const tree = {
    id: "root", type: "column", children: [
      tabs(), { id: "aidea-toggle", type: "block", size: { px: 84 } }, main(),
    ],
  };
  const plan = planSetup(tree);
  const bar = find(plan.tree, "aidea-tabs-row");
  assert.equal(bar.type, "row");
  assert.deepEqual(ids(bar), ["aidea-toggle", "agita-toggle"]);
  assert.equal(plan.added.gitButton, true);
});

test("agita 按鈕：補容器與補按鈕同時發生", () => {
  const tree = installed({ git: { id: "aidea-git-panel", type: "column", hidden: true } });
  const row = find(tree, "tabs-row");
  row.children = row.children.filter((c) => c.id !== "agita-toggle");
  const plan = planSetup(tree);
  assert.deepEqual(plan.added, { button: false, gitButton: true, panel: false, git: false, gitSplit: true, links: false });
});

test("agita 按鈕：五項都在、git 面板可拖時重複執行沒有變動", () => {
  const tree = planSetup(draggableWork()).tree;
  const again = planSetup(tree);
  assert.equal(again.changed, false);
  assert.equal(again.complete, true);
  assert.deepEqual(again.tree, tree);
});

test("landed：gitButton 為真時樹裡要有 agita-toggle", () => {
  const added = { button: false, gitButton: true, panel: false, git: false, gitSplit: false, links: false };
  assert.equal(landed(planSetup(rows()).tree, added), true);
  const tree = planSetup(rows()).tree;
  const row = find(tree, "tabs-row");
  row.children = row.children.filter((c) => c.id !== "agita-toggle");
  assert.equal(landed(tree, added), false);
});

test("agita 按鈕：已有 git 面板、右側面板放不進去、tabs 在 stack 裡：missing 與 added 都是 false", () => {
  const tree = {
    id: "root", type: "column", children: [
      { id: "bar", type: "stack", active: "tabs", children: [tabs()] },
      { id: "aidea-git-panel", type: "column", hidden: true },
    ],
  };
  const plan = planSetup(tree);
  assert.equal(plan.missing.panel, true);
  assert.equal(plan.missing.gitButton, false);
  assert.equal(plan.added.gitButton, false);
  assert.equal(plan.changed, false);
});
