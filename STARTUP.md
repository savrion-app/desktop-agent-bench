# Native launch to first accepted character

Proposed matched protocol. The separate [Windows pilot](OBSERVATIONS.md) waits for a verified editor and measures later input. Those trials cannot estimate the success rate at a predetermined launch delay.

## Try the analysis offline

Run `node startup.mjs startup-example.json` with the supplied invented data. The example returns 2 because its pairs are not independent. Both A trials retained the input. One first showed it by 1 second. B retained one of two. This illustrates why successful launches alone give an incomplete picture.

For one host, condition and target delay, log two launches per round in the exact order from `node order.mjs 2 example a b`. Use a balanced even round count. For multiple delays, use the [delay schedule](DELAYS.md) and each delay's own seed. Preserve the full interleaved record alongside separate files for each delay. The analyzer checks order within a delay only.

All times are milliseconds from launch request. The deadline covers confirmation too. Tolerance limits the absolute difference between actual and planned injection time.

Allow time for observation after the latest permitted dispatch plus 500 ms of retention. The analyzer withholds inference if that leaves no time for observation. Inspect dispatch distributions and check for unequal scheduling and censoring even within tolerance. A positive margin alone does not establish a fair comparison.

- On success, record sent, observed, restored and confirmed. Confirmation must follow restoration and be at least 500 ms after observation.
- Otherwise record sent and one failure code. Choose wrong-target, missing, duplicate, overwritten, submitted, crash, timeout or harness. Use null for sent only when a crash or instrumentation failure prevented dispatch.
- Use independent true only for independent pairs. Shared sessions need a separate block analysis. See [paired success rates](BINARY.md). An out-of-tolerance dispatch or harness failure withholds inference for the file.

The curve shows cumulative fractions of all attempts by first observation, after retention checks. A missing curve means zero retained inputs. Latency summaries cover successful trials only. Exit 1 indicates invalid input, 2 indicates no inference and 0 indicates an independent-pair result. Check inference.withheld for additional interval limitations. This tool cannot verify actual focus, machine state, restoration or the operator's classifications.

## Eligibility

Include a pair only if both release builds can start as fresh native processes in isolated disposable desktops with equivalent local fixtures, no accounts or outbound traffic, no real agents, and the same user goal. Start in an empty editable conversation using normal launch defaults. Match onboarding state, project size, history, extensions, display, keyboard layout, accessibility settings and power mode. Disclose unavoidable differences. Compare first-run setup, session restore and background-resident launches separately. If reliable input delivery or observation requires modifying just one build, report that comparison as unsupported.

Freeze versions, binary hashes, machine images, instrumentation, deadlines, trial counts and exclusion rules before collecting results. Keep binaries at stable paths. Never direct keyboard automation at a personal desktop.

## Conditions and order

* **Cold** means the first launch after a fresh OS boot with the same predeclared idle criterion. Reboot separately for each arm. Document persistent caches and prefetching. A new profile alone does not qualify.
* **Warm** means one untimed identical launch and clean exit immediately before each measured launch, with a fixed settling interval. Verify the app and its helpers exited. Use independent copies of matched profiles. Cross cold and warm runs with fresh and returning profiles where feasible, using a separate profile for warming a fresh-profile trial.
* Pair runs on the same host, condition and target delay. Randomize balanced AB and BA order with a recorded seed. Choose sample sizes from a separate pilot for the desired precision. Keep all scheduled runs. Replace a whole pair only for documented external interference or harness failure under the predeclared rule. Publish exclusions and original records. Slow launches, crashes and lost input count.

## Send once per launch

Use one host monotonic clock. Start immediately before requesting process creation. At a randomized, preassigned launch-relative delay, send one printable key down and up through the isolated desktop's native keyboard path. Use identical delay grids around the expected transition, including 1 s. Record actual injection time and scheduling error. Leave the initial desktop inert. Do not wait for focus, click, paste, retry or target a control directly. A missing window at dispatch counts as a failed opportunity unless the character subsequently arrives.

Observe passively through the same OS accessibility mechanism. Record the first observation of exactly the expected character in the intended composer. Confirm it remains there without duplication or submission 500 ms later and after initial restoration. Predeclare a common observation timeout. Log wrong destination, missing, duplicate, overwritten, crash and timeout separately. A keydown elsewhere can still yield valid input. Report observation resolution and monitoring overhead. This tests synthetic OS keyboard delivery. Physical input and visible paint require separate evidence.

## Analysis

For each condition and assigned delay, report accepted / attempted, paired success-rate difference and discordant pairs. Distinguish a key **sent at** 1 s from a character **observed by** 1 s. Plot the fraction of all launches with confirmed success by each time, using the first observation timestamp after validation. Failures stay in the denominator. Report launch-to-observation and injection-to-observation medians and p95 among successes with counts. Compare paired latency only where both succeeded and label selection bias. Avoid pooling delays or declaring a faster build from successful trials alone.

Compute 95% percentile intervals from 10,000 seeded bootstrap draws. Resample independent matched pairs together within condition, delay and order strata. If sessions share noise, resample entire balanced session blocks instead. For multiple machines, resample machines first, then blocks within machine. Recompute each statistic per draw. Flag sparse tails and undefined draws. With zero misses include an exact binomial upper bound for independent trials, since a bootstrap of identical outcomes hides uncertainty. Limit single-host conclusions to that host.
