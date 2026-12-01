export const DRAG_PX = 4;

const same = (a, b) => a.start === b.start && a.end === b.end;

// The editor reports where the cursor ended up, never where the pointer was, so every rule here works from selections.
export function clickTarget({ mods, clicks, moved, before, down, up } = {}) {
  if (!mods || !down || !up) return null;
  if (!mods.platform || mods.alt || mods.control) return null;
  // The second press of a double-click lands on whatever the first one jumped to; acting on it would chain a second jump.
  if (clicks !== 1) return null;
  // A selection compare alone misses drags that never move the cursor: a scrollbar, the blank past a line's end.
  if (!(typeof moved === "number" && moved <= DRAG_PX)) return null;
  if (!same(down, up)) return null;
  if (!mods.shift) return up.start === up.end ? { action: "definition", offset: up.start } : null;
  if (up.start === up.end) return { action: "usages", offset: up.start };
  if (!before) return null;
  // Shift-click stretches the selection from the old cursor to the pointer; the end that was not there before is the click.
  const known = (offset) => offset === before.start || offset === before.end;
  if (known(up.start) === known(up.end)) return null;
  return { action: "usages", offset: known(up.start) ? up.end : up.start };
}
