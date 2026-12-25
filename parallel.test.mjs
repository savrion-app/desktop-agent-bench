import test from 'node:test'
import assert from 'node:assert/strict'
import { fixture } from './fixtures.mjs'
import { cli, loopback, parallelPlan, runParallel } from './parallel.mjs'

function clock() {
  let t = 100
  return { now: () => t, sleep: async ms => { t += ms }, add: ms => { t += ms } }
}

test('one and five streams are deterministic projections of one fixture', async () => {
  const full = parallelPlan(5), one = parallelPlan(1)
  assert.deepEqual(full.streams, fixture(5).streams)
  assert.deepEqual(one.streams, full.streams.filter(e => e.chatId === one.ids[0]))
  for (const n of [1, 5]) {
    const plan = parallelPlan(n)
    assert.equal(plan.streams.length, 100 * n)
    assert.equal(plan.streams.at(-1).atMs, 1980)
    assert.deepEqual(plan.streams.filter(e => e.done).map(e => e.chatId), plan.ids)
    const out = []
    for (let i=0; i<2; i++) assert.equal(await cli([String(n)], s=>out.push(s), assert.fail), 0)
    assert.equal(out[0], out[1])
    assert.deepEqual(JSON.parse(out[0]), plan)
    const result = await runParallel(n, { ...clock(), send: loopback() })
    assert.ok(result.valid)
    assert.deepEqual(result.rows.map(r => [r.chatId,r.dispatchedMs,r.latencyMs]), plan.streams.map(e => [e.chatId,e.atMs,0]))
    assert.ok(result.totals.every(t => t.observed === 100 && t.failed === 0 && t.lastObservedMs === 1980))
  }
})

test('absolute deadlines catch up after stalls and recheck early timers', async () => {
  const c = clock(), send = loopback()
  let early = true
  const { rows, valid } = await runParallel(1, { ...c, sleep: async ms => {
    c.add(early ? ms/2 : ms)
    early = false
  }, send(event, observe) {
    if (event.seq === 1) c.add(45)
    send(event, observe)
  } })
  assert.ok(valid)
  assert.deepEqual(rows.slice(0,4).map(r=>[r.dispatchedMs,r.lagMs,r.latencyMs]), [[0,0,45],[45,25,0],[45,5,0],[60,0,0]])
})

test('all five sends overlap and callbacks can finish in reverse chat order', async () => {
  const c = clock(), accumulate = loopback(), open = []
  const result = await runParallel(5, { ...c, send(event, observe) {
    return new Promise(resolve => {
      open.push(()=>{ accumulate(event, observe); resolve() })
      if(open.length === 5){
        c.add(7)
        open.splice(0).reverse().forEach(fn=>fn())
      }
    })
  } })
  assert.ok(result.valid)
  assert.ok(result.rows.every(r=>r.lagMs===0 && r.latencyMs===7))
})

test('attribution, corruption, missing, duplicate and failed deliveries survive a correct final state', async () => {
  const send = loopback()
  const result = await runParallel(5, { ...clock(), send(e, observe) {
    let promise
    send(e, row => {
      if(e.chatId !== 'chat-0004') return observe(row)
      switch (e.seq) {
        case 1: return observe({...row,chatId:'FAKE_PRIVATE'})
        case 2: return observe({...row,seq:4})
        case 3: return observe({...row,done:true})
        case 4: return observe({...row,text:'FAKE_PRIVATE'})
        case 5: return
        case 6: observe(row); return observe(row)
        case 7: throw Error('FAKE_PRIVATE')
        case 8: promise = Promise.reject(Error('FAKE_PRIVATE')); return
        default: observe(row)
      }
    })
    return promise
  } })
  assert.equal(result.valid,false)
  assert.ok(!JSON.stringify(result).includes('FAKE_PRIVATE'))
  assert.deepEqual(result.totals.map(t=>t.failed),[0,0,0,8,0])
  const bad = result.rows.filter(r=>r.faults.length)
  assert.deepEqual(bad.map(r=>r.faults),[['wrong-chat'],['wrong-sequence'],['wrong-completion'],['wrong-text'],['missing'],['duplicate'],['send-error','missing'],['send-error','missing']])
  assert.ok(bad.every(r=>r.latencyMs===null))
})

test('late same-chat observations and missing final delta are detected', async () => {
  let first
  const send = loopback()
  const result = await runParallel(1, { ...clock(), send(e, observe) {
    send(e, row => {
      if(e.seq===1)first=()=>observe(row)
      else if(e.done)observe({...row, text:row.text.slice(0,-e.delta.length)})
      else { observe(row); if(e.seq===2)first() }
    })
  } })
  assert.deepEqual(result.rows[0].faults,['out-of-order'])
  assert.deepEqual(result.rows.at(-1).faults,['wrong-text'])
  assert.equal(result.valid,false)
})

test('clock failures and malformed options cannot produce a valid run', async () => {
  for (const n of [0,2,'1',NaN,Infinity]) assert.throws(()=>parallelPlan(n),RangeError)
  for(const args of [[],['01'],['5','wrong'],['5','--loopback','extra']]){
    let error = ''
    assert.equal(await cli(args, assert.fail, s=>{ error+=s }),1)
    assert.match(error,/^Usage:/)
  }
  await assert.rejects(runParallel(1),TypeError)
  for(const value of [Infinity,NaN,-1]){
    let n=0
    await assert.rejects(runParallel(1,{now:()=>++n===1 ? 0 : value,send:loopback()}),RangeError)
  }
})

test('caller cancellation interrupts a stalled receipt without reporting success', async () => {
  const c = new AbortController()
  let calls = 0
  const stuck = runParallel(1, { ...clock(), signal:c.signal, send(event,observe,signal) {
    calls++
    assert.equal(signal,c.signal)
    if(event.done) {
      queueMicrotask(()=>c.abort())
      return new Promise(()=>{})
    }
    return undefined
  } })
  await assert.rejects(stuck, {name:'AbortError'})
  assert.equal(calls,100)
  await assert.rejects(runParallel(1,{signal:c.signal,send:assert.fail}),{name:'AbortError'})
})
