// Offline only. One complete, unfiltered gh run view --log export per run.
// Run IDs are caller-provided. Text exports cannot independently attest provenance.
import { readFileSync } from 'node:fs'
import { parseInput } from './report.mjs'
import { pilotReport } from './pilot-report.mjs'
import { summarizeRepeats } from './repeat.mjs'
import { pathToFileURL } from 'node:url'

const products = ['savrion','t3','orca']
const step = 'Verify the fixed installer and observe a fresh launch'
const failureStatus = 'Pilot incomplete at sample. Withhold comparison.'
function phase(stage) {
  if(stage==='Set up job') return 1
  if(/^Run actions\/checkout@[\w.-]+$/.test(stage)) return 2
  if(stage===step) return 3
  if(/^Post Run actions\/checkout@[\w.-]+$/.test(stage)) return 4
  if(stage==='Complete job') return 5
  throw failed()
}
const job = /^inspect \((savrion|t3|orca)\)\t([^\t]+)\t(.*)$/u
const entry = /^\uFEFF?(\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{1,9}Z) (.*)$/u
const failed = () => new Error('Invalid pilot log or incomplete repeat series.')
function requireValid(value) { if (!value) throw failed() }

export async function readRun(run,bytes) {
  try {
    requireValid(typeof run==='string' && /^[1-9]\d{0,18}$/.test(run))
    requireValid(bytes instanceof Uint8Array)
    const text = new TextDecoder('utf-8',{fatal:true}).decode(bytes)

    const records = new Map()
    let active, lastTime, lastPhase, finished=true, pending=false
    const lines = text.split(/\r?\n/)
    if (lines.at(-1)==='') lines.pop()
    for (const line of lines) {
      const match = job.exec(line)
      requireValid(match && !line.includes('\0'))
      const [,product,stage,message] = match
      const [,stamp,body] = entry.exec(message)
      const expected = stamp.replace(/\.(\d+)Z$/,(_,n)=>'.'+n.padEnd(3,'0').slice(0,3)+'Z')
      requireValid(new Date(expected).toISOString()===expected)
      const time=stamp.replace(/\.(\d+)Z$/,(_,n)=>'.'+n.padEnd(9,'0')+'Z')
      const current=phase(stage)
      if(product!==active) {
        requireValid(finished && !records.has(product) && current===1 && body.startsWith('Current runner version:'))
        active=product
        lastPhase=0
        lastTime=''
        finished=false
      } else {
        requireValid(!/^\s*Current runner version:/i.test(body))
      }
      requireValid(current>=lastPhase && time>=lastTime)
      lastPhase=current
      lastTime=time
      if (body===failureStatus) {
        requireValid(current===3 && pending)
        pending=false
        continue
      }
      requireValid(!/^\s*(?:PILOT|SURFACE|CPUDIAG)\b|\btruncat(?:ed|ing|ion)\b|##\[warning\].*\bretrying\b/i.test(body))
      if(current>3) requireValid(records.has(product) && !pending)
      if (/^\s*Cleaning up orphan processes/i.test(body)) {
        requireValid(current===5 && !finished && body==='Cleaning up orphan processes')
        finished=true
      }
      if (!/JOBPILOT/i.test(line)) continue
      requireValid(stage===step && body.startsWith('JOBPILOT {') && !records.has(product))
      const json=body.slice('JOBPILOT '.length)
      const input = parseInput(json)
      requireValid(input.product===product && input.accounting==='job-v1')
      pending=!pilotReport(input).complete
      records.set(product,{run,input})
    }
    requireValid(records.size===products.length && finished && !pending)
    return products.map(product=>records.get(product))
  } catch { throw failed() }
}

export async function readSeries(exports) {
  try {
    requireValid(Array.isArray(exports) && exports.length>=3)
    const seen = new Set(), rows=[], logs=[]
    for (const pair of exports) {
      requireValid(Array.isArray(pair) && pair.length===2)
      const [run,data]=pair
      requireValid(!seen.has(run) && data instanceof Uint8Array && !logs.some(other=>Buffer.compare(other,data)===0))
      logs.push(data)
      seen.add(run)
      rows.push(...await readRun(run,data))
    }

    summarizeRepeats(rows)
    return rows
  } catch { throw failed() }
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href===import.meta.url) {
  try {
    const args=process.argv.slice(2)
    requireValid(args.length>=6 && args.length%2===0)
    const exports=[]
    for (let i=0;i<args.length;i+=2) {
      const run=args[i], file=args[i+1]
      requireValid(/^[1-9]\d{0,18}$/.test(run) && file!=='-')
      exports.push([run,readFileSync(file)])
    }
    const rows=await readSeries(exports)
    process.stdout.write(JSON.stringify(rows)+'\n')
  } catch {
    console.error('Cannot validate the complete series. Usage: node log-reader.mjs RUN FILE RUN FILE RUN FILE [RUN FILE ...]')
    process.exitCode=1
  }
}
