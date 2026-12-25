# What the desktop memory numbers mean

Keep separate columns for Windows private commit, Linux proportional resident memory, Linux private resident memory and macOS physical footprint. A common unit makes the sizes easier to read. It does not make the accounting methods interchangeable. None of these counters answers how much RAM the system would recover on exit.

## Labels for charts and tables

| Display label | Source and calculation | Interpretation |
| --- | --- | --- |
| Windows private commit (MiB) | [Windows job observer](windows-fast.cs) sums the 64-bit PrivateUsage counter from GetProcessMemoryInfo as PrivateCommittedBytes. Divide by 1,048,576. | The system has committed backing for private allocations. Some pages can be absent from physical memory. A working set measures resident pageable memory and can include shared pages. This observer emits neither a working set nor a private working set. [Microsoft counters](https://learn.microsoft.com/en-us/windows/win32/api/psapi/ns-psapi-process_memory_counters_ex) and [working sets](https://learn.microsoft.com/en-us/windows/win32/memory/working-set). |
| Windows private bytes, WMI (MiB) | [PowerShell tree sampler](windows.ps1) passes Win32_Process.PrivatePageCount directly into privateBytes. Divide by 1,048,576. | Keep this series separate from job scans. The WMI field name suggests pages. See the unit check below before applying any scaling. [WMI process fields](https://learn.microsoft.com/en-us/windows/win32/cimwin32prov/win32-process). |
| Linux proportional resident memory, PSS (MiB) | [Linux observer](linux.mjs) sums smaps_rollup Pss as treePssKiB. Divide by 1,024. | A shared page contributes a proportional share. RSS counts resident mappings without this apportionment, so adding process RSS can count shared memory more than once. The observer does not output RSS. [Linux proc documentation](https://docs.kernel.org/filesystems/proc.html). |
| Linux private resident memory (MiB) | treePrivateResidentKiB sums Private_Clean and Private_Dirty from the same rollups. Divide by 1,024. | This view overlaps PSS. Adding both totals would double count. Both exclude swap and explicit hugetlb pages. Mapping counts can affect how the kernel classifies pages. [Linux memory accounting](https://docs.kernel.org/filesystems/proc.html). |
| macOS physical footprint (MiB) | [Offline importer](macos.mjs) sums supplied footprintBytes for confirmed processes per snapshot. confirmed.footprintMiB already uses MiB. | The footprint charge includes compressed and swapped memory. Adding those categories again would overstate usage. The importer accepts supplied measurements and cannot verify their provenance. [Apple footprint explanation](https://developer.apple.com/videos/play/wwdc2022/10106/). |

For a simplified Linux example, two processes each use 8 MiB privately and share the same 4 MiB mapping only with each other. Their combined RSS is 24 MiB, proportional total 20 MiB and private resident total 16 MiB. These are three views of the same pages. Another process mapping the shared region could change PSS without an allocation by either measured process.

## What to report

- Sum the chosen metric across verified members at each scan, then take the median or sampled maximum over the declared snapshots. Adding per-process maxima can combine events that happened at different times. A sampled maximum can miss a spike between scans.
- Windows JOBPILOT uses job-v1. [Pilot analysis](pilot-report.mjs) reports medianPrivateCommittedBytes and maxPrivateCommittedBytes across 60 post-baseline samples. The separate WMI tree summary uses medianPrivateBytes and maxPrivateBytes. Job membership can change between scans. The observer checks membership across each scan. Historical fixed-membership PILOT records use a different protocol.
- Linux counts the baseline in the requested sample count. For 60 one-second intervals, request 61 snapshots. State whether the baseline contributes to a derived memory summary. A scan failure makes tree memory totals null. Keep nulls and exclusions visible. Check [audit results](linux-audit.mjs) and retain identity records privately. Polling can miss detached workers and brief processes.
- macOS uses the supplied snapshots including baseline for median, p95 and peakSampled. The optional includingUncertain result already contains confirmed processes. Elevated or unknown pressure and uncertain ownership can leave diagnostic totals even though eligible is false.
- Match workload, app state, foreground visibility, observation window, collection method, process boundaries and build channel within each comparison. The Windows pilot marks screenVerified and comparable false. Keep unmatched trials outside rankings even when arithmetic checks pass. [Pilot conditions](PILOT.md).

## Keep CPU separate

Windows JOBPILOT measures job CPU time including exited members, while memory covers members present at a scan. The job total and a sum of live process deltas can diverge. [Windows job accounting](https://learn.microsoft.com/en-us/windows/win32/api/winnt/ns-winnt-jobobject_basic_accounting_information).

The separate [CPUDIAG export](diagnostic-functions.ps1) contains CPU attribution only. The [reader](cpu-reader.mjs) handles decimal strings in ticks100ns. Divide ticks by 10,000 for milliseconds. Job already includes the group contributions. Residual equals Job minus Root, SameImage, WebView, Engine, ConsoleHost and Other. Only matched processes contribute group deltas. A negative residual can reflect scan timing. ResidualLow and ResidualHigh cover endpoint counter movement, not statistical uncertainty. Neither residual nor group labels identify memory ownership. Do not infer measured wall time from the requested interval count or convert CPUDIAG to utilization without measured elapsed time.

A one-core percentage can exceed 100% with parallel work. Windows cpuPercentMachine in pilot analysis and cpuPercentObserverCapacity in the WMI sampler divide by the observer's reported processor count, which can reflect affinity or resource restrictions. Verify that denominator before calling it machine-wide. [Environment.ProcessorCount](https://learn.microsoft.com/en-us/dotnet/api/system.environment.processorcount). macOS cpuPercentActiveMachine uses active CPUs over elapsed intervals. Linux supplies cpuPercentOneCore using the declared host CLK_TCK and individual process spans.

The [Linux sampler](linux.mjs) preserves the memory definitions. It suppresses CPU on observed parent changes or shortened observation windows and flags legacy public reports missing those signals. The short-window check rejects spans of one host tick or less and spans more than one tick shorter than the scan-start span, allowing numerical roundoff. Review flagged runs even when the memory fields are populated.

## Validation scope

Run the synthetic tests from the toolkit directory.

    node --test linux*.test.mjs macos.test.mjs cpu-reader.test.mjs pilot-report.test.mjs

For a WMI unit check, three queries restricted to the reviewing PowerShell process returned PrivatePageCount values between refreshed [PrivateMemorySize64](https://learn.microsoft.com/en-us/dotnet/api/system.diagnostics.process.privatememorysize64) byte readings immediately before and after each query. The second query gave 34,328,576 between 34,263,040 and 35,348,480 bytes. This supports using the raw value without a page-size multiplier on this host. It does not establish exact equivalence across providers or sampling protocols.

No app trials, live Linux sampling, macOS capture or Windows job measurement were performed for this guide.
