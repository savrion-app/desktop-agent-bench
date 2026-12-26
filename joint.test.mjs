import {test} from 'node:test'
import assert from 'node:assert/strict'
import {spawnSync} from 'node:child_process'
import {readJoint,jointBatch} from './joint.mjs'

const versions={savrion:'v0.2.0',t3:'v0.1.17',orca:'v1.4.323'}
function fixture(product='savrion'){
  const accounting='job-joint-ws-cpu-v1'
  return {accounting,product,version:versions[product],os:'10.0.26100.0',
    intervals:60,intervalMs:5000,screenVerified:false,comparable:false,
    trial:{Accounting:accounting,Comparable:false,ScreenVerified:false,Complete:true,Failure:null,FailureIndex:null,
      RequestedIntervals:60,IntervalMs:5000,LogicalProcessors:4,BaselineProcesses:2,BaselineScanMs:1,
      Samples:Array.from({length:60},(_,i)=>({
        ElapsedMs:5000,ScanMs:2,CpuTicks100ns:i%12===0?'12000000':'0',
        PrivateWorkingSetBytes:5e9+100*[5,1,3,2,4][Math.floor(i/12)]+i%12,
        ActiveProcesses:i%2?3:2,NewProcesses:i%2
      }))}}
}
const line=r=>'JOBJOINT '+JSON.stringify(r)
const parse=r=>readJoint(line(r))
const rows=()=>Object.keys(versions).map(p=>fixture(p))
function reject(change){
  const r=fixture()
  change(r,r.trial,r.trial.Samples)
  assert.throws(()=>parse(r),{message:'Invalid joint observation'})
}
function fail(r,Failure='read',FailureIndex=0){
  Object.assign(r.trial,{Complete:false,Failure,FailureIndex,Samples:null,LogicalProcessors:null,
    BaselineProcesses:null,BaselineScanMs:null})
  return r
}

test('one combined summary, exact CPU totals, chronological 12-endpoint groups and activity',()=>{
  const report=parse(fixture())
  assert.deepEqual(report.overall,{
    samples:60,elapsedMs:300000,cpuTicks100ns:'60000000',cpuMs:6000,cpuPercentMachine:0.5,
    exceedsReportedCapacity:false,medianPrivateWorkingSetBytes:5000000305.5,newProcesses:30,zeroTickIntervals:55
  })
  assert.deepEqual(report.minutes.map(m=>m.medianPrivateWorkingSetBytes),
    [5000000505.5,5000000105.5,5000000305.5,5000000205.5,5000000405.5])
  for(const [i,m] of report.minutes.entries()){
    assert.equal(m.minute,i+1)
    assert.equal(m.samples,12)
    assert.equal(m.elapsedMs,60000)
    assert.equal(m.cpuTicks100ns,'12000000')
    assert.equal(m.cpuPercentMachine,0.5)
    assert.equal(m.newProcesses,6)
    assert.equal(m.zeroTickIntervals,11)
  }
  assert.equal(report.comparable,false)
  assert.equal(report.screenVerified,false)
})

