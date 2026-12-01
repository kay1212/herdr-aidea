export const MATCH_LIMIT = 5000, PANEL_ROWS = 600, BEFORE_WIDTH = 20, HIT_WIDTH = 120, ROW_WIDTH = 240;

const WIDE = [
  [0x1100, 0x115f], [0x2e80, 0xa4cf], [0xac00, 0xd7a3], [0xf900, 0xfaff], [0xfe30, 0xfe4f],
  [0xff00, 0xff60], [0xffe0, 0xffe6], [0x1f300, 0x1faff], [0x20000, 0x3fffd],
];

function charWidth(ch) {
  const code = ch.codePointAt(0);
  return WIDE.some(([from, to]) => code >= from && code <= to) ? 2 : 1;
}

// A few characters lowercase to a longer string ("İ"), which would shift every offset after them;
// replace would then splice the file at the wrong place. Those characters are left unfolded instead.
function foldCase(text) {
  const lower = text.toLowerCase();
  if (lower.length === text.length) return lower;
  let out = "";
  for (let i = 0; i < text.length; i++) {
    const one = text[i].toLowerCase();
    out += one.length === 1 ? one : text[i];
  }
  return out;
}

export function findMatches(text, query, caseSensitive, limit) {
  const out = [];
  if (!query) return out;
  const hay = caseSensitive ? text : foldCase(text);
  const needle = caseSensitive ? query : foldCase(query);
  for (let i = hay.indexOf(needle); i >= 0 && out.length < limit; i = hay.indexOf(needle, i + needle.length)) out.push(i);
  return out;
}

export function displayWidth(text) {
  let width = 0;
  for (const ch of text) width += charWidth(ch);
  return width;
}

// Iterating by code point keeps a surrogate pair whole when a row is cut.
function keepEnd(text, max) {
  const chars = [...text];
  let width = displayWidth(text), from = 0;
  while (width > max) width -= charWidth(chars[from++]);
  return { text: chars.slice(from).join(""), cut: from > 0, width };
}

function keepStart(text, max) {
  let width = 0, out = "";
  for (const ch of text) {
    const w = charWidth(ch);
    if (width + w > max) return { text: out, cut: true, width };
    width += w; out += ch;
  }
  return { text: out, cut: false, width };
}

const untab = (s) => s.replace(/\t/g, "    ");

export function matchRows(text, matches, length, start, count) {
  const rows = [];
  // One forward pass over the newlines: counting from the top per row is quadratic on large files.
  let line = 1, seen = 0;
  for (let k = start; k < matches.length && rows.length < count; k++) {
    const m = matches[k];
    for (let i = text.indexOf("\n", seen); i >= 0 && i < m; i = text.indexOf("\n", i + 1)) line++;
    seen = m;
    const ls = text.lastIndexOf("\n", m - 1) + 1;
    let le = text.indexOf("\n", m);
    if (le < 0) le = text.length;
    if (le > ls && text[le - 1] === "\r") le--;
    const he = Math.max(m, Math.min(m + length, le));
    let lead = 0;
    while (ls + lead < le && (text[ls + lead] === " " || text[ls + lead] === "\t")) lead++;
    // Only the indent ahead of the match is dropped, so a match inside the indent survives.
    const from = ls + Math.min(lead, m - ls);
    const before = keepEnd(untab(text.slice(from, m)), BEFORE_WIDTH);
    const hit = keepStart(untab(text.slice(m, he)), HIT_WIDTH);
    const after = keepStart(untab(text.slice(he, le)), ROW_WIDTH - before.width - hit.width);
    rows.push({ line, before: (before.cut ? "…" : "") + before.text, hit: hit.text + (hit.cut ? "…" : ""), after: after.text });
  }
  return rows;
}

export function windowStart(at, total, size) {
  if (total <= size) return 0;
  return Math.max(0, Math.min(at - Math.floor(size / 2), total - size));
}

export function stepIndex(at, by, total, unvisited) {
  if (!total) return -1;
  if (unvisited && by > 0) return at;
  return (at + by + total) % total;
}

export function keepsQuery(selection, match) {
  if (selection.start === selection.end) return true;
  return Boolean(match) && selection.start === match.start && selection.end === match.end;
}
// While a jump is landing the cursor sits on a helper line; the last queued selection is where it will end up.
export function landingStart(land, cursor) {
  return land?.length ? land[land.length - 1].start : cursor;
}

export function firstFrom(matches, from) {
  if (!matches.length) return -1;
  const next = matches.findIndex((m) => m >= from);
  return next < 0 ? 0 : next;
}
