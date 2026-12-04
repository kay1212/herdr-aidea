import { div } from "gpui-kit";
import { v_flex, h_flex } from "gpui-base";
import { exec, settings, openOverlay, shared } from "herdr";
import * as L from "./lib.js";
import {
  usageName, menuItems, menuSize, menuPosition, copyPaths, containerOf, joinPath, checkName, renameSelection,
  pasteDestination, rewritePath, rewriteAll, removedBy, deleteBlocker, afterRemoval, answersDelete,
} from "./tree.js";
import { makeDir, makeFile, movePath, copyPath, trashPath } from "./fsops.js";

const parentOf = (path) => containerOf({ path, dir: false });
const folderLabel = (dir) => (dir === "" ? "." : dir);

export function openTreeMenu(view, event) {
  const target = view.menuTarget;
  view.menuTarget = null;
  if (!target || !view.ws.root || !event.local_position) return;
  const zoom = settings().zoom ?? 1;
  view.menu = { target, x: event.local_position.x / zoom, y: event.local_position.y / zoom };
  view.handle.focus();
}

export function closeTreeMenu(view) {
  if (!view.menu) return false;
  view.menu = null;
  return true;
}

export function renderTreeMenu(view, t) {
  if (!view.menu) return null;
  const { target, x, y } = view.menu;
  const items = menuItems(target, view.ws.clip);
  const content = menuSize(items);
  const size = { width: content.width + 2, height: content.height + 2 };
  const pos = menuPosition({ x, y }, size, view.rootSize ?? size);
  const stop = (_e, cx) => cx.stop_propagation();

  // The host wraps an overflow_*_scrollbar element in an in-flow container, which drops
  // absolute positioning, so the scrolling element must be nested inside the positioned one.
  return div().id("aidea-tree-menu").absolute().left(pos.x).top(pos.y).w(size.width).h(pos.height)
    .rounded(6).border_1().border_color(t.border).bg(t.popover).overflow_hidden()
    .on_mouse_down("left", stop)
    .on_mouse_down("right", stop)
    .on_mouse_down_out((_e, cx) => { closeTreeMenu(view); cx.notify(); })
    .child(v_flex().id("aidea-tree-menu-list").size_full().py(4).overflow_y_scrollbar().text_size(12)
    .children(items.map((item, i) => {
      if (item.separator) return div().id(`aidea-tm-sep-${i}`).h(1).my(4).flex_none().bg(t.border);
      return h_flex().id(`aidea-tm-${item.id}`).h(24).px(12).items_center().flex_none()
        .hover((s) => s.bg(t.hover))
        .on_click((_e, cx) => {
          closeTreeMenu(view);
          act(view, item.id, target, cx);
          cx.notify();
        })
        .child(item.label);
    })));
}

function act(view, id, target, cx) {
  const ws = view.ws;
  const name = L.basename(target.path);
  switch (id) {
    case "copyPath":
    case "copyRelPath": {
      const paths = copyPaths(ws.root, target);
      cx.write_to_clipboard(id === "copyPath" ? paths.absolute : paths.relative);
      view.say("Copied path");
      return;
    }
    case "usages":
      view.usagesOf(usageName(name), cx);
      return;
    case "findInFiles":
      view.openSearch("text", "", containerOf(target) || undefined);
      return;
    case "cut":
    case "copy":
      ws.clip = { path: target.path, dir: target.dir, cut: id === "cut" };
      return;
    case "newFile":
    case "newDir":
    case "rename": {
      const folder = folderLabel(containerOf(target));
      const title = id === "newFile" ? `New file in ${folder}` : id === "newDir" ? `New directory in ${folder}` : `Rename ${name}`;
      view.setBar({ mode: "name", action: id, target, title });
      const input = view.inputs.name;
      if (id === "rename") {
        input.set_value(name);
        input.set_selected_range(renameSelection(name, target.dir));
      } else {
        input.set_value("");
      }
      input.focus();
      return;
    }
    case "delete": {
      const token = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
      view.pendingDelete = { token, ws, target };
      openOverlay({
        mod: "aidea", kind: "dialog", frame: "none", width: 420, height: 170,
        props: {
          view: "confirm", token, yes: "Delete",
          title: target.dir ? `Delete folder ${name} and everything in it?` : `Delete ${name}?`,
          detail: `${target.path} will be moved to the Trash.`,
        },
      });
      return;
    }
    case "paste": {
      if (!ws.clip) return;
      const clip = ws.clip;
      const dest = pasteDestination(clip, target);
      if (dest.same) return;
      if (dest.error) { view.say(dest.error); return; }
      cx.spawn(async (cx) => {
        await perform(view, cx, { kind: clip.cut ? "move" : "copy", from: dest.from, to: dest.to, cutClip: clip.cut });
      });
    }
  }
}

