import { test } from 'node:test'
import assert from 'node:assert/strict'
import { plan } from './order.mjs'

const apps = Object.freeze(['Savrion','T3','Orca','Codex'])

function balanced(rows, labels) {
  const repeats = rows.length / labels.length
  for (const row of rows) assert.deepEqual(row.slice().sort(), labels.slice().sort())
  for (const a of labels) {
    for (let col = 0; col < labels.length; col++) {
      assert.equal(rows.filter(row => row[col] === a).length, repeats)
    }
    for (const b of labels) {
      if (a === b) continue
      assert.equal(rows.filter(row => row[row.indexOf(a) + 1] === b).length, repeats)
    }
  }
}

test('20-round comparison has five of each position and each directed neighbor', () => {
  const rows = plan(20, 'seed', apps)
  assert.equal(rows.length,20)
  balanced(rows,apps)
  assert.deepEqual(rows[0], ['Orca','Savrion','T3','Codex'])
  assert.deepEqual(rows,plan(20,'seed',apps))
  assert.notDeepEqual(rows,plan(20,'another',apps))
})

test('each full Williams block is balanced for odd and even app counts', () => {
  for (let n = 2; n <= 13; n++) {
    const labels = Array.from({length:n}, (_,i) => 'app '+i)
    const size = n % 2 ? 2*n : n
    for (const seed of ['benchmark','🧪','01']) {
      const rows = plan(size*2, seed, labels)
      balanced(rows.slice(0,size),labels)
      balanced(rows.slice(size),labels)
    }
  }
})

test('incomplete blocks preserve prefixes and position counts differ by at most one', () => {
  for (const labels of [apps,apps.slice(1)]) {
    const full = plan(24,'abc',labels)
    for (let count = 1; count < 24; count++) {
      const rows = plan(count,'abc',labels)
      assert.deepEqual(rows,full.slice(0,count))
      for (let i=0; i<labels.length; i++) {
        const counts = labels.map(a => rows.filter(row => row[i] === a).length)
        assert.ok(Math.max(...counts)-Math.min(...counts)<=1)
      }
    }
  }
})

test('reject invalid rounds, seed or labels', () => {
  for (const count of [0,-1,'20',NaN,Infinity,0.1,Number.MAX_SAFE_INTEGER+1]) {
    assert.throws(()=>plan(count,'seed',apps),RangeError)
  }
  for (const seed of [0,null,'','  ']) assert.throws(()=>plan(1,seed,apps),TypeError)
  for (const labels of [null,[],['A'],['A','a'],['é','e\u0301'],['A',''],['A',42],['A',' B'],['A','B\nC']]) {
    assert.throws(()=>plan(1,'seed',labels),TypeError)
  }
})
