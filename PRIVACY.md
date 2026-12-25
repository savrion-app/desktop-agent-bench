# Publishing benchmark results safely

Keep the original evidence in a restricted working folder. Build a separate public copy from approved fields. A valid report or eligible measurement can still disclose private information. Review the final files, including names and embedded metadata, before sharing them.

## Export a timing file

Use the original timing input described in [REPORT.md](REPORT.md). Keep the source private. Choose a public study seed before scheduling. Try the included synthetic file first.

```
node save.mjs review.json share example.json --approve-public-seed example
node report.mjs review.json
```

Use a new destination. Check the first command's exit status before reviewing the second result. Export success confirms a valid file, including valid records of failed trials. A withheld ranking in the report remains withheld.

### Preserve UTF-8 across shells

* Prefer a direct filename. Windows PowerShell 5.1 can replace characters before a text pipeline reaches Node and can write UTF-16 when redirecting stdout. A strict decoder cannot recover an accent already replaced by an ASCII question mark.
* Use `node save.mjs NEW_FILE COMMAND ARGS...` for supported commands. It saves the child's original bytes, refuses an existing file and ignores stdin. Pass a filename as input. For example, `node save.mjs review.svg deltas review.json` creates a chart only if the chart command succeeds. Saving bytes does not anonymize them.
* Check the exit status immediately. For report and summary, status 2 can mean a valid file was saved with ranking withheld. Status 1 means failure. Inspect any destination before reuse. Do not pipe diagnostics into a saved result.
* The report, summary, share, checklist, sessions, deltas and onboarding JSON readers reject malformed UTF-8 from files and stdin. The macOS and Linux audit readers apply the same check to stdin, and the installer size chart checks its bundled snapshot. They accept an optional opening UTF-8 BOM. Use stdin only with byte-preserving tools. Check actual output against the source before sharing.

* The seed determines run order. Replacing it could change eligibility. The command refuses a missing or different seed, accepts only simple public labels and prints the approved seed unchanged. A matching string cannot prove the seed is safe. If the seed is private, skip this export and keep it out of command history. Release only individually reviewed aggregates.
* The exported JSON is fresh report input. Apps become app-1, app-2 and so on in declared order. Unexpected apps receive further aliases. The workload becomes workload-1 and the declared condition becomes condition-1. Other conditions receive distinct aliases. These aliases apply to one file. Do not equate them across studies.
* Exact failure labels are grouped into timeout, crash, missing-input, wrong-target, interference, harness or withheld. Other text becomes other. The report CLI further masks failure labels, so use the reviewed export for category counts. Preserve the private reasons separately.
* Timings, rounds, order, counts and comparability remain intact. Those numbers and a known order can still identify a study or product. Review the numeric fields, compare report outcomes and supply a separately approved methodology. The exporter does not sanitize other benchmark files.

## What to inspect

