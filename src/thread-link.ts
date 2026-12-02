const threadIdPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export function codexThreadUrl(id: unknown): string {
  if (typeof id !== "string" || !threadIdPattern.test(id)) throw new Error("Invalid Codex thread ID.");
  return "codex://threads/" + id;
}
