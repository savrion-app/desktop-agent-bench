import {isDeepStrictEqual} from 'node:util'
import {pathToFileURL} from 'node:url'
import {schedule} from './delays.mjs'
import {readInput} from './report.mjs'
import {startup} from './startup.mjs'

export function gridPlan(planned, settings) {
  const {rounds, seed, strata, pairs} = planned
  if (!Array.isArray(strata) || !Array.isArray(pairs) || strata.length < 2 ||
      pairs.length !== rounds * strata.length ||
      !isDeepStrictEqual(planned, schedule(rounds, seed, strata.map(s => s.delayMs))))
    throw Error('Schedule differs from generator output')
  const {condition, deadline, independent, tolerance} = settings
  if (!isDeepStrictEqual(settings,{condition,deadline,independent,tolerance}) ||
      typeof condition !== 'string' || !condition || condition.trim() !== condition ||
      /[\x00-\x1f\x7f]/.test(condition) || typeof independent !== 'boolean' ||
      !Number.isFinite(tolerance) || tolerance < 0 ||
      !Number.isFinite(deadline) || deadline < strata.at(-1).delayMs + 500)
    throw Error('Invalid grid settings')
  return {version:2, schedule:structuredClone(planned), settings:{...settings}}
}

// Version 1 schedules do not carry the settings needed to audit a journal.
export function grid(frozen, data) {
  if (frozen?.version !== 2 ||
      !isDeepStrictEqual(frozen, gridPlan(frozen.schedule,frozen.settings)))
    throw Error('Expected a version 2 grid plan')
  const planned = frozen.schedule
  const {rounds, strata, pairs} = planned
  const {runs,...recorded} = data
  if (!isDeepStrictEqual(recorded,frozen.settings))
    throw Error('Journal settings differ from frozen plan')
  const {condition, deadline, independent, tolerance} = frozen.settings
  if (!Array.isArray(runs) || runs.length !== pairs.length * 2)
    throw Error('Expected exactly two consecutive attempts per pair')

  // Validate the full chronological sequence before splitting into delay groups.
  for (const [i,r] of runs.entries()) {
    const p = pairs[Math.floor(i/2)]
    if (!r || r.pair !== p.pair || r.round !== p.round ||
        r.delayMs !== p.delayMs || r.app !== p.order[i%2])
      throw Error('Unexpected attempt at position ' + (i+1))
  }
  const groups = new Map(strata.map(s => [s.delayMs, []]))
  for (const {pair, round, delayMs, ...attempt} of runs) groups.get(delayMs).push(attempt)
  const results = strata.map(({delayMs,seed}) => startup({
    condition, deadline, independent, tolerance, rounds, seed,
    delay:delayMs, runs:groups.get(delayMs)
  }))
  return {
    version:2, settings:{...frozen.settings},
    completeDelayCycles: planned.completeDelayCycles, attempts:runs.length,
    results, withheldAt:results.filter(r=>r.withheld.length).map(r=>r.delay),
    note:'Separate delay summaries. Intervals are pointwise. No combined estimate.'
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    if (process.argv[2] === '--plan') {
      if (process.argv.length !== 5) throw Error()
      console.log(JSON.stringify(gridPlan(readInput(process.argv[3]),readInput(process.argv[4]))))
    } else {
      if (process.argv.length !== 4) throw Error()
      const out = grid(readInput(process.argv[2]),readInput(process.argv[3]))
      console.log(JSON.stringify(out,null,2))
      if (out.withheldAt.length) process.exitCode = 2
    }
  } catch {
    console.error('Check the schedule and chronological attempts against GRID.md.')
    process.exitCode = 1
  }
}
