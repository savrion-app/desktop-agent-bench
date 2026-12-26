# Desktop Agent Bench

Compare desktop coding agents on the same computer. Generate the same project and chat history, balance the order of runs and keep missed inputs in the results.

**Source preview by the Savrion team.** We measured Windows installer downloads and the files placed in each app folder. Startup, memory and CPU comparisons need matched desktop runs. The example timings are invented to show how the tools work.

See [five open scripted chats in Savrion](OBSERVATIONS.md#five-open-scripted-chats) for a Windows workload pilot with raw samples. There is no equivalent T3 Code or Orca result yet.

## Windows x64 downloads and app folders

The table keeps the versions from the original study. [T3 Code 0.1.18 follow-up](OBSERVATIONS.md#t3-code-0118-follow-up) covers its updated download, app folder and default behavior when closing the window.

![Windows installer downloads for three pinned releases](poster.svg)

[Mobile graphic](mobile.svg) · [Desktop comparison protocol](COMPARISON.md)

| Released build | Download | App folder | Files |
|---|---:|---:|---:|
| [Savrion 0.2.0](https://github.com/savrion-app/savrion/releases/tag/v0.2.0) | 14.75 MB | 48.19 MB | 6 |
| [Orca 1.4.323](https://github.com/stablyai/orca/releases/tag/v1.4.323) | 274.13 MB | 912.30 MB | 5,915 |
| [T3 Code 0.1.17](https://github.com/pingdotgg/t3code/releases/tag/v0.1.17) | 438.09 MB | 989.23 MB | 72 |

The app folder counts logical file bytes before the pilot launches the app. It excludes shared runtimes such as WebView2, files elsewhere and later downloads. Total disk use can differ. MB means 1,000,000 bytes.

[First run](https://github.com/savrion-app/desktop-agent-bench/actions/runs/51867476734) and [repeat](https://github.com/savrion-app/desktop-agent-bench/actions/runs/51867651642) returned identical file counts and byte totals on fresh Windows Server 2022 runners. [Exact results](install-folders.json) · [Method](PILOT.md#install-folder-only)

Codex is excluded until we have an equivalent standalone Windows installer. [Check the exact filenames and collection date](downloads.json).

## Windows first-run observations

[See RAM, CPU, first-window timings and memory after closing](OBSERVATIONS.md). Each app opened on a separate machine with an unverified initial screen. These observations cannot establish an idle ranking.

[One focused key reached both Savrion and T3 Code](OBSERVATIONS.md#can-an-already-focused-draft-receive-a-key). The test verified retention and cleanup. Startup readiness remains open. Run `node replay-key.mjs` to check the receipts.

Run `node replay-joint.mjs` with Node.js 24 to recompute the RAM and CPU measurements from 360 recorded intervals offline without installing any apps.

## Try it in a minute

Use a writable temporary directory outside a Git checkout. The fixture tests require a filesystem supporting links. The tests refuse to generate a project inside a repository.

Use Node.js 24 and run these commands from this folder. No npm dependencies. These quickstart commands work offline. The separate [manual Windows pilot](PILOT.md) downloads and runs installers on disposable GitHub runners.

```sh
node preflight.mjs
node --test
node summary.mjs example.json
node save.mjs installers.html snapshot
node order.mjs 20 trial01 Savrion T3 Orca Codex
node fixtures.mjs 5
```

The first command checks the temporary directory, three link types and a child process. It removes its own probe folder. Stop if it fails. For a different existing scratch directory, run `node preflight.mjs --scratch ABSOLUTE_PATH`. This checks the directory only. Set TEMP and TMP on Windows or TMPDIR on Unix for the test process to use it. Windows users without file symlink privileges can diagnose that restriction with `--allow-windows-skip`. Report the skipped check separately.

[Recorded installer metadata](downloads.json) pins three x64 Windows releases for repeatability. Match the exact setup file, excluding standalone runtimes, update deltas and ARM builds. Divide bytes by 1,000,000 for decimal MB. A smaller package may rely on a system webview or fetch components later. Report additional downloads and installed size separately. A store-only app without an equivalent standalone setup file is unmeasured. To refresh, update the version and filename together in downloads.mjs and keep the previous data.

The example times are invented to demonstrate the report. The chart prints SVG from real, pinned metadata. To save it without overwriting an existing file or changing the encoding in Windows PowerShell, run this from the kit folder.

```sh
node save.mjs installers.svg size-chart
node save.mjs five.json fixtures 5
node save.mjs example.svg deltas example.json
```

The [timing chart](DELTAS.md) uses invented data here. Only run `node downloads.mjs` to recheck the pinned releases online.

Use `node save.mjs NEW_FILE COMMAND ARGUMENTS` to preserve UTF-8 bytes. Supported commands are order, fixtures, snapshot, size-chart, deltas, delays, study, report, summary, share and record (export only). Pass input filenames directly. Each file must be new. A report or summary with a withheld ranking is still saved and returns exit code 2.

## Running a study

The manual [offline test workflow](.github/workflows/offline-matrix.yml) exercises the toolkit on Windows, Linux and macOS. It includes [five independent synthetic processes](ACP-PROCESSES.md) and a [Linux memory sampler check](LINUX-SMOKE.md). Use the macos-26-intel scope for a separate Intel compatibility run. Keep Apple Silicon and Intel results distinct. The optional Mac check inserts a character in a hidden AppKit field. It checks local editing and layout only. No desktop product, global keystroke or model account is involved in these tests.

Use Node 24.11 or later in the Node 24 series for these offline checks. The [first-character checker](INPUT-GATE.md) tests whether the evidence shows a draft was typed, kept and restored. The [matched history generator](MATCHED.md) keeps the target chats at the same positions across 5 and 5,000 chats. [Check both traces](MATCHED-CHECK.md) before comparing switch times. Synthetic examples give no app scores.

[Run five overlapping workers](ACP-FIVE.md) and [sample their memory on Linux](LINUX-FIVE.md). Each worker streams 100 scripted fragments. These measurements cover the synthetic workers only.

Run `node acp-demo.mjs` to check a [scripted agent stream](ACP.md) without a provider account. [Five sessions](ACP-STDIO.md) exercise interleaving, cancellation and restart. The [stalled reader test](ACP-DEADLINE.md) checks child cleanup when a pipe stops draining. These checks cover the benchmark's transport. They do not measure app rendering or real agent speed.

For Windows runs, [summarize the first window](WINDOW-SUMMARY.md) separately from typing readiness. Inspect [repeated CPU diagnostics](CPU-REPEATS.md) for a single app under the same conditions. Verify the app, screen and runner from the original jobs before interpreting any ranges.

The manual Mac display preflight lists available screen modes and checks the Swift process's current permissions. The separate geometry workflow tests a temporary mode on a disposable runner and restores it. Its other job compiles ADEMark's pinned native helper. Neither workflow signs in or qualifies a machine for ADEMark.

Read [what the memory counters mean](MEMORY.md) before comparing operating systems.

* [Switch chats and check unsent drafts](SWITCHING.md) with 5 or 5,000 chats.
* [Measure frame pacing](FRAMES.md) during a fixed interaction, keeping rendering callbacks separate from displayed frames.
* [Account for tokens and cost](TOKENS.md) including retries and failed tasks.

These are study tools and protocols. They do not establish scores for any app.

[Replay one or five simultaneous replies](PARALLEL.md) to check message order and attribution without using an AI account.

Start with the [worked study](STUDY.md) to check that the original plan, observed setup and timing log agree. For launch measurements use the [startup audit](GRID.md).
For repeated rounds within independent sessions, [combine the verified session journals](COMBINE.md).

Read [privacy](PRIVACY.md) before collecting anything. Use the [preparation checklist](CHECKLIST.md) and optionally `node environment.mjs --collect` for local machine details. For hands-on work, choose [a fresh setup](ONBOARDING.md) or [a generated project](PROJECT.md). Both can be tested without sending an AI prompt.

1. Decide the question and workload before testing. Record public build versions, OS build, CPU, display scaling, power mode, background load and network conditions. Keep development builds in a different comparison. Use disposable profiles and projects.
2. Generate an order with a fixed seed. Use complete balanced blocks and equal warmups. For four apps, 20 rounds gives five starts in each position. Keep the specific run order. Separate cold, warm and first-run setup.
3. See [startup](STARTUP.md) for what counts as accepting a keystroke. Record lost input and timeouts as failures. Use [the timing report](REPORT.md) to validate and summarize paired observations.
4. Use fixtures.mjs with 5, 100 or 5000 for generated chat histories and repeatable streams. These are inputs for future app adapters. An app that cannot replay the same fixture is ineligible for that workload. Never compare a simulated response in one product with a live model in another.
5. For each eligible app, let startup settle for 60 seconds. Keep the window visible in the foreground with the same project open. Use the root PID of your own isolated test instance. Do not select an installer, launcher or ordinary user session. Note workers outside the process tree. Repeat in balanced order and retain raw samples. Inspect outputs for identifying data before sharing.

Use the [manual recorder](RECORD.md) to save each observation before moving on. For repeated measurements within multiple independent sessions, use the [session report](SESSIONS.md). Verify your generated project with `node verify-project.mjs ABSOLUTE_PATH_TO_FIXTURE` while the test directory is idle.

### Windows resource sampler

```powershell
./windows.test.ps1
./windows.ps1 -RootPid 1234 -Samples 60 -IntervalMs 1000
```

Replace 1234 with the test PID. Use actual elapsed times. Polling adds overhead and cannot time startup. Report private committed bytes separately from resident RAM. CPU is shown relative to one logical CPU and to the processor count available to the observer. The latter can differ from total host capacity. Reject trials with eligible set to false. A process tree alone cannot distinguish the app from an agent it started. Check child churn, missing helpers, and collection overhead before interpreting a run.

**Calibration required.** In pilot runs a one-second interval was too short on a busy Windows machine. First measure a process you own that does no work. Reject runs if the scan approaches the interval or if the idle control is noisy. Do not subtract the control from the app reading.

### Linux sampler (experimental)

The audit checks the sampling schedule and process parent changes. Keep raw samples private for CPU recomputation. Older public summaries without the new signals need review. A short worker observation can invalidate the CPU result.

```sh
node linux.mjs 1234 --samples 61 --interval-ms 1000 --ticks-per-second "$(getconf CLK_TCK)" --public
```

Replace 1234 with the test PID. Omit --public only for private troubleshooting. Raw output contains process identifiers. Use host CLK_TCK and real elapsed time for CPU tick deltas, matching both PID and start ticks. Do not use partial samples or compare Linux proportional resident memory to Windows private bytes. Validate on a real Linux machine before relying on this observer.

The sampler requires one valid Pss, Private_Clean and Private_Dirty line per smaps_rollup. Invalid or repeated fields withhold both process readings and both tree totals for that scan. Keep scanMs with sampled maxima. A transfer of 8 MiB from one process to another between their reads can appear as 16 MiB if both reads see the allocation, or zero if neither sees it. Even a clean scan cannot establish an instantaneous peak.

To inspect an observer file offline, run `node linux-audit.mjs < observer.json` in a POSIX shell. Exit 1 flags concerns and exit 2 means invalid input. Even a clean result can miss brief child processes.

### macOS (experimental)

The [macOS importer](MACOS.md) checks manually supplied observations. It has only been tested on synthetic data.

Use the [cadence check](MAC-CADENCE.md) with a preselected schedule to flag gaps and drift. Require a positive timing verdict before comparing runs.

### Scope

No overall score. Publish reviewed, sanitized observations, exclusions and the measurement scripts together. Report a missed interaction separately from latency. A confidence interval cannot correct differences in workloads. No native performance ranking is included. This project was started by the Savrion team. Reproduction by other projects is welcome.

Licensed under [Apache-2.0](LICENSE).
