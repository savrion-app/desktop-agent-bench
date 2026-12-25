// Public metadata only. No account login, download or execution of the installers.
import { pathToFileURL } from 'node:url'
export const releases = [
  ['savrion-app/savrion','v0.2.0','Savrion-0.2.0-setup.exe'],
  ['pingdotgg/t3code','v0.1.17','T3-Code-0.1.17-x64.exe'],
  ['stablyai/orca','v1.4.323','orca-windows-setup.exe']
]
export function select([repo,tag,asset],data) {
  if(data.tag_name!==tag || data.draft || data.prerelease || !Array.isArray(data.assets))
    throw Error('Not the expected stable release: '+repo)
  const matches=data.assets.filter(a=>a.name===asset)
  if(matches.length!==1 || matches[0].state!=='uploaded'|| !Number.isSafeInteger(matches[0].size)||matches[0].size<=0)
    throw Error('Expected exactly one uploaded installer: '+asset)
  return {repo,tag,asset,bytes:matches[0].size,release:'https://github.com/'+repo+'/releases/tag/'+tag}
}
export async function collect(get=fetch) {
  return Promise.all(releases.map(async spec=>{
    const [repo,tag]=spec
    const response=await get('https://api.github.com/repos/'+repo+'/releases/tags/'+tag,
      {redirect:'error',signal:AbortSignal.timeout(20000),headers:{Accept:'application/vnd.github+json','User-Agent':'desktop-benchmark'}})
    if(!response.ok)throw Error(repo+' HTTP '+response.status)
    return select(spec,await response.json())
  }))
}
if(process.argv[1] && pathToFileURL(process.argv[1]).href===import.meta.url){
  try{const rows=await collect(); console.log(JSON.stringify({checkedAt:new Date(),metric:'Windows x64 installer bytes',rows},null,2))}
  catch(e){console.error(e.message,e.cause?.code??'');process.exitCode=1}
}
