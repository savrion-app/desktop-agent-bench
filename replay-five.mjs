// Recompute archived Windows observations offline.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { createHash } from 'node:crypto'

for (const [run, digest, schema] of [
  ['51893655132', '011ec9d5c7b3ac19371af2889a64d7d33970c499af93a3a6d039bd36561cd5b9', 'sav-five-v1'],
  ['51894551619', '662b31a5cda1ea40bf5bf64d36facd286ee2d97636147b1dc96a9fb7729ecac9', 'sav-five-v2']
]) {
  const raw = readFileSync(new URL('./five-' + run + '.json', import.meta.url), 'utf8').replace(/\r\n/g, '\n')
  assert.equal(createHash('sha256').update(raw).digest('hex'), digest)
  const { trial: t, beforeLengths, afterLengths, ...meta } = JSON.parse(raw)
  assert.deepEqual(meta, { schema, version: 'v0.2.0', synthetic: true, comparable: false, verifiedReplies: 5 })
  if (schema === 'sav-five-v2') {
    for (const lengths of [beforeLengths, afterLengths]) {
      assert(Array.isArray(lengths) && lengths.length === 5)
      assert(lengths.every(n => Number.isInteger(n) && n > 16 && n <= 916 && (n - 16) % 5 === 0))
    }
    assert(afterLengths.every((n, i) => n > beforeLengths[i]))
    console.log('Partial reply lengths in chat order', { beforeLengths, afterLengths })
  }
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
    run, seconds: ms / 1000, medianPrivateMB: mb[7], highestSampleMB: mb.at(-1),
    meanMachineCpuPercent: ticks / 10000 / ms / t.LogicalProcessors * 100
  })
}
