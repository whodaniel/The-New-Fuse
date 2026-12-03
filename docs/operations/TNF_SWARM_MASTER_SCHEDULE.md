# TNF Swarm Master Schedule

Generated: 2026-11-20T17:33:31.993Z

## Summary

- Total schedules: 45
- Enabled schedules: 45
- Disabled schedules: 0
- Locked schedules: 3
- Schedules with stale-run warning: 12
- Interrelationship edges: 157

## Schedule Table

| Schedule ID                                    | Scope            | Category                  | Owner                                            | Cadence         | TZ               | Enabled | Runtime  | Lock   | Subroutine                                                              | Last Audited | Challenge Rationale                |
| ---------------------------------------------- | ---------------- | ------------------------- | ------------------------------------------------ | --------------- | ---------------- | ------- | -------- | ------ | ----------------------------------------------------------------------- | ------------ | ---------------------------------- |
| tnf-swarm-stress-test                          | system_framework | self_improvement_core     | tnf-swarm-supervisor                             | _/10 _ \* \* \* | UTC              | yes     | healthy  | open   | scripts/orchestrator/swarm-stress-test.sh                               | 2026-11-17   | N/A - Baseline                     |
| tnf-twip-macro-board-refresh                   | system_framework | observability             | twip-orchestration-bridge                        | _/10 _ \* \* \* | UTC              | yes     | running  | open   | scripts/protocols/twip-macro-board.cjs                                  | 2026-11-17   | N/A - Baseline                     |
| tenant-loop-watchdog                           | tenant           | tenant_agent_loop         | auth-blocker-sentinel                            | _/15 _ \* \* \* | UTC              | yes     | error    | open   | scripts/protocols/chronological-dispatch.cjs                            | 2026-11-17   | N/A - Baseline                     |
| tenant-personal-archaeology-blocker-watch      | tenant           | tenant_agent_loop         | auth-blocker-sentinel                            | _/15 _ \* \* \* | UTC              | yes     | healthy  | open   | scripts/timeline/personal-archaeology-orchestrator.mjs                  | 2026-11-16   | N/A - Baseline                     |
| tnf-master-clock-super-cycle                   | system_framework | orchestration_gate        | master-clock                                     | _/15 _ \* \* \* | UTC              | yes     | error    | locked | scripts/protocols/synthetic-federation-gate-check.cjs                   | 2026-11-16   | Locked core orchestration schedule |
| tnf-openclaw-runtime-sync                      | system_framework | observability             | master-clock                                     | _/15 _ \* \* \* | UTC              | yes     | healthy  | open   | scripts/openclaw/tnf-openclaw-control.cjs                               | 2026-11-17   | N/A - Baseline                     |
| tnf-recursive-logic-sieve                      | system_framework | self_improvement_core     | tnf-swarm-supervisor                             | _/15 _ \* \* \* | UTC              | yes     | error    | open   | scripts/autonomy/tnf-recursive-logic-sieve.sh                           | 2026-11-16   | N/A - Baseline                     |
| tenant-orchestrator-pulse                      | tenant           | tenant_agent_loop         | tnf-agent-director                               | _/30 _ \* \* \* | UTC              | yes     | healthy  | open   | scripts/protocols/chronological-dispatch.cjs                            | 2026-11-16   | N/A - Baseline                     |
| tenant-personal-archaeology-master-loop        | tenant           | tenant_agent_loop         | personal-archaeology-master-orchestrator         | _/30 _ \* \* \* | UTC              | yes     | healthy  | open   | scripts/timeline/personal-archaeology-orchestrator.mjs                  | 2026-11-16   | N/A - Baseline                     |
| tnf-marketplace-curation-cycle                 | system_framework | system_framework          | tnf-marketplace-curator                          | _/30 _ \* \* \* | UTC              | yes     | healthy  | open   | scripts/orchestrator/marketplace-curation-agent.sh                      | 2026-11-16   | N/A - Baseline                     |
| tnf-memory-freshness-sweep                     | tenant           | tenant_automation         | unknown                                          | _/30 _ \* \* \* | UTC              | yes     | healthy  | open   | scripts/harness/memory-freshness-sweep.cjs                              | 2026-11-16   | N/A - Baseline                     |
| tnf-process-health-watchdog                    | system_framework | observability             | master-clock                                     | _/30 _ \* \* \* | UTC              | yes     | healthy  | open   | scripts/protocols/verify-process-health.cjs                             | 2026-11-16   | N/A - Baseline                     |
| tnf-terminal-awareness-reminder                | system_framework | system_terminal_awareness | tnf-agent-director                               | _/30 _ \* \* \* | UTC              | yes     | healthy  | open   | scripts/verify_frontload_state.sh                                       | 2026-11-16   | N/A - Baseline                     |
| tenant-continuous-qa-loop                      | tenant           | tenant_automation         | qa-swarm-supervisor                              | 0 _/6 _ \* \*   | UTC              | yes     | healthy  | open   | scripts/protocols/chronological-dispatch.cjs                            | 2026-11-16   | N/A - Baseline                     |
| tenant-hourly-attribution-audit                | tenant           | tenant_automation         | analytics-and-reporting-agent                    | 0 \* \* \* \*   | UTC              | yes     | healthy  | open   | scripts/protocols/chronological-dispatch.cjs                            | 2026-11-16   | N/A - Baseline                     |
| tenant-knowledge-scout-sprint                  | tenant           | tenant_automation         | information-retrieval-agent                      | 0 _/4 _ \* \*   | UTC              | yes     | deferred | open   | scripts/swarm/knowledge-scout-complete.cjs                              | 2026-10-18   | N/A - Baseline                     |
| tenant-personal-archaeology-digest             | tenant           | tenant_automation         | personal-archaeology-narrative-team-orchestrator | 0 _/12 _ \* \*  | UTC              | yes     | unknown  | open   | scripts/timeline/personal-archaeology-orchestrator.mjs                  | 2026-11-20   | N/A - Baseline                     |
| tenant-self-improvement-loop                   | tenant           | tenant_agent_loop         | tnf-stack-self-improvement-loop                  | 0 _/2 _ \* \*   | UTC              | yes     | healthy  | open   | scripts/protocols/chronological-dispatch.cjs                            | 2026-11-16   | N/A - Baseline                     |
| tenant-terminal-awareness-default              | tenant           | tenant_terminal_awareness | tenant-agent-default                             | 0 \* \* \* \*   | UTC              | yes     | healthy  | open   | scripts/protocols/chronological-dispatch.cjs                            | 2026-11-16   | N/A - Baseline                     |
| tnf-auto-git-push                              | system_framework | system_framework          | tnf-agent-director                               | 0 \* \* \* \*   | UTC              | yes     | healthy  | open   | scripts/orchestrator/auto-git-push.sh                                   | 2026-11-16   | N/A - Baseline                     |
| tnf-growth-blocker-audit                       | system_framework | self_improvement_core     | tnf-growth-blocker-auditor                       | 0 _/4 _ \* \*   | UTC              | yes     | deferred | open   | .skills/tnf-growth-blocker-auditor/scripts/run_growth_blocker_audit.cjs | 2026-10-18   | N/A - Baseline                     |
| tnf-llm-arena-intel-collector                  | system_framework | observability             | tnf-llm-intel-collector                          | 0 _/4 _ \* \*   | UTC              | yes     | deferred | open   | scripts/llm-intel/llm-arena-intel-collector.cjs                         | 2026-10-18   | N/A - Baseline                     |
| tnf-llm-verified-fleet-cycle                   | system_framework | self_improvement_core     | tnf-llm-intel-optimizer                          | 0 _/6 _ \* \*   | UTC              | yes     | healthy  | open   | scripts/llm-intel/tnf-llm-verified-fleet-cycle.cjs                      | 2026-11-16   | N/A - Baseline                     |
| tnf-self-improvement-scorecard                 | system_framework | self_improvement_core     | tnf-stack-self-improvement-loop                  | 0 _/6 _ \* \*   | UTC              | yes     | error    | locked | scripts/ci/run-scorecard-deep-cycle.cjs                                 | 2026-11-16   | Locked core orchestration schedule |
| tnf-self-improvement-scorecard-light           | system_framework | self_improvement_core     | tnf-stack-self-improvement-loop                  | 0 \* \* \* \*   | UTC              | yes     | error    | locked | scripts/ci/run-scorecard-light-cycle.cjs                                | 2026-11-16   | Locked core orchestration schedule |
| tenant-personal-archaeology-investigator-pulse | tenant           | tenant_agent_loop         | personal-archaeology-source-team-orchestrator    | 15 _/2 _ \* \*  | UTC              | yes     | healthy  | open   | scripts/timeline/personal-archaeology-orchestrator.mjs                  | 2026-11-16   | N/A - Baseline                     |
| tnf-agent-census                               | system_framework | system_agent_presence     | tnf-cli-agent                                    | _/2 _ \* \* \*  | UTC              | yes     | error    | open   | scripts/agents/tnf-agent-census.cjs                                     | 2026-11-20   | N/A - Baseline                     |
| tnf-agent-review-cycle                         | system_framework | agent_review              | tnf-agent-review-agent                           | 15 _/2 _ \* \*  | UTC              | yes     | healthy  | open   | .skills/tnf-agent-review-agent/scripts/run_agent_review_cycle.cjs       | 2026-11-16   | N/A - Baseline                     |
| tnf-swarm-role-call-and-scheduling             | system_framework | swarm_coordination        | tnf-swarm-scheduling-agent                       | _/20 _ \* \* \* | UTC              | yes     | error    | open   | scripts/protocols/swarmops-role-call.cjs                                | 2026-11-16   | N/A - Baseline                     |
| tnf-model-default-steward                      | system_framework | system_model_stewardship  | tnf-cli-agent                                    | 17 _/6 _ \* \*  | UTC              | yes     | deferred | open   | scripts/llm/tnf-model-default-steward.cjs                               | 2026-11-16   | N/A - Baseline                     |
| tnf-swarm-director-cycle                       | system_framework | swarm_architecture        | tnf-swarm-director-agent                         | 30 _/6 _ \* \*  | UTC              | yes     | healthy  | open   | .skills/tnf-swarm-director-agent/scripts/run_swarm_director_cycle.cjs   | 2026-10-18   | N/A - Baseline                     |
| tenant-launch-validation                       | tenant           | tenant_experiment         | tnf-agent-director                               | manual          | UTC              | yes     | unknown  | open   | scripts/protocols/chronological-dispatch.cjs                            | 2026-11-20   | N/A - Baseline                     |
| tnf-agent-registry-reap                        | system_framework | system_registry_hygiene   | tnf-master-clock                                 | 35 \* \* \* \*  | UTC              | yes     | healthy  | open   | scripts/tnf-agent-cli.cjs                                               | 2026-11-14   | N/A - Baseline                     |
| tnf-continuous-correction-flywheel             | system_framework | infrastructure_monitoring | tnf-flywheel-monitor                             | 15 \* \* \* \*  | UTC              | yes     | healthy  | open   | scripts/flywheel/tnf-property-health-flywheel.cjs                       | 2026-11-16   | N/A - Baseline                     |
| tnf-director-resonance-cycle                   | system_framework | orchestration_gate        | tnf-agent-director                               | manual          | UTC              | yes     | unknown  | open   | n/a                                                                     | 2026-11-20   | N/A - Baseline                     |
| tnf-finops-dev-usage-collector                 | system_framework | infrastructure_monitoring | tnf-finops-collector                             | 20 \* \* \* \*  | UTC              | yes     | error    | open   | scripts/finops/collect-dev-usage.cjs                                    | 2026-11-07   | N/A - Baseline                     |
| tnf-llm-ranking-optimizer                      | system_framework | self_improvement_core     | tnf-llm-intel-optimizer                          | 30 _/4 _ \* \*  | UTC              | yes     | healthy  | open   | scripts/llm-intel/llm-ranking-optimizer.cjs                             | 2026-10-18   | N/A - Baseline                     |
| tnf-rotate-logs                                | system_framework | system_disk_hygiene       | tnf-master-clock                                 | 25 \* \* \* \*  | UTC              | yes     | healthy  | open   | scripts/runtime/rotate-tnf-logs.sh                                      | 2026-10-21   | N/A - Baseline                     |
| tnf-semantic-graph-build                       | system_framework | observability             | tnf-concordance-builder                          | 0 5 \* \* 0     | UTC              | yes     | deferred | open   | scripts/semantic-graph/build_all.py                                     | 2026-10-18   | N/A - Baseline                     |
| tnf-subdirector-codegen-worker                 | system_framework | orchestration_gate        | tnf-subdirector-codegen                          | manual          | UTC              | yes     | unknown  | open   | scripts/agents/subdirector-codegen-worker-cycle.sh                      | 2026-11-20   | N/A - Baseline                     |
| tnf-subdirector-infra-worker                   | system_framework | orchestration_gate        | tnf-subdirector-infra                            | manual          | UTC              | yes     | unknown  | open   | scripts/agents/subdirector-infra-worker-cycle.sh                        | 2026-11-20   | N/A - Baseline                     |
| tnf-terminal-heartbeat-pulse                   | system_framework | system_terminal_awareness | tnf-master-clock                                 | \* \* \* \* \*  | UTC              | yes     | deferred | open   | scripts/runtime/terminal-heartbeat-pulse.cjs                            | 2026-11-17   | N/A - Baseline                     |
| tnf-tmux-reap                                  | system_framework | system_terminal_awareness | tnf-master-clock                                 | 15 \* \* \* \*  | UTC              | yes     | healthy  | open   | scripts/runtime/tnf-tmux.cjs                                            | 2026-11-16   | N/A - Baseline                     |
| tenant-daily-priority-plan                     | tenant           | tenant_automation         | tnf-agent-director                               | 0 9 \* \* \*    | America/New_York | yes     | unknown  | open   | scripts/protocols/chronological-dispatch.cjs                            | 2026-11-20   | N/A - Baseline                     |
| tenant-nightly-maintenance                     | tenant           | tenant_automation         | tnf-agent-director                               | 30 3 \* \* \*   | America/New_York | yes     | unknown  | open   | scripts/protocols/chronological-dispatch.cjs                            | 2026-11-20   | N/A - Baseline                     |

