import { pathToFileURL } from 'node:url'
import { readInput } from './report.mjs'
import { summarize } from './stats.mjs'

function check(ok, message) {
  if (!ok) throw new TypeError(message)
}

function fields(row, keys) {
  check(row && typeof row === 'object' && !Array.isArray(row) &&
    Object.keys(row).length === keys.length && keys.every(k=>Object.hasOwn(row,k)),
    'Unexpected frame trace fields')
}

const time = x => Number.isFinite(x) && x >= 0
const edgeThreshold = hz => hz===null ? 50 : 1500/hz
const blank = () => ({ intervals:[], observedMs:0, atLeast50Ms:0, timeIn50MsIntervals:0,
  atLeast100Ms:0, fixed:true, missed:0, stutters:0, longestStreak:0 })

function finish(stats) {
  const {intervals,observedMs,atLeast50Ms,timeIn50MsIntervals,atLeast100Ms,
    fixed,missed,stutters,longestStreak} = stats
  const n = intervals.length
  check(Number.isFinite(observedMs) && Number.isSafeInteger(n+missed), 'Trace exceeds numeric precision')
  const estimate = !fixed || !n ? null : {
    stutterIntervals:stutters, longestStutterStreak:longestStreak,
    missedSlots:missed, missedFraction:missed/(n+missed)
  }
  return { observedMs, intervalCount:n, intervalMs:n?summarize(intervals):null,
    atLeast50Ms, atLeast100Ms, timeIn50MsIntervals, estimate }
}

/** Analyze one active workload in a single monotonic clock domain. */
export function frames(trace) {
  fields(trace,['source','startMs','endMs','segments'])
  const {source,startMs,endMs,segments}=trace
  check(source==='presentation' || source==='callback','Specify presentation or callback')
  check(time(startMs) && time(endMs) && endMs>startMs,'Expected increasing capture limits in milliseconds')
  check(Array.isArray(segments) && segments.length,'Expected at least one segment')
  const all=blank(), gaps=[], results=[]
  let samples=0, previous=startMs, leadingMs=0
  for (const [index,segment] of segments.entries()) {
    fields(segment,index?['boundary','hz','timestampsMs']:['hz','timestampsMs'])
    const {boundary,hz,timestampsMs:ts}=segment
    if(index) check(['capture-gap','refresh-change','hidden'].includes(boundary),'Unknown boundary')
    check(hz===null || (Number.isFinite(hz) && hz>0 && Number.isFinite(1000/hz)), 'Invalid refresh rate')
    check(Array.isArray(ts) && (ts.length || segments.length===1), 'Expected timestamp samples')
    const local=blank()
    if (hz===null) local.fixed=all.fixed=false
    const period=hz===null?null:1000/hz
    let streak=0
    for (const [i,t] of ts.entries()) {
      check(time(t) && t<=endMs && (samples?t>previous:t>=startMs),'Invalid or unordered timestamp')
      const dt=t-previous
      samples++
      previous=t
      if (!i) {
        if (index) gaps.push({boundary,ms:dt,
          long:dt>=Math.max(edgeThreshold(segments[index-1].hz),edgeThreshold(hz))})
        else leadingMs=dt
        streak=0
        continue
      }
      // Round to the nearest refresh slot, with exact half slots rounded up.
      // Never infer slots across a boundary or from a variable refresh rate.
      const missed=period===null?0:Math.max(0,Math.round(dt/period)-1)
      streak=missed?streak+1:0
      for (const stats of [local,all]) {
        stats.intervals.push(dt)
        stats.observedMs+=dt
        if(dt>=50) { stats.atLeast50Ms++; stats.timeIn50MsIntervals+=dt }
        if(dt>=100) stats.atLeast100Ms++
        stats.missed+=missed
        if(missed) stats.stutters++
        stats.longestStreak=Math.max(stats.longestStreak,streak)
      }
    }
    results.push({hz,samples:ts.length,...finish(local)})
  }
  const durationMs=endMs-startMs
  const trailingMs=endMs-previous
  const incomplete=!all.intervals.length || gaps.some(g=>g.boundary!=='refresh-change' || g.long) ||
    leadingMs>=edgeThreshold(segments[0].hz) || trailingMs>=edgeThreshold(segments.at(-1).hz) ||
    results.some(r=>!r.intervalCount)
  return {source, durationMs, samples, incomplete,
    leadingMs:samples?leadingMs:null, trailingMs:samples?trailingMs:null, gaps,
    coverage:Math.min(1,all.observedMs/durationMs), ...finish(all), segments:results,
    note:'Intervals inside segments only. Estimated missed refresh slots are not confirmed dropped frames. Inspect boundaries and unobserved edges.'}
}

if (process.argv[1] && import.meta.url===pathToFileURL(process.argv[1]).href) {
  try {
    if (process.argv.length!==3) throw new Error()
    const result=frames(readInput(process.argv[2]))
    console.log(JSON.stringify(result,null,2))
    if (result.incomplete) process.exitCode=2
  } catch {
    console.error('Cannot analyze frame trace. Check FRAMES.md and the input file.')
    process.exitCode=1
  }
}
