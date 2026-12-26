# Windows desktop observations

Each app ran on a separate Windows Server 2025 machine with four logical processors. No agent accounts or live prompts were used. **The apps opened on different screens.** The first-run resource pilot and the later draft trials below use different setup steps. Do not combine their measurements.

## T3 Code 0.1.18 follow-up

[T3 Code 0.1.18](https://github.com/pingdotgg/t3code/releases/tag/v0.1.18) added an optional tray setting. Does the app stay running by default on a fresh install? In both trials, **zero tracked processes remained at 10 and 60 seconds** after requesting window close. Both passed the exit check and relaunched. We did not change settings or test a configured tray session. The [tray initializer](https://github.com/pingdotgg/t3code/blob/v0.1.18/apps/desktop/src/window/DesktopTray.ts) checks for an enabled saved preference.

| Separate fresh machines | Installer bytes | App folder bytes | Files | Processes at 10 s / 60 s |
|---|---:|---:|---:|---:|
| [Run A](https://github.com/savrion-app/desktop-agent-bench/actions/runs/51895471903) · [records](t3-51895471903.json) | 435,886,144 | 985,249,088 | 83 | 0 / 0 |
| [Run B](https://github.com/savrion-app/desktop-agent-bench/actions/runs/51895665474) · [records](t3-51895665474.json) | 435,886,144 | 985,249,088 | 83 | 0 / 0 |

The [manual workflow](.github/workflows/t3-update.yml) uses Windows Server 2022 for the prelaunch app folder scan and Server 2025 for the window test. Folder bytes exclude shared runtimes and files elsewhere. The process count covers the app's Windows job. All four window observations had gaps, and none tested input readiness. Comparing a full relaunch with restoring a resident window would be misleading. The original three-app study retains T3 Code 0.1.17.

## Five open scripted chats

### Did every reply grow?

Yes. In the [second Windows run](https://github.com/savrion-app/desktop-agent-bench/actions/runs/51894551619), Savrion 0.2.0 used **128.89 MB median private working set** and **0.365% mean machine CPU** across 15 seconds. The highest sample was 132.92 MB. The installed app ran one built-in fake agent at 0.04× speed. All five replies finished with exactly the expected text.

| Reply length in characters | Chat 1 | Chat 2 | Chat 3 | Chat 4 | Chat 5 |
|---|---:|---:|---:|---:|---:|
| Before sampling | 331 | 271 | 211 | 166 | 106 |
| After sampling | 616 | 556 | 496 | 436 | 376 |

Windows UI Automation opened each scripted chat in order and checked that the partial answer matched the beginning of its expected reply. The two passes bracketed the measurement, so their times include switching between chats. They show progress between visits but cannot establish continuous simultaneous output. The workload excludes real model processes and inference. No equivalent T3 Code or Orca trial has passed.

Run `node replay-five.mjs` to verify [these samples](five-51894551619.json) and the earlier run. The second run used `visible=sav-five` and `server2025=true` at commit `76d5f57`. It used longer replies and delayed sampling to allow partial answers to appear, so the two runs should not be pooled.

### Earlier run with open turns only

Savrion 0.2.0 recorded **134.78 MB median private working set** and **0.416% mean machine CPU** in [one Windows run](https://github.com/savrion-app/desktop-agent-bench/actions/runs/51893655132). The largest of 15 roughly one-second samples was 134.93 MB. Shared pages are excluded. CPU sums the app job's CPU time over 15.015 seconds and divides by elapsed time and four logical processors.

The installed app used its built-in fake agent at 0.04× speed. Five distinct turns were open at both ends of the sample and all five later returned the expected text. The check cannot tell whether each chat streamed or rendered updates during sampling. This measures a slow replay in one app, with no live model inference. It cannot rank products or predict the cost of five real agents.

Run `node replay-five.mjs` to recalculate from [the archived counters](five-51893655132.json). The manual Windows pilot used `server2025=true` and `visible=sav-five` at commit `0cfdbd9`.

## Can an already focused draft receive a key?

Yes for these three completed trials. One synthetic Unicode **x** reached the draft, remained after a 550 ms wait and was cleared. Two subsequent reads confirmed the original empty state. No message was sent.

| Windows Server 2025 trial | App | First matching read within | Retention and cleanup |
|---|---|---:|---|
| [Earlier trial](https://github.com/savrion-app/desktop-agent-bench/actions/runs/51891230923/job/160432906746) | Savrion 0.2.0 | 55 ms | Passed |
| [Both apps](https://github.com/savrion-app/desktop-agent-bench/actions/runs/51891632549) | Savrion 0.2.0 | 37 ms | Passed |
| Both apps | T3 Code 0.1.17 | 52 ms | Passed |

These are individual upper bounds from the start of the dispatch checks through accessibility readback. The observation includes polling. It does not time visible paint, physical typing or launch readiness. The apps ran on separate VMs. T3 used forced accessibility, onboarding, a scratch project and two text representations. Savrion used a new chat and one value representation. **No ranking is justified.** Orca lacks an equivalent verified empty draft.

Earlier attempts are excluded from the timing table. The [first run](https://github.com/savrion-app/desktop-agent-bench/actions/runs/51890530737) stopped with generic write errors. The [instrumented run](https://github.com/savrion-app/desktop-agent-bench/actions/runs/51890806780) stopped before dispatch at the layout check for both apps. The desktop reported input-method support. We now check the focused thread's US layout and require an explicit closed input-method status. The earlier T3 [fixture](https://github.com/savrion-app/desktop-agent-bench/actions/runs/51891230923/job/160432906954) and [setup retry](https://github.com/savrion-app/desktop-agent-bench/actions/runs/51891230923/job/160433422201) stopped before input. The final test waits for a missing optional setup button on a clean initial screen without repeating any action.

Run `node replay-key.mjs` to validate the [single](draft-key-51891230923.jsonl) and [paired](draft-key-51891632549.jsonl) receipts. See [the procedure](PILOT.md#single-unicode-key).

## When did the test confirm an edit?

**These are upper bounds for the test procedure. They cannot rank startup speed or keyboard latency.** Each fresh launch includes a two-second window follow-up, helper startup, UI Automation checks and a deliberate retention wait. T3 also has forced accessibility and three onboarding actions to reach a scratch project. Savrion opens directly into a new chat. Orca lacks a verified equivalent route without an account or provider.

| Hosted run | App | First eligible window seen | Write requested | Marker confirmed | Clear verified |
|---|---|---:|---:|---:|---:|
| [First](https://github.com/savrion-app/desktop-agent-bench/actions/runs/51889336460) | Savrion 0.2.0 | 8.37 s | 15.57 s | 16.35 s | 17.94 s |
| First | T3 Code 0.1.17 | 3.77 s* | 30.05 s | 30.84 s | 32.33 s |
| [Immediate inspection](https://github.com/savrion-app/desktop-agent-bench/actions/runs/51889622124) | Savrion 0.2.0 | 7.84 s | 14.16 s | 14.83 s | 16.21 s |
| Immediate inspection | T3 Code 0.1.17 | 0.98 s* | 13.37 s | 14.01 s | 15.33 s |

\* The observer could not establish uninterrupted visibility for T3. Window detection says nothing about first paint. Both T3 runs used the same release. The second removed four initial three-second sleeps from the test. Machine conditions also varied, so the difference cannot be attributed solely to the sleeps.

Run `node replay-time.mjs` to validate the [first](draft-time-51889336460.jsonl) and [second](draft-time-51889622124.jsonl) records. See [the procedure](PILOT.md#draft-timing).

## Did the editor have keyboard focus?

In [the focus run](https://github.com/savrion-app/desktop-agent-bench/actions/runs/51890029971), both Savrion 0.2.0 and T3 Code 0.1.17 had focus at all five observations. The first two were before any draft write, the third while the marker was present and the last two after clearing. T3 had already completed its scratch onboarding. The observer never requested focus.

Each letter in the [record](draft-time-51890029971.jsonl) represents one sample. F means the root was foreground with no active popup, the editor reported focus and the Windows focused element matched its process and runtime identity. N means both focus checks were negative, B means the foreground check failed and U means unavailable or conflicting information. Run `node replay-time.mjs` to check the records. These observations cannot establish continuous focus or keyboard delivery. The marker was written through UI Automation.

## What happens when you close a draft and come back?

After an accessibility edit and clear, [run 51887087332](https://github.com/savrion-app/desktop-agent-bench/actions/runs/51887087332) sent one normal window close request to each app. The test did not select Quit or force an exit.

| App | One minute after close | Return check |
|---|---|---|
| [Savrion 0.2.0](https://github.com/savrion-app/desktop-agent-bench/actions/runs/51887087332/job/160419672393) | 9 tracked processes, 89.7 MB private resident memory | The original window was hidden at the ten-second check. The app stayed running, so no fresh process timing was recorded. |
| [T3 Code 0.1.17](https://github.com/savrion-app/desktop-agent-bench/actions/runs/51887087332/job/160419672529) | Zero tracked processes, successful exit | The fresh process showed a window at 686 ms. A later check found a writable scratch editor with an empty representation twice. |

T3's window observation was interrupted. The longest sample gap was 104 ms, above the 60 ms continuity limit. That can mark an interruption even if the window stays visible. Neither the 686 ms observation nor the later read-only check measures time to type. A running tray app and an exited app do not share the same starting state.

### Savrion tray restore

In [a separate run](https://github.com/savrion-app/desktop-agent-bench/actions/runs/51888319832/job/160423580853), Savrion was still running one minute after close with 86.6 MB of private resident memory. Launching the executable again brought back the same process and window. The last negative observation ended at 4.8 ms and the first positive observation ended at 28.4 ms. The observer saw no interruption through 2,046 ms. The second process exited successfully and a later check found a writable, empty editor twice.

This is one tray restore. The app was already loaded. The timing measures detection of the window, not painted content, keyboard readiness or startup. Do not compare it with a new process launch. [Method and earlier attempts](PILOT.md#return-after-a-draft-edit)

## After editing and clearing a draft

### Both jobs completed

[Run 51885502432](https://github.com/savrion-app/desktop-agent-bench/actions/runs/51885502432) used separate four-logical-processor machines on the same Windows image (`windows-2025-vs2026`, revision `20261213.340.1`). Each job cleared a one-character draft, waited 150 seconds, recorded 60 five-second intervals and confirmed a writable editor again. No prompt was sent.

| Released build | Draft conditions | Median private RAM | Mean machine CPU |
|---|---|---:|---:|
| [Savrion 0.2.0](draft-savrion-51885502432.json) | Local draft, default accessibility | 55.8 MB | 0.135% |
| [T3 Code 0.1.17](draft-t3-51885502432.json) | Scratch project, forced accessibility | 157.4 MB | 0.180% |

These are individual observations. The project and accessibility settings differ. T3's CPU share went from 0.039% in minute four to 0.456% in minute five. Its CPU share was lower than Savrion's in three of the five minutes. A single five-minute average does not establish a CPU ranking. Private RAM excludes shared pages.

### Earlier partial run

[Savrion 0.2.0](https://github.com/savrion-app/desktop-agent-bench/actions/runs/51883538416/job/160408297491) retained and cleared a single character through Windows accessibility. After 150 seconds, we collected 60 five-second intervals on a four-processor Windows Server 2025 runner. The same window remained at the endpoints and two final scans found a writable editor. We did not verify continuous screen identity, physical keystrokes or a real agent workload.

| Savrion | Minute 1 | Minute 2 | Minute 3 | Minute 4 | Minute 5 | Full session |
|---|---:|---:|---:|---:|---:|---:|
| Median private resident memory (MB) | 65.1 | 62.0 | 54.7 | 54.0 | 48.1 | 54.7 |
| Mean CPU (% of machine) | 0.150 | 0.176 | 0.150 | 0.039 | 0.091 | 0.121 |

This is one run. Private resident memory excludes shared pages and differs from total RAM. The full-session median uses the original 60 readings. CPU totals 1.453 seconds over 300 seconds on four logical processors.

[The paired workflow failed](https://github.com/savrion-app/desktop-agent-bench/actions/runs/51883538416) because T3 stopped at the first onboarding ownership check. No T3 resource measurement resulted. Orca did not qualify for this test. [Replay data](draft-savrion-51883538416.json) · [Method](PILOT.md#resources-after-clearing-a-draft)

Run `node replay-draft.mjs` from the repository root. It checks each extract against its recorded digest, workflow revision, attempt and job ID before calculating the results. Compare the extracts with the linked public logs to verify provenance independently.

## Five minutes after settling

After 150 seconds of settling, we took 60 readings at five-second intervals. RAM is the median private resident memory of the tracked process tree in decimal MB. CPU is its mean share of the whole machine. Use the two runs to see variability within each app. Comparing idle performance requires matched screens and hardware.

| Released build | First RAM | Repeat RAM | First CPU | Repeat CPU |
|---|---:|---:|---:|---:|
| Savrion 0.2.0 | 53.9 MB | 55.4 MB | 0.146% | 0.148% |
| T3 Code 0.1.17 | 154.0 MB | 164.1 MB | 0.112% | 0.124% |
| Orca 1.4.323 | 168.7 MB | 173.5 MB | 0.099% | 0.098% |

Run `node replay-joint.mjs` with Node.js 24 to recalculate the RAM and CPU table offline. The replay checks the native controls and all 360 intervals. The separate window-close observations below come directly from the linked jobs.

[Method](JOINT.md) · [First jobs](https://github.com/savrion-app/desktop-agent-bench/actions/runs/51870556959) · [First data](joint-pilot.json) · [Repeat jobs](https://github.com/savrion-app/desktop-agent-bench/actions/runs/51873785304) · [Repeat data](joint-repeat.json)

## When did a window appear?

These two separate runs start the clock immediately before Windows creates the process. **First** is the end of the first scan with one eligible on-screen window belonging to that process. **Confirmed** requires a 500 ms streak of observations. Both times are in milliseconds from launch. Neither tells us when content appeared or when the app accepted typing.

| App | A · first | A · confirmed | B · first | B · confirmed | Uninterrupted through follow-up |
|---|---:|---:|---:|---:|---|
| Savrion v0.2.0 | 10576.6 | 11079.8 | 7475.6 | 7994.1 | Yes / Yes |
| T3 Code v0.1.17 | 2200.0 | 2700.9 | 2118.6 | 2655.5 | No / No |
| Orca v1.4.323 | 2374.4 | 2876.5 | 2683.4 | 3933.9 | No / No |

The final column shows whether each series stayed uninterrupted for two seconds after first detection (A / B). T3 Code and Orca both had gaps before detection and interruptions during follow-up. A gap in polling can break the streak without the window disappearing. Separate virtual machines and different launch screens prevent a speed ranking.

Run `node replay-windows.mjs` to reproduce this table and the next from [six recorded window scans](window-pilots.json). The replay excludes the single follow-up launch of T3 Code. The source jobs for A and B are linked below.

## What remained after a window close request

Each cell shows **private resident memory in MB / active processes** in the original Windows job. The clock started when the harness posted one close request. This differs from choosing Quit. All 12 scans began within 64 ms of their target on Windows Server 2025.

| App | A · 10 s | A · 60 s | B · 10 s | B · 60 s |
|---|---:|---:|---:|---:|
| Savrion v0.2.0 | 80.88 / 9 | 36.19 / 9 | 80.63 / 9 | 36.64 / 9 |
| T3 Code v0.1.17 | 38.51 / 2 | 0.00 / 0 | 47.55 / 2 | 0.00 / 0 |
| Orca v1.4.323 | 99.13 / 5 | 99.10 / 5 | 99.41 / 5 | 98.51 / 5 |

Both [run A · 51873548313](https://github.com/savrion-app/desktop-agent-bench/actions/runs/51873548313/attempts/1) and [run B · 51874162953](https://github.com/savrion-app/desktop-agent-bench/actions/runs/51874162953/attempts/1) found Savrion’s original window hidden at the 10-second timeout. Its main process was still running at 60 seconds. The main processes for T3 Code and Orca had exited by 10 seconds. Only T3 Code’s job was empty at 60 seconds. Run B additionally confirmed it stayed empty for at least 250 ms before relaunching it.

These are two first-run observations per app. The scans exclude shared pages and processes outside the job. They cannot establish a memory leak, system-wide memory recovery or equivalent app states.

## Savrion 0.2.0 startup diagnostic

We checked whether the long wait for a visible window persisted when the benchmark left the app alone for its first four seconds. Both delayed checks still saw an initially hidden window. One immediate check did not find an eligible window within 30 seconds.

| Fresh VM | Polling requested | First eligible window | Engine start | Earliest surviving WebView start |
|---|---:|---:|---:|---:|
| [A immediate](https://github.com/savrion-app/desktop-agent-bench/actions/runs/51875746237/job/160383158011) | 11 ms | Timeout at 30 s | 28 ms | 4,837 ms |
| [A delayed](https://github.com/savrion-app/desktop-agent-bench/actions/runs/51875746237/job/160383157695) | 4,009 ms | 6.44 s | 116 ms | 895 ms |
| [B immediate](https://github.com/savrion-app/desktop-agent-bench/actions/runs/51876003671/job/160383996558) | 11 ms | 10.72 s | 31 ms | 954 ms |
| [B delayed](https://github.com/savrion-app/desktop-agent-bench/actions/runs/51876003671/job/160383996218) | 4,013 ms | 8.97 s | 139 ms | 931 ms |

The timeout job recorded 1,499 scans. Its STARTTRACE shows a completed process snapshot and a window timeout despite an incorrect failure label in the original log. An [earlier workflow configuration error](https://github.com/savrion-app/desktop-agent-bench/actions/runs/51875615130) stopped both jobs before installation.

[The released app](https://github.com/savrion-app/savrion/blob/24be710969ae874465fc6134bb6adc07db4afd6e/apps/desktop/src/main.rs#L543-L618) builds a hidden window before showing it. The first two measurements use the launch stopwatch. Process offsets use Windows creation times relative to the main process and include only surviving children. These four machines cannot isolate the effect of polling, attribute delay to WebView2 or predict typing readiness on a returning user's PC. [Diagnostic method](PILOT.md#savrion-startup-diagnostic)
