# Local integration proof of concept

**Experimental.** Requires Node.js 22.18+ and a current Codex CLI with Goals enabled, logged in with ChatGPT. No dependencies to install. Run from the repository root. This is not an Electron app yet.

```sh
npm run toolkit -- status
npm run toolkit -- sessions
npm run toolkit -- goals
npm run toolkit -- goal THREAD_ID
npm run toolkit -- watch THREAD_ID
npm run toolkit -- watch THREAD_ID --apply
npm test
```

The status, sessions, goals and goal commands are read-only. The goals command scans all pages returned by the existing account/session filter and lists persisted goals, including non-active ones. The watch command without --apply is a dry run. The final watch command explicitly allows the toolkit to reopen and activate a selected existing goal **only after** observing a full quota window and subsequently confirming its reset. Run one live watcher at a time. The current CLI and desktop share a lock; older CLI versions do not. See [desktop notes](desktop.md). Keep the terminal and computer awake. Ctrl+C stops the watcher and its child app-server; this can interrupt a goal it is running. No state persists between runs. Start monitoring before the limit resets; already-reset goals are deliberately not activated without observed exhaustion.

The watcher checks once per minute, respects both 5-hour and weekly limits, and stops on unsupported/ambiguous quota, changed goal, ownership conflicts, RPC errors or required client interaction. It does not approve any tools, spend reset credits, send a new prompt, change sandbox/approval settings or retry a failed mutation. It does not use the local SQLite database directly. The local Codex process may itself perform its normal storage maintenance.

On Windows, the toolkit first honors CODEX_BIN, then checks PATH for codex.exe, then searches the local Codex Desktop installation under %LOCALAPPDATA%\\OpenAI\\Codex\\bin (including versioned directories). When multiple versioned binaries are present, it prefers the most recently modified one. If automatic discovery fails, set CODEX_BIN to the actual installed executable (not a .cmd wrapper on Windows). The toolkit uses the normal environment and local Codex configuration, including CODEX_HOME if already set. Never point it at a different user's Codex home.

## Live validation checklist

- Confirm status output matches Codex usage UI.
- Confirm sessions include a known local Desktop task and goal status.
- Run dry watch against a usage-limited goal before its reset.
- Try --apply on a disposable goal only after dry-run validation. Keep the original Codex session closed if it owns the thread; do not defeat its writer lock.
- Confirm a turn actually starts, the goal advances, and a second usage limit is handled.
- Confirm manual pause and completion stop monitoring.
- Confirm approval-required operations do not execute without approval.

Protocol reference: https://developers.openai.com/codex/app-server

Known caveats: thread ownership may prevent reuse of a Desktop session; a successful activation response does not guarantee a turn starts. Account-specific provider checks and protocol compatibility need live verification. No end-to-end compatibility claim is made.
