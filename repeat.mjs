// Compare repeatability within each product. Each complete run has one vote.
import {readInput} from './report.mjs'
import {pilotReport} from './pilot-report.mjs'
import {pathToFileURL} from 'node:url'

function check(ok){if(!ok) throw new Error('Invalid repeat series')}
function range(values){
 const sorted=[...values].sort((a,b)=>a-b),mid=Math.floor(values.length/2)
 return {min:sorted[0],median:sorted.length%2?sorted[mid]:sorted[mid-1]/2+sorted[mid]/2,max:sorted.at(-1)}
}
export function summarizeRepeats(series){
 check(Array.isArray(series)&&series.length>=9)
 const byApp={savrion:[],orca:[],t3:[]},runs=new Set(),seen=new Set()
 let platform
 for(const item of series){
  check(Object.keys(item).length===2 && typeof item.run==='string' && /^[1-9]\d{0,18}$/.test(item.run))
  const {run,input}=item, data=pilotReport(input)
  check(data.accounting==='job-v1')
  const system=data.os+'/'+data.cores
  platform??=system
  check(platform===system)
  const list=byApp[data.product]
  check(!list.some(row=>row.run===run))
  const fingerprint=JSON.stringify(input,(_,v)=>v && typeof v==='object' && !Array.isArray(v)
    ?Object.fromEntries(Object.keys(v).sort().map(k=>[k,v[k]])):v)
  if(data.complete){check(!seen.has(fingerprint));seen.add(fingerprint)}
  runs.add(run)
  list.push({run,failure:data.failure,observed:data.observedIntervals,
    firstWindowMs:data.firstRootWindowMs,machineCpuPercent:data.metrics?.cpuPercentMachine??null,
    medianPrivateBytes:data.metrics?.medianPrivateCommittedBytes??null,starts:data.newProcesses,
    cpuMs:data.metrics?.cpuMs??null,activity:data.activity})
 }
 check(runs.size>=3)
 const products={}
 for(const [name,attempts] of Object.entries(byApp)){
  check(attempts.length===runs.size)
  attempts.sort((a,b)=>a.run.length-b.run.length||a.run.localeCompare(b.run))
  const all=attempts.every(row=>!row.failure)
  const summary=key=>all?range(attempts.map(row=>row[key])):null
  products[name]={attempts,machineCpuPercent:summary('machineCpuPercent'),medianPrivateBytes:summary('medianPrivateBytes')}
 }
 return {comparable:false,platform,products}
}
if(process.argv[1]&&pathToFileURL(process.argv[1]).href===import.meta.url){
 try{
  const result=summarizeRepeats(readInput(process.argv[2]))
  console.log(JSON.stringify(result,null,2))
  if(Object.values(result.products).some(p=>!p.machineCpuPercent))process.exitCode=2
 }catch{console.error('Expected complete job-v1 batch records. Usage: node repeat.mjs series.json');process.exitCode=1}
}
