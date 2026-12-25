// Preserve CLI bytes across shells. No shell dispatch or overwriting.
import {spawnSync} from 'node:child_process'
import {writeFileSync} from 'node:fs'
import {pathToFileURL,fileURLToPath} from 'node:url'

const allowed=['record','order','fixtures','summary','report','size-chart','share','deltas','study','delays','snapshot']
export function save(file,cmd,args){
  if(cmd==='study'&&args[0]==='begin')throw Error('Start journal directly')
  if(!allowed.includes(cmd) || (cmd==='record' && args[1]!=='export'))throw Error('Unsupported operation')
  const script=fileURLToPath(new URL('./'+cmd+'.mjs',import.meta.url))
  const result=spawnSync(process.execPath,[script,...args],{
    stdio:['ignore','pipe','pipe'],windowsHide:true,maxBuffer:64*1024*1024
  })
  const withheld=result.status===2&&['summary','report'].includes(cmd)
  if(result.error||(!withheld&&result.status!==0)||!result.stdout.length)throw Error('No valid output')
  writeFileSync(file,result.stdout,{flag:'wx',flush:true,mode:0o600})
  return result.status
}

if(process.argv[1]&&pathToFileURL(process.argv[1]).href===import.meta.url){
  try{
    const [file,cmd,...args]=process.argv.slice(2)
    process.exitCode=save(file,cmd,args)
    if(process.exitCode===2)console.error('Saved. Ranking withheld.')
  }catch{
    console.error('Save failed. Use a new filename and a supported command with valid arguments.')
    process.exitCode=1
  }
}
