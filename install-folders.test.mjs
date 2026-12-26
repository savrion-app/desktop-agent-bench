import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'

const load = name => JSON.parse(readFileSync(new URL(name,import.meta.url),'utf8'))
const specs = load('./pilot.json')
const downloads = load('./downloads.json').rows
const records = load('./install-folders.json')

test('each install-folder trial has three distinct pinned releases and one job per product',()=>{
  const jobs = new Set()
  const pending = new Set(['51867476734','51867651642'].flatMap(run=>
    ['savrion','t3','orca'].map(product=>run+'/'+product)))
  for(const {run,job,commit,measurement:r} of records) {
    assert.equal(commit,'2297cd7dd814625c83973a823021319355cac1c1')
    assert.ok(pending.delete(run+'/'+r.product))
    assert.match(job,/^[1-9]\d+$/)
    assert.ok(!jobs.has(job))
    jobs.add(job)
    const spec = specs[r.product]
    const release = downloads[spec.index]
    assert.equal(r.schema,'install-folder-v1')
    assert.equal(r.sha256,spec.sha)
    assert.equal(r.version,release.tag)
    assert.equal(r.installerBytes,release.bytes)
    for (const n of [r.files,r.logicalBytes]) assert.ok(Number.isSafeInteger(n) && n>0)
  }
  assert.equal(pending.size,0)
})
