// Decisions for the docked panel, kept free of Herdr imports so they can run under `node --test`.

export const PANEL_ID = "aidea-panel";
export const MAX_WORKSPACES = 8;
export const REQUEST_TTL = 20000;

export function findNode(tree, id) {
  if (!tree || typeof tree !== "object") return null;
  if (tree.id === id) return tree;
  for (const child of tree.children ?? []) {
    const hit = findNode(child, id);
    if (hit) return hit;
  }
  return null;
}

export function panelState(tree, id = PANEL_ID) {
  const node = findNode(tree, id);
  if (!node) return "missing";
  return node.hidden ? "hidden" : "shown";
}

// Herdr's two tab bars draw their own buttons differently: sheet-tabs centres them in the bottom 35 px of a
// taller bar and has no bottom line. The button copies the bar it sits beside, so the row lines up.
export function buttonLook(tree) {
  return findNode(tree, "tabs")?.content?.mod === "sheet-tabs"
    ? { strip: 35, h: 28, px: 9, gap: 6, rounded: 7, text: 12.5, icon: 14 }
    : { strip: 0, h: 26, px: 8, gap: 5, rounded: 6, text: 12, icon: 16 };
}

// A mod pane reports no folder, so focus landing on one must not drag the panel to the space's
// folder, which is often a different project from the terminal the person was just in.
export function nextContext(prev, focus, activeSpace) {
  const space = focus?.space ?? activeSpace?.id ?? null;
  let dir;
  if (focus?.cwd) dir = focus.cwd;
  else if (!prev || prev.space !== space) dir = activeSpace?.folder || null;
  else dir = prev.dir;
  if (prev && prev.space === space && prev.dir === dir) return prev;
  return { space, dir };
}

export function touch(order, root) {
  return [...order.filter((r) => r !== root), root];
}

// `order` runs from least to most recently used; its last entry is the workspace on screen.
export function pickEviction(order, dirtyRoots, max = MAX_WORKSPACES) {
  if (order.length <= max) return null;
  return order.slice(0, -1).find((root) => !dirtyRoots.has(root)) ?? null;
}

export function requestFor(req, { role, root, seen, now }) {
  if (!req || req.n === seen || now - req.at >= REQUEST_TTL) return false;
  const target = req.target ?? "pane";
  if (role === "dock") return target === "dock";
  return target === "pane" && req.root === root;
}

const firstDir = (...dirs) => dirs.find((d) => typeof d === "string" && d !== "") ?? null;

// The panel stays on the project the request came from; the file's own project is only a last resort,
// so a file outside the project opens as a tab without moving the tree.
export function requestDir(req, currentRoot) {
  return firstDir(req?.from, currentRoot, req?.root);
}

// Recorded before the panel switches, so follow() finds nothing changed and leaves it where the request put it.
export function contextAfterRequest(focus, activeSpace, dir) {
  return { space: focus?.space ?? activeSpace?.id ?? null, dir: firstDir(focus?.cwd, dir, activeSpace?.folder) };
}

export function crumbParts(root, path) {
  const base = root && root.length > 1 ? root.replace(/\/+$/, "") : root;
  if (base && path.startsWith(`${base}/`)) return path.slice(base.length + 1).split("/");
  const [, first, ...rest] = path.split("/");
  return [`/${first}`, ...rest];
}
