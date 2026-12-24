import { test } from "node:test";
import assert from "node:assert/strict";
import {
  PANEL_ID, MAX_WORKSPACES, REQUEST_TTL, findNode, panelState, nextContext, touch, pickEviction, requestFor,
  requestDir, contextAfterRequest, crumbParts, buttonLook,
} from "../mods/aidea/dock.js";

const tree = {
  id: "root", children: [
    { id: "tabs-row", children: [{ id: "tabs" }, { id: "aidea-toggle" }] },
    { id: "work-body", children: [{ id: "main" }, { id: PANEL_ID, hidden: true, children: [{ id: "aidea" }] }] },
  ],
};

test("findNode finds a nested node by id", () => {
  assert.equal(findNode(tree, "aidea").id, "aidea");
});

test("findNode returns null for a missing id or a non-tree", () => {
  assert.equal(findNode(tree, "nope"), null);
  assert.equal(findNode(null, "aidea"), null);
  assert.equal(findNode("text", "aidea"), null);
});

test("buttonLook copies the tab bar the button sits beside", () => {
  const withBar = (mod) => ({ id: "root", children: [{ id: "tabs-row", children: [{ id: "tabs", content: { mod } }, { id: "aidea-toggle" }] }] });
  assert.equal(buttonLook(withBar("sheet-tabs")).strip, 35);
  assert.equal(buttonLook(withBar("sheet-tabs")).h, 28);
  assert.equal(buttonLook(withBar("tabs")).strip, 0);
  assert.equal(buttonLook(withBar("tabs")).h, 26);
  assert.equal(buttonLook({ id: "root" }).strip, 0);
  assert.equal(buttonLook(null).strip, 0);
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

test("requestDir prefers the source, then the panel's project, then the file's project", () => {
  assert.equal(requestDir({ from: "/p/b", root: "/p/c" }, "/p/a"), "/p/b");
  assert.equal(requestDir({ root: "/p/c" }, "/p/a"), "/p/a");
  assert.equal(requestDir({ from: "", root: "/p/c" }, null), "/p/c");
  assert.equal(requestDir({}, null), null);
});

test("contextAfterRequest uses the focused terminal, then the request, then the space", () => {
  const space = { id: "s1", folder: "/p/space" };
  assert.deepEqual(contextAfterRequest({ space: "s1", cwd: "/p/b" }, space, "/p/a"), { space: "s1", dir: "/p/b" });
  assert.deepEqual(contextAfterRequest({ space: "s1", cwd: null }, space, "/p/a"), { space: "s1", dir: "/p/a" });
  assert.deepEqual(contextAfterRequest(null, { id: "s2", folder: "/p/space" }, null), { space: "s2", dir: "/p/space" });
  assert.deepEqual(contextAfterRequest(null, null, null), { space: null, dir: null });
});

test("follow() sees no change right after a request", () => {
  const space = { id: "s1", folder: "/p/space" };
  for (const focus of [{ space: "s1", cwd: "/p/b" }, { space: "s1", cwd: null }]) {
    const c = contextAfterRequest(focus, space, "/p/a");
    assert.equal(nextContext(c, focus, space), c);
  }
});

test("crumbParts splits inside the project and keeps a leading slash outside it", () => {
  assert.deepEqual(crumbParts("/p/a", "/p/a/src/x.js"), ["src", "x.js"]);
  assert.deepEqual(crumbParts("/p/a/", "/p/a/src/x.js"), ["src", "x.js"]);
  assert.deepEqual(crumbParts("/p/a", "/tmp/review.md"), ["/tmp", "review.md"]);
  assert.deepEqual(crumbParts(null, "/tmp/review.md"), ["/tmp", "review.md"]);
  assert.deepEqual(crumbParts("/p/a", "/review.md"), ["/review.md"]);
  assert.deepEqual(crumbParts("/p/src", "/p/src2/x.js"), ["/p", "src2", "x.js"]);
  assert.deepEqual(crumbParts("/", "/tmp/x"), ["/tmp", "x"]);
});
