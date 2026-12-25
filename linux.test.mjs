import { test } from 'node:test'
import assert from 'node:assert/strict'
import { observe } from './linux.mjs'

// No real procfs access or child programs. Every read must be in this fixture.
function fixture() {
  let time = 0
  const paths = [], files = new Map()
  function read(path) {
    paths.push(path)
    if (!files.has(path)) throw Object.assign(new Error('private ' + path), { code: 'ENOENT' })
    const v = files.get(path)
    return typeof v === 'function' ? v() : v
  }
  const options = { platform: 'linux', io: { read, list: read }, now: () => time, sleep: async ms => { time += ms } }
  const stat = (pid, parent, start = 90) => {
    const fields = Array(20).fill(0)
    fields[0] = 'S'
    fields[1] = parent
    fields[11] = 100 + Math.floor(time / 1000)
    fields[12] = 7
    fields[19] = start
    return pid + ' (private )\nname) ' + fields.join(' ')
  }
  function add(pid, parent) {
    const base = '/proc/' + pid
    files.set(base + '/stat', () => stat(pid, parent))
    files.set(base + '/smaps_rollup', 'private\nSwapPss: 200 kB\nPss:   42 kB\nPss_Anon: 31 kB\nPrivate_Clean: 3 kB\nPrivate_Dirty: 20 kB\n')
    files.set(base + '/task', [String(pid)])
    files.set(base + '/task/' + pid + '/children', '')
  }
  add(30, 2)
  return { paths, files, options, stat, add, run: (...args) => observe(['30', ...args], options) }
}

test('requires a single explicit test PID, no argument echo or fallback scan', async () => {
  const { options, paths } = fixture()
  for (const args of [[], ['1'], ['0'], ['-1'], ['01'], ['30', 'private'], ['../private'], ['1e3'], ['99999999']]) {
    const result = await observe(args, options)
    assert.ok(result.error)
    assert.doesNotMatch(JSON.stringify(result), /private/)
  }
  assert.ok((await observe(['30'], { ...options, platform: 'win32' })).error)
  assert.deepEqual(paths, [])
})

test('finds nonleader children and grandchildren once, preserving raw units and timestamps', async () => {
  const { files, add, run, paths } = fixture()
  add(40, 30)
  add(50, 40)
  files.set('/proc/30/task', ['30', '31'])
  files.set('/proc/30/task/31/children', '40 40 ')
  files.set('/proc/40/task/40/children', '50 ')
  const result = await run()
  assert.doesNotMatch(JSON.stringify(result), /private\b|name|\/proc/)
  assert.equal(result.samples.length, 6)
  for (const [i, s] of result.samples.entries()) {
    assert.deepEqual(s.failures, [])
    assert.equal(s.atMs, i * 1000)
    assert.deepEqual(s.processes.map(p => p.pid), [30, 40, 50])
    assert.deepEqual(s.processes[2], { pid: 50, parent: 40, startTicks: 90, atMs: i * 1000,
      userTicks: 100 + i, systemTicks: 7, pssKiB: 42, privateResidentKiB: 23 })
    assert.equal(s.treePssKiB, 126)
    assert.equal(s.treePrivateResidentKiB, 69)
  }
  assert.ok(paths.every(path => files.has(path)))
})

test('unreadable memory and thread lists produce partial records without paths', async () => {
  const { files, run } = fixture()
  files.set('/proc/30/smaps_rollup', () => { throw Object.assign(new Error('private'), { code: 'EACCES' }) })
  files.delete('/proc/30/task/30/children')
  const result = await run()
  assert.doesNotMatch(JSON.stringify(result), /private\b|\/proc/)
  const sample = result.samples[0]
  assert.equal(sample.processes[0].pssKiB, null)
  assert.deepEqual(sample.failures.map(f => f.reason), ['EACCES', 'ENOENT'])
  files.set('/proc/30/smaps_rollup', 'SwapPss: 123 kB\n')
  assert.equal((await run()).samples[0].processes[0].pssKiB, null)
})

