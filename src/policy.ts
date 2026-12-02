// Fail closed on unsupported quota shapes. No credits/reset purchases or quota mutation.
type Window = { usedPercent: number; windowDurationMins: number; resetsAt: number };
export type Quota = { kind: "available" } | { kind: "limited"; resetAt: number } | { kind: "unknown"; reason: string };
export function quota(response: any): Quota {
  const primary = response?.rateLimitsByLimitId?.codex ?? response?.rateLimits;
  if (primary?.limitId !== "codex") return { kind: "unknown", reason: "No Codex quota bucket" };
  const buckets: any[] = [primary, ...Object.entries(response?.rateLimitsByLimitId ?? {}).filter(([id]) => id !== "codex").map(([, b]) => b)];
  const blocked: Window[] = [];
  for (const b of buckets) {
    if (!b || b.spendControlReached === true) return { kind: "unknown", reason: "Spend control or invalid bucket" };
    const windows: Window[] = [b.primary, b.secondary].filter(w => w != null);
    if (b === primary && (!windows.some(w => w.windowDurationMins === 300) || !windows.some(w => w.windowDurationMins === 10080))) return { kind: "unknown", reason: "Expected 5-hour and weekly windows" };
    if (!windows.length || windows.some(w => !Number.isFinite(w.usedPercent) || w.usedPercent < 0 || w.usedPercent > 100 || !Number.isFinite(w.resetsAt) || w.resetsAt <= 0)) return { kind: "unknown", reason: "Invalid quota window" };
    const full = windows.filter(w => w.usedPercent >= 100);
    if (b.rateLimitReachedType != null && full.length === 0) return { kind: "unknown", reason: "Unresolved server limit" };
    blocked.push(...full);
  }
  return blocked.length ? { kind: "limited", resetAt: Math.max(...blocked.map(w => w.resetsAt)) } : { kind: "available" };
}
export function sameGoal(a: any, b: any): boolean {
  return !!a && !!b && typeof a.objective === "string" && typeof a.createdAt === "number" &&
    a.threadId === b.threadId && a.createdAt === b.createdAt && a.objective === b.objective;
}
export function decision(goalStatus: string, q: Quota, resetAt: number | null, now: number) {
  if (goalStatus === "active") return "monitor";
  if (goalStatus !== "usageLimited") return "stop";
  if (q.kind === "unknown") return "stop";
  if (q.kind === "limited") return "wait";
  if (resetAt === null) return "stop"; // no observed exhaustion/reset
  return now >= resetAt ? "resume" : "wait";
}
