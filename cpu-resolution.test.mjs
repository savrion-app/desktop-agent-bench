import {test} from 'node:test'
import assert from 'node:assert/strict'
import {estimate,revision} from './cpu-resolution.mjs'
const map = {1:revision,2:revision}
function fixture(run='1',cpu=15.625,cores=4,extraMs=0) {
  const Samples=Array.from({length:60},(_,i)=>({
    ElapsedMs:i ? 1000 : 1000+extraMs, ScanMs:1, CpuMs:i ? 0 : cpu,
    PrivateCommittedBytes:100,ActiveProcesses:1,NewProcesses:0
  }))
  return {run,input:{product:'savrion',version:'v0.2.0',os:'10.0.20348.0',cores,
    firstRootWindowMs:123+Number(run),accounting:'job-v1',screenVerified:false,comparable:false,
    trial:{Processes:1,RequestedIntervals:60,IntervalMs:1000,BaselineScanMs:1,
      Failure:null,FailureIndex:null,CpuPercentOneCore:100*cpu/(60000+extraMs),
      MaxPrivateCommittedBytes:100,Eligible:true,Samples}}}
}

test('each record uses actual elapsed time and its own processor count',()=>{
  const data=estimate([fixture(),fixture('2',15.625,8,7)],map)
  assert.equal(data.available,true)
  assert.equal(data.comparable,false)
  assert.equal(data.rows[0].oneStep.machinePp,100*15.625/60000/4)
  assert.equal(data.rows[1].oneStep.machinePp,100*15.625/60007/8)
  assert.equal(data.rows[1].oneStep.minusMachinePercent,0)
})
test('all-zero records borrow the grid only when supported elsewhere',()=>{
  const r=estimate([fixture(),fixture('2'),fixture('3',0)],{...map,3:revision})
  assert.equal(r.rows[2].localGridMs,null)
  assert.equal(r.rows[2].oneStep.count,0)
  assert.equal(r.rows[2].oneStep.minusMachinePercent,0)
  assert.equal(r.directHits,2)
  assert.equal(estimate([fixture('1',0),fixture('2',0)],map).available,false)
})
test('a mathematical common divisor without a direct observation is insufficient',()=>{
  const r=estimate([fixture('1',31.25),fixture('2',46.875)],map)
  assert.equal(r.commonDivisorMs,15.625)
  assert.equal(r.available,false)
  assert.equal(r.rows[1].oneStep,null)
})
test('fails closed on protocol, count, off-grid CPU and duplicate errors',()=>{
  assert.throws(()=>estimate([fixture(),fixture('2')],{...map,1:'other'}))
  assert.throws(()=>estimate([fixture(),fixture('2',15.625,0)],map))
  assert.throws(()=>estimate([fixture(),fixture('2',0.00001)],map))
  assert.throws(()=>estimate([fixture(),fixture()],map))
})
test('an incomplete control suppresses calibration and preserves its reason',()=>{
  const row=fixture('3')
  Object.assign(row.input.trial,{Failure:'read',FailureIndex:1,Samples:[],Eligible:false,
    MaxPrivateCommittedBytes:null,CpuPercentOneCore:null})
  const data=estimate([fixture(),fixture('2'),row],{...map,3:revision})
  assert.equal(data.available,false)
  assert.equal(data.rows[2].failure,'read')
  assert.ok(data.rows.every(r=>r.oneStep===null))
})

test('no producer data means no revision claim, even with usable arithmetic',()=>{
  const r=estimate([fixture(),fixture('2')])
  assert.equal(r.declaredRevision,null)
  assert.equal(r.provenanceVerified,false)
  assert.equal(r.observedStepMs,15.625)
  assert.equal(estimate([fixture(),fixture('2')],map).declaredRevision,revision)
  assert.throws(()=>estimate([fixture()],map))
})
test('duplicate captures cannot manufacture independent evidence',()=>{
  const one=fixture(),copy=structuredClone(one)
  copy.run='2'
  copy.input=Object.fromEntries(Object.entries(copy.input).reverse())
  assert.throws(()=>estimate([one,copy]))
  assert.throws(()=>estimate([one,,fixture('2')]))
})
test('a direct hit on only one record does not establish a pooled estimate',()=>{
  const r=estimate([fixture(),fixture('2',31.25)])
  assert.equal(r.commonDivisorMs,15.625)
  assert.equal(r.observedStepMs,null)
  assert.deepEqual(r.reasons,['insufficient-direct-evidence'])
})
test('capacity problems block the sensitivity scenario',()=>{
  const r=estimate([fixture('1',70000,1),fixture('2',70000,1)])
  assert.equal(r.available,false)
  assert.deepEqual(r.reasons,['capacity'])
})
test('no hardcoded Windows increment or one-second denominator',()=>{
  const r=estimate([fixture('1',0.0003),fixture('2',0.0003),fixture('3',0.0009)])
  assert.equal(r.observedStepMs,0.0003)
  assert.equal(r.directHits,2)
  assert.equal(r.recordsWithDirectHit,2)
  assert.equal(r.rows[2].oneStep.count,3)
})

test('one impossible interval with a plausible total withholds the estimate',()=>{
  const r=estimate([fixture(),fixture('2'),fixture('3',60000)])
  assert.equal(r.available,false)
  assert.deepEqual(r.reasons,['capacity'])
  assert.equal(r.observedStepMs,null)
  assert.equal(estimate([fixture(),fixture('2'),fixture('3',4015.625)]).available,true)
})
