import { test } from "node:test";
import assert from "node:assert/strict";
import { SHIPPED, planSetup, landed, pickCloneName } from "../mods/aidea/setup.js";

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
  assert.deepEqual(ids(find(plan.tree, "tabs-row")), ["tabs", "aidea-toggle", "other"]);
  assert.deepEqual(ids(find(plan.tree, "work-body")), ["main", "aidea-panel", "files-panel"]);
  assert.deepEqual(plan.added, { button: true, panel: true, links: true });
  assert.deepEqual(plan.missing, { button: false, panel: false });
  assert.equal(plan.changed, true);
  assert.equal(plan.complete, true);
});

test("加進去的節點內容與 RECIPE.md 相同", () => {
  const plan = planSetup(rows());
  assert.deepEqual(find(plan.tree, "aidea-toggle"), {
    id: "aidea-toggle", type: "block", size: { px: 84 }, content: { mod: "aidea", props: { role: "toggle" } },
  });
  assert.deepEqual(find(plan.tree, "aidea-panel"), {
    id: "aidea-panel", type: "column", hidden: true, size: { px: 620 }, min: 380, max: 1400,
    children: [{ id: "aidea", type: "block", content: { mod: "aidea", props: { role: "dock" } } }],
  });
  assert.deepEqual(plan.tree.link_handlers, ["aidea"]);
});

test("上一層是 column：包一層 row，尺寸欄位搬到外層，沿用上一層的 gap", () => {
  const plan = planSetup(columns());
  assert.deepEqual(ids(plan.tree), ["aidea-tabs-row", "aidea-work"]);
  const bar = find(plan.tree, "aidea-tabs-row");
  assert.equal(bar.type, "row");
  assert.equal(bar.resizable, false);
  assert.equal(bar.gap, 6);
  assert.deepEqual(bar.size, { px: 42 });
  assert.deepEqual(ids(bar), ["tabs", "aidea-toggle"]);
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
  assert.deepEqual(ids(plan.tree), ["aidea-tabs-row-2", "aidea-work-3", "aidea-work", "aidea-tabs-row", "aidea-work-2"]);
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
  assert.deepEqual(plan.added, { button: false, panel: false, links: false });
  assert.deepEqual(plan.missing, { button: true, panel: true });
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
  assert.deepEqual(plan.added, { button: false, panel: true, links: true });
  assert.deepEqual(plan.missing, { button: true, panel: false });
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
  assert.deepEqual(plan.added, { button: false, panel: true, links: true });
  assert.deepEqual(plan.missing, { button: true, panel: false });
  assert.equal(plan.changed, true);
  assert.equal(plan.complete, false);
});

test("沒有工作區：三項都不加，連按鈕與連結也不加", () => {
  const tree = { id: "root", type: "row", children: [tabs()] };
  const plan = planSetup(tree);
  assert.deepEqual(plan.tree, tree);
  assert.deepEqual(plan.added, { button: false, panel: false, links: false });
  assert.deepEqual(plan.missing, { button: false, panel: true });
  assert.equal(plan.changed, false);
  assert.equal(plan.complete, false);
});

test("三項都已存在：沒有變動，complete", () => {
  const tree = planSetup(rows()).tree;
  const plan = planSetup(tree);
  assert.deepEqual(plan.tree, tree);
  assert.deepEqual(plan.added, { button: false, panel: false, links: false });
  assert.deepEqual(plan.missing, { button: false, panel: false });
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
  assert.deepEqual(plan.added, { button: true, panel: false, links: false });
  assert.deepEqual(find(plan.tree, "aidea-panel"), panel);
  assert.equal(plan.complete, true);
});

test("只缺連結：只加連結", () => {
  const tree = planSetup(rows()).tree;
  tree.link_handlers = ["browser"];
  const plan = planSetup(tree);
  assert.deepEqual(plan.added, { button: false, panel: false, links: true });
  assert.deepEqual(plan.tree.link_handlers, ["browser", "aidea"]);
});

test("已有面板與連結、沒有按鈕也沒有 tabs：沒有變動，但不算 complete", () => {
  const tree = planSetup({ id: "root", type: "row", children: [main()] }).tree;
  const plan = planSetup(tree);
  assert.deepEqual(plan.added, { button: false, panel: false, links: false });
  assert.deepEqual(plan.missing, { button: true, panel: false });
  assert.equal(plan.changed, false);
  assert.equal(plan.complete, false);
});

test("已有面板但工作區找不到：不算 missing.panel，缺的按鈕與連結照補", () => {
  const tree = { id: "root", type: "row", children: [tabs(), { id: "aidea-panel", type: "column" }] };
  const plan = planSetup(tree);
  assert.deepEqual(plan.added, { button: true, panel: false, links: true });
  assert.deepEqual(plan.missing, { button: false, panel: false });
});

test("link_handlers：已有別的項目時加在最後，已有 aidea 時不動", () => {
  assert.deepEqual(planSetup(columns()).tree.link_handlers, ["browser", "aidea"]);
  const tree = { ...rows(), link_handlers: ["aidea", "browser"] };
  assert.deepEqual(planSetup(tree).tree.link_handlers, ["aidea", "browser"]);
  assert.equal(planSetup(tree).added.links, false);
});

test("輸入的樹不被改動", () => {
  for (const make of [rows, columns]) {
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
  }
});

test("landed：added 裡為真的每一項都要在樹裡", () => {
  const all = { button: true, panel: true, links: true };
  const done = planSetup(rows()).tree;
  assert.equal(landed(done, all), true);
  assert.equal(landed(rows(), all), false);
  assert.equal(landed({ id: "root", type: "row", children: [] }, all), false);
  assert.equal(landed(null, all), false);
  for (const [key, strip] of [
    ["button", (t) => { const r = find(t, "tabs-row"); r.children = r.children.filter((c) => c.id !== "aidea-toggle"); }],
    ["panel", (t) => { const r = find(t, "work-body"); r.children = r.children.filter((c) => c.id !== "aidea-panel"); }],
    ["links", (t) => { t.link_handlers = []; }],
  ]) {
    const tree = planSetup(rows()).tree;
    strip(tree);
    assert.equal(landed(tree, all), false, key);
    assert.equal(landed(tree, { ...all, [key]: false }), true, `${key} not asked for`);
  }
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
