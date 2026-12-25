import { isDeepStrictEqual as same } from 'node:util'
import { pathToFileURL } from 'node:url'
import { freeze } from './study.mjs'
import { checklist } from './checklist.mjs'
import { readInput, report } from './report.mjs'
import { sessions } from './sessions.mjs'

function requireFields(value,names) {
  if (!value || typeof value !== 'object' || Array.isArray(value) ||
      Object.keys(value).length !== names.length || !names.every(k=>Object.hasOwn(value,k))) {
    throw new TypeError('Invalid input fields')
  }
}

// Each row embeds complete inputs. No paths in those inputs are followed.
export function combine(input) {
  requireFields(input,['independent','sessions'])
  const { independent,sessions:rows } = input
  if (typeof independent !== 'boolean' || !Array.isArray(rows) || !rows.length) {
    throw new TypeError('Expected an independence declaration and nonempty session list')
  }
  const ids = new Set(), plans = new Set()
  const reasons = independent ? [] : ['Sessions not declared independent']
  const details = Array.from(rows, (row,index)=>{
    requireFields(row,['id','protocol','actual','data'])
    const { id,protocol,actual,data } = row
    if (typeof id!=='string' || !id || id.trim()!==id || /[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/u.test(id)) {
      throw new TypeError('Invalid session id')
    }
    const key=id.normalize('NFC').toLowerCase()
    if (ids.has(key)) throw new TypeError('Duplicate session id')
    ids.add(key)
    const {prepared,rounds,seed,unit,condition}=protocol
    const issues=[]
    if (!same(protocol,freeze(prepared,rounds,seed,unit))) issues.push('Protocol was altered')
    if (unit!=='session') issues.push('Expected session sampling')
    if (plans.has(condition)) issues.push('Repeated frozen condition')
    plans.add(condition)
    if (!same(prepared,rows[0].protocol.prepared)) issues.push('Different preparation')
    const observed=checklist(actual)
    if (!observed.ready || !same(prepared,actual)) issues.push('Observed preparation failed or changed')
    const labels=prepared.apps.map(x=>x.app)
    if (data.workload!==prepared.workload || data.seed!==seed || data.rounds!==rounds ||
        data.condition!==condition || !same(data.apps,labels)) issues.push('Data does not match protocol')
    // Validate unmodified run conditions and sequence before removing the suffix.
    const checked=report(data)
    issues.push(...checked.reasons)
    const session=index+1
    if (issues.length) reasons.push('Session '+session+' withheld')
    return { session, attempted:checked.attempted, preparationFailures:observed.failures.length,
      failedAttempts:checked.failures.map(f=>f.index+1), issues }
  })
  const status={independent,eligible:!reasons.length,reasons,count:rows.length,
    attempted:details.reduce((n,r)=>n+r.attempted,0),
    failed:details.reduce((n,r)=>n+r.failedAttempts.length,0),sessions:details}
  if (reasons.length) return {...status,summaries:null,comparisons:null,intervalNote:'Ineligible input'}

  const prepared=rows[0].protocol.prepared, condition=prepared.target.condition
  const analysis=sessions({independent,sessions:rows.map(({data},i)=>({
    id:String(i+1), data:{...data,condition,runs:data.runs.map(r=>({...r,condition}))}
  }))})
  if (!analysis.eligible) throw new Error('Normalized sessions failed validation')
  // Only release aggregate metrics and positional references, never manifests or raw runs.
  const position=name=>prepared.apps.findIndex(x=>x.app===name)+1
  return {...status,intervalNote:analysis.intervalNote,
    summaries:analysis.summaries.map(({app,...rest})=>({app:position(app),...rest})),
    comparisons:analysis.comparisons.map(({app,baseline,conflictsWithin,...rest})=>({
      baseline:position(baseline),app:position(app),conflictsWithin:conflictsWithin.map(Number),...rest
    }))}
}

if (process.argv[1] && import.meta.url===pathToFileURL(process.argv[1]).href) {
  try {
    if (process.argv.length!==3) throw new Error()
    const result=combine(readInput(process.argv[2]))
    console.log(JSON.stringify(result,null,2))
    if (!result.eligible) process.exitCode=2
  } catch {
    console.error('Cannot validate session bundle. Check the input against COMBINE.md.')
    process.exitCode=1
  }
}
