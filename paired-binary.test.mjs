import test from 'node:test'
import assert from 'node:assert/strict'
import { pairedBinary } from './paired-binary.mjs'

const pair=(a,b,first='a')=>({a,b,first})
const run=pairs=>pairedBinary(pairs,'trial-1')

test('all four outcomes stay in the denominator with correct B minus A orientation',()=>{
  const result=run([pair(true,true),pair(true,false),pair(false,false,'b'),pair(false,true,'b'),pair(false,true,'b')])
  assert.deepEqual([result.n,result.both,result.neither,result.aOnly,result.bOnly,result.discordant],[5,1,1,1,2,3])
  assert.equal(result.delta,0.2)
  assert.deepEqual(result.a,{accepted:2,attempted:5,rate:0.4,zeroMissUpper95:null})
  assert.deepEqual(result.b,{accepted:3,attempted:5,rate:0.6,zeroMissUpper95:null})
  assert.equal(result.byFirst.a.delta,-0.5)
  assert.equal(result.byFirst.b.delta,2/3)
})

test('exact one-sided zero-miss bound is per arm and order',()=>{
  const pairs=Array.from({length:100},(_,i)=>pair(true,i!==0,i%2?'a':'b'))
  const result=run(pairs)
  assert(Math.abs(result.a.zeroMissUpper95-0.029513049607039932)<1e-14)
  assert(Math.abs((1-result.byFirst.b.a.zeroMissUpper95)**50-0.05)<1e-13)
  assert.equal(result.b.zeroMissUpper95,null)
  assert.equal(result.byFirst.b.b.zeroMissUpper95,null)
  assert.equal(result.byFirst.a.b.zeroMissUpper95,result.byFirst.a.a.zeroMissUpper95)
})

test('too few trials in either order withholds the interval without dropping observations',()=>{
  for(const rows of [[pair(true,false)],[pair(false,true),pair(true,false),pair(true,true,'b')]]){
    const result=run(rows)
    assert.equal(result.ci95,null)
    assert.match(result.withheld,/two independent pairs/)
    assert.equal(result.n,rows.length)
  }
  const result=run([pair(true,false)])
  assert.equal(result.a.zeroMissUpper95,0.95)
  assert.equal(result.byFirst.b.a.rate,null)
  assert.equal(result.byFirst.b.a.zeroMissUpper95,null)
  assert.equal(result.byFirst.b.delta,null)
})

test('constant paired contrasts within each order cannot estimate sampling variation',()=>{
  for(const rows of [
    [pair(true,true),pair(false,false,'b')],
    [pair(true,false),pair(false,true,'b')],
    [pair(true,true),pair(true,true,'b')]
  ]){
    const result=run([...rows,...rows])
    assert.equal(result.ci95,null)
    assert.match(result.withheld,/variation/)
    assert.equal(result.delta,0)
  }
})

test('bootstrap keeps both outcomes together and holds the order sizes fixed',()=>{
  // First stratum contributes Binomial(3, 1/3), second contributes exactly -3.
  // Both extremes exceed 2.5% probability, so exact percentile limits are -3/6 and 0.
  const rows=[pair(false,true),pair(false,false),pair(true,true),...Array(3).fill(pair(true,false,'b'))]
  const result=run(rows)
  assert.equal(result.delta,-1/3)
  assert.equal(result.withheld,null)
  assert.deepEqual(result.ci95,[-0.5,0])
  assert.deepEqual(run(rows.slice().reverse()),result)
  assert.deepEqual(run(rows),result)
})

test('reject malformed seeds, missing data and nonbinary observations',()=>{
  for(const bad of [null,undefined,[],Array(1),[null],['a'],[{}],[pair(1,true)],[pair(true,0)],
    [pair(true,false,'A')],[{...pair(true,true),extra:1}],[{a:false,b:false}]]){
    assert.throws(()=>run(bad),TypeError)
  }
  for(const seed of [null,1,'',undefined,'  ']) assert.throws(()=>pairedBinary([pair(false,false)],seed),TypeError)
})
