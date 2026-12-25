import test from 'node:test'
import assert from 'node:assert/strict'
import { verify,group,run,cli } from './matched-check.mjs'
import { demonstrate,syntheticTrace } from './matched-demo.mjs'
import { plan as defaultPlan,verify as verifyDefault } from './switching.mjs'

const small=await syntheticTrace(5),large=await syntheticTrace(5000)
function defaultTrace(){
  const {size,loaded,observations}=structuredClone(small)
  const {targets}=defaultPlan(size)
  for (const [i,row] of observations.entries()) {
    delete row.rank
    const {title,user,assistant}=targets[i%2]
    for (const frame of [...row.before,...(row.after??[])]) Object.assign(frame,{title,user,assistant})
  }
  return {version:1,size,loaded,observations}
}

test('default and matched traces cannot cross either verifier',()=>{
  const base=defaultTrace()
  assert.equal(verifyDefault(base).ok,true)
  assert.equal(verify(small).ok,true)
  assert.throws(()=>verify(base))
  assert.throws(()=>verifyDefault(small))
  assert.throws(()=>group([small,base]))
  const relabeled={...small,observations:base.observations.map((row,i)=>({...row,rank:small.observations[i].rank}))}
  assert.deepEqual(verify(relabeled).failures[0].reasons,['wrong-title','wrong-history'])
  assert.equal(verifyDefault({...base,observations:small.observations.map(({rank,...row})=>row)}).ok,false)
})

test('group accepts only one fixture size and digest, retaining failures',()=>{
  assert.throws(()=>group([small,large]))
  assert.throws(()=>group([small]))
  assert.throws(()=>group([large,{...large,historySha256:small.historySha256}]))
  assert.throws(()=>verify({...small,version:1}))
  assert.throws(()=>verify({...small,size:100}))
  const wrong=structuredClone(large)
  wrong.observations[5].before[0].draft='synthetic-canary'
  assert.deepEqual(group([large,wrong]),{version:large.version,size:large.size,
    historySha256:large.historySha256,selectionRanks:[1,2,1,2,1,2,1],attempts:2,passed:1})
})

test('bad loaded count or rank stops the adapter before selecting',async()=>{
  const {version,historySha256}=small
  const inventory=()=>({version,historySha256,loaded:4,loadedMessages:40,neutralStart:true,ranks:[5,4]})
  const result=await run(5,{inventory})
  assert.deepEqual(result.failures,[{step:0,reasons:['wrong-history-size','wrong-rank']}])
  await assert.rejects(run(5000,{inventory}))
})

test('reject truncated histories and already-open targets, separate dynamic rank schedules',()=>{
  assert.deepEqual(verify({...large,loadedMessages:39999}).failures,[{step:0,reasons:['wrong-message-count']}])
  assert.deepEqual(verify({...large,neutralStart:false}).failures,[{step:0,reasons:['target-already-open']}])
  const moved=structuredClone(large)
  for (const row of moved.observations.slice(1)) row.rank=2
  assert.equal(verify(moved).ok,true)
  assert.throws(()=>group([large,moved]))
  assert.deepEqual(group([moved,moved]).selectionRanks,[1,2,2,2,2,2,2])
})

test('exact observations required and operational errors remain distinguishable',()=>{
  const broken=structuredClone(small)
  Object.assign(broken.observations[0].before[1],{focused:false,editable:false,sent:1,selected:'chat-0002'})
  assert.deepEqual(verify(broken).failures,[{step:1,checkpoint:'before',frame:2,
    reasons:['wrong-chat','no-focus','not-editable','sent-message']}])
  for (const modify of [
    x=>x.observations.reverse(), x=>x.observations.pop(),
    x=>x.observations[4].after=[],x=>x.observations[0].before[0].sent=-1,
    x=>x.observations[2].after.pop(),x=>x.observations[3].before[1].path='synthetic-canary',
    x=>x.ranks=[1],x=>x.loaded='5'
  ]) {
    const t=structuredClone(small)
    modify(t)
    assert.throws(()=>verify(t))
  }
})

