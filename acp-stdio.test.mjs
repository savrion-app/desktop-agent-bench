// Dependency-free offline integration test for the sibling responder on Node 24.
import test from 'node:test'
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { Writable } from 'node:stream'
import { pipeline } from 'node:stream/promises'
import { fileURLToPath } from 'node:url'
import { isDeepStrictEqual } from 'node:util'

const script = fileURLToPath(new URL('./acp-responder.mjs', import.meta.url))
const jsonrpc = '2.0'
const request = (id, method, params) => JSON.stringify({ jsonrpc, id, method, params }) + '\n'
const check = (ok, detail) => { if (!ok) throw Error(detail) }
function match(actual, wanted, label) {
  check(isDeepStrictEqual(actual, { jsonrpc, ...wanted }), label)
}


function launch() {
  const child = spawn(process.execPath, ['--permission', '--allow-fs-read=' + script, script], {
    windowsHide: true, shell: false, stdio: 'pipe',
    env: process.platform === 'win32' ? { SystemRoot: process.env.SystemRoot } : {},
  })
  let diagnostics = false, expired = false, timer
  const stop = () => {
    if (child.exitCode === null && child.signalCode === null) child.kill('SIGKILL')
  }
  function arm(ms) {
    clearTimeout(timer)
    timer = setTimeout(() => { expired = true; stop() }, ms)
  }
  child.stderr.on('data', () => { diagnostics = true })
  child.stdin.on('error', () => { diagnostics = true })
  child.on('error', () => { diagnostics = true })
  const closed = new Promise(resolve => child.once('close', (exit, signal) => {
    clearTimeout(timer)
    resolve({ exit, signal, diagnostics, expired })
  }))
  arm(45000)
  return { child, arm, closed, async cleanup() { stop(); await closed } }
}

const initialize = request(0, 'initialize', { protocolVersion: 1, clientCapabilities: {} })

