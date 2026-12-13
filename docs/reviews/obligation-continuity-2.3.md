# Obligation continuity — checkpoint 2.3 (preliminary)

Source revision: 10795fd6296005973c30fb3767d5d6ac213919f7. Evidence level: search excerpts, not full implementation audit.

- `packages/core/src/task/TaskTypes.ts`: optional task dependency identifiers exist; investigate enforcement and resource references.
- `docs/protocols/AI_AGENT_ARTIFACT_RETENTION_PROTOCOL.md`: stale heartbeat or timestamp is not disposal authority.
- `docs/protocols/TNF_AGENT_RESOURCE_CONVERGENCE_PROTOCOL.md`: assimilation owns semantic retention; Resource Fabric owns reusable byte identity/storage after classification.
- `packages/agent/src/bridges/agent_sync_bridge.ts`: renewable resource lease fields exist; runtime enforcement unverified.

Candidate invariant: establish durable successor responsibility and preserve required resources before releasing predecessor responsibility. Lease expiration may permit ownership recovery but must not itself authorize resource deletion. Reconcile with existing authorities rather than create competing systems.

Next: inspect complete schemas and callers, identify canonical ledger and retention enforcement, test crash/retry/expiry/concurrent ownership and tenant isolation. Record exact source revisions and distinguish static evidence from executed tests. No new runtime tests or production changes in this checkpoint. Prior fixture results are historical session reports, not independently rerun here. Native ledger publication and subagent delegation remain unverified.
