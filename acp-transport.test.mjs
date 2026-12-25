import test from 'node:test'
import assert from 'node:assert/strict'
import { PassThrough, Writable } from 'node:stream'
import { setImmediate as settle } from 'node:timers/promises'
import { serve } from './acp-responder.mjs'

const rpc = (id, method, params) => ({ jsonrpc: '2.0', id, method, params })
const init = rpc(1, 'initialize', { protocolVersion: 1, clientCapabilities: {} })
const session = rpc(2, 'session/new', { cwd: 'C:\\Synthetic', mcpServers: [] })
const prompt = rpc(3, 'session/prompt', {
  sessionId: 'grid-1', prompt: [{ type: 'text', text: 'BENCH-1' }]
})
const cancel = { jsonrpc: '2.0', method: 'session/cancel', params: { sessionId: 'grid-1' } }
const lines = (...frames) => Buffer.from(frames.map(f => JSON.stringify(f) + '\n').join(''))
const start = lines(init, session, prompt)
const status = line => {
  const m = JSON.parse(line)
  return m.error?.code ?? m.result?.stopReason ?? m.params?.update?.content?.text ?? m.id
}

// Each line exceeds the high-water mark. Pause only the chosen write callback.
function stalled(at) {
  const seen = []
  let release
  const stream = new Writable({
    highWaterMark: 1,
    write(chunk, _, next) {
      seen.push(status(chunk))
      if (seen.length === at) release = next
      else next()
    }
  })
  return { stream, seen, resume: error => release(error) }
}
async function clock(t) {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  await settle()
  return async (times = 1) => {
    for (let i = 0; i < times; ++i) {
      t.mock.timers.tick(20)
      await settle()
    }
  }
}
function detached(output) {
  for (const event of ['drain', 'close', 'error', 'finish']) assert.equal(output.listenerCount(event), 0)
}

test('slow first reply pauses later input and resumes in order without duplicate writes', async () => {
  const { stream, seen, resume } = stalled(1)
  const finished = serve([lines(init, session), Buffer.from('{\n')], stream)
  await settle()
  assert.deepEqual(seen, [1])
  assert.equal(stream.listenerCount('drain'), 1)
  assert.equal(stream.writableNeedDrain, true)
  resume()
  await finished
  assert.deepEqual(seen, [1, 2, -32700])
  detached(stream)
})

test('output stalls pause the timer chain, including the final reply after chunk 100', async t => {
  const tick = await clock(t)
  const { stream, seen, resume } = stalled(102)
  let ended = false
  const finished = serve([start], stream).then(() => { ended = true })
  await settle()
  await tick(105)
  assert.equal(seen.length, 102)
  assert.equal(ended, false)
  assert.equal(stream.listenerCount('drain'), 1)
  assert.deepEqual(seen.slice(2), Array.from({ length: 100 }, (_, i) =>
    'Grid 1, row ' + (i + 1) + ' has ' + (i + 1) + ' tiles.\n'))
  resume()
  await finished
  assert.equal(seen.length, 103)
  assert.equal(seen.at(-1), 'end_turn')
  detached(stream)
})

test('scheduled writer failure rejects serve and cancels other turns while stdin is open', async t => {
  const tick = await clock(t)
  const input = new PassThrough()
  const { stream, seen, resume } = stalled(4)
  const failure = assert.rejects(serve(input, stream), /synthetic output/)
  input.write(lines(init, session, prompt, { ...session, id: 4 },
    rpc(5, 'session/prompt', { ...prompt.params, sessionId: 'grid-2' })))
  await settle()
  await tick(4)
  assert.equal(seen.length, 4)
  resume(new Error('synthetic output'))
  await failure
  await tick(5)
  assert.equal(seen.length, 4)
  assert.equal(input.destroyed, true)
  detached(stream)
})

test('output close while waiting for drain rejects without waiting for stdin EOF', async () => {
  const input = new PassThrough()
  const { stream, seen } = stalled(1)
  const failure = assert.rejects(serve(input, stream), /output closed/)
  input.write(start)
  await settle()
  stream.destroy()
  await failure
  assert.deepEqual(seen, [1])
  assert.equal(input.destroyed, true)
  detached(stream)
})

test('failed input leaves no scheduled writes', async t => {
  const tick = await clock(t)
  const seen = []
  async function* source() { yield start; throw new Error('synthetic input') }
  await assert.rejects(serve(source(), line => seen.push(status(line))), /synthetic input/)
  await tick(5)
  assert.deepEqual(seen, [1, 2])
})

test('input failure during backpressure also stops an outstanding write', async () => {
  const input = new PassThrough()
  const { stream, seen, resume } = stalled(1)
  const failure = assert.rejects(serve(input, stream), /synthetic input/)
  input.write(start)
  await settle()
  input.destroy(new Error('synthetic input'))
  await failure
  assert.equal(stream.destroyed, true)
  resume(new Error('late writer error'))
  await settle()
  assert.deepEqual(seen, [1])
  detached(stream)
})

test('idle transport notices a writable finish even without close', async () => {
  const input = new PassThrough()
  const stream = new Writable({ autoDestroy: false, write(_, __, cb) { cb() } })
  const failure = assert.rejects(serve(input, stream), /output closed/)
  stream.end()
  await failure
  assert.equal(input.destroyed, true)
  detached(stream)
})

test('a scheduled callback throw or async rejection closes a live connection', async t => {
  const tick = await clock(t)
  for (const asyncFailure of [false, true]) {
    const input = new PassThrough()
    const seen = []
    const failure = assert.rejects(serve(input, line => {
      seen.push(status(line))
      if (seen.length === 3) {
        if (asyncFailure) return Promise.reject(new Error('synthetic sink'))
        throw new Error('synthetic sink')
      }
    }), /synthetic sink/)
    input.write(start)
    await settle()
    await tick()
    await failure
    await tick(2)
    assert.equal(seen.length, 3)
    assert.equal(input.destroyed, true)
  }
})

test('a callback returning false cannot silently drop backpressure', async () => {
  let attempts = 0
  await assert.rejects(serve([start], () => { attempts++; return false }), /writable stream/)
  assert.equal(attempts, 1)
})

test('malformed frame then cancel remains recoverable and trailing partial input fails', async t => {
  const tick = await clock(t)
  const seen = []
  await serve([start, Buffer.from('{\n'), lines(cancel, cancel), Buffer.from('{')],
    line => seen.push(status(line)))
  await tick(4)
  assert.deepEqual(seen, [1, 2, -32700, 'cancelled', -32700])
})
