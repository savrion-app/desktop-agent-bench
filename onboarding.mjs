import { pathToFileURL } from 'node:url'
import { parseInput, readInput } from './report.mjs'

const activities = {
  operator: ['read', 'decide', 'type', 'click', 'command'],
  app: ['launch', 'detect', 'render', 'dispatch'],
  external: ['download', 'install', 'runtime', 'cli', 'redirect', 'service'],
  fixture: ['delay'],
  unknown: ['unclear']
}
const outcomes = [
  'success', 'unsupported', 'blocked', 'crash', 'lost-input', 'stalled',
  'unexpected-account', 'extra-permissions', 'duplicate', 'wrong-reply', 'timeout', 'abort'
]
const check = (ok, message) => { if (!ok) throw new TypeError(message) }
const object = x => x !== null && typeof x === 'object' && Object.getPrototypeOf(x) === Object.prototype
const exact = (x, fields) => check(object(x) && Object.keys(x).length === fields.length &&
  fields.every(k => Object.hasOwn(x, k)), 'Unexpected or missing fields')
const ms = x => Number.isSafeInteger(x) && x >= 0

export function validate(x) {
  exact(x, ['slot', 'build', 'condition', 'endpoint', 'outcome', 'elapsed', 'deadline', 'laps', 'intervals', 'verified'])
  check(ms(x.slot) && x.slot > 0 && typeof x.build === 'string' && /^[A-Z]$/.test(x.build), 'Use a slot number and one build letter')
  check(['existing', 'clean'].includes(x.condition) && ['signin', 'fixture'].includes(x.endpoint), 'Unknown study')
  check(outcomes.includes(x.outcome), 'Unknown outcome')
  const ok = x.outcome === 'success', task = x.endpoint === 'fixture'
  check(ms(x.elapsed) && ms(x.deadline) && x.deadline > 0 && x.elapsed <= x.deadline, 'Invalid observation window')
  check(x.outcome !== 'timeout' || x.elapsed === x.deadline, 'Timeout must reach deadline')
  check(task || !['duplicate','wrong-reply'].includes(x.outcome), 'Task outcome requires a fixture study')
  check(x.verified === ok, 'Only verified endpoints are successes')
  const laps = x.laps
  check(object(laps) && Array.isArray(x.intervals), 'Missing laps or intervals')
  if (x.outcome === 'unsupported') {
    check(!x.elapsed && !Object.keys(laps).length && !x.intervals.length, 'Unsupported is a preflight result')
  } else {
    check(laps.T0 === 0, 'Start at T0')
    for (const [k,v] of Object.entries(laps)) {
      check(/^T[0-9]$/.test(k) && ms(v) && v <= x.elapsed, 'Invalid lap')
      if (!task) check(Number(k[1]) <= 4, 'Sign-in runs end before sending')
    }
    // Installation can finish after automatic launch. T2 and T3 may appear in either order.
    if (task) {
      let last = 0
      for (const k of ['T5','T6','T7','T8','T9']) {
        if (!Object.hasOwn(laps,k)) continue
        check(laps[k] >= last, 'Task milestones out of order')
        last = laps[k]
      }
      if (['T7','T8','T9'].some(k => k in laps)) check('T6' in laps, 'Missing send')
      if ('T6' in laps) check('T2' in laps && 'T5' in laps && laps.T2 <= laps.T6, 'Missing composer or readiness before send')
      if ('T9' in laps) check('T8' in laps, 'Missing first reply')
    }
    if (ok && !task) check(!('T3' in laps) || laps.T3 <= laps.T4, 'Sign-in guidance after endpoint')
    if (ok) check(x.elapsed > 0 && laps[task ? 'T9' : 'T4'] === x.elapsed, 'Missing or mistimed endpoint')
  }
  const totals = Object.fromEntries(Object.keys(activities).map(k => [k, 0]))
  const external = Object.fromEntries(activities.external.map(k => [k, 0]))
  let end = 0
  for (const row of x.intervals) {
    check(Array.isArray(row) && row.length === 4, 'Expected four values per interval')
    const [a,b,category,action] = row
    check(a === end && ms(b) && b > a && b <= x.elapsed, 'Intervals must be adjacent and increasing')
    check(typeof category === 'string' && Object.hasOwn(activities, category) &&
      activities[category].includes(action), 'Unknown activity or wrong wait category')
    check(task || category !== 'fixture', 'No fixture delay during sign-in study')
    totals[category] += b-a
    if (category === 'external') external[action] += b-a
    end = b
  }
  check(end === x.elapsed, 'Intervals must cover elapsed time')
  return {
    slot:x.slot, build:x.build, condition:x.condition, endpoint:x.endpoint, outcome:x.outcome,
    attempted:x.outcome !== 'unsupported', success_ms:ok ? x.elapsed : null,
    elapsed_ms:x.outcome === 'unsupported' ? null : x.elapsed, category_ms:totals, external_ms:external,
    excluding_external_ms:x.outcome === 'unsupported' ? null : x.elapsed - totals.external
  }
}

export function parseRun(raw) {
  let input
  try { input = parseInput(raw) } catch { throw new TypeError('Invalid JSON or duplicate field') }
  return validate(input)
}

export const example = {
  slot:1, build:'A', condition:'existing', endpoint:'fixture', outcome:'success',
  elapsed:95000, deadline:120000, verified:true,
  laps:{T0:0,T1:40000,T2:50000,T3:49000,T5:60000,T6:90000,T8:95000,T9:95000},
  intervals:[[0,40000,'external','install'],[40000,50000,'app','launch'],
    [50000,60000,'unknown','unclear'],[60000,90000,'operator','type'],[90000,95000,'fixture','delay']]
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    const source = process.argv[2]
    if (process.argv.length !== 3) throw new Error()
    if (source === '--example') console.log(JSON.stringify(example,null,2))
    else console.log(JSON.stringify(validate(readInput(source)),null,2))
  } catch (e) {
    if (e instanceof SyntaxError || e.code === 'ERR_ENCODING_INVALID_ENCODED_DATA' ||
        (e instanceof TypeError && e.message.startsWith('Duplicate JSON field '))) {
      console.error('Invalid JSON or duplicate field')
    } else console.error(e instanceof TypeError && !e.code ? e.message : 'Expected a readable JSON file, - or --example')
    process.exitCode = 1
  }
}
