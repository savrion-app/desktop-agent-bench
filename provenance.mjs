import {createHash} from 'node:crypto'
import {readFileSync} from 'node:fs'
import {pathToFileURL} from 'node:url'
import {parseInput} from './report.mjs'
import {summarizeRepeats} from './repeat.mjs'

const repo='savrion-app/desktop-agent-bench'
const workflow='.github/workflows/windows-pilot.yml'
const workflowId=468514095
const products=['orca','savrion','t3']
const digest=data=>createHash('sha256').update(data).digest('hex')
const valid=value=>{if(!value)throw Error('Rejected provenance')}
const id=value=>Number.isSafeInteger(value) && value>0
function fields(value,keys){
  const names=keys.split(' ')
  valid(value && typeof value==='object' && !Array.isArray(value) &&
    Object.keys(value).length===names.length && names.every(k=>Object.hasOwn(value,k)))
}
function decode(bytes){
  valid(bytes instanceof Uint8Array)
  return parseInput(new TextDecoder('utf-8',{fatal:true,ignoreBOM:true}).decode(bytes))
}
function metadata(pins,pairs){
  fields(pins,'revision seriesSha256 runs')
  valid(typeof pins.revision==='string' && /^[a-f0-9]{40}$/.test(pins.revision))
  valid(Array.isArray(pins.runs) && pins.runs.length>=3 &&
    Array.isArray(pairs) && pairs.length===pins.runs.length)
  const successful=r=>r.status==='completed' && r.conclusion==='success' &&
    r.run_attempt===1 && r.head_sha===pins.revision
  const runs=new Set(), jobs=new Set(), entries=[]
  for(const [index,pair] of pairs.entries()){
    const pin=pins.runs[index]
    fields(pin,'id jobs')
    fields(pin.jobs,'orca savrion t3')
    valid(id(pin.id) && !runs.has(pin.id))
    runs.add(pin.id)
    fields(pair,'run matrix')
    const {run:r,matrix:m}=pair
    fields(r,'id head_sha run_attempt status conclusion head_branch path workflow_id event repository private')
    valid(r.id===pin.id && successful(r) && r.head_branch==='main' &&
      r.path===workflow && r.workflow_id===workflowId && r.event==='workflow_dispatch' &&
      r.repository===repo && r.private===false)
    fields(m,'total_count jobs')
    valid(m.total_count===3 && Array.isArray(m.jobs) && m.jobs.length===3)
    for(const product of products){
      const j=m.jobs.find(j=>j.name==='inspect ('+product+')')
      fields(j,'id run_id head_sha run_attempt status conclusion name labels')
      valid(successful(j) && j.run_id===r.id && Array.isArray(j.labels) &&
        j.labels.length===1 && j.labels[0]==='windows-2022' &&
        id(j.id) && j.id===pin.jobs[product] && !jobs.has(j.id))
      jobs.add(j.id)
      entries.push({run:String(r.id),product,job:String(j.id)})
    }
  }
  return entries
}

// All three inputs are UTF-8 bytes. The caller supplies independent pins.
export function bindProvenance(pinBytes,metadataBytes,seriesBytes){
  try{
    const pins=decode(pinBytes)
    const jobs=metadata(pins,decode(metadataBytes))
    valid(seriesBytes instanceof Uint8Array && digest(seriesBytes)===pins.seriesSha256)
    const series=decode(seriesBytes)
    valid(Array.isArray(series) && series.length===jobs.length)
    summarizeRepeats(series)
    const inputs=new Map(series.map(({run,input})=>[run+'/'+input.product,input]))
    const entries=jobs.map(({run,product,job})=>{
      const input=inputs.get(run+'/'+product)
      valid(input)
      return {run,product,job,version:input.version,complete:input.trial.Eligible,
        inputSha256:digest(JSON.stringify(input))}
    })
    return {schema:'pilot-metadata-v1',repository:repo,workflow,workflowId,
      revision:pins.revision,attempt:1,runnerLabel:'windows-2022',status:'completed',conclusion:'success',
      seriesSha256:pins.seriesSha256,entries,source:'supplied',jobIdsInSeries:false,comparable:false}
  }catch{throw Error('Rejected provenance')}
}
if(process.argv[1] && pathToFileURL(process.argv[1]).href===import.meta.url){
  try{
    valid(process.argv.length===5)
    const result=bindProvenance(...process.argv.slice(2).map(file=>readFileSync(file)))
    console.log(JSON.stringify(result,null,2))
    if(result.entries.some(entry=>!entry.complete))process.exitCode=2
  }catch{console.error('Expected independent pins, sanitized job metadata and a matching pilot series.');process.exitCode=1}
}
