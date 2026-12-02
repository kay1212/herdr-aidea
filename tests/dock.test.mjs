import { test } from "node:test";
import assert from "node:assert/strict";
import {
  PANEL_ID, MAX_WORKSPACES, REQUEST_TTL, findNode, panelState, nextContext, touch, pickEviction, requestFor,
  PANE_NAME, namingPlan,
} from "../mods/ide/dock.js";

const tree = {
  id: "root", children: [
    { id: "tabs-row", children: [{ id: "tabs" }, { id: "ide-toggle" }] },
    { id: "work-body", children: [{ id: "main" }, { id: PANEL_ID, hidden: true, children: [{ id: "ide" }] }] },
  ],
};

test("findNode finds a nested node by id", () => {
  assert.equal(findNode(tree, "ide").id, "ide");
});

test("findNode returns null for a missing id or a non-tree", () => {
  assert.equal(findNode(tree, "nope"), null);
  assert.equal(findNode(null, "ide"), null);
  assert.equal(findNode("text", "ide"), null);
});

test("panelState reads hidden, shown and missing", () => {
  assert.equal(panelState(tree), "hidden");
  const shown = { id: "root", children: [{ id: PANEL_ID }] };
  assert.equal(panelState(shown), "shown");
  assert.equal(panelState({ id: "root", children: [{ id: PANEL_ID, hidden: false }] }), "shown");
  assert.equal(panelState({ id: "root" }), "missing");
  assert.equal(panelState(undefined), "missing");
});

test("nextContext takes the focused terminal's folder", () => {
  const c = nextContext(null, { space: "s1", cwd: "/p/a" }, { id: "s1", folder: "/p/space" });
  assert.deepEqual(c, { space: "s1", dir: "/p/a" });
});

test("nextContext falls back to the space folder when nothing is known yet", () => {
  assert.deepEqual(nextContext(null, { space: "s1", cwd: null }, { id: "s1", folder: "/p/space" }), { space: "s1", dir: "/p/space" });
  assert.deepEqual(nextContext(null, null, { id: "s1", folder: "/p/space" }), { space: "s1", dir: "/p/space" });
});

test("nextContext keeps the project while focus sits on a mod pane in the same space", () => {
  const prev = { space: "s1", dir: "/p/a" };
  assert.equal(nextContext(prev, { space: "s1", cwd: null }, { id: "s1", folder: "/p/space" }), prev);
});

test("nextContext returns the same object when nothing changed", () => {
  const prev = { space: "s1", dir: "/p/a" };
  assert.equal(nextContext(prev, { space: "s1", cwd: "/p/a" }, { id: "s1", folder: "/p/space" }), prev);
});

test("nextContext follows a new terminal folder in the same space", () => {
  const prev = { space: "s1", dir: "/p/a" };
  assert.deepEqual(nextContext(prev, { space: "s1", cwd: "/p/b" }, { id: "s1", folder: "/p/space" }), { space: "s1", dir: "/p/b" });
});

test("nextContext uses the new space's folder when the space changes without a terminal", () => {
  const prev = { space: "s1", dir: "/p/a" };
  assert.deepEqual(nextContext(prev, { space: "s2", cwd: null }, { id: "s2", folder: "/p/two" }), { space: "s2", dir: "/p/two" });
});

test("nextContext has no folder when the space folder is empty", () => {
  assert.deepEqual(nextContext(null, { space: "s1", cwd: null }, { id: "s1", folder: "" }), { space: "s1", dir: null });
  assert.deepEqual(nextContext(null, null, null), { space: null, dir: null });
});

test("touch moves a root to the most recent end without duplicates", () => {
  assert.deepEqual(touch(["a", "b", "c"], "a"), ["b", "c", "a"]);
  assert.deepEqual(touch(["a", "b"], "c"), ["a", "b", "c"]);
  assert.deepEqual(touch([], "a"), ["a"]);
});

test("pickEviction is null while within the limit", () => {
  assert.equal(pickEviction(["a", "b"], new Set(), 2), null);
  assert.equal(MAX_WORKSPACES, 8);
});

test("pickEviction takes the least recently used clean workspace", () => {
  assert.equal(pickEviction(["a", "b", "c"], new Set(), 2), "a");
});

