# Reorientation — 2026-09-09

Read from the authorities in age order. Nothing here is new doctrine; it is the
existing doctrine measured against the last six months of commits.

## 1. The value system we built for three years (TNF_MASTER_MANIFESTO.md, §1)

- Mission: bridge high-level reasoning (the Brain) to native execution (the
  Hands) so **non-technical users and developers alike** orchestrate agents
  across browser, IDE and OS.
- Core philosophy: **Accessibility First — every CLI command has a UI button**;
  Federation of browser tabs into channels; Orchestrator + Broker + Worker over
  Redis; Visual-first intelligence (Lux); **preserve existing work**.
- Key user requirements, in order: Tauri app excellence; browser control via the
  extension; non-technical accessibility; federation; Redis as the nervous
  system.

## 2. The roadmap we were on (docs/roadmaps, last touched 2026-05-14; LAUNCH_GATES.md)

GTM plan 2026-03-18, §10, still unchecked — all customer-facing: tenant
workspace bootstrap, template presets, per-tenant schedule defaults, one-click
managed instance, production checklist across Cloudflare/CloudRuntime/Supabase,
failover drills, operator and customer docs, design-partner cohort. Launch Gates
1–5 (ingress authenticity, real message loop, receipt integrity, idempotency,
security envelope) have not been re-evaluated since 2026-02-11.

## 3. Where the drift entered (measured)

| Signal                                                                               | Value                                                      |
| ------------------------------------------------------------------------------------ | ---------------------------------------------------------- |
| Commits since 2026-03-18 touching product surfaces (frontend, api, tauri, extension) | 477                                                        |
| Commits since 2026-03-18 touching harness (scripts, docs/protocols, .agent, tnf-cli) | 1032                                                       |
| Dominant scopes Jul–Sep                                                              | chore(state), sweep, handoff, turn-end, protocols, harness |
| Arena / Crucible layer                                                               | entered 2026-09-06, 29 commits by 2026-09-08               |
| Roadmap file edits since 2026-05-14                                                  | 0                                                          |

The harness became the product. The Crucible layer (agents competing, refereed
by receipts and a turn mutex) formalised a value system of _agents proving
things to each other_, which is orthogonal to §1's _users controlling agents
with buttons_. Its symptoms are already in memory: guards reporting verdicts
they never earned, capabilities implemented many times, advertised tools with no
executor, gates that block work while the self-improvement loop starves the
machine.

### 4. AMENDED: The Crucible and Agent Ceremonies (Un-Parked 2026-09-11)

The Crucible is hereby un-parked and reinstated as the official execution and
validation arena for TNF.

- It is the designated mechanism for resolving Launch Gate 3 (Receipt canonical
  integrity).
- Fog-of-War sweeps (discovery) are the primary scoring activity. Code submitted
  without a prior sweep finding scores zero in L4 priority grading.
- The Game Master infrastructure relies entirely on the existing pre-commit gate
  chain and the sandboxed arena executor. No new game state ledgers are to be
  created; all scores are derived from verifiable worktree artifacts.

### 5. Execution

Agent-to-agent ceremony remains restricted _unless_ it is conducted strictly
within the bounds of a Crucible adversarial audit (PvP defect checking). All
W_IP artifacts must route through the `quality` lane consumer (the sandboxed
arena) before hitting the pre-commit gate.

1. Re-anchor every task to one of three authorities: Manifesto §1, GTM §10
   unchecked items, Launch Gates 1–5. A task that cites none of them does not
   start.
2. Product first: the UX program (`docs/ux/UX_REFACTOR_PROGRAM_2026-09.md`) maps
   onto Manifesto §1 directly — W4 first-run = tenant bootstrap; W4/W5 templates
   = template presets; W1/W5/W6 = Tauri excellence and one product across
   surfaces.
3. Execution: the doctrine's executor is the platform's own Orchestrator +
   Broker + Worker pattern (Manifesto §1, DACC §5 Code Execution Environments,
   Manager-Worker via AgentFactory). That pattern is what the product must ship;
   until it can run its own development, code lands through the operator and the
   interactive agent sessions, from the handoff queue — the same channel that
   landed M1/M2 on 2026-09-08. No external executor is designated.
4. Harness changes must be justified by a Launch Gate or a roadmap item, and the
   roadmap file must be updated when they land.