test('elapsed capacity weights CPU by observed duration, excludes scan widths and retains zero',()=>{
  const r=fixture(),s=r.trial.Samples
  s[0].ElapsedMs=5200
  s[0].ScanMs=17
  s[12].ElapsedMs=4900
  s[12].CpuTicks100ns='0'
  const result=parse(r)
  assert.equal(result.overall.cpuPercentMachine,100*4800/(300100*4))
  assert.equal(result.minutes[0].cpuPercentMachine,100*1200/(60200*4))
  assert.equal(result.minutes[1].cpuPercentMachine,0)
  assert.equal(result.minutes[1].zeroTickIntervals,12)
  assert.equal(result.overall.elapsedMs,300100)
})
test('decimal CPU counters stay exact through addition above safe integer precision',()=>{
  const r=fixture()
  r.trial.LogicalProcessors=200000000
  r.trial.Samples.forEach((s,i)=>s.CpuTicks100ns=i===0?'9007199254740993':'1')
  const result=parse(r)
  assert.equal(result.overall.cpuTicks100ns,'9007199254741052')
  assert.equal(result.minutes[0].cpuTicks100ns,'9007199254741004')
  assert.equal(result.minutes[4].cpuTicks100ns,'12')
})
test('check exact fields and reject mixed modes, flags and schedule substitutions',()=>{
  for(const [key,value] of Object.entries({accounting:'job-v1',product:'other',version:'v9',os:'10.0.20348.0',
    intervals:59,intervalMs:1000,screenVerified:true,comparable:true,path:'sensitive'}))reject(r=>r[key]=value)
  for(const [key,value] of Object.entries({Accounting:'job-private-ws-long-v1',Comparable:true,ScreenVerified:true,
    RequestedIntervals:59,IntervalMs:1000,LogicalProcessors:0,BaselineProcesses:null,BaselineScanMs:5001,
    Samples:null,Complete:1,Failure:'window',FailureIndex:0,PrivateCommittedBytes:1}))reject((r,t)=>t[key]=value)
  reject((r,t,s)=>{r.intervalMs=t.IntervalMs=1000;s.forEach(x=>x.ElapsedMs=1000)})
  for(const k of Object.keys(fixture()))reject(r=>delete r[k])
  for(const k of Object.keys(fixture().trial))reject((r,t)=>delete t[k])
  for(const k of Object.keys(fixture().trial.Samples[0]))reject((r,t,s)=>delete s[59][k])
  reject((r,t,s)=>s.pop())
  reject((r,t,s)=>s.push(s[0]))
  reject((r,t,s)=>s[0].CpuMs=1)
})
test('CPU ticks must be canonical decimal strings and obey the endpoint capacity envelope',()=>{
  for(const v of [0,null,'',' 0','01','-1','1.2','1e3','1\n','9223372036854775808','99999999999999999999','200080001'])
    reject((r,t,s)=>s[0].CpuTicks100ns=v)
  // 4 cores, 5000 ms, 2 ms closing scan. A single scan can move the endpoint.
  const r=fixture()
  r.trial.Samples.forEach((s,i)=>s.CpuTicks100ns=i===59?'200080000':'200000000')
  const result=parse(r)
  assert.equal(result.overall.exceedsReportedCapacity,true)
  assert.ok(result.overall.cpuPercentMachine>100)
})
test('validate active roster, uint32 starts, processor capacity and private bytes',()=>{
  for(const [key,values] of Object.entries({ActiveProcesses:[0,1.5,268435455,3],
    NewProcesses:[-1,0.1,4294967296,'2'],PrivateWorkingSetBytes:[0,-1,'1',1.25,2**53,null]})){
    for(const v of values)reject((r,t,s)=>s[0][key]=v)
  }
  for(const n of [0,-1,1.5,2147483648,'2'])reject((r,t)=>t.LogicalProcessors=n)
  reject((r,t)=>t.BaselineProcesses=1)
  reject((r,t,s)=>s[59].NewProcesses=0xffffffff-2)
  const r=fixture()
  r.trial.Samples[3].NewProcesses=120
  assert.equal(parse(r).overall.newProcesses,149)
})
test('one feasible baseline offset for all windows, including baseline width',()=>{
  for(const v of [-1,5001,null,'3'])reject((r,t)=>t.BaselineScanMs=v)
  for(const v of [0,10001,null,'1'])reject((r,t,s)=>s[1].ElapsedMs=v)
  for(const v of [5001,-1,null,'1'])reject((r,t,s)=>s[1].ScanMs=v)
  reject((r,t,s)=>{s[0].ElapsedMs=4000;t.BaselineScanMs=4001})
  reject((r,t,s)=>{s[0].ElapsedMs=4000;s[5].ElapsedMs=9900;s[5].ScanMs=101})
  reject((r,t,s)=>{s[0].ScanMs=4000;s[1].ElapsedMs=3900})
  reject((r,t,s)=>s.forEach(x=>x.ElapsedMs=5100))
  const r=fixture()
  r.trial.Samples[0].ElapsedMs=4000
  r.trial.BaselineScanMs=4000
  assert.equal(parse(r).complete,true)
})
test('failure indices match categories and all metrics are withheld',()=>{
  for(const key of ['read','control','window','incomplete']){
    const report=parse(fail(fixture(),key,null))
    assert.equal(report.overall,null)
    assert.equal(report.minutes,null)
    if(key!=='read')reject(r=>fail(r,key,1))
  }
  for(const key of ['read','capacity','counters','membership','identity','resident','timing']){
    for(const i of [0,60])assert.equal(parse(fail(fixture(),key,i)).failureIndex,i)
    if(key!=='read')reject(r=>fail(r,key,null))
  }
  for(const bad of [{FailureIndex:61},{FailureIndex:-1},{FailureIndex:0.5},{Failure:'sensitive'},
    {Samples:[]},{LogicalProcessors:1},{BaselineScanMs:0},{BaselineProcesses:2}]){
    reject(r=>Object.assign(fail(r).trial,bad))
  }
})
test('batch requires all three products, preserves failed rows and does not rank',()=>{
  const r=rows()
  fail(r[1])
  const result=jointBatch(r.map(line).reverse())
  assert.equal(result.comparable,false)
  assert.deepEqual(result.products.map(p=>p.product),Object.keys(versions))
  assert.equal(result.products[1].overall,null)
  assert.equal(result.products[0].overall.cpuPercentMachine,0.5)
  assert.throws(()=>jointBatch(r.slice(0,2).map(line)))
  assert.throws(()=>jointBatch([r[2],r[2],r[1]].map(line)))
})
test('reject duplicate keys, escaped duplicates, alternate markers and leaked metadata',()=>{
  const raw=line(fixture())
  for(const bad of [raw.replace('{','{"product":"x",'),raw.replace('{','{"produc\\u0074":"x",'),
    raw+'\n',raw.replace('JOBJOINT','JOBPILOT'),raw.slice(9),raw+'sensitive'])
    assert.throws(()=>readJoint(bad),{message:'Invalid joint observation'})
})
test('CLI validates UTF-8, returns failure status and redacts rejected inputs',()=>{
  const run=input=>spawnSync(process.execPath,['joint.mjs','-'],{cwd:new URL('.',import.meta.url),windowsHide:true,encoding:'utf8',input})
  const all=rows()
  assert.equal(run(all.map(line).join('\r\n')).status,0)
  fail(all[0])
  const failed=run(all.map(line).join('\n'))
  assert.equal(failed.status,2)
  assert.equal(JSON.parse(failed.stdout).products[0].failureIndex,0)
  for(const raw of ['sensitive',Buffer.from([255]),all.map(line).join('\n')+'sensitive']){
    const bad=run(raw)
    assert.equal(bad.status,1)
    assert.equal(bad.stdout,'')
    assert.doesNotMatch(bad.stderr,/sensitive|[\\/]/)
  }
})

