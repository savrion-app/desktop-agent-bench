// Restricted ACP v1 subset. Node 24, stdio only. No shell, tools, file or network operations.
import { posix, win32 } from 'node:path'

const object = value => value !== null && typeof value === 'object' && !Array.isArray(value)
const validId = id => Number.isSafeInteger(id) ||
  (typeof id === 'string' && /^[a-zA-Z0-9._:-]{1,128}$/.test(id))
const markers = ['BENCH-1', 'BENCH-2', 'BENCH-3', 'BENCH-4', 'BENCH-5']
const model = { modelId: 'grid', name: 'Grid fixture' }
const accepts = (o, keys) => Object.keys(o).every(k =>
  k === '_meta' ? object(o[k]) : keys.includes(k))

function laneFor(text, runtime) {
  if (typeof text !== 'string') return 0
  // T3 v0.1.17 wraps the marker. Only a single unambiguous user_request counts.
  const wrapped = /^<t3_code_instructions>\n([\s\S]*)\n<\/t3_code_instructions>\n\n<user_request>\n(BENCH-[1-5])\n<\/user_request>$/.exec(text)
  if (wrapped && /<\/?(?:user_request|t3_code_instructions|runtime_info|app_context)\b|BENCH-/.test(wrapped[1])) return 0
  if (runtime !== undefined && (!wrapped || typeof runtime !== 'string' ||
      !/^<runtime_info>[^<>]+<\/runtime_info>$/.test(runtime) || runtime.includes('BENCH-'))) return 0
  return markers.indexOf(wrapped ? wrapped[2] : text) + 1
}

function decode(line) {
  const raw = new TextDecoder('utf-8', { fatal: true }).decode(line)
  const data = JSON.parse(raw)
  // As in report.mjs, detect duplicate names after decoding escapes.
  const objects = []
  for (const [token] of raw.matchAll(/"(?:[^"\\]|\\.)*"\s*:?|[{}]/g)) {
    if (token === '{') objects.push(new Set())
    else if (token === '}') objects.pop()
    else if (token.endsWith(':')) {
      const key = JSON.parse(token.slice(0, -1))
      const keys = objects.at(-1)
      if (keys.has(key)) throw new Error('Duplicate field')
      keys.add(key)
    }
  }
  return data
}

export function responder(send, schedule = setTimeout, unschedule = clearTimeout) {
  let ready = false
  const sessions = new Map()
  const pending = new Set()
  const out = fields => send({ jsonrpc: '2.0', ...fields })
  const ok = (id, result) => out({ id, result })
  const fail = (id, code, message) => out({ id, error: { code, message } })

  function finish(sessionId, stopReason) {
    const turn = sessions.get(sessionId)
    if (!turn) return
    unschedule(turn.timer)
    pending.delete(turn.id)
    sessions.set(sessionId, null)
    ok(turn.id, { stopReason })
  }

  function start(id, sessionId, lane) {
    const turn = { id, timer: null }
    sessions.set(sessionId, turn)
    pending.add(id)
    let row = 0
    function next() {
      if (sessions.get(sessionId) !== turn) return
      row++
      const text = `Grid ${lane}, row ${row} has ${lane + row - 1} tiles.\n`
      out({ method: 'session/update', params: { sessionId, update: {
        sessionUpdate: 'agent_message_chunk', content: { type: 'text', text },
      } } })
      if (row === 100) finish(sessionId, 'end_turn')
      else turn.timer = schedule(next, 20)
    }
    turn.timer = schedule(next, 0)
  }

  return function receive(line) {
    let msg
    try { msg = decode(line) }
    catch { return fail(null, -32700, 'Parse error') }
    const invalid = () => fail(null, -32600, 'Invalid request')
    if (!object(msg) || msg.jsonrpc !== '2.0' || typeof msg.method !== 'string' ||
        !msg.method || !accepts(msg, ['jsonrpc','id','method','params'])) return invalid()
    const { id, method, params: p } = msg
    if (!('id' in msg)) {
      if (method === 'session/cancel' && object(p) && accepts(p, ['sessionId']) && typeof p.sessionId === 'string') {
        finish(p.sessionId, 'cancelled')
      }
      return
    }
    if (!validId(id) || pending.has(id)) return invalid()
    const bad = () => fail(id, -32602, 'Invalid params')
    // ACP clients can interpret -32000 as an authentication challenge.
    const state = () => fail(id, -32099, 'Invalid session state')
    if (!object(p)) return bad()
    if (method === 'initialize') {
      if (ready) return state()
      if (!Number.isSafeInteger(p.protocolVersion) || p.protocolVersion < 1 ||
          ('clientCapabilities' in p && !object(p.clientCapabilities))) return bad()
      ready = true
      return ok(id, { protocolVersion: 1, agentCapabilities: {}, authMethods: [],
        agentInfo: { name: 'grid-fixture', version: '1.0.0' } })
    }
    if (!ready) return state()
    if (method === 'session/new') {
      if (!accepts(p, ['cwd','mcpServers']) || typeof p.cwd !== 'string' || p.cwd.includes('\0') ||
          !(posix.isAbsolute(p.cwd) || win32.isAbsolute(p.cwd)) ||
          !Array.isArray(p.mcpServers) || p.mcpServers.length) return bad()
      const sessionId = 'grid-' + (sessions.size + 1)
      sessions.set(sessionId, null)
      return ok(id, { sessionId, models: { currentModelId: model.modelId, availableModels: [model] } })
    }
    if (method !== 'session/prompt' && method !== 'session/set_model') {
      return fail(id, -32601, 'Method not found')
    }
    const { sessionId, prompt } = p
    if (!sessions.has(sessionId) || sessions.get(sessionId)) return state()
    if (method === 'session/set_model') {
      return accepts(p, ['sessionId','modelId']) && p.modelId === model.modelId ? ok(id, {}) : bad()
    }
    if (!accepts(p, ['sessionId','prompt']) || !Array.isArray(prompt) ||
        ![1,2].includes(prompt.length) || !prompt.every(block => block?.type === 'text' &&
          typeof block.text === 'string' && accepts(block, ['type','text']))) return bad()
    const lane = laneFor(prompt[0].text, prompt[1]?.text)
    if (!lane) return bad()
    start(id, sessionId, lane)
  }
}

