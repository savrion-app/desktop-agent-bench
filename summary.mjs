// Plain-text report for one timing workload. No network calls.
import { pathToFileURL } from 'node:url'
import { report, readInput } from './report.mjs'

const fmt = x => x===0?'0':Math.abs(x)<0.001?String(Number(x.toPrecision(6))):x.toLocaleString('en-US', {maximumSignificantDigits: 8})
function safe(s) {
  // Avoid terminal control codes and misleading bidi overrides in shared labels.
  return s.replace(/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/gu,'?')
}

export function summary(data) {
  const r=report(data)
  const lines=[
    safe(r.workload)+' | '+safe(r.condition),
    fmt(r.rounds)+' planned rounds. '+fmt(r.attempted)+' observations recorded.',
    'Labels and results are supplied by the experimenter.',
    '',
  ]
  if(!r.eligible) {
    lines.push('Comparison withheld. '+r.reasons.join('. ')+'.')
    for(const s of r.summaries) lines.push(safe(s.app)+' | '+s.successful+' succeeded, '+s.failed+' failed')
    lines.push('Inspect the raw run log for missing or unexpected entries.')
  } else {
    if(r.rankingWithheld) lines.push('No ranking. Paired outcomes and separate medians disagree.')
    if(r.rounds<20) lines.push('Small sample. Treat this as a pilot.')
    lines.push('Times in ms, in the original app order.')
    for(const {app,ms} of r.summaries) {
      lines.push(safe(app)+' | median '+fmt(ms.median)+' | p95 '+fmt(ms.p95)+' | range '+fmt(ms.min)+' to '+fmt(ms.max))
    }
    lines.push('','Paired difference in ms. Negative means the first named app took less time.')
    for(const p of r.comparisons) {
      lines.push(safe(p.app)+' minus '+safe(p.baseline)+' | median '+fmt(p.medianDelta)+' | 95% bootstrap interval ['+p.ci95.map(fmt).join(', ')+']')
      lines.push('  '+p.faster+' faster, '+p.equal+' tied, '+p.slower+' slower'+(p.directionConflict?' | conflicting measures':''))
      if(p.ci95[0]<=0&&p.ci95[1]>=0)lines.push('  The interval includes zero.')
    }
    lines.push('Intervals do not cover systematic differences in setup, order or correlated runs.')
  }
  return {text:lines.join('\n'),status:r.rankingWithheld?2:0}
}
if(process.argv[1] && import.meta.url===pathToFileURL(process.argv[1]).href){
  try{
    if(process.argv.length!==3)throw Error('Usage: node summary.mjs measurements.json')
    const result=summary(readInput(process.argv[2]))
    console.log(result.text)
    process.exitCode=result.status
  }catch(e){console.error('Could not read the timing data. Check the UTF-8 encoding and format in REPORT.md.');process.exitCode=1}
}
