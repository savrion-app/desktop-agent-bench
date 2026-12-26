import {readResident,residentBatch} from './resident.mjs'
import {readJoint,jointBatch} from './joint.mjs'

const pins=new Map([
 ['savrion',['v0.2.0',14746427]],
 ['t3',['v0.1.17',438090624]],
 ['orca',['v1.4.323',274130608]]
])
function check(v){if(!v)throw Error('Rejected resident evidence')}
function one(lines,re){
  const found=lines.filter(x=>re.test(x))
  check(found.length===1)
  return found[0]
}
// Input arrays contain step messages after removing the timestamp only.
function extract({product,probe,synthetic,observation,control},joint=false){
  const [version,bytes]=pins.get(product)
  const signal=/^EX2 Windows (10\.0\.26100\.0) allocation=16777216 commitRise=(-?\d+) earlyRise=(-?\d+) touchRise=(-?\d+) releaseDrop=(-?\d+)$/
  const [,os,...raw]=one(probe,signal).match(signal)
  const rises=raw.map(Number)
  for(const [i,n] of rises.entries())check(Number.isSafeInteger(n) && Math.abs(n-(i===1?0:16777216))<=4194304)
  one(probe,/^PASS EX2 private working set touch and release$/)
  one(synthetic,/^PASS EX2 signal checks, changing roster, baseline exclusion, 10 rejected series$/)
  one(synthetic,/^PASS native synthetic job, 2 workers, \d+ console hosts, 3 samples, separate legacy observation$/)
  check(one(observation,/^Verified (savrion|t3|orca) /)==='Verified '+product+' '+version+', '+bytes+' bytes.')
  one(observation,/^Installer exit 0$/)
  one(observation,/^First root window observed after \d+ ms\. Input readiness unknown\.$/)
  if(joint){
    one(control,/^PASS joint synthetic CPU and private working set reference checks$/)
    one(control,/^PASS joint native control, 2 synthetic workers, 8 intervals, CPU and private working set corroborated$/)
  }
  const all=[...probe,...synthetic,...(joint?control:[]),...observation]
  for(const line of all){
    check(!/^(?:JOBPILOT|SURFACE|PANEL|CPUDIAG|FOLDER|Pilot incomplete|##\[error\])|\btruncat(?:ed|ing|ion)\b/i.test(line))
  }
  const line=one(all,/JOBPRIVATEWS|JOBJOINT/i)
  check(observation.includes(line))
  const report=joint?readJoint(line):readResident(line)
  check(report.product===product && report.os===os && report.complete)
  return line
}
export function reviewSuccessfulJobs(jobs){
  try{
    check(Array.isArray(jobs) && jobs.length===3)
    return residentBatch(jobs.map(job=>extract(job)))
  }catch{throw Error('Rejected resident evidence')}
}
export function reviewJointJobs(jobs){
  try{
    check(Array.isArray(jobs) && jobs.length===3)
    return jointBatch(jobs.map(job=>extract(job,true)))
  }catch{throw Error('Rejected joint evidence')}
}
