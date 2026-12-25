// Node 24, no dependencies. Run node fixtures.mjs 5, 100 or 5000 (one count).
// stdout is one UTF-8 JSON document. The caller chooses whether to save it.
// Importers map this neutral schema to their own chat, code and streaming APIs.
import { pathToFileURL } from 'node:url'

const sizes = [5, 100, 5000]
const id = n => 'chat-' + String(n).padStart(4, '0')
const epoch = Date.UTC(2025, 0, 1)

function chat(index) {
  const key = id(index)
  const start = epoch + (index - 1) * 60000
  const messages = Array.from({ length: 8 }, (_, j) => {
    const turn = Math.floor(j / 2) + 1
    const prompt = j % 2 === 0
    const text = prompt
      ? `Check sample ${turn} in batch ${index}. How many tiles fit across the test grid?`
      : `The test grid fits ${index + turn} tiles across. Each tile is ${turn} units wide.`
    return {
      id: key + '-message-' + (j + 1),
      role: prompt ? 'user' : 'assistant',
      at: new Date(start + j * 1000).toISOString(),
      text,
    }
  })
  return { id: key, title: 'Grid study ' + index, messages }
}

function codeSample() {
  const lines = Array.from({ length: 500 }, (_, i) => [
    `export function scale${i + 1}(value) {`,
    `  const factor = ${i + 1}`,
    '  return value * factor',
    '}',
  ]).flat()
  return { language: 'javascript', text: lines.join('\n') + '\n' }
}

// Equal atMs means simultaneous delivery. Preserve array order for ties.
// Append each delta to the corresponding chat, including the final delta.
function streamSchedule() {
  return Array.from({ length: 100 }, (_, tick) =>
    Array.from({ length: 5 }, (_, lane) => ({
      chatId: id(lane + 1),
      seq: tick + 1,
      atMs: tick * 20,
      delta: `Grid ${lane + 1}, row ${tick + 1} has ${lane + tick + 1} tiles.\n`,
      done: tick === 99,
    }))
  ).flat()
}

export function fixture(count) {
  if (!sizes.includes(count)) throw new RangeError('Choose 5, 100 or 5000 chats.')
  return {
    version: 1,
    chats: Array.from({ length: count }, (_, i) => chat(i + 1)),
    code: codeSample(),
    streams: streamSchedule(),
  }
}

export function cli(args, out, err) {
  if (args.length !== 1 || !sizes.some(n => String(n) === args[0])) {
    err('Usage: node fixtures.mjs <5|100|5000>\n')
    return 1
  }
  out(JSON.stringify(fixture(Number(args[0]))) + '\n')
  return 0
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  process.exitCode = cli(process.argv.slice(2), s => process.stdout.write(s), s => process.stderr.write(s))
}
