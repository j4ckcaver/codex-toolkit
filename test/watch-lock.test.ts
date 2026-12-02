import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { acquireWatchLock } from "../src/watch-lock.ts";

test("live watchers are mutually exclusive and lock can be released", () => {
  const dir=mkdtempSync(join(tmpdir(),"toolkit-lock-"));
  try {
    const release=acquireWatchLock(dir);
    assert.throws(()=>acquireWatchLock(dir),/Another live watcher/);
    release();release();
    acquireWatchLock(dir)();
  } finally {rmSync(dir,{recursive:true,force:true});}
});
