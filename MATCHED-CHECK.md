# Verify matched switching traces

[matched-check.mjs](matched-check.mjs) accepts only the [matched history](MATCHED.md) format. [matched-demo.mjs](matched-demo.mjs) supplies an in-memory adapter. These modules need Node.js 24 and matched.mjs. They do not operate real products or collect timing data.

## Reproduce the self-test

Run from this directory. The explicit raw flag pipes generated synthetic observations directly into the checker.

```sh
node matched-demo.mjs
node matched-demo.mjs --raw-synthetic 5 | node matched-check.mjs check
node matched-demo.mjs --raw-synthetic 5000 | node matched-check.mjs check
node --test matched-check.test.mjs
```

In the demonstration, each run loads all chat records, counts messages and hashes the in-memory readback. The editor saves one draft per ID. The guarded cases finish seven selections, four edits and 22 logical samples. With a deliberately misrouted save acknowledgement, the previous draft overwrites the active draft on step 3, before the next edit, frame 2. Both sizes report wrong-draft and stop after two edits. Exit zero from the demo means both expected successes and both injected failures occurred. The two pipelines above export only successful synthetic traces. The tests import the default switching verifier from this directory to check that each verifier rejects the other format.

## Evidence contract

Generate a new isolated history for each trial. Begin outside both target chats to avoid counting an already open chat as a switch. Before measurement, map the imported histories back to fixture IDs and roles, in fixture order, preserving message text and timestamps. Compute SHA-256 over compact UTF-8 JSON with the same field order as `history(size)` and one trailing LF. Use the actual readback. Copying an expected digest into an observation defeats this check. If exact readback is unavailable, report the limitation separately.

Import `run(size,adapter)` for stepwise checks. The adapter exposes `inventory()`, `rank(id)`, `select(id)`, `type(text)` and `nextFrame()`. The final three follow the [switching protocol](SWITCHING.md). Use actual keyboard input and independent observations for any product trial. The fake adapter simulates focus and editing. It cannot submit. The caller owns deadlines, recording and teardown. A mismatch stops the driver. Keep partial attempts and timeouts separate from complete traces.

The inventory contains exactly the following fields.

| Key | Meaning |
|---|---|
| version | `matched-history-v1` |
| historySha256 | Lowercase digest of the history-only readback for the selected size |
| loaded | Independent count of loaded histories, 5 or 5,000 |
| loadedMessages | Count of all imported messages, 40 or 40,000 |
| neutralStart | Boolean confirming neither target is initially open |
| ranks | Initial one-based ranks of A and B in the observed ordering, expected [1,2] |

For completed evidence, add `size` and `observations` to those inventory fields. Each observation contains exactly `step`, `rank`, `before` and `after`. The rank is the target's observed one-based position immediately before selection, as returned by `rank(id)`. Do not infer it from the fixture index. Both checkpoints use the original two-frame schema with the matched marker strings. Use null for after on the final three read-only steps.

## Compare like inputs

Use `verify(trace)` or pipe a private complete trace into `node matched-check.mjs check`. Use `group(traces)` or pipe an array of at least two traces into `node matched-check.mjs group`. Grouping requires the same matched version, size, digest and observed selection-rank sequence. A static list yields 1,2,1,2,1,2,1. A list moving each opened task to first place can yield 1,2,2,2,2,2,2. Keep these separate. Report the two history sizes side by side, without pooling. Retain the original numeric-version traces for their own checker.

The live driver inspects each frame immediately. A mismatch on frame one, including an attempted submission, ends the run before requesting frame two. If the first sample passes and the second cannot be acquired, record an incomplete attempt. The offline checker still requires both frames for every completed checkpoint.

Exit 0 means the supplied checks passed. Exit 1 indicates an observed failure, retained in the group denominator. Exit 2 indicates invalid or incompatible input. The checker reads UTF-8 JSON on stdin, rejects duplicate keys, and omits observed text and parser details from output. Write all numeric values as plain nonnegative decimal integers within JavaScript's safe integer range. The CLI checks the original numeric tokens, rejecting decimals, exponents and negative zero. For example, bare `1e-500` can otherwise round to zero. Use the CLI for untrusted JSON because an already parsed object cannot recover the original spelling.

Keep raw traces private. A digest checks a supplied claim, and the verifier cannot independently attest app state, adapter honesty or host comparability. The group counts submitted complete records. It cannot identify duplicate sessions or replayed frames. Maintain a separate schedule with unique slots and session IDs, record aborted attempts, and independently observe import fidelity, presentation frames and submission attempts. Keep actual ranks for every selection. The grouping check does not establish that the same operator, selection method, environment or cache state was used.
