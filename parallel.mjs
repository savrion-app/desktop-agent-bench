/** Offline replay on a single monotonic clock. No application or provider is started. */
import { performance } from 'node:perf_hooks'
import { setTimeout as sleepMs } from 'node:timers/promises'
import { pathToFileURL } from 'node:url'
import { fixture } from './fixtures.mjs'

export function parallelPlan(agents) {
  if (agents !== 1 && agents !== 5) throw new RangeError('Choose 1 or 5 active agents.')
  const { chats, streams } = fixture(5)
  const ids = chats.slice(0, agents).map(c => c.id)
  return { version: 1, agents, ids, streams: streams.filter(e => ids.includes(e.chatId)) }
}

// Observe once per event, from the consumer side, after applying the fragment.
// A send promise must settle after its observations. We attach rejection handlers
// immediately, but wait for all sends only after dispatching the entire schedule.
export async function runParallel(agents, { send, now = () => performance.now(), sleep = sleepMs, signal } = {}) {
  const { ids, streams } = parallelPlan(agents)
  if (typeof send !== 'function') throw new TypeError('Supply a synthetic send adapter.')
  const prefixes = new Map(), latest = new Map(), pending = []
  const rows = streams.map(({ chatId, seq, atMs, done }) => ({
    chatId, seq, atMs, done, dispatchedMs: null, observedMs: null,
    lagMs: null, latencyMs: null, observations: 0, faults: [],
  }))
  let previous = -Infinity, closed = false, invalidClock = false
  function time() {
    const t = now()
    if (!Number.isFinite(t) || t < previous) {
      invalidClock = true
      throw new RangeError('Use a finite monotonic clock.')
    }
    previous = t
    return t
  }
  const start = time()
  // The caller can cancel an unresponsive adapter without setting a universal deadline.
  signal?.throwIfAborted()
  let cancel
  const aborted = signal && new Promise(resolve => { cancel = resolve; signal.addEventListener('abort', cancel, { once: true }) })
  async function waitFor(promise) {
    if (signal) {
      await Promise.race([promise, aborted])
      signal.throwIfAborted()
    } else await promise
  }
  try {
    for (const [i, source] of streams.entries()) {
      signal?.throwIfAborted()
      const row = rows[i], event = Object.freeze(source)
      const expected = (prefixes.get(event.chatId) ?? '') + event.delta
      prefixes.set(event.chatId, expected)
      let elapsed = time() - start
      while (elapsed < event.atMs) {
        await waitFor(sleep(event.atMs - elapsed))
        elapsed = time() - start
      }
      const fault = code => { if (!row.faults.includes(code)) row.faults.push(code) }
      const observe = snapshot => {
        if (closed) return
        const seen = time() - start
        row.observations++
        if (row.observations > 1) return fault('duplicate')
        row.observedMs = seen
        if (snapshot?.chatId !== event.chatId) fault('wrong-chat')
        if (snapshot?.seq !== event.seq) fault('wrong-sequence')
        if (snapshot?.done !== event.done) fault('wrong-completion')
        if (snapshot?.text !== expected) fault('wrong-text')
        const last = latest.get(event.chatId) ?? 0
        if (event.seq <= last) fault('out-of-order')
        latest.set(event.chatId, Math.max(event.seq, last))
      }
      row.dispatchedMs = time() - start
      row.lagMs = row.dispatchedMs - event.atMs
      try {
        const result = send(event, observe, signal)
        if (result != null) pending.push(Promise.resolve(result).catch(() => fault('send-error')))
      } catch {
        fault('send-error')
      }
    }
    await waitFor(Promise.all(pending))
  } finally {
    closed = true
    signal?.removeEventListener('abort', cancel)
  }
  if (invalidClock) throw new RangeError('Use a finite monotonic clock.')
  for (const row of rows) {
    if (!row.observations) row.faults.push('missing')
    if (!row.faults.length) row.latencyMs = row.observedMs - row.dispatchedMs
  }
  const totals = ids.map(chatId => {
    const lane = rows.filter(r => r.chatId === chatId)
    return { chatId, scheduled: lane.length, observed: lane.reduce((n, r) => n + r.observations, 0),
      failed: lane.filter(r => r.faults.length).length, lastObservedMs: lane.at(-1).observedMs }
  })
  return { version: 1, agents, valid: totals.every(t => !t.failed), totals, rows }
}

export function loopback() {
  const chats = new Map()
  return (event, observe) => {
    const { chatId, seq, delta, done } = event
    const text = (chats.get(chatId) ?? '') + delta
    chats.set(chatId, text)
    observe({ chatId, seq, text, done })
  }
}

export async function cli(args, out, err) {
  if (!['1', '5'].includes(args[0]) || !(args.length === 1 || (args.length === 2 && args[1] === '--loopback'))) {
    err('Usage: node parallel.mjs <1|5> [--loopback]\n')
    return 1
  }
  const agents = Number(args[0])
  if (args.length === 1) {
    out(JSON.stringify(parallelPlan(agents)) + '\n')
    return 0
  }
  const result = await runParallel(agents, { send: loopback() })
  out(JSON.stringify({ kind: 'synthetic-loopback', ...result }) + '\n')
  return result.valid ? 0 : 2
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  process.exitCode = await cli(process.argv.slice(2), s => process.stdout.write(s), s => process.stderr.write(s))
}
