// node order.mjs 20 seed Savrion T3 Orca Codex
// One row per round. Balance applies within rows, excluding overnight/between-round transitions.
import { pathToFileURL } from 'node:url'

function randomFor(seed) {
  // Deterministic FNV-1a seed and Mulberry32 stream for reproducible shuffles.
  let state = 2166136261
  for (const byte of Buffer.from(seed)) state = Math.imul(state ^ byte, 16777619)
  return () => {
    state = (state + 0x6d2b79f5) >>> 0
    let x = Math.imul(state ^ (state >>> 15), state | 1)
    x ^= x + Math.imul(x ^ (x >>> 7), x | 61)
    return ((x ^ (x >>> 14)) >>> 0) / 4294967296
  }
}

function shuffled(items, random) {
  const copy = items.slice()
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1))
    ;[copy[i], copy[j]] = [copy[j], copy[i]]
  }
  return copy
}

export function plan(rounds, seed, apps) {
  if (!Number.isSafeInteger(rounds) || rounds < 1) throw new RangeError('Rounds must be a positive safe integer.')
  if (typeof seed !== 'string' || !seed.trim()) throw new TypeError('Give a nonempty seed.')
  if (!Array.isArray(apps) || apps.length < 2) throw new TypeError('Give at least two apps.')
  const names = new Set()
  for (const app of apps) {
    if (typeof app !== 'string' || !app || app.trim() !== app || /[\x00-\x1f\x7f]/.test(app)) {
      throw new TypeError('App names must be nonempty text without surrounding whitespace or control characters.')
    }
    const key = app.normalize('NFC').toLowerCase()
    if (names.has(key)) throw new TypeError('Give distinct app names.')
    names.add(key)
  }
  const n = apps.length, random = randomFor(seed)
  const indices = Array.from({ length:n }, (_, i) => i)
  // Williams rows start 0, 1, n-1, 2, n-2, ... and shift labels modulo n.
  // Odd sizes also need the reverse square to balance ordered pairs.
  const base = indices.map(i => i === 0 ? 0 : i % 2 ? (i + 1) / 2 : n - i / 2)
  const rows = []
  while (rows.length < rounds) {
    const labels = shuffled(apps, random)
    const halves = n % 2 ? shuffled([base, base.slice().reverse()], random) : [base]
    for (const half of halves) {
      for (const shift of shuffled(indices, random)) {
        rows.push(half.map(i => labels[(i + shift) % n]))
        if (rows.length === rounds) return rows
      }
    }
  }
  return rows
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [count, seed, ...apps] = process.argv.slice(2)
  try {
    if (!/^[1-9]\d*$/.test(count ?? '')) throw new Error('Give rounds as a positive decimal integer.')
    console.log(JSON.stringify(plan(Number(count), seed, apps)))
  } catch (error) {
    console.error(error.message)
    console.error('Usage: node order.mjs 20 seed Savrion T3 Orca Codex')
    process.exitCode = 1
  }
}
