import { readFileSync, statSync } from 'node:fs'
import { pathToFileURL } from 'node:url'
import { readDiagnostic } from './cpu-reader.mjs'

const groups = {
  Job:'Whole job', Root:'Root process', SameImage:'Same executable', WebView:'WebView',
  Engine:'Engine', ConsoleHost:'Console host', Other:'Other processes', Residual:'Signed residual'
}
const keys = Object.keys(groups)
function ms(ticks) {
  const magnitude = ticks < 0n ? -ticks : ticks
  return (ticks < 0n ? '−' : '') + magnitude / 10000n + '.' + String(magnitude % 10000n).padStart(4,'0')
}

function flags(row) {
  if (!row.complete) return [
    row.observerFailure && 'Observer ' + row.observerFailure + ' at scan ' + row.observerIndex,
    row.diagnosticFailure && 'Diagnostic ' + row.diagnosticFailure + ' at scan ' + row.diagnosticIndex
  ].filter(Boolean).join(' · ')
  return [
    row.membershipChanged && 'Membership changed',
    row.counterMovedDuringScan && 'Counter moved during a scan',
    row.negativeIntervals > 0 && 'Negative intervals ' + row.negativeIntervals,
    row.ticks100ns.Residual !== 0n && 'Nonzero residual'
  ].filter(Boolean).join(' · ') || 'No flagged discrepancies'
}

function ranges(rows) {
  const limits = keys.map(key => rows.reduce(([low, high], r) => {
    const x = r.ticks100ns[key]
    return [x < low ? x : low, x > high ? x : high]
  }, [rows[0].ticks100ns[key], rows[0].ticks100ns[key]]))
  const left = limits.reduce((lo,[a]) => lo < a ? lo : a,0n)
  const right = limits.reduce((hi,[,b]) => hi > b ? hi : b,0n)
  // Only marker coordinates are rounded. Labels retain every reported tick.
  const pct = value => Number((value-left)*10000n / (right-left || 1n))/100
  return '<h2>Observed range by group</h2><p>Lowest and highest CPU time in milliseconds across every supplied run. The vertical tick marks zero on a shared scale.</p>' +
    '<div class="range">' + limits.map(([lo,hi],i) =>
      '<div class="row"><strong>' + groups[keys[i]] + '</strong><span class="values">' +
      (lo === hi ? ms(lo) : ms(lo) + ' to ' + ms(hi)) +
      '</span><span class="track" aria-hidden="true"><i style="left:' + pct(0n) +
      '%"></i><b style="left:' + pct(lo) + '%;right:' + (Math.round((100-pct(hi))*100)/100) +
      '%"></b></span></div>').join('') + '</div>'
}

function attempt(row,index) {
  const warning = row.complete ? row.uncertain ? 'Uncertain' : 'Complete' : 'Incomplete'
  const window = row.requestedIntervals > 0 && row.intervalMs > 0 ?
    row.requestedIntervals + ' × ' + row.intervalMs + ' ms requested' : 'Invalid window'
  return '<article><h3>Run ' + (index+1) + '<span class="' + (row.uncertain ? 'warning' : 'ok') +
    '">' + warning + '</span></h3><p>' + window + '<br>' + row.observedIntervals +
    ' observed · ' + row.attributedIntervals + ' attributed</p><p>' + flags(row) + '</p>' +
    (row.complete ? '<dl>' + keys.map(k => '<dt>' + groups[k] + '</dt><dd>' +
      ms(row.ticks100ns[k]) + ' ms</dd>').join('') + '</dl><p>Endpoint residual range<br>' +
      ms(row.ticks100ns.ResidualLow) + ' to ' + ms(row.ticks100ns.ResidualHigh) + ' ms</p>' :
      '<strong>CPU totals withheld</strong>') + '</article>'
}

