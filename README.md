<img src="desktop/logo.svg" width="64" alt="Codex Toolkit logo" />

# Codex Toolkit

**A little more control over your Codex workflows.**

![License: MIT](https://img.shields.io/badge/license-MIT-lightgrey)
![Status: Early development](https://img.shields.io/badge/status-early%20development-lightgrey)

Codex Toolkit is an independent, open-source desktop utility for extending the Codex developer experience. The goal is to make long-running tasks easier to monitor and manage without introducing another complicated workspace.

> **Project status:** Early development. A desktop development build and experimental CLI are available. Windows usage reads, goal discovery and the waiting state have been manually verified; actual resume and Electron runtime are not yet verified.

## Why?

Long-running Codex goals can stop when an account reaches its usage limit. Instead of repeatedly checking when capacity becomes available, Codex Toolkit aims to monitor explicitly selected goals and resume them once the applicable limits reset.

The toolkit will respect existing usage limits and approval policies. It is not a way to increase or bypass Codex quotas.

## Roadmap

### v0.1 — Auto Resume

- [x] Discover local Codex sessions and their goal state (Windows CLI verified).
- [x] Read available usage windows and reset times (Windows CLI verified).
- [ ] Opt in to monitoring individual goals.
- [ ] Resume the original session only after a confirmed quota reset.
- [ ] Repeat when another usage limit is reached.
- [ ] Stop monitoring completed, cleared, manually paused or unselected goals.
- [ ] Prevent concurrent duplicate turns and preserve approval requirements.
- [ ] Persist monitoring preferences locally and recover safely after restart.
- [ ] Provide a compact desktop window, tray controls and activity history.
- [ ] Validate compatibility on macOS and Windows.

### Beyond v0.1

Session management, usage insights, notifications and additional workflow utilities may be added as separate modules. The core should remain independent of the desktop UI.

## Try the desktop app

```sh
git clone https://github.com/j4ckcaver/codex-toolkit.git
cd codex-toolkit
npm install
npm run desktop
```

The app opens read-only. An in-app confirmation is required to monitor a goal. Do not enable a desktop watcher while an older CLI watcher is running. Click a goal title to open its existing Codex session. Configure the next-resume model, reasoning effort, maximum resume count or approximate weekly usage cap per goal in an in-app settings modal. The current thread model is selected automatically when available. System, Light and Dark appearance modes and a default-on Keep Awake option are available in Settings. Keep Awake prevents automatic sleep without keeping the display on. Closing the window hides it in the tray; quitting stops monitoring. See [desktop development](docs/desktop.md) for limitations.

## Try the CLI proof of concept

Requires Node.js 22.18 or later and a current Codex CLI with Goals enabled, signed in with ChatGPT.

```sh
git clone https://github.com/j4ckcaver/codex-toolkit.git
cd codex-toolkit
npm run toolkit -- status
npm run toolkit -- sessions
npm run toolkit -- goals
npm run toolkit -- goal THREAD_ID
npm run toolkit -- watch THREAD_ID
```

These commands do not activate goals. After validating the read-only integration, you can explicitly enable experimental auto-resume using `npm run toolkit -- watch THREAD_ID --apply`. Start before the quota resets. The watcher stays running in the terminal and stops on unexpected errors rather than forcing a resume.

See [the PoC guide](docs/poc.md) for prerequisites, tests, ownership limitations and the live-validation checklist.

## Design

The interface is intended to feel like a small system utility, not a second IDE. Open it from the menu bar or system tray, check usage, enable monitoring for a task, and get back to work.

An interactive, dependency-free [UI prototype](design/preview.html) is available in this repository. It uses fictional data and does not connect to Codex.

To try the prototype, clone the repository and open `design/preview.html` in a browser.

```sh
git clone https://github.com/j4ckcaver/codex-toolkit.git
cd codex-toolkit
```

## Proposed architecture

- **Desktop:** Electron, React, TypeScript and esbuild.
- **Core:** A UI-independent Node.js/TypeScript service.
- **Integration:** The official Codex App Server protocol, with version-aware capability detection.
- **Storage:** Local preferences and bounded activity logs; no hosted database.
- **Distribution:** Windows and macOS installers initially, with Linux considered later.

```text
Electron renderer
    |
    | Typed, restricted IPC
    v
Electron main process
    |
    v
Toolkit core
    |-- Session discovery
    |-- Usage monitoring
    |-- Resume scheduler
    |-- Local state
    |
    v
Codex App Server
```

The scheduler will wait for a reported reset time, refresh usage and goal state, and resume only an eligible, user-selected session. It must stop on manual pause, completion, approval requirements, incompatible protocol versions or unresolved session ownership. Unknown errors must not trigger unlimited retries.

Actual protocol support and compatibility with sessions opened in Codex Desktop must be verified before shipping automatic execution. Closing the utility window may leave the tray process running; quitting the application stops monitoring. The machine must be awake for local scheduling to run.

## Privacy and safety

The project is designed to operate locally. It should not collect conversation contents, copy authentication tokens, send telemetry, or change sandbox and approval settings. Automatic actions must be explicit, reversible at the monitoring level, and visible in the local activity log.

## Contributing

Ideas, bug reports and pull requests are welcome. During early development, please open an [issue](https://github.com/j4ckcaver/codex-toolkit/issues) to discuss substantial features or architecture changes.

## References

- [Codex](https://developers.openai.com/codex/)
- [Codex Goals](https://developers.openai.com/cookbook/examples/codex/using_goals_in_codex)
- [Electron](https://www.electronjs.org/)

## License

Released under the [MIT License](LICENSE).

Codex Toolkit is a community project and is not affiliated with, endorsed by, or maintained by OpenAI.
