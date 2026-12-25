// Offline description of job-v1 accounting increments. No comparison verdict.
import {pathToFileURL} from 'node:url'
import {readInput} from './report.mjs'
import {pilotReport} from './pilot-report.mjs'

export const revision = '06affa357fcb2d682eaf0025689461e91dd167e8'
function check(ok) { if (!ok) throw Error('Invalid CPU resolution input') }
function gcd(a,b) { while(b) [a,b]=[b,a%b]; return a }
function ticks(ms) {
  const count = Math.round(ms * 10000)
  check(Number.isSafeInteger(count) && count/10000 === ms)
  return count
}
function fingerprint(input) {
  return JSON.stringify(input,(_,v)=>v && typeof v==='object' && !Array.isArray(v)
    ? Object.fromEntries(Object.keys(v).sort().map(k=>[k,v[k]])) : v)
}

export function estimate(series,producers=null) {
  check(Array.isArray(series) && series.length>0)
  check(producers===null || (typeof producers==='object' && !Array.isArray(producers)))
  const seen = new Set(), runs = new Set(), captures = new Set()
  let grid=0,positiveIntervals=0
  const rows = Array.from(series,({run,input,...rest})=>{
    check(!Object.keys(rest).length && typeof run==='string' && /^[1-9]\d{0,18}$/.test(run))
    if (producers!==null) check(Object.hasOwn(producers,run) && producers[run]===revision)
    const p = pilotReport(input)
    check(p.accounting==='job-v1' && !seen.has(run+'/'+p.product))
    runs.add(run)
    seen.add(run+'/'+p.product)
    const row = {run,product:p.product,version:p.version,cores:p.cores,complete:p.complete,failure:p.failure}
    if (!p.complete) return row
    const id = fingerprint(input)
    check(!captures.has(id))
    captures.add(id)
    const values = input.trial.Samples.map(s=>ticks(s.CpuMs))
    const excessive = input.trial.Samples.some((s,i)=>{
      const previous = i ? input.trial.Samples[i-1].ScanMs : input.trial.BaselineScanMs
      return s.CpuMs > p.cores*(s.ElapsedMs + previous + s.ScanMs + 32)
    })
    const total = values.reduce((a,b)=>a+b,0)
    check(Number.isSafeInteger(total) && ticks(total/10000)===total)
    const nonzero = values.filter(v=>v>0)
    const local = nonzero.reduce(gcd,0)
    grid = gcd(grid,local)
    positiveIntervals += nonzero.length
    return {...row, elapsedMs:p.metrics.elapsedMs,cpuMs:total/10000,
      zeroIntervals:values.length-nonzero.length,
      minPositiveMs:nonzero.length ? Math.min(...nonzero)/10000 : null,
      localGridMs:local/10000 || null,capacityWarning:excessive || p.metrics.cpuPercentMachine>100,
      machinePercent:p.metrics.cpuPercentMachine}
  })
  if(producers!==null) check(Object.keys(producers).length===runs.size)
  let directHits=0,recordsWithDirectHit=0
  if(grid) for(const {input} of series) {
    if(!input.trial.Eligible) continue
    const n=input.trial.Samples.filter(s=>ticks(s.CpuMs)===grid).length
    directHits+=n
    if(n) recordsWithDirectHit++
  }
  // An arithmetic divisor alone can be much smaller than any observed interval.
  const reasons=[]
  if(rows.some(r=>!r.complete)) reasons.push('incomplete')
  if(rows.some(r=>r.capacityWarning)) reasons.push('capacity')
  if(!grid) reasons.push('no-positive-intervals')
  else if(recordsWithDirectHit<2) reasons.push('insufficient-direct-evidence')
  const available=reasons.length===0
  for(const row of rows) {
    row.oneStep = null
    if(!available) continue
    const oneCorePp = 100*(grid/10000)/row.elapsedMs
    const machinePp = oneCorePp/row.cores
    row.oneStep = {count:ticks(row.cpuMs)/grid,oneCorePp,machinePp,
      minusMachinePercent:Math.max(0,row.machinePercent-machinePp),
      plusMachinePercent:row.machinePercent+machinePp}
  }
  return {declaredRevision:producers===null ? null : revision,provenanceVerified:false,
    comparable:false,screenVerified:false,available,reasons,
    positiveIntervals,commonDivisorMs:grid/10000||null,
    observedStepMs:available ? grid/10000 : null,directHits,recordsWithDirectHit,rows,
    interpretation:'Whole-run sensitivity to one observed increment. Zero ticks can miss work. No confidence interval, error bound or hardware resolution claim.'}
}

if(process.argv[1] && pathToFileURL(process.argv[1]).href===import.meta.url) {
  try {
    check(process.argv.length===3 || process.argv.length===4)
    const producers=process.argv.length===4 ? readInput(process.argv[3]) : null
    if(process.argv.length===4) check(producers!==null)
    const result=estimate(readInput(process.argv[2]),producers)
    console.log(JSON.stringify(result,null,2))
    if(!result.available) process.exitCode=2
  } catch {
    console.error('Use node cpu-resolution.mjs series.json [producers.json] with valid job-v1 records.')
    process.exitCode=1
  }
}
