type Call = (method: string, params?: object) => Promise<any>;
export async function discoverGoals(call: Call, signal?: AbortSignal) {
  const rows: { id: string; title: string; goalStatus: string; tokensUsed: number | null }[] = [];
  const seen = new Set<string>();
  const cursors = new Set<string>();
  let cursor: string | undefined;
  let scanned = 0;
  do {
    signal?.throwIfAborted();
    const page = await call("thread/list", {
      limit: 50, sortKey: "updated_at", sourceKinds: ["cli", "vscode", "appServer"],
      currentAccountOnly: true, ...(cursor ? { cursor } : {})
    });
    if (!Array.isArray(page?.data)) throw new Error("Invalid thread/list response");
    for (const thread of page.data) {
      signal?.throwIfAborted();
      if (typeof thread.id !== "string") throw new Error("Invalid thread ID");
      if (seen.has(thread.id)) continue;
      seen.add(thread.id);
      const result = await call("thread/goal/get", { threadId: thread.id });
      if (!result || !Object.hasOwn(result, "goal")) throw new Error("Unsupported goal response");
      scanned++;
      if (result.goal == null) continue;
      if (typeof result.goal.status !== "string") throw new Error("Unsupported goal status");
      rows.push({ id: thread.id, title: thread.name ?? "(untitled)", goalStatus: result.goal.status, tokensUsed: result.goal.tokensUsed ?? null });
    }
    cursor = page.nextCursor ?? undefined;
    if (cursor !== undefined) {
      if (typeof cursor !== "string" || !cursor || cursors.has(cursor)) throw new Error("Invalid or repeated pagination cursor");
      cursors.add(cursor);
    }
  } while (cursor);
  return { scanned, rows };
}
