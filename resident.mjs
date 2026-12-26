import {readFileSync} from 'node:fs'
import {pathToFileURL} from 'node:url'
import {parseInput} from './report.mjs'

const versions=new Map([['savrion','v0.2.0'],['t3','v0.1.17'],['orca','v1.4.323']])
const failures=new Set(['membership','identity','counters','timing','read'])
const count=60,epsilon=1e-7
function check(value){if(!value)throw Error('Invalid private working set observation')}
function fields(value,names){
  const keys=names.split(' ')
  check(value && typeof value==='object' && !Array.isArray(value) &&
    keys.length===Object.keys(value).length && keys.every(k=>Object.hasOwn(value,k)))
}
function summarize(record){
  fields(record,'accounting product version os intervals intervalMs screenVerified comparable trial')
  const {accounting,product,version,os,intervals,intervalMs,trial}=record
  const extended=accounting==='job-private-ws-long-v1'
  const period=extended ? 5000 : 1000
  check((extended ? os==='10.0.26100.0' : accounting==='job-private-ws-v1') && versions.has(product) && versions.get(product)===version)
  check(typeof os==='string' && /^10\.0\.(20348|26100)\.0$/.test(os))
  check(intervals===count && intervalMs===period && record.screenVerified===false && record.comparable===false)
  fields(trial,'Complete Failure FailureIndex Samples')
  const {Complete,Failure,FailureIndex,Samples}=trial
  const head={accounting,product,version,os,screenVerified:false,comparable:false}
  if(Complete===false){
    const indexed=failures.has(Failure) && Number.isInteger(FailureIndex) && FailureIndex>=0 && FailureIndex<=count
    check(Samples===null && (indexed || (Failure==='incomplete' && FailureIndex===null)))
    return {...head,complete:false,failure:Failure,failureIndex:FailureIndex,privateWorkingSetBytes:null}
  }
  check(Complete===true && Failure===null && FailureIndex===null && Array.isArray(Samples) && Samples.length===count)
  // The baseline start is omitted. Intersect its possible offsets across all scans.
  let lo=0,hi=period,total=0,priorScan=0,priorActive=0,minimumEver=0
  const values=[]
  for(const [i,s] of Samples.entries()){
    fields(s,'ElapsedMs ScanMs PrivateWorkingSetBytes ActiveProcesses')
    const {ElapsedMs:delta,ScanMs:scan,PrivateWorkingSetBytes:bytes,ActiveProcesses:active}=s
    check(Number.isSafeInteger(bytes) && bytes>0)
    // JobSource allocates checked(8 + 8 * (int)active) bytes.
    check(Number.isInteger(active) && active>0 && active<=268435454)
    // Every increase requires at least that many new processes in the uint32 lifetime count.
    minimumEver+=Math.max(0,active-priorActive)
    check(minimumEver<=4294967295)
    priorActive=active
    check(Number.isFinite(delta) && delta>0 && delta<=2*period+epsilon && priorScan<=delta+epsilon)
    check(Number.isFinite(scan) && scan>=0 && scan<=period)
    total+=delta
    const due=(i+1)*period
    lo=Math.max(lo,due-total)
    hi=Math.min(hi,due+period-total-scan)
    check(lo<=hi+epsilon)
    priorScan=scan
    values.push(bytes)
  }
  if(extended){
    head.minuteMediansBytes=Array.from({length:5},(_,i)=>{
      const block=values.slice(i*12,i*12+12).sort((a,b)=>a-b)
      return block[5]/2+block[6]/2
    })
  }
  values.sort((a,b)=>a-b)
  return {...head,complete:true,failure:null,failureIndex:null,privateWorkingSetBytes:{
    median:values[29]/2+values[30]/2,min:values[0],max:values[59]}}
}

export function readResident(text){
  try{
    check(typeof text==='string' && text.startsWith('JOBPRIVATEWS {') && !/[\r\n]/.test(text))
    return summarize(parseInput(text.slice('JOBPRIVATEWS '.length)))
  }catch{throw Error('Invalid private working set observation')}
}
export function residentBatch(lines){
  check(Array.isArray(lines) && lines.length===versions.size)
  const reports=lines.map(readResident)
  check(new Set(reports.map(r=>r.accounting)).size===1)
  check(new Set(reports.map(r=>r.product)).size===versions.size && new Set(reports.map(r=>r.os)).size===1)
  return {comparable:false,products:[...versions.keys()].map(p=>reports.find(r=>r.product===p))}
}
if(process.argv[1] && pathToFileURL(process.argv[1]).href===import.meta.url){
  try{
    check(process.argv.length===3)
    const raw=readFileSync(process.argv[2]==='-'?0:process.argv[2])
    const lines=new TextDecoder('utf-8',{fatal:true}).decode(raw).split(/\r?\n/)
    if(lines.at(-1)==='')lines.pop()
    const result=residentBatch(lines)
    console.log(JSON.stringify(result,null,2))
    if(result.products.some(r=>!r.complete))process.exitCode=2
  }catch{console.error('Expected three JOBPRIVATEWS records for one Windows pilot.');process.exitCode=1}
}
