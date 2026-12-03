#!/usr/bin/env node
/**
 * scripts/orchestration/async-coding-lifecycle.cjs
 *
 * Provider-agnostic, zero-token asynchronous coding session lifecycle manager.
 *
 * Preserves and generalizes the core operational patterns built for Google Jules
 * (`jules-zero-token-framework.cjs`, `jules-followup-supervisor.sh`,
 * `jules-pr-orchestrator.cjs`, and `jules-merge-open-prs.sh`) ahead of the
 * 2026-12-31 Jules wind-down:
 *
 *   1. Zero-token deterministic status transition tracking (JSON state + append-only JSONL log)
 *   2. Mandatory `requireReviewBeforeApply: true` safety gate (auto-migrated if false)
 *   3. Automatic review-approval revocation on merge conflict (`needsMergeResolution = true`)
 *   4. Per-session stall-cycle counter (`stalledCycles[id]`) + threshold detection
 *   5. Per-key alert cooldown tracker (prevents alert storms)
 *   6. Consecutive-error circuit breaker (`shouldTripCircuitBreaker`)
 *   7. Risk-ordered Markdown Merge Handoff Board (`buildMergeHandoffMarkdown`)
 *      routing merges through `scripts/safe-merge-to-main.sh`
 *   8. Fail-closed Multi-Wave PR Merge Readiness Planner (`planMergeWave`) —
 *      explicitly retires unsafe blind `-X ours` conflict resolution
 *
 * Usage:
 *   node scripts/orchestration/async-coding-lifecycle.cjs status [--state <path>] [--json]
 *   node scripts/orchestration/async-coding-lifecycle.cjs handoff [--state <path>] [--out <path>]
 *   node scripts/orchestration/async-coding-lifecycle.cjs --help
 */

'use strict';

const fs = require('node:fs');
const path = require('node:path');

const REPO_ROOT = path.resolve(__dirname, '..', '..');
const DEFAULT_STATE_PATH = path.join(
  REPO_ROOT,
  '.agent',
  'runtime-state',
  'async-coding-lifecycle-state.json'
);
const DEFAULT_LOG_PATH = path.join(
  REPO_ROOT,
  '.agent',
  'runtime-logs',
  'async-coding-lifecycle.jsonl'
);

const MERGE_CONFLICT_RE =
  /merge conflict|conflict|could not apply|failed to apply|not mergeable/i;

function nowIso(nowMs = Date.now()) {
  return new Date(nowMs).toISOString();
}

function normalizeStatus(raw) {
  const s = String(raw || '').trim().toLowerCase();
  if (!s) return 'UNKNOWN';
  if (s.includes('awaiting plan') || s === 'awaiting_plan_approval') {
    return 'AWAITING_PLAN_APPROVAL';
  }
  if (s.includes('awaiting') || s.includes('feedback') || s.includes('user_input')) {
    return 'AWAITING_FEEDBACK';
  }
  if (s.includes('planning')) return 'PLANNING';
  if (s.includes('progress') || s === 'running') return 'RUNNING';
  if (s === 'review') return 'REVIEW';
  if (s.includes('completed') || s === 'succeeded') return 'SUCCEEDED';
  if (s.includes('failed') || s === 'error') return 'FAILED';
  if (s.includes('cancel')) return 'CANCELLED';
  if (s === 'pending') return 'PENDING';
  return 'UNKNOWN';
}

function isMergeConflictError(err) {
  return MERGE_CONFLICT_RE.test(String(err || ''));
}

function defaultState() {
  return {
    schemaVersion: 'tnf.async-coding-lifecycle.v1',
    requireReviewBeforeApply: true,
    consecutiveErrors: 0,
    maxConsecutiveErrors: 10,
    stalledThresholdCycles: 3,
    alertCooldownSec: 1800,
    stalledCycles: {},
    lastAlertAt: {},
    sessions: {},
    lastUpdatedAt: null,
  };
}

