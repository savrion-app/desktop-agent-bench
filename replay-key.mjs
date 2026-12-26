import { readFileSync } from 'node:fs'
import assert from 'node:assert/strict'

// One successful receipt per completed trial. Exclusions are in OBSERVATIONS.md.
for (const [run, products] of [
  ['51891230923', ['savrion']],
  ['51891632549', ['savrion', 't3']]
]) {
  const url = new URL('./draft-key-' + run + '.jsonl', import.meta.url)
  const rows = readFileSync(url, 'utf8').trimEnd().split(/\r?\n/).map(line => JSON.parse(line))
  assert.deepEqual(rows.map(row => row.product).sort(), products)
  for (const row of rows) {
    const scratch = row.product === 't3'
    assert.equal(row.schema, 'draft-key-v1')
    assert.equal(row.version, scratch ? 'v0.1.17' : 'v0.2.0')
    assert.equal(row.comparable, false)
    assert.equal(row.forcedAccessibility, scratch)
    assert.equal(row.scratch, scratch)
    assert.equal(row.unicodePairVerified, true)
    assert.equal(row.timing.focusTrace, 'FFFFF')
    const { dispatchMs, retainedByMs, clearedByMs, readbackByMs } = row.timing
    for (const t of [dispatchMs, retainedByMs, clearedByMs, readbackByMs]) {
      assert.ok(Number.isInteger(t) && t > 0 && t <= 300000)
    }
    assert.ok(readbackByMs <= 2000)
    // Each timestamp rounds upward independently.
    assert.ok(retainedByMs - dispatchMs >= readbackByMs + 499)
    assert.ok(clearedByMs - retainedByMs >= 1000)
    console.log(run, row.product, 'observed within', readbackByMs, 'ms of the dispatch check')
  }
}
