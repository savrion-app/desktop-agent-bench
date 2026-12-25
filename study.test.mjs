import {test} from 'node:test'
import assert from 'node:assert/strict'
import {readInput} from './report.mjs'
import {freeze,study} from './study.mjs'
const read=s=>readInput(new URL(s+'.json',import.meta.url))
function bound(p){
  const d=read('example')
  d.condition=p.condition
  for(const r of d.runs)r.condition=p.condition
  return d
}
test('one timing file cannot silently be reused for a different version',()=>{
  const prep=read('prepared'),original=freeze(prep,2,'example','independent')
  const data=bound(original)
  prep.apps[0].version='9.0'
  const updated=freeze(prep,2,'example','independent')
  assert.notEqual(updated.condition,original.condition)
  assert.equal(study(updated,prep,data).status,2)
})
test('default dependence withholds pooled comparisons',()=>{
  const p=freeze(read('prepared'),2,'example')
  const result=study(p,p.prepared,bound(p))
  assert.equal(result.status,2)
  assert.match(result.text,/session/i)
  assert.doesNotMatch(result.text,/bootstrap/)
})
test('protocol matches example and original manifest can no longer mutate it',()=>{
  const prep=read('prepared')
  const protocol=freeze(prep,2,'example','independent'),runs=bound(protocol)
  prep.apps[1].version='3.0'
  assert.equal(protocol.prepared.apps[1].version,'2.0')
  assert.equal(study(protocol,protocol.prepared,runs).status,0)
  assert.equal(study(protocol,prep,runs).status,2)
})
test('changing any frozen parameter stops timing comparison',()=>{
  const p=freeze(read('prepared'),2,'example','independent')
  for(const key of ['workload','condition','seed','rounds','apps']){
    const d=bound(p)
    if(key==='rounds')d[key]=4
    else if(key==='apps')d[key].reverse()
    else d[key]+='2'
    const result=study(p,read('prepared'),d)
    assert.equal(result.status,2)
    assert.doesNotMatch(result.text,/median/)
  }
})
test('unverified builds and later setup failures cannot be ranked',()=>{
  const manifest=read('prepared')
  manifest.apps[0].verified=false
  assert.throws(()=>freeze(manifest,2,'example'))
  const p=freeze(read('prepared'),2,'example')
  manifest.apps[0].failures.push('private detail')
  const result=study(p,manifest,read('example'))
  assert.equal(result.status,2)
  assert.doesNotMatch(result.text,/private detail/)
})
test('failed observations are not hidden by verified preparation',()=>{
  const p=freeze(read('prepared'),2,'example','independent')
  const runs=bound(p)
  runs.runs.pop()
  assert.equal(study(p,p.prepared,runs).status,2)
})
