import test from 'node:test'
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { account, accountJson, example } from './tokens.mjs'

const first = x => x.attempts[0].finals[0]
const run = input => spawnSync(process.execPath,[fileURLToPath(new URL('./tokens.mjs',import.meta.url)),'-'],
  {input,encoding:'utf8',windowsHide:true})

test('offline example includes failed attempt, ignores exact duplicate and withholds actual cost',()=>{
  const x = account(example())
  assert.deepEqual(x.intervalsMs,{dispatch:7,wait:100,display:14,total:121})
  assert.deepEqual(x.disjointTokens,{fresh:1500,read:500,writeShort:0,writeLong:0,output:300,reasoning:0})
  assert.deepEqual([x.attempts,x.successes,x.requests,x.duplicateFinals],[2,1,2,1])
  assert.equal(x.estimatedUsdPerSuccess,'0.005900000')
  assert.equal(x.rateStatus,'fictional')
  assert.equal(x.chargeStatus,'unknown')
  assert.equal(x.reportedUsdPerSuccess,null)
})
test('overlapping counters normalize to disjoint buckets without assuming conventions by brand',()=>{
  for (const provider of ['claude','codex']) {
    const x=example()
    x.provider=provider
    x.attempts.length=1
    x.schema={inputIncludesRead:true,inputIncludesWrites:true,outputIncludesReasoning:true}
    first(x).usage={input:100,read:20,writeShort:5,writeLong:10,output:40,reasoning:30}
    first(x).feeNanoUsd=11
    Object.assign(x.tariff.nanoUsdPerToken,{writeShort:100,writeLong:200,reasoning:10})
    const t=account(x)
    assert.equal(t.provider,provider)
    assert.equal(t.rateStatus,'unverified')
    assert.deepEqual(t.disjointTokens,{fresh:65,read:20,writeShort:5,writeLong:10,output:10,reasoning:30})
    assert.equal(t.estimatedUsd,'0.000232811')
    assert.equal(t.estimatedUsdPerSuccess,null)
  }
})
test('retries are requests within a single success and reported charges are separate',()=>{
  const x=example()
  x.provider='codex'
  x.attempts[1].finals.push({...first(x),request:2})
  for(const a of x.attempts) for(const f of a.finals) f.chargeNanoUsd=4000
  const t=account(x)
  assert.equal(t.requests,3)
  assert.equal(t.successes,1)
  assert.equal(t.reportedUsdPerSuccess,'0.000012000')
  assert.equal(t.chargeStatus,'reported-unverified')
  assert.equal(t.estimatedUsd,'0.008700000')
  first(x).chargeNanoUsd=null
  assert.equal(account(x).reportedUsd,null)
})
test('a missing rate, fee or usage makes the estimate unknown',()=>{
  for(const modify of [
    x=>x.tariff=null,x=>x.tariff.nanoUsdPerToken.fresh=null,
    x=>first(x).feeNanoUsd=null,x=>first(x).usage=null
  ]) {
    const x=example()
    modify(x)
    assert.equal(account(x).estimatedUsd,null)
    assert.equal(account(x).estimatedUsdPerSuccess,null)
  }
  const x=example()
  first(x).usage=null
  assert.equal(account(x).disjointTokens,null)
  assert.equal(account(x).missingUsage,1)
})
test('integer math preserves tiny fees and large totals, and rounds the success ratio once',()=>{
  const x=example()
  x.attempts[0].success=true
  first(x).feeNanoUsd=1
  assert.equal(account(x).estimatedUsdPerSuccess,'0.002950001')
  first(x).usage.input=9_000_000_000_000_000
  assert.equal(account(x).estimatedUsd,'18000000000.003900001')
})
test('rejects conflicting duplicates, unsafe counters, invalid partitions, clock reversals and invalid dates',()=>{
  for(const modify of [
    x=>x.attempts[1].finals[1].usage.output++,x=>x.attempts[1].id=1,
    x=>first(x).usage.input=-1,x=>first(x).usage.output=0.1,
    x=>first(x).usage.input=Number.MAX_SAFE_INTEGER,
    x=>{x.schema.inputIncludesRead=true;first(x).usage.read=2000},
    x=>{x.schema.outputIncludesReasoning=true;first(x).usage.reasoning=101},
    x=>x.clockMs[1]=130,x=>x.tariff.date='2026-02-29',
    x=>x.attempts[0].finals=[],x=>x.provider='unknown',x=>first(x).session=1
  ]) {
    const x=example()
    modify(x)
    assert.throws(()=>account(x),/Invalid accounting/)
  }
})
test('CLI output is aggregate only and emits fixed diagnostics on malformed or extra data',()=>{
  const x=example()
  const t=run(JSON.stringify(x))
  assert.equal(t.status,0)
  assert.equal(t.stderr,'')
  assert.deepEqual(JSON.parse(t.stdout),account(x))
  for(const input of ['private-marker',JSON.stringify({...x,prompt:'private-marker'}),
    JSON.stringify({...x,provider:'private-marker'}),' '.repeat(1048577)]) {
    const r=run(input)
    assert.equal(r.status,1)
    assert.equal(r.stdout,'')
    assert.match(r.stderr,/^Invalid input\./)
    assert.doesNotMatch(r.stderr,/private-marker/)
  }
})

