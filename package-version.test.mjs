import {test} from 'node:test'
import assert from 'node:assert/strict'
import {checkOrca} from './package-version.mjs'
function fixture(text='{"name":"orca","version":"1.4.323"}',changes={}) {
  const pkg=Buffer.from(text)
  const json=JSON.stringify({files:{'package.json':{offset:'3',size:pkg.length,...changes}}})
  const size=8+4*Math.ceil(json.length/4)
  const header=Buffer.alloc(8+size)
  ;[4,size,size-4,json.length].forEach((value,i)=>header.writeUInt32LE(value,4*i))
  header.write(json,16)
  return Buffer.concat([header,Buffer.alloc(3),pkg])
}
const check=b=>checkOrca((start,len)=>b.subarray(start,start+len),b.length)
test('reads exact packaged identity after a nonzero offset',()=>assert.equal(check(fixture()),true))
test('rejects wrong application, release, invalid encoding or duplicate fields',()=>{
  for(const s of ['{"name":"orca","version":"1.4.0"}','{"name":"other","version":"1.4.323"}',
     '{"name":"foo","name":"orca","version":"1.4.323"}',Buffer.from([255])])
    assert.throws(()=>check(fixture(s)))
})
test('rejects external, invalid, oversized and truncated entries',()=>{
  for(const c of [{offset:-1},{offset:'-1'},{offset:'1e2'},{link:'other'},{unpacked:true},{size:1048577}])
    assert.throws(()=>check(fixture(undefined,c)))
  for(const i of [0,4,8,12]){
    const b=fixture()
    b.writeUInt32LE(0xffffffff,i)
    assert.throws(()=>check(b))
  }
  assert.throws(()=>check(fixture().subarray(0,-1)))
})
