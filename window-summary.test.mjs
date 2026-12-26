import {test} from 'node:test'
import assert from 'node:assert/strict'
import {spawnSync} from 'node:child_process'
import {fileURLToPath} from 'node:url'
import {windowSummary,windowLogSummary,parseWindowSeries} from './window-summary.mjs'
import {readFileSync} from 'node:fs'
import {tables} from './replay-windows.mjs'

test('both first-window and close tables reproduce the reviewed records',()=>{
  const load=file=>readFileSync(new URL(file,import.meta.url),'utf8').replaceAll('\r\n','\n')
  const raw=load('./window-pilots.json')
  const docs=load('./OBSERVATIONS.md')
  const [timing,memory]=tables()
  assert.ok(docs.includes(timing) && docs.includes(memory))
  assert.match(timing,/2118\.6 \| 2655\.5 \| No \/ No/)
  assert.match(memory,/80\.63 \/ 9 \| 36\.64 \/ 9/)
  assert.deepEqual(tables(raw.replaceAll('\n','\r\n')),[timing,memory])
  assert.throws(()=>tables(raw.replace('2118.5678','0')),/differ/)
})

const current='fc0401b882714abb3438a1ce12350f9d2440eeb5'
const old='bdae32ce561fb39c8a220dd6154dd9db84ad8845'
const producers=rev=>({'101':rev,'102':rev,'103':rev})
const archiveIds=['51859063905','51860187004','51860190841']
const step='Verify the fixed installer and observe a fresh launch'
function exportsFixture(){
  const rows=fixture()
  return ['101','102','103'].map((run,i)=>{
    const lines=rows.filter(row=>row.run===run).flatMap(({input})=>{
      const prefix='inspect ('+input.product+')\t'
      input.firstRootWindowMs=[122.5,123.5,125.25][i]
      return [
        prefix+'Set up job\t2026-01-01T10:00:00.001Z Current runner version: synthetic',
        prefix+step+'\t2026-01-01T10:00:01.000000001Z First root window observed after '+[122,124,125][i]+' ms. Input readiness unknown.',
        prefix+step+'\t2026-01-01T10:04:00.000000002Z JOBPILOT '+JSON.stringify(input),
        prefix+'Complete job\t2026-01-01T10:04:01.000Z Cleaning up orphan processes'
      ]
    })
    return [run,Buffer.from(lines.join('\r\n')+'\r\n')]
  })
}
function fixture(){
  return ['101','102','103'].flatMap((run,i)=>['savrion','t3','orca'].map((product,j)=>({
    run,input:{accounting:'job-v1',product,version:['v0.2.0','v0.1.17','v1.4.323'][j],
      os:'10.0.20348.0',cores:4,firstRootWindowMs:123+i,screenVerified:false,comparable:false,
      trial:{Processes:3,RequestedIntervals:60,IntervalMs:1000,BaselineScanMs:4,
        Samples:Array.from({length:60},(_,k)=>({ElapsedMs:1000,ScanMs:1,CpuMs:1,
          PrivateCommittedBytes:500+i,ActiveProcesses:3,NewProcesses:k===1?2:0})),
        Failure:null,FailureIndex:null,CpuPercentOneCore:.1,MaxPrivateCommittedBytes:500+i,Eligible:true}}
  })))
}
test('current guard gives endpoint observations only and separately counts starts',()=>{
  const rows=fixture(), copy=structuredClone(rows)
  const r=windowSummary(rows,producers(current))
  assert.deepEqual(rows,copy)
  assert.equal(r.withheld,false)
  assert.equal(r.timingEvidence,'record-only')
  assert.equal(r.comparable,false)
  assert.equal(r.screenVerified,false)
  assert.equal(r.inputReadiness,'unmeasured')
  assert.equal(r.processCreationDuration,'unmeasured')
  const s=r.observations.savrion
  assert.deepEqual(s.firstRootWindowMs,{min:123,median:124,max:125})
  assert.equal(s.rows[0].guard,'sampling-endpoints')
  assert.deepEqual(s.rows[0].startBins,[{interval:2,scanStartMs:1000,nextScanStartMs:2000,count:2}])
})
test('raw logs require exactly one earlier matching line per job, with midpoint-to-even rounding',async()=>{
  const ok=await windowLogSummary(exportsFixture(),producers(current))
  assert.equal(ok.timingEvidence,'matched-log-lines')
  assert.deepEqual(ok.observations.savrion.firstRootWindowMs,{min:122.5,median:123.5,max:125.25})
  for(const mutate of [
    lines=>lines.splice(1,1),
    lines=>lines.splice(1,0,lines[1]),
    lines=>lines[1]=lines[1].replace('122 ms','123 ms'),
    lines=>lines[1]=lines[1].replace(step,'Set up job'),
    lines=>lines[1]=lines[1].replace('10:00:01.000000001','10:04:00.000000002'),
    lines=>lines[1]=lines[1].replace('10:00:01.000000001','10:04:00.000000003'),
    lines=>lines[2]=lines[2].replace('122.5','122.500000000000001'),
    lines=>lines[1]=lines[1].replace('savrion','t3')
  ]){
    const logs=exportsFixture(),lines=logs[0][1].toString().split('\r\n')
    mutate(lines)
    logs[0][1]=Buffer.from(lines.join('\r\n'))
    await assert.rejects(windowLogSummary(logs,producers(current)))
  }
})
test('reject ambiguous clock spellings, including escaped duplicate keys, before projection',()=>{
  const text=JSON.stringify(fixture())
  const parse=token=>parseWindowSeries(Buffer.from(text.replace('"firstRootWindowMs":123','"firstRootWindowMs":'+token)))
  assert.deepEqual(parse('123.000'),fixture())
  for(const token of ['1e-500','-0','123.00000000000000001','9007199254740993','123,"firstRootWindow\\u004ds":123']){
    assert.throws(()=>parse(token))
  }
})
test('late poll keeps the observed time but suppresses its range',()=>{
  for(const late of [30000,1700000000000]){
    const rows=fixture()
    rows[0].input.firstRootWindowMs=late
    const r=windowSummary(rows,producers(current))
    assert.equal(r.withheld,true)
    assert.deepEqual(r.observations.savrion.reasons,['window-at-or-after-poll-limit'])
    assert.equal(r.observations.savrion.firstRootWindowMs,null)
    assert.equal(r.observations.savrion.rows[0].firstRootWindowMs,late)
    assert.equal(r.observations.t3.firstRootWindowMs.median,124)
  }
})
test('legacy includes the baseline-only fix and does not claim endpoint checks',()=>{
  const r=windowSummary(fixture(),producers(old))
  assert.equal(r.observations.t3.rows[0].guard,'legacy')
  assert.equal(r.observations.orca.observedNewProcesses.median,2)
  const records=fixture()
  for(const item of records) item.run=archiveIds[Number(item.run)-101]
  assert.equal(windowSummary(records).observations.savrion.rows[0].guard,'legacy')
  assert.throws(()=>windowSummary(records,Object.fromEntries(records.map(x=>[x.run,current]))))
})
test('CLI reads synthetic stdin and distinguishes invalid, withheld and descriptive results',()=>{
  const command=fileURLToPath(new URL('./window-summary.mjs',import.meta.url))
  const run=input=>spawnSync(process.execPath,[command,'-'],{input,encoding:'utf8',windowsHide:true,timeout:15000})
  const rows=fixture()
  const noGuard=run(JSON.stringify(rows))
  assert.equal(noGuard.status,2)
  assert.equal(JSON.parse(noGuard.stdout).withheld,true)
  for(const item of rows)item.run=archiveIds[Number(item.run)-101]
  const ok=run(JSON.stringify(rows))
  assert.equal(ok.status,0)
  assert.equal(JSON.parse(ok.stdout).endpoint,'first-root-window-handle')
  const bad=run(JSON.stringify(rows).replace('"product":','"product":"private-marker","product":'))
  assert.equal(bad.status,1)
  assert.equal(bad.stdout,'')
  assert.ok(!bad.stderr.includes('private-marker'))
})
test('unknown or mixed evidence suppresses ranges and keeps every row',()=>{
  for(const map of [null,{...producers(current),'101':old}]){
    const r=windowSummary(fixture(),map)
    assert.equal(r.withheld,true)
    assert.equal(r.observations.savrion.firstRootWindowMs,null)
    assert.equal(r.observations.savrion.rows.length,3)
  }
})
test('failed sample stays visible without a misleading complete range',()=>{
  const rows=fixture()
  Object.assign(rows[0].input.trial,{Failure:'read',FailureIndex:3,Eligible:false,
    CpuPercentOneCore:null,MaxPrivateCommittedBytes:null,Samples:rows[0].input.trial.Samples.slice(0,2)})
  const r=windowSummary(rows,producers(old))
  assert.equal(r.withheld,true)
  assert.equal(r.observations.savrion.rows[0].observedIntervals,2)
  assert.equal(r.observations.savrion.rows[0].failure,'read')
  assert.equal(r.observations.savrion.observedNewProcesses,null)
  assert.equal(r.observations.t3.firstRootWindowMs.median,124)
})
test('reject readiness labels, substituted endpoints, duplicate runs and unreviewed claims',()=>{
  for(const mutate of [
    x=>x[0].input.readyToTypeMs=123,x=>x[0].input.endpoint='ready to type',
    x=>x[0].input.screenVerified=true,x=>x[0].input.comparable=true,
    x=>delete x[0].input.firstRootWindowMs,x=>x[0].input.accounting='cpu-diagnostic-v1',
    x=>x[0].run='102',x=>x.pop(),x=>x[0].input.trial.Samples[0].NewProcesses=-1
  ]){
    const rows=fixture()
    mutate(rows)
    assert.throws(()=>windowSummary(rows,producers(current)))
  }
  assert.throws(()=>windowSummary(fixture(),producers('current')))
  assert.throws(()=>windowSummary(fixture(),{...producers(old),label:'time to type'}))
})
