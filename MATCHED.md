# Matched history control

[matched.mjs](matched.mjs) is a standalone Node.js 24 generator for synthetic workload inputs. The CLI and module use only Node built-ins. No application was exercised. The version tag is `matched-history-v1` to distinguish these inputs from the existing numeric version 1 fixtures.

## Aggregate checks

Run from this directory. The default CLI prints one aggregate JSON object to stdout, including byte counts, timestamp and rank checks, and the SHA-256 digest of the history-only JSON with one trailing LF. It omits generated titles, prompts, draft text, chat IDs, code and stream content.

```sh
node matched.mjs 5
node matched.mjs 100
node matched.mjs 5000
```

The module exports `summary(n)`, `history(n)`, `fixture(n)` and `plan(n)`. History produces the version and chats. Fixture adds code and stream samples. Plan returns the synthetic targets and seven switching steps for 5 or 5,000 chats. Use the [matched trace verifier and fake adapter](MATCHED-CHECK.md) with its own target markers. The default switching verifier expects unpadded titles and messages and will reject this control. Do not mix the two formats or rewrite observed evidence.

## Explicit raw output

The commands below generate synthetic data only. They read no user-provided data, paths, credentials, profiles or stdin. They write only to stdout. Capture the output in a fresh private destination when needed. Avoid logging a raw run in shared terminals or reports. Treat an adapter's captured observations as separate private data. Use a byte-preserving pipe for digest comparisons because shell redirection may change line endings or encoding.

```sh
node matched.mjs 5 --raw-synthetic history
node matched.mjs 5 --raw-synthetic full
node matched.mjs 5 --raw-synthetic plan
```

Invalid arguments produce usage on stderr and exit 2 without echoing the arguments. There is no input-file mode. History-only is the intended input for switching and history loading. Full adds the default fixture's unchanged 2,000-line JavaScript example and five streams. Keep those inactive during a switching study.

## Comparison with the default fixture

| Generated property | Existing 5 | Existing 5,000 | Control 5 | Control 5,000 |
|---|---:|---:|---:|---:|
| Message text, UTF-8 bytes | 2,560 | 2,671,174 | 2,680 | 2,680,000 |
| Sum of compact chat object bytes | 6,330 | 6,455,067 | 6,465 | 6,465,000 |
| First two chats' newest-first ranks | 5, 4 | 5,000, 4,999 | 1, 2 | 1, 2 |
| UTC dates | 1 | 4 | 1 | 1 |
| Titles starting with the first title | 1 | 1,111 | 1 | 1 |

Both use eight messages per chat, identical chat and message IDs, alternating roles, the same sample values, and identical edits and return actions. The control pads batch numbers, reply counts and title numbers to four digits. Each chat has 536 bytes of message text and 1,293 compact JSON object bytes. The document wrapper and array punctuation are separate. The 5 and 5,000 history-only documents contain 6,513 and 6,470,043 bytes respectively.

The control starts chat 1 at 20:00 UTC on 1 January 2025 and moves each successive chat back ten seconds. Messages within a chat advance by one second, preserving chronology and avoiding ties. Import by supplied timestamp with newest first. Verify the resulting rank in the actual app. An importer that rewrites activity times or sorts by insertion order can invalidate the comparison. Use UTC for calendar grouping, report any unavoidable automatic grouping, and keep cache preparation consistent. Archive the version and history digest with each study.

Use the existing workload to exercise deeper history and the control to keep targets near the top while changing collection size. The two designs still differ in timestamp density, text tokenization and locality. A difference between them cannot isolate one cause. Report them separately. Neither tests varied real-world conversation lengths.

## Regression checks

```sh
node --test matched.test.mjs
```

The parity tests import fixtures.mjs and switching.mjs from this directory. The generator itself uses only Node built-ins. Tests cover all three sizes, stable digests, parity outside the intended changes, distinct timestamps and raw-output gating.
