# One-pass Windows job CPU and private working set

Opt-in instrument candidate for a separate experiment. The synthetic check does not install a target, run a public benchmark or change the existing JOBPILOT, JOBPRIVATEWS or CPUDIAG records. Those measurements have separate timing boundaries. Do not combine existing runs into a joint trace.

## Checks

In a fresh x64 PowerShell 7 process at the toolkit root, use `./joint.test.ps1`. The default branch compiles the collector, native test harness and worker source in memory. It runs only injected data and reference arithmetic. It performs no native observations and launches no workers. The tests cover exact 100 ns counts, the baseline, changing job membership, process reuse, scan overruns, job counter rollback, capacity checks, unavailable memory and all-or-nothing failures. A 60-interval fixture checks 61 scans and one combined read for each member per scan.

For a **disposable Windows Server 2025 pilot control** only, the separate `-SyntheticJob` switch additionally requires the manual main-branch pilot environment, the EX2 allocation, touch and release probe, and hidden compilation of a local test executable. The environment guard selects the intended runner. It does not authenticate the host. Invoke the control as its own test step in a fresh process, with no installer or product. Use windows-pilot.yml with joint, server2025 and smoke enabled.

The control adapts resident.test.ps1. It starts a hidden console parent and one hidden child in the existing private kill-on-close job. Both touch 16 MiB and leave an additional 32 MiB of native private commit untouched. After both ready markers, the first sleep after baseline signals each worker to consume at least 300 ms of its own processor time. Both must finish the burst within eight 500 ms intervals. The test allows only the two workers and their console hosts. It checks active IDs and lifetime counts before and after the observation and no new starts inside. Cleanup closes the private job and removes the known temporary files in its own new directory.

Reference reads happen before and after the complete series in this control only. The control checks the following proposed gates.

- Every sample and both reference readings must contain at least 32 MiB of private working set. Private committed bytes must exceed the reference resident sum by at least 32 MiB. The two original PrivateResident reference sums must agree within 4 MiB and every sample must be within 4 MiB of that endpoint envelope. These reference reads share the same EX2 decoder. The known allocations and independent EX2 touch and release probe complement that common dependency.
- Collected CPU and the difference of summed per-member kernel and user times must each reach 550 ms and agree within 31.25 ms. Per-process references bracket the job series and include the short outer margins. The tolerance is a proposed synthetic control convention, equivalent to two previously observed 15.625 ms increments. It is not a general clock precision or an error bar.

These thresholds can reject valid runs under load. A failed gate should withhold the trial for investigation. The check neither calibrates observer CPU overhead nor proves equivalent product workloads. Native behavior, compiler compatibility on the runner and tolerances require a disposable control run.

## Product observation boundary

In a separate build, compile windows-fast.cs, job-launch.cs, resident.cs and joint.cs together. Omit joint-control.cs and joint-worker.cs from product measurements. The caller retains the trusted Launch and its disposal responsibility. After a predetermined settling phase, call JointObserver.Observe with that launch, the requested interval count and period in milliseconds. Use no other sampler in the same run.

The product entry point runs the EX2 control before timing and checks the same nonzero root window handle at measurement endpoints. The console test exercises the same Run and native ReadJoint paths without requiring a window. A sample represents CPU ticks between successive opening counters and the private working set read sequentially in the later scan. NewProcesses counts intervening starts, including short-lived members. Resident bytes omit members no longer present. The additional closing accounting read verifies membership. It does not repeat the member walk.

Preserve CpuTicks100ns as a decimal string. Divide the summed ticks by 10000 for CPU milliseconds. Divide by summed ElapsedMs and by the reported logical processor count for a fraction of machine capacity. ScanMs is endpoint width. Keep working set in bytes and label any MiB conversion. A changed reported processor count, invalid identity, unstable scan, invalid EX2 reading or failed timing check withholds both metrics. ProcessorCount does not independently verify effective CPU allocation. A conservative interval check allows the endpoint scan width when screening implausible CPU time.

The exporter and validator must use a separate job-joint-ws-cpu-v1 schema, preserve fixed failure reasons and exclude process IDs, paths and raw errors. Never treat a successful read as proof of idle state, readiness or comparability.

## Product trial

Enable joint, server2025, resident and extended in the manual Windows pilot. Each isolated runner must pass the native control before downloading its pinned installer. After 150 seconds of settling, the joint collector takes the place of the memory-only observer for 60 five-second intervals. Look for one JOBJOINT line per product. The desktop state is unverified. Report these as separate first-run observations, without ranking. A missing or failed record invalidates a complete three-product batch.

## Read one batch

Copy the three JOBJOINT lines from one workflow attempt without log prefixes into a UTF-8 file. Run `node joint.mjs observations.txt` or pipe those lines to `node joint.mjs -`. The reader checks the build identifiers, timing, counter limits and roster changes. It cannot verify the origin of pasted lines. Keep the workflow link and commit with the results.

Each product has a whole-session summary and five successive 12-interval summaries. CPU percent uses total CPU time divided by total elapsed time and reported logical processor count, multiplied by 100. Private resident RAM uses the median of endpoint byte counts. Zero CPU intervals can reflect counter precision. Exit 1 indicates invalid input. Exit 2 indicates a reported failure and withholds the affected measurements.

To validate the control messages too, call `reviewJointJobs(jobs)` from [resident-evidence.mjs](resident-evidence.mjs). Each of the three entries has product plus four arrays of step messages stripped of timestamps. Map probe to the EX2 touch and release step, synthetic to synthetic job coverage, control to the joint worker step and observation to the pinned installer step. The reader rejects missing signals, mixed observation types and mismatched builds. Independently confirm the same workflow attempt, source revision and successful job conclusions on GitHub.

After the timed collection finishes, newer runs inspect the measured window once with the same read-only probes as discovery. END-SURFACE and END-PANEL include counts and flags only. The product launches normally, without a forced accessibility flag. Missing controls can mean incomplete accessibility information. This observation is outside the measurement interval and cannot verify earlier screens or establish an idle state. Require the complete job to pass before using the evidence.
