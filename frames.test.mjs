import {test} from 'node:test'
import assert from 'node:assert/strict'
import {spawnSync} from 'node:child_process'
import {fileURLToPath} from 'node:url'
import {readFileSync} from 'node:fs'
import {frames} from './frames.mjs'
import {parseInput} from './report.mjs'

const trace=(timestampsMs,hz=100,endMs=timestampsMs.at(-1)??100)=>({
  source:'presentation',startMs:0,endMs,segments:[{hz,timestampsMs}]
})

test('one missed refresh gives one estimated slot across fixed rates',()=>{
  for (const hz of [59.94,60,90,120,144,240]){
    const r=frames(trace([0,1,2,4,5].map(i=>1000*i/hz),hz))
    assert.deepEqual(r.estimate,{stutterIntervals:1,longestStutterStreak:1,missedSlots:1,missedFraction:0.2})
    assert(!r.incomplete)
  }
})

test('retain long stalls unless the recorder declares a boundary',()=>{
  const data=trace([0,10,30,60,70,120,220,1220])
  const copy=structuredClone(data)
  const r=frames(data)
  assert.deepEqual(data,copy)
  assert.equal(r.intervalCount,7)
  assert.equal(r.estimate.missedSlots,115)
  assert.equal(r.estimate.longestStutterStreak,3)
  assert.equal(r.atLeast50Ms,3)
  assert.equal(r.atLeast100Ms,2)
  assert.equal(r.timeIn50MsIntervals,1150)
  assert.equal(r.intervalMs.max,1000)
  assert.equal(r.coverage,1)
  assert(!r.incomplete)
})

test('known gaps are explicit and break streaks without fabricating drops',()=>{
  for(const boundary of ['capture-gap','hidden','refresh-change']){
    const data=trace([0,20],100,1040)
    data.segments.push({boundary,hz:100,timestampsMs:[1020,1040]})
    const r=frames(data)
    assert(r.incomplete)
    assert.deepEqual(r.gaps,[{boundary,ms:1000,long:true}])
    assert.equal(r.estimate,null)
    assert.deepEqual(r.segments.map(s=>s.estimate.longestStutterStreak),[1,1])
    assert.deepEqual(r.segments.map(s=>s.estimate.missedSlots),[1,1])
    assert.equal(r.observedMs,40)
    assert.equal(r.coverage,40/1040)
  }
})

test('short refresh transitions exclude only the unclassified interval',()=>{
  const data=trace([0,10,20],100,35)
  data.segments.push({boundary:'refresh-change',hz:200,timestampsMs:[25,30,35]})
  const r=frames(data)
  assert.equal(r.estimate.missedSlots,0)
  assert.equal(r.intervalCount,4)
  assert.equal(r.intervalMs.median,7.5)
  assert(!r.incomplete)
  data.segments[1].hz=null
  const unknown=frames(data)
  assert.equal(unknown.estimate,null)
  assert.equal(unknown.segments[1].estimate,null)
  assert.equal(unknown.segments[0].estimate.missedSlots,0)
  assert.equal(unknown.intervalMs.max,10)
})

test('half slots have ambiguous rounding',()=>{
  const data=trace([0,14,20,35,40])
  data.source='callback'
  assert.equal(frames(data).estimate,null)
  assert(frames(data).slotAmbiguity)
  assert.equal(frames(data).source,'callback')
})

test('unobserved edges and empty captures cannot masquerade as smooth runs',()=>{
  for(const ts of [[],[20],[0,10],[90,100]]){
    const r=frames(trace(ts,100,100))
    assert(r.incomplete)
    assert.equal(r.estimate,null)
    assert.equal(r.coverage,ts.length<2?0:0.1)
  }
  const data=trace([11,21,31],100,37)
  data.startMs=10
  const r=frames(data)
  assert.equal(r.leadingMs,1)
  assert.equal(r.trailingMs,6)
  assert(!r.incomplete)
})

