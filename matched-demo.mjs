import { createHash } from 'node:crypto'
import { pathToFileURL } from 'node:url'
import { history } from './matched.mjs'
import { run,verify } from './matched-check.mjs'

// Logical frames and simulated input only. Read back the generated inventory
// independently of the verifier. No external trace is accepted here.
function fake(size,late) {
  const data=history(size)
  const chats=new Map(data.chats.map(c=>[c.id,c]))
  const readback={version:data.version,chats:[...chats.values()]}
  const digest=createHash('sha256').update(JSON.stringify(readback)+'\n').digest('hex')
  const ids=[...chats.values()].sort((a,b)=>Date.parse(b.messages.at(-1).at)-Date.parse(a.messages.at(-1).at)).map(c=>c.id)
  const inventory={version:data.version,historySha256:digest,loaded:chats.size,
    loadedMessages:readback.chats.reduce((n,c)=>n+c.messages.length,0),neutralStart:true,
    ranks:['chat-0001','chat-0002'].map(id=>ids.indexOf(id)+1)}
  const drafts=new Map(),observations=[]
  let selected, draft='', pending, row, edits=0,frames=0
  const adapter={
    inventory:()=>structuredClone(inventory),
    rank:id=>ids.indexOf(id)+1,
    select(id) {
      if (selected) drafts.set(selected.id,draft)
      if (observations.length===2) pending={id:selected.id,draft}
      selected=chats.get(id)
      draft=drafts.get(id)??''
      row={step:observations.length+1,rank:ids.indexOf(id)+1,before:[],after:null}
      observations.push(row)
    },
    type(text) {
      if (row.before.length!==2 || row.after || /[\r\n]/.test(text)) throw Error('Unexpected edit')
      draft+=text
      edits++
      row.after=[]
    },
    nextFrame() {
      if (pending && row.before.length===1) {
        if (late || selected.id===pending.id) draft=pending.draft
        pending=undefined
      }
      const sample={selected:selected.id,title:selected.title,
        user:selected.messages.at(-2).text,assistant:selected.messages.at(-1).text,
        draft,focused:true,editable:true,sent:0}
      const checkpoint=row.after??row.before
      checkpoint.push(sample)
      frames++
      return sample
    }
  }
  return {adapter,trace:()=>({...inventory,size,observations}),counts:()=>({selections:observations.length,edits,frames})}
}

export async function syntheticTrace(size) {
  const trial=fake(size,false)
  const result=await run(size,trial.adapter)
  const trace=trial.trace()
  if (!result.ok || !verify(trace).ok) throw Error('Synthetic trace failed')
  return trace
}

export async function demonstrate() {
  const cases=[]
  for (const size of [5,5000]) for (const late of [false,true]) {
    const trial=fake(size,late)
    const result=await run(size,trial.adapter)
    const counts=trial.counts()
    const f=result.failures[0]
    const expectedBehavior=late
      ? !result.ok && result.failures.length===1 && f.step===3 && f.checkpoint==='before' &&
        f.frame===2 && f.reasons.join(',')==='wrong-draft' && counts.edits===2
      : result.ok && verify(trial.trace()).ok && counts.frames===22
    cases.push({mode:late?'late-overwrite':'guarded',...result,...counts,expectedBehavior})
  }
  return {kind:'matched-synthetic-self-test',productMeasured:false,cases}
}
if (process.argv[1] && import.meta.url===pathToFileURL(process.argv[1]).href) {
  const args=process.argv.slice(2)
  if (!args.length) {
    const result=await demonstrate()
    process.stdout.write(JSON.stringify(result,null,2)+'\n')
    if (result.cases.some(c=>!c.expectedBehavior)) process.exitCode=1
  } else if (args.length===2 && args[0]==='--raw-synthetic' && ['5','5000'].includes(args[1])) {
    process.stdout.write(JSON.stringify(await syntheticTrace(Number(args[1])))+'\n')
  } else {
    process.stderr.write('Usage: node matched-demo.mjs [--raw-synthetic <5|5000>]\n')
    process.exitCode=2
  }
}
