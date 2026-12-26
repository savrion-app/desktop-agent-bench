import test from 'node:test'
import assert from 'node:assert/strict'
import {preflight,checkBaseline} from './mac-preflight.mjs'

test('block valid-looking binaries from another build',()=>{
  const sample=preflight(fixture().io)
  assert.deepEqual(checkBaseline(sample),{status:'blocked',step:'release-digest'})
  const known={...sample,executableSha256:'d1f6ed49cadd63dd9805ee93e05ac9fe15188a71f10fdba2dce67a2decd7eda0'}
  assert.equal(checkBaseline(known).status,'metadata-only')
  assert.equal(checkBaseline({...known,status:'blocked'}).status,'blocked')
})

function fixture() {
  const reads=[]
  const bytes=Buffer.alloc(32)
  bytes.writeUInt32LE(0xfeedfacf)
  bytes.writeUInt32LE(0x0100000c,4)
  bytes.writeUInt32LE(2,12)
  const info={
    CFBundleExecutable:'savrion',CFBundleIdentifier:'dev.savrion.desktop',CFBundleName:'Savrion',
    CFBundleShortVersionString:'0.2.0',CFBundleVersion:'0.2.0',CFBundlePackageType:'APPL'
  }
  const io={
    platform:'darwin',arch:'arm64',uid:()=>502,euid:()=>502,username:()=>'ademark',
    directory:path=>{reads.push(path);return true},
    file:(path,exe)=>{reads.push(path);return exe?bytes:Buffer.from('fixture')},
    plist:()=>info
  }
  return {io,info,bytes,reads}
}
test('only fixed bundle files read, main executable hashed independently',()=>{
  const {io,reads}=fixture()
  assert.deepEqual(preflight(io),{
    status:'metadata-only',dedicatedAccountNameMatches:true,appName:'Savrion',
    bundleId:'dev.savrion.desktop',version:'0.2.0',executable:'savrion',architecture:'arm64',
    executableSha256:'79e4214b770ec982f202b553b1f70eaa9f1888135d7d4a341d378153fe193e6d'
  })
  assert.deepEqual(reads,['/Applications','/Applications/Savrion.app','/Applications/Savrion.app/Contents',
    '/Applications/Savrion.app/Contents/MacOS','/Applications/Savrion.app/Contents/Info.plist',
    '/Applications/Savrion.app/Contents/MacOS/savrion'])
})
for(const [name,override] of Object.entries({
  windows:{platform:'win32'},rosetta:{arch:'x64'},other:{username:()=>'fictional-person'},
  elevated:{uid:()=>0,euid:()=>0},differentEffectiveUser:{euid:()=>1000},
  lookupFailure:{username:()=>{throw Error('fictional-person')}}
})) test('stop before bundle access for '+name,()=>{
  const {io,reads}=fixture()
  const result=preflight({...io,...override})
  assert.equal(result.status,'blocked')
  assert.doesNotMatch(JSON.stringify(result),/fictional-person/)
  assert.deepEqual(reads,[])
})
for(const field of Object.keys(fixture().info)) test('mismatched '+field+' blocks executable access',()=>{
  const {io,info,reads}=fixture()
  info[field]='../../fictional-person'
  assert.deepEqual(preflight(io),{status:'blocked',step:field})
  assert.equal(reads.at(-1),'/Applications/Savrion.app/Contents/Info.plist')
})
for(const [name,offset,value] of [
  ['fat binary',0,0xbebafeca],['x86_64',4,0x01000007],['dynamic library',12,6]
]) test('reject '+name,()=>{
  const {io,bytes}=fixture()
  bytes.writeUInt32LE(value,offset)
  assert.deepEqual(preflight(io),{status:'blocked',step:'thin-arm64-mach-o'})
})
for(const [name,override,step] of [
  ['redirected directory',{directory:()=>false},'bundle-directories'],
  ['missing plist',{file:()=>null},'bundle-metadata'],
  ['invalid plist',{plist:()=>{throw Error('fictional-person')}},'bundle-metadata'],
  ['missing or non-executable file',{file:(_,exe)=>exe?null:Buffer.alloc(1)},'main-executable'],
  ['truncated binary',{file:()=>Buffer.alloc(15)},'thin-arm64-mach-o']
]) test('reject '+name,()=>{
  assert.deepEqual(preflight({...fixture().io,...override}),{status:'blocked',step})
})
