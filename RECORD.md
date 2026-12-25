# Record a manual trial

Use one operator and one private directory per session. The recorder does not launch apps or measure elapsed time for you. Use the same instrument for each app. Keep source observations separately.

Try this invented example in a fresh directory. It matches example.json.

```sh
node record.mjs trial new "time to first visible row" host1-warm-5 2 example A B
node record.mjs trial next
node record.mjs trial add 1 A 24
node record.mjs trial add 2 B 21
node record.mjs trial add 3 B 23
node record.mjs trial add 4 A 26
node save.mjs observations.json record trial export comparable
node summary.mjs observations.json
```

- **new** takes workload, condition, rounds, seed and two or more app labels. Use simple ASCII aliases for cross-shell compatibility. Complete balanced blocks are required. The directory must be new and under a trusted parent.
- **next** recovers the next planned observation from disk. Each add takes the printed slot number, app and a duration in milliseconds or one of timeout, crash, unsupported, missed, interrupted or invalid. Record failures in their original slots. Each observation gets its own file. The recorder refuses to replace an observation. Keep everything else outside this directory.
- **export** prints the timing JSON. It declares the measurements incomparable unless you explicitly add the word comparable after checking conditions. An eligible report requires complete data. Use the [report guide](REPORT.md) to interpret it. A two-round example is too small to rank products.

If a power loss leaves a partial file, keep the directory as evidence, log the aborted session and start a fresh session. Record external interruptions and protocol changes too. This journal catches common mistakes. It cannot prove the screen matched the labels or detect every manual edit.
