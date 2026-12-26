import {test} from 'node:test'
import assert from 'node:assert/strict'
import {spawnSync} from 'node:child_process'
import {readResident,residentBatch} from './resident.mjs'

const versions={savrion:'v0.2.0',t3:'v0.1.17',orca:'v1.4.323'}
function fixture(product='savrion'){
  return {accounting:'job-private-ws-v1',product,version:versions[product],os:'10.0.26100.0',
    intervals:60,intervalMs:1000,screenVerified:false,comparable:false,
    trial:{Failure:null,FailureIndex:null,Complete:true,Samples:Array.from({length:60},(_,i)=>({
      ActiveProcesses:1+i%3,PrivateWorkingSetBytes:5e9+59-i,ElapsedMs:1000,ScanMs:1.75}))}}
}
const line=r=>'JOBPRIVATEWS '+JSON.stringify(r)
const parse=r=>readResident(line(r))
const reject=change=>{
  const r=fixture()
  change(r,r.trial,r.trial.Samples)
  assert.throws(()=>parse(r),{message:'Invalid private working set observation'})
}
const rows=()=>Object.keys(versions).map(p=>fixture(p))
test('five-minute sessions preserve chronological groups and refuse mixed schedules',()=>{
  const all=rows()
  for(const record of all){
    record.accounting='job-private-ws-long-v1'
    record.intervalMs=5000
    for(const s of record.trial.Samples)s.ElapsedMs=5000
  }
  const result=residentBatch(all.map(line))
  assert.equal(result.comparable,false)
  assert.deepEqual(result.products[0].minuteMediansBytes,[53.5,41.5,29.5,17.5,5.5].map(x=>5e9+x))
  assert.throws(()=>residentBatch([line(fixture()),...all.slice(1).map(line)]))
  for(const bad of [{intervalMs:1000},{os:'10.0.20348.0'},{accounting:'job-private-ws-v1'}]){
    assert.throws(()=>parse({...all[0],...bad}))
  }
  all[0].trial.Samples[20].ElapsedMs=11000
  assert.throws(()=>parse(all[0]))
})
test('60 sorted numeric observations, midpoint median, positive safe bytes and varying process count',()=>{
  const r=fixture()
  assert.deepEqual(parse(r).privateWorkingSetBytes,{min:5e9,median:5e9+29.5,max:5e9+59})
  r.trial.Samples[0].PrivateWorkingSetBytes=Number.MAX_SAFE_INTEGER
  assert.equal(parse(r).privateWorkingSetBytes.max,Number.MAX_SAFE_INTEGER)
})
test('top-level identity, schedule and accounting are exact',()=>{
  for(const [key,value] of Object.entries({accounting:'job-v1',product:'other',version:'v9',os:'Linux',intervals:59,
      intervalMs:2000,screenVerified:true,comparable:true,private:'sensitive'}))reject(r=>r[key]=value)
  for(const key of Object.keys(fixture()))reject(r=>delete r[key])
})
test('no dropped, mixed, mislabeled or partial samples',()=>{
  reject((_,t,s)=>s.forEach((v,i)=>v.ActiveProcesses=i%2 ? 1 : 268435454))
  for(const change of [(_,t)=>t.Complete=1,(_,t)=>t.Failure='timing',(_,t)=>t.FailureIndex=0,(_,t)=>t.Samples=null,
    (_,t)=>t.Eligible=true,(_,t,s)=>s.pop(),(_,t,s)=>s.push(s[0]),(_,t,s)=>delete s[59].ScanMs,
    (_,t,s)=>s[42].PrivateCommittedBytes=1,(_,t,s)=>s[1].CpuMs=1])reject(change)
  for(const [key,values] of Object.entries({PrivateWorkingSetBytes:[0,-1,'42',1.25,2**53,null],ActiveProcesses:[0,1.5,268435455,'2'],
    ElapsedMs:[0,-1,2001,null,'1000'],ScanMs:[1001,-1,'0',null]}))for(const value of values)reject((_,t,s)=>s[21][key]=value)
})
test('baseline offset may be nonzero but must work for all 60 scheduled scans',()=>{
  const r=fixture()
  r.trial.Samples[0].ElapsedMs=750
  assert.equal(parse(r).complete,true)
  reject((_,t,s)=>{s[0].ElapsedMs=500;s[2].ElapsedMs=1500;s[2].ScanMs=501})
  reject((_,t,s)=>{s[0].ElapsedMs=500;s[2].ElapsedMs=1550;s[4].ElapsedMs=400;s[5].ElapsedMs=500})
  reject((_,t,s)=>s.forEach(x=>x.ElapsedMs=1017))
  const s=r.trial.Samples
  s[0].ScanMs=1000
  s[1].ElapsedMs=1000
  assert.equal(parse(r).complete,true)
})
test('failed attempts retain bounded index and never return ranges',()=>{
  for(const failure of ['read','counters','identity','membership','timing','incomplete']){
    const r=fixture()
    r.trial={Complete:false,Failure:failure,FailureIndex:failure==='incomplete'?null:60,Samples:null}
    assert.equal(parse(r).privateWorkingSetBytes,null)
  }
  for(const bad of [{FailureIndex:61},{FailureIndex:-1},{FailureIndex:null},{Failure:'sensitive'},{Samples:[]},{Failure:'incomplete'}])
    reject((_,t)=>Object.assign(t,{Complete:false,Failure:'read',FailureIndex:0,Samples:null},bad))
})
test('batch requires all products on one OS without ranking',()=>{
  const lines=rows().map(line)
  assert.deepEqual(residentBatch(lines.reverse()).products.map(x=>x.product),Object.keys(versions))
  assert.throws(()=>residentBatch(lines.slice(0,2)))
  assert.throws(()=>residentBatch([lines[0],lines[1],lines[1]]))
  const mixed=rows()
  mixed[0].os='10.0.20348.0'
  assert.throws(()=>residentBatch(mixed.map(line)))
})
test('raw lines reject duplicate and escaped duplicate keys, alternate protocols, extra lines and noise',()=>{
  const raw=line(fixture())
  for(const bad of [raw.replace('{','{"product":"x",'),raw.replace('{','{"produc\\u0074":"x",'),
    raw+'\n',raw.replace('JOBPRIVATEWS','JOBPILOT'),raw.slice(13),raw+'sensitive'])
    assert.throws(()=>readResident(bad),{message:'Invalid private working set observation'})
})
test('CLI validates UTF-8, reports failures and withholds private diagnostics',()=>{
  const run=input=>spawnSync(process.execPath,['resident.mjs','-'],{cwd:new URL('.',import.meta.url),windowsHide:true,encoding:'utf8',input})
  const all=rows()
  assert.equal(run(all.map(line).join('\r\n')).status,0)
  all[0].trial={Complete:false,Failure:'read',FailureIndex:0,Samples:null}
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

import {reviewSuccessfulJobs} from './resident-evidence.mjs'
function controls(){
  return rows().map(({product,version},i)=>({
    product,
    probe:['EX2 Windows 10.0.26100.0 allocation=16777216 commitRise=16777216 earlyRise=-4194304 touchRise=12582912 releaseDrop=20971520',
      'PASS EX2 private working set touch and release'],
    synthetic:['PASS EX2 signal checks, changing roster, baseline exclusion, 10 rejected series',
      'PASS native synthetic job, 2 workers, 2 console hosts, 3 samples, separate legacy observation'],
    observation:['Verified '+product+' '+version+', '+[14746427,438090624,274130608][i]+' bytes.',
      'Installer exit 0','First root window observed after 101 ms. Input readiness unknown.',line(fixture(product))]
  }))
}
test('cross-check EX2 control thresholds, worker check, recorded product and version before accepting a successful job',()=>{
  assert.equal(reviewSuccessfulJobs(controls()).products.length,3)
  for(const change of [
    j=>j.probe[0]=j.probe[0].replace('4194304','4194305'),
    j=>j.probe[0]=j.probe[0].replace('12582912','12582911'),
    j=>j.probe[0]=j.probe[0].replace('20971520','20971521'),
    j=>j.probe[0]=j.probe[0].replace('commitRise=16777216','commitRise=0'),
    j=>j.probe.pop(),j=>j.synthetic.pop(),j=>j.observation.shift(),
    j=>j.observation.push('##[error]sensitive'),j=>j.observation.push('JOBPILOT {}'),
    j=>j.observation.push(j.observation.at(-1)),j=>j.observation[3]=line(fixture('t3')),
    j=>j.observation[3]=j.observation[3].replace('26100','20348')
  ]){
    const jobs=controls()
    change(jobs[0])
    assert.throws(()=>reviewSuccessfulJobs(jobs),{message:'Rejected resident evidence'})
  }
})
