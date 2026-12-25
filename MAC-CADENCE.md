# Check macOS sampling cadence offline

Pass the original macos-idle-v1 JSON on stdin. The original importer and its output stay unchanged. This optional command wraps its result in a macos-cadence-v1 report under summary. It reports the shortest and longest observed intervals in seconds, or null without an interval. Absolute ticks and process identifiers are omitted.

```sh
node --test mac-cadence.test.mjs
node mac-cadence.mjs < synthetic.json
node mac-cadence.mjs 2 1000000000 0 < synthetic.json
```

The example uses the two-snapshot fixture in MACOS.md. Supply planned sample count including baseline, interval in nanoseconds and inclusive tolerance in nanoseconds. These are decimal integers. Choose the schedule and calibrate tolerance before the study. Zero tolerance is for the synthetic example. Without arguments the timing verdicts are null.

Both requested and observed counts must match the plan. Each interval and each observation relative to the baseline must be within tolerance of its target. The latter catches cumulative drift. Comparisons use exact integer arithmetic before conversion to seconds. A long interval signals a gap but does not establish how many samples were skipped.

Exit 1 indicates invalid input or arguments. Exit 2 retains a diagnostic report for an excluded observation or failed schedule. Exit 0 means the supplied checks passed. Require passesImportAndCadence to be true for both members of a pair and verify the workload, pressure, sleep and process coverage separately. Retain exclusions and repeat affected pairs together.
