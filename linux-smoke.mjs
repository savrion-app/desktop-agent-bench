// Opt-in Linux smoke test only. The sampling root is this dedicated Node process.
import {spawn} from 'node:child_process'
import {readFileSync,readdirSync} from 'node:fs'
import {pathToFileURL} from 'node:url'
import {observe} from './linux.mjs'

const worker = `
  const block = Buffer.alloc(2 * 1024 * 1024, 17)
  process.once('message', message => process.exit(message === 'stop' && block[0] === 17 ? 0 : 2))
  process.once('disconnect', () => process.exit(4))
  setTimeout(() => process.exit(3), 15000)
  process.send('ready')
`
function launch() {
  return spawn(process.execPath,['-e',worker],{
    shell:false, windowsHide:true, detached:false, env:{},
    stdio:['ignore','ignore','ignore','ipc']
  })
}
const proc = {read:p=>readFileSync(p,'utf8'), list:p=>readdirSync(p)}
const valid = n=>Number.isSafeInteger(n) && n>0
function requireTrue(ok) { if (!ok) throw Error() }

async function bounded(promise,ms) {
  let timer
  try {
    return await Promise.race([promise,new Promise((_,reject)=>{
      timer=setTimeout(()=>reject(Error()),ms)
    })])
  } finally { clearTimeout(timer) }
}

// A close event, not acknowledgement of a shutdown request, proves teardown.
function track(child) {
  const state={child,closed:false,failed:false,clean:false}
  let ready,done
  state.ready=new Promise(resolve=>{ ready=resolve })
  state.done=new Promise(resolve=>{ done=resolve })
  child.on('error',()=>{ state.failed=true; ready(false) })
  child.once('message',message=>ready(message==='ready'))
  child.once('close',(code,signal)=>{
    state.closed=true
    state.clean=code===0 && signal===null && !state.failed
    ready(false)
    done()
  })
  return state
}

async function teardown(children,limit) {
  const done=Promise.all(children.map(s=>s.done))
  for (const s of children) {
    // Keep parent IPC open until worker exit. Peer EOF contributes to Node's close accounting.
    try { if (!s.closed && s.child.connected) s.child.send('stop') }
    catch { s.failed=true }
  }
  try {
    await limit(done,2000)
    return children.every(s=>s.clean)
  } catch {
    // Signal only direct children via their retained ChildProcess objects.
    for (const s of children) {
      if (!s.closed && s.child.exitCode===null && s.child.signalCode===null) {
        try { s.child.kill('SIGKILL') } catch { /* still require close below */ }
      }
    }
    try { await limit(done,2000) } catch { /* report failure */ }
    return false
  }
}

function identity(io,pid) {
  const line=io.read('/proc/'+pid+'/stat')
  requireTrue(line.startsWith(pid+' (') && line.includes(')'))
  const fields=line.slice(line.lastIndexOf(')')+1).trim().split(/\s+/)
  const born=Number(fields[19])
  requireTrue(Number.isSafeInteger(born) && born>=0)
  return {parent:Number(fields[1]),born}
}

function restrict(io,ids) {
  function guard(path) {
    const m=/^\/proc\/(\d+)\/(?:stat|smaps_rollup|task(?:\/\d+\/children)?)$/.exec(path)
    requireTrue(m && ids.has(Number(m[1])))
  }
  return {
    read(path){ guard(path); return io.read(path) },
    list(path){ guard(path); return io.list(path) }
  }
}

function validate(report,ids,root) {
  requireTrue(report.root===root && report.summary.complete && !report.summary.failures &&
    !report.summary.membershipChanged && !report.summary.invalidCountersOrTime &&
    report.samples.length===3)
  for (const s of report.samples) {
    requireTrue(s.processCount===ids.size && s.processes.length===ids.size && s.failures.length===0)
    const remaining=new Set(ids.keys())
    let pss=0, resident=0
    for (const p of s.processes) {
      requireTrue(remaining.delete(p.pid) && p.startTicks===ids.get(p.pid).born &&
        p.parent===(p.pid===root?null:root))
      requireTrue(valid(p.pssKiB) && valid(p.privateResidentKiB))
      pss+=p.pssKiB
      resident+=p.privateResidentKiB
    }
    requireTrue(valid(pss) && valid(resident) && s.treePssKiB===pss && s.treePrivateResidentKiB===resident)
  }
}

export async function smoke(args,{platform=process.platform,root=process.pid,io=proc,
  start=launch,sample=observe,limit=bounded}={}) {
  const children=[]
  let verifiedSamples=0
  let issue=null,stage='preflight',clean=false
  try {
    requireTrue(platform==='linux' && args.length===1 && args[0]==='--run-disposable' &&
      valid(root) && root>1)
    const ids=new Map([[root,identity(io,root)]])
    stage='launch'
    for (let i=0;i<2;i++) children.push(track(start()))
    requireTrue((await limit(Promise.all(children.map(s=>s.ready)),5000)).every(Boolean))
    stage='identity'
    requireTrue(children.every(s=>!s.failed && !s.closed && s.child.connected))
    for (const {child} of children) {
      requireTrue(valid(child.pid) && child.pid>1 && !ids.has(child.pid))
      const id=identity(io,child.pid)
      requireTrue(id.parent===root && id.born>=ids.get(root).born)
      ids.set(child.pid,id)
    }
    stage='observe'
    const report=await sample([String(root),'--root-start-ticks',String(ids.get(root).born),
      '--samples','3','--interval-ms','250'],{platform:'linux',io:restrict(io,ids)})
    stage='sample-check'
    validate(report,ids,root)
    requireTrue(children.every(s=>!s.failed && !s.closed && s.child.connected))
    verifiedSamples=report.samples.length
  } catch { issue=stage }
  finally { clean=await teardown(children,limit) }
  if (!clean && issue===null) issue='teardown'
  return {schema:'linux-memory-smoke-v1',synthetic:true,productMeasured:false,
    passed:issue===null,issue,verifiedSamples,verifiedProcessCount:verifiedSamples ? 3 : null,
    started:children.length,closed:children.filter(s=>s.closed).length,
    cleanTeardown:clean}
}

if (process.argv[1] && import.meta.url===pathToFileURL(process.argv[1]).href) {
  const result=await smoke(process.argv.slice(2))
  console.log(JSON.stringify(result))
  if (!result.passed) process.exitCode=1
}
