import {createHash} from 'node:crypto'
import {readFileSync} from 'node:fs'
import {pathToFileURL} from 'node:url'
import {reviewDraftJob} from './resident-evidence.mjs'
import {parseInput} from './report.mjs'

// Each group is one workflow attempt. Only include jobs with successful observations.
// The digest detects changes to these extracts. The source of record is the public log.
const groups=[
  {run:'51883538416',sha:'65c30d278929eb51a3b8ff484eb296d4e22da552',jobs:[
    ['savrion',160408297491,'60eca0bd8568d0c1156f857b0c7f06406d17db578ec80f32395641cbef9f118d']
  ]},
  {run:'51885502432',sha:'441e94f407055f9982ee56dc478fbb2391661252',jobs:[
    ['savrion',160414620496,'717be3562b2f61e5021fdf0e30f63a48d60cc78941aa02a0521d34ca4c4985f2'],
    ['t3',160414620214,'5acf6f91a96885b4159e33bea84274f9ae8e1262bede9d944f7631b8b1986ee7']
  ]}
]

export function replayDraft(index=0,read=url=>readFileSync(url,'utf8')){
  const {run,sha,jobs}=groups[index]
  const results=jobs.map(([product,id,digest])=>{
    const text=read(new URL('./draft-'+product+'-'+run+'.json',import.meta.url)).replaceAll('\r\n','\n')
    if(createHash('sha256').update(text).digest('hex')!==digest)throw Error('Changed draft snapshot')
    const r=parseInput(text)
    if(r.comparable!==false||r.run!==run||r.attempt!==1||r.headSha!==sha||
      r.job.databaseId!==id||r.job.product!==product)throw Error('Unexpected draft source')
    return {id,...reviewDraftJob(r.job)}
  })
  return {run,comparable:false,results}
}

if(process.argv[1]&&pathToFileURL(process.argv[1]).href===import.meta.url){
  console.log('Separate signed-out workflows on Windows Server 2025. No ranking.')
  for(const index of groups.keys()){
    const {run,results}=replayDraft(index)
    for(const result of results){
      console.log('\nRun '+run+' / job '+result.id+' / '+result.product+' '+result.version)
      console.log(result.scratchProject?'Scratch project, forced accessibility':'Local draft, default accessibility')
      for(const s of [...result.minutes,result.overall]){
        console.log(s.minute?'Minute '+s.minute:'Overall ',(s.medianPrivateWorkingSetBytes/1e6).toFixed(2)+' MB private resident',
          s.cpuPercentMachine.toFixed(4)+'% machine CPU')
      }
    }
  }
}
