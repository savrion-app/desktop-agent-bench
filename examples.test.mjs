import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { report } from './report.mjs'
import { releases } from './downloads.mjs'
const read = file => readFileSync(new URL(file,import.meta.url),'utf8')
test('the example in the guide actually runs',()=>{
  const text=read('./REPORT.md').split('```json')[1].split('```')[0]
  const data=JSON.parse(text)
  assert.deepEqual(JSON.parse(read('./example.json')),data)
  assert.ok(report(data).ranking?.length === 2)
  data.runs.pop()
  assert.ok(!report(data).ranking?.length)
})
test('installer snapshot includes every pinned app exactly once',()=>{
  const {checkedAt,rows}=JSON.parse(read('./downloads.json'))
  assert.ok(Number.isFinite(Date.parse(checkedAt)))
  assert.deepEqual(rows.map(({repo,tag,asset})=>[repo,tag,asset]),releases)
  for(const row of rows){
    assert.equal(row.release,'https://github.com/'+row.repo+'/releases/tag/'+row.tag)
    assert.ok(Number.isSafeInteger(row.bytes)&&row.bytes>0)
  }
})
