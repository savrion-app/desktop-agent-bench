# Windows eligibility pilot

## First eligible window

Select `visible=fixture` for the synthetic control only. With `visible=products`, the same control must pass on each machine before installation. It moves a blank test window through hidden, off-screen, minimized and on-screen states, then replaces it. The observer must reject the earlier states, confirm the first on-screen window before replacement and detect the switch. No titles or screen pixels are collected.

The timer starts just before process creation. Every 20 ms the observer looks for a single visible, non-minimized, uncloaked top-level window of the root process with no owner or tool-window flag and a nonempty client area intersecting a monitor. Qualifying child-process windows are flagged separately. FirstObservedMs is the end of the first qualifying scan. A 500 ms streak confirms persistence, and the observer follows up two seconds after detection. An ambiguous scan, a different handle, a missing window or a gap over 60 ms breaks the streak. Check all uncertainty fields before interpreting a record.

This is a window detection diagnostic. It cannot prove the screen has painted, is unobscured, shows a workspace or accepts typing. Setup screens and splashes can qualify. Keep these records separate from early MainWindowHandle timings and withhold rankings.

The visible window probe defaults to Windows Server 2022. Enable server2025 to run the same probe on the other image. Keep the two environments separate. Neither emulates a warmed personal desktop.

The optional Milestones object records the first completed scan meeting each successive filter on any root-process window. OffscreenMs and OnscreenMs distinguish nonempty client rectangles by monitor intersection. Different handles can supply different markers. A time gap between markers cannot prove a particular window moved. Null means the condition was never observed.

ToolMs, OwnedMs and ChildMs record the first visible non-minimized root-process windows with those exclusions. FirstCandidateHiddenMs records the earliest hidden sighting of the same numeric handle in the root process as the first unambiguous eligible candidate. Handles may be reused. No handle or title is exported. A hidden sighting does not identify what work was happening before the window appeared.

## Private resident memory

