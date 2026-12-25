import {test} from 'node:test'
import assert from 'node:assert/strict'
import {evaluate,safeguards} from './input-gate.mjs'

const surface = () => ({
  ...Object.fromEntries(safeguards.map(k=>[k,true])),
  role:'agent-draft', candidates:1, setup:false, signin:false, project:false,
  modal:false, skip:false, later:false
})
const event = (kind,at,extra={}) => ({kind,at,...extra})
const windowSeen=event('window',100)
const offer=(changes={},at=1000)=>event('opportunity',at,{surface:{...surface(),...changes}})
const cleanup=()=>event('cleanup',3100,{discarded:true,exited:true,noPending:true})
const one=event('one',1030), restore=event('restored',1100), confirm=event('confirm-one',1530)
const end=event('deadline',3000)
const trace=events=>({synthetic:true,delay:1000,tolerance:20,deadline:3000,events})
const complete=(...events)=>trace([windowSeen,offer(),...events,end,cleanup()])
const valid=()=>complete(one,restore,confirm)
const rejected=(t,reason,count=1)=>{
  const r=evaluate(t)
  assert.equal(r.accepted,false)
  assert.equal(r.byOneSecond,false)
  assert.equal(r.outcome,reason)
  assert.equal(r.dispatches,count)
  return r
}

test('discovery alone cannot authorize an opportunity for any listed product',()=>{
  const discovery=[
    {role:'focusable-edit',writable:null}, // Savrion edit is a hint
    {setup:true,skip:true}, // T3
    {later:true,project:true}, // Orca
    {verifiedBuild:null,noAccounts:null} // unpinned fourth entry
  ]
  for (const change of discovery) {
    const r=rejected(trace([windowSeen,offer(change),cleanup()]),'hold',0)
    assert.ok(r.stop && r.reasons.length)
    assert.equal(r.sent,null)
  }
  assert.deepEqual(evaluate(trace([windowSeen,offer(discovery[2]),cleanup()])).reasons,['project','later'])
})
test('first window alone, no window and empty non-composers fail closed',()=>{
  rejected(trace([windowSeen,cleanup()]),'harness',0)
  rejected(trace([offer(),cleanup()]),'hold',0)
  for(const role of ['login','password','search','terminal','file','editable','unknown'])
    rejected(trace([windowSeen,offer({role}),cleanup()]),'hold',0)
})
test('omitted, false, unknown or string evidence never passes',()=>{
  for (const key of safeguards) for (const value of [false,null,undefined,'true',1]) {
    const attempt=offer({[key]:value})
    if(value===undefined) delete attempt.surface[key]
    rejected(trace([windowSeen,attempt,cleanup()]),'hold',0)
  }
  for(const key of ['setup','signin','project','modal','skip','later'])
    for(const value of [null,true,'false']) rejected(trace([windowSeen,offer({[key]:value}),cleanup()]),'hold',0)
  for(const candidates of [0,2,'1']) rejected(trace([windowSeen,offer({candidates}),cleanup()]),'hold',0)
})
test('retained input by one second differs from input offered at one second',()=>{
  const r=evaluate(valid())
  assert.equal(r.accepted,true)
  assert.equal(r.stop,false)
  assert.equal(r.dispatches,1)
  assert.equal(r.byOneSecond,false)
  assert.deepEqual([r.firstWindow,r.sent,r.observed,r.restored,r.confirmed],[100,1000,1030,1100,1530])
  const early=trace([windowSeen,offer({},750),event('one',960),event('restored',1500),
    event('confirm-one',1510),end,cleanup()])
  assert.ok(evaluate({...early,delay:750}).byOneSecond)
  assert.ok(evaluate(complete(event('inert-child',1010),one,restore,confirm)).accepted)
  assert.ok(evaluate(trace([windowSeen,event('restored',500),offer(),one,confirm,end,cleanup()])).accepted)
})
test('missed, late or unconfirmed input and late restoration',()=>{
  rejected(complete(restore),'missing')
  rejected(complete(restore,event('one',2600)),'timeout')
  rejected(complete(one,restore,event('confirm-one',1529)),'harness')
  rejected(complete(one,confirm,event('restored',1800)),'harness')
  rejected(complete(one),'harness')
  rejected(complete(one,restore,confirm,event('one',3010)),'harness')
  const late=rejected(trace([windowSeen,offer({},1021),one,restore,confirm,end,cleanup()]),'harness')
  assert.equal(late.sent,1021)
  assert.equal(late.stop,true)
})
test('negative evidence survives a later matching field, including after confirmation',()=>{
  for(const [kind,outcome] of [['wrong-target','wrong-target'],['duplicate','duplicate'],
    ['replaced','overwritten'],['empty','overwritten']]){
    rejected(complete(one,restore,event(kind,1200),event('one',1300),confirm),outcome)
    rejected(complete(one,restore,confirm,event(kind,2000)),outcome)
  }
})
test('simulated queue or submission is a stop even after confirmation',()=>{
  for(const kind of ['queued','submitted']) {
    const r=rejected(trace([windowSeen,offer(),one,restore,confirm,event(kind,2000),cleanup()]),'submitted')
    assert.ok(r.stop)
  }
})
test('crash, observer gaps, identity loss and repeated requests cannot pass',()=>{
  const crash=rejected(trace([event('crash',100),cleanup()]),'crash',0)
  assert.equal(crash.sent,null)
  for(const kind of ['gap','owner-lost'])
    rejected(trace([windowSeen,offer(),one,event(kind,1090),cleanup()]),'harness')
  rejected(complete(offer(),one,restore,confirm),'harness')
  rejected(trace([windowSeen,offer({setup:true}),offer(),cleanup()]),'harness',0)
  rejected(trace([windowSeen,one,offer(),cleanup()]),'harness',0)
})
test('cleanup must prove discard, exit and no pending work, including missing cleanup',()=>{
  for(const key of ['discarded','exited','noPending']){
    const data=valid()
    data.events.at(-1)[key]=false
    const r=rejected(data,'harness')
    assert.ok(r.stop && !r.clean && r.reasons.includes('cleanup'))
  }
  const data=valid()
  data.events.pop()
  rejected(data,'harness')
  rejected(trace([...valid().events,cleanup()]),'harness')
})
test('malformed clocks, free text and non-synthetic traces fail without echoing input',()=>{
  for(const change of [{delay:-1},{tolerance:Infinity},{deadline:1520},{events:null},
    {synthetic:false},{extra:'FAKE_PRIVATE'}]) rejected({...valid(),...change},'harness',0)
  rejected(complete(restore,one,confirm),'harness')
  const result=rejected(trace([windowSeen,offer({label:'FAKE_PRIVATE'}),cleanup()]),'hold',0)
  assert.doesNotMatch(JSON.stringify(result),/FAKE_PRIVATE/)
})

