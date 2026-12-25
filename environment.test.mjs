import { test } from 'node:test'
import assert from 'node:assert/strict'
import { environment } from './environment.mjs'

const fake = () => ({
  platform:'linux',release:'6.12.3-19-privateTag',arch:'arm64',
  parallelism:6,bytes:Math.round(15.8 * 2**30),node:'22.14.0-privateTag',
  hostname:'privateTag',serial:'privateTag',user:'privateTag',directory:'/privateTag',
})
const collect = (...labels) => environment(['--collect',...labels],fake)

test('opt-in and complete validation precede any host probe',()=>{
  let reads = 0
  const read = ()=>{ reads++; return fake() }
  for (const args of [[],['--help'],['cache=warm'],['--collect','power=privateTag'],
    ['--collect','cache=cold','cache=warm'],['--collect','profile=returning=privateTag'],
    ['--collect','__proto__=privateTag'],['--collect','free=privateTag'],['--collect',null]]) {
    assert.throws(()=>environment(args,read),err=>err.message.includes('--collect') && !err.message.includes('privateTag'))
  }
  assert.equal(reads,0)
  environment(['--collect'],read)
  assert.equal(reads,1)
})

test('fixed output fields and manual labels, rounded memory and numeric versions',()=>{
  const result = collect('profile=fresh','cache=warm','power=ac')
  assert.deepEqual(result,{
    schema:1,os:'linux',osRelease:'6.12.3',arch:'arm64',availableParallelism:6,
    memoryGiBRounded:16,node:'22.14.0',
    manual:{cache:'warm',profile:'fresh',power:'ac',mode:'unknown',desktop:'unknown',motion:'unknown'},
  })
  assert.equal(JSON.stringify(result),JSON.stringify(collect('power=ac','cache=warm','profile=fresh')))
  assert.ok(!JSON.stringify(result).includes('privateTag'))
})

test('unknowns cannot carry custom names or free text',()=>{
  const result = environment(['--collect'],()=>({
    platform:'privateTag',release:'/privateTag',arch:'privateTag',parallelism:0,bytes:Infinity,node:'privateTag',
  }))
  assert.equal(result.os,'other')
  assert.equal(result.arch,'other')
  for (const k of ['osRelease','availableParallelism','memoryGiBRounded','node']) assert.equal(result[k],null)
  assert.deepEqual([...new Set(Object.values(result.manual))],['unknown'])
})

test('Windows and macOS release triples and manual conditions',()=>{
  for (const [platform,release] of [['win32','10.0.26100'],['darwin','24.3.0']]) {
    const result = environment(['--collect','mode=saver','motion=reduced','desktop=virtual'],()=>({...fake(),platform,release}))
    assert.equal(result.os,platform)
    assert.equal(result.osRelease,release)
    assert.equal(result.manual.mode,'saver')
    assert.equal(result.manual.motion,'reduced')
    assert.equal(result.manual.desktop,'virtual')
  }
})
