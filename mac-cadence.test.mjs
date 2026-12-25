import { test } from 'node:test'
import assert from 'node:assert/strict'
import { analyzeMac } from './macos.mjs'
import { auditCadence } from './mac-cadence.mjs'

const plan = { samples: 121, intervalNs: 1_000_000_000, toleranceNs: 125 }
function trace(at = i => i * 24_000_000, count = 121) {
  const root = { pid: 232343, startTicks: '1000' }
  return {
    schema: 'macos-idle-v1', root, timebase: { numer: 125, denom: 3 },
    requestedSamples: count,
    samples: Array.from({ length: count }, (_, i) => ({
      atTicks: String(18000000000000000000n + BigInt(at(i))),
      activeCPUs: 4, complete: true, pressure: 'normal',
      processes: [{ ...root, owner: 'app', userTicks: '0', systemTicks: '0', footprintBytes: 123 }]
    }))
  }
}

test('preserves the original summary and reports observed timing without assuming a schedule', () => {
  const run = trace()
  const result = auditCadence(run)
  assert.deepEqual(result.summary, analyzeMac(run))
  assert.equal(result.minIntervalSeconds, 1)
  assert.equal(result.maxIntervalSeconds, 1)
  assert.equal(result.cadenceMatches, null)
  assert.equal(result.passesImportAndCadence, null)
  assert.doesNotMatch(JSON.stringify(result), /232343|18000000000000000000|startTicks|atTicks/)
  assert.equal(auditCadence(run, plan).passesImportAndCadence, true)
})

test('a bunched schedule can span the full duration and still fail', () => {
  const result = auditCadence(trace(i => (i <= 80 ? i / 2 : i) * 24_000_000), plan)
  assert.equal(result.summary.elapsedSeconds, 120)
  assert.equal(result.summary.eligible, true)
  assert.equal(result.minIntervalSeconds, 0.5)
  assert.equal(result.maxIntervalSeconds, 41)
  assert.deepEqual(result.schedule, {
    ...plan, countMatches: true, shortIntervals: 80, longIntervals: 1, offScheduleSnapshots: 80
  })
  assert.equal(result.passesImportAndCadence, false)
})

test('inclusive tolerance uses exact Mach ticks even above the safe integer range', () => {
  for (const ticks of [-4, -3, 3, 4]) {
    const result = auditCadence(trace(i => i * 24_000_000 + (i === 50 ? ticks : 0)), plan)
    assert.equal(result.cadenceMatches, Math.abs(ticks) <= 3)
  }
})

test('drift can exceed tolerance with each gap inside the allowed range', () => {
  const result = auditCadence(trace(i => i * 24_000_001), plan)
  assert.equal(result.schedule.shortIntervals + result.schedule.longIntervals, 0)
  assert.equal(result.schedule.offScheduleSnapshots, 117)
  assert.equal(result.cadenceMatches, false)
})

test('timing cannot rescue excluded runs, and counts must match the independent plan', () => {
  const run = trace()
  run.samples[1].pressure = 'unknown'
  const result = auditCadence(run, plan)
  assert.equal(result.cadenceMatches, true)
  assert.equal(result.passesImportAndCadence, false)
  assert.equal(auditCadence(trace(undefined, 120), plan).cadenceMatches, false)
  for (const count of [0, 1]) {
    const short = trace(undefined, count)
    short.requestedSamples = 121
    const report = auditCadence(short, plan)
    assert.equal(report.cadenceMatches, false)
    assert.equal(report.minIntervalSeconds, null)
    assert.equal(report.maxIntervalSeconds, null)
  }
})

test('rejects invalid plans and preserves strict trace validation', () => {
  for (const change of [{ samples: 1 }, { toleranceNs: -1 }, { toleranceNs: plan.intervalNs },
    { intervalNs: 2 ** 53 }, { extra: true }, { intervalNs: 0.1 }]) {
    assert.throws(() => auditCadence(trace(), { ...plan, ...change }), TypeError)
  }
  assert.throws(() => auditCadence(trace(() => 0), plan), TypeError)
  assert.throws(() => auditCadence({ ...trace(), plan }, plan), TypeError)
})
