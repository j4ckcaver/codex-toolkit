import { Rpc } from "./rpc.ts";
import { discoverGoals } from "./discover-goals.ts";
import { quota } from "./policy.ts";
import { watchGoal } from "./watcher.ts";
import { acquireWatchLock } from "./watch-lock.ts";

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
const readQuota = async () => rpc.call("account/rateLimits/read");
let release: (() => void) | undefined;

try {
  if (command === "watch" && flag === "--apply") release = acquireWatchLock();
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
  } else await watchGoal(rpc, id, flag === "--apply", stop.signal, log);
} catch (err) {
  if (!stop.signal.aborted) { console.error("Toolkit stopped:", err instanceof Error ? err.message : "Unknown failure"); process.exitCode = 1; }
} finally { await rpc.closeAndWait(); release?.(); }
