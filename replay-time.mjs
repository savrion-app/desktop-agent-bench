import { readFileSync } from 'node:fs'
import assert from 'node:assert/strict'

for (const run of ['51889336460', '51889622124', '51890029971']) {
  const lines = readFileSync(new URL('./draft-time-' + run + '.jsonl', import.meta.url), 'utf8')
  const rows = lines.trimEnd().split(/\r?\n/).map(line => JSON.parse(line))
  assert.equal(rows.length, 4)
  for (const [product, version] of [['savrion', 'v0.2.0'], ['t3', 'v0.1.17']]) {
    const pair = rows.filter(r => r.product === product && r.version === version)
    assert.equal(pair.length, 2)
    const window = pair.find(r => r.os === '10.0.26100.0')?.observation
    assert.equal(window?.Outcome, 'observed')
    assert.equal(window.Cutoff, false)
    assert.equal(window.Comparable, false)
    assert.equal(window.InputReadiness, 'unmeasured')
    const row = pair.find(r => r.schema === 'draft-time-v1')
    assert.equal(row?.comparable, false)
    assert.equal(row.keyboardMeasured, false)
    assert.equal(row.scratch, product === 't3')
    assert.equal(row.forcedAccessibility, product === 't3')
    if (run === '51890029971') assert.equal(row.timing.focusTrace, 'FFFFF')
    const { dispatchMs, setValueCallMs, retainedByMs, clearedByMs } = row.timing
    const values = [window.FirstObservedMs, window.ConfirmedMs, window.FollowUpMs,
      dispatchMs, retainedByMs, clearedByMs]
    assert.ok(values.every((v, i) => Number.isFinite(v) && v > 0 && v <= 300000 &&
      (!i || v >= values[i - 1])))
    assert.ok(Number.isFinite(setValueCallMs) && setValueCallMs >= 0)
    assert.ok(retainedByMs - dispatchMs >= 499 - 0.01 + setValueCallMs)
    assert.ok(clearedByMs - retainedByMs >= 1000)
    console.log(run, product, 'retained by', retainedByMs, 'ms, cleared by', clearedByMs, 'ms')
  }
}
