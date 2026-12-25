# Five independent ACP processes

Run this optional smoke test from the folder containing [acp-processes.test.mjs](./acp-processes.test.mjs) and the reviewed [acp-responder.mjs](./acp-responder.mjs). Only Node 24.11 or later in the Node 24 series is required.

```sh
node --test acp-processes.test.mjs
```

Expect three passing tests. No installation, model, credentials, desktop or external service is needed. The test only launches the sibling script with the current Node executable, no shell, a minimal child environment, hidden Windows execution and read permission for the script. Use trusted code in an isolated offline environment. The limits below do not make an arbitrary executable safe.

## What is checked

1. **Independent delivery.** Five children each open a conversation called grid-1. The same request IDs recur on every pipe. BENCH-1 through BENCH-5 select distinct canned answers. The test computes each expected row independently and checks every frame. A control round receives 500 updates and five final responses.
2. **Stall and recovery.** In the second round of the first test, all five conversations start streaming before the reader for process 5 stops consuming. An extra finite batch opens 8,192 idle sessions there to create pressure. The test waits for queued data and a pending drain in a parent-side stream with a 4 KiB high-water mark. Process 2 receives a cancellation and restarts. After its new turn starts and process 4 reaches at least row 15, process 4 also receives a cancellation and restarts. Interrupted prefixes must match. The other four processes must finish and exit while the fifth queue is still full. Resuming the reader must yield all extra setup replies and the remaining transcript. All five completed texts must match the control.
3. **Early shutdown.** A separate run aborts with the fifth queue full. Cleanup targets only the five children launched for that run, explicitly closes paused pipe handles and awaits all child exit and close events.
4. **Invalid output.** A parser test rejects oversized, ambiguous, malformed and non-ASCII frames. This test double emits compact ASCII JSON. The parser is specific to its output and deliberately excludes other valid JSON encodings.

## Bounds and interpretation

Each group has a 60-second watchdog. Per child, the test permits 4 MiB each way, 9,000 output frames and 65,536 bytes per frame before LF. Unexpected stderr or stream failure stops that connection. A failed test cleans up all owned children. A finite input write is submitted once even when the stream reports pressure.

The explicit parent-side queue avoids depending on a particular operating system pipe size. A full queue establishes stalled consumption without proving a kernel write blocked. The test checks correct delivery under bounded load. It gives no desktop, throughput or latency results. Windows runs passed with Node 24.11.1. Native macOS and Linux runs remain unverified.
