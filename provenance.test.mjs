import {test} from 'node:test'
import assert from 'node:assert/strict'
import {createHash} from 'node:crypto'
import {bindProvenance} from './provenance.mjs'
const revision='a'.repeat(40)
const runs=['101','102','103']
const jobIds=[[11,12,13],[21,22,23],[31,32,33]]
function pins(seriesSha256){
  return {revision,seriesSha256,runs:runs.map((run,i)=>({
    id:Number(run),jobs:Object.fromEntries(products.map((product,j)=>[product,jobIds[i][j]]))
  }))}
}
function bind(pairs,raw,expected){
  return bindProvenance(bytes(pins(expected)),bytes(pairs),raw)
}

const products=['orca','savrion','t3']
function fixture(){
  const common={run_attempt:1,head_sha:revision,status:'completed',conclusion:'success'}
  const pairs=runs.map((run,i)=>({
    run:{...common,id:Number(run),head_branch:'main',path:'.github/workflows/windows-pilot.yml',
      private:false,event:'workflow_dispatch',workflow_id:468514095,repository:'savrion-app/desktop-agent-bench'},
    matrix:{total_count:3,jobs:products.map((p,j)=>({...common,id:jobIds[i][j],run_id:Number(run),
      name:'inspect ('+p+')',labels:['windows-2022']})).reverse()}
  }))
  const rows=runs.flatMap((run,i)=>products.map((product,j)=>({run,input:{
    product,version:['v1.4.323','v0.2.0','v0.1.17'][j],accounting:'job-v1',cores:4,
    os:'10.0.20348.0',firstRootWindowMs:501+i,screenVerified:false,comparable:false,
    trial:{Processes:3,RequestedIntervals:60,IntervalMs:1000,BaselineScanMs:4,
      Samples:Array.from({length:60},()=>({ElapsedMs:1000,ScanMs:1,CpuMs:1,PrivateCommittedBytes:500+i,ActiveProcesses:3,NewProcesses:0})),
      Failure:null,FailureIndex:null,CpuPercentOneCore:0.1,MaxPrivateCommittedBytes:500+i,Eligible:true}
  }})))
  return {pairs,rows}
}
const bytes=rows=>Buffer.from(JSON.stringify(rows))
const hash=rows=>createHash('sha256').update(bytes(rows)).digest('hex')

test('matrix order is irrelevant and only sanitized identities and hashes survive',()=>{
  const {pairs,rows}=fixture()
  const result=bind(pairs,bytes(rows),hash(rows))
  assert.equal(result.entries.length,9)
  assert.equal(result.entries[0].job,'11')
  assert.equal(result.entries[0].inputSha256,hash(rows[0].input))
  assert.equal(result.comparable,false)
  assert.equal(result.jobIdsInSeries,false)
  assert.equal(result.source,'supplied')
  assert.doesNotMatch(JSON.stringify(result),/Samples|PrivateCommittedBytes|firstRootWindowMs/)
})
test('metadata rejects changed producer, matrix, rerun and unsafe fields',()=>{
  for(const change of [
    (r,m,j,p)=>p.pop(),(r,m,j,p)=>p.reverse(), r=>r.id++,r=>r.head_branch='test',r=>r.head_sha='0'.repeat(40),
    r=>r.private=true,r=>r.event='push',r=>r.workflow_id++,r=>r.path+='1',r=>r.repository='fork',r=>r.status='queued',
    r=>r.conclusion='failure',r=>r.run_attempt++,r=>r.actor='sensitive',
    (_,m)=>m.total_count++,(_,m)=>m.jobs.pop(),(_,m,j)=>j.labels.push('other'),
    (_,m,j)=>j.id=m.jobs[1].id,(_,m,j)=>j.id=jobIds[1][0],(_,m,j)=>j.id=Number.MAX_SAFE_INTEGER+1,
    (_,m,j)=>j.run_attempt++,(_,m,j)=>j.status='in_progress',(_,m,j)=>j.name=m.jobs[1].name,
    (_,m,j)=>j.run_id++,(_,m,j)=>j.head_sha='',(_,m,j)=>j.runner_name='sensitive',(_,m,j)=>j.conclusion=null
  ]){
    const {pairs,rows}=fixture(),{run,matrix}=pairs[0]
    change(run,matrix,matrix.jobs[0],pairs)
    assert.throws(()=>bind(pairs,bytes(rows),hash(rows)),{message:'Rejected provenance'})
  }
})
test('same-product substitution under a complete lineup fails the fixed digest',()=>{
  const {pairs,rows}=fixture(),pin=hash(rows)
  ;[rows[0].input,rows[3].input]=[rows[3].input,rows[0].input]
  assert.throws(()=>bind(pairs,bytes(rows),pin),/Rejected provenance/)
})
test('even with correct digest, unrecognized run, extra batch and malformed observations fail',()=>{
  for(const change of [r=>r.slice(0,3).forEach(row=>row.run='42'),
    r=>r.push(...r.slice(0,3).map(row=>({run:'43',input:{...row.input,firstRootWindowMs:1}}))),
    r=>r[0].input.accounting='cpu-diagnostic-v1',r=>r[0].input.trial.IntervalMs=2000,
    r=>r[0].input.product='sensitive',r=>r.pop()]){
    const {pairs,rows}=fixture()
    change(rows)
    assert.throws(()=>bind(pairs,bytes(rows),hash(rows)),{message:'Rejected provenance'})
  }
})
test('green workflow can contain a failed observation',()=>{
  const {pairs,rows}=fixture()
  Object.assign(rows[0].input.trial,{Failure:'membership',FailureIndex:1,Samples:[],Eligible:false,
    CpuPercentOneCore:null,MaxPrivateCommittedBytes:null})
  const result=bind(pairs,bytes(rows),hash(rows))
  assert.equal(result.entries[0].complete,false)
  assert.equal(result.entries.length,9)
})

