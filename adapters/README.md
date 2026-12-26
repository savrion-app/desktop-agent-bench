# Savrion 0.2.0 baseline registration draft

This [patch](savrion-0.2.0.patch) targets [ADEMark at eb03592](https://github.com/zqkra/ademark/tree/eb03592b4bd622a1a50d0f75c0cb9a7fd17ea2e6). It adds Savrion to a disposable copy of the registry and updates its inventory and expected counts. The context in the patch comes from ADEMark under [Apache 2.0](https://github.com/zqkra/ademark/blob/eb03592b4bd622a1a50d0f75c0cb9a7fd17ea2e6/LICENSE). The changes here are by the Desktop Agent Bench contributors.

The [manual check](../.github/workflows/adapter-check.yml) runs four registry tests on both platforms and two additional CLI tests on macOS using pinned Bun archives. The CLI imports a macOS system library. Selecting registry_only checks just the portable subset on Linux. It never submits a change upstream. Passing only shows the draft can be listed locally. It supplies no calibrated profile, gate or benchmark score.

Do not run a reset with this draft. Data paths, update state, window geometry, thread switching and process membership require validation in a dedicated Mac account. Follow [upstream instructions](https://github.com/zqkra/ademark/blob/eb03592b4bd622a1a50d0f75c0cb9a7fd17ea2e6/CONTRIBUTING.md) for calibration, the full test suite and review before any submission.

## Check the release before calibration

Run `python3 -I adapters/check-release.py` from the toolkit root to verify the pinned [Apple Silicon archive](https://github.com/savrion-app/savrion/releases/tag/v0.2.0) in memory. It checks the archive digest, bundle fields, Mach-O architecture and main executable. No files are extracted or launched.

The main executable in that tarball has SHA-256 `d1f6ed49cadd63dd9805ee93e05ac9fe15188a71f10fdba2dce67a2decd7eda0`. On the calibration Mac, independently run `shasum -a 256 /Applications/Savrion.app/Contents/MacOS/savrion`. Investigate differences before testing. Use the actual installed executable for the profile. The DMG and archive hashes describe different files.

## Check the installed baseline on the calibration Mac

From a dedicated, disposable `ademark` account on Apple Silicon, run `node adapters/mac-preflight.mjs` with native Node 24 in the toolkit root. Use no arguments. The helper checks the account, bundle directories, Info.plist, arm64 executable header and SHA-256 against the pinned tarball. It reads only fixed paths in /Applications and runs the system id and plutil utilities. It does not launch Savrion, read agent credentials, reset data or contact a server.

An exit code of 1 reports the step to investigate. In particular, stop at `release-digest` if the installation differs from the verified archive. A successful result says `metadata-only`. It does not check code signing, data paths, permissions, display bounds or calibration. Use the [upstream guide](https://github.com/zqkra/ademark/blob/eb03592b4bd622a1a50d0f75c0cb9a7fd17ea2e6/GUIDE.md) for the remaining work. Keep reset disabled until the profile and a disposable seed are reviewed.

Run `node --test adapters/mac-preflight-check.mjs` for the injected tests. An additional in-memory check on Windows used the pinned release executable with simulated Mac metadata, then rejected a one-byte modification. The installed Mac check is still unverified.

## Adapter interface

The [updated Mac and Linux checks](https://github.com/savrion-app/desktop-agent-bench/actions/runs/51890197620) verified that the draft now exposes the following provisional steps. They were checked against [Savrion 0.2.0 source](https://github.com/savrion-app/savrion/tree/24be710969ae874465fc6134bb6adc07db4afd6e) without running the app.

| Action | Source evidence | Verify during calibration |
|---|---|---|
| Open by bundle ID | [dev.savrion.desktop](https://github.com/savrion-app/savrion/blob/v0.2.0/packaging/mac/bundle.mjs#L35) | Correct release opens on the dedicated Mac |
| New chat | [Command translation](https://github.com/savrion-app/savrion/blob/v0.2.0/ui/src/command.ts#L19-L31) and [Cmd+N](https://github.com/savrion-app/savrion/blob/v0.2.0/ui/src/keys.tsx#L41) | New thread keeps the intended project and agent and focuses the composer |
| Send | [Enter in the composer](https://github.com/savrion-app/savrion/blob/v0.2.0/ui/src/composer.tsx#L623-L633) | Idle composer, no menu, composition or dictation, exactly one intended submission |

Five fields remain unfilled on both hosts. Measure composerRect, threadRect and focusClick, inspect masks and check whether any launchAgents exist. A real profile overrides the draft actions. The operator must verify all three actions and the reset boundaries before the five-run gate.

The [Linux conformance run](https://github.com/savrion-app/desktop-agent-bench/actions/runs/51873382649) passed the upstream checkAdapter function for the registered draft with no app installed. Its eight unfilled fields were composerRect, threadRect, focusClick, masks, launchAgents, timed.launch, timed.newThread and timed.send. Inspect each during calibration. For example, an empty launchAgents list is appropriate if there are no launch agents. An interface pass does not imply a usable profile.
