import {test} from 'node:test'
import assert from 'node:assert/strict'
import {setImmediate as flush} from 'node:timers/promises'
import {responder} from './acp-responder.mjs'
import {fixture} from './fixtures.mjs'
import {collectFive} from './linux-five.mjs'

async function simulate(mode='ok') {
  const pids=[701,702,703,704,705],root=700
  let ms=0,streaming=false
  const queue=new Map(),reads=[]
  const schedule=(fn,delay)=>{ const token={};queue.set(token,{fn,at:ms+delay});return token }
  const clock={now:()=>ms,sleep:delay=>new Promise(resolve=>schedule(resolve,delay))}
  const io={
    list:path=>[path.split('/')[2]],
    read(path) {
      reads.push(path)
      const pid=Number(path.split('/')[2])
      if (path.endsWith('/stat')) {
        const born=mode==='reuse' && streaming && pid===704?911:pid
        const parent=pid===root?1:mode==='wrong-parent' && pid===703?2:root
        return [pid,'(PRIVATE topic)','S',parent,...Array(17).fill(0),born].join(' ')
      }
      if (path.endsWith('/children')) {
        if(pid!==root) return ''
        if(mode==='outsider') return pids.join(' ')+' 706'
        if(mode==='lost' && ms>=300) return pids.slice(0,4).join(' ')
        return pids.join(' ')
      }
      if(path.endsWith('/smaps_rollup')) {
        if(mode==='denied' && streaming && pid===704) throw Error('PRIVATE')
        if(mode==='slow-scan' && !streaming && pid===root) ms+=300
        const amount=mode==='zero' && pid===702 ? 0 : pid===root?8192:streaming?2048:1024
        return 'Pss: '+amount+' kB\nPrivate_Clean: 128 kB\nPrivate_Dirty: 384 kB\n'
      }
      throw Error('PRIVATE')
    }
  }
  async function runFive({onReady,onEvent,signal}) {
    const expected=fixture(5).streams
    const peers=pids.map((pid,i)=>{
      const lane=i+1, state={lane,chunks:0,ready:false,ended:false}
      const event=kind=>onEvent({lane,kind,row:state.chunks,atMs:ms})
      const receive=responder(msg=>{
        if(msg.id===0) assert.equal(msg.result.protocolVersion,1)
        else if(msg.id===1) {assert.equal(msg.result.sessionId,'grid-1');state.ready=true}
        else if(msg.id===2) {
          assert.equal(msg.result.stopReason,'end_turn')
          state.ended=true
          event('end')
        } else {
          assert.equal(msg.method,'session/update')
          assert.equal(msg.params.update.content.text,expected[state.chunks*5+i].delta)
          state.chunks++
          if(mode==='bad-sequence' && lane===1 && state.chunks===1) state.chunks++
          event('chunk')
        }
      },(fn,delay)=>schedule(fn,mode==='fast' && pid===701?delay/5:delay),token=>queue.delete(token))
      const send=(id,method,params)=>receive(Buffer.from(JSON.stringify({jsonrpc:'2.0',id,method,params})))
      send(0,'initialize',{protocolVersion:1})
      send(1,'session/new',{cwd:'/synthetic',mcpServers:[]})
      return {state,send,event}
    })
    assert.ok(peers.every(p=>p.state.ready))
    await onReady({pids:mode==='duplicate'?[701,702,703,704,704]:pids})
    streaming=true
    for(const p of peers) {
      p.event('sent')
      p.send(2,'session/prompt',{sessionId:'grid-1',prompt:[{type:'text',text:'BENCH-'+p.state.lane}]})
    }
    while(queue.size) {
      const [token,next]=[...queue].sort((a,b)=>a[1].at-b[1].at)[0]
      queue.delete(token)
      ms=next.at
      next.fn()
      await flush()
      if(signal.aborted) throw Error('PRIVATE')
    }
    assert.ok(peers.every(p=>p.state.ended))
    if(mode==='close-failed') throw Error('PRIVATE')
    return {lanes:peers.map(p=>p.state),overlapMs:mode==='no-overlap'?0:ms}
  }
  const result=await collectFive({runFive,root,io,clock})
  assert.ok(!reads.some(path=>path.startsWith('/proc/706/')))
  if(mode==='reuse') assert.equal(reads.filter(p=>p==='/proc/704/smaps_rollup').length,1)
  assert.doesNotMatch(JSON.stringify(result),/PRIVATE|grid-|\/proc|pid|BENCH-/)
  return result
}

test('five independent ACP responders and the Linux sampler share a virtual clock',async()=>{
  const r=await simulate()
  assert.equal(r.schema,'linux-five-v1')
  assert.equal(r.productMeasured,false)
  assert.equal(r.synthetic,true)
  assert.equal(r.passed,true)
  assert.equal(r.chunks,500)
  assert.equal(r.verifiedProcesses,6)
  assert.equal(r.baseline.workerPssKiB,5120)
  assert.equal(r.baseline.workerPrivateResidentKiB,2560)
  assert.deepEqual(r.active.samples.map(s=>s.offsetMs),[0,300,600,900])
  assert.deepEqual(r.active.samples.map(s=>s.workerPssKiB),Array(4).fill(10240))
  assert.deepEqual(r.active.first,[1,1,1,1,1])
  for(const [i,s] of r.active.samples.entries()) assert.ok(s.observedRows.every(v=>v>=15*i && v<=15*i+1))
  assert.ok(r.active.last.every(v=>v>=45 && v<=46))
})
for (const [mode,issue] of Object.entries({
  duplicate:'identity', 'wrong-parent':'identity', outsider:'baseline', 'slow-scan':'baseline', zero:'baseline',
  denied:'active-window', reuse:'active-window', lost:'active-window', fast:'active-window',
  'bad-sequence':'stream', 'no-overlap':'stream', 'close-failed':'stream'
})) {
  test(mode+' withholds both windows',async()=>{
    const r=await simulate(mode)
    assert.equal(r.passed,false)
    assert.equal(r.issue,issue)
    assert.equal('active' in r,false)
    assert.equal('baseline' in r,false)
  })
}
