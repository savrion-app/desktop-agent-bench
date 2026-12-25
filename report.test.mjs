import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { readFileSync, mkdtempSync, writeFileSync, unlinkSync, rmdirSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { fileURLToPath } from 'node:url'
import { plan } from './order.mjs'
import { parseInput, report } from './report.mjs'

const example = () => JSON.parse(readFileSync(new URL('./REPORT.md',import.meta.url),'utf8').split('```json')[1].split('```')[0])
function build(apps,rounds) {
  const { workload,condition,seed,comparable } = example()
  const runs = plan(rounds,seed,apps).flatMap((row,i) =>
    row.map(app => ({app,round:i+1,condition,ms:i*3+apps.indexOf(app)})))
  return { workload,condition,seed,comparable,apps,rounds,runs }
}
function withheld(data) {
  const result=report(data)
  assert.equal(result.eligible,false)
  assert.equal(result.ranking,null)
  assert.equal(result.comparisons,null)
  assert(result.reasons.length)
  assert.deepEqual(result.runs,data.runs)
  return result
}

test('documented example through the public API',()=>{
  const data=example(), copy=structuredClone(data)
  const result=report(data)
  assert.deepEqual(data,copy)
  assert(result.eligible)
  assert.deepEqual(result.ranking,[{app:'B',medianMs:22},{app:'A',medianMs:25}])
  assert.deepEqual(result.comparisons,[{baseline:'A',app:'B',n:2,medianGapMs:-3,medianDelta:-3,ci95:[-3,-3],
    faster:2,equal:0,slower:0,directionConflict:false}])
})

test('odd and even complete designs pair by round regardless of position',()=>{
  for(const n of [3,4]){
    const apps=['A','B','C','D'].slice(0,n)
    const rounds = n===3?6:4
    const result=report(build(apps,rounds))
    assert(result.eligible)
    assert.equal(result.comparisons.length,n*(n-1)/2)
    result.comparisons.forEach(({n,medianDelta,ci95,app,baseline})=>{
      const gap=apps.indexOf(app)-apps.indexOf(baseline)
      assert.equal(n,rounds)
      assert.equal(medianDelta,gap)
      assert.deepEqual(ci95,[gap,gap])
    })
    withheld(build(apps,rounds-1))
  }
})

test('zero times and ties preserve declared order even for unusual labels',()=>{
  const data=build(['constructor','__proto__'],2)
  data.runs.forEach(r=>{r.ms=0})
  assert.deepEqual(report(data).ranking.map(r=>r.app),data.apps)
  assert.equal(report(data).comparisons[0].equal,2)
})

test('withhold descriptive order when 32 of 40 paired wins contradict separate medians',()=>{
  const data=build(['A','B'],40)
  for(const r of data.runs) {
    const i=(r.round-1)%5
    r.ms=r.app==='A'?[100,100,110,220,220][i]:[90,90,210,210,210][i]
  }
  const result=report(data)
  assert(result.eligible)
  assert.equal(result.ranking,null)
  assert.equal(result.rankingWithheld,'Conflicting directions')
  assert.deepEqual(result.comparisons,[{baseline:'A',app:'B',n:40,medianGapMs:100,
    medianDelta:-10,ci95:[-10,-10],faster:32,equal:0,slower:8,directionConflict:true}])
  assert.equal(cli(JSON.stringify(data)).status,2)
})

test('failures are retained and never imputed',()=>{
  const data=example()
  for(const r of data.runs) if(r.app==='B'){delete r.ms;r.failure='timeout'}
  const result=withheld(data)
  assert.equal(result.attempted,4)
  assert.deepEqual(result.failures.map(f=>f.index),[1,2])
  assert.deepEqual(result.summaries[1],{app:'B',successful:0,failed:2,ms:null})
  assert.equal(result.summaries[0].successful,2)
})

test('withhold on a mismatched protocol, incomplete schedule or incorrect order',()=>{
  for(const change of [
    d=>{d.comparable=false}, d=>{d.runs[1].condition='cold'}, d=>d.runs.pop(),
    d=>d.runs.push(d.runs[0]), d=>d.runs.reverse(), d=>{d.runs[0].round=2},
    d=>{d.runs[0].app='C'}, d=>{d.runs[0]=d.runs[1]}, d=>{d.runs=[]}
  ]) {
    const data=example()
    change(data)
    withheld(data)
  }
})

test('reject malformed inputs, ambiguous labels and invented timing values',()=>{
  for(const bad of [null,{},[],true]) assert.throws(()=>report(bad))
  for(const patch of [{apps:['a','A']},{seed:''},{comparable:'yes'},{rounds:1.5},{extra:1},{runs:{}}]){
    assert.throws(()=>report({...example(),...patch}))
  }
  for(const patch of [{round:0},{ms:-1},{ms:'1'},{ms:null},{ms:Infinity},{ms:NaN},{failure:'crash'},{unit:'s'}]){
    const data=example()
    Object.assign(data.runs[0],patch)
    assert.throws(()=>report(data))
  }
  const data=example()
  delete data.runs[0].ms
  assert.throws(()=>report(data))
  data.runs[0].failure=''
  assert.throws(()=>report(data))
})

const file=fileURLToPath(new URL('./report.mjs',import.meta.url))
const cli=(input,path='-')=>spawnSync(process.execPath,[file,path],{input,encoding:'utf8',windowsHide:true})
test('CLI separates accepted, withheld and malformed stdin',()=>{
  const data=example()
  const ok=cli('\uFEFF'+JSON.stringify(data))
  assert.equal(ok.status,0,ok.stderr)
  assert.deepEqual(JSON.parse(ok.stdout),report(data))
  data.comparable=false
  const skip=cli(JSON.stringify(data))
  assert.equal(skip.status,2,skip.stderr)
  assert.deepEqual(JSON.parse(skip.stdout),withheld(data))
  const bad=cli('{')
  assert.equal(bad.status,1)
  assert.equal(bad.stdout,'')
  assert.match(bad.stderr,/Invalid JSON/)
})

for (const name of ['report', 'summary']) {
  test(name+' CLI rejects malformed UTF-8 in files and stdin while preserving Unicode',()=>{
    const script=fileURLToPath(new URL('./'+name+'.mjs',import.meta.url))
    const dir=mkdtempSync(join(tmpdir(),'encoding-test-'))
    const path=join(dir,'FAKE_PRIVATE.json')
    const workload='Caf\u00e9 \uFFFD'
    const good=Buffer.from('\uFEFF'+JSON.stringify({...example(),workload}))
    const bad=Buffer.from(good)
    bad[bad.indexOf('é')]=0xff
    try {
      for (const input of [bad,good]) {
        writeFileSync(path,input)
        for (const source of [path,'-']) {
          const result=spawnSync(process.execPath,[script,source],{
            input:source==='-'?input:undefined,encoding:'utf8',windowsHide:true
          })
          if (input===bad) {
            assert.equal(result.status,1)
            assert.equal(result.stdout,'')
            assert.match(result.stderr,/UTF-8/)
            assert.ok(!result.stderr.includes('FAKE_PRIVATE'))
          } else {
            assert.equal(result.status,0,result.stderr)
            assert.ok(result.stdout.includes(workload))
          }
        }
      }
    } finally { unlinkSync(path); rmdirSync(dir) }
  })
}

test('reject duplicate decoded keys in stdin and files without mistaking text for keys',()=>{
  const source=JSON.stringify(example())
  const dir=mkdtempSync(join(tmpdir(),'report-test-'))
  const path=join(dir,'input.json')
  try {
    for (const raw of [
      source.replace('"comparable":true','"comparable":false,"comparable":true'),
      source.replace('"ms":21','"m\\u0073":1000,"ms":21')
    ]) {
      writeFileSync(path,raw)
      for (const result of [cli(raw),cli(undefined,path)]) {
        assert.equal(result.status,1)
        assert.match(result.stderr,/Duplicate JSON field/)
        assert.equal(result.stdout,'')
      }
    }
    const obj={a:'{"a":2}',b:[{a:1},{a:2}]}
    assert.deepEqual(parseInput(JSON.stringify(obj)),obj)
  } finally { unlinkSync(path); rmdirSync(dir) }
})

test('CLI omits private input paths and duplicate field names from diagnostics',()=>{
  const marker='FAKE_PRIVATE'
  const missing=cli(undefined,join(file,marker+'.json'))
  const duplicate=cli('{"FAKE_PRIVATE":1,"FAKE_PRIVATE":2}')
  for(const result of [missing,duplicate]){
    assert.equal(result.status,1)
    assert.equal(result.stdout,'')
    assert.ok(!result.stderr.includes(marker))
  }
  assert.match(missing.stderr,/Could not read/)
  assert.match(duplicate.stderr,/Duplicate JSON field/)
})

test('CLI withholds free-text failures in both arrays while API retains originals',()=>{
  const data=example()
  const run=data.runs[0]
  delete run.ms
  run.failure='FAKE_PRIVATE details'
  const result=cli(JSON.stringify(data))
  assert.equal(result.status,2)
  assert.equal(result.stderr,'')
  assert.ok(!result.stdout.includes('FAKE_PRIVATE'))
  const output=JSON.parse(result.stdout)
  const internal=report(data)
  assert.equal(internal.runs[0].failure,run.failure)
  assert.equal(internal.failures[0].failure,run.failure)
  assert.equal(output.runs[0].failure,'withheld')
  assert.equal(output.failures[0].failure,'withheld')
  assert.deepEqual(output.reasons,internal.reasons)
  assert.deepEqual(output.summaries,internal.summaries)
  assert.equal(output.attempted,internal.attempted)
})
