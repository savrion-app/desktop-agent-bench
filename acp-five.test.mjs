import test from 'node:test'
import assert from 'node:assert/strict'
import { setTimeout as wait } from 'node:timers/promises'
import { fileURLToPath } from 'node:url'
import { runFive } from './acp-five.mjs'

// Probe existence only, signal 0 does not terminate a process.
function allGone(pids) {
  assert.equal(new Set(pids).size, 5)
  for (const pid of pids) {
    assert.ok(pid > 0 && pid !== process.pid)
    assert.throws(() => process.kill(pid, 0), { code: 'ESRCH' })
  }
}

test('only the pinned fixture is eligible, early cancellation starts no work', async () => {
  await assert.rejects(runFive({ script: fileURLToPath(import.meta.url) }), /unverified-responder/)
  await assert.rejects(runFive({ timeoutMs: Infinity }), /invalid-timeout/)
  await assert.rejects(runFive({ signal: AbortSignal.abort() }), /aborted/)
})

test('independent verified streams wait for all five children and an asynchronous barrier', async () => {
  const events = []
  let live, armed = false
  const result = await runFive({
    async onReady({ pids }) {
      live = pids
      await wait(50)
      assert.equal(events.length, 0)
      for (const pid of live) assert.equal(process.kill(pid, 0), true)
      armed = true
    },
    onEvent(event) { assert.ok(armed); events.push(event) },
  })
  allGone(live)
  assert.equal(events.length, 510)
  assert.deepEqual(events.slice(0, 5).map(e => e.kind), Array(5).fill('sent'))
  assert.equal(result.durationMs, Math.max(...result.lanes.map(l => l.endMs)))
  assert.ok(result.overlapMs > 0 && result.overlapMs < result.durationMs)
  for (const { lane, sentMs, firstMs, endMs, chunks, bytes } of result.lanes) {
    const records = events.filter(e => e.lane === lane)
    assert.equal(chunks, 100)
    assert.equal(bytes, 2882 + 2 * lane)
    assert.deepEqual(records[0], { lane, kind: 'sent', row: 0, atMs: sentMs })
    assert.equal(firstMs, records[1].atMs)
    assert.ok(0 <= sentMs && sentMs <= firstMs && firstMs < endMs)
    for (let n = 1; n <= 100; n++) {
      assert.equal(records[n].kind, 'chunk')
      assert.equal(records[n].row, n)
      assert.ok(records[n].atMs >= records[n - 1].atMs)
    }
    assert.deepEqual(records[101], { lane, kind: 'end', row: 100, atMs: endMs })
  }
})

test('deadline during a stalled ready hook closes five idle children before rejection', async () => {
  const barrier = Promise.withResolvers()
  let live, sent = 0
  const start = performance.now()
  await assert.rejects(runFive({
    timeoutMs: 3000,
    onReady({ pids }) { live = pids; return barrier.promise },
    onEvent() { sent++ },
  }), /deadline/)
  assert.ok(performance.now() - start < 7000)
  allGone(live)
  barrier.resolve()
  await wait(10)
  assert.equal(sent, 0)
})

test('abort during streaming closes all five children before rejection', async () => {
  const controller = new AbortController()
  let live, chunks = 0
  await assert.rejects(runFive({
    signal: controller.signal,
    onReady({ pids }) { live = pids },
    onEvent({ kind }) { if (kind === 'chunk' && ++chunks === 12) controller.abort() },
  }), /aborted/)
  allGone(live)
  await wait(50)
  assert.equal(chunks, 12)
})

test('abort inside the first dispatch event emits no later events', async () => {
  const controller = new AbortController()
  const events = []
  let live
  await assert.rejects(runFive({
    signal: controller.signal,
    onReady({ pids }) { live = pids },
    onEvent({ lane, kind }) { events.push([lane, kind]); controller.abort() },
  }), /aborted/)
  allGone(live)
  await wait(50)
  assert.deepEqual(events, [[1, 'sent']])
})

test('asynchronous event callbacks cannot silently detach from the benchmark', async () => {
  let live
  await assert.rejects(runFive({
    onReady({ pids }) { live = pids },
    async onEvent() { throw Error('SYNTHETIC-DETAIL') },
  }), { message: 'event-observer' })
  allGone(live)
})

for (const stage of ['ready', 'event']) {
  test(stage + ' observer failure closes all five children and withholds raw detail', async () => {
    let live
    const fail = () => { throw Error('SYNTHETIC-DETAIL') }
    await assert.rejects(runFive({
      onReady({ pids }) { live = pids; if (stage === 'ready') fail() },
      onEvent({ kind }) { if (kind === 'chunk') fail() },
    }), { message: stage + '-observer' })
    allGone(live)
  })
}