function loadState(statePath = DEFAULT_STATE_PATH) {
  if (!fs.existsSync(statePath)) return defaultState();
  const parsed = JSON.parse(fs.readFileSync(statePath, 'utf8'));
  const merged = { ...defaultState(), ...parsed };
  // Enforce non-bypassable review gate (preserved from jules-zero-token-framework.cjs)
  if (merged.requireReviewBeforeApply !== true) {
    merged.requireReviewBeforeApply = true;
  }
  return merged;
}

function saveState(state, statePath = DEFAULT_STATE_PATH) {
  fs.mkdirSync(path.dirname(statePath), { recursive: true });
  const next = { ...state, lastUpdatedAt: nowIso() };
  fs.writeFileSync(statePath, `${JSON.stringify(next, null, 2)}\n`, 'utf8');
  return next;
}

function appendEvent(type, payload = {}, logPath = DEFAULT_LOG_PATH) {
  fs.mkdirSync(path.dirname(logPath), { recursive: true });
  const row = { ts: nowIso(), type, ...payload };
  fs.appendFileSync(logPath, `${JSON.stringify(row)}\n`, 'utf8');
  return row;
}

/**
 * Reconcile observed provider sessions into persistent lifecycle state with zero LLM tokens.
 * Tracks status transitions, stalled cycles (COMPLETED/REVIEW without PR), and
 * review-gated apply eligibility.
 */
function reconcileSessions(state, observedSessions, opts = {}) {
  const nowMs = typeof opts.nowMs === 'number' ? opts.nowMs : Date.now();
  const ts = nowIso(nowMs);
  const events = [];
  const next = {
    ...defaultState(),
    ...state,
    requireReviewBeforeApply: true,
    sessions: { ...(state.sessions || {}) },
    stalledCycles: { ...(state.stalledCycles || {}) },
    lastAlertAt: { ...(state.lastAlertAt || {}) },
  };

  const activeStalledIds = new Set();

  for (const raw of observedSessions) {
    const id = String(raw.id);
    const prior = next.sessions[id] || {};
    const status = normalizeStatus(raw.status);
    const previousStatus = prior.status || null;

    if (previousStatus !== status) {
      events.push({
        ts,
        type: 'status_change',
        id,
        provider: raw.provider || prior.provider || 'unknown',
        from: previousStatus,
        to: status,
      });
    }

    const row = {
      ...prior,
      id,
      provider: raw.provider || prior.provider || 'unknown',
      repo: raw.repo || prior.repo || 'whodaniel/tnf-monorepo',
      title: raw.title || raw.description || prior.title || `Session ${id}`,
      riskTier: raw.riskTier || prior.riskTier || classifyRiskTier(raw.title || raw.description || ''),
      status,
      branch: raw.branch ?? prior.branch ?? null,
      prUrl: raw.prUrl ?? prior.prUrl ?? null,
      sourceUrl: raw.sourceUrl ?? prior.sourceUrl ?? null,
      createdAt: raw.createdAt || prior.createdAt || ts,
      updatedAt: raw.updatedAt || ts,
      observedAt: ts,
    };

    const isStalledNoPr =
      (status === 'SUCCEEDED' || status === 'REVIEW') && !row.prUrl && !row.appliedAt;
    if (isStalledNoPr) {
      activeStalledIds.add(id);
      next.stalledCycles[id] = (next.stalledCycles[id] || 0) + 1;
    }

    next.sessions[id] = row;
  }

  // Prune stall counters for sessions no longer stalled without a PR
  for (const id of Object.keys(next.stalledCycles)) {
    if (!activeStalledIds.has(id)) {
      delete next.stalledCycles[id];
    }
  }

  const threshold = next.stalledThresholdCycles || 3;
  const stalledOffenders = Object.entries(next.stalledCycles)
    .filter(([, count]) => count >= threshold)
    .sort((a, b) => b[1] - a[1])
    .map(([id, cycles]) => ({ id, cycles, provider: next.sessions[id]?.provider || 'unknown' }));

  next.lastUpdatedAt = ts;
  return { state: next, events, stalledOffenders };
}

