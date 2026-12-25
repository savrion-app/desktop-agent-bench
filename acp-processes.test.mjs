// Optional offline check. Connection identity matters even when all wire IDs collide.
import test from 'node:test'
import { PassThrough } from 'node:stream'
import { spawn } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { setTimeout as sleep } from 'node:timers/promises'
import { isDeepStrictEqual } from 'node:util'

const script = fileURLToPath(new URL('./acp-responder.mjs', import.meta.url))
const check = (ok, message) => { if (!ok) throw Error(message) }
const rpc = (id, method, params) => JSON.stringify({ jsonrpc: '2.0', id, method, params }) + '\n'
const sessionId = 'grid-1'
const open = id => rpc(id, 'session/new', { cwd: '/synthetic', mcpServers: [] })
const setup = n => ({ id: n, result: { sessionId: 'grid-' + n, models: {
  currentModelId: 'grid', availableModels: [{ modelId: 'grid', name: 'Grid fixture' }],
} } })
const extraSessions = 8192
const cap = 4 * 1024 * 1024

// The reviewed fixture emits canonical ASCII JSON. Bound bytes before parsing,
// reject duplicate keys and avoid including raw output in failures.
const lineLimit = 65536
function parse(bytes) {
  check(bytes.length > 0 && bytes.length <= lineLimit, 'invalid response length')
  try {
    const raw = bytes.toString('latin1')
    if (/[^\x20-\x7e]/.test(raw)) throw Error()
    const value = JSON.parse(raw)
    if (!value || Array.isArray(value) || typeof value !== 'object' ||
        JSON.stringify(value) !== raw) throw Error()
    return value
  } catch { throw Error('invalid fixture response') }
}

function launch(lane) {
  const child = spawn(process.execPath, ['--permission', '--allow-fs-read=' + script, script], {
    windowsHide: true, shell: false, stdio: 'pipe',
    env: process.platform === 'win32' ? { SystemRoot: process.env.SystemRoot } : {},
  })
  let fault = false, exited = false, pending = Buffer.alloc(0), sent = 0, received = 0, frames = 0
  // Force reader-side pressure at the same queue threshold on each OS.
  const queue = new PassThrough({ highWaterMark: 4096 })
  const reader = queue[Symbol.asyncIterator]()
  const closed = new Promise(resolve => child.once('close', (code, signal) => resolve({ code, signal })))
  child.once('exit', () => { exited = true })
  function fail() {
    if (fault) return
    fault = true
    stop()
  }
  child.once('error', fail)
  child.stderr.once('data', fail)
  for (const stream of [child.stdin, child.stdout, child.stderr, queue]) stream.on('error', fail)
  child.stdout.on('data', bytes => {
    received += bytes.length
    if (received > cap) fail()
  })
  child.stdout.pipe(queue)
  function send(text) {
    sent += Buffer.byteLength(text)
    check(!fault && !exited && sent <= cap, 'input cap or child failure')
    // A pressure batch is finite. A false write result still accepts it once.
    child.stdin.write(text)
  }
  async function next() {
    for (;;) {
      const end = pending.indexOf(10)
      if (end !== -1) {
        check(++frames <= 9000, 'frame cap')
        const line = pending.subarray(0, end)
        pending = pending.subarray(end + 1)
        return parse(line)
      }
      check(pending.length <= lineLimit, 'unterminated frame exceeds cap')
      const part = await reader.next()
      if (part.done) {
        check(!fault && !pending.length, 'unexpected pipe failure or partial frame')
        return undefined
      }
      pending = pending.length ? Buffer.concat([pending, part.value]) : part.value
    }
  }
  function match(msg, fields) {
    check(isDeepStrictEqual(msg, { jsonrpc: '2.0', ...fields }), 'unexpected frame on process ' + lane)
  }
  async function handshake() {
    send(rpc(0, 'initialize', { protocolVersion: 1 }) + open(1))
    match(await next(), { id: 0, result: { protocolVersion: 1, agentCapabilities: {},
      authMethods: [], agentInfo: { name: 'grid-fixture', version: '1.0.0' } } })
    match(await next(), setup(1))
  }
  let requestId, seq, text
  function prompt(id) {
    requestId = id
    seq = 0
    text = ''
    send(rpc(id, 'session/prompt', { sessionId, prompt: [{ type: 'text', text: 'BENCH-' + lane }] }))
  }
  function update(msg) {
    check(++seq <= 100, 'extra chunk')
    const delta = 'Grid ' + lane + ', row ' + seq + ' has ' + (lane + seq - 1) + ' tiles.\n'
    match(msg, { method: 'session/update', params: { sessionId, update: {
      sessionUpdate: 'agent_message_chunk', content: { type: 'text', text: delta },
    } } })
    text += msg.params.update.content.text
  }
  async function take(count) {
    while (seq < count) update(await next())
  }
  async function restart() {
    send(rpc(undefined, 'session/cancel', { sessionId }))
    for (;;) {
      const msg = await next()
      if (msg?.method === 'session/update') update(msg)
      else {
        match(msg, { id: requestId, result: { stopReason: 'cancelled' } })
        break
      }
    }
    check(seq > 0 && seq < 100, 'turn was not interrupted')
    prompt(requestId + 1)
    await take(1)
  }
  async function finish(pressure = false) {
    let extra = 0, ended = false
    while (!ended || (pressure && extra < extraSessions)) {
      const msg = await next()
      if (pressure && msg?.id >= 2 && msg.id <= extraSessions + 1) match(msg, setup(++extra + 1))
      else if (!ended && msg?.method === 'session/update') update(msg)
      else {
        check(!ended && seq === 100, 'missing chunks or repeated completion')
        match(msg, { id: requestId, result: { stopReason: 'end_turn' } })
        ended = true
      }
    }
    return text
  }
  async function close() {
    child.stdin.end()
    check(await next() === undefined, 'late response')
    const { code, signal } = await closed
    check(!fault && exited && code === 0 && !signal && child.stdout.closed && child.stderr.closed,
      'abnormal child shutdown')
  }
  function stop() {
    if (!exited && child.pid && !child.killed && child.exitCode === null && child.signalCode === null) {
      child.kill('SIGKILL')
    }
    // A paused async iterator can leave the pipe unread even after resume().
    child.stdin.destroy()
    child.stdout.destroy()
    child.stderr.destroy()
    queue.destroy()
  }
  function stalled() {
    check(!fault && !exited && !queue.destroyed, 'paused process failed')
    return queue.readableLength >= queue.readableHighWaterMark && queue.writableNeedDrain
  }
  const reaped = () => exited && child.killed && child.stdout.closed && child.stderr.closed
  return { pid: child.pid, handshake, prompt, take, restart, finish, close, stop, closed, stalled, reaped,
    pressure: () => send(Array.from({ length: extraSessions }, (_, i) => open(i + 2)).join('')) }
}

