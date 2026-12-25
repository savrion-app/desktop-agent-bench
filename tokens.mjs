#!/usr/bin/env node
// Offline accounting for one task, arm, provider, model and tariff.
import { isDeepStrictEqual } from 'node:util'
import { pathToFileURL } from 'node:url'

const categories = ['fresh', 'read', 'writeShort', 'writeLong', 'output', 'reasoning']
const fields = ['input', ...categories.slice(1)]
function check(ok) { if (!ok) throw new Error('Invalid accounting record.') }
function shape(x, keys) {
  check(x && typeof x === 'object' && !Array.isArray(x) &&
    Object.keys(x).length === keys.length && keys.every(k => Object.hasOwn(x,k)))
}
function uint(n) { check(Number.isSafeInteger(n) && n >= 0 && !Object.is(n,-0)); return n }
function add(a,b) { return uint(a+b) }
function counts(row, schema) {
  if (row === null) return null
  shape(row,fields)
  for (const k of fields) uint(row[k])
  const {input,read,writeShort,writeLong,output,reasoning} = row
  const fresh = uint(input - (schema.inputIncludesRead ? read : 0)
    - (schema.inputIncludesWrites ? add(writeShort,writeLong) : 0))
  return {fresh,read,writeShort,writeLong,
    output:uint(output - (schema.outputIncludesReasoning ? reasoning : 0)),reasoning}
}
function amount(nano, divisor = 1) {
  if (nano === null || !divisor) return null
  const d = BigInt(divisor)
  const digits = ((nano + d/2n)/d).toString().padStart(10,'0')
  return digits.slice(0,-9) + '.' + digits.slice(-9)
}
function spans(clock) {
  if (clock === null) return null
  check(Array.isArray(clock) && clock.length === 4)
  const [a,b,c,d] = clock.map(uint)
  return {dispatch:uint(b-a),wait:uint(c-b),display:uint(d-c),total:uint(d-a)}
}

export function account(data) {
  shape(data,['version','provider','schema','tariff','clockMs','attempts'])
  check(data.version === 1 && ['synthetic','claude','codex'].includes(data.provider))
  const {schema,tariff,attempts} = data
  const flags = ['inputIncludesRead','inputIncludesWrites','outputIncludesReasoning']
  shape(schema,flags)
  check(flags.every(k => typeof schema[k] === 'boolean'))
  if (tariff !== null) {
    shape(tariff,['date','nanoUsdPerToken'])
    check(typeof tariff.date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(tariff.date) &&
      Number.isFinite(Date.parse(tariff.date)) && new Date(tariff.date).toISOString().slice(0,10) === tariff.date)
    shape(tariff.nanoUsdPerToken,categories)
    for (const k of categories) if (tariff.nanoUsdPerToken[k] !== null) uint(tariff.nanoUsdPerToken[k])
  }
  check(Array.isArray(attempts) && attempts.length)
  const totals = Object.fromEntries(categories.map(k => [k,0]))
  const ids = new Set()
  let successes = 0, requests = 0, duplicates = 0, unknown = 0
  let estimate = tariff ? 0n : null, charges = 0n
  for (const attempt of attempts) {
    shape(attempt,['id','success','finals'])
    check(uint(attempt.id) > 0 && !ids.has(attempt.id) && typeof attempt.success === 'boolean')
    ids.add(attempt.id)
    successes += Number(attempt.success)
    check(Array.isArray(attempt.finals) && attempt.finals.length)
    const seen = new Map()
    for (const row of attempt.finals) {
      shape(row,['request','usage','feeNanoUsd','chargeNanoUsd'])
      check(uint(row.request) > 0)
      if (seen.has(row.request)) {
        check(isDeepStrictEqual(seen.get(row.request),row))
        duplicates++
        continue
      }
      seen.set(row.request,row)
      requests++
      const c = counts(row.usage,schema)
      if (row.chargeNanoUsd !== null) uint(row.chargeNanoUsd)
      if (row.feeNanoUsd !== null) uint(row.feeNanoUsd)
      if (row.chargeNanoUsd === null) charges = null
      else if (charges !== null) charges += BigInt(row.chargeNanoUsd)
      if (row.feeNanoUsd === null) estimate = null
      else if (estimate !== null) estimate += BigInt(row.feeNanoUsd)
      if (!c) { unknown++; estimate = null; continue }
      for (const k of categories) {
        totals[k] = add(totals[k],c[k])
        if (estimate === null || !c[k]) continue
        const rate = tariff.nanoUsdPerToken[k]
        if (rate === null) estimate = null
        else estimate += BigInt(rate)*BigInt(c[k])
      }
    }
  }
  return {
    version:1,provider:data.provider,intervalsMs:spans(data.clockMs),
    attempts:ids.size,successes,requests,duplicateFinals:duplicates,missingUsage:unknown,
    disjointTokens:unknown ? null : totals,
    rateStatus:tariff ? (data.provider === 'synthetic' ? 'fictional' : 'unverified') : 'unknown',
    estimatedUsd:amount(estimate),estimatedUsdPerSuccess:amount(estimate,successes),
    chargeStatus:charges === null ? 'unknown' : data.provider === 'synthetic' ? 'fictional' : 'reported-unverified',
    reportedUsd:amount(charges),reportedUsdPerSuccess:amount(charges,successes)
  }
}

