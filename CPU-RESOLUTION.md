# Observed Windows CPU increments

Use Node 24, with no package installation, network access or Windows process queries. Keep cpu-resolution.mjs beside pilot-report.mjs, report.mjs, order.mjs and stats.mjs. The accompanying tests use synthetic records only.

```sh
node --test cpu-resolution.test.mjs
node cpu-resolution.mjs series.json
node cpu-resolution.mjs series.json producers.json
```

Supply one UTF-8 JSON array of records in observation order. Each record has exactly two fields. The run field is the decimal workflow run ID as a string. The input field is the complete ordinary JOBPILOT object after its log prefix, including all samples. Use a dash for stdin in place of a file. CPUDIAG records lack the measured interval durations needed here. Keep failed attempts. Use one coherent batch with the same collection protocol.

Exit 0 means the supplied data support an observed increment and a sensitivity calculation. Exit 2 still emits JSON with the reasons for withholding them. Exit 1 rejects invalid data, duplicate JSON keys, repeated run and product pairs, duplicate complete records or mismatched producer declarations. The module exports estimate(series, producers) for parsed input. Use the CLI on original JSON to check for duplicate keys.

## Provenance

The optional producers.json is one object mapping every submitted run ID to a full reviewed source revision. This example uses a placeholder run ID.

```json
{"101":"06affa357fcb2d682eaf0025689461e91dd167e8"}
```

Only this [reviewed protocol](https://github.com/savrion-app/desktop-agent-bench/tree/06affa357fcb2d682eaf0025689461e91dd167e8) is accepted in the optional map. Without it declaredRevision is null. A matching declaration does not authenticate logs, prove independence or detect missing attempts. The output keeps provenanceVerified, comparable and screenVerified false. Verify the run, attempt, workflow revision and completeness separately before attributing results. The regular job-v1 label alone is insufficient to identify a specific workflow revision.

In that revision the ordinary pilot waits 150 seconds after observing a first root window, checks the window at both sampling endpoints and requests 60 intervals of 1000 ms. The observer differences opening job CPU counters, including kernel and user time. Its elapsed times measure scan start to scan start. Separate hosted jobs may have different screens, activity and resources.

## What the estimator measures

- Interval CPU milliseconds must convert back to exact integer 100 ns counts. That unit is the storage precision. Actual increments can be much larger.
- commonDivisorMs is the greatest common divisor of positive counts from complete records, converted to milliseconds. Each row also reports its own grid and smallest positive value. A zero-only row has no local grid.
- directHits counts intervals equal to one pooled increment. recordsWithDirectHit counts distinct records containing such an interval. This estimator requires a direct hit in at least two records as a conservative evidence check. An arithmetic divisor alone may be smaller than anything observed. Failures or a whole-run CPU value beyond reported capacity also withhold observedStepMs and the oneStep scenarios.
- One whole-run step in percentage points of one core equals 100 times observedStepMs divided by that record’s summed ElapsedMs. Divide by the individual record’s reported core count for machine percentage points. The sensitivity scenario removes or adds one step to the total, with a lower floor of zero. It applies once to the whole observation. Adjacent intervals share their interior endpoints.
- For example, a 15.625 ms step over 60,000 ms on four reported processors changes machine CPU by about 0.00651 percentage points. This is illustrative. The estimator derives its step from the supplied data.

A coarse grid can hide brief activity. A zero value means no recorded CPU increase. A sparse series can yield an apparent increment larger than the underlying step. Mixed environments can produce a very fine common divisor. Direct hits do not prove a system timer frequency, a hardware resolution or a minimum detectable workload. The one-step scenario is neither a confidence interval nor a bound on missed work, observer overhead or scheduling effects. Do not rank applications or infer regressions from it.

An interval also triggers the capacity warning when CPU time exceeds the number of logical cores multiplied by elapsed time plus both adjacent scan durations and a 32 ms allowance per core for counter rounding. This is a conservative screening heuristic.
