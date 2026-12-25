import { pathToFileURL } from 'node:url'
import { releases } from './downloads.mjs'
import { readInput } from './report.mjs'

const names = new Map([
  ['savrion-app/savrion', 'Savrion'],
  ['stablyai/orca', 'Orca'],
  ['pingdotgg/t3code', 'T3 Code']
])

// Portrait release graphic. Keep the same zero baseline and byte scale for every bar.
export function mobile({ metric, checkedAt, rows }) {
  if (metric !== 'Windows x64 installer bytes' || !Array.isArray(rows) || rows.length !== 3 ||
      typeof checkedAt !== 'string' || new Date(checkedAt).toISOString() !== checkedAt)
    throw Error('Expected three dated Windows x64 downloads')
  const items = releases.map(([repo, tag, asset]) => {
    const row = rows.find(r => r.repo === repo && r.tag === tag && r.asset === asset &&
      r.release === 'https://github.com/' + repo + '/releases/tag/' + tag)
    if (!row || !names.has(repo) || !Number.isSafeInteger(row.bytes) || row.bytes <= 0 ||
        row.bytes > 1e9 || !/^v\d+\.\d+\.\d+$/.test(tag)) throw Error('Check pinned installer and chart range')
    return { name: names.get(repo), tag, bytes: row.bytes, exact: row.bytes.toLocaleString('en-US') + ' bytes' }
  }).sort((a,b) => a.bytes - b.bytes)
  const date = new Date(checkedAt).toLocaleDateString('en-GB', { day:'numeric', month:'short', year:'numeric', timeZone:'UTC' })
  const limit = items.at(-1).bytes <= 500e6 ? 500 : 1000
  const ink = '#16171A', violet = '#6A4FE8', muted = '#525362'
  const out = [
    '<svg xmlns="http://www.w3.org/2000/svg" width="1080" height="1350" viewBox="0 0 1080 1350" lang="en" role="img" aria-labelledby="heading" aria-describedby="description" font-family="Segoe UI, sans-serif" fill="'+ink+'" style="font-variant-numeric:tabular-nums">',
    '<title id="heading">Windows x64 installer downloads</title>',
    '<desc id="description">GitHub release assets on '+date+' UTC. '+items.map(i=>i.name+' '+i.tag+', '+i.exact).join('. ')+'. Initial download only.</desc>',
    '<rect width="1080" height="1350" fill="#FCFBFF"/>'
  ]
  function text(x,y,value,size,weight=400,color=ink,spacing=0,end=false) {
    out.push(`<text x="${x}" y="${y}" font-size="${size}" font-weight="${weight}" fill="${color}" letter-spacing="${spacing}" text-anchor="${end==='middle'?'middle':end?'end':'start'}">${value}</text>`)
  }
  text(66,86,'SAVRION',35,700,violet,4)
  text(1014,86,date+' UTC',34,500,muted,0,true)
  out.push('<path d="M66 126H1014" stroke="#D8D6E4" stroke-width="2"/>')
  text(60,240,'Windows x64',110,700,ink,-6)
  text(60,357,'installer sizes',110,700,violet,-6)
  out.push('<g transform="translate(901 255)"><path fill="#C5B9FF" d="M-104 52 0 6 104 52 0 98Z"/><path fill="#E5DFFF" d="M-104 28 0-18 104 28 0 74Z"/><path fill="#6A4FE8" d="M-104 4 0-42 104 4 0 50Z"/><path d="M0-94V6M-32-26 0 6 32-26" stroke="#FCFBFF" stroke-width="29" fill="none"/><path d="M0-94V6M-32-26 0 6 32-26" stroke="#16171A" stroke-width="17" fill="none"/></g>')
  text(66,435,'Initial download per setup file',44,400,muted,-1)
  items.forEach(({name,tag,bytes,exact},i)=>{
    const y = 552 + 203*i
    text(66,y,name,62,700,ink,-2)
    text(1014,y,(bytes/1e6).toFixed(2)+' MB',60,700,ink,-2,true)
    text(66,y+57,tag,38,500,muted)
    text(1014,y+57,exact,38,500,muted,0,true)
    out.push(`<rect x="66" y="${y+80}" width="948" height="38" fill="#E8E5F4"/>`,
      `<rect class="bar" x="66" y="${y+80}" width="${948*bytes/(limit*1e6)}" height="38" fill="${violet}"/>`)
  })
  for(let i=0;i<=5;i++){
    const x=66+948*i/5
    out.push(`<path d="M${x} 1094v13" stroke="#868398" stroke-width="3"/>`)
    text(x,1152,i*limit/5+(i===5?' MB':''),34,500,muted,0,i===5?true:i===0?false:'middle')
  }
  out.push('<path d="M66 1198H1014" stroke="#D8D6E4" stroke-width="2"/>')
  text(66,1260,'Source · GitHub release assets',37,600)
  text(66,1310,'1 MB = 1,000,000 bytes',35,400,muted)
  return out.join('\n')+'\n</svg>\n'
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  try { process.stdout.write(mobile(readInput(new URL('./downloads.json', import.meta.url)))) }
  catch { console.error('Check the pinned installer data.'); process.exitCode = 1 }
}
