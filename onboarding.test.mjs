import { spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import test from 'node:test'
import assert from 'node:assert/strict'
import { example, parseRun, validate } from './onboarding.mjs'

const run = () => structuredClone(example)
const sign = {
  ...example, endpoint:'signin', condition:'clean', elapsed:50000,
  laps:{T0:0,T1:40000,T3:41000,T4:50000},
  intervals:[[0,40000,'external','install'],[40000,44000,'external','cli'],[44000,50000,'app','detect']]
}

test('wall clock partitions, external breakdown and optional T7', () => {
  const x = parseRun(JSON.stringify(example))
  assert.equal(x.success_ms,95000)
  assert.equal(x.excluding_external_ms,55000)
  assert.equal(Object.values(x.category_ms).reduce((a,b)=>a+b),95000)
  assert.equal(x.category_ms.app,10000)
  const y = validate(sign)
  assert.equal(y.external_ms.cli,4000)
  assert.equal(y.category_ms.external,44000)
  assert.equal(y.excluding_external_ms,6000)
})

test('no overlap, gap, missing tail, zero or unsafe duration', () => {
  for (const [i,j,v] of [[0,0,1],[1,0,39999],[1,0,40001],[0,1,0],[4,1,94999],
    [4,1,95001],[0,1,-1],[0,1,0.5],[0,1,Infinity],[0,1,Number.MAX_SAFE_INTEGER+1]]) {
    const x=run()
    x.intervals[i][j]=v
    assert.throws(()=>validate(x))
  }
})

test('reject misattributed and fabricated waits', () => {
  for (const [c,a] of [['app','install'],['external','type'],['unknown','service'],['__proto__','type']]) {
    const x=run()
    x.intervals[0]=[0,40000,c,a]
    assert.throws(()=>validate(x))
  }
  assert.throws(()=>validate({...sign,intervals:[[0,50000,'fixture','delay']]}))
})

test('sign-in alone cannot count as completed task or contain later laps', () => {
  assert.throws(()=>validate({...sign,endpoint:'fixture'}))
  assert.throws(()=>validate({...sign,outcome:'wrong-reply',verified:false}))
  assert.throws(()=>validate({...sign,laps:{...sign.laps,T5:50000}}))
  assert.throws(()=>validate({...example,verified:false}))
  for (const change of [{T8:88000},{T9:94999},{T0:1},{T6:undefined},{T5:94000},{T2:93000}])
    assert.throws(()=>validate({...example,laps:{...example.laps,...change}}))
})

test('unsupported is separate from failure and cannot award zero-time success', () => {
  const preflight={...example,outcome:'unsupported',verified:false,elapsed:0,laps:{},intervals:[]}
  const out=validate(preflight)
  assert.equal(out.attempted,false)
  assert.equal(out.elapsed_ms,null)
  assert.equal(out.excluding_external_ms,null)
  assert.equal(out.success_ms,null)
  assert.throws(()=>validate({...preflight,outcome:'success',verified:true}))
  assert.throws(()=>validate({...example,outcome:'unsupported',verified:false}))
  const fail={...sign,outcome:'timeout',deadline:50000,verified:false,laps:{T0:0,T1:40000}}
  assert.equal(validate(fail).attempted,true)
  assert.equal(validate(fail).success_ms,null)
  assert.throws(()=>validate({...fail,deadline:60000}))
  assert.throws(()=>validate({...sign,deadline:40000}))
})

test('allowlisted outcomes and fields only, no echo of free text in errors', () => {
  const marker='private-marker'
  for(const entry of [{outcome:marker},{build:marker},{operator:marker},{laps:{...example.laps,[marker]:2}},
    {intervals:[[0,95000,'external',marker]]},{slot:marker},{condition:marker},{verified:marker}]) {
    assert.throws(()=>parseRun(JSON.stringify({...example,...entry})),e=>!e.message.includes(marker))
  }
  for(const raw of ['{"private-marker":1,"private-marker":2}', '{"text":"private-marker"', '{"slot":1,"\\u0073lot":2}'])
    assert.throws(()=>parseRun(raw), /Invalid JSON or duplicate field/)
})

test('strict stdin accepts a UTF-8 BOM and rejects duplicate keys or damaged bytes privately',async()=>{
  const text=JSON.stringify(example)
  const script=fileURLToPath(new URL('./onboarding.mjs',import.meta.url))
  const cli=input=>spawnSync(process.execPath,[script,'-'],{input,encoding:'utf8',windowsHide:true})
  const valid=cli('\uFEFF'+text)
  assert.equal(valid.status,0,valid.stderr)
  const bad=Buffer.from(text)
  bad[2]=0xff
  const duplicate='{"PRIVATE":1,"PRIVATE":2,'+text.slice(1)
  for(const input of [bad,duplicate]){
    const result=cli(input)
    assert.equal(result.status,1)
    assert.doesNotMatch(result.stdout+result.stderr,/PRIVATE|\uFFFD|\.mjs:/)
    assert.match(result.stderr,/Invalid JSON or duplicate field/)
  }
})
