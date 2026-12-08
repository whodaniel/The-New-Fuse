# TNF Repo Map — where the code lives (refreshed 2026-12-08)

> **Status of this document:** LANDED 2026-12-08 in all three repos
> (identical content), replacing the 2026-11-21 copies, under Daniel's
> 2026-12-08 authorization. Produced under his bibliography-refresh
> directive because REPO_MAP.md has no generator — it is maintained by
> hand. Head SHAs and stage states quoted in the body were measured at
> refresh time (2026-12-08) and have since advanced; the depot ledger
> (CLNP) carries the current heads.

There are three TNF repos. They do NOT contain the same code. Any agent or
person working here should start from this map, not from any single repo's
own docs — those docs disagree with each other (see "Contradictory docs"
below).

**Daniel's end-state ruling (2026-12-08) governs everything below:** there
is ONE TNF monorepo going forward and it is the V3 monorepo
(`whodaniel/tnf-v3-monorepo`) — all work happens there. The public repo
(`whodaniel/The-New-Fuse`) is the public-facing open-source portion of the
newest iteration — it should carry V3's open-source portion now.
Proprietary parts stay in the private related repo. Everything else gets
archived and out of view. The V2→V3 convergence program (depot TASK-033 …
TASK-042) is EXECUTING under this ruling: Stage 0 (TASK-034) is DONE;
Stage 1 (TASK-035) porting is underway on branch
`convergence/stage-1-canon`. TASK-045 covers public-repo reconciliation and
the standing V3→public sync.

## whodaniel/tnf-v3-monorepo (private) — the one monorepo going forward

- All 12 V3 packages (`@the-new-fuse-v3/*`: tnf-core,
  context-fabric-runtime, context-fabric-mcp, relay-runtime, relay-compat,
  product-contracts, migration-ledger, parity-rig, code-graph-adapter,
  source-adapter, bus-auth-node, redis-node), 2 apps (api, cli), schemas,
  and deploy configs. No frontend app exists in this repo yet — the
  frontend ports in during convergence (Stage rulings R1–R7, 2026-12-08).
  There is no Rust in it.
- The full V2→V3 migration record (`migration/`, over half the repo).
  Preserve it as-is; it is the audit trail of the V2→V3 program.
- 2,495 files; main `f8b6f915` (468 main-line commits), active 2026-12-08
  (convergence branches landing).

## whodaniel/tnf-monorepo (private) — the prior/V2 monorepo, being converged and archived

- The running V2 implementation: 99 packages, 12 apps (including the
  frontend — currently the only repo with one), 233 skill dirs; 27,574
  files; main `a13667e1` (5,390 main-line commits). The only Rust in the
  fleet lives here (3 Cargo.toml: Tauri desktop, a Cloudflare accelerator,
  a relay-core native envelope validator).
- It has its own parallel implementations of the same components (its own
  tnf-core, relay-core, api, cli). These are NOT the V3 packages. By
  package name, only `tnf-core` overlaps with V3 at all, and it has
  diverged; the 2026-12-08 convergence census found 96 prior packages with
  no V3 counterpart, classified in the parity loss-list (73 port as-is,
  22 port evolved, 1 proprietary — `relay-core` — 2 obsolete).
- Role now: convergence source + parity oracle. When the convergence
  archive criteria (A1–A8 in the Stage 0 plan) are met, this repo is
  archived and "the monorepo" means tnf-v3-monorepo unqualified.
- Release forwarding historically ran from HERE via `scripts/sync-repos.sh`
  (manual). Under the 2026-12-08 ruling the public repo's source of truth
  becomes V3; TASK-045 owns that transition.

## whodaniel/The-New-Fuse (public) — the open-source face of the newest iteration

- Currently a filtered publication of the prior-monorepo line: 94 of the
  prior repo's 99 packages, 10 apps, 201 skill dirs; 17,956 files; main
  `a9a7d658` (107 main-line commits). Nothing from V3 has reached it yet —
  closing that gap is TASK-045 (reconciliation + standing V3→public sync).
- Carries the published semantic/concordance artifacts
  (`apps/frontend/public/visualizations/semantic/…`); note its published
  wordcount/graph stats are from older runs than the prior monorepo's
  current `concordance_results/` — see the 2026-12-08 bibliography refresh
  report.

## How the repos relate

- V3 was seeded from a one-time file snapshot of the monorepo at commit
  `87d2111c8ff` (2026-09-21) and given a fresh history starting 2026-09-22.
  A snapshot is not a merge: the two repos share ZERO commits, on any
  branch.
- Consolidation is not a git operation: disjoint histories plus parallel
  implementations mean unification is a component-by-component port —
  which is exactly the convergence program now executing (TASK-033 …
  TASK-042), under Daniel's 2026-12-08 ruling that no V2 capability is
  lost: everything ports as-is or evolved, proprietary code stays private.

## Contradictory docs (do not trust either one alone)

- tnf-v3-monorepo `docs/foundation/WHY_V3.md` and
  `docs/collaboration/FLEET_ROUTING.md` call the monorepo "frozen" and v3
  the home of all new work. As of the 2026-12-08 ruling, the conclusion
  (V3 is home) is now correct — but by Daniel's decision, not because the
  monorepo was ever actually frozen; V2 work continued there through
  2026-12-08.
- tnf-monorepo `docs/REPO_SEPARATION.md` says "ALL development happens in
  whodaniel/tnf-monorepo" and does not mention v3 as a development home.
  Superseded by the 2026-12-08 ruling.
- This map, refreshed 2026-12-08 and verified against the live remote
  heads and the 2026-12-08 convergence census, supersedes both claims.

## Bibliography landing notes (2026-12-08)

Recorded when the 2026-12-08 bibliography refresh landed on all three
mains (decisions by TNF Muse under Daniel's "do everything you can do"
authorization; see the refresh report + addendum and CLNP ledger):

- **`concordance_results/concordance.json.gz` (prior monorepo) —
  ORPHANED / SUPERSEDED, kept in place.** No generator in any repo writes
  it anymore (last committed 2026-05-11). It is NOT a live index: the
  live concordance is the regenerated `concordance.tsv.gz` +
  `per_file_index.tsv.gz` pair. The file is retained as a historical
  artifact — no data deleted.
- **Agent-relationship graph — RETIRED / STALE.** The published graph
  (`tools/agent-relationship-graph/`, snapshot generated_at 2026-04-07,
  122 nodes / 440 edges) no longer reflects the current agent set. No
  in-repo generator rebuilds it from current agent definitions: the
  in-repo `regenerate-agent-relationship-neo4j.cjs` only re-derives
  Neo4j packages from the April graph JSON itself (verified 2026-12-08:
  it runs clean but its output graph still carries generated_at
  2026-04-07 with identical nodes/edges — a re-stamp, not a rebuild, so
  its output was NOT landed). Treat the published graph as a historical
  snapshot until a real generator exists.
- **Environment-bound, not blocking:** embedding edges
  (`concordance_results/embedding_edges.json`, 2026-07-26) regenerate
  only with a live pgvector `DATABASE_URL` (Daniel's environment); the
  extension manifest inventory re-audits only on Daniel's Mac
  (`/TNF-Extensions/` exists in no repo).