async function group(body) {
  const peers = []
  const stop = () => peers.forEach(p => p.stop())
  let expired = false
  const deadline = setTimeout(() => { expired = true; stop() }, 60000)
  try {
    for (let lane = 1; lane <= 5; lane++) peers.push(launch(lane))
    await Promise.all(peers.map(p => p.handshake()))
    check(new Set(peers.map(p => p.pid)).size === 5, 'five independent processes required')
    await body(peers)
  } finally {
    clearTimeout(deadline)
    stop()
    await Promise.all(peers.map(p => p.closed))
  }
  check(!expired, 'process deadline exceeded')
  return peers
}

async function start(peers, id) {
  peers.forEach(p => p.prompt(id))
  await Promise.all(peers.map(p => p.take(1)))
}

async function pauseFifth(peers) {
  await start(peers, 20_000)
  peers[4].pressure()
  while (!peers[4].stalled()) await sleep(10)
}

test('five restricted children keep identical wire IDs isolated when one reader stalls', async () => {
  await group(async peers => {
    await start(peers, 10_000)
    const control = await Promise.all(peers.map(p => p.finish()))
    check(new Set(control).size === 5, 'control transcripts must be distinct')

    await pauseFifth(peers)
    await peers[1].restart()
    await peers[3].take(15)
    await peers[3].restart()
    const others = peers.slice(0, 4)
    const observed = await Promise.all(others.map(p => p.finish()))
    await Promise.all(others.map(p => p.close()))
    check(peers[4].stalled(), 'fifth queue drained before peers exited')
    observed.push(await peers[4].finish(true))
    await peers[4].close()
    check(isDeepStrictEqual(observed, control), 'changed transcript')
  })
})

test('aborting with queued output reaps every child, including the paused reader', async () => {
  const peers = await group(pauseFifth)
  check(peers.every(p => p.reaped()), 'forced child cleanup failed')
})

test('fixture decoder rejects oversized, ambiguous and non-ASCII frames', () => {
  for (const bytes of [Buffer.alloc(lineLimit + 1, 97), Buffer.from('{"id":1,"id":2}'),
    Buffer.from([123,34,255,34,58,49,125]), Buffer.from('{')]) {
    let rejected = false
    try { parse(bytes) } catch { rejected = true }
    check(rejected, 'accepted invalid frame')
  }
})
