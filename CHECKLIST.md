# Check preparation before timing

Freeze one target before preparing the apps. Copy this synthetic example to a JSON file and replace the example values with observations from disposable setups. The tool reads a file or stdin offline. It cannot verify the host, inspect binaries or establish equivalence for you.

```json
{
  "workload": "open existing local project",
  "target": {
    "build": "public", "platform": "Windows-11-26100-x64",
    "condition": "host01-warm-returning-v1", "data": "project-fixture-v2-5",
    "provider": "off", "providerId": "none"
  },
  "apps": [
    {
      "app": "A", "version": "1.2.0", "build": "public",
      "platform": "Windows-11-26100-x64", "condition": "host01-warm-returning-v1",
      "data": "project-fixture-v2-5", "provider": "off", "providerId": "none",
      "verified": true, "failures": []
    },
    {
      "app": "B", "version": "3.1.4", "build": "public",
      "platform": "Windows-11-26100-x64", "condition": "host01-warm-returning-v1",
      "data": "project-fixture-v2-5", "provider": "off", "providerId": "none",
      "verified": true, "failures": []
    }
  ]
}
```

```sh
node checklist.mjs prepared.json
node --test checklist.test.mjs
```

Use - as the filename for UTF-8 stdin. All fields are required. The CLI replaces each failure with "withheld" in both the app records and the failure list. Counts and app labels remain visible. Missing file paths and duplicate field names are omitted from CLI errors. The direct JavaScript API retains original failure descriptions and parser diagnostics. Keep these private. Review all other supplied identifiers before sharing. Use public-safe labels and failure codes. Keep personal paths, account details and secrets out.

- Choose one workload and document its timing boundaries. Record each app's actual setup separately. At least two app labels must be distinct after NFC normalization and lowercasing. Use a fixed published version or exact development revision. Different products can share a version. Verify binary provenance separately.
- Select public or development for build. Keep separate studies for these two classes. Match platform including OS build and architecture. The condition identifier points to a frozen protocol covering host, power, display, profile, warmup, cache, deadlines, network and instrumentation. Split differing conditions.
- Match data by a versioned fixture identifier including scale. Confirm successful import and equivalent visible state. Choose off with providerId none, simulated with a fixed replay identifier, or live with a fixed provider, model and settings identifier. Matching live labels cannot guarantee identical replies. For [native startup](STARTUP.md) use public builds with providers off and follow the additional isolation rules.
- Set verified true only after checking all prerequisites manually. Record every preparation failure, including repeats, in failures, for example ["unsupported-import","timeout"]. Keep failed manifests when retrying. Use verified false for unresolved differences.

Exit 0 means the supplied preparation checks passed. Only then are labels returned for [ordering](order.mjs). Exit 2 with ready false withholds labels on mismatches, unverified setups or failures. Check both reasons and failures. Exit 1 indicates invalid input, including duplicate JSON keys, ambiguous labels or missing values. Use checklist(parseInput(raw)) in JavaScript, importing checklist from checklist.mjs and parseInput from report.mjs.

A successful checklist does not automatically set comparable. Keep this manifest with the actual protocol and separately record all attempted timings and failures in [the report](REPORT.md). Recheck conditions at run time.
