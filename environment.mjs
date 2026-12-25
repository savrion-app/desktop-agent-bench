// Opt in with node environment.mjs --collect cache=warm profile=returning power=ac
// Fixed manual labels are self-reported. Matching coarse values cannot prove identical hosts.
import { platform, release, arch, availableParallelism, totalmem } from 'node:os'
import { pathToFileURL } from 'node:url'

const choices = {
  cache: ['cold','warm'],
  profile: ['fresh','returning'],
  power: ['ac','battery'],
  mode: ['balanced','performance','saver'],
  desktop: ['physical','virtual'],
  motion: ['standard','reduced'],
}
const usage = ['node environment.mjs --collect [key=value ...]',
  ...Object.entries(choices).map(([key,values]) => key + '=' + values.join('|')),
  'Omitted conditions are unknown. No host information is read without --collect.'
].join('\n')

function readHost() {
  return {
    platform:platform(), release:release(), arch:arch(),
    parallelism:availableParallelism(), bytes:totalmem(), node:process.versions.node,
  }
}

function version(value) {
  // Drop build tags, which can include a local distribution or machine name.
  return typeof value === 'string' ? /^\d{1,5}\.\d{1,5}(?:\.\d{1,5})?(?!\d)/.exec(value)?.[0] ?? null : null
}

export function environment(args = [], read = readHost) {
  if (!Array.isArray(args) || args[0] !== '--collect') throw new Error(usage)
  const supplied = new Map()
  for (const arg of args.slice(1)) {
    const pair = typeof arg === 'string' ? arg.split('=') : []
    const [key,value] = pair
    if (pair.length !== 2 || !Object.hasOwn(choices,key) || !choices[key].includes(value) || supplied.has(key)) {
      throw new Error(usage)
    }
    supplied.set(key,value)
  }
  const input = read()
  const known = (value,list) => list.includes(value) ? value : 'other'
  return {
    schema:1,
    os:known(input.platform,['win32','linux','darwin','freebsd','openbsd','netbsd','aix','sunos','android']),
    osRelease:version(input.release),
    arch:known(input.arch,['x64','arm64','ia32','arm','ppc64','riscv64','s390x','loong64','mips','mipsel']),
    availableParallelism:Number.isSafeInteger(input.parallelism) && input.parallelism > 0 ? input.parallelism : null,
    memoryGiBRounded:Number.isSafeInteger(input.bytes) && input.bytes > 0 ? Math.round(input.bytes / 2**30) : null,
    node:version(input.node),
    manual:Object.fromEntries(Object.keys(choices).map(key=>[key,supplied.get(key) ?? 'unknown'])),
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const args = process.argv.slice(2)
  if (!args.length || args[0] === '--help') console.log(usage)
  else {
    try {
      console.log(JSON.stringify(environment(args),null,2))
    } catch (error) {
      console.error(error.message === usage ? usage : 'Could not collect the environment summary.')
      process.exitCode = 1
    }
  }
}