export function submitName(view, cx) {
  const ws = view.ws;
  const bar = ws.bar;
  if (!bar || bar.mode !== "name") return;
  const name = view.inputs.name.value();
  const { action, target } = bar;
  if (action === "rename" && name === L.basename(target.path)) { view.closeBar(); return; }
  const problem = checkName(name);
  if (problem) { view.say(problem); return; }

  const plan = action === "rename"
    ? { kind: "move", from: target.path, to: joinPath(parentOf(target.path), name) }
    : { kind: action, to: joinPath(containerOf(target), name) };
  cx.spawn(async (cx) => {
    const done = await perform(view, cx, plan);
    if (!done || ws.bar !== bar) return;
    if (view.ws === ws) view.closeBar();
    else ws.bar = null;
  });
}

const isDirty = (tab) => Boolean(tab.state) && (tab.dirty || tab.state.value() !== tab.disk);
// A diff tab has no path; an empty one is never under a moved or deleted path, so such a tab stays as it is.
const pathOf = (tab) => tab.path ?? "";

export function takeConfirm(view, cx) {
  const pending = view.pendingDelete;
  if (!answersDelete(pending, shared("aidea.confirm"), Date.now())) return;
  view.pendingDelete = null;
  cx.spawn(async (cx) => {
    await cx.sleep(1);
    await runDelete(view, cx, pending);
    cx.notify();
  });
}

async function runDelete(view, cx, pending) {
  const ws = view.ws;
  if (ws !== pending.ws) return;
  const blocker = deleteBlocker(
    ws.tabs.map((tab) => ({ path: pathOf(tab), dirty: isDirty(tab), saving: Boolean(tab.saving) })),
    `${ws.root}/${pending.target.path}`,
  );
  if (blocker) { view.say(blocker); return; }
  await perform(view, cx, { kind: "trash", from: pending.target.path });
}

async function perform(view, cx, plan) {
  const ws = view.ws;
  const root = ws.root;
  if (plan.kind === "trash" && !plan.from) return false;
  if (view.fsBusy) { view.say("A file operation is still running"); return false; }

  const abs = (rel) => (rel === undefined ? undefined : `${root}/${rel}`);
  const absFrom = abs(plan.from);
  const absTo = abs(plan.to);
  if (plan.kind === "move" && ws.tabs.some((tab) => tab.saving && rewritePath(tab.path, absFrom, absTo) !== tab.path)) {
    view.say("Try again: a file is still being saved");
    return false;
  }

  view.fsBusy = { paths: [absFrom, absTo].filter(Boolean) };
  const reload = async () => {
    const dirs = new Set();
    if (plan.to !== undefined) dirs.add(parentOf(plan.to));
    if (plan.from !== undefined) dirs.add(parentOf(plan.from));
    for (const dir of dirs) {
      ws.tree.loading.delete(dir);
      await view.loadDir(dir, cx, ws);
    }
  };
  try {
    const result = await runPlan(plan, absFrom, absTo);
    if (!result.ok) {
      view.say(failureText(result, plan));
      await reload();
      return false;
    }
    if (plan.kind === "move") {
      applyMove(view, root, plan.from, plan.to);
      if (plan.cutClip) ws.clip = null;
    }
    if (plan.kind === "trash") applyRemoval(view, root, plan.from);
    L.forgetFiles(root);
    if (plan.to !== undefined) {
      const destDir = parentOf(plan.to);
      if (destDir !== "") ws.tree.expanded.add(destDir);
    }
    await reload();
    if (plan.kind === "newFile" && view.ws === ws) view.open(plan.to, null, null, cx);
    view.persist(ws);
    if (plan.kind === "trash") view.say(`Moved ${L.basename(plan.from)} to the Trash`);
    return true;
  } finally {
    view.fsBusy = null;
    cx.notify();
  }
}

