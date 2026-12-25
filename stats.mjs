// Descriptive statistics for repeated measurements. All outputs use the input units.
const ascending = (a, b) => a - b

function samples(values) {
  if (!Array.isArray(values)) throw new TypeError('Expected an array of measurements')
  if (!values.length) throw new RangeError('At least one measurement is required')
  for (const x of values) {
    if (!Number.isFinite(x) || x < 0) throw new RangeError('Measurements must be finite nonnegative numbers')
  }
}

function middle(sorted) {
  const i = Math.floor(sorted.length / 2)
  if (sorted.length % 2) return sorted[i]
  const a = sorted[i - 1], b = sorted[i]
  const sum = a + b
  return Number.isFinite(sum) ? sum / 2 : a / 2 + b / 2
}

/** Nonempty numeric array. Even medians average both central values. p95 uses nearest rank. */
export function summarize(numbers) {
  samples(numbers)
  const sorted = numbers.slice().sort(ascending)
  const n = sorted.length
  return { n, median: middle(sorted), p95: sorted[Math.ceil(95 * n / 100) - 1], min: sorted[0], max: sorted[n - 1] }
}

// Mulberry32, with a fresh seed per call for repeatable resampling.
function generator() {
  let state = 0x7ab542f1
  return () => {
    state = (state + 0x6d2b79f5) | 0
    let t = Math.imul(state ^ (state >>> 15), state | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 2 ** 32
  }
}

/**
 * Pair runs by index before sorting. medianDelta is the median of after[i] - before[i].
 * Negative means a decrease. ci95 is [lower, upper] from the nearest-rank 2.5th
 * and 97.5th percentiles of 10,000 bootstrap medians, sampling pairs with replacement.
 *
 * Assumes independent, representative pairs. Serial correlation, thermal drift and
 * timing order can bias the result. Tiny or tied samples can give misleadingly narrow
 * intervals, including a single point for n=1. A fixed seed makes estimates repeatable,
 * without guaranteeing 95% coverage. This is intended for small repeated-run datasets.
 */
export function paired(before, after) {
  samples(before)
  samples(after)
  const n = before.length
  if (n !== after.length) throw new RangeError('Expected equally many before and after measurements')
  const deltas = after.map((x, i) => x - before[i])
  const medianDelta = middle(deltas.slice().sort(ascending))
  const random = generator()
  const draws = 10_000
  const medians = new Array(draws), sample = new Array(n)
  for (let b = 0; b < draws; b++) {
    for (let i = 0; i < n; i++) sample[i] = deltas[Math.floor(random() * n)]
    medians[b] = middle(sample.sort(ascending))
  }
  medians.sort(ascending)
  return { n, medianDelta, ci95: [medians[draws / 40 - 1], medians[39 * draws / 40 - 1]] }
}
