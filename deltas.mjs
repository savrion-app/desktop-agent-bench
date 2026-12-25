import { pathToFileURL } from 'node:url'
import { readInput, report } from './report.mjs'

function xml(s) {
  if (/[\p{Cc}\p{Cs}\p{Bidi_Control}\uFFFE\uFFFF]/u.test(s)) throw Error('Invalid SVG label')
  return s.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;')
}

// Suppress floating-point tails without collapsing distinct endpoints or tiny deltas.
function formatter(rows) {
  const values = new Set(rows.flatMap(r => [r.medianDelta, ...r.ci95]))
  for (let digits = 6; digits <= 17; digits++) {
    const round = v => Number(v.toPrecision(digits))
    const labels = new Set(Array.from(values, round))
    if (labels.size === values.size && !labels.has(Infinity) && !labels.has(-Infinity))
      return v => (v > 0 ? '+' : '') + round(v)
  }
  return v => (v > 0 ? '+' : '') + v
}

export function deltas(input) {
  const result = report(input)
  if (!result.eligible) return null
  const rows = result.comparisons
  const signed = formatter(rows)
  const extent = rows.reduce((m, r) => Math.max(m, Math.abs(r.medianDelta),
    Math.abs(r.ci95[0]), Math.abs(r.ci95[1])), 0) || 1
  const x = v => 500 + 440 * (v / extent)
  const body = [], description = []
  let y = 44
  function line(text, size = 16, weight = 400) {
    description.push(text)
    // Keep user text on its own lines, clear of the data and other labels.
    for (const part of text.match(/.{1,48}/gsu)) {
      body.push(`<text x="60" y="${y}" font-size="${size}" font-weight="${weight}" xml:space="preserve">${xml(part)}</text>`)
      y += size + 8
    }
  }
  line(result.workload, 18, 600)
  line('Condition: ' + result.condition)
  line(result.rounds + ' paired rounds per comparison')
  y += 12
  body.push(`<text x="60" y="${y}">Dot = median paired difference. Line = 95% bootstrap interval. Negative means less time for the first app.</text>`)
  description.push('Each row gives the median paired difference and 95% bootstrap interval in milliseconds. Negative means less time for the first app')
  y += 36
  for (const [v, anchor] of [[-extent,'start'], [0,'middle'], [extent,'end']])
    body.push(`<text x="${x(v)}" y="${y}" text-anchor="${anchor}">${signed(v)} ms</text>`)
  for (const { app, baseline, medianDelta, ci95: [lo, hi], directionConflict } of rows) {
    y += 35
    line(app + ' minus ' + baseline, 17, 600)
    const values = `${signed(medianDelta)} ms   [${signed(lo)}, ${signed(hi)}] ms`
    body.push(`<text x="60" y="${y}" xml:space="preserve">${values}</text>`)
    description.push(values)
    y += 24
    if (directionConflict) line('Direction differs across summaries', 15)
    y += 3
    body.push(
      `<path d="M60 ${y}H940" stroke="#BBCAD2"/>`,
      `<path d="M500 ${y-15}v30" stroke="#455961" stroke-width="2"/>`,
      `<line x1="${x(lo)}" x2="${x(hi)}" y1="${y}" y2="${y}" stroke="#006D70" stroke-width="5"/>`,
      `<circle cx="${x(medianDelta)}" cy="${y}" r="7" fill="#003F4B" stroke="white" stroke-width="1.5"/>`
    )
    y += 15
  }
  const height = y + 32
  return `<svg xmlns="http://www.w3.org/2000/svg" lang="en" role="img" aria-labelledby="heading" aria-describedby="details" viewBox="0 0 1000 ${height}" width="1000" height="${height}" font-family="Segoe UI, sans-serif" font-size="16" fill="#152C38">
<title id="heading">Paired time differences in milliseconds</title>
<desc id="details">${xml(description.join('. '))}</desc>
<rect width="100%" height="100%" fill="white"/>
${body.join('\n')}
</svg>\n`
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  try {
    if (process.argv.length !== 3) throw Error()
    const file = process.argv[2]
    const svg = deltas(readInput(file))
    if (svg) process.stdout.write(svg)
    else {
      console.error('Ineligible measurements. See report.mjs for reasons.')
      process.exitCode = 2
    }
  } catch {
    console.error('Expected valid timing input. Usage: node deltas.mjs FILE.json (or - for stdin)')
    process.exitCode = 1
  }
}
