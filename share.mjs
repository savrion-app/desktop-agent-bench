// Export report input from a private timing log. Explicitly approve only a public seed.

import { pathToFileURL } from 'node:url'
import { readInput, report } from './report.mjs'

const categories = new Map([
  ['timeout','timeout'], ['timed out','timeout'], ['crash','crash'], ['crashed','crash'],
  ['missing-input','missing-input'], ['lost input','missing-input'], ['wrong target','wrong-target'],
  ['wrong-target','wrong-target'], ['interference','interference'],
  ['harness','harness'], ['harness failure','harness'], ['withheld','withheld'],
])

function aliases(prefix) {
  const values = new Map()
  return value => {
    if (!values.has(value)) values.set(value,prefix + (values.size + 1))
    return values.get(value)
  }
}

export function share(data, approvedSeed) {
  if (typeof approvedSeed !== 'string' || !/^[a-zA-Z0-9][a-zA-Z0-9_-]*$/.test(approvedSeed)
      || data?.seed !== approvedSeed) {
    throw new Error('Provide the exact approved public study seed using letters, digits, underscores or hyphens.')
  }
  let source
  try { source = report(data) }
  catch { throw new Error('Invalid timing input. Check REPORT.md.') }
  // Match declared order first. Unscheduled names and mixed conditions keep
  // distinct aliases so an invalid schedule cannot accidentally become eligible.
  const app = aliases('app-'), condition = aliases('condition-')
  return {
    workload:'workload-1', condition:condition(source.condition),
    comparable:source.comparable, seed:approvedSeed, apps:source.apps.map(app), rounds:source.rounds,
    runs:source.runs.map(row => ({
      round:row.round, app:app(row.app), condition:condition(row.condition),
      ...(Object.hasOwn(row,'failure')
        ? {failure:categories.get(row.failure.toLowerCase()) ?? 'other'}
        : {ms:row.ms}),
    })),
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [file,flag,seed] = process.argv.slice(2)
  if (process.argv.length !== 5 || flag !== '--approve-public-seed') {
    console.error('Usage: node share.mjs FILE.json --approve-public-seed SEED (use - for stdin)')
    process.exitCode = 1
  } else {
    try {
      const data = readInput(file)
      console.log(JSON.stringify(share(data,seed),null,2))
    } catch {
      console.error('Export refused. Check the timing file and the exact approved public seed.')
      process.exitCode = 1
    }
  }
}
