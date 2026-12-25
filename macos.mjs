// Offline only. Accept one JSON observation on stdin and print aggregate results.
import { pathToFileURL } from 'node:url'
import { parseInput, readInput } from './report.mjs'
import { summarize } from './stats.mjs'

function check(ok) {
  if (!ok) throw new TypeError('Invalid macOS observation')
}
function fields(row, names) {
  const keys = names.split(' ')
  check(row && typeof row === 'object' && !Array.isArray(row) &&
    keys.length === Object.keys(row).length && keys.every(k => Object.hasOwn(row, k)))
}
function positive(value) {
  check(Number.isSafeInteger(value) && value > 0)
}
function ticks(value) {
  check(typeof value === 'string' && /^(0|[1-9][0-9]{0,19})$/.test(value))
  const n = BigInt(value)
  check(n <= 0xffffffffffffffffn)
  return n
}
const series = () => ({ ticks: 0n, footprint: [], cpu: [] })

// CPU and observation timestamps are Mach ticks in the same timebase.
// Subtract as integers before converting deltas to floating point.
export function analyzeMac(run) {
  fields(run, 'schema requestedSamples timebase root samples')
  check(run.schema === 'macos-idle-v1')
  positive(run.requestedSamples)
  fields(run.timebase, 'numer denom')
  const { numer, denom } = run.timebase
  for (const n of [numer, denom]) { positive(n); check(n <= 0xffffffff) }
  fields(run.root, 'pid startTicks')
  positive(run.root.pid)
  ticks(run.root.startTicks)
  check(Array.isArray(run.samples) && run.samples.length <= run.requestedSamples)
  const reasons = new Set()
  const owned = series(), inclusive = series()
  const seconds = t => Number(t) * numer / denom / 1e9
  let first, previous, priorCores, priorRows, failed = 0, ambiguous = false
  let pressure = false, capacity = 0n
  for (const sample of run.samples) {
    fields(sample, 'atTicks activeCPUs pressure complete processes')
    const at = ticks(sample.atTicks)
    positive(sample.activeCPUs)
    check(['normal', 'elevated', 'unknown'].includes(sample.pressure))
    check(typeof sample.complete === 'boolean' && Array.isArray(sample.processes))
    if (!sample.complete) failed++
    if (sample.pressure !== 'normal') pressure = true
    if (first === undefined) first = at
    const elapsed = at - (previous ?? at)
    if (previous !== undefined) {
      check(elapsed > 0n)
      if (priorCores !== sample.activeCPUs) reasons.add('capacity-changed')
      capacity += elapsed * BigInt(priorCores)
    }
    const rows = new Map()
    let bytes = 0, extra = 0, dt = 0n, other = 0n
    for (const row of sample.processes) {
      fields(row, 'pid startTicks owner userTicks systemTicks footprintBytes')
      positive(row.pid)
      check(!rows.has(row.pid))
      check(row.owner === 'app' || row.owner === 'uncertain')
      const start = ticks(row.startTicks)
      const user = ticks(row.userTicks), system = ticks(row.systemTicks)
      check(start <= at)
      check(Number.isSafeInteger(row.footprintBytes) && row.footprintBytes >= 0)
      const confirmed = row.owner === 'app'
      if (confirmed) bytes += row.footprintBytes
      else { extra += row.footprintBytes; ambiguous = true }
      check(Number.isSafeInteger(bytes + extra))
      const old = priorRows?.get(row.pid)
      if (priorRows && (!old || start !== old.start || confirmed !== old.confirmed)) {
        reasons.add('membership-changed')
      } else if (old) {
        if (user < old.user || system < old.system) reasons.add('counter-decreased')
        const delta = user - old.user + system - old.system
        if (confirmed) dt += delta
        else other += delta
      }
      rows.set(row.pid, { start, confirmed, user, system })
    }
    const root = rows.get(run.root.pid)
    if (!root?.confirmed || root.start !== ticks(run.root.startTicks)) reasons.add('root-unverified')
    if (priorRows && rows.size !== priorRows.size) reasons.add('membership-changed')
    owned.footprint.push(bytes / 1048576)
    inclusive.footprint.push((bytes + extra) / 1048576)
    if (priorRows) {
      if (dt + other > elapsed * BigInt(priorCores)) reasons.add('cpu-over-capacity')
      for (const [s, delta] of [[owned, dt], [inclusive, dt + other]]) {
        s.ticks += delta
        s.cpu.push(100 * Number(delta) / Number(elapsed))
      }
    }
    previous = at
    priorCores = sample.activeCPUs
    priorRows = rows
  }
  if (failed || run.samples.length !== run.requestedSamples) reasons.add('incomplete')
  if (run.samples.length < 2) reasons.add('no-interval')
  const valid = reasons.size === 0
  if (pressure) reasons.add('pressure-not-normal')
  if (ambiguous) reasons.add('uncertain-ownership')
  function totals(s) {
    if (!valid) return null
    const { median, p95, max } = summarize(s.footprint)
    return {
      cpuSeconds: seconds(s.ticks),
      cpuPercentOneCore: 100 * Number(s.ticks) / Number(previous - first),
      cpuPercentActiveMachine: 100 * Number(s.ticks) / Number(capacity),
      p95IntervalPercentOneCore: summarize(s.cpu).p95,
      footprintMiB: { median, p95, peakSampled: max }
    }
  }
  return {
    schema: 'macos-idle-summary-v1', requestedSamples: run.requestedSamples,
    samples: run.samples.length, incompleteSamples: failed,
    complete: !reasons.has('incomplete'), eligible: !reasons.size, reasons: [...reasons],
    elapsedSeconds: first === undefined ? null : seconds(previous - first),
    confirmed: totals(owned), includingUncertain: ambiguous ? totals(inclusive) : null
  }
}

export function importMac(text) {
  try { return analyzeMac(parseInput(text)) }
  catch { throw new TypeError('Invalid macOS observation') }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    check(process.argv.length === 2)
    const result = analyzeMac(readInput('-'))
    console.log(JSON.stringify(result, null, 2))
    if (!result.eligible) process.exitCode = 2
  } catch {
    console.error('Expected a valid macos-idle-v1 JSON observation on stdin.')
    process.exitCode = 1
  }
}