export function example() {
  const final = (input,read,output) => ({
    request:1,usage:{input,read,writeShort:0,writeLong:0,output,reasoning:0},
    feeNanoUsd:0,chargeNanoUsd:null
  })
  return {
    version:1,provider:'synthetic',
    schema:{inputIncludesRead:false,inputIncludesWrites:false,outputIncludesReasoning:false},
    tariff:{date:'2026-01-01',nanoUsdPerToken:{fresh:2000,read:1000,writeShort:null,writeLong:null,output:8000,reasoning:null}},
    clockMs:[0,7,107,121],
    attempts:[
      {id:1,success:false,finals:[final(1000,0,100)]},
      {id:2,success:true,finals:[final(500,500,200),final(500,500,200)]}
    ]
  }
}

// JSON.parse alone discards duplicate names and may round a fraction to an
// integer. Scan the validated source before any parsed numbers reach account().
// Keep diagnostics independent of the input, including malformed JSON.
export function accountJson(raw) {
  try {
    check(typeof raw === 'string' && Buffer.byteLength(raw) <= 1048576)
    const source = raw.replace(/^\uFEFF/, '')
    const data = JSON.parse(source)
    const objects = []
    for (const [token] of source.matchAll(/"(?:[^"\\]|\\.)*"\s*:?|[{}]|[-\d][\d.eE+-]*/g)) {
      if (token === '{') {
        check(objects.length < 4) // root, attempt, final, usage (or tariff and its rates)
        objects.push(new Set())
      } else if (token === '}') objects.pop()
      else if (token.startsWith('"')) {
        if (!token.endsWith(':')) continue
        const key = JSON.parse(token.slice(0,-1))
        const keys = objects.at(-1)
        check(!keys.has(key))
        keys.add(key)
      } else {
        check(/^(0|[1-9]\d*)$/.test(token))
        uint(Number(token))
      }
    }
    return account(data)
  } catch {
    throw new Error('Invalid accounting record.')
  }
}

async function input() {
  const chunks = []
  let size = 0
  for await (const chunk of process.stdin) {
    size += chunk.length
    check(size <= 1048576)
    chunks.push(chunk)
  }
  return accountJson(new TextDecoder('utf-8',{fatal:true,ignoreBOM:true}).decode(Buffer.concat(chunks)))
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    check(process.argv.length === 3 && ['--example','-'].includes(process.argv[2]))
    const result = process.argv[2] === '--example' ? account(example()) : await input()
    console.log(JSON.stringify(result))
  } catch {
    console.error('Invalid input. Use --example or - with a single normalized JSON record.')
    process.exitCode = 1
  }
}
