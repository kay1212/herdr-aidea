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
  const offset = clickedEnd(up, before);
  return offset === null ? null : { action: "usages", offset };
}

// Shift-click stretches the selection from the old cursor to the pointer; the end that was not there before is the click.
export function clickedEnd(sel, before) {
  if (sel.start === sel.end) return sel.start;
  if (!before) return null;
  const known = (offset) => offset === before.start || offset === before.end;
  if (known(sel.start) === known(sel.end)) return null;
  return known(sel.start) ? sel.end : sel.start;
}

// Where to put the caret the moment a shift-cmd press lands, so the stretched selection does not stay
// on screen for as long as the button is held. Null when there is nothing to collapse or the end is unknown.
export function pressCollapse({ mods, clicks, before, down } = {}) {
  if (!mods || !down) return null;
  if (!mods.platform || !mods.shift || mods.alt || mods.control || clicks !== 1) return null;
  if (down.start === down.end) return null;
  return clickedEnd(down, before);
}

// A click on a line number parks the cursor at the very start of that line, where it touches the line's first word.
// The editor gives no way to tell that from a click on the word's first half-letter, so both are let go.
export function atLineStart(text, offset) {
  return offset === 0 || text[offset - 1] === "\n";
}
