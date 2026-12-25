import {test} from 'node:test'
import assert from 'node:assert/strict'
import {EventEmitter} from 'node:events'
import {smoke} from './linux-smoke.mjs'
import {observe} from './linux.mjs'

// Everything including elapsed time, events, process IDs and reads is synthetic.
function fixture({mode='',mutate=()=>{}}={}) {
  const members=[],reads=[],kills=[]
  let ms=0, captured
  function start() {
    if (mode==='partial' && members.length===1) throw Error('/PRIVATE')
    const child=new EventEmitter()
    Object.assign(child,{pid:201+members.length,connected:true,exitCode:null,signalCode:null})
    members.push(child)
    function close(code,signal=null) {
      child.connected=false
      child.exitCode=code
      child.signalCode=signal
      child.emit('close',code,signal)
    }
    // Parent-side disconnect can lose close accounting even when a worker exits.
    child.disconnect=()=>{ child.connected=false; child.exitCode=0; child.localClose=true }
    child.send=message=>{
      assert.equal(message,'stop')
      child.stopRequested=true
      child.connected=false
      if (mode==='hung' && child.pid===202) return
      if (mode==='lost') return
      queueMicrotask(()=>close(mode==='unclean'?1:0))
    }
    child.kill=signal=>{
      kills.push([child.pid,signal])
      if (mode!=='lost') close(null,signal)
    }
    queueMicrotask(()=>{
      if (mode==='error') child.emit('error',Error('/PRIVATE'))
      else if (mode!=='timeout') child.emit('message',mode==='bad'?'PRIVATE':'ready')
    })
    return child
  }
  const io={
    list:path=>[path.split('/')[2]],
    read(path) {
      reads.push(path)
      const pid=Number(path.split('/')[2])
      if (path.endsWith('/stat')) {
        const born=mode==='reuse' && ms>0 && pid===201?999:pid
        const parent=pid===200?1:mode==='foreign'?555:200
        return [pid,'(PRIVATE) another)','S',parent,...Array(17).fill(0),born].join(' ')
      }
      if (path.endsWith('/children')) {
        if (pid!==200) return ''
        if (mode==='missing') return '201'
        return mode==='extra'?'201 202 203':'201 202'
      }
      if (path.endsWith('/smaps_rollup')) {
        if (mode==='denied' && pid===201) throw Object.assign(Error('/PRIVATE'),{code:'EACCES'})
        return 'Pss: 512 kB\nPrivate_Clean: 128 kB\nPrivate_Dirty: 128 kB\n'
      }
      throw Error('unexpected path')
    }
  }
  const deps={
    root:200,platform:'linux',io,start,
    async limit(promise,deadline) {
      if (members.some(m=>m.localClose)) throw Error('local disconnect')
      if ((mode==='timeout' && deadline===5000) || (mode==='hung' && !kills.length) && deadline===2000 ||
          mode==='lost' && deadline===2000) throw Error('PRIVATE')
      return promise
    },
    async sample(args,opts) {
      if (mode==='throw') throw Error('/PRIVATE')
      captured=await observe(args,{...opts,now:()=>ms,sleep:async delay=>{ms+=delay}})
      if (mode==='early') { members[0].connected=false; members[0].emit('close',0,null) }
      mutate(captured)
      return captured
    }
  }
  return {members,reads,kills,report:()=>captured,
    run:(args=['--run-disposable'],platform='linux')=>smoke(args,{...deps,platform})}
}
test('real sampler over three fake processes verifies totals, identity and confirmed shutdown',async()=>{
  const f=fixture()
  const result=await f.run()
  assert.deepEqual(result,{schema:'linux-memory-smoke-v1',synthetic:true,productMeasured:false,
    passed:true,issue:null,verifiedSamples:3,verifiedProcessCount:3,started:2,closed:2,cleanTeardown:true})
  assert.deepEqual(f.report().samples.map(s=>[s.processCount,s.treePssKiB,s.treePrivateResidentKiB]),
    Array(3).fill([3,1536,768]))
  assert.equal(f.reads.filter(p=>p.endsWith('/smaps_rollup')).length,9)
  assert.deepEqual(f.kills,[])
  assert.ok(f.members.every(child=>child.stopRequested))
})
test('no invocation without explicit opt-in, no PID or custom program arguments',async()=>{
  const f=fixture()
  for (const args of [[],['1234'],['--run-disposable','PRIVATE']]) assert.equal((await f.run(args)).issue,'preflight')
  assert.equal((await f.run(undefined,'win32')).issue,'preflight')
  assert.deepEqual([f.members,f.reads],[[],[]])
})
for (const [mode,issue] of Object.entries({
  partial:'launch',bad:'launch',timeout:'launch',error:'launch',foreign:'identity',
  throw:'observe',extra:'sample-check',missing:'sample-check',denied:'sample-check',
  reuse:'sample-check',early:'sample-check',unclean:'teardown',hung:'teardown',lost:'teardown'
})) test(mode+' fails closed and teardown targets only retained children',async()=>{
  const f=fixture({mode})
  const result=await f.run()
  assert.equal(result.passed,false)
  assert.equal(result.issue,issue)
  assert.equal(result.started,mode==='partial'?1:2)
  assert.equal(result.closed,mode==='lost'?0:result.started)
  assert.equal(result.cleanTeardown,!['error','unclean','hung','lost'].includes(mode))
  assert.doesNotMatch(JSON.stringify(result),/PRIVATE|\/proc|201|202/)
  assert.equal(f.reads.some(path=>path.startsWith('/proc/203/')),false)
  assert.deepEqual(f.kills,mode==='hung'?[[202,'SIGKILL']]:mode==='lost'?[[201,'SIGKILL'],[202,'SIGKILL']]:[])
})
test('a count alone cannot establish identities, positive rollups or correct sums',async()=>{
  for(const mutate of [
    s=>{s.processes[2].pid=203},s=>{s.processes[2].pid=201},s=>{s.processes[2].startTicks++},
    s=>{s.processes[1].parent=202},s=>{s.treePssKiB++},s=>{s.treePrivateResidentKiB--},
    s=>{s.processes[1].pssKiB=0;s.treePssKiB-=512},s=>{s.processes[2].privateResidentKiB=null}
  ]) {
    const f=fixture({mutate:r=>mutate(r.samples[1])})
    const result=await f.run()
    assert.equal(result.issue,'sample-check')
    assert.equal(result.cleanTeardown,true)
  }
})
