// Five independent ACP responders. Node 24, no shell, provider or real workspace.
import { spawn } from 'node:child_process'
import { createHash } from 'node:crypto'
import { readFileSync, realpathSync, statSync } from 'node:fs'
import { basename, isAbsolute } from 'node:path'
import { fileURLToPath } from 'node:url'
import { isDeepStrictEqual } from 'node:util'

const pinned = '4bc99961d21c0532bb6e4c45caa9aaab6ca9044d1c29590ecca4c42e0ba40cac'
const local = fileURLToPath(new URL('./acp-responder.mjs', import.meta.url))
function verify(script) {
  try {
    if (!isAbsolute(script)) throw Error()
    const file = realpathSync(script)
    if (basename(file) !== 'acp-responder.mjs' || file.includes('*')) throw Error()
    const stat = statSync(file)
    if (!stat.isFile() || stat.size > 16384) throw Error()
    const source = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(readFileSync(file))
    if (createHash('sha256').update(source.replaceAll('\r\n', '\n')).digest('hex') !== pinned) throw Error()
    return file
  } catch { throw Error('unverified-responder') }
}
const jsonrpc = '2.0', sessionId = 'grid-1'
const request = (id, method, params) => JSON.stringify({ jsonrpc, id, method, params }) + '\n'
const hello = request(1, 'initialize', { protocolVersion: 1, clientCapabilities: {} })
const open = request(2, 'session/new', { cwd: '/synthetic', mcpServers: [] })
const initOK = { jsonrpc, id: 1, result: { protocolVersion: 1, agentCapabilities: {}, authMethods: [],
  agentInfo: { name: 'grid-fixture', version: '1.0.0' } } }
const newOK = { jsonrpc, id: 2, result: { sessionId, models: {
  currentModelId: 'grid', availableModels: [{ modelId: 'grid', name: 'Grid fixture' }],
} } }
const endOK = { jsonrpc, id: 3, result: { stopReason: 'end_turn' } }
const prompt = lane => request(3, 'session/prompt', { sessionId, prompt: [{ type: 'text', text: 'BENCH-' + lane }] })

