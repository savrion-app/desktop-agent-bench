# Linux memory checks during five scripted ACP turns

This synthetic check samples five Node responders. It uses no desktop product, model, credentials or real workspace. Run the portable tests with Node 24 in the toolkit directory.

    node --test linux-five.test.mjs

The tests use five in-memory instances of [the responder](acp-responder.mjs), a virtual clock and invented Linux process records. They exercise [the sampler](linux.mjs) without launching children or reading procfs. They cannot establish that a host permits memory reads.

## Optional Linux run

Use an isolated, disposable Linux guest with a trusted Node 24 installation, a clean environment, readable procfs and an external job timeout. Give the harness its own process with PID greater than one and no unrelated children. If a counter is unavailable, preserve the failure and leave permissions unchanged.

    node linux-five.mjs --run-disposable

The [five-worker driver](acp-five.mjs) checks the responder source and launches five restricted children with separate stdio connections. Each session receives a distinct fixture marker and returns 100 ordered chunks followed by end_turn. The collector accepts no app, PID, path or prompt arguments.

1. After all handshakes, sample once before dispatch. This baseline describes initialized workers. It includes startup effects.
2. After all five streams have emitted a validated chunk, take four samples scheduled 300 ms apart. Each stream must advance over the window and remain below 100 received chunks through the last scan. The driver must validate all 500 chunks, positive observed overlap and clean worker exits before success.
3. At each scan verify the root and exactly five direct children against their PIDs and start ticks. Check each positive memory reading and both tree sums. Exclude the root from the worker totals. Failed reads, identity changes, missing or extra processes, skipped deadlines, or a scan lasting 300 ms or more withhold both windows.

## Read the result

Require exit 0 and a single linux-five-v1 record with passed and synthetic true, productMeasured false, workers 5, verifiedProcesses 6 and chunks 500. The baseline and each active.samples entry contain workerPssKiB, workerPrivateResidentKiB, offsetMs and scanMs. Offsets start separately for each window. Each active sample includes observedRows, which lists the cumulative chunks received per lane at the root rollup read. The first and last arrays bracket the active scans.

Treat exit 1, missing output, timeout or passed false as a failed attempt. The issue field identifies a stage only. A stream failure can include a transport or shutdown problem. No raw process identifiers or transcripts appear in the report. Keep runtime diagnostics private.

PSS assigns proportional shares of resident mappings. Private resident sums Private_Clean and Private_Dirty. These measures overlap. Do not add them. The sampler reads processes sequentially, so a transfer during a scan can count twice or escape both reads. Sampling also occupies the same event loop that receives chunks. Buffered messages can separate receive time from generation time. The active window covers part of a turn and cannot establish a full-turn peak, CPU usage, independent execution timing, rendering speed or app memory consumption.
