import { readFileSync } from 'node:fs'
import { pathToFileURL } from 'node:url'
import { plan,summary } from './matched.mjs'

function requireValid(value) {
  if (!value) throw new TypeError('Invalid or incompatible matched trace')
}
function exact(value,keys) {
  requireValid(value && typeof value==='object' && !Array.isArray(value) &&
    Object.keys(value).length===keys.length && keys.every(k=>Object.hasOwn(value,k)))
}
const digests=new Map()
function identity(size) {
  const {version}=plan(size)
  if (!digests.has(size)) digests.set(size,summary(size).historySha256)
  return {version,size,historySha256:digests.get(size)}
}
function inventory(data,id) {
  requireValid(data.version===id.version && data.historySha256===id.historySha256)
  requireValid(Number.isSafeInteger(data.loaded) && data.loaded>=0)
  requireValid(Number.isSafeInteger(data.loadedMessages) && data.loadedMessages>=0 && typeof data.neutralStart==='boolean')
  requireValid(Array.isArray(data.ranks) && data.ranks.length===2 &&
    data.ranks.every(n=>Number.isSafeInteger(n) && n>=0))
  const reasons=[]
  if (data.loaded!==id.size) reasons.push('wrong-history-size')
  if (data.loadedMessages!==id.size*8) reasons.push('wrong-message-count')
  if (!data.neutralStart) reasons.push('target-already-open')
  if (data.ranks[0]!==1 || data.ranks[1]!==2) reasons.push('wrong-rank')
  return reasons.length?[{step:0,reasons}]:[]
}
function inspectFrame(f,target,step,checkpoint,frame) {
  exact(f,['selected','title','user','assistant','draft','focused','editable','sent'])
  for (const k of ['selected','title','user','assistant','draft']) requireValid(typeof f[k]==='string')
  requireValid(typeof f.focused==='boolean' && typeof f.editable==='boolean')
  requireValid(Number.isSafeInteger(f.sent) && f.sent>=0)
  const reasons=[]
  if (f.selected!==target.id) reasons.push('wrong-chat')
  if (f.title!==target.title) reasons.push('wrong-title')
  if (f.user!==target.user || f.assistant!==target.assistant) reasons.push('wrong-history')
  if (f.draft!==step[checkpoint]) reasons.push('wrong-draft')
  if (!f.focused) reasons.push('no-focus')
  if (!f.editable) reasons.push('not-editable')
  if (f.sent) reasons.push('sent-message')
  return reasons.length ? [{step:step.step,checkpoint,frame,reasons}] : []
}
function inspect(frames,target,step,checkpoint) {
  requireValid(Array.isArray(frames) && frames.length===2)
  return Array.from(frames,(f,i)=>inspectFrame(f,target,step,checkpoint,i+1)).flat()
}
const result=(id,failures)=>({...id,ok:failures.length===0,failures})

export function verify(trace) {
  exact(trace,['version','size','historySha256','loaded','loadedMessages','neutralStart','ranks','observations'])
  const id=identity(trace.size)
  const failures=inventory(trace,id)
  const {steps,targets}=plan(id.size)
  requireValid(Array.isArray(trace.observations) && trace.observations.length===steps.length)
  for (const [i,step] of steps.entries()) {
    const row=trace.observations[i]
    exact(row,['step','rank','before','after'])
    requireValid(row.step===step.step)
    requireValid(Number.isSafeInteger(row.rank) && row.rank>0 && row.rank<=id.size)
    if (i===0 && row.rank!==1) failures.push({step:1,reasons:['wrong-rank']})
    failures.push(...inspect(row.before,targets[i%2],step,'before'))
    if (step.append) failures.push(...inspect(row.after,targets[i%2],step,'after'))
    else requireValid(row.after===null)
  }
  return result(id,failures)
}

// Keep failures in the denominator. This checks fixture identity only.
export function group(traces) {
  requireValid(Array.isArray(traces) && traces.length>=2)
  const results=Array.from(traces,verify)
  const id=identity(results[0].size)
  requireValid(results.every(r=>r.version===id.version && r.size===id.size && r.historySha256===id.historySha256))
  const selectionRanks=traces[0].observations.map(r=>r.rank)
  requireValid(traces.every(t=>t.observations.every((r,i)=>r.rank===selectionRanks[i])))
  return {...id,selectionRanks,attempts:results.length,passed:results.filter(r=>r.ok).length}
}

// Avoid returning observed text. Adapters keep any required evidence privately.
export async function run(size,adapter) {
  const id=identity(size)
  const data=await adapter.inventory()
  exact(data,['version','historySha256','loaded','loadedMessages','neutralStart','ranks'])
  const issues=inventory(data,id)
  if (issues.length) return result(id,issues)
  const {steps,targets}=plan(size)
  for (const [i,step] of steps.entries()) {
    const rank=await adapter.rank(step.select)
    requireValid(Number.isSafeInteger(rank) && rank>0 && rank<=size)
    if (i===0 && rank!==1) return result(id,[{step:1,reasons:['wrong-rank']}])
    await adapter.select(step.select)
    for (const checkpoint of step.append?['before','after']:['before']) {
      if (checkpoint==='after') await adapter.type(step.append)
      // Preserve a known failure even if the next observation would time out.
      for (let frame=1;frame<=2;frame++) {
        const failures=inspectFrame(await adapter.nextFrame(),targets[i%2],step,checkpoint,frame)
        if (failures.length) return result(id,failures)
      }
    }
  }
  return result(id,[])
}

// Reject duplicate JSON names even when a spelling uses Unicode escapes.
function decode(bytes) {
  const raw=new TextDecoder('utf-8',{fatal:true}).decode(bytes)
  // All numeric fields are counts or indices. Check the original spelling too:
  // JSON.parse can round a tiny nonzero number to zero before schema validation.
  const data=JSON.parse(raw,(_key,value,context)=>{
    if (typeof value==='number') requireValid(Number.isSafeInteger(value) &&
      value>=0 && context.source===String(value))
    return value
  })
  const stack=[]
  for (const [token] of raw.matchAll(/"(?:[^"\\]|\\.)*"\s*:?|[{}]/g)) {
    if (token==='{') stack.push(new Set())
    else if (token==='}') stack.pop()
    else if (token.endsWith(':')) {
      const key=JSON.parse(token.slice(0,-1)),keys=stack.at(-1)
      requireValid(!keys.has(key))
      keys.add(key)
    }
  }
  return data
}

export function cli(args,read,out,err) {
  if (args.length!==1 || !['check','group'].includes(args[0])) {
    err('Usage: node matched-check.mjs <check|group> < private.json\n')
    return 2
  }
  try {
    const input=decode(read())
    const answer=args[0]==='check'?verify(input):group(input)
    out(JSON.stringify(answer)+'\n')
    return (args[0]==='check'?answer.ok:answer.passed===answer.attempts)?0:1
  } catch {
    err('Invalid or incompatible matched trace input.\n')
    return 2
  }
}
if (process.argv[1] && import.meta.url===pathToFileURL(process.argv[1]).href) {
  process.exitCode=cli(process.argv.slice(2),()=>readFileSync(0),s=>process.stdout.write(s),s=>process.stderr.write(s))
}
