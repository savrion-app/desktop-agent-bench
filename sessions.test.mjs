import { mkdtempSync, rmdirSync, unlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import { fileURLToPath } from 'node:url'
import { plan } from './order.mjs'
import { sessions } from './sessions.mjs'
import { parseInput } from './report.mjs'

test('documentation example has a tie in session counts and a negative paired median',()=>{
  const raw=readFileSync(new URL('./SESSIONS.md',import.meta.url),'utf8').split('```json')[1].split('```')[0]
  const result=sessions(parseInput(raw))
  const [p]=result.comparisons
  assert.deepEqual([p.n,p.medianDelta,p.faster,p.slower,p.directionConflict,p.ci95],[2,-1,1,1,true,null])
})

function row(id,delta=0,rounds=2,apps=['A','B']) {
  const condition='steady', seed='seed-'+id
  const runs=plan(rounds,seed,apps).flatMap((order,i)=>order.map(app=>({
    app,round:i+1,condition,ms:100+apps.indexOf(app)*delta
  })))
  return {id,data:{apps,seed,condition,workload:'paint',rounds,runs,comparable:true}}
}
const group=(...rows)=>({independent:true,sessions:rows})
const differences=[-4,-3,-2,0,1,2]
const sample=()=>group(...differences.map((x,i)=>row('s'+i,x)))

// Exact distribution for the six-session example. No simulation or toolkit helpers.
function exactInterval(){
  const medians=[]
  for(let i=0;i<6**6;i++){
    const draw=differences.map((_,k)=>differences[Math.floor(i/6**k)%6]).sort((a,b)=>a-b)
    medians.push((draw[2]+draw[3])/2)
  }
  medians.sort((a,b)=>a-b)
  return [0.025,0.975].map(p=>medians[Math.ceil(p*medians.length)-1])
}

test('one long session cannot outvote independent sessions',()=>{
  const data=sample()
  const expected=sessions(data)
  data.sessions[5]=row('s5',2,40)
  const original=structuredClone(data)
  const actual=sessions(data)
  assert.deepEqual(actual.comparisons,expected.comparisons)
  assert.deepEqual(actual.summaries,expected.summaries)
  const [p]=actual.comparisons
  assert.deepEqual([p.n,p.medianDelta,p.faster,p.equal,p.slower],[6,-1,3,1,2])
  assert.deepEqual(p.ci95,exactInterval())
  assert.equal(actual.summaries[1].sessionMediansMs.median,99)
  assert.equal(actual.attempted,100)
  assert.deepEqual(data,original)
  assert(!('ci95' in actual.sessions[0].comparisons[0]))
})

test('aggregates paired differences before session medians and exposes conflicts',()=>{
  const data=group(row('s1',0,6))
  for(const run of data.sessions[0].data.runs){
    run.ms=(run.app==='A'?[30,10,20]:[10,20,30])[run.round%3]
  }
  const [result]=sessions(data).comparisons
  assert.equal(result.medianDelta,10)
  assert.equal(result.medianGapMs,0)
  assert(result.directionConflict)
  assert.deepEqual(result.conflictsWithin,['s1'])
  assert.equal(result.ci95,null)
})

test('short groups get descriptive statistics without a nominal interval',()=>{
  const data=sample()
  data.sessions.pop()
  const result=sessions(data)
  assert.equal(result.comparisons[0].ci95,null)
  assert.match(result.intervalNote,/six/)
  assert.equal(result.summaries[1].worstRunMs,101)
})

test('all build pairs share the same orientation across different orders',()=>{
  const apps=['A','B','C']
  const result=sessions(group(row('one',2,6,apps),row('two',2,12,apps)))
  assert.deepEqual(result.comparisons.map(p=>[p.baseline,p.app,p.medianDelta]),[['A','B',2],['A','C',4],['B','C',2]])
})

test('do not drop failed sessions or issue pooled comparisons',()=>{
  const data=sample()
  const failed=data.sessions[1].data.runs[0]
  delete failed.ms
  failed.failure='timeout'
  const result=sessions(data)
  assert.equal(result.eligible,false)
  assert.equal(result.comparisons,null)
  assert.equal(result.summaries,null)
  assert.equal(result.attempted,24)
  assert.deepEqual(result.failures,[{session:'s1',index:0,...failed}])
  assert.equal(result.sessions[1].data.runs[0].failure,'timeout')
})

test('reject pooling across incomparable, dependent or incomplete sessions',()=>{
  for(const edit of [
    (d,s)=>{d.independent=false}, (d,s)=>{s.workload='other'},
    (d,s)=>{s.condition='different';s.runs.forEach(r=>r.condition='different')},
    (d,s)=>{s.comparable=false}, (d,s)=>s.runs.reverse(), (d,s)=>s.runs.pop(),
    (d,s)=>{d.sessions[1]=row('s1',0,2,['B','A'])}
  ]){
    const data=group(row('s0'),row('s1'))
    edit(data,data.sessions[1].data)
    const result=sessions(data)
    assert(!result.eligible && result.reasons.length)
    assert.equal(result.comparisons,null)
  }
})

test('reject structural ambiguity',()=>{
  for(const value of [null,{},group(),group(row('x'),row('X')),group(row(' ')),
    {...sample(),independent:1},group({...row('x'),more:3}),group({id:'s',data:null})]){
    assert.throws(()=>sessions(value))
  }
})

test('CLI validates raw stdin and distinguishes ineligible inputs',()=>{
  const file=fileURLToPath(new URL('./sessions.mjs',import.meta.url))
  const cli=input=>spawnSync(process.execPath,[file,'-'],{input,encoding:'utf8',windowsHide:true})
  const data=group(row('s1'))
  const ok=cli(JSON.stringify(data))
  assert.equal(ok.status,0,ok.stderr)
  assert.deepEqual(JSON.parse(ok.stdout),sessions(data))
  assert.equal(cli(JSON.stringify({...data,independent:false})).status,2)
  const run=data.sessions[0].data.runs[0]
  delete run.ms
  run.failure='synthetic-detail'
  const failed=cli(JSON.stringify(data))
  assert.equal(failed.status,2)
  assert(!failed.stdout.includes('synthetic-detail'))
  assert.equal(JSON.parse(failed.stdout).failures[0].failure,'withheld')
  const bad=cli('{"synthetic-detail":false,"synthetic-detail":true}')
  assert.equal(bad.status,1)
  assert.equal(bad.stdout,'')
  assert.match(bad.stderr,/Duplicate/)
  assert(!bad.stderr.includes('synthetic-detail'))
})

test('CLI validates UTF-8 bytes in both files and stdin before parsing',()=>{
  const data=group(row('s1'))
  data.sessions[0].data.workload='caf\u00e9'
  const valid=Buffer.from('\uFEFF'+JSON.stringify(data))
  const corrupt=Buffer.from(valid)
  const offset=corrupt.indexOf(0xc3)
  assert.ok(offset>0)
  corrupt[offset]=0xff
  const script=fileURLToPath(new URL('./sessions.mjs',import.meta.url))
  const dir=mkdtempSync(join(tmpdir(),'sessions-test-'))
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
