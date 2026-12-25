# Linux memory sampler self-test

Offline unit tests with Node 24, no child launches or live procfs reads

    node --test --test-isolation=none linux-smoke.test.mjs

For a separate opt-in check in an isolated disposable Linux guest with a trusted Node 24 installation, a clean environment and readable procfs, use an external job timeout. Give the harness its own process with a PID greater than one and no other work or children. If guest permissions prevent reads, record the failure and leave permissions unchanged.

    node linux-smoke.mjs --run-disposable

The root is this harness. It starts exactly two copies of the running Node executable with fixed in-memory worker code, an empty supplied environment, no shell and private IPC. Each worker touches a buffer before signalling readiness. The parent records process start ticks, constrains sampler reads to its own three IDs and checks three scans scheduled 250 ms apart. Each scan must include exactly the same three identities, two direct children and complete positive PSS and private resident KiB readings. Both tree sums must agree with the individual values.

Shutdown sends a fixed stop message and waits for both child close events. The parent keeps IPC open to receive the worker's end of stream. Workers exit on unexpected IPC loss. The readiness deadline is five seconds. The graceful shutdown deadline is two seconds. If it expires, the parent attempts forced shutdown of still-running direct children, waits up to two more seconds and reports failure even if they close. Workers also have a 15-second lifetime timer. Synchronous kernel reads can block the parent, so these timers cannot replace an external job timeout.

Accept only exit 0 and a single JSON record with schema linux-memory-smoke-v1, passed and cleanTeardown true, issue null, started and closed both 2, verifiedSamples 3, verifiedProcessCount 3, synthetic true and productMeasured false. The started count tracks child handles obtained, including any asynchronous spawn error. Missing output, timeout, nonzero exit or any other record means the run did not pass. Keep stderr private. No raw process IDs, memory readings, names or paths are needed for this check.

This is a collector sanity check on synthetic processes. The root also does the sampling. It does not validate absolute memory accuracy, CPU percentages, scheduling precision, whole-app coverage or product performance. The timer and close paths require live Linux verification. No workflow runs automatically.
