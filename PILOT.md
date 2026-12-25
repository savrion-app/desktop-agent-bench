# Windows eligibility pilot

Manual workflow for the public repository. One fresh standard Windows runner per pinned setup file. The installer must match both the release byte count and the fixed SHA-256 digest in pilot.json. The script installs into a new temporary directory and starts only the expected executable in an isolated job. No sign-in or prompt is supplied. The runners have internet access and applications may perform first-run network activity.

This is an instrumentation check. Different virtual machines, first-run dialogs, different backgrounds and unobserved helpers make results unsuitable for a performance ranking. No desktop pictures, user input, credentials or application logs are collected.

First window means the observer found a main window belonging to the original process. This can be a splash screen. It does not show when the app can accept typing. After 150 seconds the observer samples job members every second for one minute. It records private committed bytes, not resident memory. CPU uses a single logical core as denominator. The job reports incomplete scans or changing membership as failures. It does not attempt to interact with prompts.

In [the first trial](https://github.com/savrion-app/desktop-agent-bench/actions/runs/51857426557), all three installers passed integrity checks and exited successfully. Orca failed the executable version check. With a 60-second settling period, Savrion and T3 Code both changed job membership during observation. The next protocol gives every app the same 150-second settling period and logs numeric executable versions for diagnosis. Keep these trials separate.

Use the PILOT line to inspect each run. Keep failed attempts. Neither a successful workflow nor valid counters demonstrate equivalent work. See [the comparison requirements](COMPARISON.md).

Run `node pilot-report.mjs observation.json` on a saved PILOT line. Exit 0 means complete counters, 2 means recorded failure, and 1 means invalid input. The report withholds metrics for failures.
