import type { Rpc } from "./rpc.ts";
import { quota, sameGoal, decision } from "./policy.ts";
import { setTimeout as sleep } from "node:timers/promises";
import { defaults, validateOptions, listModels, capReached, resumeLimitReached, type WatchOptions } from "./watch-options.ts";

export async function watchGoal(rpc: Rpc, id: string, apply: boolean, signal: AbortSignal, log: (message: string) => void, options: WatchOptions = defaults) {
  options=validateOptions(options);
  const readGoal = async () => (await rpc.call("thread/goal/get", { threadId: id })).goal;
  const readThread = async () => (await rpc.call("thread/read", { threadId: id, includeTurns: false })).thread;
  const readQuota = async (loaded = false) => rpc.call("account/rateLimits/read", loaded ? { threadId: id } : undefined);
  async function identity() {
    const { account } = await rpc.call("account/read", { refreshToken: false });
    if (account?.type !== "chatgpt" || typeof account.email !== "string") throw new Error("A local ChatGPT login is required; no API-key mode.");
    return account.email;
  }
  const account = await identity();
  const initial = await readGoal();
  if (!initial || initial.threadId !== id || !sameGoal(initial, initial)) throw new Error("Goal not found or unsupported goal metadata.");
  const thread = await readThread();
  if (thread?.id !== id || thread.ephemeral !== false || thread.modelProvider !== "openai") throw new Error("Only persisted first-party Codex threads are supported.");
  log(apply ? "WATCH: live opt-in for this goal only." : "WATCH: dry-run, no mutations.");
  let resetAt: number | null = null;
  let loaded = false;
  let last = "";
  let resumes=0, startedByToolkit=false, draining=false;
  while (!signal.aborted) {
    const goal = await readGoal();
    if (!sameGoal(initial, goal)) { log("Goal cleared or replaced. Stopped."); return; }
    if (draining) {
      const runtime=await readThread();
      if (runtime?.status?.type==="idle"||runtime?.status?.type==="notLoaded"){log("Weekly cap reached. Goal paused; monitoring finished.");return;}
      if(runtime?.status?.type!=="active")throw new Error("Unexpected thread state while draining.");
      await sleep(15000,undefined,{signal});continue;
    }
    if (goal.status !== "active" && goal.status !== "usageLimited") { log("Stopped: " + goal.status); return; }
    if (await identity() !== account) throw new Error("Account changed. Stopped.");
    const raw=await readQuota(loaded);
    const q = quota(raw);
    if (q.kind === "unknown") throw new Error("Quota cannot be confirmed: " + q.reason);
    if(capReached(options,raw)){
      if(goal.status==="active"&&startedByToolkit&&loaded&&apply){
        const current=await readGoal();
        if(!sameGoal(initial,current)||current.status!=="active"||await identity()!==account)throw new Error("Goal/account changed. No automatic pause.");
        signal.throwIfAborted();
        const paused=await rpc.call("thread/goal/set",{threadId:id,status:"paused",origin:"automatic"});
        if(!sameGoal(initial,paused?.goal)||paused.goal.status!=="paused")throw new Error("Weekly-cap pause not confirmed. Inspect Codex.");
        log("Weekly cap reached. Goal paused; allowing current turn to finish.");
        draining=true;await sleep(15000,undefined,{signal});continue;
      }
      log("Weekly cap reached. No further auto resume; externally running goals are not changed.");return;
    }
    if(goal.status==="usageLimited"&&resumeLimitReached(options,resumes)){log("Resume count reached. No further automatic resume.");return;}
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
      const fresh=await readQuota(true);
      if(await identity()!==account||quota(fresh).kind!=="available"||capReached(options,fresh))throw new Error("Quota/account changed or weekly cap reached. No activation.");
      if(options.model){
        validateOptions(options,await listModels((method,params)=>rpc.call(method,params)));
        signal.throwIfAborted();
        await rpc.call("thread/settings/update",{threadId:id,model:options.model,effort:options.effort});
        log("Next-turn settings applied: "+options.model+" / "+options.effort);
      }
      const finalGoal=await readGoal(),finalThread=await readThread(),finalQuota=await readQuota(true);
      if(!sameGoal(initial,finalGoal)||finalGoal.status!=="usageLimited"||finalThread?.status?.type!=="idle"||await identity()!==account||quota(finalQuota).kind!=="available"||capReached(options,finalQuota))throw new Error("Goal, thread or quota changed. No activation.");
      signal.throwIfAborted();
      const result = await rpc.call("thread/goal/set", { threadId: id, status: "active", origin: "automatic" });
      if (!sameGoal(initial, result?.goal) || result.goal.status !== "active") throw new Error("Activation not confirmed. No retry.");
      resumes++;startedByToolkit=true;
      log("Goal activated (resume "+resumes+"). Monitoring continues; turn execution is managed by Codex.");
      resetAt = null; last = "";
      // The server stays alive so automatic goal turns can run. Do not send turn/start.
    }
    // Respect the server reset; periodically observe goal changes while waiting.
    await sleep(options.mode==="weekly"&&startedByToolkit?15000:60000,undefined,{signal});
  }
}
