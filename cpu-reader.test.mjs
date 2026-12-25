import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readDiagnostic, summarize } from './cpu-reader.mjs'

const sample = {
  schema: 'cpu-diagnostic-v1', complete: true, requestedIntervals: 2, intervalMs: 1000,
  observedIntervals: 2, attributedIntervals: 2, observerFailure: null, observerIndex: null,
  diagnosticFailure: null, diagnosticIndex: null, uncertain: false, negativeIntervals: 0,
  counterMovedDuringScan: false, membershipChanged: false,
  ticks100ns: { Job: '21', Root: '1', SameImage: '2', WebView: '3', Engine: '4', ConsoleHost: '5',
    Other: '6', Residual: '0', StartOpen: '10', StartClose: '10', EndOpen: '31', EndClose: '31',
    ResidualLow: '0', ResidualHigh: '0' }
}
const record = (ticks = {}, flags = {}) => JSON.stringify({
  ...sample, ticks100ns: { ...sample.ticks100ns, ...ticks }, ...flags
})
const failed = {
  complete: false, observerFailure: 'timing', observerIndex: 2, observedIntervals: 1, attributedIntervals: 1,
  uncertain: true, negativeIntervals: null, counterMovedDuringScan: null, membershipChanged: null, ticks100ns: null
}
const invalid = raw => assert.throws(() => summarize(raw), { message: 'Invalid CPU diagnostic' })

test('all fields round-trip as BigInt ticks', () => {
  const values = readDiagnostic(record()).ticks100ns
  for (const [k,v] of Object.entries(sample.ticks100ns)) assert.equal(values[k], BigInt(v))
  assert.equal(summarize(record()).code, 0)
  assert.match(summarize(record()).text, /Job +0\.0021 ms/)
})
test('keeps low digits at the signed Int64 boundary', () => {
  const max = '9223372036854775807'
  const raw = record({StartOpen:'0',StartClose:'0',EndOpen:max,EndClose:max,Job:max,Root:'9223372036854775787'})
  assert.match(summarize(raw).text, /922337203685477\.5807 ms/)
  invalid(raw.replace('5787','5786'))
})
test('negative residual and endpoint movement remain visible', () => {
  const raw = record({Root:'2',EndClose:'32',Residual:'-1',ResidualLow:'-1'},
    {uncertain:true,negativeIntervals:1,counterMovedDuringScan:true})
  const result = summarize(raw)
  assert.equal(result.code,2)
  assert.match(result.text,/Residual +-0\.0001 ms/)
  assert.match(result.text,/-0\.0001 to 0\.0000 ms/)
})
test('balanced totals still require uncertainty for churn, skew or cancellation', () => {
  for (const flag of [{membershipChanged:true},{counterMovedDuringScan:true},{negativeIntervals:1}]) {
    invalid(record({},flag))
    assert.equal(summarize(record({},{...flag,uncertain:true})).code,2)
  }
  invalid(record({},{membershipChanged:null}))
  invalid(record({},{uncertain:true}))
})
test('recomputes every total and checks interval feasibility', () => {
  for (const key of Object.keys(sample.ticks100ns)) invalid(record({[key]:'99'}))
  invalid(record({EndClose:'32',ResidualHigh:'1'},{uncertain:true}))
  invalid(record({},{negativeIntervals:2,uncertain:true}))
  invalid(record({},{observedIntervals:1}))
  invalid(record({},{counterMovedDuringScan:1}))
  invalid(record({},{negativeIntervals:3}))
})
test('incomplete records withhold all totals and preserve fixed failure codes', () => {
  const output = summarize(record({}, failed))
  assert.equal(output.code,2)
  assert.match(output.text,/timing at scan 2/)
  assert.doesNotMatch(output.text,/ ms/)
  for (const change of [{observerIndex:null},{observerFailure:'PRIVATE_NAME'},{membershipChanged:false},
    {negativeIntervals:0},{uncertain:false},{ticks100ns:sample.ticks100ns}]) invalid(record({},{...failed,...change}))
  assert.equal(summarize(record({},{...failed,observedIntervals:2,observerFailure:null,observerIndex:null,
    diagnosticFailure:'classification',diagnosticIndex:2})).code,2)
})
test('rejects duplicate or unknown keys and malformed numbers without echoing input', () => {
  for (const bad of ['01','+1','-0','1.0','1e0',1,' 1','1\n']) invalid(record({Root:bad}))
  invalid(record().replace('"Root":','"Ro\\u006ft":"1","Root":'))
  invalid(record().replace('"complete":','"complete":false,"complete":'))
  invalid(record().replace('"intervalMs":1000','"intervalMs":1000.0000000000000001'))
  invalid(record({PRIVATE_NAME:'1'}))
  invalid(record({},{PRIVATE_NAME:'secret'}))
  invalid(record({},{membershipChanged:undefined}))
  invalid('PRIVATE_NAME')
})
