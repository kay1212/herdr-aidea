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
    isRoot ? [] : ["rename"],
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

export function lockedBy(path, lock) {
  if (!lock) return false;
  return lock.paths.some((p) => path === p || path.startsWith(`${p}/`));
}
