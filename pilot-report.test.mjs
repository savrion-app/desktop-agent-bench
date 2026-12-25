import {test} from 'node:test'
import assert from 'node:assert/strict'
import {spawnSync} from 'node:child_process'
import {fileURLToPath} from 'node:url'
import {pilotReport,parsePilot} from './pilot-report.mjs'

// Synthetic numbers only. No Powershell, network, process sampling or live logs.
function example(){
  const Samples=Array.from({length:60},(_,i)=>({
    ElapsedMs:i%2 ? 1100 : 900, ScanMs:2, CpuMs:i%2 ? 1000 : 2000, PrivateCommittedBytes:(60-i)*4096,
  }))
  return {
    product:'savrion',version:'v0.2.0',os:'10.0.26100.0',cores:8,
    firstRootWindowMs:123.75,screenVerified:false,comparable:false,
    trial:{
      Processes:3,RequestedIntervals:60,IntervalMs:1000,BaselineScanMs:4,Samples,
      Failure:null,FailureIndex:null,CpuPercentOneCore:150,MaxPrivateCommittedBytes:60*4096,Eligible:true,
    },
  }
}
function failed(n=3){
  const x=example(), t=x.trial
  t.Samples.length=n
  Object.assign(t,{Eligible:false,Failure:'membership',FailureIndex:n+1,CpuPercentOneCore:null,MaxPrivateCommittedBytes:null})
  return x
}
test('job samples include starts and reject impossible roster growth',()=>{
  const x=example()
  x.accounting='job-v1'
  for(const s of x.trial.Samples) Object.assign(s,{ActiveProcesses:3,NewProcesses:1})
  const result=parsePilot('JOBPILOT '+JSON.stringify(x))
  assert.equal(result.newProcesses,60)
  assert.equal(result.comparable,false)
  x.trial.Samples[1].ActiveProcesses=5
  assert.throws(()=>pilotReport(x))
})
test('CPU and starts are co-occurrences, including zero and incomplete cases',()=>{
  const x=example()
  x.accounting='job-v1'
  for(const [i,s] of x.trial.Samples.entries())
    Object.assign(s,{ActiveProcesses:3,NewProcesses:i===0?2:0})
  const d=pilotReport(x).activity
  assert.deepEqual(d,{intervalsWithStarts:1,cpuMsInStartIntervals:2000,zeroTickIntervals:0,peakIntervalCpuMs:2000})
  for(const s of x.trial.Samples)s.CpuMs=0
  x.trial.CpuPercentOneCore=0
  assert.equal(pilotReport(x).activity.zeroTickIntervals,60)
  Object.assign(x.trial,{Failure:'read',FailureIndex:60,Eligible:false,MaxPrivateCommittedBytes:null,CpuPercentOneCore:null})
  x.trial.Samples.pop()
  assert.equal(pilotReport(x).activity,null)
})
test('weighted CPU, count, elapsed time and median of even endpoints independently computed',()=>{
  const x=example(), raw=JSON.stringify(x), result=pilotReport(x)
  assert.deepEqual(result.metrics,{
    elapsedMs:60000,scanMsIncludingBaseline:124,cpuMs:90000,
    cpuPercentOneCore:150,cpuPercentMachine:18.75,
    medianPrivateCommittedBytes:30.5*4096,maxPrivateCommittedBytes:60*4096,
  })
  assert.equal(result.observedIntervals,60)
  assert.equal(result.processes,3)
  assert.equal(result.comparable,false)
  assert.equal(result.screenVerified,false)
  assert.equal(result.complete,true)
  assert.equal(JSON.stringify(x),raw)
  assert.deepEqual(parsePilot(raw),result)
  assert.deepEqual(parsePilot('\uFEFFPILOT '+raw+'\r\n'),result)
  for(const [product,version] of [['t3','v0.1.17'],['orca','v1.4.323']]){
    assert.equal(pilotReport({...x,product,version}).product,product)
  }
})
test('actual elapsed time can differ from target and changes both CPU denominators',()=>{
  const x=example(), t=x.trial
  t.Samples.at(-1).ElapsedMs+=10.5
  assert.throws(()=>pilotReport(x))
  t.CpuPercentOneCore=9000000/60010.5
  assert.equal(pilotReport(x).metrics.cpuPercentMachine,t.CpuPercentOneCore/8)
})
test('reject inconsistent summaries, malformed values, extra fields and altered study definitions',()=>{
  for(const change of [
    x=>x.product='other', x=>x.version='v0.0.0', x=>x.os='private', x=>x.cores=0,
    x=>x.firstRootWindowMs=NaN,x=>x.screenVerified=true,x=>x.comparable=true,x=>x.path='private',
    (_,t)=>t.Processes=0,(_,t)=>t.BaselineScanMs=901,(_,t)=>t.RequestedIntervals=61,
    (_,t)=>t.IntervalMs=900,(_,t)=>t.Samples.pop(),(_,t)=>t.Samples.push(t.Samples[0]),
    (_,t)=>t.CpuPercentOneCore++,(_,t)=>t.MaxPrivateCommittedBytes++,(_,t)=>t.Eligible=false,
    (_,t)=>t.FailureIndex=3,(_,t)=>t.unknown=true,(_,t)=>t.Samples[0].secret='PRIVATE',
    (_,t,s)=>s.ElapsedMs=0,(_,t,s)=>s.ScanMs=Infinity,(_,t,s)=>s.CpuMs=-1,
    (_,t,s)=>s.PrivateCommittedBytes=0.1,(_,t,s)=>s.PrivateCommittedBytes=2**53,
    (_,t,s)=>delete s.CpuMs,(_,t,s)=>s.CpuMs='2000',
  ]) {
    const x=example()
    change(x,x.trial,x.trial.Samples[0])
    assert.throws(()=>pilotReport(x),TypeError)
  }
})
test('timing requires one common baseline offset and a valid scan end for every interval',()=>{
  const x=example(), t=x.trial
  // First elapsed requires offset >=100. Scan 2 must finish at or before 3000.
  t.Samples[1].ScanMs=900
  assert.equal(pilotReport(x).complete,true)
  t.Samples[1].ScanMs=901
  assert.throws(()=>pilotReport(x))
  const y=failed(15)
  for(const s of y.trial.Samples)s.ElapsedMs=1100
  assert.throws(()=>pilotReport(y))
})
test('explicit failures retain counts but no numerical result, including a failed baseline',()=>{
  for(const kind of ['read','timing','membership','counters','identity']){
    const x=failed()
    x.trial.Failure=kind
    const r=pilotReport(x)
    assert.equal(r.observedIntervals,3)
    assert.equal(r.complete,false)
    assert.equal(r.failure,kind)
    assert.equal(r.comparable,false)
    assert.equal(r.metrics,null)
  }
  const base=failed(0)
  Object.assign(base.trial,{FailureIndex:0,Processes:0,BaselineScanMs:0})
  assert.equal(pilotReport(base).metrics,null)
  for(const patch of [{FailureIndex:3},{Failure:'PRIVATE'},{Eligible:true},{CpuPercentOneCore:0},{MaxPrivateCommittedBytes:0}]){
    const x=failed()
    Object.assign(x.trial,patch)
    assert.throws(()=>pilotReport(x))
  }
})
test('offline CLI never echoes untrusted fields and distinguishes invalid from failed',()=>{
  const file=fileURLToPath(new URL('./pilot-report.mjs',import.meta.url))
  const cli=input=>spawnSync(process.execPath,[file,'-'],{input,encoding:'utf8',windowsHide:true})
  const raw=JSON.stringify(example()), ok=cli('PILOT '+raw)
  assert.equal(ok.status,0,ok.stderr)
  assert.deepEqual(JSON.parse(ok.stdout),pilotReport(example()))
  const partial=cli(JSON.stringify(failed()))
  assert.equal(partial.status,2)
  assert.equal(JSON.parse(partial.stdout).metrics,null)
  for(const bad of ['PRIVATE '+raw,raw+'\n'+raw,'{"PRIVATE":0,"PRIVATE":1}',raw.replace('"cores":8','"cores":2,"cores":8'),Buffer.from([0xff])]){
    const r=cli(bad)
    assert.equal(r.status,1)
    assert.equal(r.stdout,'')
    assert.doesNotMatch(r.stderr,/PRIVATE|\.mjs:/)
  }
})
