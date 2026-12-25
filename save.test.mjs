import {test} from 'node:test'
import {readFileSync, mkdtempSync, rmSync, existsSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import assert from 'node:assert/strict'
import {save} from './save.mjs'
import {record} from './record.mjs'
function dest(t){
  const dir=mkdtempSync(join(tmpdir(),'bench save-'))
  t.after(()=>rmSync(dir,{recursive:true,force:true}))
  return join(dir,'result')
}
test('saves UTF-8 bytes including accents and refuses existing output',t=>{
  const file=dest(t)
  assert.equal(save(file,'order',['2','fixed','Café','B']),0)
  const data=readFileSync(file,'utf8')
  assert.ok(JSON.parse(data)[0].includes('Café'))
  assert.throws(()=>save(file,'size-chart',[]))
  assert.equal(readFileSync(file,'utf8'),data)
})
test('keeps withheld report when CLI returns 2',t=>{
  const input=dest(t), output=dest(t)
  record(input+'-journal','new','typing','warm','2','demo','A','B')
  const log=dest(t)
  save(log,'record',[input+'-journal','export'])
  assert.equal(save(output,'report',[log]),2)
  assert.equal(JSON.parse(readFileSync(output,'utf8')).eligible,false)
})
test('rejects invalid input and unlisted commands before writing',t=>{
  const file=dest(t)
  for(const name of ['../test','downloads','environment','unknown','fixtures']){
    assert.throws(()=>save(file,name,['bogus']))
    assert.equal(existsSync(file),false)
  }
})
