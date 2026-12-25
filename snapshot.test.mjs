import {test} from 'node:test'
import assert from 'node:assert/strict'
import {readInput} from './report.mjs'
import {snapshot} from './snapshot.mjs'
const data=()=>readInput(new URL('./downloads.json',import.meta.url))
test('pinned source links, exact bytes and decimal MB',()=>{
  const d=data(),page=snapshot(d)
  for(const row of d.rows){
    assert.ok(page.includes('href="'+row.release+'"'))
    assert.ok(page.includes(row.bytes.toLocaleString('en-US')+' bytes'))
    assert.ok(page.includes('<small>'+row.bytes.toLocaleString('en-US')+' bytes</small>'))
    assert.ok(page.includes((row.bytes/1e6).toFixed(2)+' MB'))
  }
  assert.doesNotMatch(page,/<script|<iframe|<img|<link /i)
  assert.match(page,/cannot establish which app runs faster/)
})
test('unverified sources, filenames and duplicates refused',()=>{
  for(const key of ['release','repo','tag','asset']){
    const d=data()
    d.rows[0][key]='wrong'
    assert.throws(()=>snapshot(d))
  }
  const d=data()
  d.rows[0]=d.rows[1]
  assert.throws(()=>snapshot(d))
})
