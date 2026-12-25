import {test} from 'node:test'
import assert from 'node:assert/strict'
import {startup} from './startup.mjs'

const pass={sent:1000,observed:1010,restored:1700,confirmed:1701}
function sample(){
  return {condition:'warm',seed:'example',delay:1000,tolerance:10,deadline:5000,independent:false,rounds:2,
    runs:[{app:'a',...pass},{app:'b',sent:1000,failure:'missing'},
      {app:'b',...pass},{app:'a',...pass,sent:995,observed:1000}]}
}
test('injection and retention deadlines are distinct, failures stay in denominator',()=>{
  const r=startup(sample())
  assert.equal(r.a.accepted,2)
  assert.equal(r.a.byOneSecond,1)
  assert.equal(r.b.accepted,1)
  assert.equal(r.b.rate,.5)
  assert.equal(r.b.failures.missing,1)
  assert.equal(r.b.curve.at(-1).fraction,.5)
  assert.equal(r.a.fromInjection.median,7.5)
  assert.equal(r.inference,null)
  assert.deepEqual(r.paired,{both:1,neither:0,aOnly:1,bOnly:0})
})
test('unverified retention, order, missing pairs and free text refused',()=>{
  for(const mutation of [
    d=>d.runs.pop(),d=>d.runs.reverse().shift(),d=>d.runs[0].app='b',
    d=>d.runs[0].confirmed=1509,d=>d.runs[0].confirmed=1699,
    d=>d.runs[1].failure='private log',d=>d.runs[0].observed=999,
    d=>d.runs[0].confirmed=5001,d=>d.runs[0].failure='missing'
  ]){
    const d=sample()
    mutation(d)
    assert.throws(()=>startup(d))
  }
})
test('scheduling drift withholds inference and does not erase attempts',()=>{
  const d=sample()
  d.independent=true
  assert.equal(startup(d).inference.aOnly,1)
  d.runs[1].sent=1030
  const r=startup(d)
  assert.equal(r.inference,null)
  assert.equal(r.b.outsideTolerance,1)
  assert.equal(r.b.attempted,2)
})
test('all failures, including crash before dispatch, have no latency',()=>{
  const d=sample()
  d.runs=d.runs.map(({app})=>({app,sent:null,failure:'crash'}))
  assert.equal(startup(d).b.fromLaunch,null)
  assert.equal(startup(d).paired.neither,2)
})
test('a late dispatch inside tolerance can still make retention impossible',()=>{
  const d=sample()
  d.independent=true
  d.deadline=1505
  d.runs=d.runs.map(r=>r.app==='a'
    ?{app:r.app,sent:990,observed:995,confirmed:1495,restored:1010}
    :{app:r.app,sent:1010,failure:'timeout'})
  const r=startup(d)
  assert.equal(r.inference,null)
  assert.equal(r.a.dispatch.median,990)
  assert.equal(r.b.insufficientTime,2)
  assert.match(r.withheld.join(' '),/retention/)
})
