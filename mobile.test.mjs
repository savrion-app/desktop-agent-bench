import test from 'node:test'
import assert from 'node:assert/strict'
import { mobile } from './mobile.mjs'
import { readInput } from './report.mjs'

const fixture = () => readInput(new URL('./downloads.json', import.meta.url))

test('portrait includes each pinned release and exact size in ascending order', () => {
  const d = fixture(), svg = mobile(d)
  assert.match(svg, /width="1080" height="1350" viewBox="0 0 1080 1350"/)
  assert.match(svg, /role="img" aria-labelledby="heading" aria-describedby="description"/)
  assert.match(svg, /GitHub release assets/)
  assert.doesNotMatch(svg, /<script|<image|href=|faster|speed|winner/i)
  assert.equal(svg, mobile({...d,rows:d.rows.toReversed()}))
  let last = -1
  for(const row of d.rows.toSorted((a,b)=>a.bytes-b.bytes)){
    const pos = svg.indexOf('>'+row.tag+'</text>')
    assert.ok(pos>last)
    last = pos
    assert.ok(svg.includes('>'+row.bytes.toLocaleString('en-US')+' bytes</text>'))
    assert.ok(svg.includes('>'+(row.bytes/1e6).toFixed(2)+' MB</text>'))
  }
})

test('linear zero-based bars share the labeled scale, including small downloads', () => {
  for (const limit of [500,1000]) {
    const d = fixture()
    d.rows[0].bytes = 100
    d.rows[1].bytes = limit*1e6
    const svg = mobile(d)
    const widths = [...svg.matchAll(/class="bar" x="66" y="\d+" width="([^"]+)"/g)].map(m=>Number(m[1]))
    assert.deepEqual(widths,d.rows.map(r=>948*r.bytes/(limit*1e6)).sort((a,b)=>a-b))
    assert.ok(svg.includes('>'+limit+' MB</text>'))
  }
})

test('unknown, missing, duplicate and invalid inputs fail before drawing', () => {
  for(const changes of [{repo:'elsewhere'},{tag:'v9'},{asset:'x'},{release:'x'},{bytes:0},{bytes:1e9+1},{bytes:0.5}]){
    const d=fixture()
    Object.assign(d.rows[0],changes)
    assert.throws(()=>mobile(d))
  }
  const d=fixture()
  assert.throws(()=>mobile({...d,checkedAt:'invalid'}))
  assert.throws(()=>mobile({...d,metric:'time'}))
  assert.throws(()=>mobile({...d,rows:d.rows.slice(1)}))
  d.rows[0]=d.rows[1]
  assert.throws(()=>mobile(d))
})