test("pickEviction skips workspaces with unsaved edits", () => {
  assert.equal(pickEviction(["a", "b", "c"], new Set(["a"]), 2), "b");
});

test("pickEviction never takes the current workspace and gives up when all others are dirty", () => {
  assert.equal(pickEviction(["a", "b", "c"], new Set(["a", "b"]), 2), null);
  assert.equal(pickEviction(["a"], new Set(), 0), null);
});

const req = { root: "/p/a", file: "/p/a/x.js", n: "1", at: 1000, target: "dock" };

test("requestFor: the dock takes dock requests for any root", () => {
  assert.equal(requestFor(req, { role: "dock", root: "/p/other", seen: null, now: 1500 }), true);
});

test("requestFor: a pane ignores dock requests even for its root", () => {
  assert.equal(requestFor(req, { role: "pane", root: "/p/a", seen: null, now: 1500 }), false);
});

test("requestFor: a pane takes pane requests for its own root only", () => {
  const r = { ...req, target: "pane" };
  assert.equal(requestFor(r, { role: "pane", root: "/p/a", seen: null, now: 1500 }), true);
  assert.equal(requestFor(r, { role: "pane", root: "/p/b", seen: null, now: 1500 }), false);
  assert.equal(requestFor(r, { role: "dock", root: "/p/a", seen: null, now: 1500 }), false);
});

test("requestFor: a request without a target is a pane request", () => {
  const { target, ...old } = req;
  assert.equal(requestFor(old, { role: "pane", root: "/p/a", seen: null, now: 1500 }), true);
  assert.equal(requestFor(old, { role: "dock", root: "/p/a", seen: null, now: 1500 }), false);
});

test("requestFor: handled, expired and missing requests are ignored", () => {
  assert.equal(requestFor(req, { role: "dock", root: null, seen: "1", now: 1500 }), false);
  assert.equal(requestFor(req, { role: "dock", root: null, seen: null, now: 1000 + REQUEST_TTL }), false);
  assert.equal(requestFor(null, { role: "dock", root: null, seen: null, now: 1500 }), false);
  assert.equal(REQUEST_TTL, 20000);
});

const ide = (pane, name = null) => ({ pane, mod: "ide", name });

test("PANE_NAME 是 aidea", () => assert.equal(PANE_NAME, "aidea"));

test("namingPlan: 沒有名字的新編輯窗格要命名", () => {
  assert.deepEqual(namingPlan([ide("p1")], []), { rename: ["p1"], decided: ["p1"], changed: true });
});

test("namingPlan: 出現時已經有名字的不命名，但記成判斷過", () => {
  assert.deepEqual(namingPlan([ide("p1", "custom"), ide("p2", "aidea")], []), { rename: [], decided: ["p1", "p2"], changed: true });
});

test("namingPlan: 判斷過的窗格名字被清掉也不再命名", () => {
  assert.deepEqual(namingPlan([ide("p1"), ide("p2")], ["p1", "p2"]), { rename: [], decided: ["p1", "p2"], changed: false });
});

test("namingPlan: 空字串與 undefined 當成沒有名字", () => {
  assert.deepEqual(namingPlan([ide("p1", ""), { pane: "p2", mod: "ide" }], []).rename, ["p1", "p2"]);
});

test("namingPlan: 只看 ide 窗格", () => {
  const panes = [{ pane: "t1", terminal: "t1", name: null }, { pane: "m1", mod: "files", name: null }, ide("p1")];
  assert.deepEqual(namingPlan(panes, []), { rename: ["p1"], decided: ["p1"], changed: true });
});

test("namingPlan: 關掉的窗格從 decided 去掉", () => {
  assert.deepEqual(namingPlan([ide("p2", "aidea")], ["p1", "p2"]), { rename: [], decided: ["p2"], changed: true });
});

test("namingPlan: 沒有任何 ide 窗格、紀錄也是空的時不算改變", () => {
  assert.deepEqual(namingPlan([], []), { rename: [], decided: [], changed: false });
});

test("namingPlan: 參數缺漏時當成空的", () => {
  assert.deepEqual(namingPlan(undefined, undefined), { rename: [], decided: [], changed: false });
  assert.deepEqual(namingPlan([ide("p1")], null), { rename: ["p1"], decided: ["p1"], changed: true });
});
