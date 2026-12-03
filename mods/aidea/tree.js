const MENU_WIDTH = 200;
const ITEM_HEIGHT = 24;
const SEPARATOR_HEIGHT = 9;
const MENU_PADDING = 8;

const LABELS = {
  newFile: "New File…",
  newDir: "New Directory…",
  cut: "Cut",
  copy: "Copy",
  copyPath: "Copy Path",
  copyRelPath: "Copy Relative Path",
  paste: "Paste",
  usages: "Find Usages",
  findInFiles: "Find in Files…",
  rename: "Rename…",
  delete: "Delete…",
};

const lastSegment = (path) => path.slice(path.lastIndexOf("/") + 1);

export function usageName(name) {
  const base = name.split(".")[0];
  return /^[A-Za-z_][A-Za-z0-9_]*$/.test(base) ? base : null;
}

export function menuItems(target, clip) {
  const isRoot = target.path === "";
  const groups = [
    ["newFile", "newDir"],
    [
      ...(isRoot ? [] : ["cut", "copy"]),
      "copyPath",
      "copyRelPath",
      ...(clip ? ["paste"] : []),
    ],
    [
      ...(!target.dir && usageName(lastSegment(target.path)) !== null ? ["usages"] : []),
      "findInFiles",
    ],
    isRoot ? [] : ["rename", "delete"],
  ].filter((group) => group.length > 0);

  const items = [];
  for (const group of groups) {
    if (items.length > 0) items.push({ separator: true });
    for (const id of group) items.push({ id, label: LABELS[id] });
  }
  return items;
}

export function menuSize(items) {
  const separators = items.filter((i) => i.separator).length;
  const rows = items.length - separators;
  return {
    width: MENU_WIDTH,
    height: MENU_PADDING + rows * ITEM_HEIGHT + separators * SEPARATOR_HEIGHT,
  };
}

export function menuPosition(point, size, bounds) {
  const height = Math.min(size.height, bounds.height);
  const flippedY = point.y + height > bounds.height ? point.y - height : point.y;
  const flippedX = point.x + size.width > bounds.width ? point.x - size.width : point.x;
  return {
    x: Math.max(0, Math.min(flippedX, bounds.width - size.width)),
    y: Math.max(0, Math.min(flippedY, bounds.height - height)),
    height,
  };
}

export function copyPaths(root, target) {
  if (target.path === "") return { absolute: root, relative: "." };
  return { absolute: `${root}/${target.path}`, relative: target.path };
}

export function containerOf(target) {
  if (target.dir) return target.path;
  const i = target.path.lastIndexOf("/");
  return i < 0 ? "" : target.path.slice(0, i);
}

export function joinPath(dir, name) {
  return dir === "" ? name : `${dir}/${name}`;
}

export function checkName(name) {
  if (name === "") return "Name can't be empty";
  if (name === "." || name === "..") return "Name can't be . or ..";
  if (name.includes("/")) return "Name can't contain /";
  if (/[\x00-\x1f\x7f]/.test(name)) return "Name can't contain control characters";
  if (name !== name.trim()) return "Name can't start or end with a space";
  return null;
}

export function renameSelection(name, dir) {
  const dot = name.lastIndexOf(".");
  // A leading dot is part of a dotfile name, not an extension separator.
  return { start: 0, end: dir || dot <= 0 ? name.length : dot };
}

export function pasteDestination(clip, target) {
  const destDir = containerOf(target);
  if (clip.dir && (destDir === clip.path || destDir.startsWith(`${clip.path}/`))) {
    return { error: "Can't paste a folder into itself" };
  }
  const to = joinPath(destDir, lastSegment(clip.path));
  if (clip.cut && to === clip.path) return { same: true };
  return { from: clip.path, to };
}

export function rewritePath(path, from, to) {
  if (from === "") return path;
  if (path === from) return to;
  if (path.startsWith(`${from}/`)) return to + path.slice(from.length);
  return path;
}

export function rewriteAll(paths, from, to) {
  return Array.from(paths, (path) => rewritePath(path, from, to));
}

const isSameOrUnder = (path, base) => path === base || path.startsWith(`${base}/`);

export function lockedBy(path, lock) {
  if (!lock) return false;
  return lock.paths.some((p) => isSameOrUnder(path, p));
}

export function removedBy(path, gone) {
  return gone !== "" && isSameOrUnder(path, gone);
}

export function deleteBlocker(tabs, path) {
  const affected = tabs.filter((tab) => removedBy(tab.path, path));
  const dirty = affected.find((tab) => tab.dirty);
  if (dirty) return `Can't delete: ${lastSegment(dirty.path)} has unsaved changes`;
  if (affected.some((tab) => tab.saving)) return "Try again: a file is still being saved";
  return null;
}

export const CONFIRM_TTL = 20000;

export function answersDelete(pending, answer, now) {
  if (!pending || typeof pending !== "object" || !answer || typeof answer !== "object") return false;
  if (typeof pending.token !== "string" || pending.token === "") return false;
  if (answer.token !== pending.token || typeof answer.at !== "number") return false;
  return now - answer.at < CONFIRM_TTL;
}

export function afterRemoval(tabs, active, gone) {
  const keep = [];
  tabs.forEach((tab, i) => {
    if (!removedBy(tab.path, gone) || tab.dirty) keep.push(i);
  });
  if (keep.length === 0) return { keep, active: -1 };
  const exact = keep.indexOf(active);
  if (exact >= 0) return { keep, active: exact };
  const before = keep.filter((i) => i < active).length;
  return { keep, active: before > 0 ? before - 1 : 0 };
}
