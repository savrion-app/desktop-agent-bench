# Open a project and navigate files

Run from the toolkit directory with Node.js 24. This is a small, offline folder workload. It calls no Git tools, initializes no repository and creates no links. It produces files for a study and does not drive an app or measure latency by itself.

## Prepare a trial

Choose a trusted, existing local scratch parent outside any working tree. Supply an absolute path for one **new** child directory. For example, on Windows use PowerShell in a disposable test environment.

```powershell
node --test project.test.mjs
node project.mjs (Join-Path $env:TEMP 'grid-trial-001')
```

On Linux or macOS, resolve the temporary parent to its physical path first.

```sh
node --test project.test.mjs
parent=$(cd "${TMPDIR:-/tmp}" && pwd -P) && node project.mjs "$parent/grid-trial-001"
```

Change the trial number for each fresh run. The generator refuses existing destinations, including empty directories. It checks ancestors for symbolic links and .git markers. Use a private local directory that other processes cannot change during creation. Path checks cannot prevent a concurrent directory swap. A failed write can leave a partial tree. Use a new path for the next run. The generator has no cleanup or overwrite mode.

Success prints one JSON line. Version 1 contains 102 files, 12 subdirectories and 43,915 bytes of UTF-8 text with LF endings. The SHA-256 digest is `3a8a9cc2b4530c4c31f9f33b484a395dce0b399f4dea69a6e5d58938149f7125`. It covers each relative path with forward slashes, a zero byte, its content and a zero byte in generation order. Timestamps, file permissions and the destination name are outside the digest. Save the output outside the project.

## Record three separate observations

Start with the app running, a disposable profile, identical window dimensions and no selected project. Prepare the fixture before timing. Use the same input method, display scale and recording rate across products. Keep first opens separate from reopens. Freshly generated files may already be in the OS cache.

1. **Open folder.** Start on confirmation of the selected folder in the picker. Stop at the first frame showing a usable project file tree with README.md and src available. Confirm that clicking README.md works. Record prompts, timeouts and missed clicks separately. If a folder requires initializing Git, or the app has no comparable file tree, mark this workload unsupported.
2. **Navigate the tree.** With README.md open and src collapsed, start at the click to expand src. Expand zone-10 and select row-10-10.js. Stop when the editor displays `// Grid row 10-10`. Report elapsed time and the number of input actions. Manual timing includes operator movement.
3. **Switch files.** Open data/areas.csv, then return to the JavaScript file. With both entries visible, time the selection of areas.csv until the header `sample,area` appears. Use the same surface across products, either tree or tabs. Record the choice. If the editor restores a different scroll position, verify the expected visible row or exclude that observation with a reason.

Use balanced run order and the same number of warmups per product. Keep failures in the trial log. Avoid pooling these measurements with startup, chat replay, search or repository-indexing results. The workload makes no claims about large repositories, live agents or Git operations.
