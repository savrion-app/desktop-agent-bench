import {pathToFileURL} from 'node:url'
import {readInput} from './report.mjs'
import {plan} from './order.mjs'
import {summarize} from './stats.mjs'
import {pairedBinary} from './paired-binary.mjs'

const reasons=['wrong-target','missing','duplicate','overwritten','crash','timeout','submitted','harness']
function check(value){if(!value)throw Error('Invalid startup record')}
function fields(obj,list){
  check(obj&&typeof obj==='object'&&!Array.isArray(obj))
  check(Object.keys(obj).length===list.length&&list.every(k=>Object.hasOwn(obj,k)))
}
const time=x=>Number.isFinite(x)&&x>=0
function arm(rows,delay,tolerance,deadline){
  const sent=rows.map(r=>r.sent).filter(time)
  const good=rows.filter(r=>!r.failure)
  const failures=Object.fromEntries(reasons.map(key=>[key,rows.filter(r=>r.failure===key).length]))
  const times=good.map(r=>r.observed).sort((a,b)=>a-b)
  const curve=[]
  times.forEach((ms,i)=>{
    if(times[i+1]!==ms)curve.push({ms,fraction:(i+1)/rows.length})
  })
  return {attempted:rows.length,accepted:good.length,rate:good.length/rows.length,
    dispatch:sent.length?summarize(sent):null,
    insufficientTime:sent.filter(ms=>ms+500>=deadline).length,
    byOneSecond:times.filter(x=>x<=1000).length,
    outsideTolerance:rows.filter(r=>r.sent!==null&&Math.abs(r.sent-delay)>tolerance).length,
    failures,curve,fromLaunch:times.length?summarize(times):null,
    fromInjection:times.length?summarize(good.map(r=>r.observed-r.sent)):null}
}
export function startup(data){
  fields(data,['condition','delay','tolerance','deadline','independent','seed','runs','rounds'])
  const {condition,delay,tolerance,deadline,independent,seed,runs,rounds}=data
  check([condition,seed].every(s=>typeof s==='string'&&s.trim().length))
  check(time(delay)&&time(tolerance)&&time(deadline)&&deadline>=delay+500)
  check(typeof independent==='boolean'&&Number.isSafeInteger(rounds)&&rounds>0&&rounds%2===0)
  check(Array.isArray(runs)&&runs.length===rounds*2)
  const order=plan(rounds,seed,['a','b']).flat()
  for(const [i,r] of runs.entries()){
    check(r.app===order[i])
    check(time(r.sent)&&r.sent<=deadline || r.sent===null&&['crash','harness'].includes(r.failure))
    if(Object.hasOwn(r,'failure')){
      fields(r,['app','sent','failure'])
      check(reasons.includes(r.failure))
    }else{
      fields(r,['app','sent','observed','restored','confirmed'])
      check([r.observed,r.restored,r.confirmed].every(time))
      check(r.observed>=r.sent&&r.confirmed>=r.observed+500&&r.confirmed>=r.restored&&r.confirmed<=deadline)
    }
  }
  const rows=app=>runs.filter(r=>r.app===app)
  const aRows=rows('a'),bRows=rows('b')
  const a=arm(aRows,delay,tolerance,deadline), b=arm(bRows,delay,tolerance,deadline)
  const pairs=aRows.map((r,i)=>({a:!r.failure,b:!bRows[i].failure,first:order[i*2]}))
  const paired={both:0,neither:0,aOnly:0,bOnly:0}
  for(const p of pairs)paired[p.a?(p.b?'both':'aOnly'):(p.b?'bOnly':'neither')]++
  const withheld=[]
  if(!independent)withheld.push('Independence not declared')
  if(a.outsideTolerance+b.outsideTolerance)withheld.push('Dispatch outside tolerance')
  if(delay+tolerance+500>=deadline||a.insufficientTime+b.insufficientTime)
    withheld.push('Insufficient time for retention at the latest allowed dispatch')
  if(a.failures.harness+b.failures.harness)withheld.push('Harness failure')
  return {delay,tolerance,deadline,rounds,a,b,paired,withheld,
    inference:withheld.length?null:pairedBinary(pairs,seed),
    note:'Times in ms among retained successes only. Curves include all attempts. No speed ranking.'}
}
if(process.argv[1]&&pathToFileURL(process.argv[1]).href===import.meta.url){
  try{
    check(process.argv.length===3)
    const result=startup(readInput(process.argv[2]))
    console.log(JSON.stringify(result,null,2))
    if(result.withheld.length)process.exitCode=2
  }catch{
    console.error('Check the startup input against STARTUP.md.')
    process.exitCode=1
  }
}
