// Generate a schedule only. No launches, timers or measurements.
import { pathToFileURL } from 'node:url'
import { plan } from './order.mjs'

export function schedule(rounds, seed, delays) {
  if (!Number.isSafeInteger(rounds) || rounds < 2 || rounds % 2)
    throw new RangeError('Give an even positive number of rounds per delay.')
  if (typeof seed !== 'string' || !seed || seed.trim() !== seed || /[\x00-\x1f\x7f]/.test(seed))
    throw new TypeError('Give a nonempty seed without surrounding whitespace or control characters.')
  if (!Array.isArray(delays) || delays.length < 2 ||
      !Array.from(delays).every(d => Number.isSafeInteger(d) && d >= 0) ||
      new Set(delays).size !== delays.length)
    throw new RangeError('Give at least two distinct whole, nonnegative millisecond delays.')

  const apps = ['a','b']
  const grid = delays.slice().sort((a,b) => a-b)
  const strata = grid.map(delayMs => ({delayMs, seed: seed + '/pair/' + delayMs}))
  const orders = new Map(strata.map(s => [s.delayMs, plan(rounds,s.seed,apps)]))
  const interleaveSeed = seed + '/grid'
  const waves = plan(rounds,interleaveSeed,grid.map(String))
  const pairs = waves.flatMap((wave,i) => wave.map((label,j) => ({
    pair: i * grid.length + j + 1,
    round: i + 1,
    delayMs: Number(label),
    order: orders.get(Number(label))[i]
  })))
  const cycle = grid.length * (grid.length % 2 ? 2 : 1)
  return {version:1, rounds, seed, apps, strata, interleaveSeed,
    delayCycle:cycle, completeDelayCycles:rounds % cycle === 0, pairs}
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [count, seed, ...args] = process.argv.slice(2)
  try {
    if (![count,...args].every(v => /^(0|[1-9]\d*)$/.test(v)))
      throw new Error('Use unsigned decimal integers for rounds and delays.')
    console.log(JSON.stringify(schedule(Number(count),seed,args.map(Number))))
  } catch (error) {
    console.error(error.message)
    console.error('Usage: node delays.mjs 20 host1-warm-01 500 750 1000 1250 1500')
    process.exitCode = 1
  }
}