| Output | Exposure and publication decision |
| --- | --- |
| Linux observer | By default linux.mjs includes the root PID, process and parent IDs, start ticks since boot, per-process counters and IDs on failures. Use --public for aggregate-only collection when sufficient. It removes the root, process rows and failure IDs before printing. Units may still describe private fields. Check actual nested values. For a private raw audit, retain the original locally and review the derived linux-audit.mjs result separately. Avoid publishing process trees. |
| Windows observer | windows.ps1 queries creation dates, IDs and counters for tree identity. Its JSON reports aggregate counts, relative scans and resource deltas. First-seen lifetime CPU can include activity before sampling. Prefer the reviewed summary, units, eligibility and failure counts. Preserve failures even if summary is null. |
| Environment | environment.mjs needs --collect. It emits platform, numeric release, architecture, available parallelism, rounded GiB, Node version and fixed manual labels. Even these can identify a rare configuration in combination. Include only relevant fields. Generalize release or hardware details if needed, disclose any coarsening and retain exact matching information privately. Use unknown for unverified conditions. |
| Order and preparation | order.mjs repeats supplied app labels. The checklist CLI masks both copies of failure descriptions but retains the target, app records, provider IDs, verification results and labels. The API retains the original failures. Choose public product names or study-local aliases, public version labels and a synthetic scenario code. A provider ID should describe the test configuration. Exclude account, organization, deployment and device IDs. |
| Sessions and charts | The sessions CLI masks failure values but can repeat session IDs, labels, seeds and run data. Use neutral IDs consistently across sessions. Review deltas SVG text and source for workload, condition and product labels. Escaping markup does not remove sensitive labels. |
| Timing and summaries | The report CLI replaces free-text failure values in both runs and failures with “withheld”. Its output still includes the seed, app names, conditions and individual timings. The report() API and original input retain failure details. summary.mjs omits the raw failure text but displays supplied labels. Removing terminal controls cannot detect personal data. stats.mjs computes numbers without reviewing the inputs' provenance. Use a public study seed unrelated to any credential. |
| Fixture and project | fixtures.mjs produces synthetic conversations. project.mjs returns counts and a digest. Prefer the generator version, size and digest. Exclude scratch paths, metadata folders, changed files, editor state and the actual profile. Review any local fixture changes as new inputs. |
| Download metadata | downloads.mjs contacts GitHub and records a check timestamp, public release links and sizes. Keep offline experiments separate. Use the reviewed metadata file where suitable. Withhold precise collection time if it could link to a private session, and state when it was rounded. |
| Manual studies | Startup and onboarding records can expose operator identity, accessibility choices, sign-in details, timestamps and screen contents. Report conditions in groups and elapsed durations. Exclude personal desktop captures, keystroke traces, clipboard dumps and account screens. |

## Failure and CLI review

* Separate stdout, stderr, PowerShell diagnostic streams and exit status. Parse a single expected output document. Keep stack traces, shell history, paths, command echoes, verbose output and CI logs private. Do not merge streams into the public JSON.
* Windows caught observation failures use an index and a category such as identity, counters, timing or query. Membership changes and overruns can leave completed but ineligible observations. Keep both complete and eligible. Bad values checked inside the script give a generic error. PowerShell parameter binding, policy and launcher errors can occur before that handler and include invocation details.
* Linux failure rows can still include process IDs without --public. Keep stage, reason and counts after review. Missing CPU or memory values are unavailable. Preserve nulls.
* The report, checklist and sessions CLIs omit missing file paths and duplicate field names from diagnostics. Direct parser errors can still echo field names. Use approved neutral field names and check error output even when no JSON was written.
* Synthetic checks use the marker FAKE_PRIVATE in failure text, a duplicate key and a missing path. The original CLI exposed it. The regression tests check both CLI streams and verify the API retains the original failure details. No process sampling, host collection, external requests or Windows failure injection was performed for this review.

## Release checklist

- [ ] Run only the agreed workload in an isolated test profile. Keep collection opt-in. Avoid unnecessary diagnostic traces.
- [ ] Start an empty sharing folder. Include only the reviewed methodology, matching conditions, public versions, synthetic inputs, seed, order, metrics, units, completeness, failures and limitations required to reproduce the claim.
- [ ] Inspect each nested field and file name. Remove process and account identifiers, absolute paths, private repositories, login links, device names, network details and exact local timestamps. Check spreadsheet-bound labels for formula characters before opening them.
- [ ] Replace free-form failures with fixed categories such as timeout, crash or missing-input. Keep every attempted round, exclusion and denominator. For public per-round evidence retain stable app aliases, round, condition, duration or approved failure code.
- [ ] Recompute the public summary from the sanitized timing file and verify counts, order, pairing, eligibility and withheld rankings against the original. If privacy prevents equivalent verification, state what was withheld.
- [ ] Review the final archive separately, including hidden files and metadata. Keep raw logs and any alias mapping restricted. Agree when to remove them. Share only the approved copy.