## Interrelationships

- [shared-owner] tnf-recursive-logic-sieve -> tnf-swarm-stress-test (Shared
  owner: tnf-swarm-supervisor)
- [shared-owner] tenant-loop-watchdog ->
  tenant-personal-archaeology-blocker-watch (Shared owner:
  auth-blocker-sentinel)
- [shared-owner] tnf-master-clock-super-cycle -> tnf-openclaw-runtime-sync
  (Shared owner: master-clock)
- [shared-owner] tnf-master-clock-super-cycle -> tnf-process-health-watchdog
  (Shared owner: master-clock)
- [shared-owner] tnf-openclaw-runtime-sync -> tnf-process-health-watchdog
  (Shared owner: master-clock)
- [shared-owner] tenant-daily-priority-plan -> tenant-launch-validation (Shared
  owner: tnf-agent-director)
- [shared-owner] tenant-daily-priority-plan -> tenant-nightly-maintenance
  (Shared owner: tnf-agent-director)
- [shared-owner] tenant-daily-priority-plan -> tenant-orchestrator-pulse (Shared
  owner: tnf-agent-director)
- [shared-owner] tenant-daily-priority-plan -> tnf-auto-git-push (Shared owner:
  tnf-agent-director)
- [shared-owner] tenant-daily-priority-plan -> tnf-director-resonance-cycle
  (Shared owner: tnf-agent-director)
