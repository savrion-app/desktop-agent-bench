import test from 'node:test'
import assert from 'node:assert/strict'
import { fixture, cli } from './fixtures.mjs'

function run(args) {
  let stdout = '', stderr = ''
  const status = cli(args, s => { stdout += s }, s => { stderr += s })
  return { status, stdout, stderr }
}

test('all sizes produce deterministic JSON and preserve smaller histories as prefixes', () => {
  let previous = []
  for (const n of [5, 100, 5000]) {
    const { status, stdout, stderr } = run([String(n)])
    assert.equal(status, 0)
    assert.equal(stderr, '')
    assert.equal(stdout, run([String(n)]).stdout)
    assert.equal(stdout.split('\n').length, 2)
    const { version, chats, code, streams } = JSON.parse(stdout)
    assert.equal(version, 1)
    assert.equal(chats.length, n)
    assert.deepEqual(chats.slice(0, previous.length), previous)
    assert.deepEqual(code, fixture(5).code)
    assert.deepEqual(streams, fixture(5).streams)
    previous = chats
    const ids = new Set()
    let last = -Infinity
    for (const [i, chat] of chats.entries()) {
      assert.equal(chat.id, 'chat-' + String(i + 1).padStart(4, '0'))
      assert.equal(chat.messages.length, 8)
      for (const [j, message] of chat.messages.entries()) {
        assert.ok(message.id.startsWith(chat.id + '-'))
        ids.add(message.id)
        assert.equal(message.role, j % 2 ? 'assistant' : 'user')
        assert.ok(message.text.trim())
        assert.ok(Date.parse(message.at) > last)
        last = Date.parse(message.at)
      }
    }
    assert.equal(ids.size, n * 8)
  }
})

test('code contains exactly 2000 nonempty LF-terminated lines', () => {
  const { language, text } = fixture(5).code
  assert.equal(language, 'javascript')
  const lines = text.split('\n')
  assert.equal(lines.pop(), '')
  assert.equal(lines.length, 2000)
  assert.ok(lines.every(line => line.trim() && !line.includes('\r')))
  assert.equal(lines[1996], 'export function scale500(value) {')
})

test('five chats receive simultaneous ordered deltas ending on the same tick', () => {
  const { chats, streams } = fixture(5)
  assert.equal(streams.length, 500)
  for (const [i, event] of streams.entries()) {
    const tick = Math.floor(i / 5)
    assert.equal(event.chatId, chats[i % 5].id)
    assert.equal(event.atMs, tick * 20)
    assert.equal(event.seq, tick + 1)
    assert.equal(event.done, tick === 99)
    assert.ok(event.delta.trim())
  }
})

test('invalid input emits usage only on stderr', () => {
  for (const args of [[], ['0'], ['05'], ['5.0'], ['1e2'], ['5001'], ['5', 'file'], ['--help']]) {
    const { status, stdout, stderr } = run(args)
    assert.equal(status, 1)
    assert.equal(stdout, '')
    assert.match(stderr, /^Usage:/)
  }
  for (const n of [null, '5', NaN, -1, 6, Infinity]) assert.throws(() => fixture(n), RangeError)
})
