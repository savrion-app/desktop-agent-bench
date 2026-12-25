# Check a synthetic first character

A window may appear long before an editor accepts typing. This offline model checks an invented sequence of events, including retention, restoration and cleanup. It cannot send keys, inspect a screen, invoke a product or verify a real desktop. A passing trace is evidence about the supplied sequence only. It grants no permission to automate input.

## Try it

Use Node.js 24 from this folder. No dependencies or network connection are needed.

```sh
node input-gate-cli.mjs input-gate-example.json
node --test input-gate.test.mjs
```

The [example](input-gate-example.json) describes a window at 100 ms and a marker offered at 1,000 ms. It first appears at 1,030 ms, restoration completes at 1,100 ms and the marker remains at 1,530 ms. The result has accepted true and byOneSecond false. The window and the key were both early enough to meet one second. The first observed text missed that mark.

Use a filename or a single dash for standard input. Supply one UTF-8 JSON object. The CLI rejects duplicate keys, including escaped duplicates, and requires nonnegative decimal integers written without fractions or exponents. Exit 0 means accepted, 2 means the trace did not qualify, and 1 means a usage, file or encoding problem or invalid JSON input. Valid JSON with missing evidence produces a negative result. Output contains categorical results and timings. Use invented data only.

For JavaScript, import evaluate and blockers from [input-gate.mjs](input-gate.mjs). Evaluate a plain JSON value with evaluate(trace). Use parseTrace(bytes) from [input-gate-cli.mjs](input-gate-cli.mjs) before evaluation to retain the strict JSON checks. An object parsed elsewhere may have already lost duplicate fields.

## Event contract

Use the exact fields in the example. Times are nonnegative safe integer milliseconds from a single launch origin. Set synthetic to true. Choose a delay and tolerance before the opportunity. The deadline must leave more than 500 ms after the latest permitted dispatch. Keep events in chronological order. Each event contains kind and at. Only opportunity and cleanup have extra fields.

| Event | Interpretation |
|---|---|
| window | First observed window. It conveys no typing evidence. |
| opportunity | A single hypothetical chance to input a marker. Its surface must identify one agent-draft, verify every safeguard and rule out all six barriers. |
| inert-child | Optional single indication of an intermediate safe target before text appears. |
| one | Exactly one expected marker observed in the intended editor. The first such event fixes the observation time. |
| restored | Initial restoration is independently complete. This can occur before the opportunity. |
| confirm-one | A fresh observation of that same marker strictly after restoration and at least 500 ms after first appearance. |
| deadline | Required at the declared time for normal completion. Continue checking for problems even after confirmation. |
| cleanup | Last event. Require the disposable state discarded, the instance exited and no pending work. A cleanup failure invalidates apparent success. |

The surface declarations include prior capability verification, an exclusive safe route, no modifiers or input-method conversion, no account, an offline guest and explicit protection against local queueing and submission. A missing field, a setup hint, or an uncertain route blocks the opportunity. A safe route here is a hypothetical condition. The model cannot establish it from labels or operating-system focus.

## Negative controls

- Change writable to false and end with cleanup directly after the opportunity. Expect hold, zero dispatches and stop true. A retry in that trace is a harness error.
- Replace a marker observation with wrong-target, duplicate or replaced, or send an empty observation after a marker. The trace cannot recover by reporting a matching value later.
- Simulate queued or submitted to flag unsafeSubmission. This flag survives contradictory event ordering or failed cleanup. A wrong target also stops the study. Indicate loss of evidence with gap or owner-lost. A crash before any dispatch is only consistent up to the latest permitted dispatch time.
- Simulate a missing marker by omitting one and confirm-one while retaining restored and deadline. A marker without timely confirmation yields timeout. A missing restoration signal, invalid sequence or mistimed opportunity yields harness. Keep blocked and failed attempts.

Read accepted before interpreting event times. stop marks evidence that requires halting the study. A false stop flag is not an authorization. byOneSecond refers to the first observed marker in an accepted trace. Compare delay, tolerance and sent separately. Do not infer native startup speed, visible paint, continuous coverage or safety of a real control. This model cannot detect omitted events.
