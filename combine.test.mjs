import {test} from 'node:test'
import assert from 'node:assert/strict'
import {spawnSync} from 'node:child_process'
import {fileURLToPath} from 'node:url'
import {readInput} from './report.mjs'
import {plan} from './order.mjs'
import {freeze} from './study.mjs'
import {combine} from './combine.mjs'

function row(i,rounds=2,unit='session',version='1.0'){
  const actual=readInput(new URL('./prepared.json',import.meta.url))
  actual.apps[0].version=version
  actual.target.condition='private@condition'
  for(const a of actual.apps){a.app='private-'+a.app;a.condition=actual.target.condition}
  const seed='private-seed-'+i, apps=actual.apps.map(a=>a.app)
  const protocol=freeze(actual,rounds,seed,unit)
  const {condition}=protocol
  const runs=plan(rounds,seed,apps).flatMap((order,k)=>order.map(app=>({
    app,condition,round:k+1,ms:app===apps[0]?100:100+i
  })))
  return {id:'private-session-'+i,actual,protocol,
    data:{apps,workload:actual.workload,rounds,seed,condition,comparable:true,runs}}
}
const bundle=()=>({independent:true,sessions:[row(1),row(2)]})
function withheld(data) {
  const result=combine(data)
  assert.equal(result.eligible,false)
  assert.equal(result.summaries,null)
  assert.equal(result.comparisons,null)
  assert(!JSON.stringify(result).includes('private'))
  return result
}
test('distinct verified protocols, same preparation, equal independent session weights',()=>{
  const data={independent:true,sessions:Array.from({length:6},(_,i)=>row(i+1,i===5?10:2))}
  const original=structuredClone(data)
  const result=combine(data)
  assert.deepEqual(data,original)
  assert(result.eligible)
  assert.equal(result.comparisons[0].n,6)
  assert.equal(result.comparisons[0].medianDelta,3.5)
  assert.equal(result.comparisons[0].app,2)
  assert.equal(result.comparisons[0].baseline,1)
  assert.equal(result.attempted,40)
  assert(!JSON.stringify(result).includes('private'))
})
test('check protocol and per-run bindings before any normalization',()=>{
  for(const edit of [
    r=>{r.data.condition=r.actual.target.condition},
    r=>{r.data.runs[1].condition=r.actual.target.condition},
    r=>{r.data.condition+='x';for(const t of r.data.runs)t.condition=r.data.condition},
    r=>{r.protocol.condition+='x';r.data.condition=r.protocol.condition;for(const t of r.data.runs)t.condition=r.data.condition},
    r=>{r.protocol.seed+='x'},r=>{r.data.seed+='x'},r=>{r.data.rounds=4},
    r=>{r.data.workload+='x'},r=>r.data.apps.reverse(),r=>r.data.runs.pop(),
    r=>{r.actual.apps[0].version='9'},r=>{r.data.comparable=false},
    r=>{r.data.runs[0].round=2}
  ]) {
    const data=bundle()
    edit(data.sessions[1])
    withheld(data)
  }
})
test('reject mixed versions, reused protocols, independent-round mode and unverified independence',()=>{
  for(const other of [row(2,2,'session','9'),row(2,2,'independent'),{...row(1),id:'copy'}]){
    withheld({independent:true,sessions:[row(1),other]})
  }
  withheld({...bundle(),independent:false})
})
test('retain failed attempt positions and preparation failure counts, suppress free text',()=>{
  const data=bundle()
  data.sessions[0].actual.apps[0].failures.push('private preparation issue')
  const r=data.sessions[1].data.runs[2]
  delete r.ms
  r.failure='private timing issue'
  const result=withheld(data)
  assert.equal(result.sessions[0].preparationFailures,1)
  assert.deepEqual(result.sessions[1].failedAttempts,[3])
  assert.equal(result.failed,1)
  assert.equal(result.attempted,8)
})
test('require unique ids and reject unrecognized fields',()=>{
  const data=bundle()
  data.sessions[1].id=data.sessions[0].id.toUpperCase()
  assert.throws(()=>combine(data))
  assert.throws(()=>combine({...bundle(),extra:true}))
  assert.throws(()=>combine({independent:true,sessions:[]}))
})
test('stdin CLI returns aggregate output or safe diagnostics',()=>{
  const file=fileURLToPath(new URL('./combine.mjs',import.meta.url))
  const cli=input=>spawnSync(process.execPath,[file,'-'],{input,encoding:'utf8',windowsHide:true})
  const data=bundle()
  const ok=cli(JSON.stringify(data))
  assert.equal(ok.status,0,ok.stderr)
  assert.deepEqual(JSON.parse(ok.stdout),combine(data))
  data.independent=false
  assert.equal(cli(JSON.stringify(data)).status,2)
  const bad=cli('{"private":1,"private":2}')
  assert.equal(bad.status,1)
  assert.equal(bad.stdout,'')
  assert(!bad.stderr.includes('private'))
})
