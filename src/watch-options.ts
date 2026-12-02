export type WatchMode = "complete" | "once" | "cycles" | "weekly";
export type WatchOptions = { mode: WatchMode; maxResumes: number; weeklyCap: number; model: string; effort: string };
export type ModelOption = { model: string; title: string; efforts: string[]; defaultEffort: string };
export const defaults: WatchOptions = { mode: "complete", maxResumes: 3, weeklyCap: 80, model: "", effort: "" };
type Call = (method: string, params?: object) => Promise<any>;
export async function listModels(call: Call): Promise<ModelOption[]> {
  const models = new Map<string, ModelOption>();
  const seen = new Set<string>();
  let cursor: string | undefined;
  do {
    const page = await call("model/list", {limit:100, includeHidden:false, ...(cursor?{cursor}:{})});
    if (!Array.isArray(page?.data)) throw new Error("Unsupported model catalog.");
    for (const m of page.data) {
      if (m?.hidden || typeof m?.model!=="string" || !m.model || !Array.isArray(m.supportedReasoningEfforts)) continue;
      const efforts=[...new Set<string>(m.supportedReasoningEfforts.map((e:any)=>e?.reasoningEffort).filter((e:unknown)=>typeof e==="string"&&!!e))];
      if (!efforts.includes(m.defaultReasoningEffort)) continue;
      models.set(m.model,{model:m.model,title:typeof m.displayName==="string"?m.displayName:m.model,efforts,defaultEffort:m.defaultReasoningEffort});
    }
    cursor=page.nextCursor??undefined;
    if(cursor!==undefined){if(typeof cursor!=="string"||!cursor||seen.has(cursor))throw new Error("Invalid model cursor.");seen.add(cursor);}
  } while(cursor);
  return [...models.values()];
}
export function validateOptions(value: unknown, models?: ModelOption[]): WatchOptions {
  const v=value as WatchOptions|null;
  if(!v||!["complete","once","cycles","weekly"].includes(v.mode)||!Number.isInteger(v.maxResumes)||v.maxResumes<1||v.maxResumes>100||!Number.isInteger(v.weeklyCap)||v.weeklyCap<1||v.weeklyCap>100||typeof v.model!=="string"||typeof v.effort!=="string"||v.model.length>200||v.effort.length>50||(!v.model&&v.effort))throw new Error("Invalid auto resume settings.");
  if(v.model&&models){const m=models.find(m=>m.model===v.model);if(!m||!m.efforts.includes(v.effort))throw new Error("Selected model or reasoning effort is unavailable.");}
  return {mode:v.mode,maxResumes:v.maxResumes,weeklyCap:v.weeklyCap,model:v.model,effort:v.effort};
}
export function weeklyUsed(response:any):number|null {
  const b=response?.rateLimitsByLimitId?.codex??response?.rateLimits;
  if(b?.limitId!=="codex")return null;
  const w=[b.primary,b.secondary].find(w=>w?.windowDurationMins===10080);
  return typeof w?.usedPercent==="number"&&Number.isFinite(w.usedPercent)&&w.usedPercent>=0&&w.usedPercent<=100?w.usedPercent:null;
}
export function capReached(o:WatchOptions,response:any):boolean {
  if(o.mode!=="weekly")return false;
  const used=weeklyUsed(response);if(used===null)throw new Error("Weekly usage cannot be confirmed.");
  return used>=o.weeklyCap;
}
export function resumeLimitReached(o:WatchOptions,count:number):boolean {
  return o.mode==="once"?count>=1:o.mode==="cycles"?count>=o.maxResumes:false;
}
