// A textual guess at where a name is declared, for projects without an index. Written for ripgrep, which
// matches line by line; the same pattern is valid JavaScript so it can be tested.
export function declarationPattern(name) {
  const safe = String(name ?? "").replace(/[^\w$]/g, "").replace(/\$/g, "\\$");
  if (!safe) return null;
  const edge = safe.startsWith("\\$") ? "" : "\\b";
  return [
    `(function|class|interface|trait|enum|const|def|func|type|struct)\\s+&?${safe}\\b`,
    `${edge}${safe}\\s*[:=]\\s*(async\\s+)?(function\\b|\\()`,
    // Class methods carry no keyword; a line that starts with the name and ends its parameter list with "{" is one.
    `^\\s*((async|static|get|set)\\s+|\\*\\s*)*${safe}\\s*\\([^()]*\\)\\s*\\{`,
  ].join("|");
}