- [shared-owner] tenant-daily-priority-plan -> tnf-terminal-awareness-reminder
  (Shared owner: tnf-agent-director)
- [shared-owner] tenant-launch-validation -> tenant-nightly-maintenance (Shared
  owner: tnf-agent-director)
- [shared-owner] tenant-launch-validation -> tenant-orchestrator-pulse (Shared
  owner: tnf-agent-director)
- [shared-owner] tenant-launch-validation -> tnf-auto-git-push (Shared owner:
  tnf-agent-director)
- [shared-owner] tenant-launch-validation -> tnf-director-resonance-cycle
  (Shared owner: tnf-agent-director)
- [shared-owner] tenant-launch-validation -> tnf-terminal-awareness-reminder
  (Shared owner: tnf-agent-director)
- [shared-owner] tenant-nightly-maintenance -> tenant-orchestrator-pulse (Shared
  owner: tnf-agent-director)
- [shared-owner] tenant-nightly-maintenance -> tnf-auto-git-push (Shared owner:
  tnf-agent-director)
- [shared-owner] tenant-nightly-maintenance -> tnf-director-resonance-cycle
  (Shared owner: tnf-agent-director)
- [shared-owner] tenant-nightly-maintenance -> tnf-terminal-awareness-reminder
  (Shared owner: tnf-agent-director)
