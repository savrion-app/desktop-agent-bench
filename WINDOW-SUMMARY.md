# First root window and later process starts

Use Node.js 24 from the toolkit root. These offline commands use only built-in Node modules and the toolkit's existing readers. The tests construct synthetic records in memory. They need no saved runs, installation, network, Windows desktop or account.

```sh
node --test window-summary.test.mjs
node window-summary.mjs series.json
node window-summary.mjs series.json revisions.json
node window-summary.mjs --logs RUN1 FILE1 RUN2 FILE2 RUN3 FILE3 revisions.json
```

Supply a UTF-8 array in the [pilot repeat format](PILOT.md). Use one original job-v1 record per product per batch, at least three complete batch lineups and a common OS and core count. Keep failed observations. A single dash reads the series from standard input. No output file is created. Do not feed the program a repeat summary, a discovery record or a first-character trace.

## What the timing evidence supports

* **record-only** is the result for a JSON series. The original log timestamps and rounded first-window messages are absent. A series cannot establish whether those messages existed or agreed. Use this mode for descriptive replay.
* **matched-log-lines** requires the original complete UTF-8 pilot exports. Replace each RUN and FILE with a decimal run ID and its local file. The final revision map is optional. The existing log reader checks job boundaries, timestamps, product identity and duplicate exports. This mode additionally requires one first-window message in the measurement step for each product. Its timestamp must be strictly earlier than the same job's JOBPILOT entry, comparing up to nine fractional digits. The integer milliseconds must match the record rounded to nearest, with exact halves going to even. An equal timestamp is ambiguous and fails. Exports without this evidence cannot receive this designation. Keep the source files private.

Use the CLI to validate original timing tokens. For window and scan times it requires ordinary nonnegative decimal spellings that round-trip through the JSON number representation, allowing redundant trailing fractional zeros. Exponents, underflow and precision loss in those tokens are rejected. The JavaScript API's parseWindowSeries(bytes) applies the same checks. A pre-parsed object passed to windowSummary cannot recover discarded digits or duplicate keys.

For elapsed first-window times at or above the 30,000 ms polling threshold, the result retains the individual row, flags window-at-or-after-poll-limit and withholds that product's ranges. The producer checks the deadline before polling, so delayed completion is possible. Investigate these timings rather than treating the threshold as a hard upper bound or silently discarding them.

## What the clock covers

The pilot starts its stopwatch immediately before requesting suspended process creation. The firstRootWindowMs field includes creation, instrumentation, resume and polling for a nonzero main-window handle on the root process. The nominal sleep between unsuccessful polls is 20 ms. A splash screen can qualify. This is neither a separate process-creation duration nor evidence that an editor accepted input. For that different question see [startup](STARTUP.md).

Later, after a separate 150-second settling period, the observer samples job membership over 60 nominal one-second intervals. observedNewProcesses counts increases in the cumulative process count. startBins gives each positive interval's one-based index, count and the two scan-start offsets relative to the sampling baseline. Counter reads occur during scans. The offsets cannot identify exact launch times, parent or executable. Zero starts during sampling says nothing about earlier activity or processes outside the job.

## Guard provenance and results

An optional revisions.json maps every decimal run ID in the series to a full reviewed Git commit. Verify the source revision, attempt and collection mode independently. For example, each entry has the form `"101":"fc0401b882714abb3438a1ce12350f9d2440eeb5"`. The reader rejects missing or extra entries and revisions outside its reviewed list. The data format cannot authenticate declarations.

The three historical runs 51859063905, 51860187004 and 51860190841 are treated as legacy even without a map. They cannot be upgraded by assertion. Other IDs without a map are unknown. Do not deduce the guard from job-v1 alone.

* **legacy** includes bdae32c, which fixed baseline process counts. These producers could miss a missing window during later sampling. This summary does not use trial.Processes as a baseline estimate.
* **sampling-endpoints** applies to reviewed producers from fc0401b. They check a nonzero handle after settling and the same handle at sample end. Neither continuous visibility nor identity with the original first handle follows.

Each product gets individual rows and, when eligible, min, median and max for each measure. Unknown or mixed guard provenance and recorded failures suppress affected ranges. The reader rejects incomplete batch lineups, unexpected fields and assertions of comparability or verified screens.

**External verification remains necessary.** Log timestamps describe exported message order. They do not measure host stopwatch duration. Matching lines cannot authenticate a file, run ID, attempt number, revision, host, stop condition or physical window. The same rounded time can describe different submillisecond observations. Coordinated edits, a substituted time in a series, distinct exports of one attempt or a file changed between reads may pass. The reader rejects identical log bytes and identical complete records, but does not establish filesystem identity or independence. Keep failed attempts, review source records and confirm producer provenance outside this summary.

Exit 0 gives descriptive results. Exit 2 keeps observations and withholds at least one range. Exit 1 rejects invalid input. No exit code establishes typing readiness or a product ranking.
