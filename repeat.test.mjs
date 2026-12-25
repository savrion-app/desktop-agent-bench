import {test} from 'node:test'
import assert from 'node:assert/strict'
import {summarizeRepeats} from './repeat.mjs'
function rounds(){
 return [2,1,7].flatMap((cpu,i)=>['savrion','t3','orca'].map((product,j)=>({
  run:String(1000+i),input:{accounting:'job-v1',product,version:['v0.2.0','v0.1.17','v1.4.323'][j],
    os:'10.0.20348.0',cores:4,firstRootWindowMs:123+i,screenVerified:false,comparable:false,
    trial:{Processes:3,RequestedIntervals:60,IntervalMs:1000,BaselineScanMs:4,
      Samples:Array.from({length:60},()=>({ElapsedMs:1000,ScanMs:1,CpuMs:cpu,PrivateCommittedBytes:500+i,ActiveProcesses:3,NewProcesses:0})),
      Failure:null,FailureIndex:null,CpuPercentOneCore:cpu/10,MaxPrivateCommittedBytes:500+i,Eligible:true}}
 })))
}
test('reports ranges and median of independent run summaries, never ranks',()=>{
 const s=summarizeRepeats(rounds().reverse())
 assert.equal(s.comparable,false)
 assert.deepEqual(s.products.savrion.machineCpuPercent,{min:.025,median:.05,max:.175})
 assert.equal(s.products.t3.medianPrivateBytes.median,501)
 assert.equal(s.products.orca.attempts.length,3)
})
test('keeps failures and suppresses aggregates',()=>{
 const r=rounds()
 Object.assign(r[0].input.trial,{Failure:'membership',FailureIndex:1,Samples:[],Eligible:false,CpuPercentOneCore:null,MaxPrivateCommittedBytes:null})
 const s=summarizeRepeats(r)
 assert.equal(s.products.savrion.attempts[0].failure,'membership')
 assert.equal(s.products.savrion.machineCpuPercent,null)
})
test('rejects protocol changes, repeated observations and incomplete batches',()=>{
 for(const change of [r=>r.pop(),r=>r.push(r[0]),r=>r[0].input.cores++,r=>r[0].input.accounting='unknown',r=>r[0].input=r[3].input,r=>r[0].run='private']){
  const r=rounds();change(r);assert.throws(()=>summarizeRepeats(r))
 }
})
test('distinguishes traces with equal summary statistics and detects reordered property copies',()=>{
 const r=rounds()
 r[0].input.trial.Samples[0].PrivateCommittedBytes=400
 r[3].input=structuredClone(r[0].input)
 r[3].input.trial.Samples.reverse()
 assert.equal(summarizeRepeats(r).products.savrion.attempts.length,3)
 r[3].input.trial.Samples.reverse()
 r[3].input=Object.fromEntries(Object.entries(r[3].input).reverse())
 assert.throws(()=>summarizeRepeats(r))
})
test('rejects cumulative starts that cannot fit a Windows job counter',()=>{
 const r=rounds()
 for(const s of r[0].input.trial.Samples)s.NewProcesses=100000000
 assert.throws(()=>summarizeRepeats(r))
})
