// node preflight.mjs [--scratch <absolute physical directory>] [--allow-windows-skip]
// Standalone capability probe. For a test subprocess, pass scratchEnvironment(root)
// as its env after preflight(root) succeeds. No parent shell changes are made.
import {spawnSync} from 'node:child_process'
import {linkSync,lstatSync,mkdtempSync,realpathSync,rmSync,symlinkSync,writeFileSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {isAbsolute,join,parse,sep} from 'node:path'
import {pathToFileURL} from 'node:url'

const windows = process.platform === 'win32'
const setup = 'Use a writable physical scratch folder outside Git with no linked ancestors.'
const capability = 'Scratch checks need Node 24, subprocesses, hard links and directory and file links.'
const reject = () => { throw Error(setup) }

function check(root) {
  if(typeof root !== 'string' || !isAbsolute(root) || (windows && !/^[a-z]:[\\/]/i.test(root))) reject()
  let dir = parse(root).root
  for(const name of root.slice(dir.length).split(windows ? /[\\/]/ : sep)) {
    if(!name || name === '.' || name === '..' || name.toLowerCase() === '.git' ||
      (windows && (/[<>:"|?*]|[. ]$/.test(name) || /^(con|prn|aux|nul|com\d|lpt\d)(\.|$)/i.test(name)))) reject()
    if(lstatSync(join(dir,'.git'),{throwIfNoEntry:false})) reject()
    dir = join(dir,name)
    if(!lstatSync(dir).isDirectory()) reject()
  }
  if(lstatSync(join(dir,'.git'),{throwIfNoEntry:false})) reject()
}

export function scratchEnvironment(root, base = process.env) {
  try { check(root) } catch { reject() }
  const env = {...base}
  if(windows) {
    for(const k of Object.keys(env)) if(/^(temp|tmp)$/i.test(k)) delete env[k]
    env.TMP = env.TEMP = root
  } else env.TMPDIR = root
  return env
}

export function preflight(root, {allowWindowsSkip = false} = {}) {
  let scratch
  try {
    root ??= realpathSync(tmpdir())
    check(root)
    scratch = mkdtempSync(join(root,'open-bench-probe-'))
  } catch { reject() }
  try {
    try {
      if(Number(process.versions.node.split('.')[0]) < 24) throw Error()
      const a = join(scratch,'sample'), b = join(scratch,'duplicate')
      writeFileSync(a,'synthetic',{flag:'wx',mode:0o600})
      linkSync(a,b)
      if(lstatSync(a).nlink !== 2) throw Error()
      const dir = mkdtempSync(join(scratch,'child-'))
      const alias = join(scratch,'alias')
      symlinkSync(dir,alias,windows?'junction':'dir')
      if(!lstatSync(alias).isSymbolicLink()) throw Error()
      const link = join(scratch,'file-link')
      let skipped = 0
      try {
        symlinkSync(a,link,'file')
        if(!lstatSync(link).isSymbolicLink()) throw Error()
      } catch(e) {
        if(!windows || !allowWindowsSkip || e.code !== 'EPERM') throw e
        skipped++
      }
      const env = scratchEnvironment(dir)
      const child = spawnSync(process.execPath,['-e',
        "process.exit(require('node:os').tmpdir()===process.cwd()?0:1)"],
        {cwd:dir,env,stdio:'ignore',timeout:15000,windowsHide:true})
      if(child.status !== 0 || child.error) throw Error()
      return {node:process.versions.node,os:process.platform,linksPassed:3-skipped,
        linksSkipped:skipped,subprocess:true}
    } finally {
      // Only our private, newly reserved directory. All links point inside it.
      rmSync(scratch,{recursive:true})
    }
  } catch { throw Error(capability) }
}

export function cli(args,out,err) {
  const options = args.slice()
  const root = options[0] === '--scratch' ? options.splice(0,2)[1] : undefined
  const allowWindowsSkip = options[0] === '--allow-windows-skip'
  if((args[0] === '--scratch' && !root) || options.length !== Number(allowWindowsSkip)) {
    err('Usage: node preflight.mjs [--scratch <absolute directory>] [--allow-windows-skip]\n')
    return 1
  }
  try {
    out(JSON.stringify(preflight(root,{allowWindowsSkip}))+'\n')
    return 0
  } catch(e) {
    err((e.message === setup ? setup : capability)+'\n')
    return 1
  }
}
if(process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href)
  process.exitCode = cli(process.argv.slice(2),s=>process.stdout.write(s),s=>process.stderr.write(s))
