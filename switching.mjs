import { pathToFileURL } from 'node:url'
import { fixture } from './fixtures.mjs'
import { readInput } from './report.mjs'

const check = ok => { if (!ok) throw new TypeError('Invalid switching input') }
function fields(row, names) {
  check(row !== null && typeof row === 'object' && !Array.isArray(row) &&
    Object.keys(row).length === names.length && names.every(k => Object.hasOwn(row,k)))
}

// The generator guarantees identical prefixes. Only the two target chats
// are needed here. Adapters load the complete history separately.
export function plan(size) {
  check(size === 5 || size === 5000)
  const targets = fixture(5).chats.slice(0,2).map(chat => ({
    id: chat.id, title: chat.title,
    user: chat.messages.at(-2).text, assistant: chat.messages.at(-1).text
  }))
  const drafts = ['', '']
  const writes = ['Check the blue tiles.', 'Measure the green tiles.', ' Add row A.', ' Add row B.', '', '', '']
  const steps = writes.map((append,i) => {
    const lane = i % 2, before = drafts[lane]
    drafts[lane] += append
    return { step:i+1, phase:i<2?'setup':i<4?'edit':'return',
      select:targets[lane].id, before, append, after:drafts[lane] }
  })
  return {version:1, size, targets, steps}
}

function frameIssues(frame, target, draft) {
  fields(frame,['selected','title','user','assistant','draft','focused','editable','sent'])
  for (const key of ['selected','title','user','assistant','draft']) check(typeof frame[key] === 'string')
  check(typeof frame.focused === 'boolean' && typeof frame.editable === 'boolean')
  check(Number.isSafeInteger(frame.sent) && frame.sent >= 0)
  const errors = []
  if (frame.selected !== target.id) errors.push('wrong-chat')
  if (frame.title !== target.title) errors.push('wrong-title')
  if (frame.user !== target.user || frame.assistant !== target.assistant) errors.push('wrong-history')
  if (frame.draft !== draft) errors.push('wrong-draft')
  if (!frame.focused) errors.push('no-focus')
  if (!frame.editable) errors.push('not-editable')
  if (frame.sent) errors.push('sent-message')
  return errors
}

// Two consecutive, independently sampled settled frames for each checkpoint.
function inspect(frames, target, draft, step, checkpoint) {
  check(Array.isArray(frames) && frames.length === 2)
  const failures = []
  for (let i=0;i<2;i++) {
    const reasons = frameIssues(frames[i],target,draft)
    if (reasons.length) failures.push({step,checkpoint,frame:i+1,reasons})
  }
  return failures
}

export function verify(trace) {
  fields(trace,['version','size','loaded','observations'])
  check(trace.version === 1 && Number.isSafeInteger(trace.loaded) && trace.loaded >= 0)
  const {size,targets,steps} = plan(trace.size)
  check(Array.isArray(trace.observations) && trace.observations.length === steps.length)
  const failures = []
  if (trace.loaded !== size) failures.push({step:0,reasons:['wrong-history-size']})
  for (const [i,step] of steps.entries()) {
    const row = trace.observations[i]
    fields(row,['step','before','after'])
    check(row.step === step.step)
    const target = targets[i%2]
    failures.push(...inspect(row.before,target,step.before,row.step,'before'))
    if (step.append) failures.push(...inspect(row.after,target,step.after,row.step,'after'))
    else check(row.after === null)
  }
  return {version:1,size,ok:failures.length===0,failures}
}

// Adapter owns isolation, readiness detection, capture and teardown. It should
// send keystrokes to the focused control, with no corrective focus or submission.
export async function run(size,adapter) {
  const {targets,steps} = plan(size)
  const loaded = await adapter.loaded()
  if (loaded !== size) return {version:1,size,ok:false,failures:[{step:0,reasons:['wrong-history-size']}]}
  const observations = []
  for (const [i,step] of steps.entries()) {
    await adapter.select(step.select)
    const row = {step:step.step,before:null,after:null}
    for (const checkpoint of step.append ? ['before','after'] : ['before']) {
      if (checkpoint === 'after') await adapter.type(step.append)
      const read = async () => structuredClone(await adapter.nextFrame())
      row[checkpoint] = [await read(),await read()]
      const failures = inspect(row[checkpoint],targets[i%2],step[checkpoint],step.step,checkpoint)
      if (failures.length) return {version:1,size,ok:false,failures}
    }
    observations.push(row)
  }
  return verify({version:1,size,loaded,observations})
}

export function cli(args,read,out,err) {
  try {
    if (args.length===2 && args[0]==='plan' && ['5','5000'].includes(args[1])) {
      out(JSON.stringify(plan(Number(args[1])),null,2)+'\n')
      return 0
    }
    if (args.length===1 && args[0]==='check') {
      const result = verify(read())
      out(JSON.stringify(result)+'\n')
      return result.ok ? 0 : 1
    }
  } catch {
    err('Invalid switching trace. Check the schema in SWITCHING.md.\n')
    return 2
  }
  err('Usage: node switching.mjs plan <5|5000> or node switching.mjs check < trace.json\n')
  return 2
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  process.exitCode = cli(process.argv.slice(2),()=>readInput('-'),s=>process.stdout.write(s),s=>process.stderr.write(s))
}
