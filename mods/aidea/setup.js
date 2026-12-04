// Where the button and the docked panel go in someone's layout. Free of Herdr imports so it runs under `node --test`.

// Herdr refuses structural edits to its own layouts, and trying one makes it post an error toast, so these are
// told apart by name before anything is written. A layout() tree carries no marker for them.
export const SHIPPED = ["main", "terminals", "win98"];

// Keep these three in step with the nodes shown in RECIPE.md.
const button = () => ({ id: "aidea-toggle", type: "block", size: { px: 84 }, content: { mod: "aidea", props: { role: "toggle" } } });
const panel = () => ({
  id: "aidea-panel", type: "column", hidden: true, size: { px: 620 }, min: 380, max: 1400,
  children: [{ id: "aidea", type: "block", content: { mod: "aidea", props: { role: "dock" } } }],
});
const gitPanel = () => ({
  id: "aidea-git-panel", type: "column", hidden: true, size: { px: 320 }, min: 160, max: 900,
  children: [{ id: "aidea-git", type: "block", content: { mod: "aidea", props: { role: "git" } } }],
});

const isNode = (n) => !!n && typeof n === "object";
const kids = (n) => (Array.isArray(n.children) ? n.children.filter(isNode) : []);

function locate(node, test, parent = null) {
  if (test(node)) return { node, parent };
  for (const child of kids(node)) {
    const hit = locate(child, test, node);
    if (hit) return hit;
  }
  return null;
}

function pathTo(node, test, trail = []) {
  const here = [...trail, node];
  if (test(node)) return here;
  for (const child of kids(node)) {
    const hit = pathTo(child, test, here);
    if (hit) return hit;
  }
  return null;
}

// The git panel goes right under whichever child of the nearest column above the work block holds that block.
function belowWork(tree) {
  const path = pathTo(tree, (n) => n.content?.tab === "active");
  if (!path) return null;
  for (let i = path.length - 2; i >= 0; i--) {
    if (path[i].type === "column") return { column: path[i], holder: path[i + 1] };
  }
  return null;
}

function allIds(node, into = new Set()) {
  if (typeof node.id === "string") into.add(node.id);
  for (const child of kids(node)) allIds(child, into);
  return into;
}

const has = (tree, id) => isNode(tree) && !!locate(tree, (n) => n.id === id);
const linked = (tree) => isNode(tree) && Array.isArray(tree.link_handlers) && tree.link_handlers.includes("aidea");

// A stack names its shown child by id and the root holds the window's own fields, so neither can be wrapped.
const placeable = (spot) => !!spot?.parent && (spot.parent.type === "row" || spot.parent.type === "column");

function freshId(base, taken) {
  let id = base;
  for (let n = 2; taken.has(id); n++) id = `${base}-${n}`;
  taken.add(id);
  return id;
}

function putBeside(spot, added, wrapper, taken) {
  const { node, parent } = spot;
  const at = parent.children.indexOf(node);
  if (parent.type === "row") {
    parent.children.splice(at + 1, 0, added);
    return;
  }
  const row = { id: freshId(wrapper.id, taken), type: "row" };
  if (wrapper.fixed) row.resizable = false;
  if (parent.gap !== undefined) row.gap = parent.gap;
  for (const key of ["size", "min", "max"]) {
    if (node[key] === undefined) continue;
    row[key] = node[key];
    delete node[key];
  }
  row.children = [node, added];
  parent.children[at] = row;
}

export function planSetup(input) {
  const none = { button: false, panel: false, git: false, links: false };
  if (!isNode(input)) return { tree: input, added: none, missing: { button: false, panel: true, git: true }, changed: false, complete: false };
  const tree = JSON.parse(JSON.stringify(input));
  const hasButton = has(tree, "aidea-toggle"), hasPanel = has(tree, "aidea-panel"), hasGit = has(tree, "aidea-git-panel"), hasLinks = linked(tree);
  const tabs = locate(tree, (n) => n.id === "tabs");
  const work = locate(tree, (n) => n.content?.tab === "active");
  // Wrapping the work block in a row for the right panel adds no column, so this can be decided before anything moves.
  const missing = { button: !hasButton && !placeable(tabs), panel: !hasPanel && !placeable(work), git: !hasGit && !belowWork(tree) };
  // Without a panel the button and the link registration would lead nowhere.
  const added = missing.panel ? none : { button: !hasButton && !missing.button, panel: !hasPanel, git: !hasGit && !missing.git, links: !hasLinks };
  const taken = allIds(tree);
  if (added.button) putBeside(tabs, button(), { id: "aidea-tabs-row", fixed: true }, taken);
  if (added.panel) putBeside(work, panel(), { id: "aidea-work" }, taken);
  if (added.git) {
    const { column, holder } = belowWork(tree);
    column.children.splice(column.children.indexOf(holder) + 1, 0, gitPanel());
  }
  if (added.links) tree.link_handlers = [...(Array.isArray(tree.link_handlers) ? tree.link_handlers : []), "aidea"];
  return {
    tree,
    added,
    missing,
    changed: added.button || added.panel || added.git || added.links,
    complete: has(tree, "aidea-toggle") && has(tree, "aidea-panel") && has(tree, "aidea-git-panel") && linked(tree),
  };
}

// Re-planning cannot confirm a write: "nothing to add" is also what a layout with no place for the panel returns.
export function landed(tree, added) {
  if (!isNode(tree)) return false;
  return (!added.button || has(tree, "aidea-toggle")) && (!added.panel || has(tree, "aidea-panel")) && (!added.git || has(tree, "aidea-git-panel")) && (!added.links || linked(tree));
}

export function pickCloneName(name, existing) {
  return freshId(`${name}-aidea`, new Set(existing ?? []));
}
