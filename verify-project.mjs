import { createHash } from 'node:crypto'
import { closeSync, constants, fstatSync, lstatSync, openSync, readSync, readdirSync } from 'node:fs'
import { isAbsolute, join, parse, sep } from 'node:path'
import { pathToFileURL } from 'node:url'

// Version 1, independent of project.mjs. Use an idle private scratch tree.
// Node cannot pin every ancestor against concurrent directory replacement.
const digest = '3a8a9cc2b4530c4c31f9f33b484a395dce0b399f4dea69a6e5d58938149f7125'
const fail = () => { throw Error('Cannot verify an unchanged version 1 scratch project.') }
function expected() {
  const files = new Map([['README.md', '# Grid samples\n\nTen zones, each with ten rows.\n']])
  for (let i = 0; i < 100; ++i) {
    const z = String(Math.floor(i / 10) + 1).padStart(2, '0')
    const key = z + '-' + String(i % 10 + 1).padStart(2, '0')
    const start = Number(key.replace('-', '')) * 100
    const values = Array.from({length: 32}, (_, k) => '  ' + (start + k) + ',\n').join('')
    files.set('src/zone-' + z + '/row-' + key + '.js', '// Grid row ' + key + '\nexport const cells = [\n' + values + ']\n')
  }
  let table = 'sample,area\n'
  for (let i = 1; i <= 1000; i++) table += i + ',' + i ** 2 + '\n'
  files.set('data/areas.csv', table)
  return files
}

function checkPath(path) {
  const windows = process.platform === 'win32'
  if (typeof path !== 'string' || !isAbsolute(path) || (windows && !/^[a-z]:[\\/]/i.test(path))) fail()
  let dir = parse(path).root
  const parts = path.slice(dir.length).split(windows ? /[\\/]/ : sep)
  for (const part of parts) {
    if (!part || part === '.' || part === '..' || part.toLowerCase() === '.git' ||
        (windows && (/[<>:"|?*]|[. ]$/.test(part) || /^(con|prn|aux|nul|com\d|lpt\d)(\.|$)/i.test(part)))) fail()
    if (lstatSync(join(dir, '.git'), {throwIfNoEntry:false})) fail()
    dir = join(dir, part)
    if (!lstatSync(dir).isDirectory()) fail()
  }
}

function inspect(path) {
  checkPath(path)
  const files = expected()
  const directories = new Map([['', new Set()]])
  for (const name of files.keys()) {
    let dir = ''
    for (const part of name.split('/')) {
      directories.get(dir).add(part)
      dir = dir ? dir + '/' + part : part
      if (dir !== name && !directories.has(dir)) directories.set(dir, new Set())
    }
  }
  // Parents appear before children. Only enter directory names from the specification.
  for (const [dir, allowed] of directories) {
    const folder = join(path, dir)
    if (!lstatSync(folder).isDirectory()) fail()
    const names = readdirSync(folder)
    if (names.length !== allowed.size || names.some(n => !allowed.has(n))) fail()
  }
  const hash = createHash('sha256')
  let bytes = 0
  for (const [name, text] of files) {
    const file = join(path, name)
    const want = Buffer.from(text)
    const before = lstatSync(file, {bigint:true})
    if (!before.isFile() || before.nlink !== 1n || before.size !== BigInt(want.length)) fail()
    const fd = openSync(file, constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0) | (constants.O_NONBLOCK ?? 0))
    try {
      const current = fstatSync(fd, {bigint:true})
      if (!current.isFile() || current.nlink !== 1n || current.dev !== before.dev ||
          current.ino !== before.ino || current.size !== before.size) fail()
      const got = Buffer.alloc(want.length + 1)
      let n = 0
      while (n < got.length) {
        const used = readSync(fd, got, n, got.length - n, n)
        if (!used) break
        n += used
      }
      if (!got.subarray(0,n).equals(want)) fail()
      hash.update(name + '\0').update(got.subarray(0,n)).update('\0')
      bytes += n
    } finally { closeSync(fd) }
  }
  const sha256 = hash.digest('hex')
  if (sha256 !== digest || bytes !== 43915) fail()
  return {version:1, files:files.size, directories:directories.size - 1, bytes, sha256}
}

export function verifyProject(path) {
  try { return inspect(path) } catch { fail() }
}

export function cli(args, out, err) {
  if (args.length !== 1) {
    err('Usage: node verify-project.mjs <absolute-path-to-generated-project>\n')
    return 1
  }
  try {
    out(JSON.stringify(verifyProject(args[0])) + '\n')
    return 0
  } catch {
    err('Project verification failed. Use an unchanged version 1 scratch folder without links.\n')
    return 1
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  process.exitCode = cli(process.argv.slice(2), s => process.stdout.write(s), s => process.stderr.write(s))
}
