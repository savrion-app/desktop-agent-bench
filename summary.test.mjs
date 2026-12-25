import {test} from 'node:test'
import assert from 'node:assert/strict'
import {summary} from './summary.mjs'
import {plan} from './order.mjs'
function data() {
  const apps=['left','right'], condition='warm', seed='abc', rounds=4
  return {apps,condition,seed,rounds,comparable:true,workload:'Typing',runs:plan(rounds,seed,apps).flatMap((a,i)=>a.map(app=>({app,round:i+1,condition,ms:app==='left'?10:20})))}
}
test('uses explicit direction, timing and paired units',()=>{
  const {text,status}=summary(data())
  assert.equal(status,0)
  assert.match(text,/right minus left \| median 10/)
  assert.match(text,/0 faster, 0 tied, 4 slower/)
  assert.match(text,/Small sample/)
})
test('missing samples suppress comparative times',()=>{
  const d=data()
  d.runs.pop()
  const {text,status}=summary(d)
  assert.equal(status,2)
  assert.doesNotMatch(text,/median|p95/)
})
test('avoid exposing failure detail',()=>{
  const d=data()
  delete d.runs[1].ms
  d.runs[1].failure='sensitive error'
  const {text,status}=summary(d)
  assert.equal(status,2)
  assert.doesNotMatch(text,/sensitive error/)
  assert.match(text,/1 failed/)
})
test('ties visible and control characters sanitized',()=>{
  const d=data()
  d.workload='abc\u202ed'
  for(const r of d.runs)r.ms=1
  const {text}=summary(d)
  assert.match(text,/0 faster, 4 tied, 0 slower/)
  assert.match(text,/includes zero/)
  assert.doesNotMatch(text,/\u202e/)
})
test('tiny nonzero differences do not become signed zero',()=>{
  const d=data()
  for(const r of d.runs)r.ms=r.app==='left'?100:99.9998
  const {text}=summary(d)
  assert.match(text,/median -0\.0002 /)
  assert.doesNotMatch(text,/\[-0, -0\]/)
})
