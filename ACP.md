# Offline ACP stream check

This fixture answers five synthetic markers with canned grid text over stdin and stdout. It measures no desktop, model or account. Run from the toolkit root with Node 24.11 or later in the Node 24 series.

```sh
node --test acp-responder.test.mjs
node acp-demo.mjs
```

The demo starts only the included responder, using the current Node executable, no shell, a minimal environment and Node permissions with read access to the script. It sends fixed JSON lines through a pipe, closes stdin and checks all 104 responses and notifications in memory. It expects initialization, a new session, rejection of a prompt with extra context, 100 exact fragments for BENCH-1 and one end_turn. A mismatch or nonempty stderr fails the demo.

```text
Synthetic ACP passed. Extra context rejected. 100 ordered chunks, then end_turn.
```

The tests and demo import [fixtures.mjs](./fixtures.mjs). The responder itself uses only built-in Node APIs. It reads no project files, invokes no tools or subprocesses and makes no network requests. Node permissions are a precaution. They do not prove network isolation. Use only the reviewed script in a disposable, offline environment without credentials or real data. Only synthetic identifiers belong on the wire, since responses include request IDs.

## Accepted exchange

[ACP v1 initialization](https://agentclientprotocol.com/protocol/v1/initialization), [session setup](https://agentclientprotocol.com/protocol/v1/session-setup) and [prompt turns](https://agentclientprotocol.com/protocol/v1/prompt-turn) are deliberately restricted. UTF-8 frames end in LF. Each frame has at most 65,536 bytes before LF. Use safe integer IDs or strings of 1–128 ASCII letters, digits, dot, underscore, colon or hyphen. Duplicate JSON keys and malformed UTF-8 fail before dispatch.

```jsonl
{"jsonrpc":"2.0","id":0,"method":"initialize","params":{"protocolVersion":1,"clientCapabilities":{}}}
{"jsonrpc":"2.0","id":1,"method":"session/new","params":{"cwd":"/synthetic","mcpServers":[]}}
{"jsonrpc":"2.0","id":2,"method":"session/prompt","params":{"sessionId":"grid-1","prompt":[{"type":"text","text":"BENCH-1"}]}}
```

- Initialization selects v1 even when offered v2. Each session gets one grid model. No authentication, session restoration, permission changes, tools, resource links, attachments or MCP servers. Unsupported requests receive fixed errors. This subset does not implement full ACP.
- The usual prompt contains a single text block equal to BENCH-1 through BENCH-5. A narrow [T3-shaped wrapper](https://github.com/pingdotgg/t3code/blob/v0.1.17/packages/provider-core/src/server/orchestrationInstructions.ts#L117-L149) may surround that marker. Only a wrapped marker can carry one more text block consisting solely of a runtime_info element. Extra app context, trailing runtime instructions, competing markers and nonempty MCP lists fail closed. Wrapper instructions and object-valued _meta are inert. These checks do not validate the origin of the input.
- One active turn per session. A session/cancel notification with the sessionId and no request ID ends the original turn with cancelled. The process finishes pending turns on EOF. IDs restart per process, so identify a stream by process, session and synthetic lane together.
- The five-session test uses a virtual clock for the [parallel workload](./PARALLEL.md). Every lane emits 100 sequenced fragments with a target interval of 20 ms. The final fragment precedes end_turn. Real processes have independent starts, timer drift and pipe buffering. A matching stream does not establish client rendering, latency or fairness.

## Desktop limits

A successful probe only checks setup. [Savrion v0.2.0](https://github.com/savrion-app/savrion/blob/v0.2.0/docs/guide/agents.md#L128-L136) can add notes in some modes. [T3 Code v0.1.17](https://github.com/pingdotgg/t3code/blob/v0.1.17/packages/provider-acp/src/server/adapter.ts#L12309-L12350) can add context and runtime instructions. Its [MCP bridge](https://github.com/pingdotgg/t3code/blob/v0.1.17/packages/provider-acp/src/server/adapter.ts#L1337-L1355) can also make a session ineligible. Report incompatible inputs as unsupported. No packaged desktop or live provider was exercised by this check.
