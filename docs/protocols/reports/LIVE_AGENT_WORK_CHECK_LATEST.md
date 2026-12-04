# TNF Live Agent Work Check

- Generated: 2026-11-20T18:49:16.130Z
- Verdict: CAUTION
- Repo: /Users/danielgoldberg/Desktop/A1-Inter-LLM-Com/TNF/The-New-Fuse

## Findings

- WARN active-git-operation: A git/husky/lint-staged operation appears active.
- WARN local-subdirector-attention: Local Subdirector heartbeat is stale or not
  healthy.
- WARN redis-queues-pending: Master task queues are not empty.

## Git

- ## wip/maintenance-20261117-011628...origin/wip/maintenance-20261117-011628
- Dirty files: 54
- Stashes: 7
- Index lock: absent

## Launchd

| Label                         | State   |   PID | Last Exit |
| ----------------------------- | ------- | ----: | --------: |
| com.tnf.local-subdirector     | loaded  |     - |         0 |
| com.tnf.master-heartbeat      | loaded  | 52679 |         0 |
| com.tnf.fleet-health-probe    | missing |     - |         - |
| com.tnf.master-reconciliation | loaded  |     - |         0 |
| com.thenewfuse.redis-tnf-bus  | loaded  |   682 |         0 |
| com.thenewfuse.api-local      | loaded  | 48792 |         1 |
| com.thenewfuse.api-gateway    | loaded  | 14002 |       -15 |
| com.tnf.voice-beam-watchdog   | loaded  | 53131 |         0 |

## Relay

- Health: healthy
- Listener: COMMAND PID USER FD TYPE DEVICE SIZE/OFF NODE NAME
- Master-clock process count: 0
- WS channel probe: not run

## State Files

| Anchor            | Freshness | Status       |     Age | Generated                |
| ----------------- | --------- | ------------ | ------: | ------------------------ |
| local-subdirector | stale     | warning      |   2216s | 2026-11-20T18:11:42.583Z |
| master-heartbeat  | fresh     | fleet-paused |     31s | 2026-11-20T18:48:46.367Z |
| core-fleet        | stale     | true         | 133817s | 2026-11-19T05:38:22.580Z |
| home-handoff      | fresh     | n/a          |    271s | 2026-11-20T18:11:57.003Z |
| repo-handoff      | fresh     | n/a          |   2237s | 2026-11-20T18:11:57.003Z |

## Agent Processes

- 4031 1 S 01-12:30:15
  /Users/danielgoldberg/.local/share/cursor-agent/versions/2026.09.10-fd3934a/cursor-agent
  --use-system-ca
  /Users/danielgoldberg/.local/share/cursor-agent/versions/2026.09.10-fd3934a/index.js
- 52679 1 S 00:26 bash
  /Users/danielgoldberg/Desktop/A1-Inter-LLM-Com/TNF/The-New-Fuse/scripts/runtime/tnf-launchd-guard.sh
  --job com.tnf.master-heartbeat --class watchdog --repo-root
  /Users/danielgoldberg/Desktop/A1-Inter-LLM-Com/TNF/The-New-Fuse --
  /Users/danielgoldberg/.local/bin/node
  /Users/danielgoldberg/.tnf/master-heartbeat/bin/tnf-master-heartbeat-loop.cjs
- 96418 1 S 02-02:16:46 node
  /Users/danielgoldberg/Desktop/A1-Inter-LLM-Com/TNF/The-New-Fuse/packages/tnf-cli/dist/cli.js
  agy
- 96635 96418 S 02-02:16:41 agy
- 97430 12897 Ss 55:40 /bin/zsh -c builtin export
  PATH="/usr/bin:/bin:/usr/sbin:/sbin${PATH:+:$PATH}";
  snap=$(command cat <&3); builtin unsetopt aliases 2>/dev/null; builtin unalias -m '*' 2>/dev/null || true; builtin eval "$snap"
  && { builtin unsetopt nounset 2>/dev/null || true; builtin eval
  "${__CURSOR_SANDBOX_ENV_RESTORE:-}" 2>/dev/null; builtin export PWD="$(builtin
  pwd)"; builtin setopt aliases 2>/dev/null; alias sudo='sudo -A'; builtin eval
  "$1" < /dev/null; }; COMMAND_EXIT_CODE=$?; dump_zsh_state >&4; builtin exit
  $COMMAND_EXIT_CODE -- while true; do sleep 1800; echo
  'AGENT_LOOP_TICK_fleet_watch {"prompt":"Poll all TNF agent terminal windows
  (agy ttys003, tnf boot/tui, cursor agents, hermes). Summarize fleet direction
  deltas vs prior tick, name collision risks, and propose one complementary
  Cursor task that does NOT edit feat/ai-assist-agentic-surface files AGY owns.
  Keep under 12 lines."}'; done
- 26845 18655 S+ 35:06 node
  /Users/danielgoldberg/Desktop/A1-Inter-LLM-Com/TNF/The-New-Fuse/packages/tnf-cli/dist/cli.js
  agy
- 27135 26845 S+ 34:47 agy
- 43904 41961 S+ 01-13:35:49 node
  /Users/danielgoldberg/Desktop/A1-Inter-LLM-Com/TNF/The-New-Fuse/packages/tnf-cli/dist/cli.js
  agy
- 44232 43904 S+ 01-13:35:44 agy
- 53266 47816 S+ 01-13:32:30
  /Users/danielgoldberg/.local/share/cursor-agent/versions/2026.09.10-fd3934a/cursor-agent
  --use-system-ca
  /Users/danielgoldberg/.local/share/cursor-agent/versions/2026.09.10-fd3934a/index.js
- 12897 11963 S+ 02-02:05:17
  /Users/danielgoldberg/.local/share/cursor-agent/versions/2026.09.10-fd3934a/cursor-agent
  --use-system-ca
  /Users/danielgoldberg/.local/share/cursor-agent/versions/2026.09.10-fd3934a/index.js

## Operating Rule

Agents should run `pnpm run tnf:live:agents:write` before claiming fleet
success, committing multi-agent work, or handing off after concurrent agent
activity. A BLOCK verdict means pause new autonomous work and repair the
reported live-state gap first.

If the report contains `redis-wedged`, agents must not launch more Redis clients
or bootstrap loops. The Local Subdirector should serialize recovery: stop stuck
Redis callers, restart `com.thenewfuse.redis-tnf-bus`, refresh
`com.tnf.master-heartbeat`, and rerun this check.

If the report contains `redis-unavailable`, do not trust launchd loaded state or
PID alone. Run `bash scripts/runtime/redis-local-bootstrap.sh launchd-start`,
require a bounded `redis-cli -h 127.0.0.1 -p 6379 PING` result of `PONG`,
refresh `com.tnf.master-heartbeat`, and rerun this check.

Operational skill: `.agent/skills/tnf-live-fleet-cohesion/SKILL.md`.
