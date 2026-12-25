import { mkdtempSync, rmdirSync, unlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { checklist } from './checklist.mjs'

const source = readFileSync(new URL('./CHECKLIST.md',import.meta.url),'utf8').split('```json')[1].split('```')[0]
const example = () => JSON.parse(source)

test('documented target passes independently of app versions and input is preserved',()=>{
  const data = example(), result = checklist(data)
  assert.deepEqual(data,example())
  assert.equal(result.ready,true)
  assert.deepEqual(result.labels,['A','B'])
  data.apps[1].version=data.apps[0].version
  assert.ok(checklist(data).ready)
})

test('each dimension is checked against the declared target even when all apps agree',()=>{
  for (const [field,value] of Object.entries({build:'development',platform:'Linux-x64',condition:'cold',data:'empty',verified:false})) {
    const data=example()
    data.apps.forEach(a=>{a[field]=value})
    const result=checklist(data)
    assert.equal(result.ready,false)
    assert.equal(result.labels,null)
    assert.deepEqual(result.reasons,[{app:'A',field},{app:'B',field}])
  }
})

test('separate development study with identical simulation passes, live and replay mismatch do not',()=>{
  const data=example()
  for (const row of [data.target,...data.apps]) Object.assign(row,{build:'development',provider:'simulated',providerId:'fixture1'})
  assert.ok(checklist(data).ready)
  for(const [field,value] of Object.entries({build:'public',provider:'live',providerId:'fixture2'})) {
    const copy=structuredClone(data)
    copy.apps[1][field]=value
    assert.deepEqual(checklist(copy).reasons,[{app:'B',field}])
  }
})

test('keep repeated preparation failures and mismatches together',()=>{
  const data=example()
  data.apps[0].failures=['timeout','timeout']
  data.apps[1].failures=['unsupported']
  data.apps[1].verified=false
  const result=checklist(data)
  assert.equal(result.ready,false)
  assert.equal(result.labels,null)
  assert.deepEqual(result.failures,[{app:'A',failure:'timeout'},{app:'A',failure:'timeout'},{app:'B',failure:'unsupported'}])
  assert.deepEqual(result.reasons,[{app:'B',field:'verified'}])
})

test('reject missing fields, invalid types, ambiguous labels and unfixed versions',()=>{
  for (const patch of [{app:'A'},{app:'a'},{app:'A\u200b'},{version:''},{version:'latest'},{version:1},
    {build:'beta'},{platform:' unknown'},{data:null},{provider:'none'},{providerId:'model'},
    {verified:'yes'},{failures:'none'},{failures:['']},{extra:true}]) {
    const data=example()
    Object.assign(data.apps[1],patch)
    assert.throws(()=>checklist(data))
  }
  const data=example()
  data.apps[0].app='É'
  data.apps[1].app='e\u0301'
  assert.throws(()=>checklist(data))
  for (const change of [d=>d.apps.pop(),d=>delete d.apps[1].version,d=>delete d.target.condition,d=>delete d.workload]) {
    const d=example()
    change(d)
    assert.throws(()=>checklist(d))
  }
})

test('offline stdin distinguishes ready, withheld and ambiguous manifests',()=>{
  const file=fileURLToPath(new URL('./checklist.mjs',import.meta.url))
  const cli=input=>spawnSync(process.execPath,[file,'-'],{input,encoding:'utf8',windowsHide:true})
  const ok=cli('\ufeff'+source)
  assert.equal(ok.status,0,ok.stderr)
  assert.deepEqual(JSON.parse(ok.stdout),checklist(example()))
  const blocked=cli(source.replace('"failures": []','"failures": ["timeout"]'))
  assert.equal(blocked.status,2)
  assert.equal(JSON.parse(blocked.stdout).ready,false)
  const bad=cli(source.replace('"verified": true','"verified": false,"verified": true'))
  assert.equal(bad.status,1)
  assert.equal(bad.stdout,'')
  assert.match(bad.stderr,/Duplicate JSON field/)
})

const privateProbe = (input, file = '-') => spawnSync(process.execPath,
  [fileURLToPath(new URL('./checklist.mjs',import.meta.url)),file],
  {input,encoding:'utf8',windowsHide:true})

test('CLI omits the private path of an unreadable manifest',()=>{
  const result=privateProbe('', 'FAKE_PRIVATE/no-such-checklist.json')
  assert.equal(result.status,1)
  assert.equal(result.stdout,'')
  assert.doesNotMatch(result.stderr,/FAKE_PRIVATE/)
  assert.match(result.stderr,/read/i)
})

test('CLI diagnoses a duplicate field without disclosing its name',()=>{
  const result=privateProbe('{"FAKE_PRIVATE":1,"FAKE_PRIVATE":2}')
  assert.equal(result.status,1)
  assert.equal(result.stdout,'')
  assert.doesNotMatch(result.stderr,/FAKE_PRIVATE/)
  assert.match(result.stderr,/Duplicate JSON field/)
})

test('CLI protects both copies of failure details and preserves counts and API data',()=>{
  const data=example()
  data.apps[0].failures=['FAKE_PRIVATE detail','FAKE_PRIVATE more']
  const result=privateProbe(JSON.stringify(data))
  assert.equal(result.status,2)
  assert.doesNotMatch(result.stdout + result.stderr,/FAKE_PRIVATE/)
  const output=JSON.parse(result.stdout)
  assert.deepEqual(output.apps[0].failures,['withheld','withheld'])
  assert.deepEqual(output.failures,[{app:'A',failure:'withheld'},{app:'A',failure:'withheld'}])
  assert.equal(checklist(data).failures[0].failure,'FAKE_PRIVATE detail')
})

test('CLI validates UTF-8 bytes in both files and stdin before parsing',()=>{
  const data=example()
  data.workload='caf\u00e9'
  const valid=Buffer.from('\uFEFF'+JSON.stringify(data))
  const corrupt=Buffer.from(valid)
  const offset=corrupt.indexOf(0xc3)
  assert.ok(offset>0)
  corrupt[offset]=0xff
  const script=fileURLToPath(new URL('./checklist.mjs',import.meta.url))
  const dir=mkdtempSync(join(tmpdir(),'checklist-test-'))
  const path=join(dir,'PRIVATE input.json')
  try {
    for(const input of [valid,corrupt]) {
      writeFileSync(path,input)
      for(const source of ['-',path]) {
        const run=spawnSync(process.execPath,[script,source],{
          input:source==='-'?input:undefined,encoding:'utf8',windowsHide:true,
        })
        if(input===valid) {
          assert.equal(run.status,0,run.stderr)
          assert.ok(run.stdout.includes('caf\u00e9'))
        } else {
          assert.equal(run.status,1)
          assert.equal(run.stdout,'')
          assert.doesNotMatch(run.stderr,/PRIVATE/)
        }
      }
    }
  } finally { unlinkSync(path); rmdirSync(dir) }
})
