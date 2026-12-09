// Three-way merge model for the merge window: blocks, per-block state, result assembly, rows, click zones, saved progress.
// Free of Herdr imports so it runs under `node --test`.

const DAY = 24 * 60 * 60 * 1000;
export const RECORD_DAYS = 30;
export const RECORD_MAX = 20;

export const splitLines = (text) => (text === "" ? [] : text.match(/[^\n]*\n|[^\n]+$/g));

// Both the start and the end are a position between lines; a zero length means "after line n", not "line n".
const range = (start, length) => {
  const s = length === 0 ? start : start - 1;
  return [s, s + length];
};

export const parseHunks = (stdout) => {
  const hunks = [];
  for (const line of stdout.split("\n")) {
    const m = /^@@ -(\d+)(?:,(\d+))? \+(\d+)(?:,(\d+))? @@/.exec(line);
    if (!m) continue;
    const [baseStart, baseEnd] = range(Number(m[1]), m[2] === undefined ? 1 : Number(m[2]));
    const [sideStart, sideEnd] = range(Number(m[3]), m[4] === undefined ? 1 : Number(m[4]));
    hunks.push({ baseStart, baseEnd, sideStart, sideEnd });
  }
  if (hunks.length === 0 && stdout.trim() !== "") return null;
  return hunks;
};

const delta = (h) => h.sideEnd - h.sideStart - (h.baseEnd - h.baseStart);

const sameLines = (a, b) => a.length === b.length && a.every((line, i) => line === b[i]);

export const mergeBlocks = (base, left, right, leftHunks, rightHunks) => {
  const items = [
    ...leftHunks.map((h) => ({ side: "left", h })),
    ...rightHunks.map((h) => ({ side: "right", h })),
  ].sort((a, b) => a.h.baseStart - b.h.baseStart || a.h.baseEnd - b.h.baseEnd);
  const groups = [];
  for (const item of items) {
    const last = groups[groups.length - 1];
    // Touching counts as overlapping: git calls a change on the line after another side's change a conflict.
    if (last && item.h.baseStart <= last.end) {
      last.items.push(item);
      last.end = Math.max(last.end, item.h.baseEnd);
    } else {
      groups.push({ start: item.h.baseStart, end: item.h.baseEnd, items: [item] });
    }
  }
  const blocks = [];
  let pos = 0;
  let dl = 0;
  let dr = 0;
  const same = (to) => {
    if (to > pos) blocks.push({ kind: "same", base: [pos, to], left: [pos + dl, to + dl], right: [pos + dr, to + dr] });
  };
  for (const g of groups) {
    same(g.start);
    const gl = g.items.filter((x) => x.side === "left").reduce((n, x) => n + delta(x.h), 0);
    const gr = g.items.filter((x) => x.side === "right").reduce((n, x) => n + delta(x.h), 0);
    const block = {
      kind: "conflict",
      base: [g.start, g.end],
      left: [g.start + dl, g.end + dl + gl],
      right: [g.start + dr, g.end + dr + gr],
    };
    const hasLeft = g.items.some((x) => x.side === "left");
    const hasRight = g.items.some((x) => x.side === "right");
    if (!hasRight) block.kind = "left";
    else if (!hasLeft) block.kind = "right";
    else if (sameLines(left.slice(...block.left), right.slice(...block.right))) block.kind = "both";
    blocks.push(block);
    dl += gl;
    dr += gr;
    pos = g.end;
  }
  same(base.length);
  return blocks;
};

const fresh = () => ({ left: "none", right: "none", order: [], edited: null });

export const initialStates = (blocks) => blocks.map((b) => (b.kind === "same" ? null : fresh()));

const replaceAt = (states, i, state) => states.map((s, j) => (j === i ? state : s));

const withSide = (s, side) => ({ ...s, [side]: "applied", order: [...s.order.filter((x) => x !== side), side] });

export const applySide = (states, i, side) => replaceAt(states, i, withSide(states[i], side));

export const ignoreSide = (states, i, side) => {
  const s = states[i];
  return replaceAt(states, i, { ...s, [side]: "ignored", order: s.order.filter((x) => x !== side) });
};

