import { spawn, type ChildProcessWithoutNullStreams } from "node:child_process";
import { createInterface } from "node:readline";
import { resolveCodexBinary } from "./codex-binary.ts";

type Pending = { resolve: (value: any) => void; reject: (error: Error) => void; timer: ReturnType<typeof setTimeout> };
export class Rpc {
  private child: ChildProcessWithoutNullStreams;
  private pending = new Map<number, Pending>();
  private nextId = 0;
  private failed: Error | null = null;
  private closing = false;
  private closed: Promise<void>;
  constructor(binary = resolveCodexBinary()) {
    this.child = spawn(binary, ["app-server"], { stdio: "pipe", windowsHide: true });
    this.closed = new Promise(resolve => this.child.once("close", () => resolve()));
    // Never echo server stderr or raw notifications (may contain private conversation data).
    this.child.stderr.resume();
    this.child.on("error", err => this.fail(new Error("Cannot launch Codex: " + err.message)));
    this.child.stdin.on("error", () => this.fail(new Error("Codex stdin closed")));
    this.child.on("exit", code => this.fail(new Error("Codex exited: " + code)));
    createInterface({ input: this.child.stdout }).on("line", line => {
      if (this.closing) return;
      let msg: any;
      try { msg = JSON.parse(line); } catch { this.fail(new Error("Invalid app-server JSON")); return; }
      if (!msg || typeof msg !== "object") { this.fail(new Error("Invalid RPC envelope")); return; }
      if (typeof msg.method === "string" && msg.id != null) {
        // No interactive approvals in the PoC. Never auto-accept a server request.
        this.fail(new Error("Codex requires client interaction (" + msg.method + "). Inspect in Codex."));
        return;
      }
      const p = this.pending.get(msg.id);
      if (!p) return;
      clearTimeout(p.timer);
      this.pending.delete(msg.id);
      if (msg.error) p.reject(new Error("RPC " + msg.error.code + ": " + String(msg.error.message)));
      else if (!Object.hasOwn(msg, "result")) p.reject(new Error("Missing RPC result"));
      else p.resolve(msg.result);
    });
  }
  private fail(err: Error) {
    if (this.failed || this.closing) return;
    this.failed = err;
    for (const p of this.pending.values()) { clearTimeout(p.timer); p.reject(err); }
    this.pending.clear();
    this.child.kill();
  }
  async init() {
    const result = await this.call("initialize", { clientInfo: { name: "codex_toolkit", title: "Codex Toolkit", version: "0.1.0" }, capabilities: { experimentalApi: true } });
    this.child.stdin.write(JSON.stringify({ method: "initialized", params: {} }) + "\n");
    return result;
  }
  call(method: string, params?: object): Promise<any> {
    if (this.failed || this.closing) return Promise.reject(this.failed || new Error("RPC closed"));
    const id = ++this.nextId;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => this.fail(new Error("RPC timed out: " + method + ". No automatic retry.")), 60000);
      this.pending.set(id, { resolve, reject, timer });
      this.child.stdin.write(JSON.stringify({ id, method, ...(params === undefined ? {} : { params }) }) + "\n");
    });
  }
  async closeAndWait() { this.close(); await this.closed; }
  close() {
    if (this.closing) return;
    this.closing = true;
    for (const p of this.pending.values()) { clearTimeout(p.timer); p.reject(new Error("RPC closed")); }
    this.pending.clear();
    this.child.stdin.end();
    const timer = setTimeout(() => this.child.kill(), 3000);
    timer.unref();
  }
}
