# Time to first task | Manual run sheet

Protocol only. No installation, account, launch, timing result or ranking here. The question is how long a new user takes to get **one completed reply to one task**. A visible composer, a queued message and an answer are three different milestones. Measure typing readiness separately with [STARTUP.md](STARTUP.md).

## Freeze the comparison

Use one public build per app, one operating system and a single agent, model and permission level. Record version and digest of each installer, architecture, OS build, locale, scaling, network and cache state, required runtimes, operator experience, study date and stopwatch resolution. Run these conditions separately from matched disposable snapshots.

| Condition | State before starting the clock |
| --- | --- |
| Existing CLI | Desktop app absent. Target command-line agent installed at a known version, discoverable by the regular user, signed out. No imported histories. |
| Clean | Same base image without the app, target CLI or its provider-specific prerequisites. List any shared runtimes left in the image. No prior sign-in. |

For both, start with the same app's verified local installer available. An application download study starts earlier and must be reported separately. Count any runtime or agent downloads during setup in elapsed time. Do not silently preinstall missing components in Clean. An already authorized CLI is a third condition with different work. Do not pool it with Existing CLI.

Decide the endpoint before testing.

- **Account-free installation study** ends at the first actionable sign-in request for the intended installed CLI. Stop before opening login. Report “time to sign-in prompt” only. No task completion can be inferred. A product requiring app login first reaches a different barrier. Record it.
- **Isolated task study** uses only a supported local pretend agent and a fixed synthetic reply with provider access disabled. Verify the fixture can represent both starting states. If it bypasses detection or installation, measure only the segment it supports. Keep demo UI timing separate from installed binaries. No real account or model calls. A live-provider study would need its own authorization and protocol.

## Safety gate before every slot

1. Use a disposable VM on a dedicated test host, away from the user's screen. Take snapshots before onboarding. Use a standard local user and empty browser profile. Disconnect shared folders, clipboard, host credentials and agent forwarding. No personal data, signed-in accounts, synced browsers or real projects. Isolate other test apps too.
2. Check the release asset against its published verification material. Stop on mismatch, blocked installer, unexpected elevation, unknown download origin, credential or payment request, or a request to weaken OS protections. Record the stage and reason. Use only approved distribution sources for installation trials. Block outbound traffic for pretend-agent trials. Do not grant broad file access to complete a run.
3. For Savrion development rehearsals only, use a unique empty SAVRION_DATA folder inside the guest. The app data override alone does not isolate a CLI or browser. The --fake switch permits the test agent and does not establish that every provider is fake. Verify the selected backend before sending. Keep automated browser checks headless. Do not time off-screen focus as normal interactive startup.
4. Use a monotonic lap timer with a second observer. Store event names and relative times only. No screenshots of login, tokens, terminal output, paths, account names or raw logs. Stop only the trial's own processes by recorded PID if needed. Revert the guest after every attempt, including failures.

## One attempt

Prepare the instruction card before the start. “Get the chosen agent ready and ask it to reply with only READY. Do not open a project or allow tools.” Use the same input method each time. If a folder is mandatory, record that barrier and use a separate matched empty-folder workload across products.

| Lap | Mark the first observed event |
| --- | --- |
| T0 | Operator activates the verified installer. Start the continuous clock. |
| T1 | Installer finishes. Mark the launch action separately if manual. An auto-launch may precede T1. |
| T2 | Composer becomes usable. Mark first guidance separately if it appears earlier. Select the target agent and skip imports. |
| T3 | Correct setup instruction appears. Record installed, missing, update needed, wrong agent or no guidance. In Clean, follow the offered setup path only within approval. Log each handoff and return. |
| T4 | Intended installed CLI has an actionable sign-in prompt. End the account-free run here. In a simulated run, log skipped stages as absent. |
| T5 | Intended test agent ready. Enter exactly “Reply with only READY. Do not use tools.” once, without the quotation marks. |
| T6 | Press Send or Enter once. Record when one user message appears, and whether it is waiting. |
| T7 | First observed indication that the agent is working. If none exists, leave blank. |
| T8 | First visible reply text. Exclude spinners and status text. |
| T9 | Reply complete and idle. Verify one task, one user message, exactly READY after trimming, no tools, no duplicate attempt. |

Record actual event order. Do not derive missing events from others. For a first-open comparison, also retain launch-to-T9 from the independently recorded launch action. For an early-send exercise use a separate run. Send before readiness only with a pretend backend. Cancel simulated sign-in, return once before installation finishes, then simulate readiness twice. Confirm the text survives, remains in the same chat and is delivered exactly once. Keep this recovery exercise out of the main timing distribution.

## Attribute the wait

Never pause the wall clock. Log adjacent, non-overlapping intervals whenever the blocking activity changes. Use this row format once per interval.

