import { execFileSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import assert from 'node:assert/strict'
import test from 'node:test'
import { poster } from './poster.mjs'
import { readInput } from './report.mjs'

const data = readInput(new URL('./downloads.json', import.meta.url))
const widths = svg => Array.from(svg.matchAll(/<rect x="340" y="-19" width="([^"]+)" height="42" rx="3" fill="#d0ccff"/g), m => +m[1])

test('standalone share image uses local snapshot, exact counts and release labels', () => {
  const svg = execFileSync(process.execPath, [fileURLToPath(new URL('./poster.mjs', import.meta.url))],
    { windowsHide: true, encoding: 'utf8' })
  assert.equal(svg, poster(data))
  assert.match(svg, /width="1600" height="900" viewBox="0 0 1600 900"/)
  assert.match(svg, /<title id="title">Windows x64 installer download size/)
  assert.doesNotMatch(svg, /href=|<script|<image|url\([^#]/i)
  assert.match(svg, />1 MB = 1,000,000 bytes</)
  const sorted = data.rows.toSorted((a,b) => a.bytes - b.bytes)
  const bars = widths(svg)
  assert.equal(bars.length, sorted.length)
  for (const [i, row] of sorted.entries()) {
    assert.ok(svg.includes('>' + row.tag + '</text>'))
    assert.ok(svg.includes('>' + (row.bytes / 1e6).toFixed(2) + ' MB</text>'))
    assert.ok(svg.includes('>' + row.bytes.toLocaleString('en-US') + ' bytes</text>'))
    assert.ok(Math.abs(bars[i] / bars[0] - row.bytes / sorted[0].bytes) < 1e-10)
  }
})

test('axis starts at zero and adapts to changed byte counts and UTC date', () => {
  const rows = data.rows.map((r,i) => ({...r, bytes: [1e9, 5e6, 250e6][i]}))
  const svg = poster({...data, rows, checkedAt: '2025-01-02T00:01:00.000Z'})
  assert.match(svg, />0<\/text>/)
  assert.match(svg, />1000 MB<\/text>/)
  assert.match(svg, /Checked 2 Jan 2025 UTC/)
  assert.deepEqual(widths(svg), [4.3,215,860])
})

test('rejects mismatched releases and invalid measurements', () => {
  for (const change of [{tag:'<script>'}, {repo:'missing'}, {asset:'wrong'}, {release:'other'}, {bytes:0}, {bytes:NaN}])
    assert.throws(() => poster({...data, rows:[{...data.rows[0], ...change}, ...data.rows.slice(1)]}))
  assert.throws(() => poster({...data, metric:'installed bytes'}))
  assert.throws(() => poster({...data, rows:data.rows.slice(1)}))
})
