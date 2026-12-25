import {readFileSync} from 'node:fs'
import {pathToFileURL} from 'node:url'
import {evaluate} from './input-gate.mjs'

// Validate syntax first, then inspect object keys before trusting JSON.parse's
// last-value handling. Reject lossy numeric spellings such as 1e-500.
export function parseTrace(bytes) {
  const text=new TextDecoder('utf-8',{fatal:true}).decode(bytes)
  const data=JSON.parse(text)
  const stack=[]
  for(const [token] of text.matchAll(/"(?:[^"\\]|\\.)*"\s*:?|[{}]|-?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?/g)) {
    if(token==='{') stack.push(new Set())
    else if(token==='}') stack.pop()
    else if(token.endsWith(':')) {
      const key=JSON.parse(token.slice(0,-1)),keys=stack.at(-1)
      if(keys.has(key))throw Error('Duplicate field')
      keys.add(key)
    } else if(token[0]!=='"' && (!/^\d+$/.test(token)||!Number.isSafeInteger(Number(token)))) {
      throw Error('Expected nonnegative safe integer')
    }
  }
  return data
}

if(process.argv[1] && import.meta.url===pathToFileURL(process.argv[1]).href){
  try{
    if(process.argv.length!==3)throw Error()
    const result=evaluate(parseTrace(readFileSync(process.argv[2]==='-'?0:process.argv[2])))
    console.log(JSON.stringify({syntheticOnly:true,...result}))
    if(!result.accepted)process.exitCode=2
  }catch{
    console.error('Cannot read synthetic trace. Use node input-gate-cli.mjs FILE.json or - for UTF-8 stdin.')
    process.exitCode=1
  }
}
