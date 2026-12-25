# Combine frozen session studies

Use this entry point for [frozen studies](STUDY.md) with repeated timings inside each independent session. It checks the original bindings before invoking [equal-session analysis](SESSIONS.md). No applications are launched.

## Prepare the bundle

1. Freeze one protocol per session with the same verified preparation manifest, workload, ordered builds, versions, condition and data. Choose a distinct seed for each session in advance. Use the sampling unit `session`. Round counts may differ but must give complete balanced blocks.
2. Record each session against its **own** frozen protocol. Preserve the full condition string on the timing file and every attempt, including the generated suffix. Keep an independently observed manifest and all failed attempts.
3. Assemble one JSON object with exactly `independent` (boolean) and `sessions` (nonempty array in the predeclared order). Set independence to true only when justified between sessions. Each array entry has exactly four fields.

| Field | Contents |
|---|---|
| id | Unique nonblank session identifier. Case and NFC-equivalent differences do not distinguish IDs. |
| protocol | Entire JSON object saved by study plan, including prepared, rounds, seed, unit and bound condition. |
| actual | Entire observed preparation manifest from that session. |
| data | Entire chronological [report input](REPORT.md), including the bound condition and all attempts. |

Embed objects directly. Paths in the input are not followed. For example, with those three JSON documents per session already saved, assemble the object in a local Node module in this folder.

```js
import {readInput} from './report.mjs'
import {combine} from './combine.mjs'

const rows = ['one','two'].map(id => ({
  id,
  protocol: readInput(id + '-protocol.json'),
  actual: readInput(id + '-observed.json'),
  data: readInput(id + '-measurements.json')
}))
const output = combine({independent: true, sessions: rows})
console.log(JSON.stringify(output, null, 2))
```

For an already assembled bundle, use Node 24 in this folder.

```sh
node combine.mjs bundle.json
node --test combine.test.mjs
```

Use `node combine.mjs -` to read JSON on standard input.

## Checks and results

The combiner regenerates each protocol, checks that the full prepared manifest matches across sessions and checks each observed manifest against its corresponding preparation. A repeated frozen condition is withheld even under a different ID. Each timing file must match its protocol's workload, ordered labels, condition, seed and round count. The original schedule, individual conditions and outcomes are checked by report.mjs. Only when all checks pass does the tool copy the data and replace each bound condition with the verified common target condition. It leaves the original files unchanged.

* **Exit 0** returns equal-session summaries and paired comparisons. App numbers follow the frozen app list. Session numbers follow the supplied order. All positions, including failed attempt positions within each session, start at 1. No names, identifiers, seeds, manifests, raw timings or failure descriptions are echoed. Summaries still reveal aggregate timing information. With fewer than six sessions the paired interval is null. See SESSIONS.md for assumptions and interpretation.
* **Exit 2** retains attempt counts, failed attempt positions, preparation failure counts and issues. It suppresses all pooled summaries and comparisons for any failed, incomplete, unverified, incompatible or repeated study, or if independence is false. No session is dropped or replaced.
* **Exit 1** rejects malformed input, invalid plans, duplicate session IDs or unreadable files. Correct the input format while preserving source evidence.

The tool cannot prove independence, detect omitted entire sessions, or authenticate reported measurements. Retain the ordered list, original protocols and evidence separately. A unique seed alone does not establish a new independent session.
