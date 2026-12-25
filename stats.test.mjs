import assert from 'node:assert/strict'
import test from 'node:test'
import { paired, summarize } from './stats.mjs'

test('summary handles single values, repeats, numeric order and even medians', () => {
  assert.deepEqual(summarize([0]), { n: 1, median: 0, p95: 0, min: 0, max: 0 })
  const data = Object.freeze([20, 2, 1, 2, 4])
  assert.deepEqual(summarize(data), { n: 5, median: 2, p95: 20, min: 1, max: 20 })
  assert.equal(summarize([4, 1, 2, 10]).median, 3)
})

test('p95 uses nearest rank on and between exact boundaries', () => {
  const descending = n => Array.from({ length: n }, (_, i) => n - i)
  for (const [n, expected] of [[19, 19], [20, 19], [21, 20], [100, 95]]) {
    assert.equal(summarize(descending(n)).p95, expected)
  }
})

test('central averaging avoids overflow and unnecessary underflow', () => {
  for (const value of [Number.MAX_VALUE, Number.MIN_VALUE]) {
    assert.equal(summarize([value, value]).median, value)
  }
  const max = Number.MAX_VALUE
  assert.deepEqual(paired([max, max], [0, 0]), { n: 2, medianDelta: -max, ci95: [-max, -max] })
})

test('reject invalid, empty, sparse or unequal samples', () => {
  for (const data of [null, 1, '12', {}, [], Array(1), [NaN], [Infinity], [-Infinity], [-1], ['2'], [null], [1n]]) {
    assert.throws(() => summarize(data))
    assert.throws(() => paired([0], data))
    assert.throws(() => paired(data, [0]))
  }
  assert.throws(() => paired([1], [1, 2]), RangeError)
})

test('pairing precedes sorting and uses after minus before', () => {
  const before = Object.freeze([30, 10, 20])
  const after = Object.freeze([10, 20, 30])
  // Same marginal distributions, but pair differences are -20, 10, 10.
  assert.deepEqual(paired(before, after), { n: 3, medianDelta: 10, ci95: [-20, 10] })
  assert.deepEqual(paired(after, before), { n: 3, medianDelta: -10, ci95: [-10, 20] })
  assert.deepEqual(paired([8, 2], [4, 3]), { n: 2, medianDelta: -1.5, ci95: [-4, 1] })
})

test('one pair and a constant paired improvement collapse to points', () => {
  assert.deepEqual(paired([2], [2]), { n: 1, medianDelta: 0, ci95: [0, 0] })
  assert.deepEqual(paired([8, 100, 5], [6, 98, 3]), { n: 3, medianDelta: -2, ci95: [-2, -2] })
})

test('bootstrap uses interior percentiles and is deterministic across other calls', () => {
  const base = Array(101).fill(50)
  const changed = base.map((_, i) => i)
  const result = paired(base, changed)
  assert.equal(result.medianDelta, 0)
  const [lo, hi] = result.ci95
  assert(lo > -15 && lo < -5 && hi > 5 && hi < 15)
  paired([2, 4], [3, 10])
  assert.deepEqual(paired(base, changed), result)
})
