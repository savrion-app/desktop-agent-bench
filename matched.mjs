// Standalone synthetic control. No file, environment, clock or network inputs.
import { createHash } from 'node:crypto'
import { pathToFileURL } from 'node:url'

const version = 'matched-history-v1'
const label = i => String(i).padStart(4,'0')
const id = i => 'chat-' + label(i)
const start = Date.UTC(2025,0,1,20)
const bytes = s => Buffer.byteLength(s,'utf8')
function validate(n) {
  if (n !== 5 && n !== 100 && n !== 5000) throw new RangeError('Choose 5, 100 or 5000 chats.')
}

function chat(index) {
  const key = id(index)
  const messages = Array.from({length:8},(_,j)=>{
    const turn = Math.floor(j/2)+1
    const prompt = j%2===0
    return {
      id:key+'-message-'+(j+1),
      role:prompt?'user':'assistant',
      at:new Date(start-(index-1)*10000+j*1000).toISOString(),
      text:prompt
        ? `Check sample ${turn} in batch ${label(index)}. How many tiles fit across the test grid?`
        : `The test grid fits ${label(index+turn)} tiles across. Each tile is ${turn} units wide.`,
    }
  })
  return {id:key,title:'Grid study '+label(index),messages}
}

export function history(n) {
  validate(n)
  return {version,chats:Array.from({length:n},(_,i)=>chat(i+1))}
}

// Keep the ancillary samples available separately. They do not enter history().
export function fixture(n) {
  const base = history(n)
  const text = Array.from({length:500},(_,i)=>
    `export function scale${i+1}(value) {\n  const factor = ${i+1}\n  return value * factor\n}\n`
  ).join('')
  const streams = Array.from({length:500},(_,i)=>{
    const lane=i%5+1, seq=Math.floor(i/5)+1
    return {
      chatId:id(lane),seq,atMs:(seq-1)*20,
      delta:`Grid ${lane}, row ${seq} has ${lane+seq-1} tiles.\n`,done:seq===100,
    }
  })
  return {...base,code:{language:'javascript',text},streams}
}

export function plan(size) {
  if (size!==5 && size!==5000) throw new RangeError('Choose 5 or 5000 for switching.')
  const targets = [chat(1),chat(2)].map(c=>({
    id:c.id,title:c.title,user:c.messages.at(-2).text,assistant:c.messages.at(-1).text
  }))
  const drafts=['','']
  const steps=['Check the blue tiles.','Measure the green tiles.',' Add row A.',' Add row B.','','',''].map((append,i)=>{
    const lane=i%2, before=drafts[lane]
    drafts[lane]+=append
    return {step:i+1,phase:i<2?'setup':i<4?'edit':'return',select:targets[lane].id,before,append,after:drafts[lane]}
  })
  return {version,size,targets,steps}
}

export function summary(size) {
  const data=history(size)
  let messages=0, messageBytes=0, chatBytes=0
  const widths=new Set(), days=new Set()
  for (const c of data.chats) {
    const width=bytes(JSON.stringify(c))
    widths.add(width)
    chatBytes+=width
    for (const m of c.messages) {
      messages++
      messageBytes+=bytes(m.text)
      days.add(m.at.slice(0,10))
    }
  }
  const newest=data.chats.slice().sort((a,b)=>Date.parse(b.messages.at(-1).at)-Date.parse(a.messages.at(-1).at))
  const raw=JSON.stringify(data)+'\n'
  return {
    version,synthetic:true,productMeasured:false,chats:data.chats.length,messages,
    chatBytes,messageBytes,distinctChatWidths:widths.size,utcDays:days.size,
    firstTwoRanks:data.chats.slice(0,2).map(c=>newest.indexOf(c)+1),
    historyFileBytes:bytes(raw),historySha256:createHash('sha256').update(raw).digest('hex')
  }
}

export function cli(args,out,err) {
  const [count,flag,kind]=args
  const size=Number(count)
  const raw=args.length===3 && flag==='--raw-synthetic' && ['history','full','plan'].includes(kind)
  if (!['5','100','5000'].includes(count) || (args.length!==1 && !raw) || (kind==='plan' && size===100)) {
    err('Usage: node matched.mjs <5|100|5000> [--raw-synthetic <history|full|plan>]\nSwitching plans support 5 and 5000.\n')
    return 2
  }
  const result=!raw?summary(size):kind==='history'?history(size):kind==='full'?fixture(size):plan(size)
  out(JSON.stringify(result)+'\n')
  return 0
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  process.exitCode=cli(process.argv.slice(2),s=>process.stdout.write(s),s=>process.stderr.write(s))
}
