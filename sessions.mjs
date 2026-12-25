import { pathToFileURL } from 'node:url'
import { readInput, report } from './report.mjs'
import { paired, summarize } from './stats.mjs'

function fields(value, names) {
  if (!value || typeof value !== 'object' || Array.isArray(value) ||
      Object.keys(value).length !== names.length || !names.every(k => Object.hasOwn(value,k))) {
    throw new TypeError('Expected exactly ' + names.join(', '))
  }
}

/** Each session contributes one paired median per comparison, regardless of its round count. */
export function sessions(input) {
  fields(input,['independent','sessions'])
  const { independent, sessions: rows } = input
  if (typeof independent !== 'boolean') throw new TypeError('independent must be a boolean')
  if (!Array.isArray(rows) || !rows.length) throw new TypeError('Expected a nonempty array of sessions')
  const keys = new Set(), reasons = []
  if (!independent) reasons.push('Sessions not declared independent')
  const details = Array.from(rows, row => {
    fields(row,['id','data'])
    const { id,data } = row
    if (typeof id !== 'string' || !id || id.trim() !== id || /[\x00-\x1f\x7f]/.test(id)) {
      throw new TypeError('Invalid session id')
    }
    const key = id.normalize('NFC').toLowerCase()
    if (keys.has(key)) throw new TypeError('Duplicate session id')
    keys.add(key)
    const result = report(data)
    if (!result.eligible) reasons.push(id + ' has ineligible runs')
    // Omit intervals calculated under within-session independence.
    const comparisons = result.comparisons?.map(({ci95,...rest}) => rest) ?? null
    return { id, data, reasons:result.reasons, attempted:result.attempted, failures:result.failures,
      summaries:result.summaries, comparisons }
  })
  const { apps,workload,condition } = details[0].data
  for (const { id,data } of details.slice(1)) {
    if (data.workload !== workload || data.condition !== condition ||
        data.apps.length !== apps.length || apps.some((a,i)=>a !== data.apps[i])) {
      reasons.push(id + ' differs in workload, condition or ordered builds')
    }
  }
  const count = details.length
  const eligible = !reasons.length
  const summaries = eligible ? apps.map((app,i) => {
    const values = details.map(s=>s.summaries[i].ms)
    return { app, sessionMediansMs:summarize(values.map(v=>v.median)),
      worstRunMs:values.reduce((max,v)=>Math.max(max,v.max),0) }
  }) : null
  const comparisons = eligible ? details[0].comparisons.map(({app,baseline},i) => {
    const pairs = details.map(s=>s.comparisons[i])
    const deltas = pairs.map(p=>p.medianDelta)
    // Encode signed deltas as nonnegative measurement pairs without shifting or rounding.
    const { medianDelta,ci95 } = paired(deltas.map(x=>Math.max(0,-x)),deltas.map(x=>Math.max(0,x)))
    const faster = deltas.filter(x=>x<0).length, slower = deltas.filter(x=>x>0).length
    const medianGapMs = summaries[apps.indexOf(app)].sessionMediansMs.median -
      summaries[apps.indexOf(baseline)].sessionMediansMs.median
    const directionConflict = new Set([medianGapMs,medianDelta,slower-faster].map(Math.sign)).size>1
    const conflictsWithin = details.filter(s=>s.comparisons[i].directionConflict).map(s=>s.id)
    return { baseline, app, n:count, medianDelta, ci95:count<6?null:ci95, medianGapMs,
      faster, equal:count-faster-slower, slower, directionConflict, conflictsWithin }
  }) : null
  return { independent, eligible, reasons, count,
    attempted:details.reduce((n,s)=>n+s.attempted,0),
    failures:details.flatMap(s=>s.failures.map(f=>({session:s.id,...f}))),
    intervalNote:!eligible?'Ineligible input':count<6?'Fewer than six independent sessions cannot support a two-sided 95% sample-range interval':
      'Exploratory percentile bootstrap over independent session medians of paired differences (ms)',
    summaries, comparisons, sessions:details }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    if (process.argv.length!==3) throw new Error('Usage: node sessions.mjs FILE.json (or - for stdin)')
    const file = process.argv[2]
    const result = sessions(readInput(file))
    console.log(JSON.stringify(result,(key,value)=>key==='failure'?'withheld':value,2))
    if (!result.eligible) process.exitCode = 2
  } catch (error) {
    if (error instanceof SyntaxError) console.error('Invalid JSON')
    else if (error instanceof TypeError && error.message.startsWith('Duplicate JSON field')) console.error('Duplicate JSON field')
    else if ((error instanceof TypeError || error instanceof RangeError) && !error.code) console.error(error.message)
    else if (process.argv.length!==3) console.error('Usage: node sessions.mjs FILE.json (or - for stdin)')
    else console.error('Could not read the timing data. Check the file and permissions.')
    process.exitCode = 1
  }
}
