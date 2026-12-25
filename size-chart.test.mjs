import assert from 'node:assert/strict'
import { execFileSync, spawnSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import { fileURLToPath } from 'node:url'
import { sizeChart } from './size-chart.mjs'

const data = JSON.parse(readFileSync(new URL('./downloads.json', import.meta.url), 'utf8'))
const chart = rows => sizeChart({ ...data, rows })
const row = { repo: 'sample/example', tag: 'v1', bytes: 1 }
const widths = svg => [...svg.matchAll(/<rect x="40" y="\d+" width="([^"]+)" height="22" fill="#006D70"/g)].map(m => Number(m[1]))

test('CLI emits only the standalone accessible chart from its sibling snapshot', () => {
  const svg = execFileSync(process.execPath, [fileURLToPath(new URL('./size-chart.mjs', import.meta.url))],
    { windowsHide: true, encoding: 'utf8' })
  assert.equal(svg, sizeChart(data))
  assert.match(svg, /^<svg .*role="img" aria-labelledby="title" aria-describedby="description"/)
  assert.doesNotMatch(svg, /href=|<script|<image|url\(/i)
  const description = svg.match(/<desc id="description">(.*)<\/desc>/)[1]
  for (const { repo, tag, bytes } of data.rows) {
    assert.ok(description.includes(repo) && description.includes(tag))
    assert.ok(description.includes(bytes.toLocaleString('en-US') + ' bytes'))
  }
})

test('one linear scale from zero, no artificial minimum width', () => {
  const svg = chart([500e6, 1, 125e6].map(bytes => ({ ...row, bytes })))
  assert.match(svg, />0 MB</)
  assert.match(svg, />500 MB</)
  assert.match(svg, /1 MB = 1,000,000 bytes/)
  const [small, quarter, full] = widths(svg)
  assert.equal(full, 800)
  assert.equal(quarter, 200)
  assert.ok(Math.abs(small - 800 / 500e6) < 1e-12)
  assert.deepEqual(widths(chart([row])), [160])
})

test('labels stay text in both the description and plot', () => {
  const svg = chart([{ ...row, repo: '</desc><script>', tag: 'a&b' }])
  assert.equal(svg.split('&lt;/desc&gt;&lt;script&gt;  a&amp;b').length, 3)
  assert.doesNotMatch(svg, /<script>/)
  for (const repo of [' ', '\u0000', '\u202e', '\ud800']) assert.throws(() => chart([{ ...row, repo }]))
})

test('rejects invalid measurements', () => {
  assert.throws(() => chart([]))
  for (const bytes of [NaN, 0, -1, 0.1, '12', 2 ** 53]) assert.throws(() => chart([{ ...row, bytes }]))
  assert.throws(() => sizeChart({ ...data, metric: 'Memory' }))
})

test('wide repository and version labels wrap above their counts, including the last row', () => {
  const rows = [
    { ...data.rows[0], repo: 'org/' + 'W'.repeat(65) },
    { ...data.rows[1], tag: 'v' + 'W'.repeat(95) }
  ]
  const svg = chart(rows)
  const height = +svg.match(/viewBox="0 0 880 (\d+)"/)[1]
  const texts = [...svg.matchAll(/<text x="\d+" y="(\d+)"[^>]*>([^<]*)<\/text>/g)]
    .map(([, y, text]) => ({ y: +y, text })).filter(t => t.y > 108)
  const description = svg.match(/<desc id="description">(.*)<\/desc>/)[1]
  for (const { repo, tag, bytes } of rows) {
    const count = bytes.toLocaleString('en-US') + ' bytes'
    const index = texts.findIndex(t => t.text === count)
    assert.ok(index >= 2, 'wrap a long name over at least two lines')
    const lines = texts.splice(0, index + 1)
    for (let i = 1; i < lines.length; i++) assert.ok(lines[i].y - lines[i-1].y >= 22)
    const value = lines.pop()
    assert.ok(lines.every(t => t.text.length <= 40))
    assert.equal(lines.map(t => t.text).join('').replaceAll(' ', ''), repo + tag)
    assert.ok(description.includes(repo + '  ' + tag + ', ' + count))
    assert.ok(value.y + 35 < (texts[0]?.y ?? height))
  }
})

// Supply a fake sibling snapshot in the child without replacing the real file.
test('strict chart snapshot reader refuses broken UTF-8 and duplicate fields without disclosing labels',()=>{
  const script=fileURLToPath(new URL('./size-chart.mjs',import.meta.url))
  const probe=`
    import fs from 'node:fs'
    import { syncBuiltinESMExports } from 'node:module'
    import { pathToFileURL } from 'node:url'
    const read=fs.readFileSync, bytes=read(0)
    fs.readFileSync=(key,encoding)=>String(key).endsWith('/downloads.json')
      ? (encoding ? bytes.toString(encoding) : bytes) : read(key,encoding)
    syncBuiltinESMExports()
    await import(pathToFileURL(process.argv[1]).href)
  `
  const cli=input=>spawnSync(process.execPath,['--input-type=module','-e',probe,script],{input,encoding:'utf8',windowsHide:true})
  const raw=JSON.stringify({...data,rows:[{...row,repo:'PRIVATE/caf\u00e9'}]})
  const valid=cli(raw)
  assert.equal(valid.status,0,valid.stderr)
  assert.match(valid.stdout,/caf\u00e9/)
  const bad=Buffer.from(raw)
  bad[bad.indexOf(0xc3)]=0xff
  for(const input of [bad,'{"PRIVATE":1,"PRIVATE":2,'+raw.slice(1)]){
    const result=cli(input)
    assert.equal(result.status,1)
    assert.equal(result.stdout,'')
    assert.doesNotMatch(result.stderr,/PRIVATE|\.mjs:/)
  }
  assert.equal(cli('\uFEFF'+raw).stdout,valid.stdout)
})
