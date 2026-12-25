// Offline ACP wire demonstration. Inputs are fixed, including paths and IDs.
import { spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { isDeepStrictEqual } from 'node:util'
import { fixture } from './fixtures.mjs'

const script = fileURLToPath(new URL('./acp-responder.mjs', import.meta.url))
const sessionId = 'grid-1'
const marker = { type: 'text', text: 'BENCH-1' }
const frames = [
  ['initialize', { protocolVersion: 1, clientCapabilities: {} }],
  ['session/new', { cwd: '/synthetic', mcpServers: [] }],
  ['session/prompt', { sessionId, prompt: [{ type: 'text', text: 'EXTRA' }, marker] }],
  ['session/prompt', { sessionId, prompt: [marker] }],
]
const input = frames.map(([method, params], id) =>
  JSON.stringify({ jsonrpc: '2.0', id, method, params }) + '\n').join('')

const child = spawnSync(process.execPath, ['--permission', '--allow-fs-read=' + script, script], {
  env: process.platform === 'win32' ? { SystemRoot: process.env.SystemRoot } : {},
  windowsHide: true, shell: false, input, timeout: 15000, maxBuffer: 128 * 1024,
})
function requireMatch(ok) {
  if (!ok) throw Error('Synthetic ACP check failed. No raw child output displayed.')
}
requireMatch(!child.error && child.status === 0 && child.stderr.length === 0)
const lines = new TextDecoder('utf-8', { fatal: true }).decode(child.stdout).split('\n')
requireMatch(lines.pop() === '' && lines.length === 104)
function expect(fields) {
  let message
  try { message = JSON.parse(lines.shift()) } catch { requireMatch(false) }
  requireMatch(isDeepStrictEqual(message, { jsonrpc: '2.0', ...fields }))
}
expect({ id: 0, result: { protocolVersion: 1, agentCapabilities: {}, authMethods: [],
  agentInfo: { name: 'grid-fixture', version: '1.0.0' } } })
expect({ id: 1, result: { sessionId, models: { currentModelId: 'grid',
  availableModels: [{ modelId: 'grid', name: 'Grid fixture' }] } } })
expect({ id: 2, error: { code: -32602, message: 'Invalid params' } })
for (const { delta } of fixture(5).streams.filter(e => e.chatId === 'chat-0001')) {
  expect({ method: 'session/update', params: { sessionId, update: {
    sessionUpdate: 'agent_message_chunk', content: { type: 'text', text: delta },
  } } })
}
expect({ id: 3, result: { stopReason: 'end_turn' } })
requireMatch(lines.length === 0)
console.log('Synthetic ACP passed. Extra context rejected. 100 ordered chunks, then end_turn.')
