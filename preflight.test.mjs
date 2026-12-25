import {test} from 'node:test'
import assert from 'node:assert/strict'
import {mkdtempSync,realpathSync,rmSync,mkdirSync,writeFileSync,symlinkSync,readdirSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {preflight,cli,scratchEnvironment} from './preflight.mjs'

function folder(t){
  const root=mkdtempSync(join(realpathSync(tmpdir()),'benchmark scratch-'))
  t.after(()=>rmSync(root,{recursive:true,force:true}))
  return root
}
test('checks links and child process with no leftover files or parent environment changes',t=>{
  const root=folder(t), before=tmpdir()
  const result=preflight(root,{allowWindowsSkip:true})
  assert.equal(result.linksPassed+result.linksSkipped,3)
  assert.ok(result.linksSkipped<=(process.platform==='win32'?1:0))
  assert.equal(result.subprocess,true)
  assert.deepEqual(readdirSync(root),[])
  const base={Temp:'placeholder',other:'ok'}
  const env=scratchEnvironment(root,base)
  assert.equal(env[process.platform==='win32'?'TMP':'TMPDIR'],root)
  assert.equal(base.Temp,'placeholder')
  assert.equal(env.other,'ok')
  assert.equal(tmpdir(),before)
})
test('rejects Git directories and worktree pointers before writing',t=>{
  for(const kind of ['file','directory']){
    const root=folder(t), sub=join(root,'nested')
    mkdirSync(sub)
    if(kind==='file')writeFileSync(join(root,'.git'),'dummy')
    else mkdirSync(join(root,'.git'))
    assert.throws(()=>preflight(sub),/outside Git/)
    assert.deepEqual(readdirSync(sub),[])
  }
})
test('rejects linked ancestors and invalid CLI arguments without leaking the path',t=>{
  const root=folder(t), real=join(root,'real'), alias=join(root,'alias')
  mkdirSync(join(real,'nested'),{recursive:true})
  symlinkSync(real,alias,process.platform==='win32'?'junction':'dir')
  for(const args of [['--scratch',join(alias,'nested')],['--scratch','relative'],['--scratch'],['--extra']]){
    let output=''
    assert.equal(cli(args,s=>output+=s,s=>output+=s),1)
    assert.ok(output.length>0&&!output.includes(root))
  }
  assert.deepEqual(readdirSync(join(real,'nested')),[])
})
