# Savrion 0.2.0 baseline registration draft

This [patch](savrion-0.2.0.patch) targets [ADEMark at eb03592](https://github.com/zqkra/ademark/tree/eb03592b4bd622a1a50d0f75c0cb9a7fd17ea2e6). It adds Savrion to a disposable copy of the registry and updates its inventory and expected counts. The context in the patch comes from ADEMark under [Apache 2.0](https://github.com/zqkra/ademark/blob/eb03592b4bd622a1a50d0f75c0cb9a7fd17ea2e6/LICENSE). The changes here are by the Desktop Agent Bench contributors.

The [manual check](../.github/workflows/adapter-check.yml) runs four registry tests on both platforms and two additional CLI tests on macOS using pinned Bun archives. The CLI imports a macOS system library. Selecting registry_only checks just the portable subset on Linux. It never submits a change upstream. Passing only shows the draft can be listed locally. It supplies no calibrated profile, gate or benchmark score.

Do not run a reset with this draft. Data paths, update state, window geometry, thread switching and process membership require validation in a dedicated Mac account. Follow [upstream instructions](https://github.com/zqkra/ademark/blob/eb03592b4bd622a1a50d0f75c0cb9a7fd17ea2e6/CONTRIBUTING.md) for calibration, the full test suite and review before any submission.
