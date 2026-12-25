import {test} from 'node:test'
import assert from 'node:assert/strict'
import {select,collect,releases} from './downloads.mjs'
const [spec]=releases
const file={state:'uploaded',size:101,name:spec[2]}
const base={tag_name:spec[1],assets:[file]}
test('uses exact asset, not the smallest download',()=>{
  assert.equal(select(spec,{...base,assets:[{...file,size:1,name:'runtime.exe'},file]}).bytes,101)
})
test('rejects invalid metadata and ambiguous results',()=>{
  for(const change of [{draft:true},{prerelease:true},{tag_name:'other'},{assets:[]},{assets:[file,file]},
      ...[0,-1,'1',1.2,Infinity].map(size=>({assets:[{...file,size}]})),{assets:[{...file,state:'new'}]}])
    assert.throws(()=>select(spec,{...base,...change}))
})
test('request failure does not produce a partial comparison',async()=>{
  await assert.rejects(collect(async()=>({ok:false,status:403})),/403/)
})
