# TNF Master Protocol Architecture Map & Logical Hierarchy

[CLASS:PRIME] [STATUS:ACTIVE] [DOC_TYPE:INDEX]

**Canonical Location:** `docs/protocols/PROTOCOL_MAP.md`  
**Last Revised:** 2026-12-02  
**Authority:** Sub-Director Swarm / Master System Architect

---

## Executive Overview

The New Fuse (TNF) operates on a **staged, multi-tiered protocol hierarchy**.
Every protocol file in `docs/protocols/` belongs to a specific functional tier
and connects logically to sibling and child sub-protocols.

This document provides the authoritative map, logical explanations, and
parent-child dependencies across all 123 protocol specifications in TNF.

```mermaid
graph TD
    T1["TIER 1: Core Governance & Authority"] --> T2["TIER 2: Operating & State Freshness"]
    T2 --> T3["TIER 3: Proactive Goal Wizarding"]
    T2 --> T4["TIER 4: Multi-Tenant & Security"]
    T3 --> T5["TIER 5: Fleet & Swarm Operations"]
    T4 --> T5
    T5 --> T6["TIER 6: Telemetry & Failure Archaeology"]

    style T1 fill:#1e293b,stroke:#ef4444,color:#fff
    style T2 fill:#1e293b,stroke:#3b82f6,color:#fff
    style T3 fill:#1e293b,stroke:#10b981,color:#fff
    style T4 fill:#1e293b,stroke:#f59e0b,color:#fff
    style T5 fill:#1e293b,stroke:#8b5cf6,color:#fff
    style T6 fill:#1e293b,stroke:#ec4899,color:#fff
```

---

## Tier 1: Core Governance & Authority Protocols (The Foundation)

These protocols define the non-negotiable legal, structural, and operational
rails of TNF.

| Master Protocol                                                                                | Sub-Protocols & References                                                            | Logical Explanation                                                                                                              |
| :--------------------------------------------------------------------------------------------- | :------------------------------------------------------------------------------------ | :------------------------------------------------------------------------------------------------------------------------------- |
| [`TNF_GOVERNANCE_TENETS.md`](./TNF_GOVERNANCE_TENETS.md)                                       | • `DIRECTIVES.md`<br/>• `TNF_DIRECTIVES.md`<br/>• `THE_VELOCITY_INTEGRITY_BALANCE.md` | **The Constitution:** Establishes the Attribution Cornerstone, Sovereign Individual, and Directives D1 & D9 safety gates.        |
| [`TNF_RECURSIVE_LOGICAL_FILTERING_PROTOCOL.md`](./TNF_RECURSIVE_LOGICAL_FILTERING_PROTOCOL.md) | • `PROTOCOL_MAP.md`<br/>• `TNF_ONTOLOGY_MASTER_MAP.md`                                | **The Sieve:** First principles of truth-by-subtraction, hierarchical authority filtering, and progressive autonomous narrowing. |