const style = `
*{box-sizing:border-box}body{margin:0 auto;max-width:1100px;padding:4vw;background:#faf9fd;color:#211d36;font:16px/1.5 system-ui,sans-serif;font-variant-numeric:tabular-nums;overflow-wrap:anywhere}
header{font-weight:700;color:#5742a0;letter-spacing:.1em;font-size:.8rem}
h1{font-size:clamp(2rem,4vw,3rem);line-height:1.12;letter-spacing:-.04em;margin:.5rem 0}
h2{font-size:1.35rem;margin:2rem 0 .4rem}p{color:#56526b;max-width:78ch;margin:.5rem 0 1rem}
.warning{color:#8e2751}.ok{color:#136456}.notice{font-weight:650;margin-top:1.4rem}
.row{display:grid;grid-template-columns:10rem minmax(0,1fr) clamp(13rem,23vw,17rem);align-items:center;gap:1.5rem;padding:.65rem 0}
.values{grid-column:3;text-align:right}.track{position:relative;background:#e4e1f1;height:6px;grid-column:2;grid-row:1}
.track i,.track b,.track b:after,.track b:before{display:block;position:absolute}
.track i{height:20px;top:-7px;background:#84809b;width:1px}
.track b{height:100%;background:#7452ce}
.track b:before,.track b:after{content:'';border-radius:50%;height:12px;width:12px;background:#5636ac;top:-3px}
.track b:before{left:-6px}.track b:after{right:-6px}
.runs{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,18rem),1fr));gap:1rem}
article{background:white;border-radius:1rem;padding:1.15rem;break-inside:avoid}
h3{display:flex;justify-content:space-between;align-items:baseline;margin:0}h3 span{font-size:.9rem}
article p{font-size:.9rem}dl{display:grid;grid-template-columns:1fr 1fr;gap:.45rem}
dt:first-child,dd:nth-child(2){font-weight:700}dd{margin:0;text-align:right}
@media(max-width:740px){.row{grid-template-columns:1fr 1.25fr;gap:.6rem;font-size:.9rem}.values{grid-column:2}.track{grid-column:1/3;grid-row:2;margin:0 6px}}
@media print{.track{print-color-adjust:exact}body{padding:0}.range{break-inside:avoid}}
`

export function repeatView(raws) {
  if (!Array.isArray(raws) || raws.length < 2) throw Error('Expected multiple diagnostics')
  const rows = Array.from(raws,readDiagnostic)
  const same = rows.every(r => r.intervalMs === rows[0].intervalMs &&
    r.requestedIntervals === rows[0].requestedIntervals)
  const failed = rows.filter(r => !r.complete).length
  const uncertain = rows.filter(r => r.complete && r.uncertain).length
  const showRanges = same && !failed
  const status = [!same && 'Sampling windows differ.', failed && 'At least one run is incomplete.']
    .filter(Boolean).join(' ')
  const code = showRanges && !uncertain ? 0 : 2
  const html = `<!doctype html><html lang="en"><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none';style-src 'unsafe-inline'">
<title>Repeated Windows CPU observations</title><style>${style}</style>
<header>WINDOWS · CPU DIAGNOSTICS</header><h1>CPU time across runs</h1>
<p>For one application and condition. These records cannot verify the app, screen, machine or actual elapsed time. They cannot establish a ranking or a regression.</p>
<div class="notice ${code ? 'warning' : 'ok'}">${rows.length} submitted · ${uncertain} complete with uncertainty · ${failed} incomplete</div>
${showRanges ? ranges(rows) : '<p class="warning">' + status + ' Group ranges withheld.</p>'}
<h2>Runs in input order</h2><div class="runs">${rows.map(attempt).join('')}</div>
<h2>Reading the measurements</h2>
<p>The job total already includes the groups and signed residual. Group names are executable hints. Only processes seen at both ends of a sampling interval contribute to the groups.</p>
<p>The residual can reflect process changes or timing differences. Its endpoint range accounts only for counter movement in the first and last scans. Zero ticks can miss brief activity.</p>
<p>Requested intervals do not give measured elapsed time. No CPU percentages, paired comparisons or statistical conclusions are available here.</p></html>`
  return { code, comparable:false, showRanges, html }
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  try {
    const files = process.argv.slice(2)
    const ids = files.map(file => {
      const entry = statSync(file,{bigint:true})
      if (!entry.isFile()) throw Error()
      return String(entry.dev) + '/' + String(entry.ino)
    })
    if (files.length < 2 || new Set(ids).size !== files.length) throw Error()
    const decoder = new TextDecoder('utf-8',{fatal:true})
    const result = repeatView(files.map(file => decoder.decode(readFileSync(file))))
    process.stdout.write(result.html)
    process.exitCode = result.code
  } catch {
    console.error('Supply two or more separate CPU diagnostic files for one application.')
    process.exitCode = 1
  }
}
