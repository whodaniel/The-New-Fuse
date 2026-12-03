`[CLASS:OPS] [STATUS:ACTIVE] [DOC_TYPE:OPERATIONAL_RUNBOOK] [DOMAIN_SCOPE:TNF_ORCHESTRATION]`

# TNF Super Cycle & Nested Procedures — Operational Runbook

**Last Verified Live:** 2026-12-02 (commits `9fe82213e2`, `e9db1b70cc`,
`8784547bbc`)  
**Governing Authorities:**
`docs/protocols/TNF_CONTINUOUS_SELF_IMPROVEMENT_PROTOCOL.md`,
`docs/protocols/TNF_RESOURCE_GOVERNANCE_MANDATE.md`,
`docs/protocols/TURN_ZERO_MANDATE.md`, `docs/protocols/PROTOCOL_MAP.md`

---

## 1. Layered Super-Cycle Architecture

The TNF Super Cycle operates across four harnessed, protocol-controlled layers.
Every scheduled invocation must pass admission controls before executing work.

```mermaid
flowchart TD
    G["Control Plane & Resource Governance<br/>tnf-launchd-guard.sh -> tnf-resource-guard.cjs -> tnf-fleet-mode.cjs"] --> T1["Tier 1: Master Clock & Federation Bus<br/>tnf super-cycle event|status · tnf-master-clock-super-cycle"]
    G --> T2["Tier 2: Factory Super-Cycle Flywheel (6 Phases)<br/>scripts/orchestrator/supercycle-flywheel.cjs"]
    G --> T3["Tier 3: Outer Loops & Governance Reconciliation<br/>autonomous-self-improvement-loop · tnf-master-reconciliation-runner · tnf-director-loop"]
    T1 --> CLN["Dual-Plane Continuity & Remote Common Ledger (CLNP v1.0)<br/>scripts/protocols/clnp-sync.cjs · Fuse Connect WS :3007 · tnf-network MCP"]
    T2 --> CLN
    T3 --> CLN
```

---

## 2. Control Plane & Resource Governance Invariants

1. **Admission Control (Mandatory Before Every Cycle & Phase):**
   - `scripts/lib/tnf-fleet-mode.cjs` (`~/.tnf/fleet/mode.json`): if
     `mode === "paused"`, chronological jobs, `supercycle-flywheel.cjs`, and
     directive dispatch in `tnf-director-loop.cjs` defer cleanly without
     throwing.
   - `scripts/lib/tnf-resource-guard.cjs` (`preflight`, `systemSnapshot`,
     `isOverloaded`): checks both 1-minute CPU load average and real macOS
     `vm_stat` memory pressure.
   - `scripts/runtime/tnf-launchd-guard.sh`: runs preflight, writes PID
     attribution to `~/.tnf/resource-watchdog/registry/<job>.json` on allow, or
     logs + backs off 20–39s and exits `0` on deny so `KeepAlive` never
     hot-loops.
2. **2-Core macOS Calibration (`TNF_CRON_MAX_LOAD_AVG=32`):**
   - On 2-core macOS hosts, the default load threshold (`max(8, cpus * 4) = 16`)
     causes false-positive pauses during ordinary builds. All core LaunchAgents
     (`com.tnf.resource-watchdog`, `com.tnf.master-reconciliation`,
     `com.tnf.voice-beam-watchdog`, `com.tnf.master-heartbeat`,
     `com.tnf.local-subdirector`, `com.tnf.self-improvement-loop`, and
     `com.thenewfuse.factory-supercycle`) must set `TNF_CRON_MAX_LOAD_AVG=32` to
     match crontab.
3. **Process Registry Split Ownership
   (`scripts/protocols/build-process-registry.cjs`):**
   - `data/protocols/system-processes.json` (git-tracked, `SUPER_ADMIN` /
     `self-edit-gate` governed) + `~/.config/tnf/processes.json` (private tenant
     store) compile into `data/protocols/cron-jobs.registry.json` and
     `data/protocols/chronological-process-catalog.json`.
   - Never hand-edit the generated files; edit the authoritative store and run:
     ```bash
     node scripts/protocols/build-process-registry.cjs && node scripts/protocols/build-process-registry.cjs --verify
     ```

---

## 3. Nested Procedure Verification Commands

### Tier 1 — Master Clock Bus & Federation Gate

