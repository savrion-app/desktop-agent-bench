import {isDeepStrictEqual} from 'node:util'
import {createHash} from 'node:crypto'
import {record} from './record.mjs'
import {pathToFileURL} from 'node:url'
import {checklist} from './checklist.mjs'
import {readInput,report} from './report.mjs'
import {summary} from './summary.mjs'

export function freeze(prepared,rounds,seed,unit='session'){
  if(!['session','independent'].includes(unit))throw Error('Invalid sampling unit')
  const c=checklist(prepared)
  if(!c.ready)throw Error('Preparation not verified')
  const n=c.labels.length
  if(rounds%(n%2?2*n:n))throw Error('Incomplete block')
  report({workload:c.workload,condition:c.target.condition,apps:c.labels,
    rounds,seed,runs:[],comparable:false})
  const setup={prepared:structuredClone(prepared),rounds,seed,unit}
  const canonical=JSON.stringify(setup,(_,v)=>v && typeof v==='object'&&!Array.isArray(v)
    ?Object.fromEntries(Object.keys(v).sort().map(k=>[k,v[k]])):v)
  const id=createHash('sha256').update(canonical).digest('hex').slice(0,20)
  return {...setup,condition:c.target.condition+'@'+id}
}

function validate(protocol){
  const {prepared,rounds,seed,unit}=protocol
  const expected=freeze(prepared,rounds,seed,unit)
  if(!isDeepStrictEqual(protocol,expected))throw Error('Invalid protocol')
}
export function begin(protocol,dir){
  validate(protocol)
  const {prepared,rounds,condition,seed}=protocol
  return record(dir,'new',prepared.workload,condition,String(rounds),seed,...prepared.apps.map(x=>x.app))
}
export function study(protocol,actual,data){
  validate(protocol)
  const {prepared,rounds,seed,condition,unit}=protocol
  const c=checklist(actual)
  if(!c.ready||!isDeepStrictEqual(prepared,actual)){
    return {status:2,text:'Comparison withheld. The observed setup differs from the original protocol or failed verification.'}
  }
  const fields={workload:c.workload,condition,apps:c.labels,seed,rounds}
  for(const key of Object.keys(fields)){
    if(!isDeepStrictEqual(data[key],fields[key])){
      return {status:2,text:'Comparison withheld. Check the planned '+key+'.'}
    }
  }
  if(unit!=='independent'){
    const r=report(data)
    return {status:2,text:'Recorded '+r.attempted+' observations, including '+r.failures.length+' failures. Use session analysis for correlated measurements. See SESSIONS.md.'}
  }
  const result=summary(data)
  return {...result,text:'Recorded setup matches the planned study. Verify versions against source evidence.\n'+result.text}
}
if(process.argv[1]&&pathToFileURL(process.argv[1]).href===import.meta.url){
  try{
    const [cmd,...args]=process.argv.slice(2)
    if(cmd==='plan'&&[3,4].includes(args.length)&&/^[1-9]\d*$/.test(args[1])){
      console.log(JSON.stringify(freeze(readInput(args[0]),Number(args[1]),args[2],args[3]),null,2))
    }else if(cmd==='begin'&&args.length===2){
      console.log(JSON.stringify(begin(readInput(args[0]),args[1])))
    }else if(cmd==='check'&&args.length===3&&!args.includes('-')){
      const result=study(...args.map(file=>readInput(file)))
      console.log(result.text)
      process.exitCode=result.status
    }else throw Error()
  }catch{
    console.error('Study not validated. Check preparation, arguments and inputs against STUDY.md.')
    process.exitCode=1
  }
}
