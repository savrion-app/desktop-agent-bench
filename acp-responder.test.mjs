import test from 'node:test'
import assert from 'node:assert/strict'
import { responder, serve } from './acp-responder.mjs'
import { fixture } from './fixtures.mjs'

const rpc = (id, method, params) => ({ jsonrpc: '2.0', id, method, params })
const init = rpc(0, 'initialize', { protocolVersion: 2, clientCapabilities: {} })
const open = rpc('new', 'session/new', { cwd: 'C:\\Synthetic', mcpServers: [] })
const prompt = n => rpc(n, 'session/prompt', {
  sessionId: 'grid-' + n, prompt: [{ type: 'text', text: 'BENCH-' + n }],
})
const cancel = n => rpc(undefined, 'session/cancel', { sessionId: 'grid-' + n })

function harness(count) {
  const events = [], jobs = new Map()
  let now = 0, index = 0
  const receive = responder(e => events.push({ now, e }), (fn, delay) => {
    jobs.set(++index, { fn, due: now + delay })
    return index
  }, key => jobs.delete(key))
  const send = msg => receive(Buffer.from(JSON.stringify(msg)))
  function tick() {
    const [key, { due, fn }] = [...jobs].sort((a,b) => a[1].due - b[1].due)[0]
    jobs.delete(key)
    now = due
    fn()
  }
  if (count) {
    send(init)
    const hello = events.shift().e
    assert.equal(hello.id, 0)
    assert.equal(hello.result.protocolVersion, 1)
    assert.deepEqual(hello.result.authMethods, [])
    for (let n = 1; n <= count; n++) {
      send(open)
      assert.equal(events.shift().e.result.sessionId, 'grid-' + n)
    }
  }
  return { send, tick, events, jobs }
}

test('five sessions match all 500 scheduled fragments and final response order', () => {
  const { send, tick, events, jobs } = harness(5)
  for (let n = 1; n <= 5; n++) send(prompt(n))
  for (const { chatId, atMs, delta, done } of fixture(5).streams) {
    tick()
    const n = Number(chatId.slice(-1))
    assert.deepEqual(events.shift(), { now: atMs, e: {
      jsonrpc: '2.0', method: 'session/update', params: {
        sessionId: 'grid-' + n,
        update: { sessionUpdate: 'agent_message_chunk', content: { type: 'text', text: delta } },
      },
    } })
    if (done) assert.deepEqual(events.shift().e, { jsonrpc: '2.0', id: n, result: { stopReason: 'end_turn' } })
  }
  assert.equal(events.length + jobs.size, 0)
})

test('cancel is scoped, final once, and permits a fresh turn', () => {
  const { send, tick, events, jobs } = harness(5)
  for (let n = 1; n <= 5; n++) send(prompt(n))
  tick()
  send(cancel(1))
  send(cancel(1))
  while (jobs.size) tick()
  assert.equal(events.length, 406)
  assert.deepEqual(events[1].e, { jsonrpc: '2.0', id: 1, result: { stopReason: 'cancelled' } })
  for (let n = 2; n <= 5; n++) {
    assert.equal(events.filter(x => x.e.params?.sessionId === 'grid-' + n).length, 100)
    assert.equal(events.find(x => x.e.id === n).e.result.stopReason, 'end_turn')
  }
  send(prompt(1))
  send(cancel(1))
  assert.equal(jobs.size, 0)
  assert.equal(events.length, 407)
  assert.equal(events.at(-1).e.result.stopReason, 'cancelled')
})

