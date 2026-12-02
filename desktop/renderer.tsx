import React, { useEffect, useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import "./styles.css";
import {defaults,type WatchOptions,type ModelOption} from "../src/watch-options.ts";
import {initialWatchOptions,type CurrentModel} from "../src/current-model.ts";
import type {Theme} from "../src/theme.ts";
import {remainingPercent} from "../src/usage-display.ts";

type Goal = { id: string; title: string; goalStatus: string; tokensUsed: number | null };
type Usage = { usedPercent: number; windowDurationMins: number; resetsAt: number };
type Snapshot = { connected: boolean; refreshing: boolean; error: string; scanCount: number; goals: Goal[];
  usage: Usage[]; checkedAt: number | null; activity: { time: number; message: string }[];
  models:ModelOption[]; modelError:string; preferences:Record<string,WatchOptions>;theme:Theme;keepAwake:boolean;awakeActive:boolean;powerError:string;
  watcher: { id: string; message: string; options:WatchOptions } | null };
declare global { interface Window { toolkit: {
  snapshot(): Promise<Snapshot>; refresh(): Promise<Snapshot>; start(id: string,options:WatchOptions): Promise<Snapshot>; stop(): Promise<Snapshot>;
  setTheme(theme:Theme):Promise<Snapshot>;setKeepAwake(enabled:boolean):Promise<Snapshot>;settingsContext(id:string):Promise<{goal:Goal;current:CurrentModel}>;
  openGoal(id: string): Promise<void>; copyGoalLink(id: string): Promise<void>; quit(): Promise<void>;
  onConfirm(cb: (kind: "stop" | "quit") => void): () => void;
  subscribe(cb: (s: Snapshot) => void): () => void;
} } }
const initial: Snapshot = { connected:false, refreshing:true, error:"",scanCount:0,goals:[],usage:[],checkedAt:null,activity:[],models:[],modelError:"",preferences:{},theme:"system",keepAwake:true,awakeActive:false,powerError:"",watcher:null };
const names: Record<string,string> = { active:"Active", usageLimited:"Usage limited", blocked:"Blocked", paused:"Paused", budgetLimited:"Budget limited", complete:"Completed" };
const fmt = new Intl.NumberFormat(undefined, { notation:"compact", maximumFractionDigits:1 });
const time = (ms: number) => new Date(ms).toLocaleTimeString([], {hour:"2-digit", minute:"2-digit"});
function relative(at: number, now: number) {
  const m = Math.max(0,Math.ceil((at*1000-now)/60000));
  if (m===0) return "Reset due · checking";
  if (m>=1440) return "Resets in "+Math.floor(m/1440)+"d "+Math.floor(m%1440/60)+"h";
  if (m>=60) return "Resets in "+Math.floor(m/60)+"h "+m%60+"m";
  return "Resets in "+m+"m";
}
function Icon({kind}:{kind:"refresh"|"terminal"|"chevron"}) {
  return <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    {kind==="refresh"?<><path d="M20 7v5h-5"/><path d="M19.4 12a7.5 7.5 0 1 0-2.1 5.4"/></>:kind==="terminal"?<><path d="m5 6 6 6-6 6M13 18h6"/></>:<path d="m9 6 6 6-6 6"/>}
  </svg>;
}
type Confirmation = { kind: "start"; goal: Goal; current:CurrentModel } | { kind: "stop" | "quit" };
function ConfirmDialog({value,state,current,pending=false,error="",onCancel,onConfirm}:{value:Confirmation;state:Snapshot;current?:CurrentModel;pending?:boolean;error?:string;onCancel:()=>void;onConfirm:(options:WatchOptions)=>void}){
  const [options,setOptions]=useState<WatchOptions>(()=>value.kind==="start"?initialWatchOptions(current??{model:null,effort:null},state.preferences[value.goal.id],state.models):{...defaults});
  const model=state.models.find(m=>m.model===options.model);
  const weekly=state.usage.find(w=>w.windowDurationMins===10080)?.usedPercent;
  const valid=(!!model&&model.efforts.includes(options.effort))&&(options.mode!=="weekly"||weekly!==undefined&&options.weeklyCap>weekly&&options.weeklyCap<=100)&&(options.mode!=="cycles"||Number.isInteger(options.maxResumes)&&options.maxResumes>=1&&options.maxResumes<=100);
  function changeModel(value:string){const m=state.models.find(m=>m.model===value);setOptions(o=>({...o,model:value,effort:m?.defaultEffort??""}));}

  const ref=useRef<HTMLDialogElement>(null);
  const cancel=useRef<HTMLButtonElement>(null);
  useEffect(()=>{
    const dialog=ref.current;
    const previous=document.activeElement as HTMLElement | null;
    dialog?.showModal();
    cancel.current?.focus();
    return ()=>{ if(dialog?.open) dialog.close(); if(previous?.isConnected) previous.focus(); };
  },[]);
  const start=value.kind==="start";
  const title=start?"Auto resume settings":value.kind==="quit"?"Quit Codex Toolkit?":"Stop monitoring?";
  return <dialog ref={ref} className="confirm-dialog" aria-labelledby="confirm-title" aria-describedby="confirm-description" onCancel={e=>{e.preventDefault();if(!pending)onCancel();}}>
    <div className="dialog-icon"><img src="./logo.svg" alt="" width="34" height="34"/></div>
    <h2 id="confirm-title">{title}</h2>
    {value.kind==="start"&&<p className="confirm-goal">{value.goal.title}</p>}
    <p id="confirm-description">{start?"This goal may resume automatically after a confirmed usage reset. Stop any existing CLI watcher first and keep your computer awake.": "Monitoring will stop. If Toolkit is running a turn, stopping it may interrupt that turn."}</p>
    {start&&<div className="watch-settings">
      <label className="setting">Model<select value={options.model} onChange={e=>changeModel(e.target.value)}><option value="" disabled>Select a model</option>{options.model&&!model&&<option value={options.model}>Unavailable: {options.model}</option>}{state.models.map(m=><option key={m.model} value={m.model}>{m.title}</option>)}</select></label>
      {state.modelError&&<p className="sub">Model list unavailable. Close and refresh to try again.</p>}
      {!current?.model&&<p className="sub">Current model could not be read. Select a model explicitly.</p>}
      {model&&<label className="setting">Reasoning effort<select value={options.effort} onChange={e=>setOptions(o=>({...o,effort:e.target.value}))}><option value="" disabled>Select reasoning effort</option>{model.efforts.map(e=><option key={e} value={e}>{e==="xhigh"?"Extra high":e.charAt(0).toUpperCase()+e.slice(1)}{e===model.defaultEffort?" (default)":""}</option>)}</select></label>}
      <label className="setting">Continue until<select value={options.mode} onChange={e=>setOptions(o=>({...o,mode:e.target.value as WatchOptions["mode"],maxResumes:Number.isFinite(o.maxResumes)?o.maxResumes:3}))}><option value="complete">Goal is completed</option><option value="once">Resume once</option><option value="cycles">Maximum resume count</option><option value="weekly">Weekly usage limit</option></select></label>
      {options.mode==="cycles"&&<label className="setting">Maximum automatic resumes<input type="number" min="1" max="100" value={Number.isNaN(options.maxResumes)?"":options.maxResumes} onChange={e=>setOptions(o=>({...o,maxResumes:e.target.valueAsNumber}))}/></label>}
      {options.mode==="weekly"&&<div className="cap-setting"><label className="setting">Stop at weekly usage <span className="cap-value">{options.weeklyCap}%</span><input type="range" min="1" max="100" step="1" value={options.weeklyCap} onChange={e=>setOptions(o=>({...o,weeklyCap:Number(e.target.value)}))}/></label><div className="line sub"><span>Remaining now: {weekly===undefined?"Unknown":remainingPercent(weekly)+"%"}</span><span>Keep: {100-options.weeklyCap}%</span></div><p className="sub">Approximate account-wide cap. Pauses new turns for Toolkit-started goals; current turn may finish.</p>{(weekly===undefined||options.weeklyCap<=weekly)&&<p className="error">Choose a used-percentage cap above current usage.</p>}</div>}
      {options.mode==="once"&&<p className="sub">Resume once; let that run finish or reach another limit.</p>}
      {options.mode==="cycles"&&<p className="sub">The final resumed run can finish normally.</p>}
    </div>}
    {error&&<p className="error" role="alert">{error}</p>}
    <div className="dialog-actions"><button ref={cancel} className="secondary-button" disabled={pending} onClick={onCancel}>Cancel</button><button className={"primary-button "+(!start?"danger-button":"")} disabled={pending||(start&&!valid)} onClick={()=>onConfirm(options)}>{start?"Enable auto resume":value.kind==="quit"?"Quit":"Stop monitoring"}</button></div>
  </dialog>;
}
function SettingsPage({state,busy,onTheme,onAwake}:{state:Snapshot;busy:boolean;onTheme:(theme:Theme)=>void;onAwake:(enabled:boolean)=>void}){
  return <div className="settings-page">
    <section><h2>Appearance</h2><div className="settings-row"><div><strong>Theme</strong><p className="muted">Match your system or choose a theme.</p></div><select className="theme-select" aria-label="Theme" value={state.theme} disabled={busy} onChange={e=>onTheme(e.target.value as Theme)}><option value="system">System</option><option value="light">Light</option><option value="dark">Dark</option></select></div></section>
    <section><h2>Power</h2><div className="settings-row"><div><strong>Keep awake</strong><p className="muted">Prevent automatic system sleep while Toolkit is running, including in the tray. Your display can still turn off.</p></div><button role="switch" className={"switch "+(state.keepAwake?"on":"")} aria-label="Keep awake" aria-checked={state.keepAwake} disabled={busy} onClick={()=>onAwake(!state.keepAwake)}><span/></button></div>
    <p className={"power-status "+(state.powerError?"error":"muted")} role="status"><span className={"dot "+(state.powerError?"red":state.awakeActive?"green":"")}/>{state.powerError?"Sleep prevention error: "+state.powerError:state.awakeActive?"Sleep prevention active":state.keepAwake?"Sleep prevention not active":"Normal system power settings"}</p>
    <p className="muted settings-note">Does not prevent manual sleep, shutdown or lid-close policies. May increase battery use. Quit Toolkit to release sleep prevention.</p>
    {state.powerError&&<button className="secondary-button" disabled={busy} onClick={()=>onAwake(state.keepAwake)}>Retry</button>}</section>
  </div>;
}
function App() {
  const [page,setPage]=useState<"home"|"settings">("home");
  const [s,setS]=useState(initial),[now,setNow]=useState(Date.now()),[busy,setBusy]=useState(false),[actionError,setActionError]=useState(""),[showActivity,setShowActivity]=useState(false);
  const [confirmation,setConfirmation]=useState<Confirmation|null>(null),[notice,setNotice]=useState(""),[failedLink,setFailedLink]=useState<string|null>(null);
  useEffect(()=>{
    const unsub=window.toolkit.subscribe(setS);
    const unsubConfirm=window.toolkit.onConfirm(kind=>setConfirmation({kind}));
    window.toolkit.snapshot().then(setS).catch(e=>setActionError(String(e)));
    const timer=setInterval(()=>setNow(Date.now()),1000);
    return ()=>{unsub();unsubConfirm();clearInterval(timer);};
  },[]);
  async function act(fn:()=>Promise<Snapshot>) {
    if (busy) return; setBusy(true); setActionError("");
    try { setS(await fn()); } catch(e) { setActionError(e instanceof Error?e.message:String(e)); } finally { setBusy(false); }
  }
  async function openGoal(id: string) {
    setNotice("");setFailedLink(null);
    try { await window.toolkit.openGoal(id); }
    catch { setNotice("Could not open this goal in Codex. You can copy its deep link instead.");setFailedLink(id); }
  }
  async function copyLink(id: string) {
    try { await window.toolkit.copyGoalLink(id);setNotice("Goal link copied.");setFailedLink(null); }
    catch(e) { setNotice(e instanceof Error?e.message:String(e)); }
  }
  const [settingsError,setSettingsError]=useState("");
  async function showSettings(id:string){
    if(busy)return;
    setBusy(true);setActionError("");setSettingsError("");
    try{const {goal,current}=await window.toolkit.settingsContext(id);setConfirmation({kind:"start",goal,current});}
    catch(e){setActionError(String(e));}
    finally{setBusy(false);}
  }
  async function confirmAction(options:WatchOptions) {
    if(!confirmation||busy)return;
    const selected=confirmation;
    if(selected.kind==="quit"){setConfirmation(null);void window.toolkit.quit().catch(e=>setActionError(String(e)));return;}
    if(selected.kind==="stop"){setConfirmation(null);void act(()=>window.toolkit.stop());return;}
    setBusy(true);setSettingsError("");
    try{setS(await window.toolkit.start(selected.goal.id,options));setConfirmation(null);}
    catch(e){setSettingsError(String(e));}
    finally{setBusy(false);}
  }
  const sorted=[...s.goals].sort((a,b)=>Number(b.goalStatus==="usageLimited")-Number(a.goalStatus==="usageLimited"));
  return <main className="app">
    <header><div className="brand"><img className="mark" src="./logo.svg" alt="" width="36" height="36"/><div><h1>Codex Toolkit</h1><div className="connection"><span className={"dot "+(s.connected?"green":"")}/>{s.connected?"Connected":s.refreshing?"Connecting":"Disconnected"}</div></div></div><div className="header-actions"><button className="icon-button" title="Refresh all goals" aria-label="Refresh all goals" hidden={page==="settings"} disabled={s.refreshing||busy} onClick={()=>void act(()=>window.toolkit.refresh())}><span className={s.refreshing?"spin":""}><Icon kind="refresh"/></span></button><button className="icon-button" title={page==="home"?"Settings":"Back to home"} aria-label={page==="home"?"Settings":"Back to home"} onClick={()=>{setPage(p=>p==="home"?"settings":"home");setActionError("");}}>{page==="home"?<svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="3"/><path d="m19.4 15 .1-.2a2 2 0 0 1 1.2-1.1l.3-.1v-3.2l-.3-.1a2 2 0 0 1-1.2-1.1l-.1-.2a2 2 0 0 1 .1-1.6l.1-.3-2.3-2.3-.3.1a2 2 0 0 1-1.6.1l-.2-.1a2 2 0 0 1-1.1-1.2l-.1-.3h-3.2l-.1.3a2 2 0 0 1-1.1 1.2l-.2.1a2 2 0 0 1-1.6-.1l-.3-.1L5.2 7.1l.1.3a2 2 0 0 1 .1 1.6l-.1.2a2 2 0 0 1-1.2 1.1l-.3.1v3.2l.3.1a2 2 0 0 1 1.2 1.1l.1.2a2 2 0 0 1-.1 1.6l-.1.3 2.3 2.3.3-.1a2 2 0 0 1 1.6-.1l.2.1a2 2 0 0 1 1.1 1.2l.1.3H14l.1-.3a2 2 0 0 1 1.1-1.2l.2-.1a2 2 0 0 1 1.6.1l.3.1 2.3-2.3-.1-.3a2 2 0 0 1-.1-1.6Z"/></svg>:<svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M19 12H5m7-7-7 7 7 7"/></svg>}</button></div></header>
    {page==="settings"?<><h1 className="page-title">Settings</h1><SettingsPage state={s} busy={busy} onTheme={value=>void act(()=>window.toolkit.setTheme(value))} onAwake={value=>void act(()=>window.toolkit.setKeepAwake(value))}/>{actionError&&<p role="alert" className="error">{actionError}</p>}</>:<>
    <section className="usage"><div className="section-head"><h2>Usage</h2><span>{s.checkedAt?"Updated "+time(s.checkedAt):"Waiting for data"}</span></div>
      {s.usage.length===0?<p className="muted">No usage data yet.</p>:s.usage.map((u,i)=>{const remaining=remainingPercent(u.usedPercent),exhausted=remaining===0;return <div className={"usage-row"+(exhausted?" exhausted":"")} key={i}>
        <div className="line"><span>{u.windowDurationMins===300?"5-hour limit":u.windowDurationMins===10080?"Weekly limit":u.windowDurationMins+" min limit"}</span><strong>{remaining}% left</strong></div>
        <div className={"meter"+(exhausted?" exhausted-meter":"")} role="progressbar" aria-label={u.windowDurationMins+" minute remaining allowance"} aria-valuemin={0} aria-valuemax={100} aria-valuenow={remaining}><div className="fill" style={{width:remaining+"%"}}/></div>
        <div className="sub" title={new Date(u.resetsAt*1000).toLocaleString()}>{exhausted?"Limit reached · ":""}{relative(u.resetsAt,now)}</div>
      </div>;})}
    </section>
    <section className="goals"><div className="section-head"><h2>Auto resume</h2><span>{s.watcher?"1 monitored":"Not monitoring"}</span></div>
      <p className="muted intro">Pick a goal to resume when usage resets.</p>
      {s.refreshing&&!s.goals.length?<p className="empty">Scanning local sessions…</p>:!s.goals.length?<p className="empty">No persisted goals found. Refresh after creating one in Codex.</p>:sorted.map(g=>{
        const on=s.watcher?.id===g.id,eligible=["active","usageLimited"].includes(g.goalStatus);
        return <article className="goal" key={g.id}><div className="goal-content"><button className="goal-link" title={"Open "+g.title+" in Codex"} aria-label={"Open "+g.title+" in Codex"} onClick={()=>void openGoal(g.id)}><span className="goal-title">{g.title}</span><svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M7 17 17 7M7 7h10v10"/></svg></button><div className="sub"><span className={"dot "+(["usageLimited","budgetLimited","blocked"].includes(g.goalStatus)?"red":g.goalStatus==="active"?"green":"")}/>{names[g.goalStatus]??g.goalStatus}{g.tokensUsed!=null?" · "+fmt.format(g.tokensUsed)+" tokens":""}</div>{on&&<><p className="watch-message">{s.watcher?.message}</p><p className="sub">{s.watcher?.options.model||"Current model"} · {s.watcher?.options.mode==="weekly"?"Weekly cap "+s.watcher.options.weeklyCap+"%":s.watcher?.options.mode==="cycles"?s.watcher.options.maxResumes+" resumes":s.watcher?.options.mode==="once"?"Resume once":"Until complete"}</p></>}</div>
        <button role="switch" className={"switch "+(on?"on":"")} aria-checked={on} aria-label={(on?"Stop monitoring ":"Monitor ")+g.title} disabled={busy||(!on&&(!eligible||!!s.watcher||!s.connected||s.refreshing))} onClick={()=>on?setConfirmation({kind:"stop"}):void showSettings(g.id)}><span/></button></article>;
      })}
      {s.scanCount>0&&<p className="sub scan">{s.scanCount} sessions scanned · {s.goals.length} goals</p>}
      {notice&&<div className="notice" role="status"><span>{notice}</span>{failedLink&&<button className="secondary-button" onClick={()=>void copyLink(failedLink)}>Copy link</button>}<button className="notice-dismiss" aria-label="Dismiss message" onClick={()=>{setNotice("");setFailedLink(null);}}>×</button></div>}
      {(s.error||actionError)&&<p role="alert" className="error">{actionError||s.error}</p>}
    </section>
    <section className="activity"><button className="activity-head" onClick={()=>setShowActivity(!showActivity)} aria-expanded={showActivity}><h2>Activity</h2><span className={showActivity?"rotate":""}><Icon kind="chevron"/></span></button>
      {showActivity?<div className="log">{s.activity.length?s.activity.map((a,i)=><div className="log-row" key={a.time+"-"+i}><time>{time(a.time)}</time><span>{a.message}</span></div>):<p className="muted">No activity yet.</p>}</div>:<p className="sub last">{s.activity[0]?.message??"No activity yet."}</p>}
    </section>
    </>}
    {confirmation&&<ConfirmDialog key={confirmation.kind==="start"?confirmation.goal.id:confirmation.kind} value={confirmation} state={s} current={confirmation.kind==="start"?confirmation.current:undefined} pending={busy} error={confirmation.kind==="start"?settingsError:""} onCancel={()=>{if(!busy)setConfirmation(null);}} onConfirm={confirmAction}/>}
    <footer><span><span className="dot"/>Local utility · v0.1.0</span><span title={s.awakeActive?"System sleep prevention active":"System sleep prevention inactive"}>{s.awakeActive?"Keep awake · ":""}Close to tray</span></footer>
  </main>;
}
createRoot(document.getElementById("root")!).render(<App/>);