function exampleJobs(){
  return rows().map(({product,version},i)=>({
    product,
    probe:['EX2 Windows 10.0.26100.0 allocation=16777216 commitRise=16777216 earlyRise=0 touchRise=16777216 releaseDrop=16777216',
      'PASS EX2 private working set touch and release'],
    synthetic:['PASS EX2 signal checks, changing roster, baseline exclusion, 10 rejected series',
      'PASS native synthetic job, 2 workers, 2 console hosts, 3 samples, separate legacy observation'],
    control:['PASS joint synthetic CPU and private working set reference checks',
      'PASS joint native control, 2 synthetic workers, 8 intervals, CPU and private working set corroborated'],
    observation:['Verified '+product+' '+version+', '+[14746427,438090624,274130608][i]+' bytes.',
      'Installer exit 0','First root window observed after 101 ms. Input readiness unknown.',line(fixture(product))]
  }))
}
test('draft evidence binds editor and resource checks to one product',async()=>{
  const {reviewDraftJob}=await import('./resident-evidence.mjs')
  for(const job of exampleJobs()){
    assert.throws(()=>reviewDraftJob(job))
    const product=job.product, t3=product==='t3'
    const scan={product,version:versions[product],os:'10.0.26100.0',observation:{
      Schema:'root-window-v1',FirstPaint:'unmeasured',InputReadiness:'unmeasured',Comparable:false,
      Outcome:'observed',Cutoff:false,ConfirmedMs:900,FirstStartMs:390,FirstObservedMs:400,
      NegativeStartMs:370,NegativeEndMs:380,PersistentStartMs:400,FollowUpMs:2400,LastEndMs:2400,
      MaxGapMs:20,MaxScanMs:10,Scans:120,Skipped:0,Unknown:0,Ambiguous:0,FirstScanPositive:false,
      EarlierUncertain:false,ChildEligible:false,Replaced:false,Interrupted:false,InitialContinuousAtFollowUp:true,
      Milestones:{ToolMs:null,OwnedMs:null,ChildMs:null,FirstCandidateHiddenMs:null,AnyMs:400,VisibleMs:400,
        NotMinimizedMs:400,TopLevelMs:400,UncloakedMs:400,NonemptyMs:400,OffscreenMs:null,OnscreenMs:400}}}
    const record={schema:'draft-idle-v1',settleSeconds:150,editorRechecked:true,comparable:false,
      scratchProject:t3,forcedAccessibility:t3,measurement:fixture(product)}
    job.observation.splice(2,2,'WINDOWSCAN '+JSON.stringify(scan),'DRAFTIDLE '+JSON.stringify(record),
      (t3?'T3DRAFT scratch':'DRAFT local')+' value retained and cleared, keyboard and persistence unverified')
    if(product==='orca'){assert.throws(()=>reviewDraftJob(job));continue}
    assert.equal(reviewDraftJob(job).overall.samples,60)
    for(const mutate of [j=>j.observation.pop(),j=>j.observation.reverse(),j=>j.control.pop(),
      j=>j.observation.push('Pilot incomplete'),j=>j.observation.push(j.observation[3]),
      j=>j.observation[2]=j.observation[2].replace('observed','timeout'),
      j=>j.observation[2]=j.observation[2].replace('"ConfirmedMs":900','"ConfirmedMs":1'),
      j=>j.observation[3]=j.observation[3].replace('"LogicalProcessors":4','"LogicalProcessors":40'),
      j=>j.observation[3]=j.observation[3].replace('{','{"text":"unexpected",'),
      ...[{editorRechecked:false},{scratchProject:!t3},{forcedAccessibility:!t3},{comparable:true},
        {settleSeconds:10},{measurement:fixture('orca')}].map(change=>j=>j.observation[3]='DRAFTIDLE '+JSON.stringify({...record,...change}))]){
      const bad=structuredClone(job)
      mutate(bad)
      assert.throws(()=>reviewDraftJob(bad))
    }
  }
})
test('joint evidence requires both controls and exactly one matching trace per pinned job',async()=>{
  const {reviewJointJobs,reviewSuccessfulJobs}=await import('./resident-evidence.mjs')
  const jobs=exampleJobs()
  assert.deepEqual(reviewJointJobs(jobs),jointBatch(rows().map(line)))
  assert.throws(()=>reviewSuccessfulJobs(jobs))
  for(const mutate of [j=>j.control.pop(),j=>j.synthetic.pop(),j=>j.probe.pop(),j=>j.observation.push('JOBPRIVATEWS {}'),
    j=>j.observation.push('Pilot incomplete'),j=>j.control.push('##[error]broken'),j=>j.observation[3]=jobs[1].observation[3]]){
    const altered=structuredClone(jobs)
    mutate(altered[0])
    assert.throws(()=>reviewJointJobs(altered))
  }
})

