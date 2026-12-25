# Audit interleaved startup trials offline

**Version 2** requires a separate plan archived before collection. Use the original JSON schedule from [DELAYS.md](DELAYS.md) and a settings file for one session and condition. Follow [STARTUP.md](STARTUP.md) for measurement rules. No apps are launched.

Create `settings.json` with exactly these four fields. Choose a deadline with enough room beyond the longest delay, dispatch tolerance and 500 ms confirmation window for observation and restoration.

```json
{"condition":"warm","deadline":5000,"tolerance":10,"independent":false}
```

Save the first command's JSON output as a new `plan.json` in UTF-8. Archive it independently before the first trial. After collection, run the second command.

```sh
node grid.mjs --plan schedule.json settings.json
node grid.mjs plan.json observations.json
node --test grid.test.mjs delays.test.mjs startup.test.mjs
```

The version 2 plan wraps the unchanged version 1 delay schedule and a copy of the four settings. In JavaScript use `gridPlan(schedule, settings)` then `grid(plan, observations)`. The audit rejects a bare schedule, missing or additional settings and any mismatch with the journal. Results include the audited settings. Existing observation files retain their format. For older sessions use only settings independently archived before collection. Without that evidence an earlier session cannot establish a precommitted comparison. Editing both plan and journal together is outside the audit's detection capability.

The observation file has exactly five fields. Use a short nonidentifying `condition`, common millisecond `deadline`, dispatch `tolerance` in milliseconds, Boolean `independent` and an array `runs`. Set independence to false unless justified. Record one flat row per attempt, in execution order. Each row copies the scheduled global `pair`, within-delay `round`, assigned `delayMs` and current `app` alias. Use one-based pair and round numbers. These two example rows illustrate a single AB pair. A complete journal must include all pairs.

```json
{
  "condition": "warm",
  "deadline": 5000,
  "tolerance": 10,
  "independent": false,
  "runs": [
    {"pair":1,"round":1,"delayMs":1000,"app":"a","sent":1003,"observed":1025,"restored":1340,"confirmed":1530},
    {"pair":1,"round":1,"delayMs":1000,"app":"b","sent":1001,"failure":"missing"}
  ]
}
```

All observed timestamps are milliseconds from that arm's launch. The actual `sent` time may differ from the assigned delay. Confirm success after restoration and at least 500 ms after observation, within the deadline. Failure rows use one of `wrong-target`, `missing`, `duplicate`, `overwritten`, `crash`, `timeout`, `submitted` or `harness`. Only crash and harness permit null `sent`.

The audit regenerates the entire schedule, checks every attempt at its exact index, then passes rows in original relative order to the startup analyzer with each delay's own seed. It performs no sorting or matching of attempts. Retain the original failed journal separately from any replacement attempt. The audit cannot prove when a schedule was frozen or detect fabricated measurements assigned valid labels.

Exit 1 rejects invalid input. Exit 2 returns descriptive results with inference withheld at one or more delays. Exit 0 means no such withholding. Check `completeDelayCycles` separately for partial interleaving blocks. Results are per delay, with pointwise intervals and no adjustment for multiple comparisons. Keep the assigned delay distinct from the fraction observed by one second.
