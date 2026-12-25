import {observe} from './linux.mjs'
import {runFive as driver} from './acp-five.mjs'
import {readFileSync,readdirSync} from 'node:fs'

const base={schema:'linux-five-v1',synthetic:true,productMeasured:false}
const sane=n=>Number.isSafeInteger(n) && n>0
const check=ok=>{if(!ok) throw Error('invalid fixture')}
const direct={read:p=>readFileSync(p,'utf8'), list:p=>readdirSync(p)}

function bornAt(raw,pid,root) {
  check(raw.startsWith(pid+' (') && raw.includes(')'))
  const fields=raw.slice(raw.lastIndexOf(')')+1).trim().split(/\s+/)
  check(/^\d+$/.test(fields[19]))
  const born=Number(fields[19])
  check(Number.isSafeInteger(born) && born>=0)
  if(pid!==root) check(Number(fields[1])===root)
  return born
}

function captureIdentities(io,root,pids) {
  check(Array.isArray(pids) && pids.length===5 && new Set([root,...pids]).size===6)
  const ids=new Map()
  for(const pid of [root,...pids]) {
    check(sane(pid) && pid>1)
    const born=bornAt(io.read('/proc/'+pid+'/stat'),pid,root)
    if(pid!==root) check(born>=ids.get(root))
    ids.set(pid,born)
  }
  return ids
}

function summarize(report,ids,root,count) {
  const {summary,samples}=report
  check(report.root===root && summary.complete && !summary.failures && !summary.membershipChanged &&
    !summary.invalidCountersOrTime && !summary.parentChanged && samples.length===count)
  return samples.map(s=>{
    check(s.processCount===6 && s.processes.length===6 && !s.failures.length &&
      !s.missedDeadlines && s.scanMs<report.requestedIntervalMs)
    const seen=new Set()
    let pss=0,privateKiB=0
    for(const p of s.processes) {
      check(ids.has(p.pid) && ids.get(p.pid)===p.startTicks && !seen.has(p.pid))
      check(p.parent===(p.pid===root?null:root) && sane(p.pssKiB) && sane(p.privateResidentKiB))
      seen.add(p.pid)
      if (p.pid!==root) { pss+=p.pssKiB; privateKiB+=p.privateResidentKiB }
    }
    const host=s.processes.find(p=>p.pid===root)
    check(sane(pss) && sane(privateKiB) && sane(s.treePssKiB) && sane(s.treePrivateResidentKiB) &&
      pss+host.pssKiB===s.treePssKiB &&
      privateKiB+host.privateResidentKiB===s.treePrivateResidentKiB)
    return {workerPssKiB:pss, workerPrivateResidentKiB:privateKiB,scanMs:s.scanMs,offsetMs:s.atMs}
  })
}

export async function collectFive({runFive,root,io,clock={}}) {
  const control=new AbortController()
  let lastEventMs=0
  let ids,baseline,active,collecting,issue,available=false,stage='handshake'
  const lanes=Array.from({length:5},()=>({sent:false,rows:0,end:false}))
  const guard=path=>{
    const m=/^\/proc\/(\d+)\/(?:stat|smaps_rollup|task(?:\/\d+\/children)?)$/.exec(path)
    const pid=Number(m?.[1])
    check(available && ids.has(pid))
    return pid
  }
  // Avoid reading procfs for any child outside the five verified connections.
  const rows=()=>lanes.map(l=>l.rows)
  const scan=async (count,marks)=>{
    const report=await observe([String(root),'--root-start-ticks',String(ids.get(root)),
      '--samples',String(count),'--interval-ms','300'],{...clock,platform:'linux',io:{
        list(path) { guard(path); return io.list(path) },
        read(path) {
          const pid=guard(path)
          if(marks && path==='/proc/'+root+'/smaps_rollup') marks.push(rows())
          const raw=io.read(path)
          if(path.endsWith('/stat')) check(bornAt(raw,pid,root)===ids.get(pid))
          return raw
        }
      }})
    check(available)
    return summarize(report,ids,root,count)
  }
  const onReady=async({pids})=>{
    check(!ids)
    stage='identity'
    ids=captureIdentities(io,root,pids)
    available=true
    stage='baseline'
    baseline=(await scan(1))[0]
    stage='stream'
  }
  function onEvent({lane,kind,row,atMs}) {
    const l=lanes[lane-1]
    check(baseline && sane(lane) && l && !l.end && Number.isFinite(atMs) && atMs>=lastEventMs)
    lastEventMs=atMs
    if(kind==='sent') { check(!l.sent && row===0); l.sent=true; return }
    check(l.sent)
    if(kind==='end') { check(row===100 && l.rows===100); l.end=true; return }
    check(kind==='chunk' && row===l.rows+1 && row<=100 && lanes.every(x=>x.sent))
    l.rows=row
    // Trigger once, after all five first chunks and before any final chunk.
    if(!collecting && lanes.every(x=>x.rows>0)) {
      check(lanes.every(x=>x.rows<100))
      const first=rows(),marks=[]
      collecting=scan(4,marks).then(samples=>{
        const last=rows()
        check(last.every((v,i)=>v>first[i] && v<100))
        check(marks.length===samples.length)
        active={samples:samples.map((s,i)=>({...s,observedRows:marks[i]})),first,last}
      }).catch(()=>{issue='active-window';control.abort()})
    }
  }
  try {
    const result=await runFive({signal:control.signal,onReady,onEvent})
    available=false
    await collecting
    check(active && lanes.every(l=>l.end) && result.lanes.length===5 &&
      result.lanes.every((l,i)=>l.lane===i+1 && l.chunks===100) && Number.isFinite(result.overlapMs) && result.overlapMs>0)
    return {...base,passed:true,workers:5,verifiedProcesses:6,
      chunks:500,baseline,active}
  } catch {
    available=false
    control.abort()
    await collecting
    return {...base,passed:false,issue:issue??stage}
  }
}

if(import.meta.main) {
  try {
    check(process.platform==='linux' && process.argv.length===3 && process.argv[2]==='--run-disposable')
    check(process.pid>1)
    const result=await collectFive({runFive:driver,root:process.pid,io:direct})
    console.log(JSON.stringify(result))
    if(!result.passed) process.exitCode=1
  } catch {
    console.error('Expected node linux-five.mjs --run-disposable on Linux.')
    process.exitCode=1
  }
}