test('draft replay pins all extracted fields, versions and job IDs',async()=>{
  const {replayDraft}=await import('./replay-draft.mjs')
  const {readFileSync}=await import('node:fs')
  assert.equal(replayDraft().results[0].overall.medianPrivateWorkingSetBytes,54663168)
  assert.deepEqual(replayDraft(1).results.map(r=>[r.product,r.overall.samples,r.overall.medianPrivateWorkingSetBytes,r.overall.cpuMs]),
    [['savrion',60,55846912,1625],['t3',60,157388800,2156.25]])
  assert.throws(()=>replayDraft(0,url=>readFileSync(url,'utf8').replace('160408297491','160408297492')))
})
test('replay both recorded Windows sessions with all native controls',async()=>{
  const {replay}=await import('./replay-joint.mjs')
  const batch=replay()
  assert.equal(batch.comparable,false)
  assert.deepEqual(batch.products.map(p=>[p.product,p.screenVerified,p.overall.samples,p.overall.cpuMs,
    p.overall.medianPrivateWorkingSetBytes,p.minutes.length]),[
    ['savrion',false,60,1750,53891072,5],
    ['t3',false,60,1343.75,153995264,5],
    ['orca',false,60,1187.5,168695808,5]
  ])
  const repeat=replay(1)
  assert.equal(repeat.comparable,false)
  assert.deepEqual(repeat.products.map(p=>[p.product,p.screenVerified,p.overall.samples,p.overall.cpuMs,
    p.overall.medianPrivateWorkingSetBytes,p.minutes.length]),[
    ['savrion',false,60,1781.25,55414784,5],
    ['t3',false,60,1484.375,164089856,5],
    ['orca',false,60,1171.875,173494272,5]
  ])
})
