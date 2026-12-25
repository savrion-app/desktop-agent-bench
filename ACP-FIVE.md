# Measure five overlapping synthetic ACP streams

Use [acp-five.mjs](./acp-five.mjs) when an external sampler needs five distinct processes and a common start signal. This driver launches five copies of the [offline responder](./acp-responder.mjs). Each receives one synthetic request. A successful run validates all 500 text fragments and five completions before reporting times. There is no model, desktop UI or user project.

## Run

Use Node.js 24.11 or later in the Node 24 series on Windows, macOS or Linux. Keep these files together in a trusted, isolated directory containing the reviewed responder. No npm dependencies are required.

```sh
node acp-five.mjs
node --test acp-five.test.mjs
```

The first command prints one JSON record on success. A failure exits nonzero and withholds partial results. The [eight tests](./acp-five.test.mjs) check readiness, all observer events, transcript sizes, cancellation, deadline cleanup, observer failures and fixture selection. They check only the child IDs for their own trial. For separate stress tests covering paused readers and restarted turns, see [five independent processes](./ACP-PROCESSES.md).

## Read the record

The clock starts just before the first prompt write, after **all five** children finish initialization and open their own sessions. Each session is called grid-1 within its own process. BENCH-1 through BENCH-5 select distinct synthetic answers. Startup time is excluded.

| Field | Meaning |
|---|---|
| lanes | Five records ordered by lane, numbered 1 through 5 |
| sentMs | Time when the parent handed this prompt to its pipe |
| firstMs | Time of the first validated text chunk |
| endMs | Time of the validated end_turn response |
| chunks, bytes | Validated chunk count and UTF-8 bytes of answer text, excluding protocol framing |
| durationMs | Latest endMs, excluding child shutdown |
| overlapMs | Earliest endMs minus latest firstMs. Must be positive |

All times are milliseconds from the same monotonic origin. The intervals reflect parent observation, including scheduling, pipe buffering and validation. Overlap means all five streams had started before any of the five completed. It cannot establish simultaneous CPU execution, desktop responsiveness or model speed. Keep failures with the run record and avoid ranking machines from a single trial.

## Connect a sampler

Import `runFive` from `./acp-five.mjs`. Its options are optional.

- `onReady({pids})` receives five process IDs ordered by lane. The driver awaits this hook before dispatch. Use it to attach a local sampler. Keep identifiers out of published records.
- `onEvent({lane, kind, atMs, row})` runs synchronously. All five `sent` events with row 0 precede any `chunk` event. Each lane then emits rows 1 through 100 and an `end` event with row 100. Interleaving across lanes can differ. Keep this hook short. A thrown error or returned promise fails the run.
- `signal` accepts an AbortSignal. `timeoutMs` defaults to 15,000 and includes launch, readiness, both hooks, dispatch and child closure. The independent cleanup wait is at most 2,500 ms. A blocked synchronous observer can delay JavaScript timers. Keep an external deadline if hard timing guarantees matter. The caller owns cleanup of the sampler and any unfinished observer work.
- `script` can specify an absolute path to the same reviewed responder. The CLI accepts this as its sole optional argument. The filename must be acp-responder.mjs. Its SHA-256 after CRLF normalization must be `4bc99961d21c0532bb6e4c45caa9aaab6ca9044d1c29590ecca4c42e0ba40cac`. If verification fails, check that the driver and responder came from the same release.

The driver uses the current Node executable, no shell, hidden Windows child processes, a minimal child environment and Node permissions with read access to the script. It limits each child's stdout to 65,536 bytes, rejects diagnostics and stops its own remaining children on failure. Cleanup requires their close events. Treat a cleanup timeout as unconfirmed closure. Node permissions alone cannot guarantee network isolation. Use an offline test environment without credentials and keep the verified script unchanged throughout the trial.
