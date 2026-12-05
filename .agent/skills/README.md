# `.agent/skills` — Proprietary Skills Stub (Open-Source Runtime Boundary)

Per the **2026-12-01 TNF Proprietary Skills-Strip Ruling** (recorded in TNF CLNP `LEDGER.md` Entry `0107` and enforced by `scripts/sync-repos.sh`), operator and proprietary skill definitions are maintained privately in `whodaniel/fuse-control-plane` and `whodaniel/tnf-monorepo` and are excluded from the public `whodaniel/The-New-Fuse` open-source runtime distribution.

## Authoring Open Skills

To add custom local skills for your own TNF deployment, create a folder under `.agent/skills/<skill-name>/SKILL.md` with YAML frontmatter (`name`, `description`) and task instructions.

See `docs/REPO_SEPARATION.md` and `data/distribution/oss-app-boundary.json` for the open-runtime / proprietary control-plane boundary contract.