- [shared-owner] tenant-orchestrator-pulse -> tnf-auto-git-push (Shared owner:
  tnf-agent-director)
- [shared-owner] tenant-orchestrator-pulse -> tnf-director-resonance-cycle
  (Shared owner: tnf-agent-director)
- [shared-owner] tenant-orchestrator-pulse -> tnf-terminal-awareness-reminder
  (Shared owner: tnf-agent-director)
- [shared-owner] tnf-auto-git-push -> tnf-director-resonance-cycle (Shared
  owner: tnf-agent-director)
- [shared-owner] tnf-auto-git-push -> tnf-terminal-awareness-reminder (Shared
  owner: tnf-agent-director)
- [shared-owner] tnf-director-resonance-cycle -> tnf-terminal-awareness-reminder
  (Shared owner: tnf-agent-director)
- [shared-owner] tenant-self-improvement-loop -> tnf-self-improvement-scorecard
  (Shared owner: tnf-stack-self-improvement-loop)
- [shared-owner] tenant-self-improvement-loop ->
  tnf-self-improvement-scorecard-light (Shared owner:
  tnf-stack-self-improvement-loop)
- [shared-owner] tnf-self-improvement-scorecard ->
  tnf-self-improvement-scorecard-light (Shared owner:
  tnf-stack-self-improvement-loop)
