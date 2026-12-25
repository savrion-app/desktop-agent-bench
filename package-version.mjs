// Read only the packed manifest. No extraction, package imports or path traversal.
// Format reference https://github.com/electron/asar/blob/main/src/disk.ts
import {openSync, fstatSync, readSync, closeSync} from 'node:fs'
import {pathToFileURL} from 'node:url'
import {parseInput} from './report.mjs'
const requireValid=ok=>{if(!ok) throw new Error('Unverified package')}
export function checkOrca(read,length) {
  function range(at,n){
    requireValid(Number.isSafeInteger(at) && at>=0 && at<=length-n)
    const b=read(at,n)
    requireValid(b.length===n)
    return b
  }
  const parse=(at,n)=>parseInput(new TextDecoder('utf-8',{fatal:true}).decode(range(at,n)))
  const b=range(0,16)
  const size=b.readUInt32LE(4), n=b.readUInt32LE(12)
  requireValid(b.readUInt32LE(0)===4 && size<=32*1024*1024 && size===8+4*Math.ceil(n/4) &&
    b.readUInt32LE(8)===size-4)
  const file=parse(16,n).files['package.json']
  requireValid(file && !('link' in file) && !('files' in file) && !('unpacked' in file) &&
    typeof file.offset==='string' && /^\d{1,15}$/.test(file.offset) &&
    Number.isSafeInteger(file.size) && file.size>0 && file.size<=1048576)
  const pkg=parse(8+size+Number(file.offset),file.size)
  requireValid(pkg.name==='orca' && pkg.version==='1.4.323')
  return true
}
if(process.argv[1] && pathToFileURL(process.argv[1]).href===import.meta.url){
  try{
    const fd=openSync(process.argv[2],'r')
    try{
      checkOrca((at,n)=>{
        const b=Buffer.alloc(n)
        requireValid(readSync(fd,b,0,n,at)===n)
        return b
      },fstatSync(fd).size)
    }finally{closeSync(fd)}
    console.log('Verified packaged orca 1.4.323')
  }catch{console.error('Packaged identity unverified');process.exitCode=1}
}
