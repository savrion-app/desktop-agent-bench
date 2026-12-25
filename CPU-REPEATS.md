# Repeated Windows CPU observations

Use Node 24 and the existing cpu-reader.mjs alongside cpu-repeats.mjs. Supply two or more sanitized cpu-diagnostic-v1 JSON files in observation order for **one application and one condition**. Use one JSON object per file. Keep every attempt, including failures. Retain the original job links separately.

```powershell
node --test cpu-repeats.test.mjs
node cpu-repeats.mjs first.json second.json third.json > observations.html
```

Open the saved page offline. It has no scripts, remote fonts, network requests or app identifiers. No paths or labels from the command line enter the output. The CLI rejects repeated file identities, including path aliases. The reader cannot detect duplicate observations saved under different names. Equal tick counts can be legitimate.

Exit 0 means complete records with matching requested schedules and no flagged discrepancies. Exit 2 still produces HTML. Each uncertain run lists the reasons and contributes to the descriptive ranges when the schedules match. If any record is incomplete or requested interval counts or cadences differ, the page withholds all ranges and keeps individual observations. Exit 1 means invalid input. No HTML is emitted, though redirection may already have truncated a file.

The module exports repeatView(raws) for an array of raw JSON strings. It returns html, code, showRanges and comparable. The last field stays false. Each payload goes directly to readDiagnostic to preserve duplicate-key checks. Millisecond labels use exact 100 ns counts. Only chart positions are rounded.

## Reading the chart

Dots show the low and high readings for each group on one shared scale. A single dot can mean equal readings or endpoints too close to resolve visually. Use the labels and per-run details. Signed residual is part of the job total and can be negative. Group minima or maxima can come from different attempts and need not sum to the job extrema. Empty or failed measurements are never substituted with zero.

These descriptive ranges do not prove a repeatable result. The diagnostic schema cannot verify product, release, actual elapsed time, runner, screen, attempt identity or workload. Check pairing evidence separately. Avoid rankings, percentages and regression claims.
