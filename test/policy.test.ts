import { test } from "node:test";
import assert from "node:assert/strict";
import { quota, decision, sameGoal } from "../src/policy.ts";
function limits(a = 30, b = 20) { return { rateLimits: { limitId: "codex", primary: { usedPercent: a, windowDurationMins: 300, resetsAt: 200 }, secondary: { usedPercent: b, windowDurationMins: 10080, resetsAt: 500 }, rateLimitReachedType: null } }; }
test("both windows must be available", () => {
  assert.deepEqual(quota(limits()), { kind: "available" });
  assert.deepEqual(quota(limits(100)), { kind: "limited", resetAt: 200 });
  assert.deepEqual(quota(limits(100,100)), { kind: "limited", resetAt: 500 });
});
test("invalid or ambiguous quota fails closed", () => {
  assert.equal(quota({}).kind, "unknown");
  const l = limits(); l.rateLimits.secondary.resetsAt = NaN;
  assert.equal(quota(l).kind, "unknown");
  assert.equal(quota({rateLimits: {...limits().rateLimits, rateLimitReachedType:"unknown"}}).kind,"unknown");
});
test("resume only after observed reset and fresh availability", () => {
  const available = quota(limits());
  assert.equal(decision("usageLimited", available, 200, 199), "wait");
  assert.equal(decision("usageLimited", available, 200, 200), "resume");
  assert.equal(decision("usageLimited", available, null, 200), "stop");
  assert.equal(decision("usageLimited", quota(limits(100)), 200, 300), "wait");
});
test("never resume active, paused, blocked, budget-limited or completed goal", () => {
  assert.equal(decision("active",quota(limits()),200,300),"monitor");
  for (const state of ["paused","blocked","budgetLimited","complete","unknown"]) assert.equal(decision(state,quota(limits()),200,300),"stop");
});
test("only the original goal can be resumed", () => {
  const a = {threadId:"a",createdAt:100,objective:"test",status:"active"};
  assert.equal(sameGoal(a,{...a,status:"usageLimited"}),true);
  assert.equal(sameGoal(a,{...a,objective:"different"}),false);
  assert.equal(sameGoal(a,{...a,createdAt:101}),false);
  assert.equal(sameGoal(a,null),false);
});
