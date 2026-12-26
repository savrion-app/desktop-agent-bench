import {readFileSync} from 'node:fs'
import {pathToFileURL} from 'node:url'
import {reviewJointJobs} from './resident-evidence.mjs'
import {parseInput} from './report.mjs'

const sessions=[
  {file:'joint-pilot.json',run:'51870556959',sha:'9d7166a223603470b72b46acca70e7f4edddf13a',
    ids:{savrion:160366489065,t3:160366489221,orca:160366489292}},
  {file:'joint-repeat.json',run:'51873785304',sha:'c7053c33bdd1ceda8c329a1f9b5b498d43b21e81',
    ids:{savrion:160376897268,t3:160376897560,orca:160376897535}}
]
export function replay(index=0) {
  const {file,run,sha,ids}=sessions[index]
  const snapshot=parseInput(readFileSync(new URL(file,import.meta.url),'utf8'))
  if(snapshot.comparable!==false || snapshot.run!==run || snapshot.attempt!==1 ||
      snapshot.headSha!==sha ||
      !snapshot.jobs.every(j=>ids[j.product]===j.databaseId))throw Error('Unexpected pilot metadata')
  return reviewJointJobs(snapshot.jobs)
}

if(process.argv[1] && pathToFileURL(process.argv[1]).href===import.meta.url){
  console.log('Windows Server 2025 | five minutes per app | one separate machine per session')
  console.log('Unverified first-run screens. Do not rank or treat as idle usage.')
  for(const [index,session] of sessions.entries()){
    console.log(`\nRun ${session.run}`)
    for(const p of replay(index).products){
      const s=p.overall
      console.log(`\n${p.product} ${p.version} | ${s.samples} intervals | ${p.logicalProcessors} logical processors`)
      console.log(`Median private RAM ${(s.medianPrivateWorkingSetBytes/1e6).toFixed(1)} MB`)
      console.log(`Mean CPU ${s.cpuPercentMachine.toFixed(3)}% of machine capacity (${s.cpuMs} ms CPU time)`)
      console.log(`${s.newProcesses} process starts | ${s.zeroTickIntervals} intervals with zero CPU ticks`)
    }
  }
}
