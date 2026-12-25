import { test } from 'node:test'
import assert from 'node:assert/strict'
import { plan } from './order.mjs'
import { schedule } from './delays.mjs'

test('filtering by delay reproduces the exact order plan with the published seed', () => {
  for (const n of [2,3,4,5,6,7]) for (const seed of ['01','host/2','🧪']) {
    const grid = Array.from({length:n}, (_,i) => i*250)
    const rounds = 4*n
    const s = schedule(rounds,seed,grid)
    assert.equal(s.pairs.length,rounds*n)
    assert.equal(s.completeDelayCycles,true)
    assert.deepEqual(s.strata.map(t=>t.delayMs),grid)
    assert.equal(new Set(s.strata.map(t=>t.seed)).size,n)
    for (const t of s.strata) {
      const rows = s.pairs.filter(p => p.delayMs===t.delayMs)
      assert.deepEqual(rows.map(p=>p.order),plan(rounds,t.seed,['a','b']))
      assert.deepEqual(rows.map(p=>p.round),Array.from({length:rounds},(_,i)=>i+1))
      for (let i=0;i<rounds;i+=2)
        assert.deepEqual(rows[i].order.slice().reverse(),rows[i+1].order)
      for (let j=0;j<n;j++)
        assert.equal(rows.filter(p=>(p.pair-1)%n===j).length,rounds/n)
    }
    const waves = plan(rounds,s.interleaveSeed,grid.map(String))
    for (const [i,p] of s.pairs.entries()) {
      assert.equal(p.pair,i+1)
      assert.equal(p.round,Math.floor(i/n)+1)
      assert.equal(p.delayMs,Number(waves[p.round-1][i%n]))
    }
  }
})

test('canonical grid, immutable inputs and stable per-delay seed across grid changes', () => {
  const grid=Object.freeze([1250,750,1000])
  const s=schedule(8,'demo',grid)
  assert.deepEqual(s,schedule(8,'demo',[1000,1250,750]))
  assert.equal(s.completeDelayCycles,false)
  assert.equal(s.delayCycle,6)
  assert.deepEqual(s.strata[1],{delayMs:1000,seed:'demo/pair/1000'})
  assert.deepEqual(s.pairs,schedule(12,'demo',grid).pairs.slice(0,24))
  const paired=t=>t.pairs.filter(p=>p.delayMs===1000).map(p=>p.order)
  assert.deepEqual(paired(s),paired(schedule(8,'demo',[1000,2000])))
})

test('reject malformed seeds, unbalanced pair counts and ambiguous delay grids', () => {
  for (const rounds of [0,1,3,2.5,NaN,'2']) assert.throws(()=>schedule(rounds,'s',[0,1]))
  for (const seed of ['',null,' s','x\ny']) assert.throws(()=>schedule(2,seed,[0,1]))
  for (const grid of [null,[],[1],[2,2],[0,-1],[0,1.1],[0,'1'],[0,Infinity],[0,,1]])
    assert.throws(()=>schedule(2,'s',grid))
})