async function run({ slow = false, cancel = false } = {}) {
  const processRun = launch()
  const { child, closed } = processRun
  const turns = Array.from({ length: 5 }, (_, lane) => ({
    lane, sessionId: '', id: 11 + lane, count: 0, cancelling: false, done: false, text: '',
  }))
  const prompt = turn => request(turn.id, 'session/prompt', {
    sessionId: turn.sessionId, prompt: [{ type: 'text', text: 'BENCH-' + (turn.lane + 1) }],
  })
  let frames = 0, partial = 0, ended = 0, cancelled = 0, overlap = false
  function consume(msg) {
    frames++
    if (frames === 1) {
      return match(msg, { id: 0, result: { protocolVersion: 1, agentCapabilities: {}, authMethods: [],
        agentInfo: { name: 'grid-fixture', version: '1.0.0' } } }, 'handshake')
    }
    if (frames <= 6) {
      const turn = turns[frames - 2]
      turn.sessionId = 'grid-' + (turn.lane + 1)
      match(msg, { id: turn.lane + 1, result: { sessionId: turn.sessionId,
        models: { currentModelId: 'grid', availableModels: [{ modelId: 'grid', name: 'Grid fixture' }] },
      } }, 'session setup')
      if (frames === 6) child.stdin.write(turns.map(prompt).join(''))
      return
    }
    if (msg?.method === 'session/update') {
      const turn = turns.find(x => x.sessionId === msg.params?.sessionId)
      check(turn && !turn.done && turn.count < 100, 'unroutable or excess update')
      const row = ++turn.count
      const lane = turn.lane + 1
      const text = 'Grid ' + lane + ', row ' + row + ' has ' + (lane + row - 1) + ' tiles.\n'
      match(msg, { method: 'session/update', params: { sessionId: turn.sessionId, update: {
        sessionUpdate: 'agent_message_chunk', content: { type: 'text', text },
      } } }, 'fragment mismatch at lane ' + lane + ', row ' + row)
      turn.text += msg.params.update.content.text
      if (!overlap && turns.every(x => x.count > 0 && !x.done)) {
        overlap = true
        if (cancel) {
          let batch = ''
          for (const target of [turns[1], turns[4]]) {
            target.cancelling = true
            const stop = request(undefined, 'session/cancel', { sessionId: target.sessionId })
            batch += stop + stop
          }
          child.stdin.write(batch)
        }
      }
      return
    }
    const turn = turns.find(x => x.id === msg?.id)
    check(turn && !turn.done, 'unexpected or repeated completion')
    const stopReason = turn.cancelling ? 'cancelled' : 'end_turn'
    match(msg, { id: turn.id, result: { stopReason } }, 'wrong completion reason or request ID')
    if (turn.cancelling) {
      check(turn.count > 0 && turn.count < 100, 'cancel did not interrupt a partial stream')
      partial += turn.count
      cancelled++
      turn.id += 100
      turn.cancelling = false
      turn.count = 0
      turn.text = ''
      child.stdin.write(prompt(turn))
      return
    }
    check(turn.count === 100, 'premature end_turn')
    turn.done = true
    if (++ended === 5) child.stdin.end()
  }

  let pending = '', pauses = 0, drains = 0, buffered = 0
  const decoder = new TextDecoder('utf-8', { fatal: true })
  const sink = new Writable({
    highWaterMark: slow ? 1 : 65536,
    write(bytes, encoding, done) {
      try {
        pending += decoder.decode(bytes, { stream: true })
        for (let i; (i = pending.indexOf('\n')) !== -1;) {
          let msg
          try { msg = JSON.parse(pending.slice(0, i)) } catch { throw Error('non-JSON stdout') }
          pending = pending.slice(i + 1)
          consume(msg)
        }
      } catch (error) { done(error); return }
      if (!slow || frames <= 6) return done()
      // Hold the consumer's acknowledgment long enough to queue more fragments.
      setTimeout(() => {
        buffered = Math.max(buffered, child.stdout.readableLength)
        done()
      }, 60)
    },
  })
  sink.on('drain', () => { if (frames > 6) drains++ })
  child.stdout.on('pause', () => { if (sink.writableNeedDrain && frames > 6) pauses++ })
  try {
    child.stdin.write(initialize +
      turns.map(x => request(x.lane + 1, 'session/new', { cwd: '/synthetic', mcpServers: [] })).join(''))
    await pipeline(child.stdout, sink)
    const { exit, signal, diagnostics, expired } = await closed
    check(!expired, 'responder deadline reached')
    check(exit === 0 && !signal && !diagnostics, 'child failure or unexpected diagnostics')
    check(!pending && !decoder.decode(), 'trailing output')
    check(overlap && ended === 5 && cancelled === (cancel ? 2 : 0), 'missing concurrency or terminal reply')
    check(frames === 511 + cancelled + partial, 'unexpected frame count')
    if (slow) check(pauses && drains && buffered, 'consumer pressure was not observed')
    return turns.map(turn => turn.text)
  } finally {
    await processRun.cleanup()
  }
}

test('two independent launches deliver the same 500 fragments per launch', async () => {
  const first = await run()
  const second = await run()
  check(isDeepStrictEqual(first, second), 'per-session transcripts changed on replay')
})
test('repeated cancellation of two active turns leaves five complete streams after restart',
  () => run({ cancel: true }))
test('a slow reader pauses and drains without losing output', () => run({ slow: true }))

async function checkShutdown(deadline) {
  const { child, arm, closed, cleanup } = launch()
  try {
    child.stdin.write(initialize)
    // Keep stdin open after the first response bytes to exclude normal EOF exit.
    const [bytes] = await Promise.race([
      once(child.stdout, 'data'),
      closed.then(() => { throw Error('responder exited before initialization') }),
    ])
    check(bytes.length > 0 && child.exitCode === null && child.signalCode === null, 'startup failed')
    child.stdout.resume()
    if (deadline) arm(50)
    else await cleanup()
    const { exit, signal, expired, diagnostics } = await closed
    check(expired === deadline && child.killed && (signal || exit !== 0) && !diagnostics, 'child shutdown failed')
    check(child.stdout.readableEnded && child.stderr.readableEnded, 'output pipes did not close')
  } finally {
    await cleanup()
  }
}

test('deadline terminates a live idle child and waits for closed pipes', () => checkShutdown(true))
test('early cleanup stops a live child without waiting for the deadline', () => checkShutdown(false))
