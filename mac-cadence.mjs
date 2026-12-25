import { pathToFileURL } from 'node:url'
import { analyzeMac } from './macos.mjs'
import { readInput } from './report.mjs'

// Keep policy outside the observation. A trace cannot select its own tolerance.
export function auditCadence(run, plan) {
  const summary = analyzeMac(run)
  let schedule = null
  const { numer, denom } = run.timebase
  const scale = ns => BigInt(ns) * BigInt(denom)
  const toSeconds = ticks => Number(ticks) * numer / denom / 1e9
  let target, tolerance
  if (plan !== undefined) {
    const { samples, intervalNs, toleranceNs } = plan
    if (Object.keys(plan).length !== 3 ||
        ![samples, intervalNs, toleranceNs].every(Number.isSafeInteger) ||
        samples < 2 || intervalNs <= 0 || toleranceNs < 0 || toleranceNs >= intervalNs) {
      throw new TypeError('Invalid cadence plan')
    }
    target = scale(intervalNs)
    tolerance = scale(toleranceNs)
    schedule = {
      samples, intervalNs, toleranceNs,
      countMatches: samples === summary.samples && samples === summary.requestedSamples,
      shortIntervals: 0, longIntervals: 0, offScheduleSnapshots: 0
    }
  }
  let first, previous, min, max
  for (const [index, sample] of run.samples.entries()) {
    const at = BigInt(sample.atTicks)
    if (index === 0) first = at
    else {
      const gap = at - previous
      if (min === undefined || gap < min) min = gap
      if (max === undefined || gap > max) max = gap
      if (schedule) {
        const scaledGap = gap * BigInt(numer)
        if (scaledGap < target - tolerance) schedule.shortIntervals++
        if (scaledGap > target + tolerance) schedule.longIntervals++
        const offset = (at - first) * BigInt(numer) - BigInt(index) * target
        if (offset < -tolerance || offset > tolerance) schedule.offScheduleSnapshots++
      }
    }
    previous = at
  }
  const cadenceMatches = schedule && schedule.countMatches &&
    !schedule.shortIntervals && !schedule.longIntervals && !schedule.offScheduleSnapshots
  return {
    schema: 'macos-cadence-v1', summary,
    minIntervalSeconds: min === undefined ? null : toSeconds(min),
    maxIntervalSeconds: max === undefined ? null : toSeconds(max),
    schedule, cadenceMatches,
    passesImportAndCadence: schedule && summary.eligible && cadenceMatches
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    const args = process.argv.slice(2)
    if (args.length && (args.length !== 3 || args.some(s => !/^(0|[1-9][0-9]*)$/.test(s)))) {
      throw new TypeError('Invalid arguments')
    }
    const [samples, intervalNs, toleranceNs] = args.map(Number)
    const result = auditCadence(readInput('-'), args.length ? { samples, intervalNs, toleranceNs } : undefined)
    console.log(JSON.stringify(result, null, 2))
    if (!result.summary.eligible || result.cadenceMatches === false) process.exitCode = 2
  } catch {
    console.error('Expected macos-idle-v1 on stdin and optional samples intervalNs toleranceNs.')
    process.exitCode = 1
  }
}
