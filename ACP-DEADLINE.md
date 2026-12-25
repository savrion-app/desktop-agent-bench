# Stalled reader watchdog

Put [acp-deadline.test.mjs](./acp-deadline.test.mjs) beside the reviewed [acp-responder.mjs](./acp-responder.mjs). Run from that directory with Node 24.11 or later in the Node 24 series.

```sh
node --test acp-deadline.test.mjs
```

One test should pass. It runs two sequential children through pipes. Both use the same synthetic input, a minimal environment, Node permissions with read access to the script, no shell and hidden Windows execution. The only required files are the two scripts. No application, credentials, installation or external service is needed. Use trusted code in an isolated offline environment. Node permissions alone do not prove network isolation.

- **Control.** Read all output. Check 8,192 synthetic session replies, 500 ordered fragments across five streams and five terminal responses. Require normal process termination. The extra setup replies create pipe pressure with finite input.
- **Stalled reader.** Pause stdout after the handshake. Arm the watchdog only once unread data reaches that stream's high-water mark. Wait for the elapsed control duration plus one second, then forcibly stop the child. Require the exact child's exit and close events, closed output streams and evidence that the stop request succeeded. The test does not look up or signal a numeric PID after exit. Windows may reuse that number.

The deadline belongs to the test harness. An independent guard allows 45 seconds plus the watchdog interval for each run. A guard timeout fails the test. The control duration sets a local waiting allowance and is not reported as benchmark data.

The test fails if the platform buffers the workload without an observable stall, the child exits early or the guard expires. Check host load and pipe behavior before attributing a failure to the responder. The check demonstrates cleanup of the launched process under a paused reader. It cannot establish exactly where the writer blocked, guarantee bounded memory on arbitrary inputs or validate a desktop client.
