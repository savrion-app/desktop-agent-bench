import { mkdtempSync, rmdirSync, unlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { test } from 'node:test'
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { share } from './share.mjs'
import { plan } from './order.mjs'
import { report, parseInput } from './report.mjs'

const seed = 'public-pilot_1'
function fixture(n=2) {
  const apps = Array.from({length:n}, (_,i)=>'PRIVATE app '+i)
  const rounds = n * 2, condition = 'PRIVATE condition'
  const runs = plan(rounds,seed,apps).flatMap((row,i)=>row.map(app=>({
    app, round:i+1, condition, ms:i+apps.indexOf(app),
  })))
  return {workload:'PRIVATE workload',condition,comparable:true,seed,apps,rounds,runs}
}
function verify(data) {
  const before = report(data), frozen = JSON.stringify(data)
  const output = JSON.stringify(share(data,seed))
  assert.equal(JSON.stringify(data),frozen)
  assert.equal(output,JSON.stringify(share(data,seed)))
  assert.ok(!output.includes('PRIVATE'))
  const copy = parseInput(output), after = report(copy)
  for(const key of ['eligible','rankingWithheld','attempted','rounds','reasons','comparable']) {
    assert.deepEqual(after[key],before[key])
  }
  assert.equal(before.failures.length,after.failures.length)
  const metrics = r=>r.summaries.map(({app,...rest})=>rest)
  assert.deepEqual(metrics(after),metrics(before))
  const pairs = r=>r.comparisons?.map(({baseline,app,...rest})=>rest)
  assert.deepEqual(pairs(after),pairs(before))
  for(const [i,row] of copy.runs.entries()) {
    const original = data.runs[i]
    assert.equal(row.ms,original.ms)
    assert.equal(row.round,original.round)
    assert.equal(copy.apps.indexOf(row.app),data.apps.indexOf(original.app))
  }
  return copy
}
test('eligible schedules round-trip through report with original order, timings and paired results',()=>{
  for(const n of [2,3,4]) {
    const copy = verify(fixture(n))
    assert.deepEqual(copy.apps,Array.from({length:n},(_,i)=>'app-'+(i+1)))
    assert.equal(report(copy).eligible,true)
  }
})
test('exact failure categories preserve counts and drop private descriptions',()=>{
  const data = fixture()
  for(const [i,failure] of ['Timed out','crashed','PRIVATE','crash PRIVATE','missing-input'].entries()) {
    delete data.runs[i].ms
    data.runs[i].failure = failure
  }
  const copy = verify(data)
  assert.deepEqual(report(copy).failures.map(f=>f.failure),['timeout','crash','other','other','missing-input'])
})
test('mismatches and exclusions cannot disappear in the alias mapping',()=>{
  for(const edit of [
    d=>d.runs.pop(),d=>d.runs.reverse(),d=>{d.comparable=false},
    d=>{d.runs[1].condition='PRIVATE alternate'},
    d=>{d.runs[1].app='PRIVATE unexpected'},
  ]) {
    const data=fixture()
    edit(data)
    assert.equal(report(verify(data)).eligible,false)
  }
})
test('seed approval must be explicit, exact and suitable for the command line',()=>{
  const data=fixture()
  for(const bad of [undefined, true,'wrong']) assert.throws(()=>share(data,bad))
  for(const bad of ['PRIVATE/path','PRIVATE label','--PRIVATE']) {
    assert.throws(()=>share({...data,seed:bad},bad),e=>!e.message.includes('PRIVATE'))
  }
})
test('CLI refuses private diagnostics and emits valid report input on success',()=>{
  const file=fileURLToPath(new URL('./share.mjs',import.meta.url))
  const cli=(input,...args)=>spawnSync(process.execPath,[file,'-',...args],{input,encoding:'utf8',windowsHide:true})
  const args=['--approve-public-seed',seed], raw=JSON.stringify(fixture())
  for(const result of [cli(raw),cli(raw,args[0],'PRIVATE'),cli('{"PRIVATE":1,"PRIVATE":2}',...args)]) {
    assert.equal(result.status,1)
    assert.equal(result.stdout,'')
    assert.ok(!result.stderr.includes('PRIVATE'))
  }
  const result=cli(raw,...args)
  assert.equal(result.status,0)
  assert.equal(result.stderr,'')
  assert.deepEqual(parseInput(result.stdout),share(fixture(),seed))
})

for (const mode of ['file','stdin']) test('strict UTF-8 for '+mode+' with BOM and malformed byte',()=>{
  const script=fileURLToPath(new URL('./share.mjs',import.meta.url))
  const data={...fixture(), workload:'PRIVATE caf\u00e9'}
  const valid=Buffer.from('\uFEFF'+JSON.stringify(data))
  const corrupt=Buffer.from(valid)
  const offset=corrupt.indexOf(0xc3)
  assert.ok(offset>0)
  corrupt[offset]=0xff
  const dir=mode==='file' ? mkdtempSync(join(tmpdir(),'share-test-')) : null
  const path=dir ? join(dir,'PRIVATE input.json') : '-'
  const cli=bytes=>{
    if(dir) writeFileSync(path,bytes)
    return spawnSync(process.execPath,[script,path,'--approve-public-seed',seed],{
      input:dir ? undefined : bytes,encoding:'utf8',windowsHide:true,
    })
  }
  try {
    const ok=cli(valid)
    assert.equal(ok.status,0,ok.stderr)
    assert.deepEqual(parseInput(ok.stdout),share(data,seed))
    const bad=cli(corrupt)
    assert.equal(bad.status,1)
    assert.equal(bad.stdout,'')
    assert.match(bad.stderr,/Export refused/)
    assert.ok(!bad.stderr.includes('PRIVATE'))
  } finally {
    if(dir){unlinkSync(path);rmdirSync(dir)}
  }
})
