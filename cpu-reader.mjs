import { readFileSync } from 'node:fs'
import { pathToFileURL } from 'node:url'

const fields = [
  'schema', 'complete', 'requestedIntervals', 'intervalMs', 'observedIntervals',
  'attributedIntervals', 'observerFailure', 'observerIndex', 'diagnosticFailure',
  'diagnosticIndex', 'uncertain', 'negativeIntervals', 'counterMovedDuringScan', 'membershipChanged', 'ticks100ns'
]
const buckets = ['Root', 'SameImage', 'WebView', 'Engine', 'ConsoleHost', 'Other']
const tickNames = [
  'Job', ...buckets, 'Residual', 'StartOpen', 'StartClose', 'EndOpen', 'EndClose',
  'ResidualLow', 'ResidualHigh'
]

function check(ok) {
  if (!ok) throw new Error('Invalid CPU diagnostic')
}
function exactKeys(obj, keys) {
  check(obj && typeof obj === 'object' && !Array.isArray(obj))
  check(Object.keys(obj).length === keys.length && keys.every(k => Object.hasOwn(obj, k)))
}
function int32(n, lower = 0) {
  check(Number.isInteger(n) && n >= lower && n <= 2147483647)
}
function failure(code, index, allowed, completed, requested) {
  if (code === null) return check(index === null)
  check(allowed.includes(code))
  int32(index)
  check(index <= Math.max(0, requested) && completed === Math.max(0, index - 1))
}

function validate(r) {
  exactKeys(r, fields)
  check(r.schema === 'cpu-diagnostic-v1' && typeof r.complete === 'boolean')
  const { requestedIntervals: n, observedIntervals: seen, attributedIntervals: split } = r
  const args = r.observerFailure === 'arguments'
  int32(n, args ? -2147483648 : 1)
  int32(r.intervalMs, args ? -2147483648 : 1)
  int32(seen)
  int32(split)
  check(split <= seen && seen <= Math.max(0, n))
  failure(r.observerFailure, r.observerIndex,
    ['arguments','membership','identity','counters','timing','read','withheld'], seen, n)
  failure(r.diagnosticFailure, r.diagnosticIndex,
    ['classification','identity','counters','withheld'], split, n)
  if (args) check(r.observerIndex === 0 && r.diagnosticFailure === null)
  if (r.observerFailure === null) check(seen === n)
  if (r.diagnosticFailure === null) check(split === seen)
  if (r.observerIndex !== null && r.diagnosticIndex !== null) check(r.diagnosticIndex <= r.observerIndex)
  check(r.complete === (r.observerFailure === null && r.diagnosticFailure === null))
  if (!r.complete) {
    check(r.uncertain === true && r.negativeIntervals === null &&
      r.counterMovedDuringScan === null && r.membershipChanged === null && r.ticks100ns === null)
    return r
  }

  exactKeys(r.ticks100ns, tickNames)
  const t = {}
  for (const key of tickNames) {
    const value = r.ticks100ns[key]
    check(typeof value === 'string' && /^(?:0|-?[1-9][0-9]{0,28})$/.test(value))
    t[key] = BigInt(value)
    if (!key.startsWith('Residual')) check(t[key] >= 0n)
    if (buckets.includes(key)) check(t[key] <= 79228162514264337593543950335n) // C# decimal
  }
  check(t.StartOpen <= t.StartClose && t.StartClose <= t.EndOpen &&
    t.EndOpen <= t.EndClose && t.EndClose <= 9223372036854775807n)
  check(t.Job === t.EndOpen - t.StartOpen)
  const assigned = buckets.reduce((sum, key) => sum + t[key], 0n)
  check(t.Residual === t.Job - assigned)
  check(t.ResidualLow === t.Residual - (t.StartClose - t.StartOpen))
  check(t.ResidualHigh === t.Residual + (t.EndClose - t.EndOpen))

  const moved = r.counterMovedDuringScan
  const neg = r.negativeIntervals
  int32(neg)
  check(typeof moved === 'boolean' && typeof r.membershipChanged === 'boolean' && neg <= n)
  const endpointsMoved = t.StartOpen !== t.StartClose || t.EndOpen !== t.EndClose
  if (endpointsMoved) check(moved)
  else if (moved) check(n > 1 && t.Job > 0n)
  // Aggregate data can disprove some flags, but cannot reconstruct every interval.
  check(BigInt(neg) <= assigned)
  if (neg === 0) check(t.Residual >= 0n)
  if (neg === n) check(t.Residual <= -BigInt(n))
  check(r.uncertain === (r.membershipChanged || moved || neg > 0 || t.Residual !== 0n))
  return { ...r, ticks100ns: t }
}

export function readDiagnostic(raw) {
  try {
    check(typeof raw === 'string')
    const record = JSON.parse(raw, (key, value, context) => {
      if (typeof value === 'number') check(/^(?:0|-?[1-9][0-9]*)$/.test(context.source))
      return value
    })
    const parsed = validate(record)
    // Count key tokens before accepting JSON.parse's last-write-wins behavior.
    // All objects have exact schemas, so an extra key token means a duplicate.
    let keys = 0
    for (const token of raw.matchAll(/"(?:\\.|[^"\\])*"(\s*:)?/g)) if (token[1]) keys++
    check(keys === fields.length + (parsed.complete ? tickNames.length : 0))
    return parsed
  } catch {
    throw new Error('Invalid CPU diagnostic')
  }
}

function ms(ticks) {
  const magnitude = ticks < 0n ? -ticks : ticks
  return (ticks < 0n ? '-' : '') + magnitude / 10000n + '.' +
    String(magnitude % 10000n).padStart(4, '0')
}

export function summarize(raw) {
  const r = readDiagnostic(raw)
  if (!r.complete) {
    const lines = ['Incomplete CPU diagnostic. Totals withheld.']
    if (r.observerFailure) lines.push('Observer ' + r.observerFailure + ' at scan ' + r.observerIndex)
    if (r.diagnosticFailure) lines.push('Diagnostic ' + r.diagnosticFailure + ' at scan ' + r.diagnosticIndex)
    return { code: 2, text: lines.join('\n') }
  }
  const t = r.ticks100ns
  const lines = [
    r.uncertain ? 'Uncertain CPU attribution' : 'CPU diagnostic with no flagged discrepancies',
    'Intervals ' + r.observedIntervals + ' / negative residuals ' + r.negativeIntervals +
      ' / counter moved during scan ' + (r.counterMovedDuringScan ? 'yes' : 'no'),
    'Membership changed ' + (r.membershipChanged ? 'yes' : 'no'),
    ...['Job', ...buckets, 'Residual'].map(k => k.padEnd(13) + ms(t[k]) + ' ms'),
    'Endpoint residual range ' + ms(t.ResidualLow) + ' to ' + ms(t.ResidualHigh) + ' ms'
  ]
  return { code: r.uncertain ? 2 : 0, text: lines.join('\n') }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    check(process.argv.length === 3)
    const raw = readFileSync(process.argv[2] === '-' ? 0 : process.argv[2], 'utf8')
    const summary = summarize(raw)
    console.log(summary.text)
    process.exitCode = summary.code
  } catch {
    console.error('Cannot read CPU diagnostic')
    process.exitCode = 1
  }
}
