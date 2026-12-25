import { readFileSync } from 'node:fs'
import { pathToFileURL } from 'node:url'
import { plan } from './order.mjs'
import { paired, summarize } from './stats.mjs'

function check(ok, message) {
  if (!ok) throw new TypeError(message)
}

function fields(obj, keys, label) {
  check(obj && typeof obj === 'object' && !Array.isArray(obj) &&
    Object.keys(obj).length === keys.length && keys.every(k => Object.hasOwn(obj, k)),
    label + ' must contain exactly ' + keys.join(', '))
}

function text(value, field) {
  check(typeof value === 'string' && value.length && value.trim() === value &&
    !/[\x00-\x1f\x7f]/.test(value), field + ' must be nonempty text without surrounding whitespace or controls')
}

export function readInput(file) {
  const bytes = readFileSync(file === '-' ? 0 : file)
  // Leave the optional BOM for parseInput. Replacing bad bytes could change labels.
  const decoder = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true })
  return parseInput(decoder.decode(bytes))
}

// JSON.parse validates syntax but discards earlier duplicate fields. Inspect the
// original tokens before accepting the result. A string followed by ':' is a key.
export function parseInput(raw) {
  const source = raw.replace(/^\uFEFF/, '')
  const data = JSON.parse(source)
  const stack = []
  for (const [token] of source.matchAll(/"(?:[^"\\]|\\.)*"\s*:?|[{}]/g)) {
    if (token === '{') stack.push(new Set())
    else if (token === '}') stack.pop()
    else if (token.endsWith(':')) {
      const key = JSON.parse(token.slice(0, -1))
      const keys = stack.at(-1)
      check(!keys.has(key), 'Duplicate JSON field ' + JSON.stringify(key))
      keys.add(key)
    }
  }
  return data
}

/** Validate structure first. Well-formed but ineligible datasets keep their raw observations. */
export function report(data) {
  fields(data, ['workload','condition','comparable','seed','apps','rounds','runs'], 'Input')
  const { workload, condition, comparable, seed, apps, rounds, runs } = data
  for (const [k,v] of Object.entries({workload, condition, seed})) text(v,k)
  check(typeof comparable === 'boolean', 'comparable must be a boolean')
  check(Number.isSafeInteger(rounds) && rounds > 0, 'rounds must be a positive safe integer')
  check(Array.isArray(runs), 'runs must be an array')
  // Validate labels without allocating an entire schedule for an incomplete file.
  plan(1, seed, apps)
  const results = new Map(apps.map(app => [app, []]))
  const reasons = new Set(), failures = []
  if (!comparable) reasons.add('Conditions declared incomparable')
  const n = apps.length, cycle = n % 2 ? 2 * n : n
  if (rounds % cycle) reasons.add('Incomplete balance cycle')
  const complete = runs.length === rounds * n
  if (!complete) reasons.add('Run count differs from schedule')
  const schedule = complete ? plan(rounds, seed, apps) : null
  for (const [i, run] of runs.entries()) {
    const label = 'runs[' + i + ']'
    const failed = run != null && Object.hasOwn(run, 'failure')
    fields(run, ['round','app','condition',failed ? 'failure' : 'ms'], label)
    check(Number.isSafeInteger(run.round) && run.round >= 1, label + '.round must be a positive integer')
    text(run.condition,label+'.condition')
    text(run.app,label+'.app')
    if (run.condition !== condition) reasons.add('Mixed conditions')
    if (!results.has(run.app)) reasons.add('Unscheduled app')
    const row = Math.floor(i / n)
    if (schedule && (run.round !== row + 1 || run.app !== schedule[row][i % n])) {
      reasons.add('Order, round or app differs from schedule')
    }
    if (failed) {
      text(run.failure,label+'.failure')
      failures.push({index:i,...run})
      reasons.add('Failed runs')
    } else {
      check(Number.isFinite(run.ms) && run.ms >= 0, label+'.ms must be finite and nonnegative')
      results.get(run.app)?.push(run.ms)
    }
  }
  const eligible = !reasons.size
  const summaries = apps.map(app => {
    const values = results.get(app)
    return { app, successful: values.length, failed: failures.filter(r => r.app === app).length,
      ms: values.length ? summarize(values) : null }
  })
  const comparisons = eligible ? summaries.flatMap((base,i) => summaries.slice(i+1).map(other => {
    const before = results.get(base.app), after = results.get(other.app)
    const difference = paired(before,after)
    const faster = after.filter((t,j) => t < before[j]).length
    const slower = after.filter((t,j) => t > before[j]).length
    const medianGapMs = other.ms.median - base.ms.median
    const directionConflict = new Set([medianGapMs, difference.medianDelta, slower - faster].map(Math.sign)).size > 1
    return { baseline:base.app, app:other.app, medianGapMs, ...difference,
      faster, equal:after.length - faster - slower, slower, directionConflict }
  })) : null
  const conflict = comparisons?.some(c=>c.directionConflict) ?? false
  const ranking = eligible && !conflict ? summaries.slice().sort((a,b) => a.ms.median - b.ms.median)
    .map(({app,ms}) => ({app,medianMs:ms.median})) : null
  const rankingWithheld = !eligible ? 'Ineligible runs' : conflict ? 'Conflicting directions' : null
  return { workload, condition, seed, apps, rounds, comparable, eligible, reasons:[...reasons],
    rankingMetric:'Separate app medians (ms), descriptive only', rankingWithheld,
    comparisonMetric:'medianGapMs = difference of medians. medianDelta and ci95 = median paired difference (ms), app minus baseline.',
    attempted:runs.length, failures, summaries, ranking, comparisons, runs }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    check(process.argv.length === 3, 'Usage: node report.mjs FILE.json (or - for stdin)')
    const result = report(readInput(process.argv[2]))
    // Both runs and failures contain operator-supplied text. Keep details in the
    // private input and API, while preserving all counts and rows on stdout.
    console.log(JSON.stringify(result,(key,value) => key === 'failure' ? 'withheld' : value,2))
    if (result.rankingWithheld) process.exitCode = 2
  } catch (error) {
    if (error.code === 'ERR_ENCODING_INVALID_ENCODED_DATA') console.error('Invalid UTF-8')
    else if (error instanceof SyntaxError) console.error('Invalid JSON')
    else if (error instanceof TypeError && error.message.startsWith('Duplicate JSON field ')) console.error('Duplicate JSON field')
    else if (error instanceof TypeError && !error.code) console.error(error.message)
    else console.error('Could not read the timing data. Check the file and permissions.')
    process.exitCode = 1
  }
}
