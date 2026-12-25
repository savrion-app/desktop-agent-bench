import {pathToFileURL} from 'node:url'
import {readInput} from './report.mjs'
import {releases} from './downloads.mjs'
import {sizeChart} from './size-chart.mjs'

const html=s=>s.replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;')
export function snapshot(data){
  const chart=sizeChart(data)
  if(data.rows.length!==releases.length)throw Error('Incorrect row count')
  const rows=releases.map(([repo,tag,asset])=>{
    const url='https://github.com/'+repo+'/releases/tag/'+tag
    const row=data.rows.find(r=>r.repo===repo&&r.tag===tag&&r.asset===asset&&r.release===url)
    if(!row)throw Error('Missing pinned release')
    return row
  }).sort((a,b)=>a.bytes-b.bytes)
  const links=rows.map(({repo,tag,asset,release,bytes})=>`
<li><div><a href="${html(release)}" rel="noreferrer">${html(repo)} ${html(tag)}</a>
<small>${html(asset)}</small></div><div><b>${(bytes/1e6).toFixed(2)} MB</b><small>${bytes.toLocaleString('en-US')} bytes</small></div></li>`).join('')
  return `<!doctype html>
<html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'">
<title>Windows downloads · Desktop agent benchmarks</title>
<style>
*{box-sizing:border-box}body{margin:0 auto;padding:clamp(16px,5vw,56px);max-width:1000px;background:#f4f7f9;color:#152c38;font:1rem/1.55 system-ui,sans-serif}
header{color:#006d70;font-weight:650}h1{font-size:clamp(2rem,5vw,3.8rem);letter-spacing:-.05em;line-height:1.04;margin:.25em 0}
h2{font-size:1.25rem}p{max-width:72ch}svg{width:100%;height:auto;display:block;margin:2rem 0;border-radius:16px}
ul{list-style:none;padding:0}li{display:flex;justify-content:space-between;align-items:center;gap:12px;flex-wrap:wrap;background:white;margin:6px 0;padding:14px 18px;border-radius:12px}
li div{min-width:0;overflow-wrap:anywhere}small{display:block;color:#445764}a{color:#005d65;text-underline-offset:.2em}b{font-variant-numeric:tabular-nums}footer{margin-top:2rem;color:#445764}
@media(max-width:880px){svg{display:none}}@media print{body{padding:0}svg{max-height:35vh}li{break-inside:avoid}}
</style>
<main><header>Desktop agent benchmarks · ${data.checkedAt.slice(0,10)} UTC</header>
<h1>Windows installer sizes</h1>
<p>One x64 setup file per release. This measures the initial download only. Shared runtimes and later downloads can change how much you need to install.</p>
${chart}
<h2>Check the source files</h2><ul>${links}</ul>
<p>One MB equals 1,000,000 bytes. Each link opens the release on GitHub. Products without a comparable standalone installer are excluded.</p>
<h2>What remains unmeasured</h2>
<p>Launch time, memory, CPU use and installed size require separate tests on the same hardware. These downloads cannot establish which app runs faster.</p>
<footer>Prepared by the Savrion team. Recheck with <code>node downloads.mjs</code> in the benchmark kit.</footer></main></html>`
}
if(process.argv[1]&&pathToFileURL(process.argv[1]).href===import.meta.url){
  try{process.stdout.write(snapshot(readInput(new URL('./downloads.json',import.meta.url))))}
  catch{console.error('Check the release snapshot against downloads.mjs.');process.exitCode=1}
}
