# Five-session ACP smoke test

Place [acp-stdio.test.mjs](./acp-stdio.test.mjs) beside the reviewed [acp-responder.mjs](./acp-responder.mjs). These two files and Node 24.11 or later in the Node 24 series are sufficient. Run from their directory.

```sh
node --test acp-stdio.test.mjs
```

All five tests should pass. The test only launches the sibling responder with the current Node executable. It uses no shell, a minimal child environment, Node permissions with read access to the script and three pipes. Each run uses fixed synthetic inputs. No application, provider, credentials, downloads or workspace contents are needed. Do not substitute an untrusted program. Node permissions do not prove network isolation.

1. Two fresh launches each open five sessions. All five must start streaming before any completes. The test checks 500 fragments per launch against independently calculated grid rows and matches each terminal response to its original request. It compares final transcripts by session across launches. Interleaving across sessions can differ.
2. Duplicate cancellation notifications interrupt lanes 2 and 5 after all streams begin. Each must return exactly one cancelled result. Restarting both requests must produce five correct completed transcripts, including the three uninterrupted lanes. The partial prefixes are checked separately.
3. A slow reader delays write acknowledgments by 60 ms with a one-byte high-water mark. The test requires reader pauses, drains and queued bytes, with no lost updates or replies. Counts depend on scheduling and pipe batching.
4. An intentionally idle live child with open stdin must terminate when a shortened 50 ms deadline expires. The test waits for process closure and checks both output streams ended.
5. The same shutdown check exercises explicit early cleanup before the deadline. The harness stops only the child it created and awaits closure even on failures.

The normal child deadline is 45 seconds to prevent a hung test. The responder finishes pending turns on clean EOF. It waits for stdout to drain and cancels outstanding timers if the connection breaks. A stalled writer can block all sessions, including cancellation. The parent must impose its own deadline and close the child on expiry. The slow-reader check covers finite delivery and reader-side buffering. It cannot establish bounded memory, child write blocking or resilience to a permanently stalled consumer. No desktop rendering, cross-process concurrency or model performance is measured.