test('earlier errors never hide incomplete observation or a submission incident',()=>{
  const data=trace([windowSeen,offer(),one,event('duplicate',1200),cleanup()])
  assert.equal(rejected(data,'harness').stop,true)
  const incident=trace([windowSeen,offer(),one,event('submitted',1500),{...cleanup(),noPending:false}])
  const result=rejected(incident,'harness')
  assert.ok(result.unsafeSubmission && result.stop)
  rejected(complete(one,restore,event('inert-child',1250),confirm),'harness')
  rejected(complete(one,event('duplicate',1100)),'harness')
})

test('late crash after missed opportunity cannot stand in for a valid dispatch',()=>{
  const late=rejected(trace([windowSeen,event('crash',2900),cleanup()]),'harness',0)
  assert.ok(late.stop)
  rejected(trace([windowSeen,event('crash',1020),cleanup()]),'crash',0)
})
test('submission evidence survives earlier invalid transitions or a completed deadline',()=>{
  for(const start of [[windowSeen],[windowSeen,offer({setup:true})],
    [windowSeen,offer(),event('gap',1150)],[windowSeen,offer(),one,restore,confirm,end]]) {
    for(const kind of ['queued','submitted']) {
      const result=evaluate(trace([...start,event(kind,3050),cleanup()]))
      assert.ok(!result.accepted && result.stop && result.unsafeSubmission)
    }
  }
  for(const started of [[windowSeen],[windowSeen,offer({setup:true})]]) {
    const result=evaluate(trace([...started,event('queued',1010),cleanup()]))
    assert.ok(result.unsafeSubmission && result.stop)
  }
})
test('containment failures stop independently of the first error',()=>{
  for(const events of [[event('wrong-target',1010),restore],
    [one,event('duplicate',1040),restore,event('wrong-target',1200)]]){
    const result=evaluate(complete(...events))
    assert.ok(result.stop && !result.accepted)
  }
  rejected(complete(event('inert-child',1010),event('inert-child',1011),one,restore,confirm),'harness')
})
test('planned and actual timing survive a wide tolerance',()=>{
  const result=evaluate({...complete(event('one',1000),restore,confirm),delay:2000,tolerance:1000,deadline:4000,
    events:[windowSeen,offer(),event('one',1000),restore,confirm,event('deadline',4000),event('cleanup',4100,cleanupFlags())]})
  function cleanupFlags(){return {discarded:true,exited:true,noPending:true}}
  assert.deepEqual([result.delay,result.tolerance,result.sent,result.byOneSecond],[2000,1000,1000,true])
})

import {spawnSync} from 'node:child_process'
import {readFileSync} from 'node:fs'
import {fileURLToPath} from 'node:url'
const file=fileURLToPath(new URL('./input-gate-example.json',import.meta.url))
const script=fileURLToPath(new URL('./input-gate-cli.mjs',import.meta.url))
const source=readFileSync(file,'utf8')
function invoke(input,path='-'){
  return spawnSync(process.execPath,[script,path],{input,encoding:'utf8',windowsHide:true})
}
test('example matches the API and supports files and UTF-8 stdin',()=>{
  const expected={syntheticOnly:true,...evaluate(JSON.parse(source))}
  assert.equal(expected.accepted,true)
  assert.equal(expected.byOneSecond,false)
  for(const result of [invoke('',file),invoke('\ufeff'+source)]) {
    assert.equal(result.status,0,result.stderr)
    assert.deepEqual(JSON.parse(result.stdout),expected)
  }
})
test('unverified or blocked input yields a withheld result with no observed text',()=>{
  const data=JSON.parse(source)
  data.events[1].surface.role='synthetic-private-marker'
  data.events=[...data.events.slice(0,2),data.events.at(-1)]
  const result=invoke(JSON.stringify(data))
  assert.equal(result.status,2)
  assert.equal(JSON.parse(result.stdout).outcome,'hold')
  assert.doesNotMatch(result.stdout+result.stderr,/synthetic-private-marker/)
})
test('reject ambiguous JSON, malformed bytes and unreadable files without echoing details',()=>{
  for(const result of [
    invoke(source.replace('"delay": 1000','"del\\u0061y":200,"delay":1000')),
    invoke(source.replace('"noIME":true','"noIME":false,"noIME":true')),
    invoke(source.replace('"tolerance": 20','"tolerance": 1e-500')),
    invoke(Buffer.from([0xff,0xfe])),invoke('{"synthetic-private-marker":'),
    invoke('',file+'/synthetic-private-marker')
  ]){
    assert.equal(result.status,1)
    assert.equal(result.stdout,'')
    assert.doesNotMatch(result.stderr,/synthetic-private-marker/)
  }
})
