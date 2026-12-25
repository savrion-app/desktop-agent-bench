// Pure synthetic trace evaluator. No input sender, timers, OS access or product hooks.
// Only fixed categories and numeric timestamps can leave this module.
export const safeguards = Object.freeze([
  'disposableGuest', 'exclusiveDesktop', 'offline', 'noAccounts', 'noProvider',
  'noProject', 'noHistory', 'noClipboard', 'noShortcuts', 'noSubmission',
  'capabilityVerified', 'safeFocusRoute', 'noModifiers', 'noIME', 'noQueue', 'verifiedBuild', 'previousExit', 'verifiedOwner', 'containedRoute',
  'stableTarget', 'visible', 'enabled', 'writable', 'empty', 'nonSecret', 'observer'
])
const barriers = Object.freeze(['setup','signin','project','modal','skip','later'])
const time = x => Number.isSafeInteger(x) && x >= 0
const exact = (obj,keys) => obj !== null && typeof obj === 'object' &&
  !Array.isArray(obj) && Object.keys(obj).length === keys.length &&
  keys.every(k => Object.hasOwn(obj,k))

// Unknown or omitted evidence has the same effect as a failed prerequisite.
export function blockers(surface) {
  const keys = [...safeguards,...barriers,'role','candidates']
  if (!exact(surface,keys)) return ['unverified']
  const result = []
  if (surface.role !== 'agent-draft') result.push('wrong-endpoint')
  if (surface.candidates !== 1) result.push('ambiguous')
  for (const name of safeguards) if (surface[name] !== true) result.push(name)
  for (const name of barriers) if (surface[name] !== false) result.push(name)
  return result
}

export function evaluate(trace) {
  let firstWindow = null, sent = null, observed = null, restored = null, confirmed = null
  let inertChild = false, previous = -1, closed = false, clean = false, ended = false, held = false
  let dispatches = 0, reasons = [], failure = null, invalid = false
  const unsafeSubmission = Array.isArray(trace?.events) && trace.events.some(event =>
    event?.kind === 'submitted' || event?.kind === 'queued')
  const wrongTarget = Array.isArray(trace?.events) && trace.events.some(event => event?.kind === 'wrong-target')
  const fail = code => { failure ??= code }
  function finish() {
    const accepted = !unsafeSubmission && !invalid && !failure && clean && ended && confirmed !== null
    return {
      accepted, dispatches, firstWindow, sent, observed, restored, confirmed,
      delay: time(trace?.delay) ? trace.delay : null,
      tolerance: time(trace?.tolerance) ? trace.tolerance : null,
      deadline: time(trace?.deadline) ? trace.deadline : null,
      byOneSecond: accepted && observed <= 1000, reasons, clean, unsafeSubmission,
      outcome: accepted ? 'accepted' : invalid ? 'harness' : failure ?? 'harness',
      stop: unsafeSubmission || wrongTarget || invalid || held || !clean || failure === 'submitted' || failure === 'harness'
    }
  }
  if (!exact(trace,['synthetic','delay','tolerance','deadline','events']) ||
      trace.synthetic !== true || !Array.isArray(trace.events) ||
      ![trace.delay,trace.tolerance,trace.deadline].every(time) ||
      trace.deadline <= trace.delay + trace.tolerance + 500) {
    invalid = true
    return finish()
  }
  const {delay,tolerance,deadline} = trace
  for (const event of trace.events) {
    const kind = event?.kind
    const keys = kind === 'opportunity' ? ['kind','at','surface'] :
      kind === 'cleanup' ? ['kind','at','discarded','exited','noPending'] : ['kind','at']
    if (closed || !exact(event,keys) || !time(event.at) || event.at < previous) {
      invalid = true
      break
    }
    const {at} = event
    previous = at
    if (kind === 'cleanup') {
      closed = true
      clean = event.discarded === true && event.exited === true && event.noPending === true
      if (!clean) { reasons.push('cleanup'); invalid = true }
      if (!ended && !held) invalid = true
      continue
    }
    if (ended || held || at > deadline) { invalid = true; break }
    if (kind === 'crash') {
      if (!dispatches && at > delay + tolerance) invalid = true
      fail('crash')
      ended = true
      continue
    }
    if (kind === 'window') {
      if (firstWindow !== null) { invalid = true; break }
      firstWindow = at
      continue
    }
    if (kind === 'opportunity') {
      if (dispatches) { invalid = true; break }
      reasons = blockers(event.surface)
      if (firstWindow === null) reasons.push('no-window')
      if (reasons.length) { held = true; fail('hold'); continue }
      // An observed mistimed opportunity still counts. Never schedule a retry.
      sent = at
      dispatches++
      if (Math.abs(sent-delay) > tolerance) fail('harness')
      continue
    }
    if (kind === 'restored') {
      if (restored !== null || firstWindow === null) { invalid = true; break }
      restored = at
      continue
    }
    if (!dispatches) { invalid = true; break }
    switch (kind) {
      case 'inert-child':
        if (inertChild || observed !== null) invalid = true
        inertChild = true
        break
      case 'one': observed ??= at; break
      case 'duplicate': fail('duplicate'); break
      case 'wrong-target': fail('wrong-target'); break
      case 'empty': if (observed !== null) fail('overwritten'); break
      case 'replaced': fail('overwritten'); break
      case 'queued':
      case 'submitted': failure = 'submitted'; ended = true; break
      case 'gap':
      case 'owner-lost': invalid = true; ended = true; break
      case 'confirm-one':
        if (observed === null || restored === null || confirmed !== null ||
            at < observed+500 || at <= restored) invalid = true
        else confirmed = at
        break
      case 'deadline':
        if (at !== deadline) invalid = true
        else if (restored === null) invalid = true
        else if (observed === null) fail('missing')
        else if (confirmed === null) fail('timeout')
        ended = true
        break
      default: invalid = true; ended = true
    }
  }
  if (!closed) { invalid = true; reasons.push('cleanup') }
  return finish()
}