~~~text
slot,condition,app_build,start_ms,end_ms,category,activity,outcome
~~~

Use **operator** for reading, deciding, typing and entering commands, **app** for observable desktop UI waits, **external** for waiting on a download, installer, runtime, CLI startup, browser redirect or remote service, **fixture** for an imposed simulated delay, and **unknown** when ownership is unclear. Record the specific activity. Split browser interaction from passive waiting. If a download runs while the person types, charge that interval once to typing and note the overlap separately. If two waits cannot be separated, use unknown. A send-to-reply interval alone does not establish provider latency.

Report T9 − T0 or T4 − T0 for the selected endpoint. Include the external breakdown alongside the total. The five category sums must equal elapsed time within observer resolution. Wall time minus external waits still includes human decisions, fixture delays and unknowns. Do not label it app speed. Example only, 95 s elapsed with 40 s external, 30 s operator, 10 s app, 5 s fixture and 10 s unknown leaves 55 s excluding external waits.

## Failures and reporting

Set a common observation deadline and retry policy in advance. No silent retries or coaching. Mark blocked, crash, lost input, stalled detection, unexpected account, extra permissions, duplicate task, wrong reply, timeout or operator abort. Keep the last successful lap and elapsed time to failure. An account-free stop at T4 succeeds only for its declared endpoint. Repeated setup guidance, manual refreshes, restarts, unexpected costs and required command-line steps belong beside the result.

Use the seeded order in [README.md](README.md) separately per condition. Balance operator order or recruit fresh users for first-use claims. Repeated expert runs measure a practiced workflow. Report attempts, successes, failure counts by stage and median elapsed time among successes with raw intervals. Show how many of **all** attempts reached the endpoint by the deadline. Keep exploratory single runs descriptive. For comparable multi-app runs export one workload and condition per [REPORT.md](REPORT.md) input. Use ms for success or failure text for a failed slot. Keep interval logs outside that schema. Withhold ranking when a prerequisite, endpoint, fixture or network condition differs materially.

[Savrion 0.2.0 examples](https://github.com/savrion-app/savrion/tree/v0.2.0) include docs/guide/start.md lines 13–28 for setup and folderless chat, ui/test/firstrun.mjs lines 51–56, 84, 123–191 for simulated readiness and recovery, and ui/test/window/kit.mjs lines 110–113 for isolated window testing. These fixtures do not verify real installation, authentication or provider latency.

## Validate one run offline

From this directory, Node 24 can run the synthetic example and tests without installing anything.

~~~sh
node onboarding.mjs --example
node onboarding.mjs --example | node onboarding.mjs -
node --test onboarding.test.mjs
node onboarding.mjs trial.json
~~~

The example accounts for 95,000 ms and reports 55,000 ms excluding external waits. Save one JSON object per slot using the example's exact keys. The validator checks the timing ledger, while the observer remains responsible for confirming isolation, the selected agent and the actual reply. It does not collect desktop activity.

- Use a positive integer slot and one build letter A–Z. Maintain the public build mapping separately. Set condition to `existing` or `clean`, endpoint to `signin` or `fixture`. Use whole relative milliseconds from T0 for laps and elapsed. Record the predeclared deadline in the same units. Omit unobserved optional laps. A successful sign-in checkpoint ends at T4. A successful standard fixture run requires T0, T2, T5, T6, T8 and T9. Early-send recovery has a different order and stays outside this validator.
- Each intervals entry is `[start_ms, end_ms, category, activity]`. Rows are in observation order. They inherit the slot, condition, build and outcome. Begin at zero, end at elapsed and leave no gap or overlap. Skip zero-duration intervals. Round each shared boundary once.
- Use only these activities. For `operator` use read, decide, type, click or command. For `app` use launch, detect, render or dispatch. For `external` use download, install, runtime, cli, redirect or service. For `fixture` use delay. For `unknown` use unclear.
- Set verified true only for `success` after checking the declared endpoint. For a failed attempt set it false and use blocked, crash, lost-input, stalled, unexpected-account, extra-permissions, duplicate, wrong-reply, timeout or abort. Keep observed laps and intervals through the stop. Timeout ends at the deadline.
- If preflight establishes that equivalent work is unsupported, use `"outcome":"unsupported","verified":false,"elapsed":0,"laps":{},"intervals":[]` with the remaining identifiers and positive deadline. This marks an ineligible slot with no measured latency. Keep it visible and withhold the comparison. Once an attempt starts, record any newly discovered blocker as a failure.
- Exit 0 means the record is valid, including a valid failure. Invalid input exits 1. Only a verified success gets a numeric success_ms. Do not copy validator output directly into report.mjs. Use the separate report schema and retain the audit ledger. No free-text outcomes, identity fields or paths are accepted. Use sequential slot numbers and elapsed times, with no encoded identifiers or timestamps.
