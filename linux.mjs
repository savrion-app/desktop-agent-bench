// node linux.mjs <test-root-pid> [--samples 6] [--interval-ms 1000] [--public]
// Optional --root-start-ticks from the launcher and --ticks-per-second (host CLK_TCK).
// Raw reports contain process identities. Keep them private. --public emits totals only.
// Count includes the baseline. For a minute use 61 snapshots one second apart.
// Only point this at a disposable test process you started. No global process scan.
// Discovery uses numeric thread IDs and children lists. Short-lived or detached
// children can be missed. Sampling a running tree is not atomic.
// Sequential memory reads can double count or miss a transfer between processes.
// Keep scanMs with sampled peaks. A clean scan does not prove an instantaneous peak.
import { readFileSync, readdirSync } from 'node:fs'
import { setTimeout as wait } from 'node:timers/promises'
import { pathToFileURL } from 'node:url'

const proc = {
  read: path => readFileSync(path, 'utf8'),
  list: path => readdirSync(path)
}
const codes = new Set(['EACCES', 'EPERM', 'ENOENT', 'ESRCH', 'EIO', 'EINVAL'])
const code = error => codes.has(error?.code) ? error.code : 'unavailable'
function number(s) {
  if (!/^\d+$/.test(s) || !Number.isSafeInteger(Number(s))) throw new Error()
  return Number(s)
}
// Parse a complete rollup before committing either reading. Reject malformed or
// repeated required fields even when a separate line has a valid value.
function memoryRollup(text) {
  const values = new Map()
  for (const line of text.split('\n')) {
    if (!/^[ \t]*(?:Pss|Private_Clean|Private_Dirty)\b/.test(line)) continue
    const match = /^(Pss|Private_Clean|Private_Dirty):[ \t]+(\d+)[ \t]+kB[ \t]*$/.exec(line)
    if (!match || values.has(match[1])) throw new Error()
    values.set(match[1], number(match[2]))
  }
  if (values.size !== 3) throw new Error()
  const resident = values.get('Private_Clean') + values.get('Private_Dirty')
  if (!Number.isSafeInteger(resident)) throw new Error()
  return { pssKiB: values.get('Pss'), privateResidentKiB: resident }
}
function id(s) {
  if (!/^[1-9]\d*$/.test(s) || number(s) > 4194304) throw new Error()
  return Number(s)
}
function stat(io, pid) {
  const raw = io.read('/proc/' + pid + '/stat')
  // comm may contain right parentheses, spaces or newlines. Never emit it.
  const end = raw.lastIndexOf(')')
  if (!raw.startsWith(pid + ' (') || end < 0) throw new Error()
  const fields = raw.slice(end + 1).trim().split(/\s+/)
  return {
    parent: number(fields[1]), userTicks: number(fields[11]),
    systemTicks: number(fields[12]), startTicks: number(fields[19])
  }
}

function options([pid, ...args]) {
  const root = id(pid)
  if (typeof pid !== 'string' || root === 1) throw new Error()
  const flags = new Map()
  while (args.length) {
    const key = args.shift()
    if (flags.has(key)) throw new Error()
    if (key === '--public') { flags.set(key, true); continue }
    if (!['--samples', '--interval-ms', '--root-start-ticks', '--ticks-per-second'].includes(key)) throw new Error()
    const value = number(args.shift())
    if (key !== '--root-start-ticks' && (value < 1 || value > 2147483647)) throw new Error()
    flags.set(key, value)
  }
  return { root, count: flags.get('--samples') ?? 6, interval: flags.get('--interval-ms') ?? 1000,
    ticks: flags.get('--ticks-per-second') ?? null, expected: flags.get('--root-start-ticks'),
    publish: flags.has('--public') }
}

function aggregate(report) {
  const { samples, ticksPerSecond } = report
  const last = samples.at(-1), baseline = new Map(), previous = new Map()
  let parentChanged = false, shortCpuWindow = false
  let churn = false, backwards = false, cpu = 0
  for (const sample of samples) {
    if (sample !== samples[0] && previous.size !== sample.processes.length) churn = true
    for (const p of sample.processes) {
      if (sample === samples[0]) baseline.set(p.pid, p)
      else {
        const old = previous.get(p.pid)
        if (old?.startTicks !== p.startTicks) churn = true
        else {
          if (p.parent !== old.parent) parentChanged = true
          if (p.userTicks < old.userTicks || p.systemTicks < old.systemTicks || p.atMs <= old.atMs) backwards = true
        }
      }
    }
    previous.clear()
    for (const p of sample.processes) previous.set(p.pid, p)
  }
  const failures = samples.reduce((sum, s) => sum + s.failures.length, 0)
  const complete = !failures && samples.length === report.requestedSamples
  const elapsedMs = last.atMs - samples[0].atMs
  const stable = complete && !churn && !parentChanged && !backwards
  if (stable && ticksPerSecond && samples.length > 1) {
    for (const p of last.processes) {
      const start = baseline.get(p.pid)
      // Avoid extrapolating from a single tick or a window shortened by
      // more than one host tick relative to the measured observation span.
      const windowMs = p.atMs - start.atMs
      const tickMs = 1000 / ticksPerSecond
      if (windowMs <= tickMs || elapsedMs - windowMs > tickMs + 1e-6) {
        shortCpuWindow = true
        cpu = null
        break
      }
      cpu += 100000 * ((p.userTicks - start.userTicks) + (p.systemTicks - start.systemTicks)) /
        ticksPerSecond / windowMs
    }
  } else cpu = null
  return { complete, failures, parentChanged, shortCpuWindow, membershipChanged: churn, invalidCountersOrTime: backwards,
    elapsedMs, cpuPercentOneCore: cpu }
}