test('duplicate fields, malformed UTF-8 and parser diagnostics fail closed',()=>{
  const {pairs,rows}=fixture()
  for (const raw of [Buffer.from('{"sensitive":1,"sensitive":2}'),Buffer.from([255]),Buffer.from('[{"sensitive":]]')]){
    assert.throws(()=>bind(pairs,raw,createHash('sha256').update(raw).digest('hex')),{message:'Rejected provenance'})
  }
})

test('two distinct valid job IDs cannot be swapped within a completed matrix',()=>{
  const {pairs,rows}=fixture()
  const [a,b]=pairs[0].matrix.jobs
  ;[a.id,b.id]=[b.id,a.id]
  assert.throws(()=>bind(pairs,bytes(rows),hash(rows)),{message:'Rejected provenance'})
})

test('pins are strict and extra job data or malformed IDs cannot be echoed',()=>{
  const {pairs,rows}=fixture()
  for(const change of [p=>p.actor='sensitive',p=>p.runs[1].jobs.extra=1,p=>p.runs.pop(),
    p=>p.runs[0].id='101',p=>p.runs[0].jobs.t3=0,p=>p.revision='sensitive',
    p=>p.seriesSha256='sensitive',p=>p.runs.push(p.runs[0])]){
    const p=pins(hash(rows))
    change(p)
    assert.throws(()=>bindProvenance(bytes(p),bytes(pairs),bytes(rows)),{message:'Rejected provenance'})
  }
  for(const i of [0,1,2]){
    const args=[bytes(pins(hash(rows))),bytes(pairs),bytes(rows)]
    args[i]=Buffer.from('{"sensitive":1,"sensi\\u0074ive":2}')
    assert.throws(()=>bindProvenance(...args),{message:'Rejected provenance'})
  }
})
test('repeating a job across two otherwise consistent supplied runs fails',()=>{
  const {pairs,rows}=fixture(),p=pins(hash(rows))
  pairs[1].matrix.jobs[0].id=p.runs[1].jobs.t3=p.runs[0].jobs.t3
  assert.throws(()=>bindProvenance(bytes(p),bytes(pairs),bytes(rows)),{message:'Rejected provenance'})
})
test('an additional pinned complete run is accepted',()=>{
  const {pairs,rows}=fixture(),pair=structuredClone(pairs[0])
  pair.run.id=104
  for(const j of pair.matrix.jobs){j.id+=30;j.run_id=104}
  pairs.push(pair)
  rows.push(...rows.slice(0,3).map(row=>({run:'104',input:{...row.input,firstRootWindowMs:504}})))
  const p=pins(hash(rows))
  p.runs.push({id:104,jobs:{orca:41,savrion:42,t3:43}})
  assert.equal(bindProvenance(bytes(p),bytes(pairs),bytes(rows)).entries.length,12)
})