- [shared-owner] tnf-llm-ranking-optimizer -> tnf-llm-verified-fleet-cycle
  (Shared owner: tnf-llm-intel-optimizer)
- [shared-owner] tnf-agent-census -> tnf-model-default-steward (Shared owner:
  tnf-cli-agent)
- [shared-owner] tnf-agent-registry-reap -> tnf-rotate-logs (Shared owner:
  tnf-master-clock)
- [shared-owner] tnf-agent-registry-reap -> tnf-terminal-heartbeat-pulse (Shared
  owner: tnf-master-clock)
- [shared-owner] tnf-agent-registry-reap -> tnf-tmux-reap (Shared owner:
  tnf-master-clock)
- [shared-owner] tnf-rotate-logs -> tnf-terminal-heartbeat-pulse (Shared owner:
  tnf-master-clock)
- [shared-owner] tnf-rotate-logs -> tnf-tmux-reap (Shared owner:
  tnf-master-clock)
- [shared-owner] tnf-terminal-heartbeat-pulse -> tnf-tmux-reap (Shared owner:
  tnf-master-clock)
- [shared-subroutine] tenant-continuous-qa-loop -> tenant-daily-priority-plan
  (Shared subroutine: scripts/protocols/chronological-dispatch.cjs)
- [shared-subroutine] tenant-continuous-qa-loop ->
  tenant-hourly-attribution-audit (Shared subroutine:
  scripts/protocols/chronological-dispatch.cjs)
- [shared-subroutine] tenant-continuous-qa-loop -> tenant-launch-validation
  (Shared subroutine: scripts/protocols/chronological-dispatch.cjs)
- [shared-subroutine] tenant-continuous-qa-loop -> tenant-loop-watchdog (Shared
  subroutine: scripts/protocols/chronological-dispatch.cjs)
- [shared-subroutine] tenant-continuous-qa-loop -> tenant-nightly-maintenance
  (Shared subroutine: scripts/protocols/chronological-dispatch.cjs)
- [shared-subroutine] tenant-continuous-qa-loop -> tenant-orchestrator-pulse
  (Shared subroutine: scripts/protocols/chronological-dispatch.cjs)
- [shared-subroutine] tenant-continuous-qa-loop -> tenant-self-improvement-loop
  (Shared subroutine: scripts/protocols/chronological-dispatch.cjs)
- [shared-subroutine] tenant-continuous-qa-loop ->
  tenant-terminal-awareness-default (Shared subroutine:
  scripts/protocols/chronological-dispatch.cjs)
- [shared-subroutine] tenant-daily-priority-plan ->
  tenant-hourly-attribution-audit (Shared subroutine:
  scripts/protocols/chronological-dispatch.cjs)
- [shared-subroutine] tenant-daily-priority-plan -> tenant-launch-validation
  (Shared subroutine: scripts/protocols/chronological-dispatch.cjs)
- [shared-subroutine] tenant-daily-priority-plan -> tenant-loop-watchdog (Shared
  subroutine: scripts/protocols/chronological-dispatch.cjs)
- [shared-subroutine] tenant-daily-priority-plan -> tenant-nightly-maintenance
  (Shared subroutine: scripts/protocols/chronological-dispatch.cjs)