function runPlan(plan, absFrom, absTo) {
  switch (plan.kind) {
    case "newFile": return makeFile(exec, absTo);
    case "newDir": return makeDir(exec, absTo);
    case "move": return movePath(exec, absFrom, absTo);
    case "trash": return trashPath(exec, absFrom);
    default: return copyPath(exec, absFrom, absTo);
  }
}

function failureText(result, plan) {
  switch (result.code) {
    case "exists": return `Already exists: ${L.basename(plan.to)}`;
    case "missing": return `No longer exists: ${L.basename(plan.from ?? plan.to)}`;
    case "xdev": return "Can't move to another volume";
    default: return `Failed: ${result.message}`;
  }
}

export function applyMove(view, root, from, to) {
  const absFrom = `${root}/${from}`;
  const absTo = `${root}/${to}`;
  const targets = [...view.workspaces.values()].filter((ws) => ws.root === root);
  if (view.ws.root === root && !targets.includes(view.ws)) targets.push(view.ws);

  const rewriteHistory = (entries) => entries.map((e) => ({ ...e, path: rewritePath(e.path, absFrom, absTo) }));
  for (const ws of targets) {
    for (const tab of ws.tabs) {
      if (!tab.path) continue;
      const next = rewritePath(tab.path, absFrom, absTo);
      if (next === tab.path) continue;
      tab.path = next;
      tab.missing = false;
      tab.outline = null;
    }
    ws.back = rewriteHistory(ws.back);
    ws.forward = rewriteHistory(ws.forward);
    ws.tree.expanded = new Set(rewriteAll(ws.tree.expanded, from, to));
    ws.tree.entries = new Map([...ws.tree.entries].map(([key, value]) => [rewritePath(key, from, to), value]));
    if (ws.clip) ws.clip = { ...ws.clip, path: rewritePath(ws.clip.path, from, to) };
  }
}

function applyRemoval(view, root, from) {
  const gone = `${root}/${from}`;
  const targets = [...view.workspaces.values()].filter((ws) => ws.root === root);
  if (view.ws.root === root && !targets.includes(view.ws)) targets.push(view.ws);

  const survives = (entry) => !removedBy(entry.path, gone);
  const dropKeys = (keys) => [...keys].filter((key) => !removedBy(key, from));
  for (const ws of targets) {
    const before = ws.tabs[ws.active] ?? null;
    const plan = afterRemoval(ws.tabs.map((tab) => ({ path: pathOf(tab), dirty: isDirty(tab) })), ws.active, gone);
    const kept = new Set(plan.keep);
    ws.tabs.forEach((tab, i) => {
      if (!kept.has(i)) tab.state?.release();
      else if (removedBy(pathOf(tab), gone)) tab.missing = true;
    });
    ws.tabs = plan.keep.map((i) => ws.tabs[i]);
    ws.active = plan.active;
    if ((ws.tabs[ws.active] ?? null) !== before) ws.cursor = null;
    ws.back = ws.back.filter(survives);
    ws.forward = ws.forward.filter(survives);
    ws.tree.expanded = new Set(dropKeys(ws.tree.expanded));
    ws.tree.entries = new Map([...ws.tree.entries].filter(([key]) => !removedBy(key, from)));
    if (ws.clip && removedBy(ws.clip.path, from)) ws.clip = null;
  }
}