```bash
# Compiled fast-path event round-trip (uses packages/relay-core/dist/super-cycle-client.js)
pnpm --filter @the-new-fuse/relay-core run super-cycle:event -- \
  --action register --process-id "probe-id" --name "Probe" --kind "diagnostic-probe" --owner "tnf" --status "running" --result "ok"
pnpm --filter @the-new-fuse/relay-core run super-cycle:status

# Live Cloudflare tnf-sharedstate federation gate check (expects valid HTTP 200 allow + invalid HTTP 422 deny)
node scripts/protocols/synthetic-federation-gate-check.cjs --json

# Chronological runner + sync audit
node scripts/protocols/run-chronological-process.cjs --process-id tnf-master-clock-super-cycle
node scripts/protocols/master-clock-sync-audit.cjs --no-write-report --warn-only --json
```

- **Auth Contract (`TNF_GATE_POLICY_TOKEN`):** Resolved via
  `scripts/lib/tnf-gate-token.cjs` (`process.env` → `~/.tnf/credentials.env` →
  `~/.tnf.local.env`) and verified against `SHAREDSTATE_AUTH_TOKEN` /
  `V3_CONTEXT_AUTH_TOKEN` on `tnf-sharedstate.bizsynth.workers.dev`. Keep
  `SHAREDSTATE_AUTH_TOKEN` synced via
  `wrangler secret put SHAREDSTATE_AUTH_TOKEN --name tnf-sharedstate` without
  mutating `V3_CONTEXT_AUTH_TOKEN`.

### Tier 2 — Factory Super-Cycle Flywheel (`scripts/orchestrator/supercycle-flywheel.cjs`)

Configured on `com.thenewfuse.factory-supercycle` at a **15-minute cadence**
(`SUPERCYCLE_INTERVAL_MS=900000`, matching `DIRECTIVES.md`) so Phase 1 builds do
not starve Phases 2–6:

| Phase                  | Script                                     | Required | Telemetry Output / Operational Note                                                                                                                          |
| ---------------------- | ------------------------------------------ | -------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| 1. Website Testing     | `scripts/swarm/website-testing-agent.cjs`  | Yes      | `.agent/test-reports/test-report-*.json` (frontend/backend build, lint, typecheck, unit)                                                                     |
| 2. Integration Testing | `scripts/swarm/integration-test-agent.cjs` | No       | `.agent/test-reports/integration-report-*.json` (API, Drizzle/migrations, Redis/MCP/Relay)                                                                   |
| 3. UI/UX Testing       | `scripts/swarm/uiux-testing-agent.cjs`     | No       | `.agent/test-reports/uiux-report-*.json` (components, a11y, theme, routing)                                                                                  |
| 4. Continuous Improver | `scripts/improver/scan.cjs`                | Yes      | `tnf doctor`, workspace lint, TODO/FIXME scan → Redis `tnf:master:tasks:planning`. Uses hardened `RedisAgentClient` (`isCleaningUp` + heartbeat `.unref()`). |
| 5. Market Intelligence | `scripts/swarm/news-scout.cjs`             | No       | Writes `.agent/landscape/DAILY_NEWS.md` (zero-mock: requires `TAVILY_API_KEY`, `EXA_API_KEY`, or live `SEARXNG_BASE_URL` in `.env.local`).                   |
| 6. LLM Test Flywheel   | `scripts/swarm/llm-test-flywheel.cjs`      | No       | Consumes `.agent/landscape/DAILY_NEWS.md` and dispatches viability auctions over Redis.                                                                      |

### Tier 3 — Outer Loops, Conformance & Dual-Plane Ledger Sync

```bash
# Outer self-improvement loop (safe dry-run inspection)
node scripts/harness/autonomous-self-improvement-loop.cjs --dry-run

# Master reconciliation across all 6 domains
node scripts/protocols/tnf-master-reconciliation-runner.cjs

# Unified protocol conformance suite + super-cycle/chronological unit tests
node scripts/protocols/run-protocol-conformance.cjs --fast
node scripts/protocols/session-attestation-chain.test.cjs
node scripts/protocols/run-chronological-process.test.cjs
node scripts/protocols/chronological-dispatch.test.cjs
node scripts/protocols/master-clock-sync-audit.test.cjs
node scripts/orchestration/async-coding-orchestration.test.cjs

# Dual-plane CLNP v1.0 remote common ledger sync (read-before-write SHA-256 lock + Founder's Firewall + WS broadcast)
node scripts/protocols/clnp-sync.cjs status --json
```

---

## 4. Related Operational Artifacts

- [Protocol Architecture Map](../protocols/PROTOCOL_MAP.md)
- [Google Jules EOL Migration & Process Preservation Matrix](./JULES_EOL_MIGRATION_AND_PROCESS_PRESERVATION.md)
- [Preserved TNF Engineering Learnings Journal](./ENGINEERING_LEARNINGS_JOURNAL.md)
- [Master Reconciliation Report (Latest)](./tnf-master-reconciliation-report-latest.md)
