import { gitRoot, dirname, openFile } from "./lib.js";

export async function handleLink({ link, source }) {
  if (link.kind !== "file" || !link.path || source.machine) return "pass";
  const folder = dirname(link.path);
  const root = (await gitRoot(folder)) ?? (source.cwd && link.path.startsWith(`${source.cwd}/`) ? source.cwd : folder);
  openFile(root, link.path, link.line, link.column, source.cwd);
  return "handled";
}
