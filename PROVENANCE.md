# Check a saved pilot series against a collection record

Run from the toolkit root with Node 24. This offline reader uses the sibling report and repeat modules. It reads three supplied UTF-8 JSON files, prints a small ledger and makes no network requests.

~~~sh
node --test provenance.test.mjs
node provenance.mjs pins.json metadata.json series.json
~~~

Use this to catch later substitutions or mistakes when reassembling a known collection. Keep the original collection record separately. Generating new pins from the files under review cannot verify their origin.

## Inputs

**pins.json** records the source revision, exact series file SHA-256 and expected jobs for each run. Obtain these independently at collection time. These synthetic IDs and digests illustrate the shape only.

~~~json
{
  "revision":"aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
  "seriesSha256":"bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb",
  "runs":[
    {"id":101,"jobs":{"orca":11,"savrion":12,"t3":13}},
    {"id":102,"jobs":{"orca":21,"savrion":22,"t3":23}},
    {"id":103,"jobs":{"orca":31,"savrion":32,"t3":33}}
  ]
}
~~~

**metadata.json** is an array in the same run order as the pins. Each element contains a sanitized run and attempt-specific matrix. Include at least three complete runs on the same revision. Below is the first element for the illustrative pins. Supply only the fields shown. Exclude runner and account identities, URLs, step output and logs. Job order is immaterial.

~~~json
{
  "run":{
    "id":101,"head_sha":"aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
    "run_attempt":1,"status":"completed","conclusion":"success",
    "head_branch":"main","path":".github/workflows/windows-pilot.yml",
    "workflow_id":468514095,"event":"workflow_dispatch",
    "repository":"savrion-app/desktop-agent-bench","private":false
  },
  "matrix":{
    "total_count":3,
    "jobs":[
      {"id":11,"run_id":101,"head_sha":"aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa","run_attempt":1,"status":"completed","conclusion":"success","name":"inspect (orca)","labels":["windows-2022"]},
      {"id":12,"run_id":101,"head_sha":"aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa","run_attempt":1,"status":"completed","conclusion":"success","name":"inspect (savrion)","labels":["windows-2022"]},
      {"id":13,"run_id":101,"head_sha":"aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa","run_attempt":1,"status":"completed","conclusion":"success","name":"inspect (t3)","labels":["windows-2022"]}
    ]
  }
}
~~~

**series.json** is the unchanged [pilot repeat series](PILOT.md). Use one job-v1 observation per run and product, keeping failures. Run IDs in this file are decimal strings. The two metadata files use positive safe integer IDs. Reformatting the series changes its digest.

## Result and limits

The module exports bindProvenance(pinBytes, metadataBytes, seriesBytes) for three Uint8Array inputs. The ledger records supplied job IDs, product versions, completion flags and digests. Each inputSha256 covers JSON.stringify of the parsed input in JavaScript key order. Only seriesSha256 covers the entire original file. Keep the ledger private when run or job identifiers should stay private.

Exit 0 means the supplied records agree and the samples completed. Exit 2 keeps the ledger when at least one observation failed despite a successful workflow. Exit 1 rejects inconsistent or malformed files, unsuccessful jobs, reruns and other workflows without echoing input or file names.

Job IDs are absent from the series. Joining by run and product assumes the original collector assigned each observation correctly. The reader cannot authenticate user-supplied metadata or prove collection mode, guard behavior, screen equivalence, typing readiness or product rankings. The ledger sets comparable to false.
