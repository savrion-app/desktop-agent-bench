import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, mkdirSync, readdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, sep } from 'node:path'
import { cli, project } from './project.mjs'

function scratch(t) {
  const parent = mkdtempSync(join(realpathSync(tmpdir()), 'grid-test-'))
  // Only this test's private directory, never a path from CLI input.
  t.after(() => rmSync(parent, { recursive: true }))
  return parent
}

function run(...args) {
  let out = '', err = ''
  const code = cli(args, s => { out += s }, s => { err += s })
  return { code, out, err }
}

test('reproducible, bounded plain files with predictable navigation targets', t => {
  const base = scratch(t)
  const a = join(base, 'first tree'), b = join(base, 'second')
  const result = run(a)
  assert.equal(result.code, 0, result.err)
  const manifest = JSON.parse(result.out)
  assert.deepEqual(project(b), manifest)
  assert.equal(manifest.files, 102)
  assert.equal(manifest.directories, 12)
  assert.equal(manifest.bytes, 43915)
  assert.equal(manifest.sha256, '3a8a9cc2b4530c4c31f9f33b484a395dce0b399f4dea69a6e5d58938149f7125')
  const paths = readdirSync(a, { recursive: true, withFileTypes: true })
  assert.equal(paths.length, 114)
  let bytes = 0
  for (const entry of paths) {
    assert.ok(entry.isFile() || entry.isDirectory())
    assert.ok(!entry.name.startsWith('.'))
    if (entry.isFile()) {
      const file = join(entry.parentPath, entry.name)
      const content = readFileSync(file)
      assert.deepEqual(content, readFileSync(b + file.slice(a.length)))
      assert.equal(content.includes(13), false)
      bytes += content.length
    }
  }
  assert.equal(bytes, manifest.bytes)
  assert.match(readFileSync(join(a, 'src/zone-10/row-10-10.js'), 'utf8'), /^\/\/ Grid row 10-10\n/)
  assert.match(readFileSync(join(a, 'data/areas.csv'), 'utf8'), /\n1000,1000000\n$/)
})

test('refuses existing files, populated and empty directories without touching them', t => {
  const base = scratch(t)
  const file = join(base, 'keep.txt'), dir = join(base, 'empty')
  writeFileSync(file, 'original', { flag: 'wx' })
  mkdirSync(dir)
  for (const path of [base, file, dir]) {
    const result = run(path)
    assert.equal(result.code, 1)
    assert.equal(result.out, '')
    assert.match(result.err, /exists/)
  }
  assert.deepEqual(readdirSync(base).sort(), ['empty', 'keep.txt'])
  assert.deepEqual(readdirSync(dir), [])
  assert.equal(readFileSync(file, 'utf8'), 'original')
})

test('requires one absolute new leaf with an existing parent', t => {
  const base = scratch(t)
  const path = join(base, 'tree')
  for (const args of [[], [''], ['relative'], [path, 'extra'], [join(path, 'child')],
    [path + sep + '..' + sep + 'escape'], [join(base, '.git')], [path + sep]]) {
    assert.equal(run(...args).code, 1)
  }
  assert.deepEqual(readdirSync(base), [])
})
