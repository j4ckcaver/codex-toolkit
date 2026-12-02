import { readdirSync, statSync } from "node:fs";
import { join, delimiter, isAbsolute } from "node:path";

function file(path: string): boolean {
  try { return statSync(path).isFile(); } catch { return false; }
}

export function findDesktopCodex(root: string): string | undefined {
  const direct = join(root, "codex.exe");
  if (file(direct)) return direct;
  try {
    const candidates = readdirSync(root, { withFileTypes: true })
      .filter(entry => entry.isDirectory() && !entry.isSymbolicLink())
      .map(entry => join(root, entry.name, "codex.exe"))
      .filter(file)
      .map(path => ({ path, modified: statSync(path).mtimeMs }));
    candidates.sort((a, b) => b.modified - a.modified || a.path.localeCompare(b.path));
    return candidates[0]?.path;
  } catch { return undefined; }
}

export function resolveCodexBinary(env: NodeJS.ProcessEnv = process.env, platform = process.platform): string {
  if (env.CODEX_BIN) return env.CODEX_BIN;
  if (platform !== "win32") return "codex";
  // Resolve a real executable, not a PowerShell or npm .cmd shim.
  for (const dir of (env.PATH || "").split(delimiter)) {
    const clean = dir.replace(/^"|"$/g, "");
    if (!clean || !isAbsolute(clean)) continue;
    const candidate = join(clean, "codex.exe");
    if (file(candidate)) return candidate;
  }
  if (env.LOCALAPPDATA) {
    const installed = findDesktopCodex(join(env.LOCALAPPDATA, "OpenAI", "Codex", "bin"));
    if (installed) return installed;
  }
  return "codex.exe";
}
