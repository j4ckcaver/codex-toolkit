# Desktop development

Requires Node.js 22.18+ and a compatible local Codex executable.

```sh
npm install
npm run desktop
npm test
```

The app opens a compact window and reads real Codex usage and persisted goals. On launch and manual refresh it scans all sessions; every minute it refreshes usage and the known goals. The app starts read-only. Use the switch and confirm the custom in-app dialog to opt in to live monitoring for one goal. Closing the window hides it to the tray; Quit stops monitoring and closes its server. Start, stop and tray quit (when monitoring) use in-app confirmation dialogs. Click a goal title to open its existing session via the documented codex://threads/<thread-id> deep link. If the OS rejects the link, the UI offers a copy-link fallback; the target app may still fail to navigate on some installations. This does not start or resume a goal. Stopping can interrupt a turn started by the toolkit.

**Do not enable monitoring in the desktop app while any older CLI watcher is running.** Current versions of the CLI and Electron share an exclusive lock at ~/.codex-toolkit/live-watch.lock, but older versions do not use it. If a crash leaves a stale lock, first verify all Toolkit watchers and their app-server children have exited, then manually remove that file. Never remove a live lock.

The desktop app uses React, Electron and esbuild rather than a separate Vite dev server. The main process owns local RPC processes; the renderer uses a restricted preload bridge. No external pages or remote assets. No installation package, auto-start, persistent monitoring, or automatic retry of unknown errors yet. Windows data reads and the CLI waiting state were manually verified; Electron launch and actual goal execution after reset still need live testing. macOS executable discovery may require CODEX_BIN or PATH.

## Goal-specific settings

Choose a model and supported reasoning effort from the live catalog, or keep the existing settings. The selected settings are applied before an eligible automatic resume via thread/settings/update. An unsupported method or model stops the watcher. Modes: until completed, once, maximum resume count, or approximate weekly cap. Counts apply per monitoring run. At the cap, new resumes are blocked; only a goal activated by Toolkit is paused, allowing a current turn to finish. External active goals are not changed. Usage reporting is delayed and account-wide, so the cap is not exact. Preferences are stored per thread in Electron user data, but restart never automatically arms a watcher.

## Appearance and settings window

System is the default theme. The Settings page (gear button) can override it with Light or Dark and stores the choice locally. Auto resume settings opens as a custom modal inside the main window. The selected goal's persisted model and reasoning effort are read using thread/read without loading or activating it; saved scheduling settings are reused, but the model selection defaults to the actual current thread settings. If metadata or catalog entries are missing, choose an available model and reasoning effort explicitly. Cancel or Escape dismisses the modal without enabling monitoring. Stop/quit confirmations also remain in the main window.

Usage indicators show remaining allowance (100 minus the API's usedPercent), with a red exhausted state. The weekly automation cap is still expressed as the percentage consumed, not the remaining percentage.

## Keep awake

Enabled by default; change it under Settings → Power. Electron's main process acquires one prevent-app-suspension power blocker while enabled, including when the window is hidden in the system tray, and releases it on disable or normal quit. This does not request display wakefulness or modify permanent power settings. The display follows the OS timeout. The setting persists locally alongside appearance. It cannot prevent manual sleep, shutdown, reboot, battery exhaustion, or lid-close policies. Check the actual OS behavior on the target device; the indicator reports Electron's blocker state, not a guarantee that the machine is awake.
