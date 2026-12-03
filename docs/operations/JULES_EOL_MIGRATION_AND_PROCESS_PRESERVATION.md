`[CLASS:OPS] [STATUS:ACTIVE] [DOC_TYPE:MIGRATION_PLAYBOOK] [DOMAIN_SCOPE:TNF_ORCHESTRATION]`

# Google Jules EOL (2026-12-31) — Process Preservation & Generalization Matrix

> **Vendor Status:** Google announced Jules turndown on 2026-10-29; Jules
> entered **read-only mode on 2026-11-11** and **winds down permanently on
> 2026-12-31**. Local LaunchAgent `com.thenewfuse.jules-followup` was unloaded
> and disabled on 2026-12-01 (CLNP LEDGER Entry 0076), and 3,156 local session
> logs remain archived under `.agent/jules-logs/`.

## 1. Eight Unique Jules Processes Preserved & Translated for All TNF Agents

| #   | Legacy Jules Process / Source                                                                                         | Unique Capability Worth Keeping                                                                                                                                                     | Generalized TNF Replacement (Provider-Agnostic)                                                                                                             | Key Hardening Added During Translation                                                                                                                                                                                                       |
| --- | --------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1   | `scripts/jules-task-guard.sh` + `isManualFrontendViewingTask()` (`jules-pipeline.cjs`)                                | Zero-token pre-dispatch regex guard blocking visual/browser QA from headless coding workers                                                                                         | [`scripts/orchestration/task-dispatch-guard.cjs`](../../scripts/orchestration/task-dispatch-guard.cjs)                                                      | Generalized across 4 worker capability profiles (`headless-coding`, `browser-vision`, `local-gui`, `research-readonly`) with exact TNF modality routing (`agent-browser`, `Browser Agent`, `TNF iPhone Vision Bridge`).                      |
| 2   | `scripts/jules-publish-prs.cjs` (worktree path) vs `jules-pipeline.cjs` (`git write-tree` shared-tree path)           | Turn any remote/async agent's `unidiffPatch` into a GitHub Draft PR without UI clicking or mutating operator checkout                                                               | [`scripts/orchestration/patch-to-pr-publisher.cjs`](../../scripts/orchestration/patch-to-pr-publisher.cjs)                                                  | Enforces **ephemeral `git worktree`** isolation ONLY (retiring `jules-pipeline.cjs`'s shared-tree mutation that violated Workspace Isolation) + adds **Founder's Firewall pre-push secret scanning** (`secret-patterns.cjs`).                |
| 3   | `scripts/jules-zero-token-framework.cjs` & `scripts/jules-monitor.cjs`                                                | Zero-token state-transition polling + mandatory `requireReviewBeforeApply: true` + automatic approval revocation on merge conflict                                                  | [`scripts/orchestration/async-coding-lifecycle.cjs`](../../scripts/orchestration/async-coding-lifecycle.cjs)                                                | Provider-agnostic state tracking across `agy`, `codex`, `claude`, `gemini`, `hermes`, `local-worktree`, `patch-file`, and archived `jules`; preserves forced review-gate migration & conflict auto-revocation.                               |
| 4   | `scripts/jules-followup-supervisor.sh`                                                                                | Crash-safe supervisor with per-session stall-cycle counters, per-key alert cooldowns, structured heartbeat, and consecutive-error circuit breaker                                   | [`scripts/orchestration/async-coding-lifecycle.cjs`](../../scripts/orchestration/async-coding-lifecycle.cjs) + `scripts/runtime/tnf-launchd-guard.sh`       | Extracted stall-cycle tracking, alert cooldown gating, and consecutive-error circuit breaker as reusable library primitives; all scheduled loops must run behind `tnf-resource-guard.cjs` (`TNF_RESOURCE_GOVERNANCE_MANDATE.md`).            |
| 5   | `scripts/jules-pr-orchestrator.cjs` & `scripts/jules-merge-open-prs.sh`                                               | Risk-ordered Markdown Merge Handoff Board + multi-wave fixed-point merge loop routed through `scripts/safe-merge-to-main.sh`                                                        | [`scripts/orchestration/async-coding-lifecycle.cjs`](../../scripts/orchestration/async-coding-lifecycle.cjs) (`planMergeWave`, `buildMergeHandoffMarkdown`) | **Retires unsafe blind `git merge -X ours` and hardcoded `git rm`**, replacing them with fail-closed conflict isolation + risk-tier ordering (`1-low-docs-tooling` → `2-medium-routing-auth` → `3-high-framework-core`).                     |
| 6   | `packages/protocol-contracts/src/jules.ts`                                                                            | Canonical Zod schemas for async coding session lifecycles, coarse webhook states, and multi-tenant `WebhookContext`                                                                 | [`packages/protocol-contracts/src/async-coding-agent.ts`](../../packages/protocol-contracts/src/async-coding-agent.ts)                                      | Adds provider-agnostic `AsyncCodingProviderIdSchema`, `AsyncCodingSessionStateSchema`, `AsyncCodingWebhookPayloadSchema`, `AsyncCodingChangeSetSchema`, and `TaskDispatchGuardResultSchema`; keeps `jules.ts` as deprecated alias until EOL. |
| 7   | `.Jules/bolt.md`, `.Jules/palette.md`, `.Jules/sentinel.md`                                                           | Persistent repo-local learning journals capturing codebase-specific performance, accessibility, and XSS/secret traps                                                                | [`docs/operations/ENGINEERING_LEARNINGS_JOURNAL.md`](./ENGINEERING_LEARNINGS_JOURNAL.md)                                                                    | Consolidated all 11 repo-specific engineering learnings with provenance attribution for `PerfAgent`, `SecurityAgent`, `CodeQuality-Agent`, and `frontend-verification-qa-agent`.                                                             |
| 8   | `.github/workflows/close-jules-persona-prs.yml` + `scripts/jules-integration.cjs` + `scripts/jules-redis-wrapper.cjs` | Publish-overlay bot PR protection (`whodaniel/The-New-Fuse`); CLI→API fallback gated by `allowedAgents` + `TNF_LOCAL_AUTH`/`SUPER_ADMIN`; shell-free `execFile` Redis worker bridge | Overlay PR Guard pattern + TNF Director Loop / Redis Agent Client                                                                                           | Keep overlay PR protection generalized against _any_ automated bot targeting `whodaniel/The-New-Fuse` instead of `whodaniel/tnf-monorepo`; reuse `execFile` argv-array safety and privileged-auth gating on all new external CLI adapters.   |

