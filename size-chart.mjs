// node save.mjs installers.svg size-chart
import { readInput } from './report.mjs'
import { pathToFileURL } from 'node:url'

function label(value) {
  if (typeof value !== 'string' || !value.trim() || /[\p{Cc}\p{Cs}\p{Bidi_Control}\uFFFE\uFFFF]/u.test(value))
    throw Error('Invalid installer label')
  return value.trim()
}

const xml = s => s.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;')

export function sizeChart({ metric, checkedAt, rows }) {
  if (metric !== 'Windows x64 installer bytes' || !Array.isArray(rows) || !rows.length)
    throw Error('Expected Windows x64 installer bytes')
  if (typeof checkedAt !== 'string' || new Date(checkedAt).toISOString() !== checkedAt)
    throw Error('Expected UTC timestamp')
  const items = rows.map(({ repo, tag, bytes }) => {
    if (!Number.isSafeInteger(bytes) || bytes <= 0) throw Error('Invalid installer bytes')
    const name = label(repo) + '  ' + label(tag)
    // At 18 px, 40 wide capitals fit in the 800 px plot. Wrap before XML escaping.
    const lines = [...name].length <= 40 ? [name] :
      [repo.trim(), tag.trim()].flatMap(part => part.match(/.{1,40}/gsu))
    return { name, lines, bytes, exact: bytes.toLocaleString('en-US') + ' bytes' }
  }).sort((a, b) => a.bytes - b.bytes)

  const max = items.at(-1).bytes
  const unit = max >= 1e6 ? 1e6 : 1
  const raw = max / unit / 5
  const magnitude = 10 ** Math.floor(Math.log10(raw))
  const step = Math.max(1, [1, 2, 5, 10].find(n => n * magnitude >= raw) * magnitude)
  const end = step * 5 * unit
  const height = 152 + items.reduce((sum, item) => sum + 82 + 24 * item.lines.length, 0)
  const title = 'Windows x64 installer downloads'
  const source = 'GitHub release assets, ' + checkedAt.slice(0, 10) + ' UTC'
  const svg = [
    `<svg xmlns="http://www.w3.org/2000/svg" lang="en" role="img" aria-labelledby="title" aria-describedby="description" viewBox="0 0 880 ${height}" width="880" height="${height}" font-family="Segoe UI, sans-serif" fill="#152C38">`,
    `<title id="title">${title}</title>`,
    `<desc id="description">${source}. ${items.map(i => xml(i.name) + ', ' + i.exact).join('. ')}.</desc>`,
    '<rect width="100%" height="100%" fill="white"/>',
    `<text x="40" y="44" font-size="26" font-weight="700">${title}</text>`,
    `<text x="40" y="72" font-size="16" fill="#435969">${source}</text>`,
    `<text x="840" y="72" text-anchor="end" font-size="16">${unit === 1 ? 'Bytes' : '1 MB = 1,000,000 bytes'}</text>`
  ]
  for (let tick = 0; tick <= 5; tick++) {
    const x = 40 + tick * 160
    const anchor = tick === 0 ? 'start' : tick === 5 ? 'end' : 'middle'
    svg.push(`<text x="${x}" y="108" text-anchor="${anchor}" font-size="14" fill="#435969">${tick * step}${unit === 1 ? '' : ' MB'}</text>`)
  }
  let y = 148
  for (const { lines, bytes, exact } of items) {
    for (const line of lines) {
      svg.push(`<text x="40" y="${y}" font-weight="600" font-size="18">${xml(line)}</text>`)
      y += 24
    }
    svg.push(`<text x="40" y="${y}" font-size="17">${exact}</text>`,
      `<rect x="40" y="${y + 13}" width="800" height="22" fill="#EDF2F5"/>`,
      `<rect x="40" y="${y + 13}" width="${800 * (bytes / end)}" height="22" fill="#006D70"/>`)
    y += 82
  }
  return svg.join('\n') + '\n</svg>\n'
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  try {
    const data = readInput(new URL('./downloads.json', import.meta.url))
    process.stdout.write(sizeChart(data))
  } catch {
    console.error('Expected a readable UTF-8 installer snapshot with valid measurements.')
    process.exitCode = 1
  }
}
