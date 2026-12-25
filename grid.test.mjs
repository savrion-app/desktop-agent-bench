import {test} from 'node:test'
import assert from 'node:assert/strict'
import {schedule} from './delays.mjs'
import {startup} from './startup.mjs'
import {grid,gridPlan} from './grid.mjs'

function fixture(rounds=6) {
  const plan=schedule(rounds,'synthetic',[500,1000,1500])
  const runs=plan.pairs.flatMap(({pair,round,delayMs,order})=>order.map(app=>({
    pair,round,delayMs,app,sent:delayMs,observed:delayMs+pair,
    restored:2000,confirmed:2500
  })))
  const settings={condition:'warm',deadline:3000,tolerance:5,independent:false}
  return [gridPlan(plan,settings),{...settings,runs}]
}

test('require a separate precommitted version 2 plan and exact journal settings',()=>{
  const [p,d]=fixture()
  assert.throws(()=>grid(p.schedule,d),/version 2/)
  assert.throws(()=>grid({...p,extra:true},d),/version 2/)
  for(const delta of [{condition:'cold'},{deadline:3100},{independent:true},{tolerance:6}]){
    assert.throws(()=>grid(p,{...d,...delta}),/settings differ/)
    const changed=gridPlan(p.schedule,{...p.settings,...delta})
    assert.throws(()=>grid(changed,d),/settings differ/)
    assert.deepEqual(grid(changed,{...d,...delta}).settings,changed.settings)
  }
  for(const delta of [{condition:' '},{deadline:1000},{tolerance:-1},{independent:1},{runs:[]}]){
    assert.throws(()=>gridPlan(p.schedule,{...p.settings,...delta}),/Invalid grid settings/)
  }
})

test('plan snapshots inputs separately and reports the audited condition',()=>{
  const [p,d]=fixture()
  const snapshot=gridPlan(p.schedule,p.settings)
  p.settings.condition='cold'
  p.schedule.pairs.reverse()
  const out=grid(snapshot,d)
  assert.equal(out.version,2)
  assert.equal(out.settings.condition,'warm')
  assert.deepEqual(out.settings,snapshot.settings)
})

test('per-delay results match standalone startup with the archived seeds',()=>{
  const [p,d]=fixture()
  const before=structuredClone([p,d])
  const r=grid(p,d)
  assert.equal(r.attempts,36)
  assert.equal(r.completeDelayCycles,true)
  assert.deepEqual(r.withheldAt,[500,1000,1500])
  assert.deepEqual(r.results,p.schedule.strata.map(({seed,delayMs})=>startup({
    ...d,seed,rounds:p.schedule.rounds,delay:delayMs,
    runs:d.runs.filter(x=>x.delayMs===delayMs).map(({pair,round,delayMs,...trial})=>trial)
  })))
  assert.deepEqual([p,d],before)
})

test('reject global order changes even when delay-specific orders would pass',()=>{
  const [p,d]=fixture()
  const first=d.runs.splice(0,2)
  d.runs.splice(2,0,...first)
  assert.throws(()=>grid(p,d),/position 1/)
})

test('reject duplicate, skipped, reversed, rewritten and mislabeled attempts',()=>{
  for(const change of [
    rows=>rows.pop(),rows=>rows.push(rows[0]),rows=>rows.splice(2,2,...rows.slice(0,2)),
    rows=>rows.splice(0,2,rows[1],rows[0]),rows=>rows[3].round++,
    rows=>rows[4].pair++,rows=>rows[5].delayMs++,rows=>rows[6].confirmed=500,
    rows=>rows[7].extra='unrecognized',
    rows=>{
      const first=rows[0]
      const later=rows.findIndex(x=>x.app===first.app&&x.delayMs===first.delayMs&&x.round!==first.round)
      assert.ok(later>0)
      ;[rows[0],rows[later]]=[rows[later],rows[0]]
    }
  ]){
    const [p,d]=fixture()
    change(d.runs)
    assert.throws(()=>grid(p,d))
  }
})

test('reject edited plan even when observations match edited rows',()=>{
  const [p,d]=fixture()
  p.schedule.pairs[0].order.reverse()
  d.runs.splice(0,2,d.runs[1],d.runs[0])
  assert.throws(()=>grid(p,d),/Schedule/)
  const [q,e]=fixture()
  q.schedule.strata[0].seed='replacement'
  assert.throws(()=>grid(q,e),/Schedule/)
  const [s,f]=fixture()
  f.extra=true
  assert.throws(()=>grid(s,f))
})

test('failures remain in their assigned delay and drift suppresses only that inference',()=>{
  const [p,d]=fixture(4)
  p.settings.independent=d.independent=true
  const row=d.runs.find(x=>x.delayMs===1000&&x.app==='b')
  const {pair,round,delayMs,app}=row
  d.runs[d.runs.indexOf(row)]={pair,round,delayMs,app,sent:1020,failure:'missing'}
  const out=grid(p,d)
  assert.equal(out.completeDelayCycles,false)
  assert.deepEqual(out.withheldAt,[1000])
  assert.equal(out.results[1].b.attempted,4)
  assert.equal(out.results[1].b.accepted,3)
  assert.equal(out.results[1].paired.aOnly,1)
  assert.equal(out.results[1].inference,null)
  assert.ok(out.results[0].inference&&out.results[2].inference)
})
