# Windows first-run observations

Each app ran on a separate Windows Server 2025 machine with four logical processors. No agent accounts or live prompts were used. **The apps opened on different screens.** The repeat found signs of a new chat in Savrion and a welcome screen in Orca. T3 Code's screen was unclear. None of these screens was independently verified.

## Five minutes after settling

After 150 seconds of settling, we took 60 readings at five-second intervals. RAM is the median private resident memory of the tracked process tree in decimal MB. CPU is its mean share of the whole machine. Use the two runs to see variability within each app. Comparing idle performance requires matched screens and hardware.

| Released build | First RAM | Repeat RAM | First CPU | Repeat CPU |
|---|---:|---:|---:|---:|
| Savrion 0.2.0 | 53.9 MB | 55.4 MB | 0.146% | 0.148% |
| T3 Code 0.1.17 | 154.0 MB | 164.1 MB | 0.112% | 0.124% |
| Orca 1.4.323 | 168.7 MB | 173.5 MB | 0.099% | 0.098% |

Run `node replay-joint.mjs` with Node.js 24 to recalculate the RAM and CPU table offline. The replay checks the native controls and all 360 intervals. The separate window-close observations below come directly from the linked jobs.

[Method](JOINT.md) · [First jobs](https://github.com/savrion-app/desktop-agent-bench/actions/runs/51870556959) · [First data](joint-pilot.json) · [Repeat jobs](https://github.com/savrion-app/desktop-agent-bench/actions/runs/51873785304) · [Repeat data](joint-repeat.json)

## What remained after a window close request

Each cell shows **private resident memory in MB / active processes** in the original Windows job. The clock started when the harness posted one close request. This differs from choosing Quit. All 12 scans began within 64 ms of their target on Windows Server 2025.

| App | A · 10 s | A · 60 s | B · 10 s | B · 60 s |
|---|---:|---:|---:|---:|
| Savrion v0.2.0 | 80.88 / 9 | 36.19 / 9 | 80.63 / 9 | 36.64 / 9 |
| T3 Code v0.1.17 | 38.51 / 2 | 0.00 / 0 | 47.55 / 2 | 0.00 / 0 |
| Orca v1.4.323 | 99.13 / 5 | 99.10 / 5 | 99.41 / 5 | 98.51 / 5 |

Both [run A · 51873548313](https://github.com/savrion-app/desktop-agent-bench/actions/runs/51873548313/attempts/1) and [run B · 51874162953](https://github.com/savrion-app/desktop-agent-bench/actions/runs/51874162953/attempts/1) found Savrion’s original window hidden at the 10-second timeout. Its main process was still running at 60 seconds. The main processes for T3 Code and Orca had exited by 10 seconds. Only T3 Code’s job was empty at 60 seconds. Run B additionally confirmed it stayed empty for at least 250 ms before relaunching it.

These are two first-run observations per app. The scans exclude shared pages and processes outside the job. They cannot establish a memory leak, system-wide memory recovery or equivalent app states.
