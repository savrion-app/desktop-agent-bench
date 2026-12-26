import {readFileSync} from 'node:fs'
import {pathToFileURL} from 'node:url'
import {parseInput} from './report.mjs'

const versions=new Map([['savrion','v0.2.0'],['t3','v0.1.17'],['orca','v1.4.323']])
const accounting='job-joint-ws-cpu-v1',period=5000,count=60,epsilonMs=1e-7
const indexed=new Set(['read','capacity','counters','membership','identity','resident','timing'])
const unindexed=new Set(['read','control','window','incomplete'])
const positiveInt=n=>Number.isInteger(n) && n>0 && n<=2147483647
const roster=n=>positiveInt(n) && n<=268435454 // JobSource checks 8 + 8 * n as Int32.
const validScan=n=>Number.isFinite(n) && n>=0 && n<=period
function check(value){if(!value)throw Error('Invalid joint observation')}
function fields(value,names){
  const keys=names.split(' ')
  check(value && typeof value==='object' && !Array.isArray(value) &&
    keys.length===Object.keys(value).length && keys.every(k=>Object.hasOwn(value,k)))
}

function validateSamples(t){
  const {BaselineScanMs,LogicalProcessors:cores,BaselineProcesses,Samples}=t
  check(Array.isArray(Samples) && Samples.length===count && positiveInt(cores))
  check(validScan(BaselineScanMs) && roster(BaselineProcesses))
  // Opening times are relative to the omitted baseline start. One baseline
  // offset must satisfy the baseline and all subsequent scheduled windows.
  let lo=0,hi=period-BaselineScanMs,elapsed=0,previousScan=BaselineScanMs
  let active=BaselineProcesses,minimumEver=active,totalTicks=0n
  for(const [i,s] of Samples.entries()){
    fields(s,'ElapsedMs ScanMs CpuTicks100ns PrivateWorkingSetBytes ActiveProcesses NewProcesses')
    const {ElapsedMs:delta,ScanMs:scan,CpuTicks100ns:ticks,PrivateWorkingSetBytes:bytes}=s
    check(Number.isFinite(delta) && delta>0 && delta<=2*period+epsilonMs &&
      previousScan<=delta+epsilonMs && validScan(scan))
    elapsed+=delta
    const due=(i+1)*period
    lo=Math.max(lo,due-elapsed)
    hi=Math.min(hi,due+period-elapsed-scan)
    check(lo<=hi+epsilonMs)
    previousScan=scan
    check(Number.isSafeInteger(bytes) && bytes>0 && roster(s.ActiveProcesses))
    check(Number.isInteger(s.NewProcesses) && s.NewProcesses>=0 && s.NewProcesses<=0xffffffff)
    minimumEver+=s.NewProcesses
    check(minimumEver<=0xffffffff && s.ActiveProcesses<=active+s.NewProcesses)
    active=s.ActiveProcesses
    check(typeof ticks==='string' && /^(?:0|[1-9][0-9]{0,18})$/.test(ticks))
    totalTicks+=BigInt(ticks)
    check(totalTicks<=9223372036854775807n)
    // Match JointObserver's conservative endpoint check. Scan width is not
    // part of elapsed time in reported utilization.
    check(Number(ticks)/10000<=(delta+scan)*cores+epsilonMs)
  }
}

function span(samples,cores){
  const ticks=samples.reduce((n,s)=>n+BigInt(s.CpuTicks100ns),0n)
  const elapsedMs=samples.reduce((n,s)=>n+s.ElapsedMs,0)
  const cpuMs=Number(ticks)/10000
  const cpuPercentMachine=100*cpuMs/(elapsedMs*cores)
  const values=samples.map(s=>s.PrivateWorkingSetBytes).sort((a,b)=>a-b)
  const mid=values.length/2
  return {
    samples:samples.length,elapsedMs,cpuTicks100ns:String(ticks),cpuMs,cpuPercentMachine,
    exceedsReportedCapacity:cpuPercentMachine>100,
    medianPrivateWorkingSetBytes:values[mid-1]/2+values[mid]/2,
    newProcesses:samples.reduce((n,s)=>n+s.NewProcesses,0),
    zeroTickIntervals:samples.filter(s=>s.CpuTicks100ns==='0').length
  }
}

function summarize(record){
  fields(record,'accounting product version os intervals intervalMs screenVerified comparable trial')
  const {product,version,os,intervals,intervalMs,trial:t}=record
  check(record.accounting===accounting && versions.has(product) && versions.get(product)===version)
  check(os==='10.0.26100.0' && intervals===count && intervalMs===period &&
    record.screenVerified===false && record.comparable===false)
  fields(t,'Accounting Comparable ScreenVerified Complete Failure FailureIndex RequestedIntervals IntervalMs LogicalProcessors BaselineProcesses BaselineScanMs Samples')
  check(t.Accounting===accounting && t.Comparable===false && t.ScreenVerified===false &&
    t.RequestedIntervals===count && t.IntervalMs===period)
  const {Complete:complete,Failure:failure,FailureIndex:failureIndex,LogicalProcessors:logicalProcessors}=t
  const head={accounting,product,version,os,intervals,intervalMs,screenVerified:false,comparable:false,
    complete,failure,failureIndex,logicalProcessors}
  if(complete===false){
    check(t.Samples===null && logicalProcessors===null && t.BaselineProcesses===null && t.BaselineScanMs===null)
    check(failureIndex===null ? unindexed.has(failure) :
      indexed.has(failure) && Number.isInteger(failureIndex) && failureIndex>=0 && failureIndex<=count)
    return {...head,overall:null,minutes:null}
  }
  check(complete===true && failure===null && failureIndex===null)
  validateSamples(t)
  const minutes=Array.from({length:5},(_,i)=>({
    minute:i+1,...span(t.Samples.slice(i*12,i*12+12),logicalProcessors)
  }))
  return {...head,overall:span(t.Samples,logicalProcessors),minutes}
}

export function readJoint(text){
  try{
    check(typeof text==='string' && text.startsWith('JOBJOINT {') && !/[\r\n]/.test(text))
    return summarize(parseInput(text.slice('JOBJOINT '.length)))
  }catch{throw Error('Invalid joint observation')}
}

export function jointBatch(lines){
  check(Array.isArray(lines) && lines.length===versions.size)
  const reports=lines.map(readJoint)
  check(new Set(reports.map(r=>r.product)).size===versions.size)
  return {comparable:false,products:[...versions.keys()].map(p=>reports.find(r=>r.product===p))}
}

if(process.argv[1] && pathToFileURL(process.argv[1]).href===import.meta.url){
  try{
    check(process.argv.length===3)
    const raw=readFileSync(process.argv[2]==='-'?0:process.argv[2])
    const lines=new TextDecoder('utf-8',{fatal:true}).decode(raw).split(/\r?\n/)
    if(lines.at(-1)==='')lines.pop()
    const result=jointBatch(lines)
    console.log(JSON.stringify(result,null,2))
    if(result.products.some(r=>!r.complete))process.exitCode=2
  }catch{console.error('Expected three extended JOBJOINT observations.');process.exitCode=1}
}