- [shared-subroutine] tenant-daily-priority-plan -> tenant-orchestrator-pulse
  (Shared subroutine: scripts/protocols/chronological-dispatch.cjs)
- [shared-subroutine] tenant-daily-priority-plan -> tenant-self-improvement-loop
  (Shared subroutine: scripts/protocols/chronological-dispatch.cjs)
- [shared-subroutine] tenant-daily-priority-plan ->
  tenant-terminal-awareness-default (Shared subroutine:
  scripts/protocols/chronological-dispatch.cjs)
- [shared-subroutine] tenant-hourly-attribution-audit ->
  tenant-launch-validation (Shared subroutine:
  scripts/protocols/chronological-dispatch.cjs)
- [shared-subroutine] tenant-hourly-attribution-audit -> tenant-loop-watchdog
  (Shared subroutine: scripts/protocols/chronological-dispatch.cjs)
- [shared-subroutine] tenant-hourly-attribution-audit ->
  tenant-nightly-maintenance (Shared subroutine:
  scripts/protocols/chronological-dispatch.cjs)
- [shared-subroutine] tenant-hourly-attribution-audit ->
  tenant-orchestrator-pulse (Shared subroutine:
  scripts/protocols/chronological-dispatch.cjs)
- [shared-subroutine] tenant-hourly-attribution-audit ->
  tenant-self-improvement-loop (Shared subroutine:
  scripts/protocols/chronological-dispatch.cjs)
- [shared-subroutine] tenant-hourly-attribution-audit ->
  tenant-terminal-awareness-default (Shared subroutine:
  scripts/protocols/chronological-dispatch.cjs)
- [shared-subroutine] tenant-launch-validation -> tenant-loop-watchdog (Shared
  subroutine: scripts/protocols/chronological-dispatch.cjs)
- [shared-subroutine] tenant-launch-validation -> tenant-nightly-maintenance
  (Shared subroutine: scripts/protocols/chronological-dispatch.cjs)
- [shared-subroutine] tenant-launch-validation -> tenant-orchestrator-pulse
  (Shared subroutine: scripts/protocols/chronological-dispatch.cjs)
- [shared-subroutine] tenant-launch-validation -> tenant-self-improvement-loop
  (Shared subroutine: scripts/protocols/chronological-dispatch.cjs)
- [shared-subroutine] tenant-launch-validation ->
  tenant-terminal-awareness-default (Shared subroutine:
  scripts/protocols/chronological-dispatch.cjs)
- [shared-subroutine] tenant-loop-watchdog -> tenant-nightly-maintenance (Shared
  subroutine: scripts/protocols/chronological-dispatch.cjs)
- [shared-subroutine] tenant-loop-watchdog -> tenant-orchestrator-pulse (Shared
  subroutine: scripts/protocols/chronological-dispatch.cjs)
- [shared-subroutine] tenant-loop-watchdog -> tenant-self-improvement-loop
  (Shared subroutine: scripts/protocols/chronological-dispatch.cjs)
- [shared-subroutine] tenant-loop-watchdog -> tenant-terminal-awareness-default
  (Shared subroutine: scripts/protocols/chronological-dispatch.cjs)
- [shared-subroutine] tenant-nightly-maintenance -> tenant-orchestrator-pulse
  (Shared subroutine: scripts/protocols/chronological-dispatch.cjs)
- [shared-subroutine] tenant-nightly-maintenance -> tenant-self-improvement-loop
  (Shared subroutine: scripts/protocols/chronological-dispatch.cjs)
- [shared-subroutine] tenant-nightly-maintenance ->
  tenant-terminal-awareness-default (Shared subroutine:
  scripts/protocols/chronological-dispatch.cjs)
- [shared-subroutine] tenant-orchestrator-pulse -> tenant-self-improvement-loop
  (Shared subroutine: scripts/protocols/chronological-dispatch.cjs)
- [shared-subroutine] tenant-orchestrator-pulse ->
  tenant-terminal-awareness-default (Shared subroutine:
  scripts/protocols/chronological-dispatch.cjs)
- [shared-subroutine] tenant-self-improvement-loop ->
  tenant-terminal-awareness-default (Shared subroutine:
  scripts/protocols/chronological-dispatch.cjs)
- [shared-subroutine] tenant-personal-archaeology-blocker-watch ->
  tenant-personal-archaeology-digest (Shared subroutine:
  scripts/timeline/personal-archaeology-orchestrator.mjs)
