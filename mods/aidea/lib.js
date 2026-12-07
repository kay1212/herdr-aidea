import { exec, run, panes, layout, shared, setShared } from "herdr";
import { PANEL_ID, panelState } from "./dock.js";
import { declarationPattern } from "./decl.js";

export const OPEN_KEY = "aidea.open";
export const DIFF_KEY = "aidea.diff";
export const PANES_KEY = "aidea.panes";
export const RECENT_KEY = "aidea.recent";

const LANG = {
  ts: "js", tsx: "js", mts: "js", cts: "js", jsx: "js", mjs: "js", cjs: "js", vue: "html", svelte: "html", htm: "html",
  twig: "html", blade: "html", phtml: "php", inc: "php", toml: "yaml", yml: "yaml", jsonc: "json", zsh: "sh", bash: "sh",
  conf: "ini", env: "ini", markdown: "md",
};
const HASH_COMMENT = new Set(["py", "sh", "yaml", "rb", "ini", "pl", "r", "dockerfile", "makefile"]);
const DASH_COMMENT = new Set(["sql", "lua", "hs"]);

export const basename = (p) => String(p).split("/").pop();
export const dirname = (p) => String(p).split("/").slice(0, -1).join("/") || "/";
export const relative = (root, p) => (p.startsWith(root + "/") ? p.slice(root.length + 1) : p);

export function langOf(path) {
  const name = basename(path).toLowerCase();
  const ext = name.includes(".") ? name.split(".").pop() : name;
  return LANG[ext] ?? ext;
}

export function commentPrefix(lang) {
  return HASH_COMMENT.has(lang) ? "#" : DASH_COMMENT.has(lang) ? "--" : "//";
}

// Darcula, since the person asked for a JetBrains feel; light themes fall back to theme colors.
export function syntaxColors(t, dark) {
  if (!dark) {
    return { keyword: t.ansi5, string: t.ansi2, comment: t.dim, function: t.ansi4, type: t.ansi3, number: t.ansi1, constant: t.ansi6 };
  }
  return {
    keyword: "#CC7832", string: "#6A8759", comment: "#808080", function: "#FFC66D", type: "#A9B7C6", number: "#6897BB",
    constant: "#9876AA", variable: "#9876AA", boolean: "#CC7832", "string.escape": "#CC7832",
    heading: "#FFC66D", link: "#6897BB",
  };
}

export async function gitRoot(dir) {
  const r = await exec("git", ["rev-parse", "--show-toplevel"], { cwd: dir, timeout: 5000 }).catch(() => null);
  return r?.code === 0 ? r.stdout.trim() : null;
}

export function livePane(root) {
  const id = (shared(PANES_KEY) ?? {})[root];
  return id ? panes().find((p) => p.pane === id && p.mod === "aidea") ?? null : null;
}

export function rootOfPane(paneId) {
  const reg = shared(PANES_KEY) ?? {};
  return Object.keys(reg).find((root) => reg[root] === paneId) ?? null;
}

export function openFile(root, file, line, column, from) {
  const fields = { root, file, line: line ?? null, column: column ?? null };
  if (typeof from === "string" && from !== "") fields.from = from;
  request(OPEN_KEY, fields);
}

export function openDiff(root, { hash, path, binary }) {
  request(DIFF_KEY, { root, hash, path, binary: Boolean(binary) });
}

function request(key, fields) {
  const { root } = fields;
  const docked = panelState(layout()) !== "missing";
  setShared(key, { ...fields, n: `${Date.now()}-${Math.random()}`, at: Date.now(), target: docked ? "dock" : "pane" });
  if (docked) {
    run("layout.show", { id: PANEL_ID });
    return;
  }
  const pane = livePane(root);
  if (pane) {
    run("tab.select", { id: pane.tab });
    run("pane.focus", { pane: pane.pane });
  } else {
    run("tab.new", { mod: "aidea", name: `aidea · ${basename(root)}`, props: { root } });
  }
}

