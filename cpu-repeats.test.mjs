import { test } from 'node:test'
import assert from 'node:assert/strict'
import { repeatView } from './cpu-repeats.mjs'

function trial(ticks, overrides = {}) {
  const value = String(ticks)
  return JSON.stringify({
    schema:'cpu-diagnostic-v1', complete:true, requestedIntervals:60, intervalMs:1000,
    observedIntervals:60, attributedIntervals:60, observerFailure:null, observerIndex:null,
    diagnosticFailure:null, diagnosticIndex:null, uncertain:false, membershipChanged:false,
    negativeIntervals:0, counterMovedDuringScan:false,
    ticks100ns:{
      Job:value, Root:value, SameImage:'0', WebView:'0', Engine:'0', ConsoleHost:'0', Other:'0',
      Residual:'0', StartOpen:'0', StartClose:'0', EndOpen:value, EndClose:value,
      ResidualLow:'0', ResidualHigh:'0'
    }, ...overrides
  })
}

test('displays ranges, preserves input order and exposes no comparison verdict', () => {
  const r = repeatView([trial(90000), trial(20000), trial(60000)])
  assert.equal(r.code,0)
  assert.equal(r.comparable,false)
  assert.equal(r.showRanges,true)
  assert.match(r.html,/2\.0000 to 9\.0000/)
  assert.match(r.html,/Run 1.*?9\.0000 ms.*?Run 2.*?2\.0000 ms.*?Run 3.*?6\.0000 ms/s)
  assert.doesNotMatch(r.html,/<script|https?:|NaN|Infinity|winner|fastest/i)
})

test('incomplete attempts stay visible, without ranges or invented zeroes', () => {
  const failed = trial(0, {complete:false, uncertain:true, observerFailure:'timing', observerIndex:6,
    observedIntervals:5, attributedIntervals:5, negativeIntervals:null,
    membershipChanged:null, counterMovedDuringScan:null, ticks100ns:null})
  const r = repeatView([trial(1), failed])
  assert.equal(r.code,2)
  assert.equal(r.showRanges,false)
  assert.match(r.html,/Observer timing at scan 6/)
  assert.match(r.html,/CPU totals withheld/)
  assert.doesNotMatch(r.html,/Observed range by group/)
})

test('same nominal duration with unequal schedules blocks all ranges', () => {
  const r = repeatView([trial(100),trial(200,{requestedIntervals:30,observedIntervals:30,
    attributedIntervals:30,intervalMs:2000})])
  assert.equal(r.code,2)
  assert.equal(r.showRanges,false)
  assert.match(r.html,/Sampling windows differ/)
  assert.match(r.html,/30 × 2000 ms/)
  assert.doesNotMatch(r.html,/Observed range by group/)
})

test('uncertain rows contribute to descriptive ranges with visible reasons', () => {
  const modified = JSON.parse(trial(20000,{uncertain:true,membershipChanged:true,negativeIntervals:1}))
  Object.assign(modified.ticks100ns,{Root:'30000',Residual:'-10000',ResidualLow:'-10000',ResidualHigh:'-10000'})
  const result = repeatView([trial(0),JSON.stringify(modified)])
  assert.equal(result.code,2)
  assert.equal(result.showRanges,true)
  assert.match(result.html,/−1\.0000 to 0\.0000/)
  assert.match(result.html,/Membership changed · Negative intervals 1 · Nonzero residual/)
  assert.match(result.html,/1 complete with uncertainty/)
})

test('all-zero records and high counters retain exact text', () => {
  const zero = repeatView([trial(0),trial(0)])
  assert.doesNotMatch(zero.html,/NaN|Infinity/)
  const high = repeatView([trial(0),trial(9223372036854775807n)])
  assert.match(high.html,/922337203685477\.5807/)
})

test('rejects malformed, duplicate, private or missing inputs', () => {
  for (const bad of [[],[trial(1)], [trial(1),'invalid'],
    [trial(1),trial(2,{label:'<script>PRIVATE_NAME</script>'})],
    [trial(1),trial(2).replace('"Root":','"Root":"1","Root":')]]) {
    assert.throws(() => repeatView(bad), /Expected multiple diagnostics|Invalid CPU diagnostic/)
  }
})
