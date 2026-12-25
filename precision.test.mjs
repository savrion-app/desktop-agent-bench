import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import test from 'node:test'
import { fileURLToPath } from 'node:url'
import { precision, probabilityOfMiss, zeroMissUpper95 } from './precision.mjs'
import { pairedBinary } from './paired-binary.mjs'

const example={target:0.01,missRate:0.005,chance:0.90}

test('separate requirements, one balanced design and two launches per pair',()=>{
  const result=precision(example)
  assert.deepEqual([result.forBound,result.forDetection,result.pairs,result.perOrder,result.launches],[299,460,460,230,920])
  assert(Math.abs(result.detectionProbability-0.9003179081820252)<1e-14)
  assert(Math.abs(result.upper95IfZero-0.006491301346820822)<1e-14)
  const observed=pairedBinary(Array.from({length:result.pairs},(_,i)=>({a:true,b:true,first:i%2?'a':'b'})),'check')
  assert.equal(result.upper95IfZero,observed.a.zeroMissUpper95)
  assert.equal(result.upper95IfZero,observed.b.zeroMissUpper95)
  assert.equal(observed.ci95,null)
})

test('inverse binomial identity and rounding to balanced order',()=>{
  const {forBound,forDetection,pairs}=precision({target:0.01,missRate:0.01,chance:0.95})
  assert.equal(forBound,299)
  assert.equal(forDetection,forBound)
  assert.equal(pairs,300)
  assert.equal(precision({target:.95,missRate:.5,chance:.875}).forDetection,3)
})

test('minimal sample counts satisfy different assumed rates and goals',()=>{
  for(const target of [.1,.02,.00001]){
    for(const missRate of [.6,.005,1e-9]){
      for(const chance of [.3,.5,.9,.99]){
        const {forBound:n,forDetection:m,pairs}=precision({target,missRate,chance})
        assert(zeroMissUpper95(n)<=target && zeroMissUpper95(n-1)>target)
        assert(probabilityOfMiss(m,missRate)>=chance)
        if(m>1) assert(probabilityOfMiss(m-1,missRate)<chance)
        assert.equal(pairs%2,0)
        assert(pairs>=Math.max(n,m) && pairs<Math.max(n,m)+2)
      }
    }
  }
})

test('rare events and near-one probabilities avoid cancellation',()=>{
  assert.equal(probabilityOfMiss(100,0),0)
  assert.equal(probabilityOfMiss(100,1),1)
  assert(Math.abs(probabilityOfMiss(100,1e-20)-1e-18)<1e-32)
  const chance=1-2**-53
  const result=precision({...example,missRate:.01,chance})
  assert.equal(result.forDetection,Math.ceil(Math.log1p(-chance)/Math.log1p(-.01)))
})

test('reject invalid fractions, malformed counts and unsafe launch counts',()=>{
  for(const bad of [null,undefined,NaN,Infinity,-.1,0,1,1.1,'0.5']){
    for(const field of Object.keys(example)) assert.throws(()=>precision({...example,[field]:bad}))
  }
  for(const n of [0,-1,1.2,2**53,NaN]) {
    assert.throws(()=>zeroMissUpper95(n))
    assert.throws(()=>probabilityOfMiss(n,.1))
  }
  assert.throws(()=>probabilityOfMiss(5,-1))
  assert.throws(()=>precision({...example,missRate:1e-20}),/safe integer/)
  assert.throws(()=>precision({...example,target:1e-20}),/safe integer/)
})

test('CLI returns the plan and rejects percentages',()=>{
  const cli=(...args)=>spawnSync(process.execPath,[fileURLToPath(new URL('./precision.mjs',import.meta.url)),...args],
    {encoding:'utf8',windowsHide:true})
  const ok=cli('0.01','0.005','0.90')
  assert.equal(ok.status,0,ok.stderr)
  assert.deepEqual(JSON.parse(ok.stdout),precision(example))
  for(const bad of [cli('1%','0.5%','90%'),cli('1','0.5','90'),cli('1')]){
    assert.equal(bad.status,1)
    assert.equal(bad.stdout,'')
  }
})
