import { spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { observe } from './linux.mjs'
import { audit, auditText } from './linux-audit.mjs'

// All inputs are generated here. No shell, actual clock, procfs or stored observations.
async function fixture({ publish = false, middleChild = false, hiddenChild = false } = {}) {
  let time = 0
  const active = () => (middleChild && time === 1000) || (hiddenChild && time > 100 && time < 800)
  const io = {
    list: path => [path.split('/')[2]],
    read(path) {
      const pid = path.split('/')[2]
      if (path.endsWith('/children')) return pid === '45678' && active() ? '45679' : ''
      if (path.endsWith('/smaps_rollup')) return 'Pss: 100 kB\nPrivate_Clean: 1 kB\nPrivate_Dirty: 20 kB\n'
      const fields = Array(20).fill(0)
      fields[1] = pid === '45678' ? 1 : 45678
      fields[11] = 100 + time / 1000
      fields[19] = 983456
      return pid + ' (sentinel) ' + fields.join(' ')
    }
  }
  const args = ['45678', '--samples', '3', '--ticks-per-second', '250']
  if (publish) args.push('--public')
  return observe(args, { platform: 'linux', io, now: () => time, sleep: async ms => { time += ms } })
}

test('identical outputs for idle and invisible work still warn about polling', async () => {
  const result = audit(await fixture())
  assert.deepEqual(result, audit(await fixture({ hiddenChild: true })))
  assert.equal(result.affectedSamples, 0)
  assert.equal(result.reviewRequired, false)
  assert.equal(result.maxBetweenScansMs, 1000)
  assert.match(result.limitation, /miss short-lived/)
})

test('one visible child affects arrival and departure intervals in both modes', async () => {
  for (const publish of [false, true]) {
    const result = audit(await fixture({ publish, middleChild: true }))
    assert.equal(result.affectedSamples, 2)
    assert.equal(result.samplesByIssue.processCountChange, 2)
    assert.equal(result.interiorSingleSightings, publish ? null : 1)
    assert.ok(result.warnings.includes('reported-membership-change'))
    assert.ok(result.reviewRequired)
    assert.doesNotMatch(JSON.stringify(result), /45678|45679|983456|sentinel|pid/i)
  }
})

test('raw audit independently detects replacement under the same numeric ID', async () => {
  const report = await fixture()
  report.samples[2].processes[0].startTicks++
  report.samples[2].processes[0].userTicks = 1
  const result = audit(report)
  assert.equal(result.samplesByIssue.identityChange, 1)
  assert.equal(result.samplesByIssue.processCountChange, 0)
  assert.equal(result.samplesByIssue.counterRegression, 0)
  assert.equal(result.reviewRequired, true)
})

test('failure events, distinct affected samples and suppressed metadata', async () => {
  const report = await fixture()
  const middle = report.samples[1]
  middle.failures = Array(3).fill({ pid: 45678, reason: 'sentinel', stage: 'sentinel' })
  middle.treePssKiB = middle.treePrivateResidentKiB = null
  middle.processes[0].pssKiB = null
  const result = auditText('\uFEFF' + JSON.stringify(report))
  assert.equal(result.failureEvents, 3)
  assert.equal(result.samplesByIssue.readFailures, 1)
  assert.equal(result.samplesByIssue.missingMemory, 1)
  assert.equal(result.affectedSamples, 1)
  assert.doesNotMatch(JSON.stringify(result), /45678|983456|sentinel|pid/i)
})

test('counter and aggregate errors are flagged independently of reported success', async () => {
  const report = await fixture()
  report.samples[1].treePssKiB++
  report.samples[2].processes[0].userTicks = 0
  const result = audit(report)
  assert.equal(result.samplesByIssue.counterRegression, 1)
  assert.equal(result.samplesByIssue.inconsistentRecords, 1)
  assert.equal(result.affectedSamples, 2)
})

test('lost deadlines and scan cost use measured times', async () => {
  const report = await fixture({ publish: true })
  Object.assign(report.samples[1], { scanMs: 1250, endMs: 2250 })
  Object.assign(report.samples[2], { atMs: 4000, scheduledMs: 4000, endMs: 4000, missedDeadlines: 2 })
  report.summary.elapsedMs = 4000
  const result = audit(report)
  assert.equal(result.missedDeadlines, 2)
  assert.equal(result.samplesByIssue.missedDeadlines, 1)
  assert.equal(result.samplesByIssue.longGap, 1)
  assert.equal(result.samplesByIssue.slowScan, 1)
  assert.equal(result.maxStartGapMs, 3000)
  assert.equal(result.maxBetweenScansMs, 1750)
})

test('malformed or mixed raw/public data cannot echo input', async () => {
  const report = await fixture()
  delete report.root
  for (const text of ['sentinel', 'null', '{}', JSON.stringify(report), '{"error":"sentinel"}']) {
    const result = auditText(text)
    assert.ok(result.error)
    assert.doesNotMatch(JSON.stringify(result), /45678|983456|sentinel|pid/i)
  }
})

test('strict stdin accepts a UTF-8 BOM and rejects duplicate keys or damaged bytes privately',async()=>{
  const text=JSON.stringify(await fixture())
  const script=fileURLToPath(new URL('./linux-audit.mjs',import.meta.url))
  const cli=input=>spawnSync(process.execPath,[script,],{input,encoding:'utf8',windowsHide:true})
  const valid=cli('\uFEFF'+text)
  assert.equal(valid.status,0,valid.stderr)
  const bad=Buffer.from(text)
  bad[bad.indexOf('monotonic')]=0xff
  const duplicate='{"PRIVATE":1,"PRIVATE":2,'+text.slice(1)
  for(const input of [bad,duplicate]){
    const result=cli(input)
    assert.equal(result.status,2)
    assert.doesNotMatch(result.stdout+result.stderr,/PRIVATE|\uFFFD|\.mjs:/)
    assert.ok(JSON.parse(result.stdout).error)
  }
})
