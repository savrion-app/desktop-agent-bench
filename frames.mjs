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
  atLeast100Ms:0, near50Ms:0, near100Ms:0, slotAmbiguity:false, cadenceMismatch:false,
  fixed:true, missed:0, stutters:0, longestStreak:0 })

function finish(stats) {
  const {intervals,observedMs,atLeast50Ms,timeIn50MsIntervals,atLeast100Ms,
    fixed,missed,stutters,longestStreak} = stats
  const n = intervals.length
  check(Number.isFinite(observedMs) && Number.isSafeInteger(n+missed), 'Trace exceeds numeric precision')
  const {slotAmbiguity,cadenceMismatch,near50Ms,near100Ms}=stats
  const estimate = !fixed || !n || slotAmbiguity || cadenceMismatch ? null : {
    stutterIntervals:stutters, longestStutterStreak:longestStreak,
    missedSlots:missed, missedFraction:missed/(n+missed)
  }
  return { observedMs, intervalCount:n, intervalMs:n?summarize(intervals):null,
    atLeast50Ms, atLeast100Ms, near50Ms, near100Ms, timeIn50MsIntervals, slotAmbiguity, cadenceMismatch, estimate }
}

/** Analyze one active workload in a single monotonic clock domain. */
export function frames(trace, capture) {
  fields(trace,['source','startMs','endMs','segments'])
  const {source,startMs,endMs,segments}=trace
  check(source==='presentation' || source==='callback','Specify presentation or callback')
  check(time(startMs) && time(endMs) && endMs>startMs,'Expected increasing capture limits in milliseconds')
  check(Array.isArray(segments) && segments.length,'Expected at least one segment')
  if (capture!==undefined) {
    fields(capture,['startMs','endMs','complete','resolutionMs'])
    check(time(capture.startMs) && time(capture.endMs) && capture.endMs>capture.startMs &&
      typeof capture.complete==='boolean' && time(capture.resolutionMs),'Invalid capture evidence')
  }
  const windowVerified=capture===undefined?null:
    capture.complete && capture.startMs===startMs && capture.endMs===endMs
  const resolution=capture?.resolutionMs??0
  const roundoff=t=>8*Number.EPSILON*Math.max(t,1)
  const edgeError=resolution+roundoff(endMs)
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
          long:dt+edgeError>=Math.max(edgeThreshold(segments[index-1].hz),edgeThreshold(hz))})
        else leadingMs=dt
        streak=0
        continue
      }
      // Subtraction can shift a nominal 50 ms interval just below its threshold.
      const epsilon=roundoff(t)
      const error=epsilon+resolution
      const slots=d=>Math.max(1,Math.round(d/period))
      const missed=period===null?0:slots(dt)-1
      if(period!==null && slots(dt-error)!==slots(dt+error)) local.slotAmbiguity=all.slotAmbiguity=true
      if(period!==null) {
        const implied=i+local.missed+missed
        const elapsed=(t-ts[0])/period
        if(Math.abs(elapsed-implied)>1+error/period ||
          (i===ts.length-1 && elapsed+error/period<1)) local.cadenceMismatch=all.cadenceMismatch=true
      }
      streak=missed?streak+1:0
      for (const stats of [local,all]) {
        stats.intervals.push(dt)
        stats.observedMs+=dt
        if(dt+epsilon>=50) { stats.atLeast50Ms++; stats.timeIn50MsIntervals+=dt }
        if(dt+epsilon>=100) stats.atLeast100Ms++
        if(Math.abs(dt-50)<=error) stats.near50Ms++
        if(Math.abs(dt-100)<=error) stats.near100Ms++
        stats.missed+=missed
        if(missed) stats.stutters++
        stats.longestStreak=Math.max(stats.longestStreak,streak)
      }
    }
    results.push({hz,samples:ts.length,...finish(local)})
  }
  const durationMs=endMs-startMs
  const trailingMs=endMs-previous
  const incomplete=windowVerified===false || !all.intervals.length || gaps.some(g=>g.boundary!=='refresh-change' || g.long) ||
    leadingMs+edgeError>=edgeThreshold(segments[0].hz) || trailingMs+edgeError>=edgeThreshold(segments.at(-1).hz) ||
    results.some(r=>!r.intervalCount)
  const total=finish(all)
  if(incomplete) total.estimate=null
  return {source, durationMs, samples, incomplete, windowVerified,
    leadingMs:samples?leadingMs:null, trailingMs:samples?trailingMs:null, gaps,
    coverage:Math.min(1,all.observedMs/durationMs), ...total, segments:results,
    note:'Intervals inside segments only. Estimated missed refresh slots are not confirmed dropped frames. Inspect boundaries and unobserved edges.'}
}

if (process.argv[1] && import.meta.url===pathToFileURL(process.argv[1]).href) {
  try {
    if (![3,4].includes(process.argv.length) || process.argv[2]==='-' && process.argv[3]==='-') throw new Error()
    const result=frames(readInput(process.argv[2]),process.argv[3]===undefined?undefined:readInput(process.argv[3]))
    console.log(JSON.stringify(result,null,2))
    if (result.incomplete) process.exitCode=2
  } catch {
    console.error('Cannot analyze frame trace. Check FRAMES.md and the input file.')
    process.exitCode=1
  }
}
