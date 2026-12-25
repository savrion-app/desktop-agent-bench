import test from 'node:test'
import assert from 'node:assert/strict'
import { fixture } from './fixtures.mjs'
import { plan, run, verify, cli } from './switching.mjs'

function trace(size) {
  const {steps,targets}=plan(size)
  return {version:1,size,loaded:size,observations:steps.map(({step,before,after,append},i)=>{
    const {id,title,user,assistant}=targets[i%2]
    const frames=draft=>Array.from({length:2},()=>({selected:id,title,user,assistant,draft,focused:true,editable:true,sent:0}))
    return {step,before:frames(before),after:append?frames(after):null}
  })}
}

test('identical actions and visible markers at both sizes',()=>{
  const small=plan(5), large=plan(5000)
  assert.deepEqual({...small,size:5000},large)
  const loaded=fixture(5000).chats
  for (const [i,t] of large.targets.entries()) {
    const c=loaded[i]
    assert.deepEqual(t,{id:c.id,title:c.title,user:c.messages.at(-2).text,assistant:c.messages.at(-1).text})
  }
  assert.deepEqual(small.steps.map(x=>x.select),[1,2,1,2,1,2,1].map(n=>'chat-000'+n))
  for (const size of [5,5000]) assert.equal(verify(trace(size)).ok,true)
  for (const n of [100,0,'5',null,Infinity]) assert.throws(()=>plan(n))
})

test('independent synthetic keyboard adapter restores two drafts and checks each frame',async()=>{
  for (const size of [5,5000]) {
    const chats=fixture(5).chats
    const drafts=new Map()
    let active, reads=0, selections=0
    const result=await run(size,{
      loaded:()=>size,
      select(id){active=chats.find(c=>c.id===id);selections++},
      type(text){drafts.set(active.id,(drafts.get(active.id)??'')+text)},
      nextFrame(){
        reads++
        return {selected:active.id,title:active.title,user:active.messages[6].text,assistant:active.messages[7].text,
          draft:drafts.get(active.id)??'',focused:true,editable:true,sent:0}
      }
    })
    assert.equal(result.ok,true)
    assert.equal(reads,22)
    assert.equal(selections,7)
    assert.deepEqual([...drafts.values()],['Check the blue tiles. Add row A.','Measure the green tiles. Add row B.'])
  }
})

test('a stale frame, mixed transcript or draft, bad focus and submission each fail independently',()=>{
  for(const [field,value,reason] of [
    ['selected','chat-0002','wrong-chat'],['title','Grid study 2','wrong-title'],
    ['user',plan(5).targets[1].user,'wrong-history'],['assistant',plan(5).targets[1].assistant,'wrong-history'],
    ['draft','Measure the green tiles. Add row B.','wrong-draft'],['draft','','wrong-draft'],
    ['focused',false,'no-focus'],['editable',false,'not-editable'],['sent',1,'sent-message']
  ]) {
    const x=trace(5000)
    x.observations[4].before[1][field]=value
    assert.deepEqual(verify(x).failures,[{step:5,checkpoint:'before',frame:2,reasons:[reason]}])
  }
  const x=trace(5)
  x.observations[2].after[0].draft+=' '
  assert.equal(verify(x).failures[0].checkpoint,'after')
  x.loaded=5000
  assert.equal(verify(x).failures[0].reasons[0],'wrong-history-size')
})

test('abort before typing into another pane, even if adapter reuses a frame object',async()=>{
  const first=trace(5).observations[0].before[0]
  let count=0
  const result=await run(5,{
    loaded:()=>5,select(){},type(){assert.fail('typed after invalid focus')},
    nextFrame(){first.focused=++count!==1;return first}
  })
  assert.deepEqual(result.failures,[{step:1,checkpoint:'before',frame:1,reasons:['no-focus']}])
  assert.equal((await run(5000,{loaded:()=>5})).ok,false)
})

test('reject incomplete, reordered, extra and mistyped evidence',()=>{
  for(const change of [
    x=>x.observations.pop(),
    x=>x.observations.reverse(),
    x=>x.observations[0].before.pop(),
    x=>x.observations[1].after=null,
    x=>x.observations[5].after=[],
    x=>x.observations[2].after[1].sent=-1,
    x=>x.observations[1].before[0].focused=1,
    x=>x.observations[1].before[0].path='unexpected',
    x=>x.version=2
  ]) {
    const x=trace(5)
    change(x)
    assert.throws(()=>verify(x),TypeError)
  }
})

test('CLI reports distinct outcomes without echoing observed text or parser messages',()=>{
  function invoke(args,read) {
    let out='',err=''
    const status=cli(args,read,s=>{out+=s},s=>{err+=s})
    assert.doesNotMatch(out+err,/secret-marker/)
    return {out,err,status}
  }
  assert.deepEqual(JSON.parse(invoke(['plan','5']).out),plan(5))
  const x=trace(5)
  assert.equal(invoke(['check'],()=>x).status,0)
  x.observations[0].after[1].draft='secret-marker'
  assert.equal(invoke(['check'],()=>x).status,1)
  assert.equal(invoke(['check'],()=>{throw Error('secret-marker')}).status,2)
  assert.equal(invoke(['plan','05']).status,2)
})