/**
 * Approve a completed session for application.
 */
function approveSession(state, sessionId, approver = 'operator', nowMs = Date.now()) {
  const row = state.sessions?.[sessionId];
  if (!row) throw new Error(`Unknown session: ${sessionId}`);
  const ts = nowIso(nowMs);
  row.reviewApprovedAt = ts;
  row.reviewApprovedBy = approver;
  row.needsMergeResolution = false;
  row.applyFailedAt = null;
  row.applyError = null;
  return row;
}

/**
 * Record an apply attempt outcome. On merge conflict, automatically revokes
 * prior review approval and marks `needsMergeResolution = true`.
 */
function recordApplyOutcome(state, sessionId, outcome, nowMs = Date.now()) {
  const row = state.sessions?.[sessionId];
  if (!row) throw new Error(`Unknown session: ${sessionId}`);
  const ts = nowIso(nowMs);

  if (state.requireReviewBeforeApply !== false && !row.reviewApprovedAt) {
    throw new Error(`Session ${sessionId} cannot be applied without review approval`);
  }

  if (outcome.ok) {
    row.appliedAt = ts;
    row.applyFailedAt = null;
    row.applyError = null;
    row.needsMergeResolution = false;
    delete state.stalledCycles?.[sessionId];
    return { applied: true, revokedApproval: false, row };
  }

  row.applyFailedAt = ts;
  row.applyError = String(outcome.error || 'unknown apply failure');
  let revokedApproval = false;
  if (isMergeConflictError(row.applyError)) {
    row.needsMergeResolution = true;
    row.reviewApprovedAt = null;
    row.reviewApprovedBy = null;
    revokedApproval = true;
  }
  return { applied: false, revokedApproval, row };
}

/**
 * Per-key alert cooldown gate (preserved from jules-followup-supervisor.sh).
 */
function canSendAlert(state, alertKey, nowEpochSec = Math.floor(Date.now() / 1000)) {
  const cooldown = Number(state.alertCooldownSec ?? 1800);
  const last = Number(state.lastAlertAt?.[alertKey] || 0);
  return nowEpochSec - last >= cooldown;
}

function recordAlertSent(state, alertKey, nowEpochSec = Math.floor(Date.now() / 1000)) {
  if (!state.lastAlertAt) state.lastAlertAt = {};
  state.lastAlertAt[alertKey] = nowEpochSec;
  return state;
}

/**
 * Consecutive-error circuit breaker (preserved from jules-followup-supervisor.sh).
 */
function recordCycleOutcome(state, ok) {
  if (ok) {
    state.consecutiveErrors = 0;
    return { tripped: false, consecutiveErrors: 0 };
  }
  state.consecutiveErrors = (state.consecutiveErrors || 0) + 1;
  const maxErrors = state.maxConsecutiveErrors || 10;
  return {
    tripped: state.consecutiveErrors >= maxErrors,
    consecutiveErrors: state.consecutiveErrors,
    maxConsecutiveErrors: maxErrors,
  };
}

/**
 * Classify merge risk tier for wave ordering (docs/tooling -> routing/auth -> core).
 */
function classifyRiskTier(title) {
  const t = String(title || '').toLowerCase();
  if (/\b(docs?|readme|chore|lint|format|tooling|test|ci)\b/.test(t)) return '1-low-docs-tooling';
  if (/\b(auth|route|router|gateway|webhook|security|permission|rbac)\b/.test(t)) {
    return '2-medium-routing-auth';
  }
  return '3-high-framework-core';
}

/**
 * Fail-closed Multi-Wave PR merge planner.
 * Separates clean mergeable PRs from conflicting PRs (never silently forces `-X ours`).
 */
