import { app, BrowserWindow, Tray, Menu, nativeImage, ipcMain, dialog, shell, clipboard, nativeTheme } from "electron";
import { join } from "node:path";
import { Rpc } from "../src/rpc.ts";
import { discoverGoals } from "../src/discover-goals.ts";
import { watchGoal } from "../src/watcher.ts";
import { acquireWatchLock } from "../src/watch-lock.ts";
import { codexThreadUrl } from "../src/thread-link.ts";
import { listModels, validateOptions, type ModelOption, type WatchOptions } from "../src/watch-options.ts";
import { readFileSync, writeFileSync, renameSync } from "node:fs";
import { isTheme, type Theme } from "../src/theme.ts";
import { readCurrentModel } from "../src/current-model.ts";

type Goal = { id: string; title: string; goalStatus: string; tokensUsed: number | null };
type UsageWindow = { usedPercent: number; windowDurationMins: number; resetsAt: number };
let win: BrowserWindow | null = null;
let tray: Tray | null = null;
let settingsWindow: BrowserWindow|null=null;
let settingsGoalId:string|null=null;
let settingsReader:Rpc|null=null;
let theme:Theme="system";
let quitting = false;
let finished = false;
let refreshing = false;
let connected = false;
let error = "";
let scanCount = 0;
let models: ModelOption[]=[];
let modelError="";
let preferences: Record<string,WatchOptions>={};
let goals: Goal[] = [];
let usage: UsageWindow[] = [];
let checkedAt: number | null = null;
let activity: { time: number; message: string }[] = [];
let active: { id: string; abort: AbortController; rpc: Rpc; done: Promise<void>; message: string; options:WatchOptions } | null = null;
let reading: Rpc | null = null;
let refreshTask: Promise<void> | null = null;
let timer: ReturnType<typeof setInterval> | undefined;

function preferencePath(){return join(app.getPath("userData"),"goal-preferences.json");}
function loadPreferences(){
  try{const raw=JSON.parse(readFileSync(preferencePath(),"utf8"));for(const [id,value] of Object.entries(raw)){try{codexThreadUrl(id);preferences[id]=validateOptions(value);}catch{/* Ignore invalid entry. */}}}catch{/* Missing preferences never arm a watcher. */}
}
function savePreference(id:string,options:WatchOptions){
  const next={...preferences,[id]:options},path=preferencePath();
  writeFileSync(path+".tmp",JSON.stringify(next,null,2),{mode:0o600});renameSync(path+".tmp",path);preferences=next;
}
function loadTheme(){
  try{const value=JSON.parse(readFileSync(join(app.getPath("userData"),"appearance.json"),"utf8")).theme;if(isTheme(value))theme=value;}catch{/* System is the default. */}
  nativeTheme.themeSource=theme;
}
function setTheme(value:unknown){
  if(!isTheme(value))throw new Error("Invalid theme.");
  const path=join(app.getPath("userData"),"appearance.json");
  writeFileSync(path+".tmp",JSON.stringify({theme:value}),{mode:0o600});renameSync(path+".tmp",path);
  theme=value;nativeTheme.themeSource=value;syncWindowTheme();publish();return snapshot();
}
function syncWindowTheme(){
  const color=nativeTheme.shouldUseDarkColors?"#171819":"#f9f9fa";
  for(const w of [win,settingsWindow])if(w&&!w.isDestroyed())w.setBackgroundColor(color);
}
function snapshot() {
  return { connected, refreshing, error, scanCount, goals, usage, checkedAt, activity, models, modelError, preferences, theme,
    watcher: active ? { id: active.id, message: active.message, options:active.options } : null };
}
function publish() {
  for(const w of [win,settingsWindow])if(w&&!w.isDestroyed())w.webContents.send("toolkit:update",snapshot());
}
function log(message: string) {
  activity = [{ time: Date.now(), message }, ...activity].slice(0, 100);
  publish();
}
function describe(err: unknown) { return err instanceof Error ? err.message : "Unexpected error"; }

