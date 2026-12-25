import { pathToFileURL } from 'node:url'

function trials(n) {
  if (!Number.isSafeInteger(n) || n < 1) throw new RangeError('Expected a positive safe integer trial count')
}

/** One arm, n independent attempts, all successful. */
export function zeroMissUpper95(n) {
  trials(n)
  return -Math.expm1(Math.log(0.05) / n)
}

/** Chance of one or more misses in one arm, given an assumed constant miss rate. */
export function probabilityOfMiss(n, missRate) {
  trials(n)
  if (!Number.isFinite(missRate) || missRate < 0 || missRate > 1) throw new RangeError('Expected a miss rate in [0,1]')
  return missRate === 0 ? 0 : -Math.expm1(n * Math.log1p(-missRate))
}

// First integer meeting the same numeric condition used in the report. The
// upper endpoint leaves room to round to even and count two launches per pair.
function minimum(meets) {
  let low = 1, high = 2 ** 52 - 2
  if (!meets(high)) throw new RangeError('Required balanced launch count exceeds safe integer precision')
  while (low < high) {
    const n = low + Math.floor((high - low) / 2)
    if (meets(n)) high = n
    else low = n + 1
  }
  return low
}

/** A fixed-size balanced two-arm plan. All inputs are fractions, never percentages. */
export function precision({target, missRate, chance}) {
  for (const [name,value] of Object.entries({target,missRate,chance})) {
    if (!Number.isFinite(value) || value <= 0 || value >= 1) throw new RangeError(name+' must be strictly between 0 and 1')
  }
  const forBound = minimum(n => zeroMissUpper95(n) <= target)
  // Compare small tails on the log scale so rounding the CDF to 1 cannot stop early.
  const forDetection = minimum(n => chance > 0.5
    ? n * Math.log1p(-missRate) <= Math.log1p(-chance)
    : probabilityOfMiss(n,missRate) >= chance)
  const pairs = 2 * Math.ceil(Math.max(forBound,forDetection) / 2)
  return { target, missRate, chance, forBound, forDetection, pairs, perOrder:pairs/2, launches:2*pairs,
    upper95IfZero:zeroMissUpper95(pairs), detectionProbability:probabilityOfMiss(pairs,missRate) }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    const args = process.argv.slice(2)
    if (args.length !== 3 || !args.every(x=>/^(?:\d+(?:\.\d+)?|\.\d+)(?:[eE][+-]?\d+)?$/.test(x))) {
      throw new Error('Usage: node precision.mjs TARGET ASSUMED_MISS_RATE DETECTION_CHANCE')
    }
    const [target,missRate,chance] = args.map(Number)
    console.log(JSON.stringify(precision({target,missRate,chance}),null,2))
  } catch (error) {
    console.error(error.message)
    process.exitCode = 1
  }
}
