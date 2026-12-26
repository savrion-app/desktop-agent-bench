// Read-only Savrion 0.2.0 metadata. No launch, path overrides, profile writes or home discovery.
import {execFileSync} from 'node:child_process'
import {createHash} from 'node:crypto'
import {closeSync,constants,fstatSync,lstatSync,openSync,readFileSync} from 'node:fs'
import {pathToFileURL} from 'node:url'

const app='/Applications/Savrion.app'
const contents=app+'/Contents'
const binaryDir=contents+'/MacOS'
const expected={
  CFBundleName:'Savrion',CFBundleIdentifier:'dev.savrion.desktop',CFBundleExecutable:'savrion',
  CFBundleShortVersionString:'0.2.0',CFBundleVersion:'0.2.0',CFBundlePackageType:'APPL'
}
function utility(path,args,input) {
  return execFileSync(path,args,{cwd:'/',input,encoding:'utf8',stdio:['pipe','pipe','pipe'],
    env:{PATH:'/usr/bin:/bin',LC_ALL:'C'},windowsHide:true}).trim()
}
const mac={
  platform:process.platform,arch:process.arch,
  uid:()=>process.getuid(),euid:()=>process.geteuid(),
  username:()=>utility('/usr/bin/id',['-un']),
  directory:path=>lstatSync(path).isDirectory(),
  file(path,executable) {
    if(!lstatSync(path).isFile()) return null
    const fd=openSync(path,constants.O_RDONLY|constants.O_NOFOLLOW|constants.O_NONBLOCK)
    try {
      const st=fstatSync(fd)
      if(!st.isFile() || (executable && !(st.mode&0o111))) return null
      return readFileSync(fd)
    } finally { closeSync(fd) }
  },
  plist:bytes=>JSON.parse(utility('/usr/bin/plutil',['-convert','json','-o','-','-'],bytes))
}
export function preflight(io=mac) {
  let step='macos-arm64'
  const fail=()=>({status:'blocked',step})
  try {
    if(io.platform!=='darwin'||io.arch!=='arm64') return fail()
    step='dedicated-account'
    if(io.uid()===0||io.uid()!==io.euid()||io.username()!=='ademark') return fail()
    step='bundle-directories'
    if(!['/Applications',app,contents,binaryDir].every(path=>io.directory(path))) return fail()
    step='bundle-metadata'
    const data=io.file(contents+'/Info.plist',false)
    if(!data) return fail()
    const plist=io.plist(data)
    for(const [name,value] of Object.entries(expected)) {
      step=name
      if(plist[name]!==value) return fail()
    }
    step='main-executable'
    // A plist value is never used to construct the file path.
    const bytes=io.file(binaryDir+'/savrion',true)
    if(!bytes) return fail()
    step='thin-arm64-mach-o'
    // MH_MAGIC_64, CPU_TYPE_ARM64 and MH_EXECUTE. Reject universal or unknown formats.
    if(bytes.length<32||bytes.readUInt32LE(0)!==0xfeedfacf||
       bytes.readUInt32LE(4)!==0x0100000c||bytes.readUInt32LE(12)!==2) return fail()
    return {
      status:'metadata-only',dedicatedAccountNameMatches:true,
      appName:plist.CFBundleName,bundleId:plist.CFBundleIdentifier,
      version:plist.CFBundleShortVersionString,executable:plist.CFBundleExecutable,
      architecture:'arm64',executableSha256:createHash('sha256').update(bytes).digest('hex')
    }
  } catch { return fail() }
}
export function checkBaseline(result){
  if(result.status!=='metadata-only')return result
  if(result.executableSha256!=='d1f6ed49cadd63dd9805ee93e05ac9fe15188a71f10fdba2dce67a2decd7eda0'){
    return {status:'blocked',step:'release-digest'}
  }
  return result
}
if(process.argv[1] && import.meta.url===pathToFileURL(process.argv[1]).href) {
  const result=process.argv.length===2?checkBaseline(preflight()):{status:'blocked',step:'unexpected-arguments'}
  console.log(JSON.stringify(result,null,2))
  process.exitCode=result.status==='metadata-only'?0:1
}
