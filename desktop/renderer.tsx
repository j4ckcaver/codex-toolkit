import React, { useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import "./styles.css";

type Goal = { id: string; title: string; goalStatus: string; tokensUsed: number | null };
type Usage = { usedPercent: number; windowDurationMins: number; resetsAt: number };
type Snapshot = { connected: boolean; refreshing: boolean; error: string; scanCount: number; goals: Goal[];
  usage: Usage[]; checkedAt: number | null; activity: { time: number; message: string }[];
  watcher: { id: string; message: string } | null };
declare global { interface Window { toolkit: {
  snapshot(): Promise<Snapshot>; refresh(): Promise<Snapshot>; start(id: string): Promise<Snapshot>; stop(): Promise<Snapshot>;
  subscribe(cb: (s: Snapshot) => void): () => void;
} } }
const initial: Snapshot = { connected:false, refreshing:true, error:"",scanCount:0,goals:[],usage:[],checkedAt:null,activity:[],watcher:null };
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
function App() {
  const [s,setS]=useState(initial),[now,setNow]=useState(Date.now()),[busy,setBusy]=useState(false),[actionError,setActionError]=useState(""),[showActivity,setShowActivity]=useState(false);
  useEffect(()=>{
    const unsub=window.toolkit.subscribe(setS);
    window.toolkit.snapshot().then(setS).catch(e=>setActionError(String(e)));
    const timer=setInterval(()=>setNow(Date.now()),1000);
    return ()=>{unsub();clearInterval(timer);};
  },[]);
  async function act(fn:()=>Promise<Snapshot>) {
    if (busy) return; setBusy(true); setActionError("");
    try { setS(await fn()); } catch(e) { setActionError(e instanceof Error?e.message:String(e)); } finally { setBusy(false); }
  }
  const sorted=[...s.goals].sort((a,b)=>Number(b.goalStatus==="usageLimited")-Number(a.goalStatus==="usageLimited"));
  return <main className="app">
    <header><div className="brand"><span className="mark"><Icon kind="terminal"/></span><div><h1>Codex Toolkit</h1><div className="connection"><span className={"dot "+(s.connected?"green":"")}/>{s.connected?"Connected":s.refreshing?"Connecting":"Disconnected"}</div></div></div><button className="icon-button" title="Refresh all goals" aria-label="Refresh all goals" disabled={s.refreshing||busy} onClick={()=>void act(()=>window.toolkit.refresh())}><span className={s.refreshing?"spin":""}><Icon kind="refresh"/></span></button></header>
    <section className="usage"><div className="section-head"><h2>Usage</h2><span>{s.checkedAt?"Updated "+time(s.checkedAt):"Waiting for data"}</span></div>
      {s.usage.length===0?<p className="muted">No usage data yet.</p>:s.usage.map((u,i)=><div className="usage-row" key={i}>
        <div className="line"><span>{u.windowDurationMins===300?"5-hour limit":u.windowDurationMins===10080?"Weekly limit":u.windowDurationMins+" min limit"}</span><strong>{u.usedPercent}%</strong></div>
        <div className="meter" role="progressbar" aria-label={u.windowDurationMins+" minute usage"} aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.max(0,Math.min(100,u.usedPercent))}><div className={"fill "+(u.usedPercent>=100?"full":"")} style={{width:Math.max(0,Math.min(100,u.usedPercent))+"%"}}/></div>
        <div className="sub" title={new Date(u.resetsAt*1000).toLocaleString()}>{relative(u.resetsAt,now)}</div>
      </div>)}
    </section>
    <section className="goals"><div className="section-head"><h2>Auto resume</h2><span>{s.watcher?"1 monitored":"Not monitoring"}</span></div>
      <p className="muted intro">Pick a goal to resume when usage resets.</p>
      {s.refreshing&&!s.goals.length?<p className="empty">Scanning local sessions…</p>:!s.goals.length?<p className="empty">No persisted goals found. Refresh after creating one in Codex.</p>:sorted.map(g=>{
        const on=s.watcher?.id===g.id,eligible=["active","usageLimited"].includes(g.goalStatus);
        return <article className="goal" key={g.id}><div className="goal-content"><div className="goal-title" title={g.title}>{g.title}</div><div className="sub"><span className={"dot "+(g.goalStatus==="usageLimited"?"amber":g.goalStatus==="active"?"green":"")}/>{names[g.goalStatus]??g.goalStatus}{g.tokensUsed!=null?" · "+fmt.format(g.tokensUsed)+" tokens":""}</div>{on&&<p className="watch-message">{s.watcher?.message}</p>}</div>
        <button role="switch" className={"switch "+(on?"on":"")} aria-checked={on} aria-label={(on?"Stop monitoring ":"Monitor ")+g.title} disabled={busy||(!on&&(!eligible||!!s.watcher||!s.connected||s.refreshing))} onClick={()=>void act(on?()=>window.toolkit.stop():()=>window.toolkit.start(g.id))}><span/></button></article>;
      })}
      {s.scanCount>0&&<p className="sub scan">{s.scanCount} sessions scanned · {s.goals.length} goals</p>}
      {(s.error||actionError)&&<p role="alert" className="error">{actionError||s.error}</p>}
    </section>
    <section className="activity"><button className="activity-head" onClick={()=>setShowActivity(!showActivity)} aria-expanded={showActivity}><h2>Activity</h2><span className={showActivity?"rotate":""}><Icon kind="chevron"/></span></button>
      {showActivity?<div className="log">{s.activity.length?s.activity.map((a,i)=><div className="log-row" key={a.time+"-"+i}><time>{time(a.time)}</time><span>{a.message}</span></div>):<p className="muted">No activity yet.</p>}</div>:<p className="sub last">{s.activity[0]?.message??"No activity yet."}</p>}
    </section>
    <footer><span><span className="dot"/>Local utility · v0.1.0</span><span>Close to tray</span></footer>
  </main>;
}
createRoot(document.getElementById("root")!).render(<App/>);