test('CLI validates UTF-8, duplicate names, summary privacy and exit codes',()=>{
  function invoke(input,mode='check') {
    let output=''
    const status=cli([mode],()=>Buffer.from(input),s=>{output+=s},s=>{output+=s})
    assert.doesNotMatch(output,/synthetic-canary|Grid study|tiles|chat-000/)
    return status
  }
  const raw=JSON.stringify(small)
  assert.equal(invoke(raw),0)
  assert.equal(invoke(raw.replace('Grid study','synthetic-canary')),1)
  assert.equal(invoke(raw.replace('"loaded":5','"lo\\u0061ded":4,"loaded":5')),2)
  assert.equal(invoke(raw.replace('"sent":0','"sent":2,"sent":0')),2)
  assert.equal(invoke('synthetic-canary'),2)
  assert.equal(invoke(Buffer.from([0xff])),2)
  assert.equal(invoke(JSON.stringify([large,large]),'group'),0)
  assert.equal(invoke(JSON.stringify([large,small]),'group'),2)
  assert.equal(invoke(JSON.stringify([large,{...large,ranks:[2,1]}]),'group'),1)
})

test('fake demo exercises both sizes and stops on a late overwrite',async()=>{
  const result=await demonstrate()
  assert.equal(result.productMeasured,false)
  assert.deepEqual(result.cases.map(c=>[c.size,c.ok,c.frames,c.edits]),[
    [5,true,22,4],[5,false,10,2],[5000,true,22,4],[5000,false,10,2]
  ])
  assert.ok(result.cases.every(c=>c.expectedBehavior))
  assert.doesNotMatch(JSON.stringify(result),/Grid study|tiles|chat-000/)
})

test('a known first-frame failure stops before another read or edit',async()=>{
  const {size,observations,...inventory}=small
  for (const [checkpoint,change,reasons] of [
    ['before',{sent:1},['sent-message']],
    ['after',{draft:'synthetic-overwrite',sent:1},['wrong-draft','sent-message']]
  ]) {
    const samples=checkpoint==='before'?[]:[...observations[0].before]
    samples.push({...observations[0][checkpoint][0],...change})
    let edits=0,reads=0,selections=0
    const result=await run(size,{
      inventory:()=>inventory,rank:()=>1,select(){selections++},type(){edits++},
      nextFrame(){
        if (reads===samples.length) throw Error('next frame unavailable')
        return samples[reads++]
      }
    })
    assert.equal(result.ok,false)
    assert.deepEqual(result.failures,[{step:1,checkpoint,frame:1,reasons}])
    assert.equal(selections,1)
    assert.equal(reads,samples.length)
    assert.equal(edits,checkpoint==='before'?0:1)
  }
})

test('an unavailable second observation after a valid first remains incomplete',async()=>{
  const {size,observations,...inventory}=small
  let reads=0
  await assert.rejects(run(size,{
    inventory:()=>inventory,rank:()=>1,select(){},type(){assert.fail('unexpected edit')},
    nextFrame(){
      if (reads++) throw Error('next frame unavailable')
      return observations[0].before[0]
    }
  }),/next frame unavailable/)
})

test('check and group reject rounded and noncanonical numeric tokens',()=>{
  const raw=JSON.stringify(small)
  const status=(mode,text)=>cli([mode],()=>Buffer.from(text),()=>{},()=>{})
  for (const token of ['1e-500','-1e-500','0.0','-0','1.00000000000000001','9007199254740992']) {
    const bad=raw.replace('"sent":0','"sent":'+token)
    assert.notEqual(raw,bad)
    assert.equal(status('check',bad),2)
    assert.equal(status('group','['+raw+','+bad+']'),2)
  }
  assert.equal(status('check',raw.replace('"loaded":5','"loaded":5.0000000000000001')),2)
  assert.equal(status('check',raw.replace('"sent":0','"sent":1')),1)
  assert.equal(status('check',raw.replace('Grid study','1e-500')),1)
  assert.equal(status('check',raw),0)
})
