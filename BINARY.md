# Paired startup success

Use this helper for one [startup](STARTUP.md) condition and assigned delay. Verify both observations in every matched pair, including failed launches. Each pair must be independent of other pairs. Within-pair dependence is expected. Use the same definition of success for both arms. Acceptance after restoration and observation by a deadline are distinct endpoints. Analyze them separately.

```js
import { pairedBinary } from './paired-binary.mjs'

const pairs = [
  { a: true,  b: true,  first: 'a' },
  { a: false, b: true,  first: 'b' },
  { a: false, b: false, first: 'b' },
  { a: true,  b: false, first: 'a' }
]
console.log(pairedBinary(pairs, 'example'))
```

In this synthetic example each arm accepted two of four attempts. There is one success unique to each arm and the paired difference is zero. Run `node --test paired-binary.test.mjs startup.test.mjs` for offline checks.

## Input and output

Pass a nonempty array and a nonblank text seed. Every record must contain exactly two boolean outcomes and the label of the arm launched first. False means a recorded unsuccessful trial. A missing record or an unreliable harness needs investigation before inference. The helper does not validate scheduling, independence, deadlines or protocol equivalence. The startup wrapper checks order and withholds inference for undeclared independence, dispatch outside tolerance or harness failure.

* `n` counts pairs. Each arm reports `accepted`, `attempted`, `rate` and `zeroMissUpper95`. All rates and bounds are fractions. Multiply a difference by 100 for percentage points.
* `both`, `neither`, `aOnly` and `bOnly` count mutually exclusive outcomes. `discordant` sums the two one-sided counts. `delta` is (bOnly − aOnly) / n. A positive value favors B for this endpoint. Failures remain in the denominator.
* `byFirst.a` and `byFirst.b` repeat the counts, rates and difference within each order. An empty stratum has null rates and difference. The pooled difference weights the observed order frequencies. Inspect both strata, especially when directions differ.
* `ci95` covers the paired success-rate difference using a seeded 10,000-draw percentile bootstrap. Draw whole pairs with replacement within each launch order, preserving the original number of each order. For this endpoint both ties contribute zero. Sampling the counts of −1, 0 and +1 is equivalent to sampling those pairs. Use nearest-rank 2.5th and 97.5th percentiles. The helper returns null and gives a reason in `withheld` if either order has fewer than two pairs or if both strata individually have constant paired differences. In startup output check both top-level `withheld` and `inference.withheld`.
* With zero misses in an arm, `zeroMissUpper95` gives the exact one-sided 95% binomial upper limit on that arm's **miss probability**. Solve (1 − p)ⁿ = 0.05. For 100 successes in 100 independent trials the bound is about 2.95%. With any miss or no trials the field is null. It assumes independent trials with a common miss probability. If order changes risk, inspect the separate order bounds. These limits are marginal and do not provide simultaneous coverage.

## Plan before collecting data

Run the calculator from this folder. Its three inputs in order are the target upper bound after zero misses, assumed per-attempt miss rate and desired probability of observing at least one miss. Use fractions strictly between 0 and 1. The numbers below are hypothetical design inputs. They provide no evidence about a product.

```sh
node precision.mjs 0.01 0.005 0.90
node --test precision.test.mjs paired-binary.test.mjs startup.test.mjs
```

In JavaScript call `precision({target:0.01, missRate:0.005, chance:0.90})` from precision.mjs. The module also exports `zeroMissUpper95(n)` and `probabilityOfMiss(n, missRate)` for a proposed positive count of pairs.

| Output | Example | Meaning |
|---|---:|---|
| forBound | 299 | Minimum attempts **per arm** for an exact one-sided 95% upper limit of at most 1% if every attempt succeeds. |
| forDetection | 460 | Minimum attempts per arm for at least 90% probability of observing a miss if the true rate is 0.5%. |
| pairs | 460 | Larger requirement rounded up to an even number for balanced order. |
| perOrder | 230 | Pairs in each of AB and BA. |
| launches | 920 | Two measured launches per pair for one condition and assigned delay. Warmups are separate. |
| upper95IfZero | 0.0064913 | Conditional upper miss-rate limit for an arm with zero misses in the planned trials. |
| detectionProbability | 0.900318 | Chance of seeing at least one miss in the specified arm at the assumed rate. |

With n independent trials at constant miss probability p, the probability of at least one miss is 1 − (1 − p)ⁿ. The zero-miss upper limit solves the same equation at 95% detection. Setting both rate inputs to 0.01 and the chance to 0.95 gives 299 trials for each requirement, rounded to 300 pairs. These are alternative possible outcomes of a fixed design. If a miss actually occurs, the zero-miss bound no longer applies. Retain all attempts. Do not stop or restart after seeing the results.

Plan separately for each delay and condition. Each pair supplies one observation per arm. Outcomes inside a pair may be dependent, so the two arms do not give twice the independent evidence for either arm. The calculator gives neither a joint guarantee for both arms nor a probability of a miss in either arm combined. If order changes risk, plan the required independent count separately within each order. Only half the balanced pairs belong to each order.

**Precision and bootstrap uncertainty answer different questions.** The planner uses an assumed rate to size a fixed experiment for marginal reliability. The paired bootstrap estimates uncertainty in the observed B-minus-A difference from discordant outcomes. All-success data can support a useful one-arm upper bound while the paired bootstrap has no variation. Increasing bootstrap draws adds no independent trials. Sizing a comparison for a particular difference needs assumptions about discordance, effect size and dependence. This calculator does not estimate that power.

## Limits

Two per order is a minimum for observing variation. It does not imply reliable coverage. Sparse discordance, imbalanced order or a constant stratum can produce misleadingly narrow intervals. An observed zero difference does not establish equivalence. No correction is made for multiple endpoints, machines or delays. Shared session noise requires a separate analysis resampling independent sessions or machines with their schedules intact. This helper makes no inference about latency or overall product speed.
