// Decisions for the docked panel, kept free of Herdr imports so they can run under `node --test`.

export const PANEL_ID = "ide-panel";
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

export const PANE_NAME = "aidea";

// Which editor panes still need their header name. Each pane is judged once, on first sight, and remembered
// in `decided` whatever the verdict, so a name the person later changes or clears is never put back.
export function namingPlan(panes, decided) {
  const seen = decided ?? [];
  const live = (panes ?? []).filter((p) => p.mod === "ide");
  const next = live.map((p) => p.pane);
  return {
    rename: live.filter((p) => !seen.includes(p.pane) && !p.name).map((p) => p.pane),
    decided: next,
    changed: next.length !== seen.length || next.some((id, i) => id !== seen[i]),
  };
}
