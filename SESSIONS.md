# Repeated timings within independent sessions

Use this report when several rounds share a session's environment. Every independent session contributes one value per app and one paired difference per comparison. Longer sessions get no extra weight. Decide the independent unit and warmup protocol before running. Repeated launches sharing one boot, cache or thermal history may form one session. If sessions on a machine share substantial noise, consider the machine the independent unit or use a hierarchical analysis.

## Input and commands

Use Node 24. From this folder, save the synthetic example below as `sessions.json`. It demonstrates descriptive output with two sessions.

```json
{
  "independent": true,
  "sessions": [
    {"id":"one","data":{
      "workload":"first row","condition":"steady","comparable":true,
      "seed":"example","apps":["A","B"],"rounds":2,
      "runs":[
        {"round":1,"app":"A","condition":"steady","ms":24},
        {"round":1,"app":"B","condition":"steady","ms":21},
        {"round":2,"app":"B","condition":"steady","ms":23},
        {"round":2,"app":"A","condition":"steady","ms":26}
      ]
    }},
    {"id":"two","data":{
      "workload":"first row","condition":"steady","comparable":true,
      "seed":"example","apps":["A","B"],"rounds":2,
      "runs":[
        {"round":1,"app":"A","condition":"steady","ms":27},
        {"round":1,"app":"B","condition":"steady","ms":28},
        {"round":2,"app":"B","condition":"steady","ms":31},
        {"round":2,"app":"A","condition":"steady","ms":30}
      ]
    }}
  ]
}
```

```sh
node sessions.mjs sessions.json
node --test sessions.test.mjs
```

Use `node sessions.mjs -` for standard input. The JavaScript API is `sessions(parseInput(raw))`, importing `sessions` from sessions.mjs and `parseInput` from report.mjs. The input requires exactly the two top-level fields shown. Supply a boolean independence declaration and a nonempty array of sessions. Each entry requires a unique text ID and a complete [single-workload input](REPORT.md) in `data`. Use the original observations, not the output of report.mjs. Separate sessions can have different seeds and balanced round counts. Keep workload, condition and ordered build labels identical. Plan distinct randomized orders across sessions where possible.

## Interpretation

* Each app's `sessionMediansMs` summarizes its within-session medians. Its p95 describes the session medians. `worstRunMs` retains the slowest individual successful run across all sessions.
* For each pair, subtract the earlier-listed build's time from the later one's in every matched round, take the median within each session, then the median across sessions. This gives `medianDelta`. The example gives −3 and +1 ms, then −1 ms overall. `n`, `faster`, `equal` and `slower` count sessions. The example has one faster and one slower.
* `medianGapMs` subtracts the two apps' separate medians of session medians. `directionConflict` flags a sign disagreement among this gap, the paired median and the balance of faster versus slower sessions, including ties. `conflictsWithin` lists individual sessions with disagreement. No overall ranking is produced.
* `ci95` uses the deterministic 10,000-draw percentile bootstrap from stats.mjs, sampling independent sessions with replacement by resampling their paired medians. All rounds stay together through each session statistic. The interval describes the median of those paired medians. No within-session confidence intervals are displayed.
* For fewer than six sessions the report shows descriptive statistics with a null interval. Even the full sample range covers the population median with probability only 1 − 2^(1−n) for independent identically distributed continuous observations, at most 93.75% for five sessions. Six is a mathematical lower bound for this range argument, not evidence that six provides reliable bootstrap coverage. Small samples, ties, different session lengths and dependence can still distort intervals. This analysis does not correct for multiple comparisons, order effects or time trends.

## Invalid and failed attempts

The CLI substitutes `withheld` for free-text failure descriptions throughout the result. The JavaScript API retains original failure descriptions. Use public-safe session IDs, seeds and labels because they appear in CLI output.

Exit 0 means the data passed the structural and comparability checks. Exit 2 keeps the submitted sessions, failure records, attempt counts and diagnostic summaries but withholds both aggregate summaries and paired comparisons. This happens for any failed or incomplete session, imbalance, order mismatch, inconsistent workload or build list, or missing assurance of independence or comparability. Use `independent: false` for uncertain independence. Keep every attempt and label a failed run with `failure` instead of `ms`. Do not replace failures by zero or silently remove sessions.

Malformed input, duplicate JSON keys or duplicate session identifiers give a diagnostic on stderr and exit 1. IDs are checked after NFC normalization and lowercasing. The tool cannot verify independence, detect omitted entire sessions, or establish that a declared condition was actually maintained. Keep the predeclared schedule and source logs separately.