test('independent limits catch a clipped trace with a rewritten end',()=>{
  const data=trace([0,10,20])
  const capture={startMs:0,endMs:1000,complete:true,resolutionMs:0.1}
  assert.equal(frames(data).windowVerified,null)
  for (const evidence of [capture,{...capture,endMs:20,complete:false}]) {
    const r=frames(data,evidence)
    assert(r.incomplete)
    assert.equal(r.windowVerified,false)
    assert.equal(r.estimate,null)
  }
  assert.equal(frames(data,{...capture,endMs:20}).windowVerified,true)
  assert.throws(()=>frames(data,{...capture,resolutionMs:-1}))
})

test('fixed cadence, drift and half slots at common display rates',()=>{
  for (const hz of [60,120,144]) {
    const fixed=step=>trace(Array.from({length:101},(_,i)=>i*step*1000/hz),hz)
    assert.equal(frames(fixed(hz/12)).estimate.missedSlots,100*(hz/12-1))
    assert(frames(fixed(1.4)).cadenceMismatch)
    assert.equal(frames(fixed(1.4)).estimate,null)
    assert(frames(fixed(1.5)).slotAmbiguity)
    assert.equal(frames(fixed(1.5)).estimate,null)
  }
})

test('nominal threshold counts tolerate floating error and flag uncertain intervals',()=>{
  const data=trace(Array.from({length:101},(_,i)=>(3*i+1)*1000/60),60)
  assert.equal(frames(data).atLeast50Ms,100)
  assert.equal(frames(data).near50Ms,100)
  const coarse=frames(trace([0,14,63,162]),{startMs:0,endMs:162,complete:true,resolutionMs:2})
  assert(coarse.slotAmbiguity)
  assert.equal(coarse.estimate,null)
  assert.equal(coarse.near50Ms,1)
  assert.equal(coarse.near100Ms,1)
})

test('capture edges include rounding uncertainty and drift cannot cancel later',()=>{
  for (const hz of [60,120,144]) {
    const r=frames(trace([0,1000/hz],hz,2500/hz))
    assert(r.incomplete)
    assert.equal(r.estimate,null)
  }
  const capture={startMs:0,endMs:24,complete:true,resolutionMs:2}
  assert(frames(trace([0,10],100,24),capture).incomplete)
  const ts=Array.from({length:201},(_,i)=>i<=100?6*i:600+14*(i-100))
  assert(frames(trace(ts)).cadenceMismatch)
  assert.equal(frames(trace([0,0.001],100,14)).estimate,null)
})

test('strict timestamps, rates, bounds and field names',()=>{
  for(const ts of [[1,1],[2,1],[-1,10],[0,101],[0,'1'],[0,null],[0,Infinity],[0,NaN],Array(2)]){
    assert.throws(()=>frames(trace(ts,100,100)))
  }
  for(const rate of [0,-60,NaN,Infinity,'60',Number.MIN_VALUE,Number.MAX_VALUE]){
    assert.throws(()=>frames(trace([0,10],rate)))
  }
  for(const patch of [{segments:[]},{endMs:0},{startMs:5},{source:'fps'},{extra:0}]){
    assert.throws(()=>frames({...trace([0,10]),...patch}))
  }
  for(const segment of [{hz:100,timestampsMs:[20,30]},{boundary:'hidden',hz:100,timestampsMs:[10,30]}]){
    const d=trace([0,10],100,30)
    d.segments.push(segment)
    assert.throws(()=>frames(d))
  }
})

test('offline CLI handles the documented example, missing samples and malformed text',()=>{
  const text=readFileSync(new URL('./FRAMES.md',import.meta.url),'utf8').split('```json')[1].split('```')[0]
  const file=fileURLToPath(new URL('./frames.mjs',import.meta.url))
  const cli=input=>spawnSync(process.execPath,[file,'-'],{input,encoding:'utf8',windowsHide:true})
  const ok=cli(text)
  assert.equal(ok.status,0,ok.stderr)
  assert.deepEqual(JSON.parse(ok.stdout),frames(parseInput(text)))
  assert.equal(cli(JSON.stringify(trace([]))).status,2)
  const bad=cli('{"sampleLabel":1,"sampleLabel":2}')
  assert.equal(bad.status,1)
  assert(!bad.stderr.includes('sampleLabel'))
  assert.equal(bad.stdout,'')
})
