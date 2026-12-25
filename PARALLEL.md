# One or five simultaneous synthetic replies

Use this offline workload to check that each chat receives its own answer in order. It runs with Node.js 24 and the existing [fixtures module](fixtures.mjs). No packages, live provider, project files or account are required. No application is launched.

```sh
node --test parallel.test.mjs fixtures.test.mjs
node parallel.mjs 1
node parallel.mjs 5
node parallel.mjs 5 --loopback
```

The first two workload commands print a deterministic version 1 JSON plan with agents, active chat IDs and an ordered array of fragments. The optional loopback instead prints a synthetic run with measured local times. Each command writes one UTF-8 JSON document to standard output. Usage errors go to standard error with status 1. An invalid completed loopback returns status 2. Loopback exercises the driver only. Its timings say nothing about any desktop product.

## Workload

Start each trial with the same five histories from `fixture(5).chats` and an empty **new** assistant reply in each active chat. Only chat-0001 receives output in the single-agent case. Its entire sequence is identical in the five-agent case. In the latter, chat-0001 through chat-0005 each receive 100 fragments, one every 20 ms over the same nominal 1,980 ms interval. Each fragment contains a distinct grid and row identifier. Fragment 100 carries text and the completion flag. The final state alone cannot establish that earlier fragments arrived correctly.

Equal deadlines form one group. Calls start in fixture order on a single event loop. They can overlap while work is pending. This simulates concurrent replies without requiring five model processes. A slow synchronous call can delay its peers. The next deadline remains relative to the original start, and an overdue event is dispatched without an extra delay. No event is intentionally skipped.

## Connect an existing offline adapter

```js
import { fixture } from './fixtures.mjs'
import { runParallel } from './parallel.mjs'

export async function trial(adapter, agents, signal) {
  await adapter.seed(fixture(5).chats)
  return runParallel(agents, {
    signal,
    async send(event, observe, cancellation) {
      // The adapter routes by the actual consumer's identity, including in background chats.
      await adapter.applyAndObserve(event, snapshot => observe(snapshot), cancellation)
    }
  })
}
```

The example shows the interface an adapter must implement. No product adapters ship here. For each frozen event with `chatId, seq, atMs, delta, done`, call the supplied observer once with the actual consumer’s `{ chatId, seq, text, done }`. Text must be the accumulated new answer immediately after this fragment. Capture it before any final whole-message replacement. Use independent consumer state for identity and content. Echoing the event or computing an expected answer in the adapter would conceal routing errors. Forward unexpected duplicates too. Inspect a store or live data row for this check, as drawing may coalesce multiple updates into one frame.

A synchronous send finishes all observations before returning. An asynchronous send must return a promise that settles after its observations. Every send starts at its scheduled opportunity without waiting for earlier promises. Finish all sends before closing the adapter. Callbacks after the trial has closed are ignored. When an adapter can hang, supply an AbortSignal and ensure the adapter honors it. Aborting rejects the run. Log that attempt as incomplete and clean up only your own fixture. There is no built-in deadline. Tests can pass `now()` and `sleep(ms)` together for a synthetic monotonic clock.

## Read the measurements

Each result row belongs to one scheduled chat and sequence. All timestamps use the driver’s monotonic clock in milliseconds, relative to trial start.

| Field | Meaning |
| --- | --- |
| atMs | Scheduled offset |
| dispatchedMs | Offset immediately before the adapter call |
| lagMs | Dispatch minus scheduled time, including earlier blocking work |
| observedMs | First callback offset, null if absent |
| latencyMs | First callback minus dispatch for a fault-free row, otherwise null |
| observations | Number of callbacks, including duplicate observations |
| faults | Missing, duplicate, wrong chat, sequence, text or completion, out of order, or send error |

Per-chat totals include the scheduled count, callback count, number of failed rows and first callback time for the scheduled final fragment. Out-of-order checks apply within each chat. Other chats may finish first. A send that fails without a callback records both faults. Any fault makes the trial invalid. Preserve failed trials and their counts separately. An out-of-order arrival may also affect earlier rows, so do not compare latency subsets from invalid runs. Returned rows contain synthetic IDs and fixed fault codes. They omit consumer text and adapter error details.

For application comparisons, define the observation point and profile isolation in advance. Use identical adapters, history, visible chat, stream order, foreground state and trial order balancing. Keep dispatch lag separate from callback latency. Timing may include transport, instrumentation and scheduler overhead. Compare independent repeated trials, not hundreds of correlated fragments as independent samples. This workload does not measure paint, keyboard response, resource use or provider speed.
