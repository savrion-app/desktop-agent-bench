import { pathToFileURL } from 'node:url'
import { readInput } from './report.mjs'
import { plan } from './order.mjs'

const shared = ['build', 'platform', 'condition', 'data', 'provider', 'providerId']
function check(ok, message) {
  if (!ok) throw new TypeError(message)
}
function fields(row, keys, label) {
  check(row && typeof row === 'object' && !Array.isArray(row) &&
    Object.keys(row).length === keys.length && keys.every(k => Object.hasOwn(row,k)),
    label + ' needs exactly ' + keys.join(', '))
}
function identifier(value, path) {
  check(typeof value === 'string' && value.trim() === value && value.length &&
    !/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/u.test(value) &&
    !/^(?:latest|current|unknown|pending|unset|tbd|n\/a|\?)$/i.test(value),
    path + ' requires a fixed, nonempty identifier')
}
function settings(row, path) {
  for (const key of shared) identifier(row[key],path+'.'+key)
  check(['public','development'].includes(row.build),path+'.build must be public or development')
  check(['off','simulated','live'].includes(row.provider),path+'.provider must be off, simulated or live')
  check((row.provider === 'off') === (row.providerId === 'none'),path+'.providerId must be none exactly when off')
}

// Compare each actual setup to a target frozen before preparing any application.
export function checklist(data) {
  fields(data,['workload','target','apps'],'Manifest')
  const { workload, target, apps } = data
  identifier(workload,'workload')
  fields(target,shared,'target')
  settings(target,'target')
  check(Array.isArray(apps) && apps.length >= 2,'Prepare at least two apps')
  const reasons = [], failures = [], labels = []
  for (const [i,row] of apps.entries()) {
    const path = 'apps['+i+']'
    fields(row,['app','version',...shared,'verified','failures'],path)
    identifier(row.app,path+'.app')
    identifier(row.version,path+'.version')
    labels.push(row.app)
    settings(row,path)
    check(typeof row.verified === 'boolean',path+'.verified must be boolean')
    check(Array.isArray(row.failures),path+'.failures must be an array')
    for (const key of shared) if (row[key] !== target[key]) reasons.push({ app:row.app, field:key })
    if (!row.verified) reasons.push({app:row.app,field:'verified'})
    for (const failure of row.failures) {
      identifier(failure,path+'.failures entry')
      failures.push({app:row.app,failure})
    }
  }
  // Apply the schedule's exact NFC and case rules without generating study rounds.
  plan(1,'checklist',labels)
  const ready = !reasons.length && !failures.length
  return { ready, workload, target, apps, reasons, failures, labels:ready ? labels : null }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    check(process.argv.length === 3,'Usage: node checklist.mjs FILE.json (or - for stdin)')
    const result = checklist(readInput(process.argv[2]))
    // Keep each failed preparation in both views without printing the operator's notes.
    const apps = result.apps.map(row => ({...row, failures:row.failures.map(()=>'withheld')}))
    const failures = result.failures.map(({app}) => ({app, failure:'withheld'}))
    console.log(JSON.stringify({...result,apps,failures},null,2))
    if (!result.ready) process.exitCode = 2
  } catch (error) {
    if (error instanceof SyntaxError) console.error('Invalid JSON')
    else if (error instanceof TypeError && error.message.startsWith('Duplicate JSON field ')) console.error('Duplicate JSON field')
    else if (error instanceof TypeError && !error.code) console.error(error.message)
    else console.error('Could not read the checklist. Check the file and permissions.')
    process.exitCode = 1
  }
}