- [TNF_SYNERGISTIC_ALIGNMENT_PROTOCOL.md](file://<TNF_ROOT>/docs/protocols/TNF_SYNERGISTIC_ALIGNMENT_PROTOCOL.md):
  Defines continuous self-improvement, meta-auditing, and the creative
  brainstorming loop. |
  [`AUTHORITY_INTEGRATION_MAP.md`](./AUTHORITY_INTEGRATION_MAP.md) | •
  `AUTHORITY_TURNUP_RUNBOOK.md`<br/>• `agent-self-edit-protocol-v0.1.md` |
  **Authority Surface Guard:** Controls permissions and edit-lock rules for core
  harness files (`AGENTS.md`). | |
  [`DACC_PROTOCOL_MASTER_MANUAL.md`](./DACC_PROTOCOL_MASTER_MANUAL.md) | •
  `DACC_POML_MCP_A2A_INTEGRATION_BLUEPRINT.md` | **Deterministic Agent
  Communication:** Governs POML (Prompt Object Markup Language) and MCP
  communication boundaries. |

---

## Tier 2: Operating & State Freshness Protocols (The Harness)

These protocols govern session startup, runtime execution, and empirical state
validation.

| Master Protocol                                                                                      | Sub-Protocols & References                                                                                                                                                                                     | Logical Explanation                                                                                                                                                                                                                                                                                                                                                                       |
| :--------------------------------------------------------------------------------------------------- | :------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| [`TURN_ZERO_MANDATE.md`](./TURN_ZERO_MANDATE.md)                                                     | • `SESSION_HANDOFF_ENFORCEMENT.md`<br/>• `TURN_END_MANDATE.md`                                                                                                                                                 | **Session Lifecycle Engine:** Mandates staged context loading, environment surface rendering, and clean handoffs.                                                                                                                                                                                                                                                                         |
| [`STATE_FRESHNESS_MANDATE.md`](./STATE_FRESHNESS_MANDATE.md)                                         | • `LIVING_STATE.md`<br/>• `TNF_BOOK_OF_AXIOMS.md`                                                                                                                                                              | **Empirical Grounding:** Mandates continuous re-verification of runtime evidence; forbids cached assumptions.                                                                                                                                                                                                                                                                             |
| [`TNF_OPERATOR_TERMINAL_INVIOABILITY_PROTOCOL.md`](./TNF_OPERATOR_TERMINAL_INVIOABILITY_PROTOCOL.md) | • `TNF_AGENT_SHELL_HYGIENE.md`<br/>• `twip-operator-runbook.md`                                                                                                                                                | **Terminal Isolation (TWIP):** Prevents agent interference with human terminal windows across Dual-Terminal processes.                                                                                                                                                                                                                                                                    |
| [`DURABLE_LOCAL_RUNTIME_MANDATE.md`](./DURABLE_LOCAL_RUNTIME_MANDATE.md)                             | • `scripts/lib/resolve-tnf-repo.cjs`<br/>• `scripts/lib/resolve-tnf-repo.sh`<br/>• `TNF_ARTIFACTS_LIFECYCLE_PROTOCOL.md` (sibling, retention not provenance)<br/>• `HOST_LIFECYCLE/host_lifecycle_protocol.md` | **No Local Hotfixes:** `~/.tnf/`-installed runtime is a build output of this checkout, produced by versioned installers — never hand-edited. Fixes go in the generator, not the artifact. Distinct from Artifacts Lifecycle (which governs retention/pruning of transient state, not generation provenance) and from Host Lifecycle #177 (third-party host tools, not TNF's own runtime). |

---

## Tier 3: Proactive Goal-Achievement & Wizarding Protocols (The Drive)

These protocols power the proactive user engagement and goal tracking engine.

| Master Protocol                                                                          | Sub-Protocols & References                                                   | Logical Explanation                                                                                                                              |
| :--------------------------------------------------------------------------------------- | :--------------------------------------------------------------------------- | :----------------------------------------------------------------------------------------------------------------------------------------------- |
| [`TNF_PROACTIVE_GOAL_WIZARDING_PROTOCOL.md`](./TNF_PROACTIVE_GOAL_WIZARDING_PROTOCOL.md) | • `.agent/skills/tnf-proactive-goal-wizard/SKILL.md`<br/>• `GoalsService.ts` | **Goal Achievement Engine:** 5-Stage Wizarding Flywheel (Intent Extraction → Asset Discovery → Milestone Breakdown → Fleet Dispatch → Tracking). |
| [`TNF_FEDERATED_TAG_SYNERGY_SPEC.md`](./TNF_FEDERATED_TAG_SYNERGY_SPEC.md)               | • `TNF_DOCUMENT_TAGGING_PROTOCOL.md`<br/>• `UTP_SPEC_v1.0.md`                | **Unified Tagged Entity (UFTE):** Binds document tags, base58 federated entity IDs, and 5W1H context into indexable nodes.                       |
| [`TNF_CONTEXTUAL_GROUNDING_MARKERS_SPEC.md`](./TNF_CONTEXTUAL_GROUNDING_MARKERS_SPEC.md) | • `TNF_SYSTEM_LOGICAL_COHESION_MANUAL.md`                                    | **Context Pointers:** Defines `[TOOL_PATHWAY]`, `[5W1H_MATRIX]`, and `[FAILURE_BEACON]` navigational markers for agents.                         |

---

## Tier 4: Multi-Tenant, Security & Tagging Protocols (The Boundaries)

These protocols enforce tenant data boundaries, security rules, and
classification tags.

| Master Protocol                                                                    | Sub-Protocols & References                                                                                                                                                                                 | Logical Explanation                                                                                                                                                                                                       |
| :--------------------------------------------------------------------------------- | :--------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| [`TNF_DOCUMENT_TAGGING_PROTOCOL.md`](./TNF_DOCUMENT_TAGGING_PROTOCOL.md)           | • `TNF_DOCUMENT_VETTING_PROCEDURE.md`                                                                                                                                                                      | **Classification Headers:** Enforces mandatory `[CLASS] [STATUS] [DOC_TYPE] [VISIBILITY]` tags on all documentation.                                                                                                      |
| [`TNF_CLUSTER_ORCHESTRATION_PROTOCOL.md`](./TNF_CLUSTER_ORCHESTRATION_PROTOCOL.md) | • `security.guard.ts`                                                                                                                                                                                      | **Multi-Tenant Domain Scoping:** Scopes core dev, agency client workspaces, and personal productivity bounds (`tenantId`).                                                                                                |
| `User-Level Channel Map (tnf.channel-map.v1)`                                      | • `packages/relay-core/src/contracts/user-channel-map.ts`<br/>• `schemas/tnf-channel-map.schema.json`<br/>• `data/harness/channel-map.super-admin.json`<br/>• `scripts/protocols/validate-channel-map.cjs` | **Multi-Tenant Channel Projection & Actuation:** First-class DACC-v1 access-tier enforcement (`SUPER_ADMIN_MASTER_DEV`, `TENANT_ADMIN`, `STANDARD_USER`) with fail-closed RBAC/ABAC and `WEIGHTED_INPUT_ONLY` governance. |

---

## Tier 5: Swarm, Fleet & Interoperability Protocols (The Fleet)

These protocols orchestrate multi-agent coordination, fleet communication, and
self-evolution.

| Master Protocol                                                                                                      | Sub-Protocols & References                                                                                                                                                                                                                                                                               | Logical Explanation                                                                                                                                                                                                                                                                       |
| :------------------------------------------------------------------------------------------------------------------- | :------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| [`TNF_CONCURRENT_AGENT_COORDINATION_PROTOCOL.md`](./TNF_CONCURRENT_AGENT_COORDINATION_PROTOCOL.md)                   | • `MULTI_AGENT_INTEGRATION_PROTOCOL.md`<br/>• `AGENT_WHO_IS_WHO.md`                                                                                                                                                                                                                                      | **Swarm Orchestration:** Controls multi-agent work partitioning, sub-director loops, and envelope relay dispatch.                                                                                                                                                                         |
| [`TNF_TRANSPORT_LANE_SPEC.md`](./TNF_TRANSPORT_LANE_SPEC.md)                                                         | • `DispatchGuard.ts`<br/>• `check-federated-ws-channels.cjs`                                                                                                                                                                                                                                             | **Transport Lanes:** Federated WS channels (:3007), Redis pub/sub, and sub-director worker LIST queues — three non-interchangeable delivery paths.                                                                                                                                        |
| [`TNF_PROVIDER_RESOLUTION_COHERENCE.md`](./TNF_PROVIDER_RESOLUTION_COHERENCE.md)                                     | • `data/providers/catalog.json`<br/>• `provider-config.ts`<br/>• `model_resolver.py`                                                                                                                                                                                                                     | **Provider Resolution:** one shared catalog behind every lane; why four drifting lists left the worker fleet unable to reach backends the CLI already used.                                                                                                                               |
| [`TNF_UNBOUNDED_GROWTH_AUDIT.md`](./TNF_UNBOUNDED_GROWTH_AUDIT.md)                                                   | • `rotate-tnf-logs.sh`<br/>• `check-federated-ws-channels.cjs`                                                                                                                                                                                                                                           | **Unbounded Growth:** arrays and logs with no ceiling — the WS bridge OOM crash-loop, 5.9 GB of unrotated logs, and the ENOSPC they caused.                                                                                                                                               |
| [`TNF_AGENT_WORKSPACE_ISOLATION_PROTOCOL.md`](./TNF_AGENT_WORKSPACE_ISOLATION_PROTOCOL.md)                           | • `TNF_CONCURRENT_AGENT_COORDINATION_PROTOCOL.md`<br/>• `MULTI_AGENT_INTEGRATION_PROTOCOL.md`                                                                                                                                                                                                            | **Workspace Isolation:** Which physical checkout an agent works in, by task class. Bars HEAD-moving commands (stash/checkout/reset/merge/clean) from shared trees. Machine policy: `docs/protocols/agent-workspace-policy.json`.                                                          |
| [`TNF_FLEET_HEALTH_PROBE_PROTOCOL.md`](./TNF_FLEET_HEALTH_PROBE_PROTOCOL.md)                                         | • `tnf-master-reconciliation-runner.cjs`                                                                                                                                                                                                                                                                 | **Fleet & LLM Liveness Probe:** Re-validates 24+ LLM endpoints, background daemons, and system process health.                                                                                                                                                                            |
| [`TNF_EXTERNAL_TEAMMATE_RUNTIME_INTEROP.md`](./TNF_EXTERNAL_TEAMMATE_RUNTIME_INTEROP.md)                             | • `bridges/tnf-to-external-teammate-runtime.yml`<br/>• `TNF_EXTERNAL_TEAMMATE_HANDOFF_DEMO.md`<br/>• Grok Bot / Cowork peers                                                                                                                                                                             | **External Teammate Runtimes:** Treat vendor digital-coworker products as peers; assign with lineage + policy; do not conflate with fleet models (e.g. Grok 4.6).                                                                                                                         |
| [`reports/PROTOCOL_COHESION_RECONCILIATION_2026-08-09.md`](./reports/PROTOCOL_COHESION_RECONCILIATION_2026-08-09.md) | • `TNF_COLLISION_PROVISION.md`<br/>• `TNF_FEDERATED_TAG_SYNERGY_SPEC.md`<br/>• `.agent/ROLE_DEFINITIONS.md` (Phase 8/9)                                                                                                                                                                                  | **Cohesion Audit:** Reconciles the 2026-08-09 work against existing protocols. Resolves the `ID#` routing collision, the UFTE/`mcid` name clash, and C2's data-loss recovery guidance. Catalogues `docs/protocols/schemas/` (13) and `bridges/` (13) plus the protocol acronym inventory. |
| [`tnf-cron-governance-protocol-v0.1.md`](./tnf-cron-governance-protocol-v0.1.md)                                     | • `TNF_SWARM_MASTER_SCHEDULE.md`<br/>• `docs/operations/TNF_SUPERCYCLE_OPERATIONAL_RUNBOOK.md`<br/>• `scripts/protocols/build-process-registry.cjs`                                                                                                                                                      | **Cron Master Governance & Super Cycle:** Manages recurring system/tenant schedules (`system-processes.json`), resource-guarded admission, and the 6-phase Factory Super-Cycle Flywheel.                                                                                                  |
| `Provider-Agnostic Async Coding Delegation`                                                                          | • `packages/protocol-contracts/src/async-coding-agent.ts`<br/>• `scripts/orchestration/task-dispatch-guard.cjs`<br/>• `scripts/orchestration/patch-to-pr-publisher.cjs`<br/>• `scripts/orchestration/async-coding-lifecycle.cjs`<br/>• `docs/operations/JULES_EOL_MIGRATION_AND_PROCESS_PRESERVATION.md` | **Async Coding Agent Lifecycle (Post-Jules EOL):** Zero-token capability pre-dispatch guard, ephemeral-worktree + Founder's Firewall patch-to-PR publishing, review-gated apply with conflict auto-revocation, and fail-closed merge wave planning.                                       |

---

## Tier 6: Telemetry, Handoff & Failure Archaeology (The Memory)

These protocols preserve multi-session history, failure archaeology, and system
handoffs.

| Master Protocol                                                                | Sub-Protocols & References                                                           | Logical Explanation                                                                                                                                                                                                                                        |
| :----------------------------------------------------------------------------- | :----------------------------------------------------------------------------------- | :--------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| [`AGENT_STATUS_LEDGER.md`](./AGENT_STATUS_LEDGER.md)                           | • `CHALLENGE_RATIONALE_LOG.md`<br/>• `SESSION_HANDOFF_TEMPLATE.md`                   | **System Handoff Ledger:** Chronological record of every completed session, commit hash, and pending next actions.                                                                                                                                         |
| [`UTP_SPEC_v1.0.md`](./UTP_SPEC_v1.0.md)                                       | • `EXECUTABLE_INTELLIGENCE_FRAMEWORK.md`                                             | **Universal Timeline Protocol:** Normalizes multi-channel event streams (Discord, Git, Slack) into timeline primitives.                                                                                                                                    |
| [`TNF_ARTIFACTS_LIFECYCLE_PROTOCOL.md`](./TNF_ARTIFACTS_LIFECYCLE_PROTOCOL.md) | • `MEMPALACE_META_CHART.md`<br/>• `docs/operations/ENGINEERING_LEARNINGS_JOURNAL.md` | **Artifact Memory Engine:** Controls creation, retention, pruning, spatial visualization, and preserved repo engineering learnings.                                                                                                                        |
| `Remote Common Ledger Node Sync (CLNP v1.0)`                                   | • `scripts/protocols/clnp-sync.cjs`<br/>• `scripts/protocols/clnp-sync.test.cjs`     | **Cross-Plane Agent Continuity:** Bridges local CLI/TUI agents and cloud peers via remote common ledgers with SHA-256 read-before-write optimistic locking, append-only verification, Founder's Firewall pre-upload scanning, and dual-plane WS broadcast. |
