// Offline Windows pilot observations only. Place beside repeat.mjs and report.mjs.
import {pathToFileURL} from 'node:url'
import {readFileSync} from 'node:fs'
import {readInput,parseInput} from './report.mjs'
import {summarizeRepeats} from './repeat.mjs'

// Producer revisions are declarations checked against a reviewed source list.
// Neither a job-v1 label nor a high run number proves which guard ran.
const legacyRuns=new Set(['51859063905','51860187004','51860190841'])
const guardByRevision=new Map([
  ['1c9bc898425b35329619d5037592972c33dc9952','legacy'],
  ['4e08755cf3d0ab7831bf4c0ce2c163f2f067cc55','legacy'],
  ['23ce08233fd28f91b5b9984529c6e3a20b0232df','legacy'],
  ['579dd10bd7d4e25ddfc7c109057225e7b16fc678','legacy'],
  ['bdae32ce561fb39c8a220dd6154dd9db84ad8845','legacy'],
  ['fc0401b882714abb3438a1ce12350f9d2440eeb5','sampling-endpoints'],
  ['7728ae604890f04decb40c343011f80069a53d1c','sampling-endpoints'],
  ['8f099f5a5ae510465542b4d7891b33f03cac00a3','sampling-endpoints'],
  ['a670f1fd731916eff534879893c3693da6fd9e0c','sampling-endpoints'],
  ['06affa357fcb2d682eaf0025689461e91dd167e8','sampling-endpoints']
])
function check(ok){if(!ok)throw Error('Invalid window observation series')}
const decode=bytes=>new TextDecoder('utf-8',{fatal:true}).decode(bytes)
// JSON.parse alone quietly turns e.g. 1e-500 into zero. Node 24 exposes the
// original primitive token, including when a key used a JSON escape.
function checkTimingTokens(text){
  JSON.parse(text,(key,value,context)=>{
    if(['firstRootWindowMs','ElapsedMs','ScanMs','BaselineScanMs'].includes(key)){
      const source=context.source
      check(typeof value==='number' && /^\d+(?:\.\d+)?$/.test(source))
      const normalized=source.includes('.')?source.replace(/0+$/,'').replace(/\.$/,''):source
      check(String(value)===normalized)
    }
    return value
  })
}
export function parseWindowSeries(bytes){
  const text=decode(bytes)
  const rows=parseInput(text)
  checkTimingTokens(text)
  return rows
}
// Match the producer's Math.Round(double) midpoint-to-even rule.
function rounded(ms){
  const floor=Math.floor(ms)
  return ms-floor===0.5 ? floor+floor%2 : Math.round(ms)
}
function matchLines(bytes){
  // readSeries already enforces full job boundaries, valid UTC and monotonic
  // event order. Compare only the paired lines in the same measurement step.
  const windows=new Map(),reports=new Set()
  for(const line of decode(bytes).split(/\r?\n/)){
    const match=/^inspect \((savrion|t3|orca)\)\t([^\t]+)\t\uFEFF?(\S+) (.*)$/u.exec(line)
    if(!match)continue
    const [,product,stage,stamp,body]=match
    const marker=/^\s*First root window\b/i.test(body)
    if(!marker&&!body.startsWith('JOBPILOT '))continue
    check(stage==='Verify the fixed installer and observe a fresh launch')
    const at=stamp.replace(/\.(\d+)Z$/,(_,d)=>'.'+d.padEnd(9,'0')+'Z')
    if(marker){
      const m=/^First root window observed after (0|[1-9]\d*) ms\. Input readiness unknown\.$/.exec(body)
      check(m && !windows.has(product) && !reports.has(product))
      windows.set(product,{at,ms:Number(m[1])})
    }else{
      const before=windows.get(product)
      check(before && before.at<at && !reports.has(product))
      const text=body.slice('JOBPILOT '.length)
      checkTimingTokens(text)
      check(rounded(parseInput(text).firstRootWindowMs)===before.ms)
      reports.add(product)
    }
  }
  check(reports.size===3)
}
export async function windowLogSummary(logs,producers=null){
  const {readSeries}=await import('./log-reader.mjs')
  check(Array.isArray(logs))
  const copies=logs.map(pair=>{
    check(Array.isArray(pair)&&pair.length===2)
    const [run,bytes]=pair
    check(bytes instanceof Uint8Array)
    return [run,Buffer.from(bytes)]
  })
  const rows=await readSeries(copies)
  for(const [,bytes] of copies)matchLines(bytes)
  return {...windowSummary(rows,producers),timingEvidence:'matched-log-lines'}
}
function range(values){
  const sorted=values.slice().sort((a,b)=>a-b),mid=Math.floor(values.length/2)
  return {min:sorted[0],median:sorted.length%2?sorted[mid]:sorted[mid-1]/2+sorted[mid]/2,max:sorted.at(-1)}
}
function starts(samples){
  let end=0
  const bins=[]
  for(const [index,sample] of samples.entries()){
    const start=end
    end+=sample.ElapsedMs
    if(sample.NewProcesses) bins.push({interval:index+1,scanStartMs:start,nextScanStartMs:end,count:sample.NewProcesses})
  }
  return bins
}
export function windowSummary(series,producers=null){
  const {platform,products}=summarizeRepeats(series)
  const byRun=new Map(series.map(({run,input})=>[run+'/'+input.product,input]))
  const ids=new Set(series.map(r=>r.run))
  if(producers!==null){
    check(typeof producers==='object'&&!Array.isArray(producers)&&Object.keys(producers).length===ids.size)
    for(const id of ids)check(Object.hasOwn(producers,id)&&guardByRevision.has(producers[id]))
  }
  const guard=id=>{
    const tag=producers===null?'unknown':guardByRevision.get(producers[id])
    if(!legacyRuns.has(id))return tag
    check(tag!=='sampling-endpoints')
    return 'legacy'
  }
  const observations={}
  let withheld=false
  for(const product of Object.keys(products).sort()){
    const rows=products[product].attempts.map(row=>{
      const input=byRun.get(row.run+'/'+product)
      return {run:row.run,guard:guard(row.run),failure:row.failure,
        firstRootWindowMs:row.firstWindowMs,observedIntervals:row.observed,
        observedNewProcesses:row.starts,startBins:starts(input.trial.Samples)}
    })
    const reasons=[]
    if(rows.some(r=>r.failure)) reasons.push('incomplete-sampling')
    // The timeout is checked before a poll. A delayed poll can finish late.
    if(rows.some(r=>r.firstRootWindowMs>=30000)) reasons.push('window-at-or-after-poll-limit')
    if(rows.some(r=>r.guard==='unknown')) reasons.push('unknown-guard')
    if(new Set(rows.map(r=>r.guard)).size!==1) reasons.push('mixed-guards')
    if(reasons.length)withheld=true
    observations[product]={version:byRun.get(rows[0].run+'/'+product).version,rows,reasons,
      firstRootWindowMs:reasons.length?null:range(rows.map(r=>r.firstRootWindowMs)),
      observedNewProcesses:reasons.length?null:range(rows.map(r=>r.observedNewProcesses))}
  }
  return {endpoint:'first-root-window-handle',timingEvidence:'record-only',platform,comparable:false,screenVerified:false,
    inputReadiness:'unmeasured',processCreationDuration:'unmeasured',withheld,observations,
    limitation:'The launch clock starts before process creation. A handle may belong to a splash screen. Process starts are counts between later job scans, with offsets relative to the sampling baseline. No ranking.'}
}
if(process.argv[1]&&pathToFileURL(process.argv[1]).href===import.meta.url){
  try{
    const args=process.argv.slice(2)
    const logs=args[0]==='--logs'
    if(logs)args.shift()
    check(logs ? args.length>=6 : args.length===1||args.length===2)
    const producerFile=(logs?args.length%2:args.length===2)?args.pop():undefined
    check(producerFile!=='-')
    const producers=producerFile?readInput(producerFile):null
    if(producerFile!==undefined)check(producers!==null)
    let result
    if(logs){
      const exports=[]
      for(let i=0;i<args.length;i+=2){
        check(args[i+1]!=='-')
        exports.push([args[i],readFileSync(args[i+1])])
      }
      result=await windowLogSummary(exports,producers)
    }else result=windowSummary(parseWindowSeries(readFileSync(args[0]==='-'?0:args[0])),producers)
    console.log(JSON.stringify(result,null,2))
    if(result.withheld)process.exitCode=2
  }catch{
    console.error('Expected job-v1 series or --logs RUN FILE pairs and optional revision map.')
    process.exitCode=1
  }
}