export function pushRecent(root, file) {
  const all = { ...(shared(RECENT_KEY) ?? {}) };
  const list = [file, ...(all[root] ?? []).filter((f) => f !== file)].slice(0, 40);
  if (JSON.stringify(list) === JSON.stringify(all[root])) return;
  all[root] = list;
  setShared(RECENT_KEY, all);
}

const cache = (globalThis[Symbol.for("herdr.aidea.cache.v1")] ??= { files: new Map(), cg: new Map() });

export async function listFiles(root) {
  const hit = cache.files.get(root);
  if (hit && Date.now() - hit.at < 30000) return hit.list;
  let r = await exec("rg", ["--files", "--hidden", "-g", "!.git"], { cwd: root, timeout: 20000 }).catch(() => null);
  if (!r || r.code > 1) r = await exec("git", ["ls-files", "-co", "--exclude-standard"], { cwd: root, timeout: 20000 }).catch(() => null);
  const list = (r?.stdout ?? "").split("\n").filter(Boolean);
  cache.files.set(root, { at: Date.now(), list });
  return list;
}

export function forgetFiles(root) {
  cache.files.delete(root);
}

// Subsequence match, scored so that basename hits, consecutive runs and word starts rank first.
export function fuzzy(query, items, limit = 200) {
  const q = query.toLowerCase().replace(/\s+/g, "");
  if (!q) return items.slice(0, limit).map((item) => ({ item, score: 0 }));
  const out = [];
  for (const item of items) {
    const s = item.toLowerCase();
    const slash = s.lastIndexOf("/") + 1;
    let score = 0, at = -1, run = 0;
    const exact = s.indexOf(q, slash);
    if (exact >= 0) {
      score = 1000 - (exact - slash) * 4 - (s.length - slash - q.length);
    } else {
      let ok = true;
      for (let i = 0; i < q.length; i++) {
        const next = s.indexOf(q[i], at + 1);
        if (next < 0) { ok = false; break; }
        run = next === at + 1 ? run + 1 : 0;
        score += 2 + run * 3 + (next >= slash ? 4 : 0);
        const prev = s[next - 1];
        if (next === 0 || prev === "/" || prev === "_" || prev === "-" || prev === ".") score += 6;
        at = next;
      }
      if (!ok) continue;
      score -= s.length * 0.05;
    }
    out.push({ item, score });
  }
  out.sort((a, b) => b.score - a.score || a.item.length - b.item.length);
  return out.slice(0, limit);
}

export async function searchText(root, query, opts = {}, limit = 400) {
  const args = ["--line-number", "--column", "--no-heading", "--color", "never", "--max-columns", "300", "--max-columns-preview",
    "--max-filesize", "2M", opts.caseSensitive ? "-s" : "-i"];
  if (opts.word) args.push("-w");
  if (!opts.regex) args.push("-F");
  if (opts.glob) args.push("-g", opts.glob);
  args.push("-e", query, "--", opts.dir || ".");
  // head ends rg early: a common word would otherwise print the whole repository.
  const r = await exec("sh", ["-c", `rg "$@" | head -n ${limit}`, "rg", ...args], { cwd: root, timeout: 20000 }).catch(() => null);
  const out = [];
  for (const row of (r?.stdout ?? "").split("\n")) {
    const m = /^(?:\.\/)?(.+?):(\d+):(\d+):(.*)$/.exec(row);
    if (m) out.push({ file: m[1], line: Number(m[2]), column: Number(m[3]), text: m[4].trim().slice(0, 240) });
  }
  return out;
}

export async function hasIndex(root) {
  const hit = cache.cg.get(root);
  if (hit !== undefined) return hit;
  const r = await exec("test", ["-d", `${root}/.codegraph`]).catch(() => null);
  const ok = r?.code === 0;
  cache.cg.set(root, ok);
  return ok;
}

