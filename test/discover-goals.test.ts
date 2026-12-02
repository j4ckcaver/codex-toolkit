import { test } from "node:test";
import assert from "node:assert/strict";
import { discoverGoals } from "../src/discover-goals.ts";

test("scans multiple pages and includes usage-limited goals", async () => {
  const queried: string[] = [];
  const result = await discoverGoals(async (method, params: any) => {
    if (method === "thread/list") return params.cursor
      ? { data: [{ id: "a" }, { id: "b", name: "Stopped task" }], nextCursor: null }
      : { data: [{ id: "a" }], nextCursor: "page-2" };
    assert.equal(method, "thread/goal/get");
    queried.push(params.threadId);
    return { goal: params.threadId === "b" ? { status: "usageLimited", tokensUsed: 123 } : null };
  });
  assert.deepEqual(queried, ["a", "b"]);
  assert.deepEqual(result, { scanned: 2, rows: [{ id: "b", title: "Stopped task", goalStatus: "usageLimited", tokensUsed: 123 }] });
});
test("does not hide protocol errors as missing goals", async () => {
  await assert.rejects(discoverGoals(async method => method === "thread/list"
    ? { data: [{ id: "a" }] } : {}), /Unsupported goal response/);
});
