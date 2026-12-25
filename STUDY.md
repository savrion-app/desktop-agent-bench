# Keep the plan and the results together

For manual timing studies, start with the preparation manifest. The sample below uses invented data and the two-round example for A and B.

```sh
node save.mjs protocol.json study plan prepared.json 2 example independent
node order.mjs 2 example A B
node study.mjs begin protocol.json journal
node record.mjs journal add 1 A 24
node record.mjs journal add 2 B 21
node record.mjs journal add 3 B 23
node record.mjs journal add 4 A 26
node save.mjs measured.json record journal export comparable
node study.mjs check protocol.json prepared.json measured.json
```

For an actual experiment, prepare two separate manifests.

The last argument to plan identifies the sampling unit. Use independent only for independent rounds. Omitting it selects session mode and withholds the pooled ranking. Keep correlated rounds together and follow [the session guide](SESSIONS.md).

The journal's condition includes a short identifier derived from the exact plan, including versions, rounds, unit and seed. Use begin to set it automatically. A file recorded for one plan will not pass the check for another just because the A and B labels match. This identifier does not authenticate data.

1. Before measuring, choose [one target](CHECKLIST.md), labels, versions and data. Verify the setup. Save the original plan with your chosen number of rounds and seed. Archive that plan independently before running. Never replace the original when a trial fails.
2. Follow the generated order and use [the recorder](RECORD.md) or an equivalent instrument. Document all failed attempts. Make a separate observed manifest from the equipment and builds actually used. Mark failures and deviations in the trial log too.
3. Run `node study.mjs check protocol.json observed.json measurements.json`. The output is a plain-text [timing report](REPORT.md). Exit 1 indicates an input problem. Exit 2 withholds the ranking on mismatched preparation, altered settings, failures or conflicting measures.

This catches accidental changes to the declared labels, operating conditions, versions, seed and schedule. It cannot detect deliberate edits, verify that builds were genuine, or recover missing raw records. Keep independent evidence. The plan includes your private labels and seed. Review [privacy guidance](PRIVACY.md) before sharing.

For paired startup input trials, follow [the startup protocol](STARTUP.md) instead. Those trials count failed opportunities and analyze each target delay separately.