The [first one-minute observation](https://github.com/savrion-app/desktop-agent-bench/actions/runs/51868369949) showed falling memory use during the measurement. To study this, select `extended` with `resident` and `server2025`. After the same 150-second wait, the pilot takes 60 samples spaced five seconds apart. The reader reports the median of each successive group of 12 observations in order. Report all five windows. A flat tail alone does not establish an idle screen. The reader rejects mixing this schedule with the one-second series.

On the public Windows pilot workflow, select `server2025` and `smoke` to check the counters without installing products. Then use `server2025` and `resident` for a separate session per pinned app. The checks repeat on each fresh machine before downloading anything. Unsupported or ambiguous counters stop the job. The app process environment asks for telemetry opt-out through DO_NOT_TRACK and ORCA_TELEMETRY_DISABLED. These flags do not guarantee network isolation.

The control commits 16 MiB, touches every page and releases it. Commitment must rise before touching, while private working set must rise on touch and drop on release, each within 4 MiB tolerance. A separate control verifies the sampler on two synthetic workers plus their console hosts.

JOBPRIVATEWS records sum private resident bytes across validated Windows Job Object members at each of 60 sample endpoints. Shared pages, processes outside the job and short peaks between samples are outside the measure. A failed trial withholds the series. These sessions use different first-run screens. Do not rank the products or combine these results with private committed memory or earlier runs from other Windows builds.

To summarize a run, save the three lines beginning with `JOBPRIVATEWS ` and their JSON objects as UTF-8 in one file. Remove the job labels and timestamps. Run `node resident.mjs observations.txt` for the median, minimum and maximum in bytes. Exit 2 keeps a failed observation with no statistics. Exit 1 rejects malformed input. Exit 0 validates the supplied records only.

The three messages alone cannot prove a common run. Check the original job IDs, attempt, workflow revision and installer pins before interpreting them. [resident-evidence.mjs](resident-evidence.mjs) also checks the Windows Server 2025 control messages, installed versions and observation lines for three successful jobs.

## Install folder only

Select only `folder` in the manual workflow to stop before the pilot launches the app. Each disposable runner checks the installer digest and version and scans the destination twice, two seconds apart. A FOLDER record requires matching file paths, lengths and modification times. Missing payloads, reparse points, observed auto-starts or changed files withhold the result. File names stay on the runner.

Logical bytes count the default data stream once per file path, including hidden files and multiple names for a hard link. This excludes shared system runtimes such as WebView2, files outside the destination, other streams, directory overhead, filesystem allocation and later downloads. It cannot establish total disk usage or how much the app needs when running.

Before interpreting results, [check for missing jobs](JOB-INVENTORY.md), [match records to the original runs](PROVENANCE.md) and [check CPU counter precision](CPU-RESOLUTION.md).

## What the pilot establishes

The discovery option prints a SURFACE summary followed by a PANEL record. The latter reports only named yes/no hints for that product. For Savrion it checks for a new-chat editor and potentially conflicting controls. For T3 Code it looks for an optional setup button in a shared panel. For Orca it distinguishes possible chat controls from setup, workspace and search labels. The probes do not click, focus, type or publish control text. A positive hint cannot establish readiness. A negative hint can also mean the accessibility tree omitted a control.

The [renderer probe](https://github.com/savrion-app/desktop-agent-bench/actions/runs/51860171348) found different first-run states. Savrion exposed one editable control, Orca showed setup and project hints, and T3 Code showed sign-in and setup hints with no editable control. These were separate discovery runs. The observations do not verify the exact screen of a resource trial. Keep comparisons of idle CPU and memory on hold.

To check repeatability, save a JSON array with one object per job. Each object has a `run` field (the GitHub run ID as a string) and an `input` field (the full JSON object following JOBPILOT). Run `node repeat.mjs series.json` offline. Include each app exactly once in each of at least three batches. Keep failures. Missing jobs or malformed data invalidate the series. Recorded failures suppress that product's aggregates and return exit code 2.

The analyzer checks OS version and processor count. Confirm the same measurement code, condition and independent trials separately. The median gives each run equal weight. The range describes observed variation, not a confidence interval. Zero recorded ticks are possible. Do not rank unmatched workloads.

## Collection

To convert three or more complete UTF-8 logs from `gh run view RUN --log`, run `node log-reader.mjs RUN1 FILE1 RUN2 FILE2 RUN3 FILE3` and save stdout as UTF-8. Use one numeric ID and one unmodified local file per batch. Only the validated series goes to stdout. Confirm the run IDs and attempt numbers at the source. Text files cannot prove provenance. Keep the original logs private.

Save only the JSON after CPUDIAG and run `node cpu-reader.mjs record.json` with Node 24. Exit 2 flags uncertainty or incompleteness. Exit 1 means invalid input. The reader checks exact counter arithmetic and reports milliseconds.

Runs through bdae32c checked process exit but could miss a lost window handle. Later runs require a nonzero main window at the start of sampling and the same handle at the end. Neither check proves continuous visibility.

The [follow-up discovery](https://github.com/savrion-app/desktop-agent-bench/actions/runs/51860976655) identified a Savrion edit named New chat, T3 Code's Skip for now button and Orca's Set up later button. No button was pressed. The screens differ.

Select diagnostic alone to collect CPU group totals in a separate trial. CPUDIAG records use 100 ns ticks. The root is the original process. Group hints use the same executable path, WebView2, savrion-engine, console host or other. Only processes observed at both ends contribute group deltas. Residual is the job total minus these deltas and can be negative due to counter timing. It does not identify a particular process. The low and high bounds reflect changes during the first and final scans, assuming coherent counters. The uncertainty flag covers changing membership, observed boundary motion, negative intervals and unmatched totals. Timing precision and observer overhead still limit interpretation even when this flag is false. Use these records only to investigate activity within an app.

Early job-v1 records stored the previous scan count in Processes instead of the baseline. Verify against independent evidence before using old records for population analysis. CPU and memory do not use that field.

The [first accessibility probe](https://github.com/savrion-app/desktop-agent-bench/actions/runs/51859871972) found no visible document or editable field for any app. The revised discovery mode requests renderer accessibility at launch through WebView2 or Electron and samples the raw tree twice, three seconds apart. Do not use any launch times from discovery as performance results. The default sampling mode passes neither option.

The report includes CPU time in intervals with process starts, the number of such intervals, the largest interval CPU time and the number with no recorded ticks. These are aggregate observations. They cannot attribute CPU use to a particular process. Zero ticks may reflect limited counter precision.

Select discovery in the manual workflow to run a separate read-only accessibility probe 30 seconds after the first window. It reports counts and fixed categories for visible controls in that window. A sign-in link may be optional. A candidate is a focusable edit with a matching label. Neither result proves the screen state or typing readiness. The probe sends no input and saves no labels or pictures. Because UI Automation can change app behavior, discovery skips resource measurements.

Manual workflow for the public repository. One fresh standard Windows runner per pinned setup file. The installer must match both the release byte count and the fixed SHA-256 digest in pilot.json. The script installs into a new temporary directory and starts only the expected executable in an isolated job. No sign-in or prompt is supplied. The runners have internet access and applications may perform first-run network activity.

This is an instrumentation check. Different virtual machines, first-run dialogs, different backgrounds and unobserved helpers make results unsuitable for a performance ranking. No desktop pictures, user input, credentials or application logs are collected.

First window means the observer found a main window belonging to the original process. This can be a splash screen. It does not show when the app can accept typing. After 150 seconds the observer samples job members every second for one minute. It records private committed bytes, not resident memory. CPU uses a single logical core as denominator. The job reports incomplete scans or changing membership as failures. It does not attempt to interact with prompts.

In [the first trial](https://github.com/savrion-app/desktop-agent-bench/actions/runs/51857426557), all three installers passed integrity checks and exited successfully. Orca failed the executable version check. With a 60-second settling period, Savrion and T3 Code both changed job membership during observation. The next protocol gives every app the same 150-second settling period and logs numeric executable versions for diagnosis. Keep these trials separate.

In [the second trial](https://github.com/savrion-app/desktop-agent-bench/actions/runs/51858342700), the pinned Orca installer produced an executable reporting product version 1.4.0.0 and file version 1.4.0. For that exact combination on this release, the next trial requires the packed manifest inside resources/app.asar to match [the upstream name and version](https://github.com/stablyai/orca/blob/v1.4.323/package.json) exactly. The installer digest, byte count and executable path checks still apply. The verifier reads the archive header and manifest without extracting or running package code.

The first two trials required fixed membership for the whole minute. The third uses JOBPILOT and [Windows job accounting](https://learn.microsoft.com/en-us/windows/win32/api/winnt/ns-winnt-jobobject_basic_accounting_information) for CPU including exited processes. Membership may change between scans. Each memory scan still requires the same membership at both ends. Brief memory spikes between scans may be missed. Do not mix the two protocols.

Use the PILOT or JOBPILOT line to inspect each run. Keep failed attempts. Neither a successful workflow nor valid counters demonstrate equivalent work. See [the comparison requirements](COMPARISON.md).

Run `node pilot-report.mjs observation.json` on a saved PILOT line. Exit 0 means complete counters, 2 means recorded failure, and 1 means invalid input. The report withholds metrics for failures.

## Repeat launch after a normal window close

Select visible = close-fixture to test only the four synthetic exit cases. Select visible = repeat to require those controls on every disposable runner before trying the pinned products. This mode hashes installed payloads before both launches, warming file caches. Keep its first window timings separate from the ordinary visible probe.

In close-v2 the first trace stays unchanged. After at least 30 seconds from process creation a new trace starts at zero. Its first scan must find the same eligible numeric handle. The probe requires two seconds of continuous qualifying observations in this second trace, followed by a fresh identity check before one close request. This does not imply continuous visibility between traces. Numeric handles can be recycled. The first trace must still establish persistence with no observed replacement, ambiguity or qualifying child. In close-v1 the initial trace alone determined whether to request close. Posting a request and checking ownership are separate operations. This experiment is confined to disposable jobs. It does not choose quit from a tray, dismiss prompts or treat a hidden window as an exit.

Read CLOSESCAN. Only drained permits a second launch. The original process must exit with code zero and its job must stay empty with unchanged lifetime membership for 250 ms inside ten seconds. The install tree metadata, executable SHA-256 and Electron app.asar SHA-256 where applicable must match before restarting. Incomplete means the exit criteria were not met in time. Ineligible means the observation did not qualify for the close request. Both leave second null. A successful job can record either outcome. A zero exit cannot prove the profile finished writing. Window timings do not establish typing readiness.

The optional afterTimeout snapshot checks the root exit flag and job roster again when the ten-second wait expires. It records how many job processes remain. If the root still runs it also checks the original numeric window handle, distinguishing hidden, missing, minimized, excluded and eligible windows. It cannot prove a tray icon exists or tell how long a process will stay alive. A snapshot never permits a relaunch.

## RAM after closing

Use visible = after-close with server2025. All four synthetic close cases must pass a ten-second memory check before the product is installed. No relaunch is attempted. For accepted close requests, sample the same job at ten and sixty seconds after posting. Each scan must finish within one second of its target. The after-close-v1 readings include the actual offsets, process counts and private resident bytes. The sample includes surviving job members even if the root exited. Missing readings are not zero. Zero requires a verified empty job. Each point is a separate observation and neither indicates a leak. Shared memory and processes outside the job are excluded.

Select repeat-minute on Server 2025 to add a delayed restart check. The first after-close pilot found jobs still active at ten seconds but empty at sixty. This separate follow-up keeps the original ten-second close outcome, waits for both memory readings and checks for a clean exit and 250 ms of stable empty membership after the minute mark. Only then can confirmedExit be true. Recheck installation integrity before starting the same binary. A still-running process means no relaunch timing. The control checks that a synthetic lingering child keeps the job alive at ten seconds but allows exit confirmation at sixty. This is a follow-up experiment and does not change the earlier trial.

## Savrion startup diagnostic

Select only `visible = startup` and `server2025` in the Windows pilot. This runs the pinned Savrion build on two separate fresh machines. Each must pass the synthetic window and process checks. The early job requests polling immediately. The late job waits until at least 4,000 ms on the same launch clock before requesting polling. The clock starts before process creation in both jobs. Use STARTTRACE records separately from WINDOWSCAN and CLOSESCAN.

If FirstScanPositive is true, the window was already eligible by that scan. There is no lower bound from polling in that case. Check FirstStartMs, NegativeEndMs and EarlierUncertain before interpreting a detection. A delayed observation cannot recover earlier hidden-window history. The pair can flag a large shift worth investigating but separate machines, scheduling and first-run variation prevent attributing differences to polling alone.

After window observation, sample the original job and group surviving child processes by executable category. Each offset is a Windows creation timestamp minus the root creation timestamp in milliseconds. This clock is separate from the launch stopwatch. Only surviving members are listed. The exited count covers all earlier departures from this job. An unstable roster, lost handle or earlier child timestamp invalidates the snapshot. No paths, process IDs, arguments or absolute timestamps are published. Process creation alone cannot identify a blocking call, completion of WebView initialization, first paint or input readiness.

## Savrion draft editing check

Select `visible = draft` on Server 2025. Only the pinned Savrion 0.2.0 build runs, in a disposable signed-out profile. Wait ten seconds after the window check. Require one visible enabled focusable New chat editor, the first-task heading and a shared document under the same owned window. Check the same UI Automation identities at every sample. Refuse ambiguous editors, password fields, detected overlays, read-only controls or unexpected values.

After two empty readings, request a single local x through ValuePattern. After at least 550 ms, require that exact value before clearing the same editor. Require two further empty readings, each after a delay of at least 550 ms. No keyboard events, clipboard, focus changes or submit actions are requested. The helper does not print control values or names. A failed trial stops the job and discards the VM, with no attempt to overwrite a changed target.

This checks the accessibility value only. The samples cannot prove continuous retention, keyboard input, React state, lack of queued work, cleanup across launches or readiness at a particular time. This is separate from the synthetic [input model](INPUT-GATE.md). Run `./draft-cycle-check.ps1` for the offline mock tests.

## T3 Code optional onboarding

Select `visible = t3-setup` on Server 2025. The manual workflow installs only T3 Code 0.1.17 on a fresh machine and enables Electron accessibility for discovery. This mode does not produce launch timings. It checks the sign-in caption, welcome heading and unique **Skip for now** button, then looks for the setup heading and **Start without an agent**. These two optional actions can save onboarding choices inside the disposable profile.

The helper checks the owned foreground window, documents, control identities and button hit targets twice per step. Only UI Automation Invoke is used. It never requests sign-in, provider installation, project creation, keyboard entry or a chat submission. A failure ends the attempt without retrying an action. A successful home observation requires the **What should we work on?** heading and **Add project**. It records whether **Start without a project** was offered and stops there. The offer alone cannot establish that the composer opens.

### T3 setup trial history

These observations use forced accessibility and fresh disposable profiles. They do not measure launch speed or establish support for offline editing.

- Server 2025 stopped before invoking any control in the [initial trial](https://github.com/savrion-app/desktop-agent-bench/actions/runs/51876917947), [screen check](https://github.com/savrion-app/desktop-agent-bench/actions/runs/51877143756) and [settled scan](https://github.com/savrion-app/desktop-agent-bench/actions/runs/51877397978). The latter could not confirm the entire sign-in panel.
- Server 2022 reached the optional sign-in skip. Two runs then failed to establish the next screen with the original accessibility connection ([first](https://github.com/savrion-app/desktop-agent-bench/actions/runs/51877662461), [second](https://github.com/savrion-app/desktop-agent-bench/actions/runs/51877984398)).
- [Reconnecting on each step](https://github.com/savrion-app/desktop-agent-bench/actions/runs/51878312718) confirmed agent setup and invoked **Start without an agent**. A conflicting or unavailable control stopped the final read-only check. Home can contain more than one Add project button. The revised check records the visible enabled choices internally and requires the [home description](https://github.com/pingdotgg/t3code/blob/v0.1.17/apps/web/src/components/NoProjectsHero.tsx#L31-L55) to agree with the availability of the scratch option.
- [Next attempt](https://github.com/savrion-app/desktop-agent-bench/actions/runs/51878632494) returned an empty accessibility tree before the first action. The helper now waits up to six three-second intervals for initial descendants before checking each screen twice.
- [Server 2022 passed](https://github.com/savrion-app/desktop-agent-bench/actions/runs/51878929381/job/160393454310) with the bounded wait. The home description and enabled Start without a project button agreed. The check stopped before creating a scratch project.

## T3 scratch editor discovery

Select only `visible = t3-scratch` on Server 2022. This separate mode explicitly requests a disposable scratch project. The simpler t3-setup mode still stops on Home. T3 [opens a scratch project before requesting the thread](https://github.com/pingdotgg/t3code/blob/v0.1.17/apps/web/src/hooks/useScratchProject.ts#L60-L90). Keep this condition separate from a draft with no backing project.

The scratch mode checks the home controls twice and requires a shared panel and document for the optional-project caption, home heading and exact Start without a project button. It requests that action once through the same Invoke and hit-test checks as the setup steps. Add project is never a fallback.

On the next screen, require two observations of one visible, enabled and focusable Edit named Message New thread under the same owned document, with a writable Windows ValuePattern. The expected name comes from the [local thread title](https://github.com/pingdotgg/t3code/blob/v0.1.17/apps/web/src/components/ChatView.logic.ts#L508-L518) and [composer label](https://github.com/pingdotgg/t3code/blob/v0.1.17/apps/web/src/components/chat/ChatComposer.tsx#L5135-L5144). The probe does not request the editor value, write text or invoke Send. A writable pattern alone cannot prove input acceptance, an empty draft or typing latency.

[First attempt](https://github.com/savrion-app/desktop-agent-bench/actions/runs/51879461663) stopped when the editor scan encountered a possible Home landmark. Both [Home](https://github.com/pingdotgg/t3code/blob/v0.1.17/apps/web/src/components/NoProjectsHero.tsx#L34) and the [draft](https://github.com/pingdotgg/t3code/blob/v0.1.17/apps/web/src/components/chat/DraftHeroHeadline.tsx#L260) ask the same question. The revised check rejects Home-specific captions and buttons and still requires the editor.

[The second attempt](https://github.com/savrion-app/desktop-agent-bench/actions/runs/51879829551) returned an empty accessibility tree at sign-in. Waiting for the first populated observation itself, then checking a second time, [reached a stable writable Message New thread field](https://github.com/savrion-app/desktop-agent-bench/actions/runs/51880134968/job/160397309762) on Server 2022.

### T3 scratch value test

Select only `visible = t3-draft` for the separate local value check. After scratch discovery, require the same editor identity and apply the [single-character edit and clear checks](#savrion-draft-editing-check). The two modes have different boundaries. Only t3-draft requests local text changes. A different editor, nonempty initial value, loss of a writable pattern or failure to clear invalidates the run. The controller does not retry the edit or send a message.

[The first edit trial](https://github.com/savrion-app/desktop-agent-bench/actions/runs/51880489142) failed the strict cycle. [The instrumented trial](https://github.com/savrion-app/desktop-agent-bench/actions/runs/51880821440) identified a line separator on the initial read, before any write. For T3 only, the revised test requires two Windows interfaces (ValuePattern and TextPattern) to each report either an empty string or a single line ending on the new scratch editor. That condition alone cannot distinguish a structural paragraph break from a blank line. The benchmark uses a fresh disposable scratch workspace with no existing thread. It checks both representations again before writing, requires x alone or x with the respective original terminator after the delay, and requires exact restoration of both initial representations twice after clearing. Other whitespace or text fails the check. No value is printed. The switch is unsuitable for an existing profile.

[A dual-read trial](https://github.com/savrion-app/desktop-agent-bench/actions/runs/51881237976) failed inside the harness. A local regression test reproduced the initial text variable shadowing the window identity. After separating the variables, [the live check passed](https://github.com/savrion-app/desktop-agent-bench/actions/runs/51881596959/job/160401969551) on Server 2022, including both retention and restoration checks.

## Orca onboarding discovery

Select only `visible = orca-wizard` on Server 2022. This read-only UI Automation probe uses the pinned 1.4.323 package with forced accessibility. The job checks for an existing default roaming Orca directory before launch. The child environment sets DO_NOT_TRACK and ORCA_TELEMETRY_DISABLED. This does not guarantee network isolation or an empty workspace catalog.

The probe checks the foreground window, [onboarding dialog](https://github.com/stablyai/orca/blob/d0ea8932dcc60124d16507afa9c7b3b31a541d27/src/renderer/src/components/onboarding/OnboardingFlow.tsx#L147-L195), Chat or Terminal group, Continue and Set up later controls twice. It tests hit detection at the button center and queries InvokePattern availability without invoking it. Visible editors must be outside the wizard. It does not read editor values. A successful check alone cannot establish the safety of completing onboarding.

[The completion path](https://github.com/stablyai/orca/blob/d0ea8932dcc60124d16507afa9c7b3b31a541d27/src/renderer/src/components/onboarding/use-onboarding-flow-actions.ts#L89-L104) can launch an agent if a workspace is selected. The [workspace selector](https://github.com/stablyai/orca/blob/d0ea8932dcc60124d16507afa9c7b3b31a541d27/src/renderer/src/components/onboarding/onboarding-workspace-selection.ts#L4-L6) depends on live app state. The probe cannot establish that state and stops before making a selection. The [first run](https://github.com/savrion-app/desktop-agent-bench/actions/runs/51882248174) failed a combined control check. The next revision distinguished the named dialog from other visible windows and separated owner and password checks.

[The next check](https://github.com/savrion-app/desktop-agent-bench/actions/runs/51882535850) could not find a button named exactly Continue. The [footer](https://github.com/stablyai/orca/blob/v1.4.323/src/renderer/src/components/onboarding/OnboardingFooter.tsx) also renders a shortcut inside the button. Allowing Continue with or without the Ctrl suffix [passed twice within one session](https://github.com/savrion-app/desktop-agent-bench/actions/runs/51883084563). The single visible editor was outside the wizard. No draft was established.

## Resources after clearing a draft

Choose only `visible = draft-idle` and `server2025 = true`. Each product gets a fresh runner. The workflow requires the memory and CPU controls, then repeats the Savrion draft or T3 scratch edit above. After a successful clear it waits 150 seconds and takes 60 five-second samples from the original job. It checks the original window handle before and after the sample period. A separate read-only check must find the expected writable editor twice before the job prints a DRAFTIDLE record.

This is an observation of each app's own signed-out workflow. T3 uses forced accessibility and a scratch project. Savrion uses neither. The final check does not inspect editor contents or establish continuous screen identity. Keep these records separate from first-run JOBJOINT observations. Do not rank the apps.

[An earlier Savrion draft attempt on Server 2022](https://github.com/savrion-app/desktop-agent-bench/actions/runs/51883088925) observed a window but did not confirm the expected editor. The paired workflow requires Server 2025 for the private working-set counter.

[The standalone T3 attempt](https://github.com/savrion-app/desktop-agent-bench/actions/runs/51883208615) stopped at an ambiguous check. [The paired run](https://github.com/savrion-app/desktop-agent-bench/actions/runs/51883538416/job/160408298077) isolated a descendant reporting a different process ID. [A follow-up](https://github.com/savrion-app/desktop-agent-bench/actions/runs/51883918522) classified the first mismatch as Win32. [The structural check](https://github.com/savrion-app/desktop-agent-bench/actions/runs/51884208033) reported 5372, a visible nonfocusable Win32 pane directly below the root, outside the document. These checks do not identify the pane or prove it is safe to ignore. The earlier Server 2022 draft result cannot stand in for a Server 2025 measurement.

### T3 rendering helper on Server 2025

[An ownership diagnostic](https://github.com/savrion-app/desktop-agent-bench/actions/runs/51884788648) identified a direct Intermediate D3D Window leaf from a process in the job with the same executable. It stopped before interacting. The revised helper requires native and UI Automation ancestry, matching handles and process IDs, a pinned job member with matching creation time and image, and a single noninteractive rendering leaf. Button hits and editor lookups still require the root process. [A scratch edit passed](https://github.com/savrion-app/desktop-agent-bench/actions/runs/51885155556) with these checks.

[Server 2022 failed the EX2 control](https://github.com/savrion-app/desktop-agent-bench/actions/runs/51884632632) before any app was installed. No CPU or memory result was inferred from that failure.

## Return after a draft edit

Choose `visible = draft-return` with `server2025 = true`. Each signed-out app completes its usual draft cycle. A new observation clock verifies that the editor's root window is the unique eligible close target. One normal close request starts the 60-second timer. A relaunch requires successful root exit, no remaining tracked processes or private resident bytes, stable empty job membership for another 250 ms, and a matching install inventory and payload digest. The new job uses the original accessibility setting. The helper does not repeat onboarding or write a second marker. It checks the writable editor and empty value twice. T3 permits its original structural line-ending convention. No returning-user input time is inferred.

For a separate Savrion-only tray check, choose `visible = sav-restore` on Server 2025. The original process must remain alive with its original window hidden, no eligible job windows at the timeout and recheck, and no change to the installed payload. A second invocation starts its own clock and job. The observer follows the original process and requires the original window handle. The second instance must exit successfully with stable empty membership. If a gap breaks continuity or the first observation is uncertain, withhold timing even if the later read-only editor check succeeds. The [first tray attempt](https://github.com/savrion-app/desktop-agent-bench/actions/runs/51887317276) stopped at a combined activation check. Its cause is unknown.

[The second tray attempt](https://github.com/savrion-app/desktop-agent-bench/actions/runs/51887843239) detected a window but stopped during exit verification. The launcher now acquires the activation process handle before resuming the process, so a quick exit cannot predate handle acquisition. [The next attempt](https://github.com/savrion-app/desktop-agent-bench/actions/runs/51888319832) confirmed the same window, continuous visibility, second job exit and an empty writable editor at both final checks.

## Single Unicode key

Select `visible=draft-key` and `server2025=true` only. This manual mode uses the timing pilot's first-run setup on two separate disposable machines. It substitutes one Windows Unicode input pair for the marker write. The target must already have focus at both initial reads. No click, focus request, paste, retry or Enter is used. The native call rejects an active IME layout, held modifiers, a popup or a changed foreground owner. Windows can still change focus between a check and dispatch. Run only on a fresh isolated hosted desktop.

The test requests one lowercase x using a single SendInput call with two events. Fewer than two accepted events stops the attempt. The first matching accessibility read must arrive within two seconds. T3 needs both its value and document text to match. The test rechecks focus, identity and retention after a 550 ms wait, clears only the expected marker through the value API, then confirms the original representation twice. Failures stop the job. Discard its VM.

The readback interval starts just before native dispatch checks. It includes test overhead, process scheduling and accessibility polling. It excludes time spent waiting for the editor before dispatch. It cannot measure physical key latency, visible paint or earliest readiness. T3 uses forced accessibility and scratch onboarding. Savrion uses its new chat. Do not rank the products on this procedure.

## Draft timing

Run the manual Windows pilot with visible=draft-time and server2025=true. Leave other options off. Each product gets a separate fresh hosted machine. This mode removes the long waits before onboarding and between actions. Since 766e35a the first read is immediate on entering each helper. Only empty descendant lists can trigger another read (up to five three-second waits). An ambiguous screen stops the job. No action is retried.

The launch clock starts before process creation. The parent samples the Windows performance counter before subtracting elapsed launch ticks, rounding the elapsed milestones up to milliseconds. The helper records dispatch, SetValue return and successful readback after a 550 ms wait. The duration of the automation call alone does not measure paint or typing. The helper clears the marker and checks twice. Its successful exit bounds completion, and the parent rechecks the same window before reporting. Only numeric ticks from the final helper are accepted. No keyboard events, prompts or account actions are used.
