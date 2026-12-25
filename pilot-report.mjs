// Offline review of ONE Windows pilot.ps1 object, optionally prefixed by "PILOT ".
// 0 = internally consistent complete observation, 2 = recorded failure, 1 = invalid.
// No result here establishes input readiness, matching screens or comparability.
import { readFileSync } from 'node:fs'
import { pathToFileURL } from 'node:url'
import { parseInput } from './report.mjs'

const versions = new Map([['savrion','v0.2.0'],['t3','v0.1.17'],['orca','v1.4.323']])
const errors = ['membership','identity','counters','timing','read']
const valid = ok => { if (!ok) throw new TypeError('Invalid pilot observation') }
function fields(obj,list) {
  const keys = list.split(' ')
  valid(obj && typeof obj === 'object' && !Array.isArray(obj) &&
    Object.keys(obj).length === keys.length && keys.every(k=>Object.hasOwn(obj,k)))
}
const count = n=>Number.isSafeInteger(n) && n>=0 && n<=2147483647
const metric = n=>Number.isFinite(n) && n>=0
const epsilonMs = 1e-7

export function pilotReport(input) {
  const job=input?.accounting==='job-v1'
  fields(input,'product version os cores firstRootWindowMs screenVerified comparable trial'+(job?' accounting':''))
  const {product,version,os,cores,firstRootWindowMs,trial:t}=input
  valid(versions.has(product) && versions.get(product)===version)
  valid(typeof os==='string' && /^\d{1,5}\.\d{1,5}\.\d{1,5}(?:\.\d{1,5})?$/.test(os))
  valid(count(cores) && cores>0 && metric(firstRootWindowMs))
  valid(input.screenVerified===false && input.comparable===false)
  fields(t,'Processes RequestedIntervals IntervalMs BaselineScanMs Samples Failure FailureIndex CpuPercentOneCore MaxPrivateCommittedBytes Eligible')
  const {Samples:samples,IntervalMs:period,RequestedIntervals:requested}=t
  valid(requested===60 && period===1000 && Array.isArray(samples) && samples.length<=requested)
  valid(count(t.Processes) && metric(t.BaselineScanMs) && t.BaselineScanMs<=period)
  const complete=t.Failure===null && samples.length===requested
  valid(t.Eligible===complete)
  if(complete) valid(t.FailureIndex===null)
  else {
    valid(errors.includes(t.Failure) && count(t.FailureIndex) && t.FailureIndex<=requested)
    valid(t.FailureIndex===0 ? !samples.length && t.BaselineScanMs===0 : t.FailureIndex===samples.length+1)
    valid(t.CpuPercentOneCore===null && t.MaxPrivateCommittedBytes===null)
  }
  valid(t.Processes>0 || t.FailureIndex===0)
  // ElapsedMs is start-to-start. The original baseline's absolute offset isn't
  // logged. Intersect all feasible offsets, including the baseline scan.
  let lo=0, hi=period-t.BaselineScanMs, elapsed=0, cpu=0, scan=t.BaselineScanMs
  const memory=[]
  let active=t.Processes, starts=0
  for(const [i,s] of samples.entries()) {
    fields(s,'ElapsedMs ScanMs CpuMs PrivateCommittedBytes'+(job?' ActiveProcesses NewProcesses':''))
    if(job){
      valid(count(s.NewProcesses) && count(s.ActiveProcesses) && s.ActiveProcesses>0 &&
        s.ActiveProcesses<=active+s.NewProcesses)
      active=s.ActiveProcesses
      starts+=s.NewProcesses
      valid(starts+t.Processes<=0xffffffff)
    }
    valid(metric(s.ElapsedMs) && s.ElapsedMs>0 && metric(s.ScanMs) && s.ScanMs<=period)
    valid(metric(s.CpuMs) && Number.isSafeInteger(s.PrivateCommittedBytes) && s.PrivateCommittedBytes>=0)
    elapsed+=s.ElapsedMs
    cpu+=s.CpuMs
    scan+=s.ScanMs
    const due=(i+1)*period
    lo=Math.max(lo,due-elapsed)
    hi=Math.min(hi,due+period-elapsed-s.ScanMs)
    valid(lo<=hi+epsilonMs)
    memory.push(s.PrivateCommittedBytes)
  }
  let metrics=null
  if(complete) {
    const one=100*cpu/elapsed
    valid(metric(one) && metric(t.CpuPercentOneCore) &&
      Math.abs(t.CpuPercentOneCore-one)<=1e-9*Math.max(1,one))
    memory.sort((a,b)=>a-b)
    const mid=memory.length/2, peak=memory.at(-1)
    valid(t.MaxPrivateCommittedBytes===peak)
    metrics={
      elapsedMs:elapsed, scanMsIncludingBaseline:scan, cpuMs:cpu,
      cpuPercentOneCore:one, cpuPercentMachine:one/cores,
      medianPrivateCommittedBytes:memory[mid-1]/2+memory[mid]/2,
      maxPrivateCommittedBytes:peak,
    }
  }
  return {
    product,version,os,cores,firstRootWindowMs,screenVerified:false,comparable:false,
    ...(job?{accounting:'job-v1',newProcesses:starts,finalSampleProcesses:active,
      ...(metrics?.cpuPercentMachine>100?{warning:'CPU exceeds reported capacity. Check the processor count.'}:{}),
      activity:complete?{
        intervalsWithStarts:samples.filter(s=>s.NewProcesses>0).length,
        cpuMsInStartIntervals:samples.reduce((sum,s)=>sum+(s.NewProcesses?s.CpuMs:0),0),
        zeroTickIntervals:samples.filter(s=>s.CpuMs===0).length,
        peakIntervalCpuMs:Math.max(...samples.map(s=>s.CpuMs)),
      }:null}:{}),
    limitation:'The root window does not establish input readiness. Machine CPU uses the reported processor count. Pilot only.',
    requestedIntervals:requested, intervalMs:period, observedIntervals:samples.length, processes:t.Processes,
    complete,failure:t.Failure,failureIndex:t.FailureIndex,metrics,
  }
}

export function parsePilot(raw) {
  try {
    const body=raw.replace(/^\uFEFF/,'').trim()
    const data=parseInput(body.replace(/^(?:JOB)?PILOT /,''))
    if(body.startsWith('JOBPILOT ')) valid(data.accounting==='job-v1')
    if(body.startsWith('PILOT ')) valid(!Object.hasOwn(data,'accounting'))
    return pilotReport(data)
  } catch { throw new TypeError('Invalid pilot observation') }
}

if(process.argv[1] && import.meta.url===pathToFileURL(process.argv[1]).href) {
  try {
    valid(process.argv.length===3)
    const file=process.argv[2]
    const bytes=readFileSync(file==='-'?0:file)
    const result=parsePilot(new TextDecoder('utf-8',{fatal:true,ignoreBOM:true}).decode(bytes))
    console.log(JSON.stringify(result,null,2))
    if(!result.complete) process.exitCode=2
  } catch {
    console.error('Expected one valid Windows pilot object. Usage: node pilot-report.mjs FILE (or - for stdin)')
    process.exitCode=1
  }
}