test('stops on PID reuse across samples or during measurement', async () => {
  for (const limit of [1, 3]) {
    const { files, paths, run, stat } = fixture()
    let reads = 0
    files.set('/proc/30/stat', () => stat(30, 2, ++reads <= limit ? 90 : 91))
    const { samples } = await run()
    assert.equal(samples.length, limit === 1 ? 1 : 2)
    assert.deepEqual(samples.at(-1).processes, [])
    assert.equal(samples.at(-1).failures[0].stage, limit === 1 ? 'recheck' : 'root')
    assert.equal(paths.filter(p => p.endsWith('smaps_rollup')).length, 1)
  }
})

test('invalid sampling options and wrong launcher identity fail closed', async () => {
  const { run, paths } = fixture()
  for (const args of [['--samples', '0'], ['--interval-ms', '-1'], ['--public', '--public'],
    ['--ticks-per-second'], ['--root-start-ticks', 'private']]) assert.ok((await run(...args)).error)
  assert.deepEqual(paths, [])
  const result = await run('--root-start-ticks', '91')
  assert.equal(result.summary.complete, false)
  assert.deepEqual(paths, ['/proc/30/stat'])
})

test('stale queued parent or child older than parent cannot contribute', async () => {
  for (const reuse of [true, false]) {
    const { run, files, paths, stat, add } = fixture()
    add(40, 30)
    files.set('/proc/30/task/30/children', '40')
    let reads = 0
    if (reuse) files.set('/proc/30/stat', () => stat(30, 2, ++reads > 2 ? 91 : 90))
    else files.set('/proc/40/stat', stat(40, 30, 89))
    const result = await run('--samples', '1')
    assert.equal(result.samples[0].failures[0].stage, 'parent')
    assert.equal(paths.includes('/proc/40/smaps_rollup'), false)
    assert.equal(result.samples[0].treePssKiB, null)
  }
})

test('root exit while reading a grandchild invalidates the sweep', async () => {
  const { run, files, add } = fixture()
  add(40, 30)
  add(50, 40)
  files.set('/proc/30/task/30/children', '40')
  files.set('/proc/40/task/40/children', '50')
  const rollup = files.get('/proc/50/smaps_rollup')
  files.set('/proc/50/smaps_rollup', () => { files.delete('/proc/30/stat'); return rollup })
  const result = await run()
  assert.equal(result.samples.length, 1)
  assert.equal(result.samples[0].failures[0].stage, 'rootEnd')
  assert.equal(result.samples[0].treePssKiB, null)
})

test('one-minute aggregate uses the supplied tick rate and removes public identifiers', async () => {
  const { run, add, files } = fixture()
  add(40, 30)
  files.set('/proc/30/task/30/children', '40')
  const result = await run('--public', '--samples', '61', '--interval-ms', '1000', '--ticks-per-second', '250')
  assert.equal(result.summary.elapsedMs, 60000)
  assert.equal(result.summary.cpuPercentOneCore, 0.8)
  assert.equal(result.samples[0].treePrivateResidentKiB, 46)
  assert.doesNotMatch(JSON.stringify(result), /"(root|pid|parent|processes)":/)
  files.delete('/proc/40/smaps_rollup')
  const failed = await run('--public', '--ticks-per-second', '250')
  assert.equal(failed.summary.complete, false)
  assert.equal(failed.summary.cpuPercentOneCore, null)
  assert.equal(failed.samples[0].treePssKiB, null)
  assert.doesNotMatch(JSON.stringify(failed), /"(root|pid|parent|processes)":/)
})

test('replacement child with lower CPU invalidates stable tree rates', async () => {
  const { run, add, files, options, stat } = fixture()
  add(40, 30)
  files.set('/proc/30/task/30/children', '40')
  files.set('/proc/40/stat', () => options.now() ? stat(40, 30, 91).replace(' 101 ', ' 1 ') : stat(40, 30))
  const result = await run('--samples', '2', '--ticks-per-second', '250')
  assert.equal(result.summary.membershipChanged, true)
  assert.equal(result.summary.invalidCountersOrTime, false)
  assert.equal(result.summary.cpuPercentOneCore, null)
})

