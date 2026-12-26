import {readResident,residentBatch} from './resident.mjs'
import {readJoint,jointBatch} from './joint.mjs'
import {parseInput} from './report.mjs'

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
function extract({product,probe,synthetic,observation,control},joint=false,draft=false){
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
  if(!draft) one(observation,/^First root window observed after \d+ ms\. Input readiness unknown\.$/)
  if(joint){
    one(control,/^PASS joint synthetic CPU and private working set reference checks$/)
    one(control,/^PASS joint native control, 2 synthetic workers, 8 intervals, CPU and private working set corroborated$/)
  }
  const all=[...probe,...synthetic,...(joint?control:[]),...observation]
  for(const line of all){
    check(!/^(?:JOBPILOT|SURFACE|PANEL|CPUDIAG|FOLDER|Pilot incomplete|##\[error\])|\btruncat(?:ed|ing|ion)\b/i.test(line))
  }
  if(draft){
    check(product==='savrion'||product==='t3')
    check(!all.some(x=>/JOBPRIVATEWS|JOBJOINT|First root window observed/.test(x)))
    const scan=one(observation,/^WINDOWSCAN /)
    const w=parseInput(scan.slice(11))
    check(w.product===product && w.version===version && w.os===os &&
      w.observation.Outcome==='observed' && w.observation.Cutoff===false &&
      Number.isFinite(w.observation.ConfirmedMs) && w.observation.ConfirmedMs>0)
    const line=one(all,/^DRAFTIDLE /)
    const t3=product==='t3'
    const marker=one(observation,/^(T3)?DRAFT /)
    check(marker===(t3?'T3DRAFT scratch':'DRAFT local')+
      ' value retained and cleared, keyboard and persistence unverified')
    check(observation.indexOf(line)>observation.indexOf(scan) && observation.indexOf(marker)>observation.indexOf(line))
    const d=parseInput(line.slice(10))
    check(d.schema==='draft-idle-v1' && d.comparable===false && d.editorRechecked===true &&
      d.scratchProject===t3 && d.forcedAccessibility===t3 && d.settleSeconds===150)
    const m=readJoint('JOBJOINT '+JSON.stringify(d.measurement))
    check(m.product===product && m.os===os && m.complete && m.intervalMs===5000)
    return {...m,scratchProject:t3,forcedAccessibility:t3,editorRechecked:true}
  }
  check(!all.some(x=>/^DRAFTIDLE /.test(x)))
  const line=one(all,/JOBPRIVATEWS|JOBJOINT/i)
  check(observation.includes(line))
  const report=joint?readJoint(line):readResident(line)
  check(report.product===product && report.os===os && report.complete)
  return line
}
export function reviewDraftJob(job){
  try{return extract(job,true,true)}catch{throw Error('Rejected draft evidence')}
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
