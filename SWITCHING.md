# Switch chats and restore unsent drafts

This offline workload checks whether a user can switch between two chats and continue typing where they left off. Run it with 5 chats and again with 5,000. It generates instructions, drives a supplied adapter or verifies a complete trace. It contains no product driver and gives no latency score.

## Try it

Use Node.js 24 from the kit folder. No dependencies or network access are needed.

```sh
node switching.mjs plan 5
node switching.mjs plan 5000
node --test switching.test.mjs
```

In a new disposable profile for each run, load the complete matching history from [fixtures.mjs](fixtures.mjs). Leave the code and stream workloads inactive. Verify the total from an independent count of available histories, including collapsed tasks. Mounted row counts are insufficient. Retain the supplied titles, message order, text and role mapping. Use only synthetic text and a disconnected test backend. Disable submission at the backend and count attempts. Keep real projects, drafts, credentials and accounts outside the test.

Start with empty drafts and one chat pane. Arrange for both targets to be reachable by the same selection method, without warming either conversation. Record any setup that loads the targets. Keep viewport, motion settings, input method, loading rules and preparation identical. Report unsupported import or selection as an exclusion. Do not silently substitute fewer chats.

## Sequence

A is Grid study 1 and B is Grid study 2. These chats have the same history at both sizes. Use exact IDs from the plan to distinguish similar titles such as Grid study 10. Activate each destination once. Leave the composer untouched until checking it. Do not repair focus, move the caret, select text or submit.

| Step | Select | Draft on arrival | Type at the current caret |
|---|---|---|---|
| 1 | A | Empty | `Check the blue tiles.` |
| 2 | B | Empty | `Measure the green tiles.` |
| 3 | A | First blue draft | ` Add row A.` |
| 4 | B | First green draft | ` Add row B.` |
| 5 | A | Complete blue draft | Nothing |
| 6 | B | Complete green draft | Nothing |
| 7 | A | Complete blue draft | Nothing |

Both additions begin with one space. The generated plan gives every exact before and after string. Inspect the active pane on two consecutive frames before typing and again after each edit. The last three visits verify that each edit persisted in its own draft. A complete run has seven selections, four edits and 22 frame samples.

## Adapter

Import `run` from `./switching.mjs` and call `await run(size, adapter)`. The adapter supplies four methods.

* `loaded()` returns the independently observed chat count.
* `select(id)` performs the user-facing switch using the fixture-to-app ID mapping. Wait for the app's normal settled state within a predeclared deadline. Use a consistent completion signal independent of draft correctness and focus. Do not retry until a failure disappears.
* `type(text)` enters the specified characters into the focused control through ordinary keyboard input. Keep existing text intact. Do not assign the value programmatically.
* `nextFrame()` waits for the next presentation opportunity and samples one frame. Use a fresh observation of the active pane. An adapter that cannot observe focus or history must report the limitation.

Return these exact fields for each frame. Observe them independently of the expected values in the plan.

| Field | Observation |
|---|---|
| selected | Selected conversation's fixture ID, mapped back from the actual app ID |
| title | Exact active conversation heading |
| user, assistant | Last visible user message and final assistant reply in that pane, both complete strings |
| draft | Exact composer text, including whitespace |
| focused | Boolean indicating keyboard focus inside that pane's composer in the active window |
| editable | Boolean indicating the composer is visible, enabled and writable |
| sent | Cumulative number of attempted submissions since setup, a nonnegative integer |

Capture all fields together. A title alone cannot establish that the transcript changed. Stop on mismatch before further typing. The driver returns a failure summary on observed mismatches. Missing evidence, adapter errors and deadline expiry must be recorded separately as incomplete attempts. Always close the disposable session in the adapter's own cleanup path. Two frames check settled state only. They cannot exclude an earlier flash of incorrect content.

## Check an existing private trace

Supply a UTF-8 JSON object with exactly `version` (1), `size` (5 or 5000), `loaded` and `observations`. Each observation has `step` (1 through 7 in order), `before` (two frames), and `after` (two frames for edits or JSON null for the final three steps). See [the synthetic trace builder](switching.test.mjs) for an example. Only use the complete-trace checker when all observations already exist. Keep partial evidence private.

```sh
node switching.mjs check < trace.json
```

In PowerShell use `Get-Content -Raw -Encoding utf8 trace.json | node switching.mjs check`. Exit 0 means all checks passed, 1 means an observed mismatch and 2 means invalid input. The output omits observed titles, history and draft text. Report failures per size and checkpoint alongside any separate timing study. A passing run establishes correctness for this fixture and selection method only.
