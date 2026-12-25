// Offline watchdog regression. Only launch the reviewed sibling script.
import test from 'node:test'
import { spawn } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { setTimeout as sleep } from 'node:timers/promises'

const script = fileURLToPath(new URL('./acp-responder.mjs', import.meta.url))
const check = (ok, detail) => { if (!ok) throw Error(detail) }
const rpc = (id, method, params) => JSON.stringify({ jsonrpc: '2.0', id, method, params }) + '\n'
const hello = rpc(0, 'initialize', { protocolVersion: 1 })

// The same finite workload in each run. Setup replies fill the pipe before
// five streaming turns. No paths from the host are sent to the responder.
const sessions = 8192
const input = Array.from({ length: sessions }, (_, i) =>
  rpc(i + 1, 'session/new', { cwd: '/synthetic', mcpServers: [] })).join('') +
  Array.from({ length: 5 }, (_, i) => rpc(sessions + i + 1, 'session/prompt', {
    sessionId: 'grid-' + (i + 1), prompt: [{ type: 'text', text: 'BENCH-' + (i + 1) }],
  })).join('')

function parse(line) {
  try { return JSON.parse(line) } catch { throw Error('Invalid response encoding') }
}

function verifyControl(text) {
  const lines = text.split('\n')
  check(lines.pop() === '' && lines.length === sessions + 505, 'Wrong control frame count')
  const rows = [0, 0, 0, 0, 0], ended = new Set()
  for (const [i, line] of lines.entries()) {
    const msg = parse(line)
    check(msg?.jsonrpc === '2.0' && !msg.error, 'Unexpected control response')
    if (i < sessions) {
      check(msg.id === i + 1 && msg.result?.sessionId === 'grid-' + (i + 1), 'Wrong session')
    } else if (msg.method === 'session/update') {
      const session = msg.params?.sessionId
      check(/^grid-[1-5]$/.test(session), 'Invalid update session')
      const lane = Number(session.slice(5))
      const seq = ++rows[lane - 1]
      const text = 'Grid ' + lane + ', row ' + seq + ' has ' + (lane + seq - 1) + ' tiles.\n'
      const update = msg.params?.update
      check(!ended.has(lane) && update?.sessionUpdate === 'agent_message_chunk' &&
        update.content?.type === 'text' && update.content.text === text, 'Unexpected control chunk')
    } else {
      const lane = msg.id - sessions
      check(Number.isSafeInteger(msg.id) && rows[lane - 1] === 100 && !ended.has(lane) &&
        msg.result?.stopReason === 'end_turn', 'Unexpected control completion')
      ended.add(lane)
    }
  }
  check(ended.size === 5, 'Missing terminal reply')
}

async function exercise(deadlineMs = 0) {
  const stall = deadlineMs > 0
  const child = spawn(process.execPath, ['--permission', '--allow-fs-read=' + script, script], {
    windowsHide: true, shell: false, stdio: 'pipe',
    env: process.platform === 'win32' ? { SystemRoot: process.env.SystemRoot } : {},
  })
  let deadline, timedOut = false, fault = false, exited = false, forced = false
  let text = '', initialized = false
  function stop() {
    if (!exited && !forced && child.pid && child.exitCode === null && child.signalCode === null) {
      forced = child.kill('SIGKILL')
    }
  }
  // Track this exact process through exit and pipe closure. A numeric PID can
  // already belong to another process by the time the parent receives close.
  const closed = new Promise(resolve => child.once('close', (code, signal) => resolve({ code, signal })))
  child.once('exit', () => {
    exited = true
    child.stdout.resume()
  })
  child.on('error', () => { fault = true })
  child.stderr.on('data', () => { fault = true })
  child.stderr.on('error', () => { fault = true })
  child.stdout.on('error', () => { if (!timedOut) fault = true })
  child.stdin.on('error', () => { if (!timedOut) fault = true })
  const handshake = Promise.withResolvers()
  child.stdout.on('data', piece => {
    if (initialized && stall) return
    text += piece.toString('latin1') // All fixture output is ASCII.
    if (text.length > 4 * 1024 * 1024) { fault = true; stop(); return }
    if (!initialized && text.includes('\n')) {
      initialized = true
      if (stall && !exited) child.stdout.pause()
      handshake.resolve()
    }
  })
  const guard = setTimeout(() => { fault = true; stop() }, 45000 + deadlineMs)
  try {
    child.stdin.write(hello)
    await Promise.race([handshake.promise, closed])
    check(initialized && !exited && !fault, 'Responder did not initialize')
    const reply = parse(text)
    check(reply?.id === 0 && reply.result?.protocolVersion === 1, 'Handshake failed')
    text = ''
    child.stdin.end(input)
    if (stall) {
      const stream = child.stdout
      while (!exited && !fault && stream.readableLength < stream.readableHighWaterMark) await sleep(20)
      check(!exited && !fault && stream.isPaused() && stream.readableLength >= stream.readableHighWaterMark,
        'No stalled reader observed')
      deadline = setTimeout(() => { timedOut = true; stop() }, deadlineMs)
    }
    const { code, signal } = await closed
    check(!fault && exited && child.stdout.closed && child.stderr.closed, 'Child or pipe failure')
    if (stall) {
      check(timedOut && forced && child.killed && (signal || code !== 0), 'Watchdog failed to terminate child')
    } else {
      check(!forced && code === 0 && !signal && child.stdout.readableEnded, 'Control failed to exit normally')
      verifyControl(text)
    }
  } finally {
    clearTimeout(guard)
    clearTimeout(deadline)
    stop()
    child.stdout.resume()
    await closed
  }
}

test('normal control completes and a stalled reader deadline reaps its child', async () => {
  const before = performance.now()
  await exercise()
  // Include all control startup and validation time before adding slack.
  await exercise(Math.ceil(performance.now() - before) + 1000)
})