test('a slow sweep skips missed deadlines and records scan cost', async () => {
  const { run, files, options } = fixture()
  const original = files.get('/proc/30/smaps_rollup')
  files.set('/proc/30/smaps_rollup', () => { options.sleep(125); return original })
  const result = await run('--interval-ms', '100', '--samples', '3')
  assert.deepEqual(result.samples.map(s => s.atMs), [0, 200, 400])
  assert.deepEqual(result.samples.map(s => s.missedDeadlines), [0, 1, 1])
  assert.equal(result.samples[0].scanMs, 125)
})

test('rejects reparented children and malformed paths before memory reads', async () => {
  const { files, paths, run, add } = fixture()
  add(40, 29)
  files.set('/proc/30/task/30/children', '40 ../private')
  const { samples } = await run()
  assert.deepEqual(samples[0].failures.map(f => f.stage), ['children', 'parent'])
  assert.ok(!paths.some(p => p.includes('private') || p === '/proc/40/smaps_rollup'))
})

test('rejects repeated required rollup keys before exposing either metric', async () => {
  for (const key of ['Pss', 'Private_Clean', 'Private_Dirty']) {
    const same = { Pss: 42, Private_Clean: 3, Private_Dirty: 20 }[key]
    for (const duplicate of [key + ': ' + same + ' kB', key + ': 7 kB', key + ': invalid PRIVATE', '  ' + key + ': 7 kB', key + ' : 7 kB']) {
      for (const publish of [false, true]) {
        const { run, files } = fixture()
        const path = '/proc/30/smaps_rollup'
        const original = files.get(path)
        files.set(path, publish ? original + duplicate + '\n' : duplicate + '\n' + original)
        const result = await run('--samples', '2', '--ticks-per-second', '100', ...(publish ? ['--public'] : []))
        assert.equal(result.summary.complete, false)
        assert.equal(result.summary.cpuPercentOneCore, null)
        assert.doesNotMatch(JSON.stringify(result), /PRIVATE|smaps_rollup\//)
        for (const s of result.samples) {
          assert.equal(s.failures.length, 1)
          assert.equal(s.failures[0].stage, 'smaps_rollup')
          assert.equal(s.treePssKiB, null)
          assert.equal(s.treePrivateResidentKiB, null)
          if (publish) assert.equal('processes' in s, false)
          else {
            assert.equal(s.processes[0].pssKiB, null)
            assert.equal(s.processes[0].privateResidentKiB, null)
          }
        }
      }
    }
  }
})

test('accepts distinct rollup fields in any order and ignores similarly named counters', async () => {
  const { run, files } = fixture()
  files.set('/proc/30/smaps_rollup', [
    'Pss_Dirty: 3 kB', 'Private_Dirty:\t0 kB', 'SwapPss: 400 kB', 'Private_Hugetlb: 1024 kB',
    'Pss_Anon: 100 kB', 'Pss:  12 kB', 'Private_Clean: 8 kB'
  ].join('\n'))
  const result = await run('--samples', '1')
  assert.equal(result.summary.complete, true)
  assert.equal(result.samples[0].treePssKiB, 12)
  assert.equal(result.samples[0].treePrivateResidentKiB, 8)
})

test('partial or overflowing private metrics withhold both process readings', async () => {
  for (const dirty of ['', 'Private_Dirty: 0 MB', 'Private_Dirty: 9007199254740991 kB']) {
    const { run, files } = fixture()
    files.set('/proc/30/smaps_rollup', 'Pss: 12 kB\nPrivate_Clean: 8 kB\n' + dirty)
    const result = await run('--samples', '1')
    assert.equal(result.summary.complete, false)
    const [p] = result.samples[0].processes
    assert.equal(p.pssKiB, null)
    assert.equal(p.privateResidentKiB, null)
  }
})
