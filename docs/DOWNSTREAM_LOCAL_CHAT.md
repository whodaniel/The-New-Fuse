# Downstream-local terminal chat

The public install can talk to an already-running local model without creating a TNF profile or representing itself as an onboarded agent.

```sh
node scripts/tnf-local-chat.cjs --model YOUR_SERVER_MODEL_ALIAS --port 8081
```

Run a trusted OpenAI-compatible model backend on the same VM (e.g., llama.cpp using an already downloaded model and binding to `127.0.0.1`). Substitute the alias reported by that server. This standalone helper uses Node built-ins only. It posts unauthenticated requests exclusively to numeric IPv4 loopback at `/v1/chat/completions`, does not follow redirects, and does not read provider environment, tokens or TNF profiles. Use a backend configured to do local inference; the helper cannot determine whether a separate server itself proxies to cloud. Enter a plain text prompt; use `.exit` to quit. History stays in process memory. The client never offers any model tools or dispatches slash commands.

This proves local model interaction only: not the existing full `tnf tui`, not successful Turn Zero, not federation, and not release or write readiness. Existing `tnf tui`, `tnf boot` and internal Turn Zero stay unchanged. Do not use an origin rewrite, session completion marker or preflight opt-out to make this mode appear canonical. A later explicitly named native command can call the exported `runDownstreamLocalChat(args)` using only this implementation, without initializing the shared action dispatcher. Resolve startup ordering against the existing offline-agent work before integrating it.

```sh
node --test scripts/tnf-local-chat.test.cjs
```

## VM smoke evidence

The exact candidate `32f9600ff9e4ae3f168e64bd793f3c61795a5ab4` ran in a real terminal on the VM against checksummed, loopback-only llama.cpp serving SmolLM2. The model answered the arithmetic prompt with `3+4 = 7.`, the terminal refused `/status`, and `.exit` exited with status 0. This is model-only interaction, not a full TNF boot or canonical onboarding.
