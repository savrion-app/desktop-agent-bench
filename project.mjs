import { createHash } from 'node:crypto'
import { lstatSync, mkdirSync, writeFileSync } from 'node:fs'
import { isAbsolute, join, parse, sep } from 'node:path'
import { pathToFileURL } from 'node:url'

const usage = 'Usage: node project.mjs <absolute-path-to-a-new-scratch-folder>'
const pad = n => String(n).padStart(2, '0')

function* files() {
  yield ['README.md', '# Grid samples\n\nTen zones, each with ten rows.\n']
  for (let zone = 1; zone <= 10; zone++) {
    for (let row = 1; row <= 10; row++) {
      const key = pad(zone) + '-' + pad(row)
      const lines = ['// Grid row ' + key, 'export const cells = [']
      for (let i = 0; i < 32; i++) lines.push('  ' + (zone * 10000 + row * 100 + i) + ',')
      lines.push(']', '')
      yield ['src/zone-' + pad(zone) + '/row-' + key + '.js', lines.join('\n')]
    }
  }
  const lines = ['sample,area']
  for (let n = 1; n <= 1000; n++) lines.push(n + ',' + n * n)
  yield ['data/areas.csv', lines.join('\n') + '\n']
}

function checkParent(path) {
  const win = process.platform === 'win32'
  if (typeof path !== 'string' || !isAbsolute(path) || (win && !/^[a-z]:[\\/]/i.test(path))) throw Error(usage)
  const { root } = parse(path)
  const parts = path.slice(root.length).split(win ? /[\\/]/ : sep)
  if (parts.some(p => !p || p === '.' || p === '..' || p.toLowerCase() === '.git' ||
      (win && (/[<>:"|?*]|[. ]$/.test(p) || /^(con|prn|aux|nul|com\d|lpt\d)(\.|$)/i.test(p))))) throw Error(usage)
  let dir = root
  for (const part of parts) {
    const info = lstatSync(dir)
    if (!info.isDirectory() || info.isSymbolicLink()) throw Error('Use an existing parent without links.')
    if (lstatSync(join(dir, '.git'), { throwIfNoEntry: false })) throw Error('Choose a scratch path outside a Git project.')
    dir = join(dir, part)
  }
}

export function project(path) {
  checkParent(path)
  // Reserve the leaf exclusively. Even an empty existing directory is refused.
  mkdirSync(path, { mode: 0o700 })
  const digest = createHash('sha256')
  const dirs = new Set()
  let count = 0, bytes = 0
  for (const [name, text] of files()) {
    const parts = name.split('/')
    const leaf = parts.pop()
    let dir = path
    for (const part of parts) {
      dir = join(dir, part)
      if (!dirs.has(dir)) {
        mkdirSync(dir, { mode: 0o700 })
        dirs.add(dir)
      }
    }
    writeFileSync(join(dir, leaf), text, { flag: 'wx', mode: 0o600 })
    digest.update(name + '\0' + text + '\0')
    bytes += Buffer.byteLength(text)
    count++
  }
  return { version: 1, files: count, directories: dirs.size, bytes, sha256: digest.digest('hex') }
}

export function cli(args, out, err) {
  try {
    if (args.length !== 1) throw Error(usage)
    out(JSON.stringify(project(args[0])) + '\n')
    return 0
  } catch (e) {
    err((e.code === 'EEXIST' ? 'Destination exists. Choose a new scratch folder.' : e.code || e.message) + '\n')
    return 1
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  process.exitCode = cli(process.argv.slice(2), s => process.stdout.write(s), s => process.stderr.write(s))
}