export async function searchSymbols(root, query, limit = 60) {
  if (!(await hasIndex(root))) return null;
  const r = await exec("codegraph", ["query", query, "--json", "-l", String(limit), "-p", root], { cwd: root, timeout: 15000 }).catch(() => null);
  if (!r || r.code !== 0) return null;
  try {
    return JSON.parse(r.stdout).map(({ node }) => ({
      name: node.name, kind: node.kind, qualified: node.qualifiedName ?? node.name, file: node.filePath,
      line: node.startLine, column: (node.startColumn ?? 0) + 1, doc: node.docstring ?? null,
    }));
  } catch { return null; }
}

// Symbol declarations without an index: a textual guess, good enough to land near the right line.
export async function grepDeclarations(root, name) {
  const pattern = declarationPattern(name);
  if (!pattern) return [];
  const safe = name.replace(/[^\w$]/g, "");
  const hits = await searchText(root, pattern, { regex: true, caseSensitive: true }, 60);
  return hits.map((h) => ({ name: safe, kind: "match", qualified: h.text, file: h.file, line: h.line, column: h.column, doc: null }));
}

export async function findCallers(root, name, file) {
  if (!(await hasIndex(root))) return null;
  const args = ["callers", name, "--json", "-l", "200", "-p", root];
  if (file) args.push("-f", file);
  const r = await exec("codegraph", args, { cwd: root, timeout: 20000 }).catch(() => null);
  if (!r || r.code !== 0) return null;
  try {
    const out = [];
    for (const d of JSON.parse(r.stdout).definitions ?? []) {
      const byId = new Map((d.callers ?? []).map((c) => [c.id, c]));
      const owner = d.definition?.qualifiedName ?? d.definition?.name ?? name;
      for (const e of d.edges ?? []) {
        const c = byId.get(e.source);
        if (c) out.push({ file: c.filePath, line: e.line ?? c.startLine, column: (e.column ?? 0) + 1, text: `${c.name}()  →  ${owner}`, kind: "call" });
      }
    }
    return out;
  } catch { return null; }
}

