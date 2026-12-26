// Recompute the single archived Windows observation offline.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { createHash } from 'node:crypto'

const raw = readFileSync(new URL('./five-51893655132.json', import.meta.url), 'utf8').replace(/\r\n/g, '\n')
assert.equal(createHash('sha256').update(raw).digest('hex'), '011ec9d5c7b3ac19371af2889a64d7d33970c499af93a3a6d039bd36561cd5b9')
const { trial: t, ...meta } = JSON.parse(raw)
assert.deepEqual(meta, { schema: 'sav-five-v1', version: 'v0.2.0', synthetic: true, comparable: false, verifiedReplies: 5 })
assert(t.Complete && t.Failure === null && t.Comparable === false && t.Accounting === 'job-joint-ws-cpu-v1')
assert(t.LogicalProcessors === 4 && t.IntervalMs === 1000 && t.RequestedIntervals === 15 && t.Samples.length === 15)
let ticks = 0, ms = 0
const mb = t.Samples.map(s => {
  const delta = Number(s.CpuTicks100ns)
  assert(s.ElapsedMs > 950 && s.ElapsedMs < 1050 && s.ScanMs >= 0 && s.ScanMs < s.ElapsedMs)
  assert(Number.isSafeInteger(delta) && delta >= 0 && delta <= t.LogicalProcessors * s.ElapsedMs * 10000)
  assert(Number.isSafeInteger(s.PrivateWorkingSetBytes) && s.PrivateWorkingSetBytes > 0 && s.ActiveProcesses > 0)
  ticks += delta
  ms += s.ElapsedMs
  return s.PrivateWorkingSetBytes / 1e6
}).sort((a,b) => a-b)
console.log('Savrion 0.2.0, five open scripted turns, one run, no ranking', {
  seconds: ms / 1000, medianPrivateMB: mb[7], highestSampleMB: mb.at(-1),
  meanMachineCpuPercent: ticks / 10000 / ms / t.LogicalProcessors * 100
})
