import {test} from 'node:test'
import assert from 'node:assert/strict'
import {mkdtempSync,readFileSync,writeFileSync,rmSync} from 'node:fs'
import {join} from 'node:path'
import {tmpdir} from 'node:os'
import {record} from './record.mjs'
import {report} from './report.mjs'
function setup(t) {
  const parent=mkdtempSync(join(tmpdir(),'bench-'))
  t.after(()=>rmSync(parent,{recursive:true,force:true}))
  const folder=join(parent,'trial')
  const go=(...args)=>record(folder,...args)
  assert.equal(go('new','typing','warm','2','example','A','B').app,'A')
  return {go,folder}
}
test('recover a session and export in order, without overwriting',t=>{
  const {go,folder}=setup(t)
  assert.throws(()=>go('new','typing','warm','2','example','A','B'))
  assert.throws(()=>go('add','1','B','5'))
  go('add','1','A','0')
  assert.throws(()=>go('add','1','A','3'))
  assert.deepEqual(record(folder,'next'),{slot:2,round:1,app:'B',condition:'warm'})
  assert.equal(report(go('export','comparable')).eligible,false)
  go('add','2','B','15.42')
  go('add','3','B','7')
  go('add','4','A','3')
  assert.deepEqual(go('next'),{finished:true})
  assert.throws(()=>go('add','5','A','2'))
  assert.equal(report(go('export')).eligible,false)
  assert.equal(report(go('export','comparable')).eligible,true)
})
test('retains failed slots and refuses arbitrary notes',t=>{
  const {go}=setup(t)
  for(const s of ['-2','NaN','0x2','','user data'])assert.throws(()=>go('add','1','A',s))
  go('add','1','A','timeout')
  go('add','2','B','1')
  go('add','3','B','1')
  go('add','4','A','2')
  const r=report(go('export','comparable'))
  assert.equal(r.eligible,false)
  assert.equal(r.failures[0].failure,'timeout')
})
test('partial writes stop subsequent recording',t=>{
  const {go,folder}=setup(t)
  go('add','1','A','2')
  const path=join(folder,'1.json')
  writeFileSync(path,readFileSync(path,'utf8').slice(0,5))
  assert.throws(()=>go('add','2','B','2'))
})
