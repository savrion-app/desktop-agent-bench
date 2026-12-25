import test from 'node:test'
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { history,fixture,plan,summary,cli } from './matched.mjs'
import { fixture as original } from './fixtures.mjs'
import { plan as originalPlan } from './switching.mjs'

function invoke(...args) {
  let out='',err=''
  const status=cli(args,s=>{out+=s},s=>{err+=s})
  return {status,out,err}
}

test('all supported histories preserve their prefixes and constant per-chat costs',()=>{
  let previous=[]
  for (const n of [5,100,5000]) {
    const data=history(n)
    assert.deepEqual(Object.keys(data),['version','chats'])
    assert.equal(data.chats.length,n)
    assert.deepEqual(data.chats.slice(0,previous.length),previous)
    previous=data.chats
    const dates=new Set(),ids=new Set()
    let newer=Infinity
    for (const c of data.chats) {
      assert.equal(Buffer.byteLength(JSON.stringify(c)),1293)
      assert.equal(c.messages.length,8)
      assert.equal(c.messages.reduce((n,m)=>n+Buffer.byteLength(m.text),0),536)
      assert.ok(Date.parse(c.messages.at(-1).at)<newer)
      newer=Date.parse(c.messages[0].at)
      for (const [j,m] of c.messages.entries()) {
        assert.equal(Date.parse(m.at),newer+1000*j)
        assert.equal(m.at.slice(0,10),'2025-01-01')
        dates.add(m.at)
        ids.add(m.id)
      }
    }
    assert.equal(dates.size,8*n)
    assert.equal(ids.size,8*n)
    assert.equal(data.chats.filter(c=>c.title.startsWith(data.chats[0].title)).length,1)
  }
})

test('only version, timestamps and decimal widths differ from default samples',()=>{
  for (const size of [5,100,5000]) {
    const base=original(size), control=fixture(size)
    assert.notEqual(base.version,control.version)
    assert.deepEqual(control.code,base.code)
    assert.deepEqual(control.streams,base.streams)
    for(const [i,c] of control.chats.entries()) {
      const source=base.chats[i]
      assert.equal(c.id,source.id)
      assert.equal(c.title.replace(/ 0+(?=\d)/g,' '),source.title)
      for(const [j,m] of c.messages.entries()) {
        const old=source.messages[j]
        assert.equal(m.role,old.role)
        assert.equal(m.id,old.id)
        assert.equal(m.text.replace(/ 0+(?=\d)/g,' '),old.text)
      }
    }
  }
})

test('plan uses control markers and original selection, editing and return actions',()=>{
  for(const n of [5,5000]){
    const p=plan(n)
    assert.deepEqual(p.steps,originalPlan(n).steps)
    assert.deepEqual(p.targets,history(n).chats.slice(0,2).map(c=>({
      id:c.id,title:c.title,user:c.messages.at(-2).text,assistant:c.messages.at(-1).text
    })))
    assert.deepEqual(JSON.parse(invoke(String(n),'--raw-synthetic','plan').out),p)
  }
  assert.throws(()=>plan(100))
})

test('default summary excludes raw fields and hashes exactly the explicit history bytes',()=>{
  const expected=[
    [5,'f1b366222232e10c6d6b1f6e89055b0f56e4d89f87debb635274d05fe2f469f7'],
    [100,'dfcb5f5f091e65860025fd8e3bee4ff7966065d950d9440334351f671c271082'],
    [5000,'733bffa1af75b425af0d6a4847a12bce31a2c6a8c7b7a95a1a51fab2cc2a18d6']
  ]
  for(const [n,hash] of expected){
    const {status,out,err}=invoke(String(n))
    assert.equal(status,0)
    assert.equal(err,'')
    assert.doesNotMatch(out,/Grid study|chat-|tiles|2025-|scale1|message-|assistant|draft/i)
    const s=JSON.parse(out)
    assert.equal(s.productMeasured,false)
    assert.equal(s.synthetic,true)
    assert.deepEqual(s.firstTwoRanks,[1,2])
    assert.equal(s.distinctChatWidths,1)
    assert.equal(s.utcDays,1)
    assert.equal(s.historySha256,hash)
    const raw=invoke(String(n),'--raw-synthetic','history')
    assert.equal(raw.status,0)
    assert.equal(raw.out,JSON.stringify(history(n))+'\n')
    assert.equal(s.historyFileBytes,Buffer.byteLength(raw.out))
    assert.equal(createHash('sha256').update(raw.out).digest('hex'),hash)
  }
  assert.deepEqual(JSON.parse(invoke('5','--raw-synthetic','full').out),fixture(5))
})

test('unsupported input cannot enable raw output or echo a supplied path',()=>{
  for (const args of [[],['05'],['5','history'],['5','--raw-synthetic'],['100','--raw-synthetic','plan'],
    ['5','--raw-synthetic','full','synthetic-canary'],['5','--raw-synthetic','synthetic-canary'],['synthetic-canary']]){
    const r=invoke(...args)
    assert.equal(r.status,2)
    assert.equal(r.out,'')
    assert.doesNotMatch(r.err,/synthetic-canary/)
  }
  for(const fn of [history,fixture,plan,summary])for(const x of [null,'5',Infinity,1,5001,{},[]])assert.throws(()=>fn(x))
})
