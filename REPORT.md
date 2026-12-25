# Report one timing workload

Use Node 24 in this folder. The following synthetic example is included as `example.json`. Two rounds demonstrate the format only.

```json
{
  "workload": "time to first visible row",
  "condition": "host1-warm-5",
  "comparable": true,
  "seed": "example",
  "apps": ["A", "B"],
  "rounds": 2,
  "runs": [
    {"round": 1, "app": "A", "condition": "host1-warm-5", "ms": 24},
    {"round": 1, "app": "B", "condition": "host1-warm-5", "ms": 21},
    {"round": 2, "app": "B", "condition": "host1-warm-5", "ms": 23},
    {"round": 2, "app": "A", "condition": "host1-warm-5", "ms": 26}
  ]
}
```

```sh
node order.mjs 2 example A B
node report.mjs example.json
node --test report.test.mjs
```

Save input as UTF-8 JSON, optionally with one leading byte order mark. Both `node report.mjs example.json` and `node summary.mjs example.json` reject malformed UTF-8. Use a filename in Windows PowerShell 5.1 because text pipelines can replace non-ASCII characters before Node receives them. A byte-preserving shell can pass the same bytes on stdin by replacing the filename with `-`.

In JavaScript use `report(readInput(filename))` for a file or `report(parseInput(raw))` for decoded JSON text. The report CLI writes JSON to stdout and returns 0 for a descriptive ranking, 2 for a withheld ranking or 1 for invalid input with a diagnostic on stderr.

## JSON schema

The root and each observation are plain objects. All listed fields are required except the mutually exclusive outcome fields. Extra fields are rejected. The CLI and `parseInput` reject duplicate keys within any one object, including escaped equivalents such as `"ms"` and `"m\u0073"`. Calling `report(data)` directly on a previously parsed object cannot detect discarded duplicates. Text must be nonempty without surrounding whitespace or ASCII controls.

| Root key | Value |
|---|---|
| workload | Text identifying one timed action with a common start and end. Use milliseconds throughout. |
| condition | Text identifying a frozen protocol, host, fixtures, instrumentation, deadlines, cache and profile state. Use a separate input per condition. |
| comparable | Boolean. Set true only after checking equivalent work and measurement across builds. Set false for any unresolved difference. |
| seed | Text used with order.mjs. Record this before measuring. |
| apps | Array of at least two distinct text labels, one per fixed build. The earlier label in each pair is its baseline. Labels are compared for uniqueness after NFC normalization and lowercasing. |
| rounds | Positive safe integer fixed in advance. With N apps, use a multiple of N for even N or 2N for odd N. |
| runs | Array in actual execution order, one outcome per attempted slot. Retain every failure and never sort or trim outcomes to fit the plan. |

| Run key | Value |
|---|---|
| round | Positive safe integer, starting at 1. |
| app | Exact app label. |
| condition | Actual condition identifier for that observation. |
| ms | Successful run only. A finite nonnegative number, including zero. |
| failure | Failed run only. Short text such as `"timeout"`, `"crash"` or `"unsupported"`. Replace the entire `"ms": 24` member with `"failure": "timeout"`. |

Keep manifests and raw timing logs separately. The report echoes the supplied runs. Use public-safe labels and failure codes.

## Reading the result

The report reproduces the seeded plan and checks exact round, app and position. Missing, extra, reordered, failed, unbalanced or incomparable observations make `eligible` false. Both `ranking` and `comparisons` become null. Inspect `reasons`, the complete `runs` array and `failures` with zero-based input indices. Per-app summaries count successes and failures for declared labels. Their timing statistics describe recorded successes only and are null without successes. Ineligible summaries may combine inconsistent runs and are for diagnosis only.

For eligible data the report compares every pair of apps. Each comparison subtracts the baseline from the other app in milliseconds. Negative means shorter time for the other app.

* `medianGapMs` subtracts the two apps' separate medians. When shown, `ranking` orders those individual medians from lowest to highest. Ties preserve input order and imply no preference.
* `medianDelta` takes the median **after** subtracting each round's paired times. Only this statistic receives `ci95`, a deterministic 95% percentile bootstrap interval over 10,000 resamples of pairs.
* `faster`, `equal` and `slower` count rounds for the other app relative to its baseline. If the signs of the median gap, median paired difference and slower minus faster disagree, including zero versus nonzero, `directionConflict` is true. Any conflict keeps the comparisons visible but sets `ranking` to null and explains why in `rankingWithheld`.

The example yields B at 22 ms and A at 25 ms with two identical differences of −3 ms. A point interval here says little about repeatability. In a separate synthetic test, B was faster in 32 of 40 rounds with a paired median of −10 ms, yet its separate median was 100 ms higher. The eight slowdowns matter even with a narrow paired interval. No winner is inferred.

The CLI checks labels and schedule, not actual equivalence, compliance or independent sampling. A ranking is descriptive. It cannot establish a winner or account for multiple comparisons, correlated sessions, order strata or sparse tails. Use a separate analysis for censored outcomes, success rates, stratified startup experiments or clustered sessions. Keep reported failures in all reliability denominators.
