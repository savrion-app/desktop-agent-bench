# Import macOS resource samples offline

This experimental Node.js 24 tool reads one JSON document from standard input. It has no collector, app launcher or network access. The only evidence so far is synthetic. Save the example as synthetic.json and run these commands from this directory in a shell with stdin redirection.

```sh
node --test macos.test.mjs
node macos.mjs < synthetic.json
```

In PowerShell use `Get-Content -Raw synthetic.json | node macos.mjs`. The two invented snapshots below give 0.005 CPU seconds over one second, 0.5% of one core, 0.0625% of eight active logical CPUs and a median footprint of 12 MiB. They illustrate arithmetic only.

```json
{
  "schema": "macos-idle-v1",
  "requestedSamples": 2,
  "timebase": { "numer": 125, "denom": 3 },
  "root": { "pid": 42, "startTicks": "1000" },
  "samples": [
    {
      "atTicks": "24000000", "activeCPUs": 8, "pressure": "normal", "complete": true,
      "processes": [
        { "pid": 42, "startTicks": "1000", "owner": "app", "userTicks": "24000", "systemTicks": "12000", "footprintBytes": 10485760 }
      ]
    },
    {
      "atTicks": "48000000", "activeCPUs": 8, "pressure": "normal", "complete": true,
      "processes": [
        { "pid": 42, "startTicks": "1000", "owner": "app", "userTicks": "120000", "systemTicks": "36000", "footprintBytes": 14680064 }
      ]
    }
  ]
}
```

## Input contract

Use exactly these fields. Extra or duplicate fields, duplicate PIDs in one snapshot, malformed counters and non-increasing observation times are errors. All ticks are unsigned 64-bit decimal strings with no leading zeros except "0". Use the same boot and Mach clock for each observation and process start. CPU counters are cumulative per process without child totals. JSON numbers must be safe integers. Counts, PIDs and timebase components are positive. Byte counts are nonnegative. Keep raw process identifiers and boot times private.

- Bind root PID and start ticks to the isolated launcher. Identify each helper by PID and start time. Include the main app, detached engine and confirmed rendering, networking, GPU and utility processes once each. WebKit has [multiple processes](https://docs.webkit.org/Deep%20Dive/Architecture/WebKit2.html). Names and parent PID alone do not prove ownership. Set owner to app for confirmed members or uncertain for plausible shared helpers. Exclude unrelated services. An inaccessible or missed required process makes the sample incomplete.
- requestedSamples includes the baseline. Supply snapshots in actual time order. Mark complete false if counters or coverage failed and omit unavailable rows. Do not fill missing measurements with zeros. Record pressure as normal, elevated or unknown. Use [active logical CPUs](https://developer.apple.com/documentation/foundation/processinfo/activeprocessorcount) at each observation.
- Use current [physical footprint](https://github.com/apple-oss-distributions/xnu/blob/main/bsd/sys/resource.h#L208-L220) in bytes. [Compressed and swapped pages](https://developer.apple.com/videos/play/wwdc2022/10106/) already contribute to the charge. Do not add them again. Totals describe charged footprint, not uniquely reclaimable RAM, Linux PSS or Windows private commit.
- Use [Mach timebase](https://developer.apple.com/documentation/apple-silicon/addressing-architectural-differences-in-your-macos-code) numer and denom to convert a tick delta to nanoseconds by multiplying by numer and dividing by denom. The importer subtracts counters as integers before converting. It uses actual elapsed time with no assumption that samples are evenly spaced.

## Interpretation and limits

The summary omits process rows. Exit 0 means the supplied observation passed internal checks. Exit 1 indicates invalid input. Exit 2 retains a well-formed excluded run with fixed reason codes. complete describes sample collection only. eligible cannot verify the workload, duration, actual hardware or whether a helper was silently missed.

- CPU percent of one core is 100 times aggregate CPU delta divided by elapsed ticks. It can exceed 100. Machine percent divides again by active logical CPUs. Core type and energy cost are outside the measurement. p95 uses nearest rank over interval percentages. Memory statistics use sums per snapshot, including the baseline. The sampled peak can miss spikes.
- Incomplete data, no interval, unstable process membership, unverifiable root, decreasing counters, CPU beyond capacity or changing CPU capacity suppress both totals. This deliberately conservative rule can reject real samples with timestamp skew. Review the collector before changing it. Elevated or unknown pressure and uncertain ownership keep diagnostic estimates while excluding comparison. includingUncertain adds all uncertain processes once to confirmed totals. It is null if none were reported.
- For a future matched visible-idle study use isolated offline profiles, a common 60 s warmup, then 121 snapshots one second apart for 120 s. Alternate paired order. Separate empty and one-project runs, minimized windows, first launch and translated builds. Check actual sample cadence, pressure, sleep, observer overhead and helper attribution independently. Samples cannot establish startup latency, UI responsiveness or short-lived CPU consumption between polls. Validate on a disposable Mac before making claims.
