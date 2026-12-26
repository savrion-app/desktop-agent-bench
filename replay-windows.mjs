import {createHash} from 'node:crypto'
import {readFileSync} from 'node:fs'
import {pathToFileURL} from 'node:url'

// Only replay these two reviewed snapshots. A digest checks accidental edits,
// it cannot authenticate the runner. Compare the job IDs with the original logs.
export function tables(text=readFileSync(new URL('./window-pilots.json',import.meta.url),'utf8')){
  const normalized=text.replaceAll('\r\n','\n')
  if(createHash('sha256').update(normalized).digest('hex')!=='4fd599b07996d95ff901ea90b3d3d48ddac62d3258cccaa37b3098d28c9f317b')
    throw Error('Window records differ from the reviewed runs')
  const runs=JSON.parse(normalized)
  const timing=['| App | A · first | A · confirmed | B · first | B · confirmed | Uninterrupted through follow-up |',
    '|---|---:|---:|---:|---:|---|']
  const memory=['| App | A · 10 s | A · 60 s | B · 10 s | B · 60 s |','|---|---:|---:|---:|---:|']
  for(const [key,name] of [['savrion','Savrion'],['t3','T3 Code'],['orca','Orca']]){
    const records=runs.map(run=>run.scans.find(s=>s.record.product===key).record)
    const label=name+' '+records[0].version
    const windows=records.map(r=>r.first)
    const times=windows.flatMap(w=>[w.FirstObservedMs,w.ConfirmedMs]).map(ms=>ms.toFixed(1))
    const continuous=windows.map(w=>w.InitialContinuousAtFollowUp?'Yes':'No').join(' / ')
    timing.push('| '+[label,...times,continuous].join(' | ')+' |')
    const readings=records.flatMap(r=>r.readings).map(r=>(r.PrivateResidentBytes/1e6).toFixed(2)+' / '+r.ActiveProcesses)
    memory.push('| '+[label,...readings].join(' | ')+' |')
  }
  return [timing.join('\n'),memory.join('\n')]
}
if(process.argv[1] && pathToFileURL(process.argv[1]).href===import.meta.url){
  console.log('Separate fresh machines. No first paint or input readiness measurement. Do not rank.')
  const [timing,memory]=tables()
  console.log('First eligible window and confirmation in ms. Follow-up columns show A / B.\n'+timing)
  console.log('\nAfter a window close request, private MB / processes\n'+memory)
}