export async function observe(args, {
  io = proc, platform = process.platform, now = () => performance.now(), sleep = wait
} = {}) {
  let config
  try { config = options(args) }
  catch { return { error: 'expected a test PID greater than 1 and valid sampling options' } }
  const { root, count, interval, ticks, expected, publish } = config
  if (platform !== 'linux') return { error: 'requires Linux' }
  const report = {
    requestedSamples: count, requestedIntervalMs: interval, ticksPerSecond: ticks,
    units: {
      time: 'monotonic milliseconds from start of observation',
      pssKiB: 'proportional resident KiB, excluding swap',
      privateResidentKiB: 'Private_Clean + Private_Dirty in KiB, excluding explicit hugetlb pages',
      userTicks: 'cumulative user CPU ticks per process',
      systemTicks: 'cumulative system CPU ticks per process',
      startTicks: 'clock ticks since boot'
    },
    samples: []
  }
  if (!publish) report.root = root
  let rootStart = expected, deadline = 0
  const t0 = now()
  for (let i = 0; i < count; i++) {
    const missed = i ? Math.max(0, Math.ceil((now() - t0 - deadline) / interval)) : 0
    deadline += missed * interval
    if (i) {
      let delay
      while ((delay = t0 + deadline - now()) > 0) await sleep(Math.ceil(delay))
    }
    const sample = { atMs: now() - t0, scheduledMs: deadline, missedDeadlines: missed, processes: [], failures: [] }
    report.samples.push(sample)
    const seen = new Set([root]), queue = [[root, null]]
    for (const [pid, parent, parentStart] of queue) {
      const fail = (stage, reason) => sample.failures.push({ pid, stage, reason })
      if (parent !== null) {
        try {
          if (stat(io, parent).startTicks !== parentStart) { fail('parent', 'reused'); continue }
        } catch (e) { fail('parent', code(e)); continue }
      }
      let first
      try { first = stat(io, pid) }
      catch (e) { fail('stat', code(e)); continue }
      if (parent === null) {
        rootStart ??= first.startTicks
        if (rootStart !== first.startTicks) { fail('root', 'reused'); break }
      } else if (first.parent !== parent || first.startTicks < parentStart) { fail('parent', 'changed'); continue }
      const atMs = now() - t0
      let pssKiB = null, privateResidentKiB = null
      try {
        const memory = memoryRollup(io.read('/proc/' + pid + '/smaps_rollup'))
        pssKiB = memory.pssKiB
        privateResidentKiB = memory.privateResidentKiB
      } catch (e) { fail('smaps_rollup', code(e)) }
      const children = new Set(), path = '/proc/' + pid + '/task'
      try {
        const threads = io.list(path)
        if (!threads.length) throw new Error()
        for (const thread of threads) {
          try {
            const list = io.read(path + '/' + id(thread) + '/children').trim()
            if (list) for (const child of list.split(/\s+/)) children.add(id(child))
          } catch (e) { fail('children', code(e)) }
        }
      } catch (e) { fail('threads', code(e)) }
      let last
      try { last = stat(io, pid) }
      catch (e) { fail('recheck', code(e)); continue }
      if (first.startTicks !== last.startTicks || first.parent !== last.parent) {
        fail('recheck', 'changed')
        continue
      }
      sample.processes.push({ pid, parent, startTicks: first.startTicks, atMs,
        userTicks: first.userTicks, systemTicks: first.systemTicks, pssKiB, privateResidentKiB })
      for (const child of children) if (child !== 1 && !seen.has(child)) {
        seen.add(child)
        queue.push([child, pid, first.startTicks])
      }
    }
    if (!sample.processes.length) break
    try {
      if (stat(io, root).startTicks !== rootStart) throw new Error()
    } catch (e) {
      sample.failures.push({ pid: root, stage: 'rootEnd', reason: code(e) })
      break
    }
    sample.endMs = now() - t0
    deadline = (i ? deadline : sample.atMs) + interval
  }
  report.samples.at(-1).endMs ??= now() - t0
  report.summary = aggregate(report)
  for (const s of report.samples) {
    s.scanMs = s.endMs - s.atMs
    s.processCount = s.processes.length
    const sum = key => s.failures.length ? null : s.processes.reduce((n, p) => n + p[key], 0)
    s.treePssKiB = sum('pssKiB')
    s.treePrivateResidentKiB = sum('privateResidentKiB')
    if (publish) {
      delete s.processes
      s.failures = s.failures.map(({ stage, reason }) => ({ stage, reason }))
    }
  }
  return report
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const result = await observe(process.argv.slice(2)).catch(() => ({ error: 'observation failed' }))
  console.log(JSON.stringify(result))
  if (result.error || !result.summary.complete || result.summary.invalidCountersOrTime) process.exitCode = 1
}