- [shared-subroutine] tenant-personal-archaeology-blocker-watch ->
  tenant-personal-archaeology-investigator-pulse (Shared subroutine:
  scripts/timeline/personal-archaeology-orchestrator.mjs)
- [shared-subroutine] tenant-personal-archaeology-blocker-watch ->
  tenant-personal-archaeology-master-loop (Shared subroutine:
  scripts/timeline/personal-archaeology-orchestrator.mjs)
- [shared-subroutine] tenant-personal-archaeology-digest ->
  tenant-personal-archaeology-investigator-pulse (Shared subroutine:
  scripts/timeline/personal-archaeology-orchestrator.mjs)
- [shared-subroutine] tenant-personal-archaeology-digest ->
  tenant-personal-archaeology-master-loop (Shared subroutine:
  scripts/timeline/personal-archaeology-orchestrator.mjs)
- [shared-subroutine] tenant-personal-archaeology-investigator-pulse ->
  tenant-personal-archaeology-master-loop (Shared subroutine:
  scripts/timeline/personal-archaeology-orchestrator.mjs)
- [shared-category] tnf-growth-blocker-audit -> tnf-llm-ranking-optimizer
  (Shared category: self_improvement_core)
- [shared-category] tnf-growth-blocker-audit -> tnf-llm-verified-fleet-cycle
  (Shared category: self_improvement_core)
- [shared-category] tnf-growth-blocker-audit -> tnf-recursive-logic-sieve
  (Shared category: self_improvement_core)
- [shared-category] tnf-growth-blocker-audit -> tnf-self-improvement-scorecard
  (Shared category: self_improvement_core)
- [shared-category] tnf-growth-blocker-audit ->
  tnf-self-improvement-scorecard-light (Shared category: self_improvement_core)
- [shared-category] tnf-growth-blocker-audit -> tnf-swarm-stress-test (Shared
  category: self_improvement_core)
- [shared-category] tnf-llm-ranking-optimizer -> tnf-llm-verified-fleet-cycle
  (Shared category: self_improvement_core)
- [shared-category] tnf-llm-ranking-optimizer -> tnf-recursive-logic-sieve
  (Shared category: self_improvement_core)
- [shared-category] tnf-llm-ranking-optimizer -> tnf-self-improvement-scorecard
  (Shared category: self_improvement_core)
- [shared-category] tnf-llm-ranking-optimizer ->
  tnf-self-improvement-scorecard-light (Shared category: self_improvement_core)
- [shared-category] tnf-llm-ranking-optimizer -> tnf-swarm-stress-test (Shared
  category: self_improvement_core)
- [shared-category] tnf-llm-verified-fleet-cycle -> tnf-recursive-logic-sieve
  (Shared category: self_improvement_core)
- [shared-category] tnf-llm-verified-fleet-cycle ->
  tnf-self-improvement-scorecard (Shared category: self_improvement_core)
- [shared-category] tnf-llm-verified-fleet-cycle ->
  tnf-self-improvement-scorecard-light (Shared category: self_improvement_core)
- [shared-category] tnf-llm-verified-fleet-cycle -> tnf-swarm-stress-test
  (Shared category: self_improvement_core)
- [shared-category] tnf-recursive-logic-sieve -> tnf-self-improvement-scorecard
  (Shared category: self_improvement_core)
- [shared-category] tnf-recursive-logic-sieve ->
  tnf-self-improvement-scorecard-light (Shared category: self_improvement_core)
- [shared-category] tnf-recursive-logic-sieve -> tnf-swarm-stress-test (Shared
  category: self_improvement_core)
- [shared-category] tnf-self-improvement-scorecard ->
  tnf-self-improvement-scorecard-light (Shared category: self_improvement_core)
- [shared-category] tnf-self-improvement-scorecard -> tnf-swarm-stress-test
  (Shared category: self_improvement_core)
- [shared-category] tnf-self-improvement-scorecard-light ->
  tnf-swarm-stress-test (Shared category: self_improvement_core)
- [shared-category] tnf-llm-arena-intel-collector -> tnf-openclaw-runtime-sync
  (Shared category: observability)
- [shared-category] tnf-llm-arena-intel-collector -> tnf-process-health-watchdog
  (Shared category: observability)
- [shared-category] tnf-llm-arena-intel-collector -> tnf-semantic-graph-build
  (Shared category: observability)
