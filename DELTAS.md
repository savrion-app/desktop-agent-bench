# Chart paired timing differences

Use Node 24 and the same raw timing JSON that you give to [report.mjs](REPORT.md). The chart runs offline. The synthetic example in that guide works as input.

```sh
node save.mjs example.svg deltas example.json
node --test deltas.test.mjs
```

Use `node deltas.mjs -` for UTF-8 JSON on stdin. The command writes a standalone SVG to stdout on success (exit 0). Ineligible data returns 2, invalid input returns 1. Both leave stdout empty and send a diagnostic to stderr. Redirection can still create or truncate a file. Check the exit code before using it. Run `node report.mjs example.json` to see eligibility reasons and individual observations.

## Reading the chart

The chart plots the report’s original numbers. Labels round to six significant digits and keep extra digits when needed to distinguish nearby values. For example, a median of −0.00005 ms with bounds of −0.0002 and +0.0001 ms retains both signs.

For **B minus A**, each round contributes B’s time minus A’s time. A negative value means B took less time. The dot shows the median of those paired differences. The line and bracketed numbers show the 95% percentile bootstrap interval from the report. All rows use one linear scale centered on zero in milliseconds. App pairs follow input order.

The example shows −3 ms with both interval ends at −3 ms. The dot covers the line. Two identical observations give little information about repeatability. When all displayed values are zero the scale spans −1 to +1 ms. Read the printed values for differences smaller than a pixel.

An interval crossing zero includes differences in both directions. Overlap between rows does not test the difference between pairs. A direction warning means the paired median, separate median gap or round counts disagree. The chart keeps eligible comparisons visible without ranking apps. Review the report for the underlying counts, failures and sampling assumptions before drawing conclusions.
