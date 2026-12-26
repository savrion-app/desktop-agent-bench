import {readFileSync} from 'node:fs'
import {pathToFileURL} from 'node:url'
import {reviewJointJobs} from './resident-evidence.mjs'
import {parseInput} from './report.mjs'

export function replay() {
  const snapshot=parseInput(readFileSync(new URL('./joint-pilot.json',import.meta.url),'utf8'))
  const ids={savrion:160366489065,t3:160366489221,orca:160366489292}
  if(snapshot.comparable!==false || snapshot.run!=='51870556959' || snapshot.attempt!==1 ||
      snapshot.headSha!=='9d7166a223603470b72b46acca70e7f4edddf13a' ||
      !snapshot.jobs.every(j=>ids[j.product]===j.databaseId))throw Error('Unexpected pilot metadata')
  return reviewJointJobs(snapshot.jobs)
}

if(process.argv[1] && pathToFileURL(process.argv[1]).href===import.meta.url){
  const {products}=replay()
  console.log('Windows Server 2025 | five minutes per app | one separate machine per session')
  console.log('Unverified first-run screens. Do not rank or treat as idle usage.')
  for(const p of products){
    const s=p.overall
    console.log(`\n${p.product} ${p.version} | ${s.samples} intervals | ${p.logicalProcessors} logical processors`)
    console.log(`Median private RAM ${(s.medianPrivateWorkingSetBytes/1e6).toFixed(1)} MB`)
    console.log(`Mean CPU ${s.cpuPercentMachine.toFixed(3)}% of machine capacity (${s.cpuMs} ms CPU time)`)
    console.log(`${s.newProcesses} process starts | ${s.zeroTickIntervals} intervals with zero CPU ticks`)
  }
}