function planMergeWave(openPrs, opts = {}) {
  const includeDrafts = opts.includeDrafts === true;
  const sorted = [...openPrs].sort((a, b) => {
    const tierA = classifyRiskTier(a.title);
    const tierB = classifyRiskTier(b.title);
    if (tierA !== tierB) return tierA.localeCompare(tierB);
    return Number(a.number) - Number(b.number);
  });

  const mergeReady = [];
  const conflictsRequireResolution = [];
  const deferredDrafts = [];
  const pendingChecks = [];

  for (const pr of sorted) {
    if (pr.isDraft && !includeDrafts) {
      deferredDrafts.push(pr);
      continue;
    }
    if (pr.mergeable === 'CONFLICTING') {
      conflictsRequireResolution.push({
        ...pr,
        action: 'isolated-worktree-conflict-review (fail-closed: never blind -X ours)',
      });
    } else if (
      pr.mergeable === 'MERGEABLE' &&
      (!pr.mergeStateStatus || pr.mergeStateStatus === 'CLEAN' || pr.mergeStateStatus === 'HAS_HOOKS')
    ) {
      mergeReady.push({
        ...pr,
        riskTier: classifyRiskTier(pr.title),
        command: `bash scripts/safe-merge-to-main.sh ${pr.number} --squash`,
      });
    } else {
      pendingChecks.push(pr);
    }
  }

  return {
    mergeReady,
    conflictsRequireResolution,
    deferredDrafts,
    pendingChecks,
  };
}

function extractPrNumber(prUrl) {
  const m = String(prUrl || '').match(/\/pull\/(\d+)(?:\/|$)/);
  return m ? m[1] : null;
}

/**
 * Build risk-ordered Markdown Merge Handoff Board (generalized from jules-pr-orchestrator.cjs).
 */
function buildMergeHandoffMarkdown(state, opts = {}) {
  const sessions = Object.values(state.sessions || {}).sort((a, b) =>
    String(a.riskTier || '').localeCompare(String(b.riskTier || ''))
  );
  const withPr = sessions.filter((s) => !!s.prUrl);
  const withoutPr = sessions.filter((s) => !s.prUrl);
  const conflicts = sessions.filter((s) => !!s.needsMergeResolution);

  const lines = [
    '# Async Coding Agent PR Merge Handoff Board',
    '',
    `Generated: ${opts.generatedAt || nowIso()}`,
    '',
    '## Coverage Summary',
    `- Sessions tracked: ${sessions.length}`,
    `- With PR URLs: ${withPr.length}`,
    `- Awaiting PR URLs: ${withoutPr.length}`,
    `- Blocked on merge conflicts (review revoked): ${conflicts.length}`,
    '',
    '## Risk-Ordered Merge Queue',
    '| Risk Tier | Provider | Session ID | State | PR URL | Action |',
    '|---|---|---|---|---|---|',
  ];

  for (const s of sessions) {
    let action = 'Await completion / PR creation';
    if (s.needsMergeResolution) action = 'Resolve conflict in isolated worktree + re-approve';
    else if (s.prUrl) action = 'Review + merge via scripts/safe-merge-to-main.sh';
    else if (s.status === 'SUCCEEDED' && !s.reviewApprovedAt) action = 'Review & approve patch';
    lines.push(
      `| ${s.riskTier || '3-high-framework-core'} | ${s.provider || 'unknown'} | ${s.id} | ${s.status} | ${s.prUrl || ''} | ${action} |`
    );
  }

  lines.push('');
  lines.push('## Safe Merge Procedure (Shared-Checkout Compliant)');
  lines.push('1. Never run `git checkout` or `git merge` in the shared checkout.');
  lines.push('2. Merge low-risk PRs first (`1-low-docs-tooling`), then `2-medium-routing-auth`, then `3-high-framework-core`.');
  lines.push('3. Route every merge through `bash scripts/safe-merge-to-main.sh <PR_NUMBER> --squash`.');
  lines.push('4. Re-run `node scripts/protocols/run-protocol-conformance.cjs --fast` after each wave.');

  if (withPr.length > 0) {
    lines.push('');
    lines.push('## PR Commands');
    for (const s of withPr) {
      const num = extractPrNumber(s.prUrl);
      if (!num) continue;
      lines.push(`- \`${s.provider}:${s.id}\` (${s.riskTier || 'core'}): \`bash scripts/safe-merge-to-main.sh ${num} --squash\``);
    }
  }

  return `${lines.join('\n')}\n`;
}

