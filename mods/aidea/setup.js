// Where the button and the docked panel go in someone's layout. Free of Herdr imports so it runs under `node --test`.

// Herdr refuses structural edits to its own layouts, and trying one makes it post an error toast, so these are
// told apart by name before anything is written. A layout() tree carries no marker for them.
export const SHIPPED = ["main", "terminals", "win98"];

// Keep these four in step with the nodes shown in RECIPE.md.
const button = () => ({ id: "aidea-toggle", type: "block", size: { px: 84 }, content: { mod: "aidea", props: { role: "toggle" } } });
const gitButton = () => ({ id: "agita-toggle", type: "block", size: { px: 84 }, content: { mod: "aidea", props: { role: "git-toggle" } } });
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

// The git panel's top edge can only be dragged when the column holding it allows resizing, and Herdr gives
// `resizable: false` columns no draggable edges at all. A fresh column around the work block and the panel has its own edges.
function wrapWithGit(column, holder, git, taken) {
  const at = column.children.indexOf(holder);
  const box = { id: freshId("aidea-git-split", taken), type: "column" };
  if (column.gap !== undefined) box.gap = column.gap;
  for (const key of ["size", "min", "max"]) {
    if (holder[key] === undefined) continue;
    box[key] = holder[key];
    delete holder[key];
  }
  box.children = [holder, git];
  column.children[at] = box;
}

const draggable = (column) => !!column && column.type === "column" && column.resizable !== false;

// Only the spot the command itself used to put the panel in counts; a panel the person moved is left alone.
function misplacedGit(tree) {
  const spot = belowWork(tree);
  const git = locate(tree, (n) => n.id === "aidea-git-panel");
  if (!spot || !git || git.parent !== spot.column || spot.column.resizable !== false) return null;
  const at = spot.column.children.indexOf(git.node);
  return at > 0 && spot.column.children[at - 1] === spot.holder ? { ...spot, git: git.node } : null;
}

export function planSetup(input) {
  const none = { button: false, gitButton: false, panel: false, git: false, gitSplit: false, links: false };
  if (!isNode(input)) return { tree: input, added: none, missing: { button: false, gitButton: false, panel: true, git: true }, changed: false, complete: false };
  const tree = JSON.parse(JSON.stringify(input));
  const hasButton = has(tree, "aidea-toggle"), hasPanel = has(tree, "aidea-panel"), hasGit = has(tree, "aidea-git-panel"), hasGitButton = has(tree, "agita-toggle"), hasLinks = linked(tree);
  const tabs = locate(tree, (n) => n.id === "tabs");
  const work = locate(tree, (n) => n.content?.tab === "active");
  // Wrapping the work block in a row for the right panel adds no column, so this can be decided before anything moves.
  const missing = { button: !hasButton && !placeable(tabs), gitButton: false, panel: !hasPanel && !placeable(work), git: !hasGit && !belowWork(tree) };
  // Without a panel the button and the link registration would lead nowhere.
  // The git panel may be placed later in this same run, so a missing one only blocks its button when it cannot be placed either.
  const wantsGitButton = !hasGitButton && (hasGit || (!missing.panel && !missing.git));
  const roomForGitButton = hasButton ? placeable(locate(tree, (n) => n.id === "aidea-toggle")) : placeable(tabs);
  missing.gitButton = !missing.panel && wantsGitButton && !roomForGitButton;
  const added = missing.panel ? none : { button: !hasButton && !missing.button, gitButton: wantsGitButton && roomForGitButton, panel: !hasPanel, git: !hasGit && !missing.git, gitSplit: false, links: !hasLinks };
  const taken = allIds(tree);
  if (added.button) putBeside(tabs, button(), { id: "aidea-tabs-row", fixed: true }, taken);
  if (added.gitButton) {
    const anchor = locate(tree, (n) => n.id === "aidea-toggle") ?? locate(tree, (n) => n.id === "tabs");
    putBeside(anchor, gitButton(), { id: "aidea-tabs-row", fixed: true }, taken);
  }
  if (added.panel) putBeside(work, panel(), { id: "aidea-work" }, taken);
  // Located only now: the right panel may have wrapped the work block in a new row since the plan began.
  if (added.git) {
    const { column, holder } = belowWork(tree);
    if (column.resizable === false) {
      wrapWithGit(column, holder, gitPanel(), taken);
      added.gitSplit = true;
    } else {
      column.children.splice(column.children.indexOf(holder) + 1, 0, gitPanel());
    }
  } else if (hasGit && !missing.panel) {
    const stuck = misplacedGit(tree);
    if (stuck) {
      stuck.column.children.splice(stuck.column.children.indexOf(stuck.git), 1);
      wrapWithGit(stuck.column, stuck.holder, stuck.git, taken);
      added.gitSplit = true;
    }
  }
  if (added.links) tree.link_handlers = [...(Array.isArray(tree.link_handlers) ? tree.link_handlers : []), "aidea"];
  return {
    tree,
    added,
    missing,
    changed: added.button || added.gitButton || added.panel || added.git || added.gitSplit || added.links,
    complete: has(tree, "aidea-toggle") && has(tree, "agita-toggle") && has(tree, "aidea-panel") && has(tree, "aidea-git-panel") && linked(tree),
  };
}

// Re-planning cannot confirm a write: "nothing to add" is also what a layout with no place for the panel returns.
export function landed(tree, added) {
  if (!isNode(tree)) return false;
  return (!added.button || has(tree, "aidea-toggle")) && (!added.gitButton || has(tree, "agita-toggle")) && (!added.panel || has(tree, "aidea-panel")) && (!added.git || has(tree, "aidea-git-panel"))
    && (!added.gitSplit || draggable(locate(tree, (n) => n.id === "aidea-git-panel")?.parent)) && (!added.links || linked(tree));
}

export function pickCloneName(name, existing) {
  return freshId(`${name}-aidea`, new Set(existing ?? []));
}

export function depthOf(value) {
  if (value === null || typeof value !== "object") return 0;
  let deepest = 0;
  for (const child of Object.values(value)) deepest = Math.max(deepest, depthOf(child));
  return deepest + 1;
}

// Herdr refuses a mod command argument nested more than 16 levels; the CLI takes the same layout as a string.
export function setCommand(tree) {
  return ["do", "layout.set", JSON.stringify({ layout: tree })];
}

// herdr-app prints its reply pretty-printed over several lines, and a warning may come before it:
// the reply is the last block that parses, read from the last line opening an object.
function lastJson(stdout) {
  const lines = stdout.split("\n");
  for (let i = lines.length - 1; i >= 0; i--) {
    if (!lines[i].trimStart().startsWith("{")) continue;
    try {
      return JSON.parse(lines.slice(i).join("\n"));
    } catch {}
  }
  return undefined;
}

export function setFailure(result) {
  if (!result || typeof result !== "object") return "no result from herdr-app";
  const stdout = typeof result.stdout === "string" ? result.stdout.trim() : "";
  const stderr = typeof result.stderr === "string" ? result.stderr.trim() : "";
  const parsed = lastJson(stdout);
  if (parsed && typeof parsed === "object" && typeof parsed.error === "string") return parsed.error;
  if (result.code !== 0) return stderr || stdout || `herdr-app exited with code ${result.code}`;
  if (parsed && typeof parsed === "object" && parsed.ok === true) return null;
  if (parsed !== undefined) return `unexpected reply from herdr-app: ${stdout}`;
  return stdout || stderr || "no reply from herdr-app";
}
