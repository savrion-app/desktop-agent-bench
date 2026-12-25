import { mkdtempSync, rmdirSync, unlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { plan } from './order.mjs'
import { deltas } from './deltas.mjs'

function sample(series, apps = ['A', 'B']) {
  const rounds = series[0].length, seed = 'fixture', condition = 'warm'
  const runs = plan(rounds, seed, apps).flatMap((order, i) => order.map(app =>
    ({ app, round: i + 1, condition, ms: series[apps.indexOf(app)][i] })))
  return { workload: 'Example', condition, comparable: true, apps, rounds, seed, runs }
}

test('all ties stay at zero, with independent rows for coincident intervals', () => {
  const times = Array(6).fill(10)
  const svg = deltas(sample([times,times,times], ['A','B','C']))
  const points = [...svg.matchAll(/<circle cx="500" cy="(\d+)"/g)]
  assert.equal(new Set(points.map(m => m[1])).size, 3)
  assert.equal(svg.match(/<line x1="500" x2="500"/g).length, 3)
  assert.doesNotMatch(svg, /NaN|Infinity|winner|ranking/i)
})

test('interval crosses zero and tiny signed values keep their units', () => {
  const svg = deltas(sample([[1,0],[0,1]]))
  assert.match(svg, /<line x1="60" x2="940"/)
  assert.match(svg, /<circle cx="500"/)
  for (const sign of [-1,1]) {
    const times = [[0,0],[1e-10,1e-10]]
    const plot = deltas(sample(sign === 1 ? times : times.reverse()))
    assert.ok(plot.includes(sign === 1 ? '+1e-10 ms' : '-1e-10 ms'))
    assert.ok(plot.includes('<circle cx="' + (500 + sign * 440) + '"'))
  }
})

test('small asymmetric intervals preserve both signs and suppress subtraction noise', () => {
  for (const offset of [0, 1]) {
    const svg = deltas(sample([[offset + 0.0002, offset], [offset, offset + 0.0001]]))
    const text = '-0.00005 ms   [-0.0002, +0.0001] ms'
    assert.equal(svg.split(text).length, 3, 'visible and accessible values')
    assert.match(svg, /<line x1="60" x2="720"/)
    assert.match(svg, /<circle cx="390"/)
  }
  const narrow = deltas(sample([[0,0],[0.00010000001,0.00010000002]]))
  assert.ok(narrow.includes('[+0.00010000001, +0.00010000002] ms'))
})

test('conflicting summaries retain paired observations and disclose disagreement', () => {
  const svg = deltas(sample([[1,2,100,101],[0,1,99,200]]))
  // Change which large value is paired to produce opposing directions.
  const conflict = deltas(sample([[10,20,30,40],[9,19,100,39]]))
  assert.match(svg, /B minus A/)
  assert.match(conflict, /Direction differs across summaries/)
})

test('long and hostile labels do not inject elements or displace data', () => {
  const data = sample([[1,1],[2,2]], ['A & B', '</text><script>' + 'X'.repeat(150)])
  data.workload = '<image/>'
  const svg = deltas(data)
  assert.doesNotMatch(svg, /<script|<image/)
  assert.ok(svg.includes('&lt;image/&gt;'))
  assert.match(svg, /&lt;script&gt;/)
  assert.match(svg, /A &amp; B/)
  assert.match(svg, /role="img".*aria-describedby="details"/)
  assert.ok(+svg.match(/cy="(\d+)"/)[1] > +deltas(sample([[1,1],[2,2]])).match(/cy="(\d+)"/)[1])
  assert.throws(() => deltas({ ...data, workload: '\ud800' }))
})

test('CLI emits only eligible charts, never partial SVG on errors', () => {
  const data = sample([[2,2],[1,1]])
  const run = input => spawnSync(process.execPath, [fileURLToPath(new URL('./deltas.mjs',import.meta.url)), '-'],
    { windowsHide: true, input, encoding: 'utf8' })
  const ok = run(JSON.stringify(data))
  assert.equal(ok.status, 0)
  assert.equal(ok.stdout, deltas(data))
  const invalid = run('{"apps":[],"apps":[]}')
  assert.equal(invalid.status, 1)
  assert.equal(invalid.stdout, '')
  data.comparable = false
  const rejected = run(JSON.stringify(data))
  assert.equal(rejected.status, 2)
  assert.equal(rejected.stdout, '')
  data.comparable = true
  data.runs.pop()
  assert.equal(deltas(data), null)
})

test('CLI validates UTF-8 bytes in both files and stdin before parsing',()=>{
  const data=sample([[1,2],[2,3]])
  data.workload='caf\u00e9'
  const valid=Buffer.from('\uFEFF'+JSON.stringify(data))
  const corrupt=Buffer.from(valid)
  const offset=corrupt.indexOf(0xc3)
  assert.ok(offset>0)
  corrupt[offset]=0xff
  const script=fileURLToPath(new URL('./deltas.mjs',import.meta.url))
  const dir=mkdtempSync(join(tmpdir(),'deltas-test-'))
  const path=join(dir,'PRIVATE input.json')
  try {
    for(const input of [valid,corrupt]) {
      writeFileSync(path,input)
      for(const source of ['-',path]) {
        const run=spawnSync(process.execPath,[script,source],{
          input:source==='-'?input:undefined,encoding:'utf8',windowsHide:true,
        })
        if(input===valid) {
          assert.equal(run.status,0,run.stderr)
          assert.ok(run.stdout.includes('caf\u00e9'))
        } else {
          assert.equal(run.status,1)
          assert.equal(run.stdout,'')
          assert.doesNotMatch(run.stderr,/PRIVATE/)
        }
      }
    }
  } finally { unlinkSync(path); rmdirSync(dir) }
})
