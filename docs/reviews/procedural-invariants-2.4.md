# Procedural invariants — checkpoint 2.4

2026-12-13. Continuation of checkpoint 2.3. Abstract, publication-safe specification; no protected implementation details.

## Formal findings
- State transition safety: I(s0) and forall s,s': I(s) and s→s' implies I(s'); induction establishes I for reachable states.
- Effective recovery R = existence AND discoverability AND authorized accessibility. During required retention, I = R AND (L OR O OR A), where L is live responsibility, O durable successor obligation, A verified archive. Release L only if R AND (O OR A) holds afterward. Establish successor before releasing predecessor; expiry alone is not deletion authority.
- Completion = execution AND verification AND persistence. Dependencies must be verified before dependent execution; declaration is not enforcement.
- Idempotence f(f(s))=f(s) implies f^n(s)=f(s) for n>=1 by induction. Stable identity with conflicting payload must be reconciled, not silently replayed.
- Independent operations commute when complete read/write sets do not conflict. Authorization must be scoped, valid and atomically consumed where single-use.
- Publication: intended protected set P must be covered by declared exclusions D. If P subset D and D intersect export E is empty, then P intersect E is empty (with explicitly approved public representations treated separately). A passing check does not establish coverage. Verify declarations resolve before relying on enforcement.
- Append-only evidence history is monotonic in inclusion, not truth. Bounded nondecreasing quality scores converge, not necessarily to an optimum.

## Evidence and limitations
Prior review reports synthetic fixtures and a continuity counterexample; these are not production proofs. Source inspection at 10795fd6296005973c30fb3767d5d6ac213919f7 supports distinguishing declared dependencies from enforcement, preservation before reclamation, and export guard scope from coverage. Classification of individual implementation material remains unresolved; no reclassification or disclosure of implementation details here. No new integration test, production deployment, or native ledger synchronization verified in this checkpoint.

## Skills and next steps
Evidence-calibrated capability claims; successor-before-release; boundary coverage verification; failure-state modeling. Next: reconcile publication policy, construct executable crash/retry/expiry/concurrency tests in authorized environment, map abstract invariants to actual transitions, and independently verify results before rollout.
