// Offline inventory of fresh Windows jobs. Keep gaps visible without exporting log text or measurements.
import {readFileSync} from 'node:fs'
import {pathToFileURL} from 'node:url'
import {readRun} from './log-reader.mjs'
import {parsePilot} from './pilot-report.mjs'

const products = ['savrion','t3','orca']
const step = 'Verify the fixed installer and observe a fresh launch'
const stages = ['setup','compile','download','integrity','install','installed executable','packaged version',
  'version mismatch','unexpected auto-start','launch','no root window','settle','sample']
const messages = new Map(stages.map(stage => ['Pilot incomplete at '+stage+'. Withhold comparison.', stage]))
const slot = (product,status,stage=null) => ({product,status,stage})
const all = status => products.map(product => slot(product,status))
function requireValid(value) { if (!value) throw new Error('Invalid run list') }

// Fragments can suggest a failed step, but cannot prove a successful measurement.
function classify(product,entries) {
  const ambiguous = slot(product,'ambiguous')
  if (!entries.length) return slot(product,'missing-job')
  const records = entries.filter(e => /JOBPILOT/i.test(e.body))
  const failures = entries.filter(e => /Pilot incomplete at/i.test(e.body))
  if (records.length>1 || failures.length>1 ||
      entries.filter(e => /^Current runner version:/.test(e.body)).length>1) return ambiguous
  let stage = null
  if (failures.length) {
    stage = messages.get(failures[0].body)
    if (!stage || failures[0].step!==step) return ambiguous
  }
  if (!records.length) return stage ? slot(product,'reported-failure',stage) : slot(product,'missing-record')
  const record = records[0]
  if (record.step!==step || !record.body.startsWith('JOBPILOT {')) return ambiguous
  try {
    const r = parsePilot(record.body)
    if (r.product!==product || r.accounting!=='job-v1') return ambiguous
    if (r.complete) return stage ? ambiguous : slot(product,'unverified')
    return stage==='sample' && record.index<failures[0].index ? slot(product,'reported-failure',stage) : ambiguous
  } catch { return ambiguous }
}

async function inspect(run,bytes) {
  if (bytes===null) return all('missing-export')
  let text
  try { text = new TextDecoder('utf-8',{fatal:true}).decode(bytes) }
  catch { return all('unreadable') }
  const groups = new Map(products.map(product => [product,[]]))
  let uncertain = false
  for (const [index,line] of text.split(/\r?\n/).entries()) {
    const match = /^inspect \((savrion|t3|orca)\)\t([^\t]+)\t\uFEFF?\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{1,9}Z (.*)$/u.exec(line)
    if (!match) continue // Full syntax validation is delegated to readRun.
    const [,product,label,body] = match
    if (/^\s*(?:SURFACE|CPUDIAG|PILOT\s*\{)|^Pilot incomplete at (?:CPU diagnostic|read-only window discovery)\./i.test(body))
      return all('wrong-protocol')
    const entries = groups.get(product)
    const expectedExit = body==='##[error]Process completed with exit code 1.' && label===step &&
      entries.some(e => messages.get(e.body)==='sample')
    if (/##\[error\]|operation was canceled/i.test(body) && !expectedExit) uncertain=true
    if (/JOBPILOT|Pilot incomplete at|^Current runner version:/i.test(body) || !entries.length)
      entries.push({step:label,body,index})
  }
  const slots = products.map(p => classify(p,groups.get(p)))
  if (!uncertain && slots.every(s => s.status==='unverified' || s.status==='reported-failure' && s.stage==='sample')) {
    try {
      return (await readRun(run,bytes)).map(({input}) => input.trial.Eligible
        ? slot(input.product,'recorded') : slot(input.product,'recorded-failure','sample'))
    } catch { /* Leave every slot unverified. */ }
  }
  return slots
}

export async function inventory(exports) {
  requireValid(Array.isArray(exports) && exports.length)
  const seen = new Set(), batches = []
  for (const pair of exports) {
    requireValid(Array.isArray(pair) && pair.length===2)
    const [run,bytes] = pair
    requireValid(typeof run==='string' && /^[1-9]\d{0,18}$/.test(run) && !seen.has(run))
    requireValid(bytes===null || bytes instanceof Uint8Array)
    seen.add(run)
    const repeated = bytes?.length && exports.some(other =>
      other!==pair && other?.[1] instanceof Uint8Array && Buffer.compare(bytes,other[1])===0)
    batches.push({run,slots:repeated ? all('duplicate-export') : await inspect(run,bytes)})
  }
  const slots = batches.flatMap(b => b.slots)
  const recorded = slots.filter(s => s.status==='recorded').length
  return {expected:slots.length,recorded,needsReview:recorded!==slots.length,batches}
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href===import.meta.url) {
  try {
    const args = process.argv.slice(2)
    requireValid(args.length && args.length%2===0)
    const pairs = []
    for (let i=0;i<args.length;i+=2)
      pairs.push([args[i],args[i+1]==='--missing' ? null : readFileSync(args[i+1])])
    const result = await inventory(pairs)
    console.log(JSON.stringify(result))
    if (result.needsReview) process.exitCode=2
  } catch {
    console.error('Use node job-inventory.mjs RUN_ID FILE [RUN_ID FILE ...]. Use --missing for an absent export.')
    process.exitCode=1
  }
}