// One operation at a time, including timer callbacks. A turn produces at most
// one chunk and its terminal reply per operation. Don't buffer a stalled stream.
export async function serve(input, output) {
  const stream = typeof output !== 'function'
  const timers = new Set(), lines = []
  const done = Promise.withResolvers()
  let tail = Promise.resolve(), stopped = false, eof = false, active = 0
  let draining
  function fail(error) {
    if (stopped) return
    stopped = true
    done.reject(error)
  }
  const closed = () => fail(new Error('ACP output closed'))
  function write(line) {
    if (!stream) return Promise.resolve(output(line)).then(ok => {
      if (ok === false) throw new Error('Pass a writable stream to wait for drain')
    })
    if (!output.writable) throw new Error('ACP output unavailable')
    // write(false) has accepted the line. Never send it twice. Even a
    // successful last write must finish before detaching the error listener.
    const sent = Promise.withResolvers()
    // Node reports a failed write to its callback before emitting 'error'.
    // Let that event reach the installed listener before detaching it.
    const complete = error => error ? setImmediate(sent.reject, error) : sent.resolve()
    if (output.write(line, complete)) return sent.promise
    const ready = new Promise(resolve => output.once('drain', draining = resolve))
    return Promise.all([sent.promise, ready])
  }
  function check() {
    if (eof && !active && !timers.size) done.resolve()
  }
  function submit(action) {
    active++
    tail = tail.then(async () => {
      if (stopped) return
      action()
      for (const line of lines) {
        if (stopped) return
        await write(line)
      }
      lines.length = 0
      active--
      check()
    }).catch(fail)
    return tail
  }
  function schedule(fn, delay) {
    const timer = setTimeout(() => submit(() => {
      if (timers.delete(timer)) fn()
    }), delay)
    timers.add(timer)
    return timer
  }
  function cancel(timer) {
    timers.delete(timer)
    clearTimeout(timer)
  }
  const receive = responder(msg => lines.push(JSON.stringify(msg) + '\n'), schedule, cancel)
  async function read() {
    const frame = Buffer.alloc(65536)
    let length = 0
    for await (const chunk of input) {
      if (stopped) return
      for (const byte of chunk) {
        if (byte === 10) {
          await submit(() => receive(length > frame.length ? Buffer.alloc(0) : frame.subarray(0, length)))
          if (stopped) return
          length = 0
        } else if (length <= frame.length) frame[length++] = byte
      }
    }
    if (length) await submit(() => receive(Buffer.alloc(0)))
    eof = true
    check()
  }
  try {
    if (stream) {
      output.once('error', fail)
      output.once('close', closed)
      output.once('finish', closed)
      if (!output.writable) throw new Error('ACP output unavailable')
    }
    input.once?.('error', fail)
    read().catch(fail)
    await done.promise
  } catch (error) {
    // Both ends belong to this connection. Stop a pending write before
    // releasing listeners if stdin failed first.
    if (stream) output.destroy()
    throw error
  } finally {
    stopped = true
    for (const timer of timers) cancel(timer)
    input.off?.('error', fail)
    if (stream) {
      output.off('error', fail)
      output.off('close', closed)
      output.off('finish', closed)
      if (draining) output.off('drain', draining)
    }
    if (!eof) input.destroy?.()
  }
}

if (import.meta.main) {
  try { await serve(process.stdin, process.stdout) }
  catch { process.exitCode = 1 }
}
