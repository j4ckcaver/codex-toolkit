import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, writeFileSync, rmSync, utimesSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { findDesktopCodex, resolveCodexBinary } from "../src/codex-binary.ts";

test("explicit binary override wins", () => {
  assert.equal(resolveCodexBinary({ CODEX_BIN: "custom-codex" }, "win32"), "custom-codex");
});
test("finds versioned Windows Desktop binary and prefers most recent", () => {
  const root = mkdtempSync(join(tmpdir(), "toolkit-codex-"));
  try {
    assert.equal(findDesktopCodex(root), undefined);
    for (const version of ["older", "newer"]) {
      const dir = join(root, version);
      mkdirSync(dir);
      const exe = join(dir, "codex.exe");
      writeFileSync(exe, "");
      const time = version === "older" ? 100 : 200;
      utimesSync(exe, time, time);
    }
    assert.equal(findDesktopCodex(root), join(root, "newer", "codex.exe"));
  } finally { rmSync(root, { recursive: true, force: true }); }
});
test("resolves Desktop executable without PATH", () => {
  const local = mkdtempSync(join(tmpdir(), "toolkit-local-"));
  try {
    const dir = join(local, "OpenAI", "Codex", "bin", "version");
    mkdirSync(dir, { recursive: true });
    const exe = join(dir, "codex.exe");
    writeFileSync(exe, "");
    assert.equal(resolveCodexBinary({ LOCALAPPDATA: local, PATH: "" }, "win32"), exe);
  } finally { rmSync(local, { recursive: true, force: true }); }
});
test("non-Windows continues using PATH", () => {
  assert.equal(resolveCodexBinary({}, "darwin"), "codex");
});
