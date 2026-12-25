import { spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { analyzeMac, importMac } from './macos.mjs'

const base = 9007199254740997n
const tick = n => String(base + BigInt(n))
const row = (pid, user, system, mib, owner = 'app') => ({
  pid, startTicks: '56789123', userTicks: tick(user), systemTicks: tick(system),
  footprintBytes: mib * 1048576, owner
})
const sample = (at, ...processes) => ({
  atTicks: tick(at), activeCPUs: 8, complete: true, pressure: 'normal', processes
})
function fixture() {
  return {
    schema: 'macos-idle-v1', requestedSamples: 3, timebase: { numer: 125, denom: 3 },
    root: { pid: 912345, startTicks: '56789123' },
    samples: [
      sample(0, row(912345, 0, 0, 10), row(912346, 0, 0, 80)),
      sample(24000000, row(912346, 3000000, 0, 30), row(912345, 2000000, 1000000, 40)),
      sample(96000000, row(912345, 2000000, 1000000, 70), row(912346, 3000000, 0, 10))
    ]
  }
}
test('subtract large Mach counters exactly, sum both processes and weight by elapsed time', () => {
  const result = importMac(JSON.stringify(fixture()))
  assert.equal(result.eligible, true)
  assert.equal(result.elapsedSeconds, 4)
  assert.deepEqual(result.confirmed, {
    cpuSeconds: 0.25, cpuPercentOneCore: 6.25, cpuPercentActiveMachine: 0.78125,
    p95IntervalPercentOneCore: 25, footprintMiB: { median: 80, p95: 90, peakSampled: 90 }
  })
  assert.equal(result.includingUncertain, null)
  assert.doesNotMatch(JSON.stringify(result), /912345|912346|56789123|userTicks|startTicks/)
})
test('multithreading can exceed one core and one-tick deltas survive conversion', () => {
  const data = fixture()
  data.samples[1].processes[0].userTicks = tick(45000000)
  data.samples[2].processes[1].userTicks = tick(45000001)
  const { confirmed } = analyzeMac(data)
  assert.equal(confirmed.p95IntervalPercentOneCore, 200)
  assert.equal(confirmed.cpuSeconds, 48000001 * 125 / 3 / 1e9)
})
test('ambiguous services produce a separate sensitivity estimate and no eligibility', () => {
  const data = fixture()
  for (const s of data.samples) s.processes.find(p => p.pid === 912346).owner = 'uncertain'
  const out = analyzeMac(data)
  assert.equal(out.eligible, false)
  assert.deepEqual(out.reasons, ['uncertain-ownership'])
  assert.equal(out.confirmed.cpuSeconds, 0.125)
  assert.equal(out.includingUncertain.cpuSeconds, 0.25)
  assert.equal(out.confirmed.footprintMiB.peakSampled, 70)
  assert.equal(out.includingUncertain.footprintMiB.peakSampled, 90)
})
test('memory pressure retains diagnostic totals only', () => {
  for (const pressure of ['elevated', 'unknown']) {
    const data = fixture()
    data.samples[2].pressure = pressure
    const out = analyzeMac(data)
    assert.equal(out.eligible, false)
    assert.equal(out.complete, true)
    assert.equal(out.confirmed.cpuSeconds, 0.25)
    assert.deepEqual(out.reasons, ['pressure-not-normal'])
  }
})
test('suppress unreliable totals on gaps, process churn, identity errors or impossible CPU', () => {
  for (const [reason, change] of [
    ['incomplete', d => d.samples.pop()],
    ['incomplete', d => { d.samples[0].complete = false }],
    ['no-interval', d => { d.samples.length = 0 }],
    ['no-interval', d => { d.samples.length = d.requestedSamples = 1 }],
    ['root-unverified', d => { d.root.startTicks = '1' }],
    ['membership-changed', d => d.samples[1].processes.shift()],
    ['membership-changed', d => { d.samples[1].processes[0].startTicks = '1' }],
    ['membership-changed', d => { d.samples[1].processes[0].owner = 'uncertain' }],
    ['counter-decreased', d => { d.samples[2].processes[0].systemTicks = tick(0) }],
    ['capacity-changed', d => { d.samples[1].activeCPUs = 4 }],
    ['cpu-over-capacity', d => { d.samples[2].processes[0].userTicks = tick(900000000) }]
  ]) {
    const data = fixture()
    change(data)
    const out = analyzeMac(data)
    assert.ok(out.reasons.includes(reason), reason)
    assert.equal(out.eligible, false)
    assert.equal(out.confirmed, null)
    assert.equal(out.includingUncertain, null)
  }
})
test('reject malformed or duplicate fields without disclosing raw values', () => {
  for (const change of [
    d => { d.schema = 'unknown' },
    d => { d.timebase.denom = 0 },
    d => { d.samples[1].atTicks = d.samples[0].atTicks },
    d => { d.samples[1].activeCPUs = 0 },
    d => { d.samples[1].complete = 'yes' },
    d => { d.samples[1].processes.push(d.samples[1].processes[0]) },
    d => { d.samples[0].processes[0].startTicks = tick(1) },
    d => { d.samples[0].processes[0].userTicks = 1 },
    d => { d.samples[0].processes[0].systemTicks = '18446744073709551616' },
    d => { d.samples[0].processes[0].footprintBytes = -1 },
    d => { d.samples[0].processes[0].footprintBytes = Number.MAX_SAFE_INTEGER },
    d => { d.samples[0].processes[0].PRIVATE = 'private' }
  ]) {
    const data = fixture()
    change(data)
    assert.throws(() => importMac(JSON.stringify(data)), { message: 'Invalid macOS observation' })
  }
  for (const text of ['{"PRIVATE":1,"PRIVATE":2}', '{', JSON.stringify(fixture()).replace('"pid":', '"pid":2,"pid":')]) {
    assert.throws(() => importMac(text), { message: 'Invalid macOS observation' })
  }
})
test('documented synthetic input matches the guide', () => {
  const text = readFileSync(new URL('./MACOS.md', import.meta.url), 'utf8').split('```json')[1].split('```')[0]
  const out = importMac(text)
  assert.equal(out.confirmed.cpuPercentOneCore, 0.5)
  assert.equal(out.confirmed.cpuPercentActiveMachine, 0.0625)
  assert.equal(out.confirmed.footprintMiB.median, 12)
})

test('strict stdin accepts a UTF-8 BOM and rejects duplicate keys or damaged bytes privately',async()=>{
  const text=JSON.stringify(fixture())
  const script=fileURLToPath(new URL('./macos.mjs',import.meta.url))
  const cli=input=>spawnSync(process.execPath,[script,],{input,encoding:'utf8',windowsHide:true})
  const valid=cli('\uFEFF'+text)
  assert.equal(valid.status,0,valid.stderr)
  const bad=Buffer.from(text)
  bad[2]=0xff
  const duplicate='{"PRIVATE":1,"PRIVATE":2,'+text.slice(1)
  for(const input of [bad,duplicate]){
    const result=cli(input)
    assert.equal(result.status,1)
    assert.doesNotMatch(result.stdout+result.stderr,/PRIVATE|\uFFFD|\.mjs:/)
    assert.equal(result.stdout,'')
  }
})