export const resetBlock = (states, i) => replaceAt(states, i, fresh());

export const setEdited = (states, i, text) => replaceAt(states, i, { ...states[i], edited: text });

export const handled = (block, state) => {
  if (block.kind === "same" || !state) return true;
  if (state.edited !== null) return true;
  if (block.kind === "left") return state.left !== "none";
  if (block.kind === "right") return state.right !== "none";
  if (block.kind === "both") return state.left !== "none" || state.right !== "none";
  return state.left !== "none" && state.right !== "none";
};

export const applyNonConflicting = (blocks, states, which) => {
  const sides = {
    left: { left: "left", both: "left" },
    right: { right: "right", both: "right" },
    all: { left: "left", right: "right", both: "left" },
  }[which];
  return states.map((s, i) => {
    const side = sides[blocks[i].kind];
    if (!side || !s || handled(blocks[i], s)) return s;
    return withSide(s, side);
  });
};

export const touched = (states, draft) =>
  Boolean(draft) || states.some((s) => s && (s.left !== "none" || s.right !== "none" || s.edited !== null));

export const counts = (blocks, states) => {
  let changes = 0;
  let conflicts = 0;
  blocks.forEach((b, i) => {
    if (b.kind === "same" || handled(b, states[i])) return;
    changes += 1;
    if (b.kind === "conflict") conflicts += 1;
  });
  return { changes, conflicts };
};

const slice = (lines, [s, e]) => lines.slice(s, e);

const resultLines = (block, state, lines) => {
  if (block.kind === "same" || !state) return slice(lines.base, block.base);
  if (state.edited !== null) return splitLines(state.edited);
  if (state.order.length === 0) return slice(lines.base, block.base);
  const order = block.kind === "both" ? state.order.slice(0, 1) : state.order;
  return order.flatMap((side) => slice(lines[side], block[side]));
};

export const eolOf = ({ base, left, right }) => {
  for (const line of [...left, ...base, ...right]) {
    if (line.endsWith("\r\n")) return "\r\n";
    if (line.endsWith("\n")) return "\n";
  }
  return "\n";
};

// Only the last line of the whole text may stay without an ending; elsewhere it would glue to the next piece.
const joinLines = (parts, eol) =>
  parts.map((line, i) => (i < parts.length - 1 && !line.endsWith("\n") ? line + eol : line)).join("");

export const blockResult = (block, state, lines) => joinLines(resultLines(block, state, lines), eolOf(lines));

export const resultText = (blocks, states, lines) =>
  joinLines(blocks.flatMap((b, i) => resultLines(b, states[i], lines)), eolOf(lines));

export const toEditor = (text) => text.replace(/\r\n/g, "\n");

export const fromEditor = (text, eol) => (eol === "\r\n" ? text.replace(/\r?\n/g, "\r\n") : text);

export const worktreeForm = (raw, filtered) => {
  if (sameLines(raw, filtered)) return "same";
  const crlf = raw.every((t) => !t.includes("\r")) && sameLines(raw.map((t) => t.replace(/\n/g, "\r\n")), filtered);
  return crlf ? "crlf" : "other";
};

export const toWorktree = (text, form) => (form === "crlf" ? text.replace(/\r?\n/g, "\r\n") : text);

export const utf8Bytes = (text) => {
  let bytes = 0;
  for (const ch of text) {
    const code = ch.codePointAt(0);
    bytes += code < 0x80 ? 1 : code < 0x800 ? 2 : code < 0x10000 ? 3 : 4;
  }
  return bytes;
};

const plain = (line) => line.replace(/\r?\n$/, "");

