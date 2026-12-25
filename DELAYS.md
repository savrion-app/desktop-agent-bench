# Precommit a native startup delay schedule

Use with [STARTUP.md](STARTUP.md). This generator only writes JSON to standard output. It does not launch apps or send input.

```sh
node delays.mjs 20 host1-warm-01 500 750 1000 1250 1500
node --test delays.test.mjs
```

Before collecting data, freeze the mapping of `a` and `b` to builds, condition, host, session, delay grid, rounds, seed, deadlines and exclusion rules. Use a distinct master seed for each session and condition. Archive the emitted JSON, command, generator and order module versions in a dated read-only record. Keep the assigned schedule even when outcomes are missing. The example uses 20 rounds per delay, five delays, 100 pairs and 200 launches. Select the actual sample size from the independent pilot.

## Read the schedule

Execute `pairs` in listed order. Each pair has a one-based global `pair`, a one-based local `round`, a target `delayMs` and two consecutive arms in `order`. Measure the delay separately from each arm's own launch. Restore the prescribed starting condition before each arm, including separate reboots for cold tests. Record actual injection time, success or failure, and both clocks from STARTUP.md alongside the assigned pair. Preserve missed attempts. Do not shift later assignments to fill a gap.

Each round visits each delay once. The sorted numeric grid becomes decimal labels for `plan(rounds, interleaveSeed, labels)`. The interleave seed is the master seed plus `/grid`. With D delays, complete blocks take D rounds for even D or 2D for odd D. Choose a multiple of that count for full within-round position and directed neighbor balance. The output flags partial cycles. Transitions across rounds are outside this guarantee.

Each entry in `strata` exposes its delay and derived seed, the master seed plus `/pair/` and the decimal delay. Filtering pairs by that delay in execution order gives exactly `plan(rounds, stratum.seed, ['a','b'])`. Each consecutive two-round block at that delay has one AB and one BA. This requires even rounds. The example's 1,000 ms order can be verified independently.

```sh
node order.mjs 20 host1-warm-01/pair/1000 a b
```

Use a separate timing journal per delay with its derived seed, local round and literal aliases `a`, `b`. Keep global pair IDs and extra instrumentation in a companion log. Report success and latency separately per assigned delay. The schedule balances order within delays and does not guarantee independent observations or eliminate load drift.
