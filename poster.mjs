// node poster.mjs > poster.svg
import { pathToFileURL } from 'node:url'
import { readInput } from './report.mjs'
import { releases } from './downloads.mjs'

const names = new Map([['savrion-app/savrion', 'Savrion'], ['pingdotgg/t3code', 'T3 Code'], ['stablyai/orca', 'Orca']])
const mb = bytes => (bytes / 1e6).toFixed(2)
const exact = bytes => bytes.toLocaleString('en-US') + ' bytes'

// The graphic uses the same pinned release identities as the download collector.
function measurements({ metric, checkedAt, rows }) {
  if (metric !== 'Windows x64 installer bytes' || !Array.isArray(rows) || rows.length !== names.size ||
      typeof checkedAt !== 'string' || new Date(checkedAt).toISOString() !== checkedAt)
    throw Error('Expected the dated Windows x64 installer snapshot')
  return releases.map(([repo, tag, asset]) => {
    const row = rows.find(r => r.repo === repo && r.tag === tag && r.asset === asset &&
      r.release === 'https://github.com/' + repo + '/releases/tag/' + tag)
    if (!row || !names.has(repo) || !Number.isSafeInteger(row.bytes) || row.bytes <= 0)
      throw Error('Expected a positive byte count for each pinned release')
    return { name: names.get(repo), tag, bytes: row.bytes }
  }).sort((a,b) => a.bytes - b.bytes)
}

// The small mark follows Savrion's 20-unit planet and violet palette.
const artwork = `<defs>
  <linearGradient id="sky" x2=".95" y2="1"><stop stop-color="#161735"/><stop offset=".58" stop-color="#0a0e22"/><stop offset="1" stop-color="#15132e"/></linearGradient>
  <radialGradient id="halo"><stop stop-color="#ac8dff"/><stop offset=".19" stop-color="#7947fe"/><stop offset=".52" stop-color="#4727bb" stop-opacity=".48"/><stop offset="1" stop-color="#282472" stop-opacity="0"/></radialGradient>
  <radialGradient id="planet" cx=".62" cy=".73" r=".75"><stop stop-color="#0d0e25"/><stop offset=".56" stop-color="#19164c"/><stop offset=".8" stop-color="#4f2dc5"/><stop offset=".96" stop-color="#ae94ff"/><stop offset="1" stop-color="#f8eeff"/></radialGradient>
  <radialGradient id="logo" cx=".79" cy=".13" r="1"><stop stop-color="#F1EBFF"/><stop offset=".28" stop-color="#B8A0FF"/><stop offset=".62" stop-color="#7A4DFF"/><stop offset="1" stop-color="#2E1590"/></radialGradient>
  <mask id="cut"><circle cx="10" cy="10" r="8.7" fill="white"/><path d="M.5 15.5C8 14.8 14.2 9.2 15.6 .5" fill="none" stroke="black" stroke-width="2.1"/></mask>
  <linearGradient id="ring"><stop stop-color="#c1b2ff" stop-opacity=".1"/><stop offset=".48" stop-color="#fff"/><stop offset="1" stop-color="#c5afff" stop-opacity=".35"/></linearGradient>
</defs>
<rect width="1600" height="900" fill="url(#sky)"/>
<ellipse cx="1304" cy="66" rx="694" ry="434" fill="url(#halo)"/>
<g transform="translate(1305 131) scale(.83) rotate(-18)">
  <g stroke="url(#ring)" fill="none"><ellipse rx="400" ry="85"/><ellipse rx="311" ry="63" stroke-width="2"/></g>
  <circle r="126" fill="url(#planet)"/>
  <path d="M-311 0a311 63 0 0 0 622 0M-400 0a400 85 0 0 0 800 0" fill="none" stroke="url(#ring)" stroke-width="2"/>
  <circle cx="-253" cy="37" r="7" fill="#e1dcff"/>
</g>
<g fill="#e3d9ff"><circle cx="1087" cy="82" r="2"/><circle cx="1490" cy="194" r="2.5"/><circle cx="1018" cy="144" r="1.5"/><circle cx="951" cy="94" r="1.5"/><circle cx="1439" cy="241" r="1.5"/></g>
<g transform="translate(86 61) scale(2.6)"><circle cx="10" cy="10" r="8.7" fill="url(#logo)" mask="url(#cut)"/></g>`

export function poster(data) {
  const rows = measurements(data)
  const date = new Date(data.checkedAt).toLocaleDateString('en-GB', { day:'numeric', month:'short', year:'numeric', timeZone:'UTC' })
  const raw = rows.at(-1).bytes / 5e6
  const magnitude = 10 ** Math.floor(Math.log10(raw))
  const step = [1, 2, 5, 10].find(n => n * magnitude >= raw) * magnitude
  const axis = Array.from({length:6}, (_, i) => {
    const x = 340 + i * 172
    return `<path d="M${x} 317V727" stroke="#cbcafa" stroke-opacity="${i ? .16 : .55}"/>
    <text x="${x}" y="302" text-anchor="middle" fill="#c4c6e0" font-size="23">${step * i}${i === 5 ? ' MB' : ''}</text>`
  })
  const bars = rows.map(({ name, tag, bytes }, i) => {
    const width = 860 * bytes / (5e6 * step)
    return `<g transform="translate(0 ${388 + i * 134})">
    <text x="90" y="0" font-size="38" font-weight="600" letter-spacing="-1">${name}</text>
    <text x="91" y="36" font-size="24" fill="#b9bbda">${tag}</text>
    <rect x="340" y="-19" width="${width}" height="42" rx="3" fill="#d0ccff"/>
    <text x="1510" y="0" text-anchor="end" font-size="42" font-weight="600" letter-spacing="-1">${mb(bytes)} MB</text>
    <text x="1510" y="36" text-anchor="end" font-size="23" fill="#b9bbda">${exact(bytes)}</text>
  </g>`
  })
  return `<svg xmlns="http://www.w3.org/2000/svg" width="1600" height="900" viewBox="0 0 1600 900" lang="en" role="img" aria-labelledby="title" aria-describedby="description" font-family="Segoe UI, sans-serif" fill="#fafaff">
<title id="title">Windows x64 installer download size</title>
<desc id="description">GitHub release assets checked ${date} UTC. ${rows.map(r => r.name + ' ' + r.tag + ', ' + exact(r.bytes)).join('. ')}. One MB equals one million bytes.</desc>
${artwork}
<text x="149" y="100" font-size="37" font-weight="600" letter-spacing="-1.2">Savrion</text>
<path d="M302 71v33" stroke="#716d98"/>
<text x="333" y="97" font-size="25" fill="#c9c3f6" font-weight="600" letter-spacing="3">WINDOWS x64</text>
<text x="86" y="208" font-size="83" font-weight="650" letter-spacing="-3.6">Installer download size</text>
${axis.join('\n')}
${bars.join('\n')}
<path d="M90 774H1510" stroke="#454562"/>
<g fill="#c4c6e0" font-size="24">
  <text x="90" y="836">GitHub release assets  ·  Checked ${date} UTC</text>
  <text x="1510" y="836" text-anchor="end">1 MB = 1,000,000 bytes</text>
</g>
</svg>\n`
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url)
  process.stdout.write(poster(readInput(new URL('./downloads.json', import.meta.url))))