export const displayRows = (blocks, states, lines, { showBase }) => {
  const rows = [];
  let resultNo = 0;
  blocks.forEach((block, bi) => {
    const state = states[bi];
    const cols = {
      left: slice(lines.left, block.left),
      right: slice(lines.right, block.right),
      mid: showBase ? slice(lines.base, block.base) : resultLines(block, state, lines),
    };
    const starts = { left: block.left[0], right: block.right[0], mid: showBase ? block.base[0] : resultNo };
    resultNo += resultLines(block, state, lines).length;
    const count = Math.max(cols.left.length, cols.mid.length, cols.right.length, block.kind === "same" ? 0 : 1);
    for (let i = 0; i < count; i += 1) {
      const cell = (name) => (i < cols[name].length ? { n: starts[name] + i + 1, text: plain(cols[name][i]) } : null);
      rows.push({
        block: bi,
        first: i === 0,
        kind: block.kind,
        handled: handled(block, state),
        edited: Boolean(state) && state.edited !== null,
        left: cell("left"),
        mid: cell("mid"),
        right: cell("right"),
      });
    }
  });
  return rows;
};

// While a block is edited its rows become one item holding the editor; it grows with the editor's content.
export const listItems = (rows, edit) => {
  const items = [];
  for (const row of rows) {
    if (edit && row.block === edit.block) {
      const last = items[items.length - 1];
      if (last?.kind === "edit") last.rows.push(row);
      else items.push({ kind: "edit", block: edit.block, rows: [row], lines: 0 });
    } else {
      items.push({ kind: "row", row });
    }
  }
  for (const item of items) {
    if (item.kind === "edit") item.lines = Math.max(item.rows.length, edit.editorLines);
  }
  return { items, lines: items.map((item) => (item.kind === "edit" ? item.lines : 1)) };
};

// The editor shows a line after a final newline, and an empty value as one line.
export const editorLineCount = (value) => value.split("\n").length;

// The second side applied to a conflict goes after the first, so its arrow points below the result.
export const applyGlyph = (block, state, side) => {
  const other = side === "left" ? "right" : "left";
  const appends = block.kind === "conflict" && Boolean(state) && state[side] === "none" && state[other] === "applied";
  if (side === "left") return appends ? "↘" : ">>";
  return appends ? "↙" : "<<";
};

const plural = (n, word) => `${n} ${word}${n === 1 ? "" : "s"}`;

export const countsText = ({ changes, conflicts }) =>
  changes === 0 ? "All changes processed" : `${plural(changes, "change")} · ${plural(conflicts, "conflict")}`;

export const unprocessedText = ({ changes, conflicts }) =>
  `${plural(changes, "change")} ${changes === 1 ? "is" : "are"} not processed (${plural(conflicts, "conflict")}).`;

export const hitZone = (x, width, { gutter, reset }) => {
  const text = (width - 2 * gutter) / 3;
  const leftGutter = text;
  const middle = leftGutter + gutter;
  const rightGutter = middle + text;
  const rightText = rightGutter + gutter;
  if (x < leftGutter) return "left-text";
  if (x < leftGutter + gutter / 2) return "left-apply";
  if (x < middle) return "left-ignore";
  if (x < rightGutter) return x >= rightGutter - reset ? "reset" : "middle";
  if (x < rightGutter + gutter / 2) return "right-ignore";
  if (x < rightText) return "right-apply";
  return "right-text";
};

export const mergeKey = (root, path) => `${root}\n${path}`;

const deepEqual = (a, b) => {
  if (a === b) return true;
  if (!a || !b || typeof a !== "object" || typeof b !== "object") return false;
  const keys = Object.keys(a);
  return keys.length === Object.keys(b).length && keys.every((k) => deepEqual(a[k], b[k]));
};

export const sameIdentity = (a, b) => Boolean(a) && Boolean(b) && deepEqual(a, b);

export const saveRecord = (map, key, record, now) => {
  const entries = Object.entries({ ...map, [key]: { ...record, at: now } })
    .filter(([, r]) => typeof r.at === "number" && r.at > now - RECORD_DAYS * DAY)
    .sort((a, b) => b[1].at - a[1].at)
    .slice(0, RECORD_MAX);
  return Object.fromEntries(entries);
};

export const dropRecord = (map, key) => Object.fromEntries(Object.entries(map).filter(([k]) => k !== key));

export const usableProgress = (record, { mode, identity, blockCount }) =>
  Boolean(record) &&
  record.mode === mode &&
  sameIdentity(record.identity, identity) &&
  Array.isArray(record.states) &&
  record.states.length === blockCount;
