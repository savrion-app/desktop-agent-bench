# Can these four desktop apps take the same test?

Start with one question. Can a returning user of a public Windows x64 release open an empty agent draft offline, with no account, provider, project or previous conversation? Check each product separately before timing any pair. No pair has qualified yet.

## What the installed apps exposed

| Windows release | Evidence on a fresh machine | What still needs checking |
|---|---|---|
| Savrion 0.2.0 | [An accessibility edit passed](https://github.com/savrion-app/desktop-agent-bench/actions/runs/51876471122/job/160385479126). One character appeared in the empty New chat field and two later readings were empty after clearing. [One focused Unicode key passed](OBSERVATIONS.md#can-an-already-focused-draft-receive-a-key). | Launch-time keyboard readiness, draft state after restart and offline operation |
| T3 Code 0.1.17 | The scratch draft retained and cleared a character on [Server 2022](https://github.com/savrion-app/desktop-agent-bench/actions/runs/51881596959/job/160401969551) and [Server 2025](https://github.com/savrion-app/desktop-agent-bench/actions/runs/51885155556) without signing in or setting up an agent. [One focused Unicode key passed](OBSERVATIONS.md#can-an-already-focused-draft-receive-a-key). | Launch-time keyboard readiness, restart and offline operation |
| Orca 1.4.323 | [Setup controls confirmed twice](https://github.com/savrion-app/desktop-agent-bench/actions/runs/51883084563). The visible editor was outside onboarding. No button was pressed. | No verified project-free, provider-free path on a fresh install. Excluded from the draft trial. |
| ChatGPT desktop with Codex | No pinned desktop session | Establish a redistributable test setup and sign-in requirements |

The [Savrion check](PILOT.md#savrion-draft-editing-check) ran on Server 2025. The [T3 check](PILOT.md#t3-scratch-value-test) used forced accessibility and a scratch project behind the Start without a project option. Both ran after startup on internet-connected machines. Neither requested keystrokes or submission. These different conditions cannot establish a head-to-head time to first input.

### Why Orca has no draft row

The [dismiss action](https://github.com/stablyai/orca/blob/v1.4.323/src/renderer/src/components/onboarding/use-onboarding-flow-actions.ts#L265-L276) closes onboarding. It does not itself open a chat. The [new agent tab shortcut](https://github.com/stablyai/orca/blob/v1.4.323/src/renderer/src/components/terminal/keyboard-shortcuts/agent-tab-shortcut-launch.ts#L61-L88) takes a workspace ID and an agent, or reports a missing CLI. [Floating workspaces](https://github.com/stablyai/orca/blob/v1.4.323/src/shared/settings/floating-workspace-cohort.ts#L25-L35) have separate eligibility requirements. This source review and the read-only onboarding check leave the fresh-install draft unverified. They do not establish that all Orca users need a Git repository.

## Release register

The three GitHub releases below define one fixed study. Record the exact package SHA-256, verification evidence, installed build and architecture before accepting a slot. A version name alone cannot establish provenance. Keep any later upgrades in a new study.

| Product | Target | What must be established |
|---|---|---|
| [Savrion 0.2.0](https://github.com/savrion-app/savrion/releases/tag/v0.2.0) | `Savrion-0.2.0-setup.exe` | Record WebView2 version. Check the installed app can reach the empty draft without a provider. Exclude the browser demo and pretend-agent mode from this providers-off trial. |
| [T3 Code 0.1.17](https://github.com/pingdotgg/t3code/releases/tag/v0.1.17) | `T3-Code-0.1.17-x64.exe` | Check whether the desktop opens a draft before [provider setup](https://github.com/pingdotgg/t3code/blob/v0.1.17/README.md#L63-L67) and whether its server survives exit. [Replay](https://github.com/pingdotgg/t3code/blob/v0.1.17/docs/operations/00_development.md#L49-L52) is documented for development. Packaged replay remains unverified. |
| [Orca 1.4.323](https://github.com/stablyai/orca/releases/tag/v1.4.323) | `orca-windows-setup.exe` | Verify x64 architecture, startup without a project and availability of an agent draft. The [startup harness](https://github.com/stablyai/orca/blob/v1.4.323/tests/tools/benchmarks/startup-time-bench.mjs#L41-L105) tracks internal events. Workspace hydration alone cannot confirm keyboard readiness. |
| [ChatGPT desktop with Codex](https://developers.openai.com/codex/enterprise/windows-deployment/) | x64 desktop package, exact revision open | **Hold outside the timed lineup.** Pin the actual MSIX version, digest, dependencies and applicable deployment license. Confirm the installed product opens to Codex and can reach a draft without authentication. Offline distribution describes installation. Guest use remains unverified. Exclude CLI and Classic. |

Keep all four entries in the register even if only two can be timed. Missing evidence means **untested**. A confirmed login or project requirement means **ineligible for this condition**. A crash or timeout in an eligible run means **failed attempt**. Record the exact observed barrier and avoid generalizing to other releases or signed-in use.

## Precheck before comparing a pair

1. **Freeze the host.** Use a disposable guest on an isolated test desktop, with no shared folders, clipboard, host credentials, synced accounts or agent forwarding. Match Windows build, CPU allocation, RAM, GPU acceleration, foreground visibility, screen size, scale, locale, keyboard layout, accessibility settings and power plan. Keep loopback available and deny outbound access equally. Record any runtime or dependency that requires setup before isolation.
2. **Prepare independent snapshots.** Use one release per copy of the same clean standard-user image. Start without agent tools, extensions, imported data or existing services. Record the first launch separately, including any installer auto-launch. Stop before sign-in, permission escalation or a request for real data. Save a returning snapshot only if normal setup reaches the required empty draft. Verify a complete exit including helpers before relaunch. Separate reconnects to a resident process.
3. **Prove the endpoint.** In an untimed discovery slot verify the editor is an agent message field, type one harmless character, observe it locally and clear it without sending. Confirm that OS accessibility can read the field and the draft stays empty on restart. A terminal, project search, ordinary file editor and login form are different targets. Record focus separately from character acceptance.
4. **Freeze each pair before measurement.** Keep first-run discovery outcomes for every product. For any two eligible products archive their [preparation manifest](CHECKLIST.md), binary evidence, fixed condition, order seed and independent snapshots. Preserve rejected manifests. Compare only the selected pair and state why the other products did not enter.

### Offline checklist example

Save this example as `prepared.json` in a scratch directory. From the toolkit folder run `node checklist.mjs <path-to-prepared.json>` with Node.js 24. This deliberately incomplete example should return exit 2 and no schedule labels. It does not inspect or launch either product.

```json
{
  "workload": "returning empty agent draft",
  "target": {
    "build": "public", "platform": "Windows-11-26100-x64",
    "condition": "guest01-warm-returning-offline-v1", "data": "empty-draft-v1",
    "provider": "off", "providerId": "none"
  },
  "apps": [
    {
      "app": "Savrion", "version": "0.2.0", "build": "public",
      "platform": "Windows-11-26100-x64", "condition": "guest01-warm-returning-offline-v1",
      "data": "empty-draft-v1", "provider": "off", "providerId": "none",
      "verified": false, "failures": ["artifact-unverified", "draft-untested"]
    },
    {
      "app": "T3 Code", "version": "0.1.17", "build": "public",
      "platform": "Windows-11-26100-x64", "condition": "guest01-warm-returning-offline-v1",
      "data": "empty-draft-v1", "provider": "off", "providerId": "none",
      "verified": false, "failures": ["artifact-unverified", "draft-untested", "server-exit-untested"]
    }
  ]
}
```

Replace the example platform and condition with your recorded setup. Use the same schema for Orca or a pinned Codex build. Record actual failures and keep `verified` false until all checks pass. An absent release number stays outside the manifest. Exit 1 indicates invalid input. Exit 0 checks your declarations only.

## What to measure next

| Question | Controlled action | Withhold comparison if |
|---|---|---|
| Can the user type? | Follow [STARTUP](STARTUP.md) in balanced pairs. Start at the launch request, dispatch one OS key at a predetermined delay and confirm exactly one retained character after restoration and 500 ms. Include lost input. | Either arm needs forced focus, a provider, a different screen or a different observation method. |
| What does idle cost? | Use separate empty launches. After 60 s settling, sample once per second for 60 s. Include all attributed child and detached processes. Report CPU as a share of machine capacity, private working set and private bytes separately. | Background work persists, process ownership is uncertain or the screen differs. Keep the trace and explain the gap. |
| Can someone open a folder? | Separately try [the same local folder](PROJECT.md) with the same digest, no Git and no provider. Record navigation and file visibility only where available. | A product requires a repository, terminal or agent to reach the intended view. Start a separate matched repository study if needed. |
| Can someone finish a task or switch between old chats? | Defer until supported packaged fixtures reproduce the same messages, history size, visible state and provider behavior. Use [ONBOARDING](ONBOARDING.md) for a separate task study. | A live model, development replay or restored workspace tabs would stand in for the shared workload. |

Keep distribution sizes, first-run barriers and returning-user timings in separate tables. Publish eligibility counts, missed attempts and the product versions alongside any result. Follow [privacy guidance](PRIVACY.md) before sharing.
