import { app, BrowserWindow, Tray, Menu, nativeImage, ipcMain, dialog } from "electron";
import { join } from "node:path";
import { Rpc } from "../src/rpc.ts";
import { discoverGoals } from "../src/discover-goals.ts";
import { watchGoal } from "../src/watcher.ts";
import { acquireWatchLock } from "../src/watch-lock.ts";

type Goal = { id: string; title: string; goalStatus: string; tokensUsed: number | null };
type UsageWindow = { usedPercent: number; windowDurationMins: number; resetsAt: number };
let win: BrowserWindow | null = null;
let tray: Tray | null = null;
let quitting = false;
let finished = false;
let refreshing = false;
let connected = false;
let error = "";
let scanCount = 0;
let goals: Goal[] = [];
let usage: UsageWindow[] = [];
let checkedAt: number | null = null;
let activity: { time: number; message: string }[] = [];
let active: { id: string; abort: AbortController; rpc: Rpc; done: Promise<void>; message: string } | null = null;
let reading: Rpc | null = null;
let refreshTask: Promise<void> | null = null;
let timer: ReturnType<typeof setInterval> | undefined;

function snapshot() {
  return { connected, refreshing, error, scanCount, goals, usage, checkedAt, activity,
    watcher: active ? { id: active.id, message: active.message } : null };
}
function publish() {
  if (win && !win.isDestroyed()) win.webContents.send("toolkit:update", snapshot());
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
async function start(id: string) {
  if (quitting || !win || active || refreshing || !connected) throw new Error("A watcher is running, or data is unavailable.");
  const row = goals.find(g => g.id === id);
  if (!row || !["active", "usageLimited"].includes(row.goalStatus)) throw new Error("Goal is not eligible.");
  const answer = await dialog.showMessageBox(win, {
    type: "warning", buttons: ["Cancel", "Enable auto resume"], defaultId: 0, cancelId: 0,
    title: "Enable auto resume?", message: row.title,
    detail: "Toolkit may activate this goal after an observed quota reset. Stop any existing CLI watcher before enabling. Keep the computer awake. Closing the window keeps monitoring; stopping or quitting may interrupt an active turn."
  });
  if (answer.response !== 1 || quitting) return snapshot();
  if (active || refreshing || !connected) throw new Error("State changed; try again.");
  const release = acquireWatchLock();
  let rpc: Rpc;
  try { rpc = new Rpc(); } catch (err) { release(); throw err; }
  const run = { id, abort: new AbortController(), rpc, done: Promise.resolve(), message: "Connecting…" };
  active = run;
  run.done = (async () => {
    try {
      await rpc.init();
      await watchGoal(rpc, id, true, run.abort.signal, message => {
        run.message = message; log(message);
      });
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
    title: "Codex Toolkit", backgroundColor: "#171819", autoHideMenuBar: true,
    webPreferences: { preload: join(__dirname, "preload.cjs"), contextIsolation: true, nodeIntegration: false, sandbox: true }
  });
  win.webContents.setWindowOpenHandler(() => ({ action: "deny" }));
  win.webContents.on("will-navigate", event => event.preventDefault());
  win.webContents.session.setPermissionRequestHandler((_wc, _permission, callback) => callback(false));
  win.on("close", event => { if (!quitting) { event.preventDefault(); win?.hide(); } });
  win.once("ready-to-show", showWindow);
  void win.loadFile(join(__dirname, "index.html"));
}
function trayIcon() {
  // A simple original terminal glyph, rendered locally as BGRA pixels.
  const n = 16; const pixels = Buffer.alloc(n*n*4);
  const point = (x: number, y: number) => {
    const i = (y*n+x)*4; pixels[i]=pixels[i+1]=pixels[i+2]=240; pixels[i+3]=255;
  };
  for (let i=0;i<4;i++) { point(3+i,4+i); point(6-i,8+i); }
  for(let x=8;x<=12;x++) point(x,11);
  const image = nativeImage.createFromBitmap(pixels, {width:n,height:n});
  if (process.platform === "darwin") image.setTemplateImage(true);
  return image;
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
    reading?.close();
    void (async () => { try { await stop(); await refreshTask; } finally { finished = true; app.quit(); } })();
  });
  void app.whenReady().then(() => {
    ipcMain.handle("toolkit:snapshot", e => { requireWindow(e); return snapshot(); });
    ipcMain.handle("toolkit:refresh", async e => { requireWindow(e); await refresh(true); return snapshot(); });
    ipcMain.handle("toolkit:start", async (e, id: unknown) => {
      requireWindow(e); if (typeof id !== "string" || !/^[a-f0-9-]{36}$/i.test(id)) throw new Error("Invalid goal ID");
      return start(id);
    });
    ipcMain.handle("toolkit:stop", async e => { requireWindow(e); return stop(); });
    createWindow();
    tray = new Tray(trayIcon());
    tray.setToolTip("Codex Toolkit");
    tray.setContextMenu(Menu.buildFromTemplate([
      { label: "Open Codex Toolkit", click: showWindow },
      { label: "Stop monitoring", click: () => { void stop(); } },
      { type: "separator" },
      { label: "Quit", click: () => app.quit() }
    ]));
    tray.on("click", showWindow);
    void refresh(true);
    timer = setInterval(() => { void refresh(false); }, 60000);
  }).catch(err => { dialog.showErrorBox("Codex Toolkit", describe(err)); finished = true; app.quit(); });
}
