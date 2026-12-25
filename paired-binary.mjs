// One workload, condition and target delay. Call only for independent pairs.
function stream(seed) {
  let state = 2166136261
  for (const byte of Buffer.from(seed)) state = Math.imul(state ^ byte, 16777619)
  return () => {
    state = (state + 0x6d2b79f5) | 0
    let t = Math.imul(state ^ (state >>> 15), state | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 2 ** 32
  }
}

function arm(accepted, attempted) {
  return { accepted, attempted, rate: attempted ? accepted / attempted : null,
    // Solve (1 - upper)^attempted = 0.05 for the miss probability.
    zeroMissUpper95: attempted && accepted === attempted ? -Math.expm1(Math.log(0.05) / attempted) : null }
}

function describe(pairs) {
  const n = pairs.length
  let both = 0, neither = 0, aOnly = 0, bOnly = 0
  for (const {a,b} of pairs) {
    if (a && b) both++
    else if (a) aOnly++
    else if (b) bOnly++
    else neither++
  }
  return { n, a:arm(both+aOnly,n), b:arm(both+bOnly,n), both, neither, aOnly, bOnly,
    discordant:aOnly+bOnly, delta:n ? (bOnly-aOnly)/n : null }
}

/** B success fraction minus A. Resample matched outcomes separately in each order. */
export function pairedBinary(pairs, seed) {
  if (!Array.isArray(pairs) || !pairs.length) throw new TypeError('Expected a nonempty array of matched trials')
  if (typeof seed !== 'string' || !seed.trim()) throw new TypeError('Expected a nonempty text seed')
  for (const pair of pairs) {
    if (!pair || typeof pair !== 'object' || Array.isArray(pair) || Object.keys(pair).length !== 3 ||
        !['a','b','first'].every(key=>Object.hasOwn(pair,key)) ||
        typeof pair.a !== 'boolean' || typeof pair.b !== 'boolean' ||
        (pair.first !== 'a' && pair.first !== 'b')) {
      throw new TypeError('Each trial requires exactly boolean a and b and first equal to a or b')
    }
  }
  const overall = describe(pairs)
  const byFirst = { a:describe(pairs.filter(p=>p.first==='a')), b:describe(pairs.filter(p=>p.first==='b')) }
  const strata = [byFirst.a,byFirst.b]
  let withheld = null, ci95 = null
  if (strata.some(s=>s.n<2)) withheld = 'Need at least two independent pairs in each order'
  else if (strata.every(s=>[s.aOnly,s.bOnly,s.both+s.neither].includes(s.n))) {
    withheld = 'No within-order variation in paired differences'
  } else {
    const random = stream(seed), draws = 10_000
    const values = new Array(draws)
    for (let d=0; d<draws; d++) {
      let total = 0
      // Canonical pair order by difference: A-only, B-only, then tied pairs.
      // For a rate difference both types of tied pair contribute zero.
      for (const s of strata) {
        for (let i=0; i<s.n; i++) {
          const index = Math.floor(random()*s.n)
          if (index < s.aOnly) total--
          else if (index < s.discordant) total++
        }
      }
      values[d] = total / overall.n
    }
    values.sort((a,b)=>a-b)
    ci95 = [values[draws/40-1],values[39*draws/40-1]]
  }
  return { ...overall, byFirst, ci95, withheld }
}