---

## 2. File Disposition Summary (Legacy Jules Surface)

- **Active Generalized Replacements (Use These Going Forward):**
  - `packages/protocol-contracts/src/async-coding-agent.ts`
  - `scripts/orchestration/task-dispatch-guard.cjs`
  - `scripts/orchestration/patch-to-pr-publisher.cjs`
  - `scripts/orchestration/async-coding-lifecycle.cjs`
  - `scripts/orchestration/async-coding-orchestration.test.cjs`
  - `docs/operations/ENGINEERING_LEARNINGS_JOURNAL.md`
- **Read-Only Archive / Backward-Compatible Until 2026-12-31:**
  - `.agent/jules-logs/` (3,156 historical session/publish artifacts — retain
    for provenance; export any cloud-only Jules transcripts from the web UI
    before 2026-12-31)
  - `packages/protocol-contracts/src/jules.ts` (marked `@deprecated`, still
    exported for existing callers)
  - `apps/api-gateway/src/gateway/jules-webhook.controller.ts` &
    `packages/coding-agent-delegation/` (extend `CodingAgentProviderId` beyond
    `'jules'` when wiring the next remote coding adapter)
- **Retired / Do Not Re-Enable:**
  - `~/Library/LaunchAgents/com.thenewfuse.jules-followup.plist.disabled-jules-eol-20261201`
    (unloaded 2026-12-01)
  - `scripts/jules-autonomous-loop.sh`, `scripts/jules-followup-*.sh`,
    `scripts/jules-pipeline.cjs`, `scripts/jules-merge-open-prs.sh`,
    `scripts/install-jules-cron.sh` (superseded by the generalized modules
    above + TNF Director Loop / `agy` worktrees)

---

## 3. Related References

- [TNF Super Cycle & Nested Procedures — Operational Runbook](./TNF_SUPERCYCLE_OPERATIONAL_RUNBOOK.md)
- [TNF Master Protocol Architecture Map](../protocols/PROTOCOL_MAP.md)
- [TNF Engineering Learnings Journal](./ENGINEERING_LEARNINGS_JOURNAL.md)
