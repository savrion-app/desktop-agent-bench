import {test} from 'node:test'
import assert from 'node:assert/strict'
import {spawnSync} from 'node:child_process'
import {fileURLToPath} from 'node:url'
import {inventory} from './job-inventory.mjs'

const products = ['savrion','t3','orca']
const step = 'Verify the fixed installer and observe a fresh launch'
const line = (product,body,label=step) => `inspect (${product})\t${label}\t2026-12-26T14:10:33.1234567Z ${body}`
const pack = rows => Buffer.from('\uFEFF'+rows.flat().join('\r\n')+'\r\n')
function block(product,mode='ok') {
  const first = line(product,'Current runner version: PRIVATE','Set up job')
  const last = line(product,'Cleaning up orphan processes','Complete job')
  const failed = stage => line(product,'Pilot incomplete at '+stage+'. Withhold comparison.')
  if (mode==='install') return [first,failed('install'),last]
  if (mode==='empty') return [first,last]
  const ok = mode==='ok'
  const input = {
    product,version:['v0.2.0','v0.1.17','v1.4.323'][products.indexOf(product)],accounting:'job-v1',
    os:'10.0.20348.0',cores:4,firstRootWindowMs:301,screenVerified:false,comparable:false,
    trial:{Processes:3,RequestedIntervals:60,IntervalMs:1000,BaselineScanMs:4,
      Samples:Array.from({length:ok?60:2},()=>({ElapsedMs:1000,ScanMs:2,CpuMs:3,PrivateCommittedBytes:500,ActiveProcesses:3,NewProcesses:0})),
      Failure:ok?null:'membership',FailureIndex:ok?null:3,CpuPercentOneCore:ok?0.3:null,
      MaxPrivateCommittedBytes:ok?500:null,Eligible:ok}
  }
  return [first,line(product,'JOBPILOT '+JSON.stringify(input)),
    ...(ok ? [] : [failed('sample'),line(product,'##[error]Process completed with exit code 1.')]),last]
}
const full = () => products.map(product => block(product))
const read = rows => inventory([['100',pack(rows)]])
test('only strict records can count as successful, no raw output or metrics',async()=>{
  const r = await read(full().reverse())
  assert.equal(r.recorded,3)
  assert.equal(r.needsReview,false)
  assert.deepEqual(r.batches[0].slots,products.map(product=>({product,status:'recorded',stage:null})))
  assert.doesNotMatch(JSON.stringify(r),/PRIVATE|2026-|Samples|CpuMs|301/)
})
test('retain a validated sample failure alongside successful jobs',async()=>{
  const r = await read([block('savrion'),block('t3','sample'),block('orca')])
  assert.equal(r.recorded,2)
  assert.equal(r.needsReview,true)
  assert.deepEqual(r.batches[0].slots[1],{product:'t3',status:'recorded-failure',stage:'sample'})
})
test('missing files, jobs, measurements and early failures remain distinct',async()=>{
  const r = await inventory([['1',pack([block('savrion'),block('orca','install')])],['2',null],['3',pack([block('t3','empty')])]])
  assert.equal(r.expected,9)
  assert.equal(r.recorded,0)
  assert.deepEqual(r.batches[0].slots.map(s=>s.status),['unverified','missing-job','reported-failure'])
  assert.equal(r.batches[0].slots[2].stage,'install')
  assert.ok(r.batches[1].slots.every(s=>s.status==='missing-export'))
  assert.equal(r.batches[2].slots[1].status,'missing-record')
})
test('ambiguous and malformed records do not promote other slots',async()=>{
  for (const change of [
    b=>b.splice(2,0,b[1]),
    b=>b[1]=b[1].replace('"product":"t3"','"product":"orca"'),
    b=>b[1]=b[1].replace('"cores":4','"cores":2,"cores":4'),
    b=>b[1]=b[1].replace('"cores":4','"cores":4,"PRIVATE":123'),
    b=>b.splice(2,0,line('t3','Pilot incomplete at PRIVATE. Withhold comparison.')),
    b=>b.splice(2,0,line('t3','##[error]PRIVATE')),
    b=>b.pop()
  ]) {
    const rows = full()
    change(rows[1])
    const report = await read(rows)
    assert.equal(report.recorded,0)
    assert.doesNotMatch(JSON.stringify(report),/PRIVATE/)
  }
})
test('reject other protocols, repeated exports, invalid UTF-8 and uncertain run IDs',async()=>{
  for (const protocol of ['PILOT','SURFACE','CPUDIAG']) {
    const rows = full()
    rows[0][1] = rows[0][1].replace('JOBPILOT',protocol)
    assert.ok((await read(rows)).batches[0].slots.every(s=>s.status==='wrong-protocol'))
  }
  const data = pack(full())
  const r = await inventory([['1',data],['2',Buffer.from(data)],['3',Buffer.from([255])]])
  assert.ok(r.batches.slice(0,2).every(b=>b.slots.every(s=>s.status==='duplicate-export')))
  assert.ok(r.batches[2].slots.every(s=>s.status==='unreadable'))
  for (const args of [[],[['1',null],['1',null]],[['PRIVATE',null]],[['1','PRIVATE']]])
    await assert.rejects(inventory(args),/^Error: Invalid run list$/)
})
test('the CLI distinguishes a declared gap from an invalid argument without echo',()=>{
  const cli = id => spawnSync(process.execPath,[fileURLToPath(new URL('./job-inventory.mjs',import.meta.url)),id,'--missing'],
    {windowsHide:true,encoding:'utf8'})
  const gap = cli('101')
  assert.equal(gap.status,2)
  assert.equal(JSON.parse(gap.stdout).expected,3)
  const invalid = cli('PRIVATE')
  assert.equal(invalid.status,1)
  assert.equal(invalid.stdout,'')
  assert.doesNotMatch(invalid.stderr,/PRIVATE/)
})
