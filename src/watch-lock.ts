import { mkdirSync, openSync, closeSync, writeFileSync, unlinkSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";

export function acquireWatchLock(root = join(homedir(), ".codex-toolkit")): () => void {
  mkdirSync(root, { recursive: true });
  const path = join(root, "live-watch.lock");
  let fd: number;
  try { fd = openSync(path, "wx", 0o600); }
  catch (err: any) {
    if (err?.code === "EEXIST") throw new Error("Another live watcher may be running. Stop it first. See docs/desktop.md for stale lock recovery.");
    throw err;
  }
  try { writeFileSync(fd, String(process.pid)); }
  catch (err) { closeSync(fd); unlinkSync(path); throw err; }
  closeSync(fd);
  let released = false;
  return () => { if (!released) { released = true; unlinkSync(path); } };
}