function refresh(full: boolean): Promise<void> {
  if (quitting) return Promise.resolve();
  if (refreshTask) return refreshTask;
  refreshing = true; publish();
  refreshTask = (async () => {
    let client: Rpc | null = null;
    try {
      client = new Rpc(); reading = client;
      await client.init();
      const response = await client.call("account/rateLimits/read");
      const bucket = response?.rateLimitsByLimitId?.codex ?? response?.rateLimits;
      if (bucket?.limitId !== "codex") throw new Error("Codex usage bucket unavailable.");
      usage = [bucket.primary, bucket.secondary].filter(w =>
        w && Number.isFinite(w.usedPercent) && Number.isFinite(w.resetsAt) && Number.isFinite(w.windowDurationMins)
      );
      if (!usage.length) throw new Error("No usage windows returned.");
      connected = true; error = ""; checkedAt = Date.now(); publish();
      if (full) {
        try{models=await listModels((method,params)=>client!.call(method,params));modelError="";}
        catch(err){models=[];modelError=describe(err);}
        publish();
        const result = await discoverGoals((method, params) => client!.call(method, params));
        goals = result.rows; scanCount = result.scanned;
        log("Scanned " + scanCount + " sessions; found " + goals.length + " goals.");
      } else {
        const next: Goal[] = [];
        for (const row of goals) {
          const result = await client.call("thread/goal/get", { threadId: row.id });
          if (!result || !Object.hasOwn(result, "goal")) throw new Error("Unsupported goal response.");
          if (result.goal) next.push({ ...row, goalStatus: result.goal.status, tokensUsed: result.goal.tokensUsed ?? null });
        }
        goals = next;
      }
    } catch (err) {
      if (!quitting) { connected = false; error = describe(err); }
    } finally {
      if (client) await client.closeAndWait();
      reading = null; refreshing = false; refreshTask = null; publish();
    }
  })();
  return refreshTask;
}
async function start(id: string,input:unknown) {
  const options=validateOptions(input,models);
  if (quitting || !win || active || refreshing || !connected) throw new Error("A watcher is running, or data is unavailable.");
  const row = goals.find(g => g.id === id);
  if (!row || !["active", "usageLimited"].includes(row.goalStatus)) throw new Error("Goal is not eligible.");
  // The trusted local renderer shows the explicit in-app confirmation before invoking this action.
  const release = acquireWatchLock();
  try{savePreference(id,options);}catch(err){release();throw err;}
  let rpc: Rpc;
  try { rpc = new Rpc(); } catch (err) { release(); throw err; }
  const run = { id, abort: new AbortController(), rpc, done: Promise.resolve(), message: "Connecting…", options };
  active = run;
  run.done = (async () => {
    try {
      await rpc.init();
      await watchGoal(rpc, id, true, run.abort.signal, message => {
        run.message = message; log(message);
      },options);
    } catch (err) {
      if (!run.abort.signal.aborted) log("Watcher stopped: " + describe(err));
    } finally {
      await rpc.closeAndWait();
      try { release(); } catch (err) { log("Lock cleanup failed: " + describe(err)); }
      if (active === run) active = null;
      publish();
    }
  })();
  publish();
  return snapshot();
}
async function stop() {
  const run = active;
  if (!run) return snapshot();
  run.abort.abort(); run.rpc.close();
  await run.done;
  log("Monitoring stopped.");
  return snapshot();
}
function requireWindow(event: Electron.IpcMainInvokeEvent) {
  if (quitting || !win || event.sender !== win.webContents || event.senderFrame !== win.webContents.mainFrame)
    throw new Error("Untrusted IPC sender");
}
function showWindow() {
  if (win && !win.isDestroyed()) { win.show(); win.focus(); }
}
function createWindow() {
  win = new BrowserWindow({
    width: 440, height: 680, minWidth: 370, minHeight: 490, show: false,
    icon: toolkitIcon(64, true), title: "Codex Toolkit", backgroundColor: nativeTheme.shouldUseDarkColors?"#171819":"#f9f9fa", autoHideMenuBar: true,
    webPreferences: { preload: join(__dirname, "preload.cjs"), contextIsolation: true, nodeIntegration: false, sandbox: true }
  });
  win.webContents.setWindowOpenHandler(() => ({ action: "deny" }));
  win.webContents.on("will-navigate", event => event.preventDefault());
  win.webContents.session.setPermissionRequestHandler((_wc, _permission, callback) => callback(false));
  win.on("close", event => { if (!quitting) { event.preventDefault(); win?.hide(); } });
  win.once("ready-to-show", showWindow);
  void win.loadFile(join(__dirname, "index.html"));
}
function requireSettings(event:Electron.IpcMainInvokeEvent){
  if(quitting||!settingsWindow||settingsWindow.isDestroyed()||event.sender!==settingsWindow.webContents||event.senderFrame!==settingsWindow.webContents.mainFrame||!settingsGoalId)throw new Error("Untrusted settings sender.");
  return settingsGoalId;
}
function openSettings(id:unknown){
  codexThreadUrl(id);
  if(quitting||!win||active||!connected||refreshing)throw new Error("A watcher is running, or data is unavailable.");
  const row=goals.find(g=>g.id===id);
  if(!row||!["active","usageLimited"].includes(row.goalStatus))throw new Error("Goal is not eligible.");
  if(settingsWindow&&!settingsWindow.isDestroyed()){settingsWindow.show();settingsWindow.focus();return;}
  const child=new BrowserWindow({width:430,height:650,minWidth:365,minHeight:450,show:false,parent:win,modal:false,autoHideMenuBar:true,title:"Auto resume settings",icon:toolkitIcon(64,true),backgroundColor:nativeTheme.shouldUseDarkColors?"#171819":"#f9f9fa",webPreferences:{preload:join(__dirname,"preload.cjs"),contextIsolation:true,nodeIntegration:false,sandbox:true}});
  settingsWindow=child;settingsGoalId=row.id;
  child.webContents.setWindowOpenHandler(()=>({action:"deny"}));
  child.webContents.on("will-navigate",e=>e.preventDefault());
  child.once("ready-to-show",()=>{if(!child.isDestroyed()){child.show();child.focus();}});
  child.on("closed",()=>{if(settingsWindow===child){settingsReader?.close();settingsWindow=null;settingsGoalId=null;}});
  void child.loadFile(join(__dirname,"index.html"),{query:{view:"resume-settings"}}).catch(err=>{log("Settings window failed: "+describe(err));if(!child.isDestroyed())child.close();});
}
async function settingsContext(event:Electron.IpcMainInvokeEvent){
  const id=requireSettings(event);
  const row=goals.find(g=>g.id===id);
  if(!row)throw new Error("Goal is no longer available.");
  if(settingsReader)throw new Error("Settings are already loading.");
  const rpc=new Rpc();settingsReader=rpc;
  try{
    await rpc.init();
    const result=await rpc.call("thread/read",{threadId:id,includeTurns:false});
    if(result?.thread?.id!==id)throw new Error("Thread metadata unavailable.");
    const current=readCurrentModel(result.thread);
    return {goal:row,current,state:snapshot()};
  }finally{await rpc.closeAndWait();if(settingsReader===rpc)settingsReader=null;}
}
function toolkitIcon(size: number, tile: boolean) {
  // Same original terminal mark as logo.svg; rasterize for native window/tray APIs.
  const pixels = Buffer.alloc(size * size * 4);
  const distance = (x: number, y: number, ax: number, ay: number, bx: number, by: number) => {
    const dx=bx-ax, dy=by-ay;
    const t=Math.max(0,Math.min(1,((x-ax)*dx+(y-ay)*dy)/(dx*dx+dy*dy)));
    return Math.hypot(x-ax-t*dx,y-ay-t*dy);
  };
  for (let y=0;y<size;y++) for(let x=0;x<size;x++) {
    const px=(x+.5)*64/size, py=(y+.5)*64/size;
    const edge=Math.hypot(Math.max(Math.abs(px-32)-16,0),Math.max(Math.abs(py-32)-16,0));
    const glyph=Math.min(distance(px,py,17,19,30,32),distance(px,py,30,32,17,45),distance(px,py,36,45,48,45)) < (tile?2.5:4);
    const i=(y*size+x)*4;
    if (tile && edge<=15) { const border=edge>13; pixels[i]=border?66:40; pixels[i+1]=border?64:38; pixels[i+2]=border?60:36; pixels[i+3]=255; }
    if(glyph) { pixels[i]=229;pixels[i+1]=233;pixels[i+2]=228;pixels[i+3]=255; }
  }
  const image=nativeImage.createFromBitmap(pixels,{width:size,height:size});
  if (!tile && process.platform==="darwin") image.setTemplateImage(true);
  return image;
}
function knownThreadUrl(id: unknown) {
  const url=codexThreadUrl(id);
  if (!goals.some(goal=>goal.id===id)) throw new Error("Goal is no longer in the list. Refresh first.");
  return url;
}
function requestConfirmation(kind: "stop" | "quit") {
  showWindow();
  win?.webContents.send("toolkit:confirm",kind);
}
if (!app.requestSingleInstanceLock()) app.quit();
else {
  app.on("second-instance", showWindow);
  app.on("activate", showWindow);
  app.on("window-all-closed", () => {});
  app.on("before-quit", event => {
    if (finished) return;
    event.preventDefault();
    if (quitting) return;
    quitting = true;
    if (timer) clearInterval(timer);
    reading?.close();settingsReader?.close();
    void (async () => { try { await stop(); await refreshTask; } finally { finished = true; app.quit(); } })();
  });
  void app.whenReady().then(() => {
    ipcMain.handle("toolkit:snapshot", e => { requireWindow(e); return snapshot(); });
    ipcMain.handle("toolkit:refresh", async e => { requireWindow(e); await refresh(true); return snapshot(); });
    ipcMain.handle("toolkit:theme",(e,value:unknown)=>{requireWindow(e);return setTheme(value);});
    ipcMain.handle("toolkit:open-settings",(e,id:unknown)=>{requireWindow(e);openSettings(id);});
    ipcMain.handle("toolkit:settings-context",settingsContext);
    ipcMain.handle("toolkit:close-settings",e=>{requireSettings(e);settingsWindow?.close();});
    ipcMain.handle("toolkit:start",async(e,id:unknown,options:unknown)=>{
      const expected=requireSettings(e);
      if(id!==expected)throw new Error("Settings goal mismatch.");
      const parsed=validateOptions(options,models);
      if(!parsed.model||!parsed.effort)throw new Error("Select a model and reasoning effort.");
      const result=await start(expected,parsed);
      settingsWindow?.close();return result;
    });
    ipcMain.handle("toolkit:stop", async e => { requireWindow(e); return stop(); });
    ipcMain.handle("toolkit:open-goal", async (e, id: unknown) => {
      requireWindow(e);
      await shell.openExternal(knownThreadUrl(id));
    });
    ipcMain.handle("toolkit:copy-goal-link", (e, id: unknown) => {
      requireWindow(e); clipboard.writeText(knownThreadUrl(id));
    });
    ipcMain.handle("toolkit:quit", e => { requireWindow(e); app.quit(); });
    loadPreferences();loadTheme();nativeTheme.on("updated",syncWindowTheme);
    createWindow();
    tray = new Tray(toolkitIcon(20, false));
    tray.setToolTip("Codex Toolkit");
    tray.setContextMenu(Menu.buildFromTemplate([
      { label: "Open Codex Toolkit", click: showWindow },
      { label: "Stop monitoring", click: () => { if (active) requestConfirmation("stop"); } },
      { type: "separator" },
      { label: "Quit", click: () => { if (active) requestConfirmation("quit"); else app.quit(); } }
    ]));
    tray.on("click", showWindow);
    void refresh(true);
    timer = setInterval(() => { void refresh(false); }, 60000);
  }).catch(err => { dialog.showErrorBox("Codex Toolkit", describe(err)); finished = true; app.quit(); });
}