test('bad envelopes, unsupported features and nonfixture input fail closed', () => {
  const { send, events, jobs } = harness(0)
  function rejects(msg, code) {
    send(msg)
    const result = events.shift().e
    assert.equal(result.error.code, code)
    assert.doesNotMatch(JSON.stringify(result), /PRIVATE/)
  }
  rejects(open, -32099)
  rejects([], -32600)
  rejects({ ...init, jsonrpc: '1.0' }, -32600)
  rejects({ ...init, id: { text: 'PRIVATE' } }, -32600)
  rejects(rpc(1, 'initialize', { protocolVersion: '1' }), -32602)
  send({ ...init, params: { protocolVersion: 1 } })
  assert.equal(events.shift().e.result.protocolVersion, 1)
  rejects(init, -32099)
  rejects(rpc(1, 'session/new', { cwd: '.', mcpServers: [] }), -32602)
  rejects(rpc(1, 'session/new', { cwd: '/', mcpServers: [{ name: 'PRIVATE' }] }), -32602)
  send(open)
  assert.equal(events.shift().e.result.sessionId, 'grid-1')
  rejects(prompt(2), -32099)
  for (const method of ['session/cancel','session/set_mode','authenticate','PRIVATE']) {
    rejects(rpc(1, method, { sessionId: 'grid-1' }), -32601)
  }
  rejects(rpc(1, 'session/set_model', { sessionId: 'grid-1', modelId: 'PRIVATE' }), -32602)
  for (const blocks of [null, [], [{ type: 'resource_link' }], [{ type: 'text', text: 'PRIVATE' }],
      [...prompt(1).params.prompt, { type: 'text', text: 'PRIVATE' }]]) {
    rejects(rpc(1, 'session/prompt', { sessionId: 'grid-1', prompt: blocks }), -32602)
  }
  send({ ...prompt(1), id: undefined })
  assert.equal(events.length + jobs.size, 0)
  send(prompt(1))
  rejects(prompt(1), -32600)
  rejects({ ...prompt(1), id: 2 }, -32099)
  send(cancel(1))
  assert.equal(events.shift().e.result.stopReason, 'cancelled')
  assert.equal(events.length + jobs.size, 0)
})

test('one wrapped T3 marker selects output, additional text and directives fail closed', () => {
  const { send, tick, events, jobs } = harness(1)
  const block = text => ({ type: 'text', text })
  const runtime = block('<runtime_info>Synthetic</runtime_info>')
  const wrapped = '<t3_code_instructions>\nPRIVATE\n</t3_code_instructions>\n\n<user_request>\nBENCH-3\n</user_request>'
  for (const extra of [
    { prompt: [block(wrapped + 'PRIVATE')] },
    { prompt: [block('BENCH-2'), runtime] },
    { prompt: [block(wrapped), block('PRIVATE')] },
    { prompt: [block(wrapped), block(runtime.text + '\nPRIVATE')] },
    { prompt: [block('PRIVATE'), block(wrapped), runtime] },
    { prompt: [block(wrapped.replace('PRIVATE', 'BENCH-4'))] },
    { prompt: [block(wrapped.replace('PRIVATE', '<app_context>PRIVATE</app_context>'))] },
    { prompt: [block(wrapped), block('<runtime_info>BENCH-2</runtime_info>')] },
    { prompt: [block(wrapped.replace('PRIVATE', '<user_request>BENCH-2</user_request>'))] },
    { prompt: [{ ...block('BENCH-2'), tool: 'PRIVATE' }] },
    { modeId: 'PRIVATE' }, { mcpServers: [] }, { permissionMode: 'PRIVATE' },
  ]) {
    send(rpc('test', 'session/prompt', { ...prompt(1).params, ...extra }))
    assert.equal(events.shift().e.error.code, -32602)
  }
  assert.equal(jobs.size, 0)
  send(rpc('test', 'session/prompt', { sessionId: 'grid-1', prompt: [block(wrapped)] }))
  tick()
  assert.equal(events.shift().e.params.update.content.text, 'Grid 3, row 1 has 3 tiles.\n')
  send(cancel(1))
  assert.equal(events.shift().e.id, 'test')
  send(rpc('two', 'session/prompt', { sessionId: 'grid-1', prompt: [block(wrapped), runtime] }))
  tick()
  assert.equal(events.shift().e.params.update.content.text, 'Grid 3, row 1 has 3 tiles.\n')
  send(cancel(1))
  assert.equal(events.shift().e.id, 'two')
})

test('stdio handles split frames, repeated keys, invalid UTF-8, oversize, CRLF and incomplete EOF', async () => {
  const lines = []
  const data = Buffer.from([init, open, prompt(1), cancel(1)].map(m => JSON.stringify(m)).join('\r\n') + '\r\n')
  const ambiguous = JSON.stringify(prompt(1)).replace('"text":"BENCH-1"', '"te\\u0078t":"PRIVATE","text":"BENCH-1"')
  await serve([Buffer.from('{\n'), Buffer.from([255,10]), Buffer.alloc(65537, 97), Buffer.from('\n'),
    Buffer.from(ambiguous + '\n'),
    data.subarray(0,17), data.subarray(17), Buffer.from(JSON.stringify(prompt(1)))],
    line => lines.push(JSON.parse(line)))
  assert.deepEqual(lines.map(m => m.error?.code ?? m.result.stopReason ?? m.id),
    [-32700,-32700,-32700,-32700,0,'new','cancelled',-32700])
})
