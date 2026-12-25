// Manual timing journal. Use a new directory under a trusted, private parent.
import {mkdirSync,writeFileSync,readdirSync,lstatSync} from 'node:fs'
import {join} from 'node:path'
import {pathToFileURL} from 'node:url'
import {plan} from './order.mjs'
import {readInput, report} from './report.mjs'

const failures=['timeout','crash','unsupported','missed','interrupted','invalid']
function requireThat(ok){if(!ok)throw Error('Check the plan and next observation.')}
function schedule(data){
  requireThat(data.runs.length===0 && data.comparable===false)
  report(data)
  const n=data.apps.length
  requireThat(data.rounds%(n%2?2*n:n)===0)
  return plan(data.rounds,data.seed,data.apps).flatMap((apps,r)=>apps.map(app=>({round:r+1,app,condition:data.condition})))
}
function encode(outcome){
  if(failures.includes(outcome))return {failure:outcome}
  requireThat(/^(0|[1-9]\d*)(\.\d+)?$/.test(outcome)&&Number.isFinite(Number(outcome)))
  return {ms:Number(outcome)}
}
export function record(dir,cmd,...args){
  const read=name=>{
    const file=join(dir,name+'.json')
    requireThat(lstatSync(file).isFile())
    return readInput(file)
  }
  const save=(name,data)=>writeFileSync(join(dir,name+'.json'),JSON.stringify(data)+'\n',{flag:'wx',flush:true,mode:0o600})
  if(cmd==='new'){
    const [workload,condition,count,seed,...apps]=args
    requireThat(/^[1-9]\d*$/.test(count))
    const data={workload,condition,rounds:Number(count),seed,apps,comparable:false,runs:[]}
    const slots=schedule(data)
    mkdirSync(dir,{mode:0o700})
    save('plan',data)
    return {slot:1,...slots[0]}
  }
  requireThat(lstatSync(dir).isDirectory())
  const data=read('plan'), slots=schedule(data)
  const n=readdirSync(dir).length-1
  requireThat(n<=slots.length)
  for(let i=0;i<n;i++){
    const run=read(i+1)
    requireThat(Object.keys(slots[i]).every(k=>run[k]===slots[i][k]))
    if(Object.hasOwn(run,'failure'))requireThat(failures.includes(run.failure))
    data.runs.push(run)
  }
  report(data)
  if(cmd==='export'){
    requireThat(args.length===0||(args.length===1&&args[0]==='comparable'))
    return {...data,comparable:args.length===1}
  }
  let i=n
  if(cmd==='add'){
    const [slot,app,outcome]=args
    requireThat(i<slots.length&&args.length===3&&slot===String(i+1)&&app===slots[i].app)
    save(i+1,{...slots[i],...encode(outcome)})
    i++
  } else requireThat(cmd==='next'&&args.length===0)
  return i===slots.length?{finished:true}:{slot:i+1,...slots[i]}
}
if(process.argv[1]&&pathToFileURL(process.argv[1]).href===import.meta.url){
  try{
    const result=record(...process.argv.slice(2))
    console.log(JSON.stringify(result,null,2).replace(/[\p{Cf}\p{Zl}\p{Zp}\u007f-\u009f]/gu,c=>c.split('').map(s=>'\\u'+s.charCodeAt(0).toString(16).padStart(4,'0')).join('')))
  }catch{
    console.error('Journal error. Check the directory, next slot, app and outcome. See RECORD.md.')
    process.exitCode=1
  }
}