function summarizeState(state) {
  const rows = Object.values(state.sessions || {});
  return {
    schemaVersion: state.schemaVersion,
    requireReviewBeforeApply: !!state.requireReviewBeforeApply,
    consecutiveErrors: state.consecutiveErrors || 0,
    tracked: rows.length,
    succeeded: rows.filter((r) => r.status === 'SUCCEEDED').length,
    running: rows.filter((r) => r.status === 'RUNNING' || r.status === 'PLANNING').length,
    awaitingPlanApproval: rows.filter((r) => r.status === 'AWAITING_PLAN_APPROVAL').length,
    awaitingFeedback: rows.filter((r) => r.status === 'AWAITING_FEEDBACK').length,
    awaitingReviewApproval: rows.filter(
      (r) => r.status === 'SUCCEEDED' && !r.appliedAt && !r.applyFailedAt && !r.reviewApprovedAt
    ).length,
    blockedByMergeConflicts: rows.filter((r) => !!r.needsMergeResolution).length,
    applied: rows.filter((r) => !!r.appliedAt).length,
    stalledIds: Object.keys(state.stalledCycles || {}),
    lastUpdatedAt: state.lastUpdatedAt || null,
  };
}

function main(argv = process.argv.slice(2)) {
  if (argv.includes('--help') || argv.includes('-h')) {
    console.log(
      [
        'Usage: node scripts/orchestration/async-coding-lifecycle.cjs <status|handoff> [options]',
        '  --state <path>   State JSON path (default: .agent/runtime-state/async-coding-lifecycle-state.json)',
        '  --out <path>     Write Markdown handoff board to file (handoff command)',
        '  --json           Emit JSON summary (status command)',
      ].join('\n')
    );
    process.exit(0);
  }

  const cmd = argv[0] || 'status';
  const getArg = (flag, fallback) => {
    const idx = argv.indexOf(flag);
    return idx >= 0 && argv[idx + 1] ? argv[idx + 1] : fallback;
  };
  const statePath = getArg('--state', DEFAULT_STATE_PATH);
  const state = loadState(statePath);

  if (cmd === 'handoff') {
    const md = buildMergeHandoffMarkdown(state);
    const outPath = getArg('--out', '');
    if (outPath) {
      fs.mkdirSync(path.dirname(outPath), { recursive: true });
      fs.writeFileSync(outPath, md, 'utf8');
      console.log(`handoff_written=${outPath}`);
    } else {
      process.stdout.write(md);
    }
    return;
  }

  const summary = summarizeState(state);
  console.log(JSON.stringify(summary, null, 2));
}

if (require.main === module) {
  try {
    main();
  } catch (err) {
    console.error(`async-coding-lifecycle: ${err.message}`);
    process.exit(1);
  }
}

module.exports = {
  DEFAULT_STATE_PATH,
  DEFAULT_LOG_PATH,
  normalizeStatus,
  isMergeConflictError,
  defaultState,
  loadState,
  saveState,
  appendEvent,
  reconcileSessions,
  approveSession,
  recordApplyOutcome,
  canSendAlert,
  recordAlertSent,
  recordCycleOutcome,
  classifyRiskTier,
  planMergeWave,
  buildMergeHandoffMarkdown,
  summarizeState,
};
