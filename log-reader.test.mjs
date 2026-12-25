import { test } from 'node:test'
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { mkdtempSync, rmdirSync, writeFileSync, unlinkSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { readRun,readSeries } from './log-reader.mjs'

const names=['savrion','t3','orca']
const stamp='2026-12-26T14:10:33.1234567Z'
const step='Verify the fixed installer and observe a fresh launch'
function fixture(i=0,broken=false) {
  return names.map((product,j)=>{
    const failed=broken && !j
    const input={
      product,version:['v0.2.0','v0.1.17','v1.4.323'][j],accounting:'job-v1',
      os:'10.0.20348.0',cores:4,firstRootWindowMs:301+i+j,screenVerified:false,comparable:false,
      trial:{Processes:3,RequestedIntervals:60,IntervalMs:1000,BaselineScanMs:4,
        Samples:Array.from({length:failed?0:60},()=>({
          ElapsedMs:1000,ScanMs:2,CpuMs:3,PrivateCommittedBytes:500+i,ActiveProcesses:3,NewProcesses:0,
        })),
        Failure:failed?'membership':null,FailureIndex:failed?1:null,CpuPercentOneCore:failed?null:0.3,
        MaxPrivateCommittedBytes:failed?null:500+i,Eligible:!failed,
      },
    }
    return 'inspect ('+product+')\t'+step+'\t'+stamp+' JOBPILOT '+JSON.stringify(input)
  })
}
const bytes=rows=>Buffer.from('\uFEFF'+rows.flatMap(row=>{
  const job=row.split('\t')[0]
  return [job+'\tSet up job\t\uFEFF'+stamp+' Current runner version: synthetic',
    job+'\tSet up job\t'+stamp+' PRIVATE unrelated text',row,
    ...(row.includes('"Eligible":false')?[job+'\t'+step+'\t'+stamp+' '+failedStatus]:[]),
    job+'\tComplete job\t\uFEFF'+stamp+' Cleaning up orphan processes']
}).join('\r\n')+'\r\n')
const series=()=>[0,1,2].map(n=>[String(101+n),bytes(fixture(n,n===1).reverse())])
const refused=e=>e.message==='Invalid pilot log or incomplete repeat series.'

test('fixed output order, strict three-job projection, unrelated text excluded, failures retained',async()=>{
  const output=await readSeries(series())
  assert.equal(output.length,9)
  assert.deepEqual(output.slice(0,3).map(x=>x.input.product),names)
  assert.equal(output[3].run,'102')
  assert.equal(output[3].input.trial.Failure,'membership')
  assert.ok(!JSON.stringify(output).includes('PRIVATE'))
  assert.deepEqual(await readRun('101',Buffer.from(bytes(fixture()).toString().trim().replaceAll('\r\n','\n'))),output.slice(0,3))
})

test('incomplete, extra, mislabeled and wrong-protocol records fail closed',async()=>{
  const rows=fixture(), first=rows[0]
  for(const records of [
    rows.slice(0,2), [...rows,first], [...rows,'PRIVATE'], [...rows,first.replace('JOBPILOT','SURFACE')],
    [...rows,'inspect (unknown)\tSet up job\t'+stamp+' PRIVATE'],
    ...[
      first.replace('(savrion)','(t3)'),first.replace('(savrion)','(PRIVATE)'),
      first.replace(step,'PRIVATE'),first.replace(stamp,'2026-02-31T14:10:33.123Z'),
      first.replace('job-v1','another'), first.replace('JOBPILOT','PILOT'),
      first.replace('JOBPILOT','jobpilot'),first.replace('JOBPILOT','echo JOBPILOT'),
      first.replace('"cores":4','"cores":2,"cores":4'),first.replace('"cores":4','"cores":4,"PRIVATE":1'),
      first.replace('"Eligible":true','"Eligible":false'),first+' PRIVATE',
    ].map(line=>[line,...rows.slice(1)]),
  ]) await assert.rejects(readRun('101',bytes(records)),refused)
  const corrupt=bytes(rows)
  corrupt[corrupt.indexOf('PRIVATE')]=0xff
  await assert.rejects(readRun('101',corrupt),refused)
  for(const id of ['','01','PRIVATE',101,'-42']) await assert.rejects(readRun(id,bytes(rows)),refused)
})

test('requires distinct complete batches and enforces repeat validation',async()=>{
  const [a,b,c]=series()
  for(const group of [[a,b],[a,b,c,a],[a,b,['103',a[1]]],[a,b,['103',Buffer.from(c[1].toString().replaceAll('"cores":4','"cores":8'))]]]){
    await assert.rejects(readSeries(group),refused)
  }
})

test('CLI round trip with synthetic files and no partial output or private diagnostic',async()=>{
  const dir=mkdtempSync(join(tmpdir(),'PRIVATE bench '))
  const created=[]
  const cli=(name,args)=>spawnSync(process.execPath,[fileURLToPath(new URL(name,import.meta.url)),...args],
    {windowsHide:true,encoding:'utf8'})
  function save(name,bytes){
    const path=join(dir,name)
    writeFileSync(path,bytes,{flag:'wx'})
    created.push(path)
    return path
  }
  try {
    const args=series().flatMap(([run,data])=>[run,save(run+'.log',data)])
    const success=cli('./log-reader.mjs',args)
    assert.equal(success.status,0,success.stderr)
    assert.deepEqual(JSON.parse(success.stdout),await readSeries(series()))
    const path=save('series.json',success.stdout)
    const repeat='./repeat.mjs'
    const result=cli(repeat,[path])
    assert.equal(result.status,2,result.stderr)
    assert.equal(JSON.parse(result.stdout).products.savrion.machineCpuPercent,null)
    for(const file of [save('bad.log','PRIVATE bad data'),join(dir,'PRIVATE missing')]){
      const failure=cli('./log-reader.mjs',[...args.slice(0,-1),file])
      assert.equal(failure.status,1)
      assert.equal(failure.stdout,'')
      assert.doesNotMatch(failure.stderr,/PRIVATE|\.mjs:/)
    }
  } finally {for(const file of created)unlinkSync(file);rmdirSync(dir)}
})


test('reject truncated exports, repeated setup and concatenated rerun attempts',async()=>{
  const text=bytes(fixture()).toString()
  const pieces=text.split(/\r?\n/)
  const lines=pieces.filter(Boolean)
  const marker=lines.find(s=>s.includes(' JOBPILOT '))
  const start='inspect (savrion)\tSet up job\t'+stamp+' Current runner version: synthetic'
  const finish='inspect (savrion)\tComplete job\t'+stamp+' Cleaning up orphan processes'
  for(const broken of [
    lines.slice(1).join('\n'),lines.slice(0,-1).join('\n'),
    text.replace(marker,marker.slice(0,-10)),
    text.replace(marker,start+'\n'+marker),
    text.replace(marker,finish+'\n'+marker),
    text.replace(marker,marker+'\n'+finish),
    text.replace(marker,marker+'\ninspect (savrion)\t'+step+'\t'+stamp+' ##[warning]Log truncated'),
    text+text, text+start+'\n', text+marker+'\n',
  ]) await assert.rejects(readRun('101',Buffer.from(broken)),refused)
})

test('only approved values survive even if unrelated lines include paths and timestamps',async()=>{
  const text=bytes(fixture()).toString().replaceAll('PRIVATE unrelated text','PRIVATE /work/path 2099-12-31T23:59:59Z')
  const rows=await readRun('101',Buffer.from(text))
  const allowed=new Set(['101',...names,'job-v1','10.0.20348.0','v0.2.0','v0.1.17','v1.4.323'])
  const output=JSON.stringify(rows,(_key,v)=>{
    if(typeof v==='string')assert.ok(allowed.has(v))
    return v
  })
  assert.doesNotMatch(output,/PRIVATE|\d{4}-\d\d-\d\dT|timestamp|\/work\/path/)
  const added=text.replace('"cores":4','"cores":4,"timestamp":"PRIVATE"')
  await assert.rejects(readRun('101',Buffer.from(added)),refused)
})

const failedStatus='Pilot incomplete at sample. Withhold comparison.'
const logLine=(stage,body)=>['inspect (savrion)',stage,stamp+' '+body].join('\t')
test('actual sample failure status follows an ineligible record in the same step only',async()=>{
  const text=bytes(fixture(1,true)).toString()
  const status=logLine(step,failedStatus)
  const marker=text.split('\r\n').find(line=>line.includes(' JOBPILOT '))
  const full=text.includes(status)?text:text.replace(marker,marker+'\n'+status)
  assert.equal((await readRun('101',Buffer.from(full)))[0].input.trial.Eligible,false)
  const ok=bytes(fixture()).toString()
  for(const broken of [
    full.replace(status,'').replace('\r\n\r\n','\r\n'),
    full.replace(status,status+'\n'+status),
    full.replace(status,logLine(step,failedStatus.replace('sample','invalid'))),
    full.replace(status,logLine('Complete job',failedStatus)),
    full.replace(status,logLine(step,' '+failedStatus)),
    full.replace(marker,status+'\n'+marker),
    ok.replace(' PRIVATE unrelated text',' PRIVATE unrelated text\n'+status),
    ok.replace('Cleaning up orphan processes','Cleaning up orphan processes\n'+status),
  ]) await assert.rejects(readRun('101',Buffer.from(broken)),refused)
})
test('reject phase reversals, padded markers, backwards times and split job attempts',async()=>{
  const text=bytes(fixture()).toString()
  const marker=text.split('\r\n').find(line=>line.includes(' JOBPILOT '))
  const after=s=>text.replace(marker,marker+'\n'+s)
  const before=s=>text.replace(marker,s+'\n'+marker)
  for(const broken of [
    before(logLine('Complete job','PRIVATE')),
    after(logLine('Set up job','PRIVATE')),
    before(logLine(step,' PILOT {}')),
    before(logLine(step,' SURFACE {}')),
    before(logLine(step,' CPUDIAG {}')),
    before(logLine(step,'##[warning]Retrying in 10 seconds')),
    before(logLine('Complete job','Cleaning up orphan processes ')+'\n'+logLine('Set up job',' Current runner version: synthetic')),
    before(logLine('Set up job',' Current runner version: synthetic')),
    after(logLine('Complete job','Cleaning up orphan processes ')),
    text.replace(stamp+' Cleaning up',stamp.replace('2026','2025')+' Cleaning up'),
    text.replace(stamp+' JOBPILOT',stamp.replace('1234567','1234566')+' JOBPILOT'),
    text+logLine('Complete job','PRIVATE'),
  ]) await assert.rejects(readRun('101',Buffer.from(broken)),refused)
  const group=series()
  group[0].push(Buffer.from('PRIVATE'))
  await assert.rejects(readSeries(group),refused)
})

test('distinct recorded failures remain visible but the identical export cannot stand for three runs',async()=>{
  const allFailed = fixture(0,true).map(row=>{
    const prefix=row.slice(0,row.indexOf('JOBPILOT ')+9)
    const input=JSON.parse(row.slice(prefix.length))
    input.trial=JSON.parse(fixture(0,true)[0].split('JOBPILOT ')[1]).trial
    return prefix+JSON.stringify(input)
  })
  const same=bytes(allFailed)
  await assert.rejects(readSeries(['101','102','103'].map(run=>[run,Buffer.from(same)])),refused)
  const runs=await readSeries(['101','102','103'].map((run,i)=>[run,Buffer.from(same.toString().replaceAll('2026-12-26','2026-12-2'+(6+i)))]))
  assert.equal(runs.length,9)
  assert.ok(runs.every(r=>!r.input.trial.Eligible))
})
