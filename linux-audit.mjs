// Offline only. node linux-audit.mjs < observer.json
// Exit 0 means no observed inconsistency, 1 means flagged data, 2 means invalid input.
// Both raw and --public linux.mjs output are accepted. Never echo input strings or IDs.
import { parseInput, readInput } from './report.mjs'
import { pathToFileURL } from 'node:url'

const nonnegative = n => Number.isFinite(n) && n >= 0
const count = n => Number.isSafeInteger(n) && n >= 0
const positive = n => count(n) && n > 0
const check = ok => { if (!ok) throw new Error('Invalid observer JSON') }
const invalid = () => ({ error: 'Expected one Linux observer JSON report on stdin.' })

export function audit(report) {
  const { samples, summary, requestedSamples, requestedIntervalMs: period, ticksPerSecond } = report
  check(Array.isArray(samples) && samples.length && positive(requestedSamples) && positive(period))
  check(summary && ['complete', 'membershipChanged', 'invalidCountersOrTime'].every(k => typeof summary[k] === 'boolean'))
  const signals = ['parentChanged', 'shortCpuWindow']
  for (const key of signals) {
    if (key in summary) check(typeof summary[key] === 'boolean')
  }
  check(count(summary.failures) && (summary.cpuPercentOneCore === null || nonnegative(summary.cpuPercentOneCore)))
  check(ticksPerSecond === null || positive(ticksPerSecond))
  const raw = 'root' in report
  if (raw) check(positive(report.root))
  const issues = {
    readFailures: 0, missingMemory: 0, missedDeadlines: 0, slowScan: 0, longGap: 0,
    invalidTime: 0, processCountChange: 0, identityChange: 0, parentChange: 0,
    counterRegression: 0, inconsistentRecords: 0
  }
  const sightings = new Map()
  let affected = 0, failures = 0, missed = 0, maxGap = 0, maxBlind = 0, maxScan = 0
  let prior
  for (const [i, s] of samples.entries()) {
    check(Array.isArray(s.failures) && count(s.processCount) && count(s.missedDeadlines))
    check([s.atMs, s.endMs, s.scanMs, s.scheduledMs].every(nonnegative))
    check(raw ? Array.isArray(s.processes) : !('processes' in s))
    const prev = samples[i - 1]
    const flags = new Set()
    failures += s.failures.length
    missed += s.missedDeadlines
    if (s.failures.length) flags.add('readFailures')
    if (!count(s.treePssKiB) || !count(s.treePrivateResidentKiB)) flags.add('missingMemory')
    if (!s.processCount || (s.failures.length && (s.treePssKiB !== null || s.treePrivateResidentKiB !== null))) flags.add('inconsistentRecords')
    if (s.missedDeadlines) flags.add('missedDeadlines')
    if (s.scanMs >= period) flags.add('slowScan')
    maxScan = Math.max(maxScan, s.scanMs)
    if (s.endMs < s.atMs || Math.abs(s.endMs - s.atMs - s.scanMs) > 1e-6) flags.add('invalidTime')
    // The observer anchors subsequent deadlines to the first actual start.
    const expected = prev ? (i === 1 ? prev.atMs : prev.scheduledMs) + (s.missedDeadlines + 1) * period : 0
    if ((!prev && s.missedDeadlines) || Math.abs(s.scheduledMs - expected) > 1e-6 ||
        s.atMs + 1e-6 < s.scheduledMs) flags.add('invalidTime')
    if (prev) {
      const gap = s.atMs - prev.atMs
      if (gap <= 0 || s.atMs < prev.endMs || s.scheduledMs + 1e-6 < prev.endMs) flags.add('invalidTime')
      if (gap >= 2 * period) flags.add('longGap')
      if (prev.processCount !== s.processCount) flags.add('processCountChange')
      maxGap = Math.max(maxGap, gap)
      maxBlind = Math.max(maxBlind, s.atMs - prev.endMs)
    }
    if (raw) {
      const current = new Map()
      let pss = 0, resident = 0
      for (const p of s.processes) {
        check(positive(p.pid) && count(p.startTicks) && (p.parent === null || positive(p.parent)))
        check(count(p.userTicks) && count(p.systemTicks) && nonnegative(p.atMs))
        if (p.atMs < s.atMs || p.atMs > s.endMs) flags.add('invalidTime')
        if (current.has(p.pid) || (p.pid === report.root ? p.parent !== null :
          !current.has(p.parent) || current.get(p.parent).startTicks > p.startTicks)) flags.add('inconsistentRecords')
        if (!count(p.pssKiB) || !count(p.privateResidentKiB)) flags.add('missingMemory')
        else { pss += p.pssKiB; resident += p.privateResidentKiB }
        const old = prior?.get(p.pid)
        if (prior && old?.startTicks !== p.startTicks) flags.add('identityChange')
        if (old?.startTicks === p.startTicks) {
          if (old.parent !== p.parent) flags.add('parentChange')
          if (p.userTicks < old.userTicks || p.systemTicks < old.systemTicks) flags.add('counterRegression')
          if (p.atMs <= old.atMs) flags.add('invalidTime')
        }
        current.set(p.pid, p)
        const key = p.pid + '/' + p.startTicks
        const seen = sightings.get(key)
        if (seen) seen.count++
        else sightings.set(key, { first: i, count: 1 })
      }
      if (prior && prior.size !== current.size) flags.add('identityChange')
      if (!current.has(report.root) || s.processCount !== current.size ||
          (!s.failures.length && (pss !== s.treePssKiB || resident !== s.treePrivateResidentKiB))) flags.add('inconsistentRecords')
      prior = current
    }
    if (flags.size) affected++
    for (const flag of flags) issues[flag]++
  }
  const span = samples.at(-1).atMs - samples[0].atMs
  const warnings = []
  if (samples.length !== requestedSamples) warnings.push('sample-count-mismatch')
  if (samples.length < 2) warnings.push('no-interval')
  if (!summary.complete || failures !== summary.failures || summary.elapsedMs !== span) warnings.push('incomplete-or-inconsistent-summary')
  if (!raw && signals.some(key => !Object.hasOwn(summary, key))) warnings.push('public-signals-unavailable')
  if (summary.parentChanged) warnings.push('reported-parent-change')
  if (summary.shortCpuWindow) warnings.push('short-cpu-window')
  if (summary.membershipChanged) warnings.push('reported-membership-change')
  if (summary.invalidCountersOrTime) warnings.push('reported-counter-or-time-issue')
  if (ticksPerSecond === null || summary.cpuPercentOneCore === null) warnings.push('cpu-rate-unavailable')
  if (raw && !affected && !warnings.length) {
    const baseline = new Map(samples[0].processes.map(p => [p.pid, p]))
    let expectedCpu = 0
    for (const p of samples.at(-1).processes) {
      const first = baseline.get(p.pid)
      const windowMs = p.atMs - first.atMs
      const elapsedTicks = windowMs * ticksPerSecond / 1000
      if (elapsedTicks <= 1 || span - windowMs > 1000 / ticksPerSecond + 1e-6) {
        warnings.push('short-cpu-window')
        break
      }
      const used = (p.userTicks - first.userTicks) + (p.systemTicks - first.systemTicks)
      expectedCpu += 100 * used / elapsedTicks
    }
    if (!warnings.length && Math.abs(summary.cpuPercentOneCore - expectedCpu) > 1e-9 * Math.max(1, expectedCpu)) {
      warnings.push('cpu-summary-mismatch')
    }
  }
  // A single interior appearance can also reflect missed reads. It is not a lifetime estimate.
  const isolated = [...sightings.values()].filter(x => x.count === 1 && x.first > 0 && x.first < samples.length - 1).length
  return {
    scope: raw ? 'observed identities and aggregates' : 'aggregates only',
    limitation: 'Polling can miss short-lived or reparented work even with no flags. Independent lifecycle evidence is needed for whole-app claims.',
    reviewRequired: affected > 0 || warnings.length > 0,
    samples: samples.length, affectedSamples: affected, samplesByIssue: issues,
    failureEvents: failures, missedDeadlines: missed, interiorSingleSightings: raw ? isolated : null,
    elapsedMs: span, maxScanMs: maxScan, maxStartGapMs: samples.length > 1 ? maxGap : null,
    maxBetweenScansMs: samples.length > 1 ? maxBlind : null, warnings
  }
}

export function auditText(text) {
  try { return audit(parseInput(text)) }
  catch { return invalid() }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  let result = invalid()
  if (process.argv.length === 2) {
    try { result = audit(readInput('-')) } catch { /* No raw OS errors. */ }
  }
  console.log(JSON.stringify(result))
  process.exitCode = result.error ? 2 : result.reviewRequired ? 1 : 0
}
