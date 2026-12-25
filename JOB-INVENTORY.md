# Find missing Windows pilot jobs

Use this offline check before analyzing regular Windows pilot runs. It lists a slot for Savrion, T3 Code and Orca in every run you supply. A setup failure or a missing log stays visible even when there is no measurement to analyze.

Use Node.js 24 from the toolkit directory. Replace the example run IDs with IDs from your study register. Supply the complete UTF-8 output of `gh run view RUN_ID --log` for each run. Keep the original logs private. Use `--missing` in place of a file if you know the export is absent.

~~~sh
node --test job-inventory.test.mjs
node job-inventory.mjs 101 first.log 102 --missing 103 third.log
~~~

The program reads local files only. It prints a JSON inventory with the number of expected slots, the count of successful records, a review flag and the three statuses per run. It omits log messages, filenames, timestamps, account information and performance figures. Product display order does not indicate launch order.

| Status | What to check |
|---|---|
| recorded | The full export passed the [log reader](log-reader.mjs) and the trial completed. |
| recorded-failure | The full export passed the reader and includes a failed sample. Keep the failed attempt. |
| reported-failure | A known pilot failure message names a stage. Review that step in the original job. |
| missing-export | The export was explicitly marked absent. |
| missing-job | No recognized lines for this product were found. Check the original run for a skipped job or incomplete export. |
| missing-record | The job left lines but no recognizable measurement or pilot failure message. |
| unverified | A measurement was present in an export that could not be accepted as a whole. |
| ambiguous | Messages were conflicting, malformed or repeated. |
| wrong-protocol | The log includes discovery, diagnostic or earlier pilot output. |
| unreadable | The bytes do not decode as UTF-8. |
| duplicate-export | Different supplied IDs have byte-identical exports. Verify both sources. |

Exit 0 means every supplied slot has a successful record. Exit 2 means at least one slot needs review. Exit 1 means the arguments or input files could not be used. An accidental file typo fails the command. Correct the path or explicitly declare the missing export.

The inventory cannot detect an omitted run ID or authenticate an edited export. Failure labels in partial logs are leads for investigation. Check workflow identity, revision and any retries separately. Preserve the original attempt even if a later retry succeeds.

Use [log-reader.mjs](log-reader.mjs) for full measurements and [repeat.mjs](repeat.mjs) for repeatability within each product. An inventory does not establish a shared machine, an equivalent screen or readiness to type.
