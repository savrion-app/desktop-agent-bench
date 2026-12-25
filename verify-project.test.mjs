import test from 'node:test'
import assert from 'node:assert/strict'
import { linkSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, renameSync, rmSync, statSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, sep } from 'node:path'
import { project } from './project.mjs'
import { cli, verifyProject } from './verify-project.mjs'

function trial(t) {
  const parent = mkdtempSync(join(realpathSync(tmpdir()), 'grid-validation-'))
  t.after(() => rmSync(parent, {recursive:true, force:true}))
  const root = join(parent,'grid samples')
  const manifest = project(root)
  return {parent,root,manifest, file:join(root,'README.md')}
}
function check(...args) {
  let out = '', err = ''
  const code = cli(args, s => { out += s }, s => { err += s })
  return {code,out,err}
}
function rejected(...args) {
  const r = check(...args)
  assert.equal(r.code,1)
  assert.equal(r.out,'')
  assert.match(r.err,/^(Project verification failed|Usage:)/)
  assert.doesNotMatch(r.err,/grid-validation-|sensitive|README|\.csv|\.git/i)
}

test('matches fixed manifest and generation order without rewriting', t => {
  const {root,manifest,file} = trial(t)
  const before = statSync(file,{bigint:true})
  assert.deepEqual(verifyProject(root),manifest)
  assert.deepEqual(check(root),{code:0,out:JSON.stringify(manifest)+'\n',err:''})
  const after = statSync(file,{bigint:true})
  assert.equal(after.mtimeNs,before.mtimeNs)
  assert.equal(after.ino,before.ino)
})

test('same-length changes, binary bytes, truncation, suffix and CRLF fail privately', t => {
  const {root} = trial(t)
  for (const name of ['README.md','src/zone-10/row-10-10.js','data/areas.csv']) {
    const path = join(root,name)
    const b = readFileSync(path)
    const different = Buffer.from(b)
    different.write('sensitive')
    different[different.length - 1] = 255
    for (const changed of [different,b.subarray(1),Buffer.concat([b,Buffer.of(0)]),b.toString().replaceAll('\n','\r\n')]) {
      writeFileSync(path,changed)
      rejected(root)
    }
    writeFileSync(path,b)
  }
  assert.equal(check(root).code,0)
})

test('rejects missing, extra, renamed and wrong-kind entries', t => {
  const {root,file,parent} = trial(t)
  const extra = join(root,'src','zone-02','sensitive')
  mkdirSync(extra)
  rejected(root)
  renameSync(extra,join(parent,'outside'))
  writeFileSync(extra,'sensitive')
  rejected(root)
  renameSync(extra,join(parent,'spare'))
  renameSync(file,join(parent,'moved'))
  rejected(root)
  mkdirSync(file)
  rejected(root)
  renameSync(file,join(parent,'dir'))
  renameSync(join(parent,'moved'),file)
  assert.equal(check(root).code,0)
  mkdirSync(join(root,'.git'))
  rejected(root)
})

test('refuses relative paths, traversal, extra arguments, and Git ancestors', t => {
  const {root,parent} = trial(t)
  rejected()
  rejected('relative')
  rejected(root,'sensitive')
  rejected(root+sep+'..'+sep+'grid samples')
  rejected(join(parent,'missing'))
  mkdirSync(join(parent,'.git'))
  rejected(root)
})

test('rejects linked root, ancestor and interior directory even if bytes match', t => {
  const {root,parent} = trial(t)
  const type = process.platform === 'win32' ? 'junction' : 'dir'
  const alias = join(parent,'alias')
  symlinkSync(root,alias,type)
  rejected(alias)
  const outer = join(parent,'outer')
  mkdirSync(outer)
  renameSync(root,join(outer,'project'))
  symlinkSync(outer,root,type)
  rejected(join(root,'project'))
  const projectPath = join(outer,'project')
  const src = join(projectPath,'src')
  const moved = join(parent,'source')
  renameSync(src,moved)
  symlinkSync(moved,src,type)
  rejected(projectPath)
})

test('rejects hard-linked files with matching bytes', t => {
  const {root,parent,file} = trial(t)
  linkSync(file,join(parent,'other'))
  rejected(root)
})

test('rejects a matching symbolic file link and dangling link where supported', t => {
  const {parent,root,file} = trial(t)
  const dest = join(parent,'copy')
  renameSync(file,dest)
  try { symlinkSync(dest,file,'file') }
  catch (e) {
    if (process.platform === 'win32' && e.code === 'EPERM') return t.skip('Windows file symlink permission unavailable')
    throw e
  }
  rejected(root)
  renameSync(dest,join(parent,'gone'))
  rejected(root)
})