test('duplicate keys at any level fail even with Unicode escapes and whitespace',()=>{
  const raw=JSON.stringify(example())
  for (const [field,copy] of [
    ['"input":1000','"input":1000,"inpu\\u0074" \n :0'],
    ['"provider":','"provider":"synthetic","provider":'],
    ['"fresh":2000','"\\u0066resh":0,"fresh":2000'],
    ['"request":1','"request":1,"request":1'],
    ['"id":1','"id":1,"id":2'],
    ['"inputIncludesRead":false','"inputIncludesRead":false,"inputIncludesRead":true']
  ]) {
    const bad=raw.replace(field,copy)
    assert.notEqual(bad,raw)
    assert.throws(()=>accountJson(bad),/^Error: Invalid accounting record\.$/)
  }
  assert.deepEqual(accountJson('\uFEFF'+raw.replace('"input":','"inpu\\u0074":')),account(example()))
})

test('every number must be an unsigned safe integer literal before conversion',()=>{
  const raw=JSON.stringify(example())
  for (const token of ['-1e-400','1e-400','1e400','1000.00000000000001','-0','1000.0','1e3','1E+3',
    '0.1','-1','9007199254740992','9007199254740990.9','01','+1','NaN','Infinity','"1"']) {
    for (const field of ['"input":1000','"fresh":2000','"feeNanoUsd":0','"request":1']) {
      const bad=raw.replace(field,field.split(':')[0]+':'+token)
      assert.notEqual(bad,raw)
      assert.throws(()=>accountJson(bad),/Invalid accounting/)
    }
  }
  const x=example()
  first(x).usage.input=-0
  assert.throws(()=>account(x),/Invalid accounting/)
})

test('CLI fails closed without echoing rejected payloads, and honors the exact byte limit',()=>{
  const raw=JSON.stringify(example())
  const marker='private-marker'
  for(const input of [
    raw.replace('"input":1000','"input":1000,"inpu\\u0074":0'),
    raw.replace('"provider":','"provider":"'+marker+'","provider":'),
    raw.replace('"input":1000','"input":1000.00000000000001'),
    raw.replace('"fresh":2000','"fresh":1e-400'),
    raw.replace('"input":1000','"input":-1e-400'),
    raw.replace('"input":1000','"input":1000,"__proto__":"'+marker+'"'),
    Buffer.concat([Buffer.from(raw),Buffer.from([255])]),raw.padEnd(1048577),
    '\uFEFF\uFEFF'+raw,'',raw+raw
  ]){
    const r=run(input)
    assert.equal(r.status,1)
    assert.equal(r.stdout,'')
    assert.equal(r.stderr.trim(),'Invalid input. Use --example or - with a single normalized JSON record.')
  }
  const r=run(raw.padEnd(1048576))
  assert.equal(r.status,0)
  assert.equal(r.stderr,'')
  assert.deepEqual(JSON.parse(r.stdout),account(example()))
})

test('all eight counter conventions retain exact large prices and rounded per-success amounts',()=>{
  for (let mask=0;mask<8;mask++) {
    const x=example()
    const flags=[1,2,4].map(bit=>Boolean(mask & bit))
    x.schema=Object.fromEntries(Object.keys(x.schema).map((key,i)=>[key,flags[i]]))
    const rates=[Number.MAX_SAFE_INTEGER,17,20000,32000,52001,3]
    x.tariff.nanoUsdPerToken=Object.fromEntries(Object.keys(x.tariff.nanoUsdPerToken).map((key,i)=>[key,rates[i]]))
    let estimated=0n,reported=0n
    x.attempts=Array.from({length:53},(_,index)=>{
      const id=index+1
      const amounts=[13,17,19,23,29,31].map(v=>v*id)
      estimated+=amounts.reduce((sum,v,i)=>sum+BigInt(v)*BigInt(rates[i]),BigInt(id))
      const [fresh,read,writeShort,writeLong,out,reasoning]=amounts
      const input=fresh+(flags[0]?read:0)+(flags[1]?writeShort+writeLong:0)
      const output=out+(flags[2]?reasoning:0)
      const usage={input,read,writeShort,writeLong,output,reasoning}
      const final={request:1,usage,feeNanoUsd:id,chargeNanoUsd:Number.MAX_SAFE_INTEGER-id}
      reported+=BigInt(final.chargeNanoUsd)
      return {id,success:id%3===0,finals:[final,structuredClone(final)]}
    })
    const summary=accountJson(JSON.stringify(x))
    assert.equal(summary.successes,17)
    assert.equal(summary.duplicateFinals,53)
    for (const [k,v] of [['estimatedUsd',estimated],['reportedUsd',reported]]) {
      assert.equal(BigInt(summary[k].replace('.','')),v)
      assert.equal(BigInt(summary[k+'PerSuccess'].replace('.','')),v/17n+BigInt(v%17n>=9n))
    }
  }
})