export async function runFive({ script = local, timeoutMs = 15000, signal, onReady, onEvent } = {}) {
  if (!Number.isSafeInteger(timeoutMs) || timeoutMs <= 0 || timeoutMs > 2147483647) throw Error('invalid-timeout')
  if (signal?.aborted) throw Error('aborted')
  const file = verify(script)
  const group = [], failure = Promise.withResolvers()
  let stopped = false, epoch
  function fail(code) {
    if (!stopped) {
      stopped = true
      failure.reject(Error(code))
    }
  }
  const abort = () => fail('aborted')
  signal?.addEventListener('abort', abort, { once: true })
  const deadline = setTimeout(() => fail('deadline'), timeoutMs)
  const until = performance.now() + timeoutMs
  function emit(lane, kind, row) {
    if (stopped) return
    if (performance.now() >= until) return fail('deadline')
    const atMs = performance.now() - epoch
    try {
      const observed = onEvent?.({ lane, kind, atMs, row })
      if (typeof observed?.then === 'function') {
        Promise.resolve(observed).catch(() => {})
        fail('event-observer')
      }
    } catch { fail('event-observer') }
    return atMs
  }
  function launch(lane) {
    const child = spawn(process.execPath, ['--permission', '--allow-fs-read=' + file, file], {
      shell: false, windowsHide: true, stdio: 'pipe',
      env: process.platform === 'win32' ? { SystemRoot: process.env.SystemRoot } : {},
    })
    const ready = Promise.withResolvers(), closed = Promise.withResolvers()
    const state = { lane, chunks: 0, bytes: 0 }
    group.push({ child, state, ready: ready.promise, closed: closed.promise })
    const decoder = new TextDecoder('utf-8', { fatal: true })
    let phase = 0, pending = '', total = 0
    function check(frame) {
      if (phase === 0 && isDeepStrictEqual(frame, initOK)) {
        phase = 1
        child.stdin.write(open)
      } else if (phase === 1 && isDeepStrictEqual(frame, newOK)) {
        phase = 2
        ready.resolve()
      } else if (phase === 2 && state.sentMs !== undefined && state.chunks < 100) {
        const row = state.chunks + 1
        const text = 'Grid ' + lane + ', row ' + row + ' has ' + (lane + row - 1) + ' tiles.\n'
        if (!isDeepStrictEqual(frame, { jsonrpc, method: 'session/update', params: { sessionId,
          update: { sessionUpdate: 'agent_message_chunk', content: { type: 'text', text } },
        } })) return fail('fragment')
        state.chunks++
        state.bytes += Buffer.byteLength(text)
        const at = emit(lane, 'chunk', row)
        if (row === 1) state.firstMs = at
      } else if (phase === 2 && state.chunks === 100 && isDeepStrictEqual(frame, endOK)) {
        phase = 3
        state.endMs = emit(lane, 'end', 100)
        child.stdin.end()
      } else fail('unexpected-frame')
    }
    for (const pipe of [child, child.stdin, child.stdout, child.stderr]) pipe.on('error', () => fail('transport'))
    child.stderr.on('data', () => fail('diagnostics'))
    child.stdout.on('data', chunk => {
      if (stopped) return
      if ((total += chunk.length) > 65536) return fail('output-budget')
      try {
        pending += decoder.decode(chunk, { stream: true })
        let i
        while (!stopped && (i = pending.indexOf('\n')) !== -1) {
          check(JSON.parse(pending.slice(0, i)))
          pending = pending.slice(i + 1)
        }
      } catch { fail('invalid-frame') }
    })
    child.once('close', (code, sig) => {
      try {
        if (code !== 0 || sig || phase !== 3 || pending || decoder.decode()) fail('early-close')
      } catch { fail('invalid-tail') }
      closed.resolve()
    })
    child.stdin.write(hello)
  }
  async function trial() {
    for (let lane = 1; lane <= 5; lane++) {
      if (stopped) return
      try { launch(lane) } catch { return fail('launch') }
    }
    await Promise.all(group.map(c => c.ready))
    if (stopped) return
    const pids = group.map(c => c.child.pid)
    if (new Set(pids).size !== 5 || !pids.every(pid => Number.isSafeInteger(pid) && pid > 0)) return fail('child-identity')
    try { await onReady?.({ pids }) }
    catch { return fail('ready-observer') }
    if (stopped) return
    if (performance.now() >= until) return fail('deadline')
    epoch = performance.now()
    for (const { child, state } of group) {
      if (stopped) return
      try { child.stdin.write(prompt(state.lane)) } catch { return fail('transport') }
      state.sentMs = emit(state.lane, 'sent', 0)
    }
    await Promise.all(group.map(c => c.closed))
    if (stopped) return
    if (performance.now() >= until) return fail('deadline')
    const lanes = group.map(c => c.state)
    const overlapMs = Math.min(...lanes.map(l => l.endMs)) - Math.max(...lanes.map(l => l.firstMs))
    if (overlapMs <= 0) return fail('no-overlap')
    return { lanes, durationMs: Math.max(...lanes.map(l => l.endMs)), overlapMs }
  }
  try {
    return await Promise.race([failure.promise, trial()])
  } finally {
    stopped = true
    clearTimeout(deadline)
    signal?.removeEventListener('abort', abort)
    for (const { child } of group) {
      if (child.exitCode === null && child.signalCode === null) {
        // A failure for one process must not prevent cleanup of the others.
        try { child.kill('SIGKILL') } catch { /* require close below */ }
      }
    }
    let timer
    try {
      await Promise.race([Promise.all(group.map(c => c.closed)),
        new Promise((_, reject) => { timer = setTimeout(() => reject(Error('cleanup-timeout')), 2500) })])
    } finally { clearTimeout(timer) }
  }
}
if (import.meta.main) {
  try {
    if (process.argv.length > 3) throw Error()
    console.log(JSON.stringify(await runFive({ script: process.argv[2] })))
  } catch { console.error('Five-process ACP trial failed.'); process.exitCode = 1 }
}
