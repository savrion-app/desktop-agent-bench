# Frame pacing under load

Measure the spacing between successive presentations or rendering callbacks during a controlled, continuously moving workload. This portable analyzer runs offline on Node 22 or newer and does not launch, instrument or interact with an app. A presentation trace describes what the capture tool recorded at the compositor. A callback trace describes scheduling on the page. Neither proves physical display output or input latency.

## Plan the measurement

1. Pick one visible interaction, such as scrolling a fixed history while a synthetic agent streams output. Freeze the fixture size, scroll path, duration, input rate, output rate, open panels and background workload. Run the same interaction without background work as a control. Avoid idle periods where a healthy app should skip drawing.
2. Record fixed display refresh rate, monitor, display scale, window size, power mode, compositor and tracker version. Keep the test visible in an isolated test environment. Separate reduced motion, throttling, variable refresh and different display modes into distinct conditions. Confirm the capture can observe the target cadence before comparing builds.
3. Use a predeclared start and stop independent of the sampled frames. An external clock or recorder must be able to end the measurement during a freeze. Capture monotonically increasing frame timestamps in milliseconds on that same clock. Select one target surface. Prefer actual presentation events for visible pacing. If using requestAnimationFrame, collect timestamps in memory, write after the run and measure the recorder's overhead. Keep callback traces separate from presentation traces. Record input-to-visible-response timing independently.
4. Mark recorder loss, hidden windows and refresh transitions using independent evidence. Split the trace into continuous segments at those boundaries. A long interval alone is insufficient evidence of capture loss. Keep stalls, failed launches, timeouts and abandoned attempts in the trial journal. Replacing or silently skipping them favors unstable builds.
5. Freeze warmup, sample count, ordering and the primary metric in advance. Alternate balanced build order across independent sessions. Treat frames from a run as correlated. Compare run-level outcomes across independent units, retaining any incomplete runs and explaining their exclusions. Do not feed individual intervals to a bootstrap that assumes independent runs.

## Input and command

Save this synthetic 100 Hz example as `trace.json` in the toolkit folder.

```json
{
  "source": "presentation",
  "startMs": 0,
  "endMs": 80,
  "segments": [
    {"hz": 100, "timestampsMs": [0, 10, 20, 40, 70, 80]}
  ]
}
```

```sh
node frames.mjs trace.json
node --test frames.test.mjs
```

Use `node frames.mjs -` for standard input. The JavaScript API exports `frames(trace)`. The CLI accepts UTF-8 JSON and prints aggregates per trace and segment, without echoing raw timestamps or input paths.

* The root requires exactly `source` (`presentation` or `callback`), finite nonnegative `startMs` and `endMs` with end after start, and a nonempty `segments` array.
* Every segment requires a positive numeric `hz` such as 59.94, 60 or 120, or null for unknown or variable refresh. Use the actual reference cadence, not a rate inferred from the measured app. Every segment also requires `timestampsMs`, an array of strictly increasing finite timestamps within the capture bounds. Ordering applies across segments too. For a completely missing capture, supply one segment with an empty timestamp array.
* Each segment after the first also requires `boundary`, one of `capture-gap`, `hidden` or `refresh-change`. It explains the interval between the previous last sample and this segment's first. That interval remains visible under `gaps` and contributes no estimated misses. If only a time difference is available and the cause is unknown, leave it within the segment.

## Check the capture window

For comparison runs use `node frames.mjs trace.json capture.json` or `frames(trace, capture)`. Supply an independent record with exactly these fields, for example `{"startMs":0,"endMs":80,"complete":true,"resolutionMs":0.1}`. Freeze the window in the trace clock domain before measuring. Set `complete` from independent evidence that recording finished without loss. Give the clock quantum in milliseconds, assuming rounding to the nearest tick. Zero accounts only for numerical roundoff.

The result sets `windowVerified` to false for an unfinished or mismatched window, causing exit 2 and a null aggregate estimate. Omitting the record leaves this flag null. Treat one-file output as diagnostic only. A recorder that moves the end to its last surviving sample can otherwise appear to have full coverage. The tool cannot authenticate a completion declaration.

## Reading the result

Within each segment successive timestamps give intervals. The example yields 10, 10, 20, 30 and 10 ms. The median is 10 ms, nearest-rank p95 and maximum are 30 ms. Two consecutive stutter intervals account for three estimated missed slots out of eight, or 37.5%.

* `intervalMs` summarizes all observed intervals, with the usual average of two middle values for even sample counts. `atLeast50Ms` and `atLeast100Ms` count intervals meeting fixed duration thresholds. `timeIn50MsIntervals` sums their entire durations at or above 50 ms, including the first 50 ms. These counters complement the tail percentiles. Review the maximum as well.
* `estimate` uses each segment's nominal period T = 1,000 / hz. An interval d contributes max(0, round(d / T) − 1) missed slots. A stutter interval has at least one such slot. `longestStutterStreak` counts consecutive stutter intervals within a segment. `missedFraction` divides total missed slots by observed interval count plus missed slots. This is a dropped-frame proxy under a fixed one-frame-per-refresh expectation. Callback jitter, timer precision, buffering, animation caps and intentional frame skipping can all change the estimate. Never describe these counts as verified hardware drops.
* An incomplete trace has no aggregate estimate. Segment statistics describe observed portions only. A segment and its aggregate also lose their estimates if the clock uncertainty crosses a slot decision (`slotAmbiguity`). The `cadenceMismatch` flag suppresses estimates when a fixed-rate segment spans less than one reference period or the running slot total differs from elapsed periods by more than one at any sample, allowing for clock uncertainty. Inspect these flags even on exit 0.
* Fixed millisecond thresholds include a small floating-point allowance. `near50Ms` and `near100Ms` count intervals within the supplied clock quantum plus this allowance of the thresholds. They overlap the nominal counts. Avoid exact threshold claims for these intervals. Edge warnings include both clock and floating-point uncertainty.
* With unknown cadence or no intervals the estimate is null. A single unknown-rate segment suppresses the aggregate estimate while fixed segments retain theirs. The aggregate interval distribution weights intervals equally, so higher refresh segments may dominate. Compare like rates and inspect segments individually.
* `coverage` is observed interval time divided by the full capture duration. `leadingMs`, `trailingMs` and `gaps` expose the remaining time. With no samples both edge lengths are null. A stall between recorded samples counts as observed time even when extremely long. Full coverage does not guarantee a reliable recorder.

Exit 0 indicates a trace with no flagged completeness problems. Exit 2 still returns diagnostics and sets `incomplete` for any hidden or capture gap, a segment with fewer than two samples, or a long unobserved edge or refresh transition. The warning threshold is 1.5 nominal periods, or 50 ms for unknown rate. A transition uses the larger of its adjacent thresholds. These are explicit diagnostic conventions. Review shorter boundaries too. Exit 1 rejects malformed data, duplicate keys or invalid timestamps. No exit code declares a product faster.
