# Separate desktop delay, token usage and money

**No paid runs or provider measurements are included.** The examples below use invented events. They check the arithmetic offline. They cannot establish that one desktop is faster or cheaper.

| Question | Required evidence | Report |
|---|---|---|
| How quickly does a response reach the screen? | Identical local replay and a common observation method | Milliseconds from input to dispatch and from first text arrival to first visible text |
| How much context did the desktop add? | Same agent CLI, same history and a supported capture of the exact assembled request on both paths | Additional input tokens per request with the same pinned tokenizer, or UTF-8 bytes if only bytes can be established |
| How much usage did a task consume? | Complete final provider counters with known units and scope | Fresh input, cache reads, cache writes, output and any separately billed categories |
| What did the user pay? | Metered charges attributable to the trial, with currency and billing basis | Verified spend, estimated list cost or unknown, each labelled separately |

## Matched trials

1. Freeze a synthetic project, task, starting history, expected change and offline acceptance check. Pin the app and CLI builds, model revision, effort, tools, permissions and cache state. Compare a desktop against the same CLI directly for context overhead. Use a second desktop only if it can match the setup. Record automatic tools, hidden instructions where observable, retries and extra agent calls as differences. A tokenizer applied to the user's prompt alone cannot quantify those differences.
2. Follow [preparation](CHECKLIST.md) and [balanced order](STUDY.md). Use provider `off` for local work and `simulated` with a fixed replay identifier for replies. Deliver identical bytes at fixed offsets from dispatch. Use one monotonic clock for input, dispatch, first text at the same adapter boundary, first visible matching text and final visible completion. Keep transport or replay wait separate. Record timeouts, missing text and incorrect results. If the boundary is hidden, report only the observed end-to-end span. Do not infer desktop delay by subtracting an unrelated live CLI run.
3. Keep provider records in a separate table keyed by anonymous study, pair, arm and attempt. The kit's timing fields are milliseconds. Never feed counts or prices into them. For each task report successes over attempts and total spend across **all** attempts divided by verified successes. With no successes the ratio is undefined. With incomplete charges withhold that ratio. Keep repeats in the same [session](SESSIONS.md) together.
4. Any future live work needs separate authorization. Use matched independent tasks and a fixed budget. Preserve cache conditions separately. Report differences as whole-workflow observations unless the exact changed requests are known. Compare cost only for equivalent correctness criteria. Keep [public exports](PRIVACY.md) to approved aggregates. Exclude credentials, messages, file paths, provider IDs tied to users and raw logs.

## Counting rules

Use one authoritative final source per scope. For cumulative session counters subtract a known matching baseline. A missing baseline, unexplained decrease or changed session makes the delta unknown. Deduplicate repeated final events per request. Count distinct billed attempts even for failures. Never add child calls to a parent that already includes them. Live progress is provisional. For cumulative pieces of one message, a lower replay must not make the next identical report count twice. Clear per-message tracking at the documented accounting boundary.

Check whether input includes cached reads and output includes reasoning before splitting categories. Preserve distinct cache-write rates and non-token fees. Estimate only with a dated tariff, known categories and applicable pricing tier. A subscription limit percentage, quota reset or included allowance cannot establish a monetary cost per task.

## Offline check

Run `node tokens.mjs --example` for the synthetic demonstration and `node --test tokens.test.mjs` to check the calculator. The exported `example()` function defines the normalized input for `node tokens.mjs -` on standard input. Supply a UTF-8 JSON object up to 1 MiB. Use plain integer counts. The calculator rejects fractional and exponential notation and duplicate keys. Estimates are separate from verified charges. Do not pipe raw provider logs into this tool.

Paste into a Node 24 REPL. The first example separates replay wait from the two desktop intervals. The second uses a fictional tariff in dollars per million tokens, with disjoint categories. Both attempts include a fresh context. The first failed. The repeated final record is identical.

```js
{
  const assert = require('node:assert/strict')
  const [input, dispatch, arrived, visible] = [0, 7, 107, 121]
  const spans = [dispatch-input, arrived-dispatch, visible-arrived]
  assert.deepEqual(spans, [7, 100, 14])
  const final = [
    ['a', false, 1000, 0, 100],
    ['b', true, 500, 500, 200],
    ['b', true, 500, 500, 200]
  ]
  const unique = new Map()
  for (const row of final) {
    if (unique.has(row[0])) assert.deepEqual(unique.get(row[0]), row)
    unique.set(row[0], row)
  }
  let successes = 0, microdollars = 0
  for (const [, ok, fresh, read, output] of unique.values()) {
    successes += Number(ok)
    microdollars += 2*fresh + read + 8*output
  }
  assert.equal(microdollars, 5900)
  assert.equal(successes, 1)
  console.log(spans, microdollars / 1e6 / successes)
}
```

Expected output is `[ 7, 100, 14 ] 0.0059`. The two observed local intervals total 21 ms of 121 ms to first visible text. The fictional estimate is $0.0059 per success including the failed attempt. Actual charges remain unknown.
