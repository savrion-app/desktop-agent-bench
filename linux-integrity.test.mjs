import { test } from 'node:test'
import assert from 'node:assert/strict'
import { observe } from './linux.mjs'
import { audit } from './linux-audit.mjs'

// A synthetic 100 Hz host. The three persistent processes each use 10 ticks/s.
// The private harness has no fallback to real procfs, timers or subprocesses.
async function simulate({ publish = false, move = false, lag = 0, count = 2, ticks = 100 } = {}) {
  let ms = 0, sample = 0
  const io = {
    list(path) { return [path.split('/')[2]] },
    read(path) {
      const pid = Number(path.split('/')[2])
      const moved = move && sample > 0
      if (path.endsWith('/stat')) {
        const parent = pid === 10 ? 2 : pid === 20 || moved ? 10 : 20
        return [pid, '(private)', 'S', parent, ...Array(9).fill(0),
          Math.floor(ms / 100), 0, ...Array(6).fill(0), pid].join(' ')
      }
      if (path.endsWith('/children')) {
        if (pid === 10) return moved ? '20 30' : '20'
        return pid === 20 && !moved ? '30' : ''
      }
      if (!path.endsWith('/smaps_rollup')) throw Error('unexpected path')
      if (pid === 10 && !sample) ms += lag
      return 'Pss: 100 kB\nPrivate_Clean: 20 kB\nPrivate_Dirty: 60 kB\n'
    }
  }
  return observe(['10', '--samples', String(count), '--ticks-per-second', String(ticks),
    '--root-start-ticks', '10', ...(publish ? ['--public'] : [])], {
    io, platform: 'linux', now: () => ms, sleep: async delay => { ms += delay; sample++ }
  })
}

test('61 snapshots cover 60 seconds with independently known CPU and memory', async () => {
  for (const publish of [false, true]) {
    const report = await simulate({ publish, count: 61 })
    assert.equal(report.summary.elapsedMs, 60000)
    assert.equal(report.summary.cpuPercentOneCore, 30)
    assert.equal(audit(report).reviewRequired, false)
    for (const sample of report.samples) {
      assert.equal(sample.treePssKiB, 300)
      assert.equal(sample.treePrivateResidentKiB, 240)
      assert.equal('processes' in sample, !publish)
    }
  }
})

test('raw audit flags a worker moving to the root even when the PID set is stable', async () => {
  const report = await simulate({ move: true })
  assert.equal(audit(report).samplesByIssue.parentChange, 1)
})

test('public audit should retain the same parent-change warning without exposing identities',
  async () => {
    const report = await simulate({ move: true, publish: true })
    assert.ok(audit(report).warnings.includes('reported-parent-change'))
    assert.equal(report.summary.cpuPercentOneCore, null)
    assert.doesNotMatch(JSON.stringify(report), /"(root|pid|parent|processes)":/)
  })

test('raw audit should catch a CPU summary inconsistent with all individual counters',
  async () => {
    const report = await simulate()
    report.summary.cpuPercentOneCore = 0
    assert.equal(audit(report).reviewRequired, true)
  })

test('audit should reject a timestamp before its scheduled deadline',
  async () => {
    const report = await simulate()
    report.samples[1].scheduledMs = 2000
    assert.equal(audit(report).reviewRequired, true)
  })

test('a slow first scan can shorten worker observation to one millisecond', async () => {
  const report = await simulate({ lag: 999 })
  const span = report.samples[1].processes[1].atMs - report.samples[0].processes[1].atMs
  assert.equal(span, 1)
  assert.equal(report.summary.cpuPercentOneCore, null)
  assert.ok(audit(report).warnings.includes('short-cpu-window'))
})

test('a late first observation anchors the remaining schedule', async () => {
  const report = await simulate({ count: 3 })
  for (const [i, s] of report.samples.entries()) {
    s.atMs += 5
    s.endMs += 5
    if (i) s.scheduledMs += 5
    for (const p of s.processes) p.atMs += 5
  }
  assert.equal(audit(report).reviewRequired, false)
})

test('short worker spans suppress the rate before redaction and remain detectable on older raw reports', async () => {
  for (const lag of [990, 980, 11]) {
    for (const publish of [false, true]) {
      const report = await simulate({ lag, publish })
      assert.equal(report.summary.cpuPercentOneCore, null)
      assert.ok(audit(report).warnings.includes('short-cpu-window'))
      if (!publish) {
        delete report.summary.shortCpuWindow
        report.summary.cpuPercentOneCore = 210
        assert.ok(audit(report).warnings.includes('short-cpu-window'))
      }
    }
  }
  assert.equal(audit(await simulate({ lag: 10 })).reviewRequired, false)
})

test('legacy public reports lack evidence that can be reconstructed from raw records', async () => {
  for (const key of ['parentChanged', 'shortCpuWindow']) {
    for (const publish of [false, true]) {
      const report = await simulate({ publish })
      delete report.summary[key]
      const result = audit(report)
      assert.equal(result.reviewRequired, publish)
      assert.equal(result.warnings.includes('public-signals-unavailable'), publish)
    }
  }
})

test('a late start cannot excuse a deadline inside a previous scan', async () => {
  for (const publish of [false, true]) {
    const report = await simulate({ count: 3, publish })
    const [, second, third] = report.samples
    Object.assign(second, { atMs: 1900, endMs: 2100, scanMs: 200 })
    Object.assign(third, { atMs: 2800, endMs: 2800 })
    for (const s of [second, third]) for (const p of s.processes ?? []) p.atMs = s.atMs
    report.summary.elapsedMs = 2800
    report.summary.cpuPercentOneCore = 30 * 2000 / 2800
    assert.equal(audit(report).samplesByIssue.invalidTime, 1)
    Object.assign(second, { endMs: 2000, scanMs: 100 })
    assert.equal(audit(report).reviewRequired, false)
  }
})