- [shared-category] tnf-llm-arena-intel-collector ->
  tnf-twip-macro-board-refresh (Shared category: observability)
- [shared-category] tnf-openclaw-runtime-sync -> tnf-process-health-watchdog
  (Shared category: observability)
- [shared-category] tnf-openclaw-runtime-sync -> tnf-semantic-graph-build
  (Shared category: observability)
- [shared-category] tnf-openclaw-runtime-sync -> tnf-twip-macro-board-refresh
  (Shared category: observability)
- [shared-category] tnf-process-health-watchdog -> tnf-semantic-graph-build
  (Shared category: observability)
- [shared-category] tnf-process-health-watchdog -> tnf-twip-macro-board-refresh
  (Shared category: observability)
- [shared-category] tnf-semantic-graph-build -> tnf-twip-macro-board-refresh
  (Shared category: observability)
- [shared-category] tenant-loop-watchdog -> tenant-orchestrator-pulse (Shared
  category: tenant_agent_loop)
- [shared-category] tenant-loop-watchdog ->
  tenant-personal-archaeology-blocker-watch (Shared category: tenant_agent_loop)
- [shared-category] tenant-loop-watchdog ->
  tenant-personal-archaeology-investigator-pulse (Shared category:
  tenant_agent_loop)
- [shared-category] tenant-loop-watchdog ->
  tenant-personal-archaeology-master-loop (Shared category: tenant_agent_loop)
- [shared-category] tenant-loop-watchdog -> tenant-self-improvement-loop (Shared
  category: tenant_agent_loop)
- [shared-category] tenant-orchestrator-pulse ->
  tenant-personal-archaeology-blocker-watch (Shared category: tenant_agent_loop)
- [shared-category] tenant-orchestrator-pulse ->
  tenant-personal-archaeology-investigator-pulse (Shared category:
  tenant_agent_loop)
- [shared-category] tenant-orchestrator-pulse ->
  tenant-personal-archaeology-master-loop (Shared category: tenant_agent_loop)
- [shared-category] tenant-orchestrator-pulse -> tenant-self-improvement-loop
  (Shared category: tenant_agent_loop)
- [shared-category] tenant-personal-archaeology-blocker-watch ->
  tenant-personal-archaeology-investigator-pulse (Shared category:
  tenant_agent_loop)
- ... truncated 37 additional edges; see JSON artifact for full set.

## Potential Growth-Limiting Constraints

- tenant-loop-watchdog: runtime-error (enabled=true, lock=false, runtime=error)
- tenant-personal-archaeology-blocker-watch: stale-run-window (enabled=true,
  lock=false, runtime=healthy)
- tnf-master-clock-super-cycle: runtime-error (enabled=true, lock=true,
  runtime=error)
- tnf-recursive-logic-sieve: runtime-error (enabled=true, lock=false,
  runtime=error)
- tenant-orchestrator-pulse: stale-run-window (enabled=true, lock=false,
  runtime=healthy)
- tenant-personal-archaeology-master-loop: stale-run-window (enabled=true,
  lock=false, runtime=healthy)
- tnf-marketplace-curation-cycle: stale-run-window (enabled=true, lock=false,
  runtime=healthy)
- tnf-memory-freshness-sweep: stale-run-window (enabled=true, lock=false,
  runtime=healthy)
- tnf-terminal-awareness-reminder: stale-run-window (enabled=true, lock=false,
  runtime=healthy)
- tenant-hourly-attribution-audit: stale-run-window (enabled=true, lock=false,
  runtime=healthy)
- tenant-self-improvement-loop: stale-run-window (enabled=true, lock=false,
  runtime=healthy)
- tenant-terminal-awareness-default: stale-run-window (enabled=true, lock=false,
  runtime=healthy)
- tnf-auto-git-push: stale-run-window (enabled=true, lock=false,
  runtime=healthy)
- tnf-self-improvement-scorecard: runtime-error (enabled=true, lock=true,
  runtime=error)
- tnf-self-improvement-scorecard-light: runtime-error (enabled=true, lock=true,
  runtime=error)
- tnf-agent-census: runtime-error (enabled=true, lock=false, runtime=error)
- tnf-swarm-role-call-and-scheduling: runtime-error (enabled=true, lock=false,
  runtime=error)
- tnf-finops-dev-usage-collector: runtime-error (enabled=true, lock=false,
  runtime=error)