const OUTLINE = {
  php: [
    [/^\s*(?:(?:abstract|final|readonly)\s+)*(class|interface|trait|enum)\s+(\w+)/, (m) => ({ kind: m[1], name: m[2] })],
    [/^\s*(?:(?:abstract|final|public|protected|private|static)\s+)*function\s+&?(\w+)\s*\(/, (m) => ({ kind: "function", name: m[1] })],
    [/^\s*(?:(?:public|protected|private|final)\s+)*const\s+(?:\w+\s+)?(\w+)\s*=/, (m) => ({ kind: "const", name: m[1] })],
  ],
  js: [
    [/^\s*(?:export\s+)?(?:default\s+)?(?:abstract\s+)?(class|interface|enum)\s+(\w+)/, (m) => ({ kind: m[1], name: m[2] })],
    [/^\s*(?:export\s+)?(?:default\s+)?(?:async\s+)?function\s*\*?\s*(\w+)\s*\(/, (m) => ({ kind: "function", name: m[1] })],
    [/^\s*(?:export\s+)?(?:const|let|var)\s+(\w+)\s*=\s*(?:async\s+)?(?:function\b|\([^)]*\)\s*=>|\w+\s*=>)/, (m) => ({ kind: "function", name: m[1] })],
    [/^\s+(?:(?:static|async|public|private|protected|get|set)\s+)*(\w+)\s*\([^)]*\)\s*(?::\s*[^{]+)?\{\s*$/, (m) => (/^(if|for|while|switch|catch|function|return)$/.test(m[1]) ? null : { kind: "method", name: m[1] })],
  ],
  py: [
    [/^\s*class\s+(\w+)/, (m) => ({ kind: "class", name: m[1] })],
    [/^\s*(?:async\s+)?def\s+(\w+)\s*\(/, (m) => ({ kind: "function", name: m[1] })],
  ],
  go: [
    [/^func\s+(?:\([^)]*\)\s*)?(\w+)\s*\(/, (m) => ({ kind: "function", name: m[1] })],
    [/^type\s+(\w+)\s+(struct|interface)/, (m) => ({ kind: m[2], name: m[1] })],
  ],
  md: [[/^(#{1,6})\s+(.+)$/, (m) => ({ kind: `h${m[1].length}`, name: m[2] })]],
};
const GENERIC = [[/^\s*(?:pub\s+|public\s+|private\s+|static\s+|export\s+)*(class|struct|interface|trait|enum|fn|func|function|def)\s+(\w+)/, (m) => ({ kind: m[1], name: m[2] })]];

export function outline(text, lang) {
  const rules = OUTLINE[lang] ?? GENERIC;
  const out = [];
  let offset = 0, line = 0;
  for (const row of text.split("\n")) {
    line++;
    if (row.length < 400) {
      for (const [re, make] of rules) {
        const m = re.exec(row);
        const item = m && make(m);
        if (item) { out.push({ ...item, line, offset, indent: row.length - row.trimStart().length }); break; }
      }
    }
    offset += row.length + 1;
  }
  return out;
}

export function offsetOf(text, line, column) {
  let offset = 0;
  for (let i = 1; i < line; i++) {
    const next = text.indexOf("\n", offset);
    if (next < 0) return text.length;
    offset = next + 1;
  }
  const end = text.indexOf("\n", offset);
  return Math.min(offset + Math.max(0, (column ?? 1) - 1), end < 0 ? text.length : end);
}

export function positionOf(text, offset) {
  let line = 1, start = 0;
  for (let i = text.indexOf("\n"); i >= 0 && i < offset; i = text.indexOf("\n", i + 1)) { line++; start = i + 1; }
  return { line, column: offset - start + 1 };
}

// The identifier under the cursor, with what precedes it: enough to tell a local variable from a member or a class.
export function wordAt(text, offset) {
  const isWord = (c) => c !== undefined && /[\w$]/.test(c);
  let start = offset, end = offset;
  while (start > 0 && isWord(text[start - 1])) start--;
  while (end < text.length && isWord(text[end])) end++;
  if (start === end) return null;
  const word = text.slice(start, end);
  const before = text.slice(Math.max(0, start - 40), start);
  const owner = /(\$?\w+)\s*(?:->|::|\.)\s*$/.exec(before)?.[1] ?? null;
  return { word, start, end, owner, variable: word.startsWith("$") && word !== "$this", isNew: /\bnew\s+\\?$/.test(before) };
}

// The function body around an offset, found by brace counting: a textual scope for local variables.
export function enclosingFunction(text, offset) {
  const re = /\bfunction\b[^;{]*\{|\bfn\b|=>\s*\{/g;
  let best = null;
  for (let m = re.exec(text); m && m.index <= offset; m = re.exec(text)) {
    const open = text.indexOf("{", m.index);
    if (open < 0 || open > offset + 400) continue;
    let depth = 0, close = -1;
    for (let i = open; i < text.length; i++) {
      const c = text[i];
      if (c === "{") depth++;
      else if (c === "}" && --depth === 0) { close = i; break; }
    }
    if (close >= offset && m.index <= offset) best = { start: m.index, end: close + 1 };
  }
  return best ?? { start: 0, end: text.length };
}

export function occurrences(text, word, range) {
  const out = [];
  const body = text.slice(range.start, range.end);
  const re = new RegExp(`${word.replace(/[$.*+?^{}()|[\]\\]/g, "\\$&")}(?![\\w])`, "g");
  for (let m = re.exec(body); m; m = re.exec(body)) {
    const offset = range.start + m.index;
    if (offset > 0 && /[\w$]/.test(text[offset - 1]) && !word.startsWith("$")) continue;
    out.push(offset);
  }
  return out;
}

export function lineText(text, offset) {
  const start = text.lastIndexOf("\n", offset - 1) + 1;
  const end = text.indexOf("\n", offset);
  return text.slice(start, end < 0 ? text.length : end);
}
