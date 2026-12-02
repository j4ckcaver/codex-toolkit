import { Rpc } from "./rpc.ts";
import { discoverGoals } from "./discover-goals.ts";
import { quota, sameGoal, decision } from "./policy.ts";
import { setTimeout as sleep } from "node:timers/promises";

const [command, id, flag, ...extra] = process.argv.slice(2);
const help = "Usage: npm run toolkit -- status | sessions | goals | goal THREAD_ID | watch THREAD_ID [--apply]";
if (!command || command === "help" || command === "--help") { console.log(help); process.exit(0); }
if (!["status","sessions","goals","goal","watch"].includes(command) || extra.length || (["goal","watch"].includes(command) ? !id || id.startsWith("-") : !!id) || (flag && (command !== "watch" || flag !== "--apply"))) {
  console.error(help); process.exit(1);
}
const rpc = new Rpc();
const stop = new AbortController();
for (const signal of ["SIGINT", "SIGTERM"] as const) process.once(signal, () => { stop.abort(); rpc.close(); });
const log = (message: string) => console.log(new Date().toISOString(), message);
const readGoal = async () => (await rpc.call("thread/goal/get", { threadId: id })).goal;
const readThread = async () => (await rpc.call("thread/read", { threadId: id, includeTurns: false })).thread;
const readQuota = async (loaded = false) => rpc.call("account/rateLimits/read", loaded ? { threadId: id } : undefined);
async function identity() {
  const { account } = await rpc.call("account/read", { refreshToken: false });
  if (account?.type !== "chatgpt" || typeof account.email !== "string") throw new Error("A local ChatGPT login is required; no API-key mode.");
  return account.email;
}
async function watch(apply: boolean) {
  const account = await identity();
  const initial = await readGoal();
  if (!initial || initial.threadId !== id || !sameGoal(initial, initial)) throw new Error("Goal not found or unsupported goal metadata.");
  const thread = await readThread();
  if (thread?.id !== id || thread.ephemeral !== false || thread.modelProvider !== "openai") throw new Error("Only persisted first-party Codex threads are supported.");
  log(apply ? "WATCH: live opt-in for this goal only." : "WATCH: dry-run, no mutations.");
  let resetAt: number | null = null;
  let loaded = false;
  let last = "";
  while (!stop.signal.aborted) {
    const goal = await readGoal();
    if (!sameGoal(initial, goal)) { log("Goal cleared or replaced. Stopped."); return; }
    if (goal.status !== "active" && goal.status !== "usageLimited") { log("Stopped: " + goal.status); return; }
    if (await identity() !== account) throw new Error("Account changed. Stopped.");
    const q = quota(await readQuota(loaded));
    if (q.kind === "unknown") throw new Error("Quota cannot be confirmed: " + q.reason);
    if (goal.status === "active") resetAt = null;
    else if (q.kind === "limited") resetAt = Math.max(resetAt ?? 0, q.resetAt);
    const action = decision(goal.status, q, resetAt, Date.now() / 1000);
    const detail = goal.status + " / " + q.kind + (resetAt ? " / reset " + new Date(resetAt * 1000).toISOString() : "");
    if (detail !== last) { log(detail); last = detail; }
    if (action === "stop") { log("No exhausted window was observed or goal is ineligible. Stopped."); return; }
    if (action === "resume") {
      if (!apply) { log("DRY RUN: would attempt to resume this goal now. Stopped without writing."); return; }
      const before = await readThread();
      if (!["notLoaded","idle"].includes(before?.status?.type)) throw new Error("Thread is not idle. No resume.");
      if (!loaded || before.status.type === "notLoaded") {
        // No sandbox, model, permission or approval overrides. Respect server ownership errors.
        await rpc.call("thread/resume", { threadId: id, excludeTurns: true });
        loaded = true;
      }
      const refreshed = await readGoal();
      const runtime = await readThread();
      if (!sameGoal(initial, refreshed) || refreshed.status !== "usageLimited" || runtime?.status?.type !== "idle") throw new Error("Goal/thread changed during resume. No activation.");
      if (await identity() !== account || quota(await readQuota(true)).kind !== "available") throw new Error("Quota/account changed. No activation.");
      const result = await rpc.call("thread/goal/set", { threadId: id, status: "active", origin: "automatic" });
      if (!sameGoal(initial, result?.goal) || result.goal.status !== "active") throw new Error("Activation not confirmed. No retry.");
      log("Goal activated. Monitoring continues; turn execution is managed by Codex.");
      resetAt = null; last = "";
      // The server stays alive so automatic goal turns can run. Do not send turn/start.
    }
    // Respect the server reset; periodically observe goal changes while waiting.
    await sleep(60000, undefined, { signal: stop.signal });
  }
}
try {
  await rpc.init();
  if (command === "status") {
    const result = await readQuota();
    const buckets = result.rateLimitsByLimitId ?? { codex: result.rateLimits };
    console.log(JSON.stringify({ buckets: Object.values(buckets).map((b: any) => ({ limitId: b?.limitId, primary: b?.primary, secondary: b?.secondary, rateLimitReachedType: b?.rateLimitReachedType })), eligibility: quota(result) }, null, 2));
  } else if (command === "sessions") {
    const result = await rpc.call("thread/list", { limit: 50, sortKey: "updated_at", sourceKinds: ["cli","vscode","appServer"], currentAccountOnly: true });
    console.table(result.data.map((t: any) => ({ id: t.id, title: t.name ?? "(untitled)", status: t.status?.type, provider: t.modelProvider })));
    if (result.nextCursor) console.log("Showing first 50 sessions.");
  } else if (command === "goals") {
    console.log("Scanning local sessions for persisted goals (read-only)...");
    const result = await discoverGoals((method, params) => rpc.call(method, params), stop.signal);
    console.table(result.rows);
    console.log(`Scanned ${result.scanned} sessions; found ${result.rows.length} goals.`);
    if (!result.rows.length) console.log("No persisted goals returned by this account/session filter. A stopped turn is not necessarily a persisted Goal.");
  } else if (command === "goal") {
    const g = await readGoal();
    console.log(g ? JSON.stringify({ threadId: g.threadId, status: g.status, tokensUsed: g.tokensUsed, tokenBudget: g.tokenBudget, createdAt: g.createdAt, updatedAt: g.updatedAt }, null, 2) : "No goal.");
  } else await watch(flag === "--apply");
} catch (err) {
  if (!stop.signal.aborted) { console.error("Toolkit stopped:", err instanceof Error ? err.message : "Unknown failure"); process.exitCode = 1; }
} finally { rpc.close(); }
