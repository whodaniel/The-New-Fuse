#!/usr/bin/env node
/**
 * scripts/orchestration/async-coding-orchestration.test.cjs
 *
 * Tests the generalized, provider-agnostic TNF async coding orchestration
 * primitives preserved from Google Jules ahead of its 2026-12-31 EOL:
 *   1. task-dispatch-guard.cjs (capability-aware pre-dispatch routing guard)
 *   2. patch-to-pr-publisher.cjs (Founder's Firewall + dry-run plan + ephemeral worktree)
 *   3. async-coding-lifecycle.cjs (zero-token state machine, forced review gate,
 *      conflict auto-revocation, stall counters, alert cooldown, circuit breaker,
 *      risk-ordered handoff board, fail-closed merge wave planner)
 */

'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { execFileSync } = require('node:child_process');

const { evaluateTaskDispatch } = require('./task-dispatch-guard.cjs');
const {
  buildPublishPlan,
  buildPrBody,
  executePublishPlan,
} = require('./patch-to-pr-publisher.cjs');
const {
  defaultState,
  loadState,
  reconcileSessions,
  approveSession,
  recordApplyOutcome,
  canSendAlert,
  recordAlertSent,
  recordCycleOutcome,
  planMergeWave,
  buildMergeHandoffMarkdown,
  summarizeState,
} = require('./async-coding-lifecycle.cjs');

let passed = 0;
function test(name, fn) {
  fn();
  passed += 1;
  console.log(`  PASS ${name}`);
}

console.log('=== TNF Async Coding Orchestration Tests ===');

// 1. Task Dispatch Guard
test('task-dispatch-guard blocks manual visual/frontend QA on headless-coding workers', () => {
  const r1 = evaluateTaskDispatch('Please manually click through the frontend login page and take a screenshot', {
    profile: 'headless-coding',
  });
  assert.equal(r1.allowed, false);
  assert.ok(r1.matchedRules.length >= 1);
  assert.match(r1.recommendedSurface, /agent-browser|Browser Agent/i);

  const r2 = evaluateTaskDispatch('Perform visual QA on dashboard route', {
    profile: 'headless-coding',
  });
  assert.equal(r2.allowed, false);
  assert.ok(r2.matchedRules.includes('explicit-visual-qa'));
});

test('task-dispatch-guard allows browser QA on browser-vision and coding tasks on headless-coding', () => {
  const r1 = evaluateTaskDispatch('Refactor relay-core TypeScript channel map validation and add unit tests', {
    profile: 'headless-coding',
  });
  assert.equal(r1.allowed, true);
  assert.deepEqual(r1.matchedRules, []);

  const r2 = evaluateTaskDispatch('Click through the frontend login page and verify visual layout', {
    profile: 'browser-vision',
  });
  assert.equal(r2.allowed, true);

  const r3 = evaluateTaskDispatch('Run wrangler pages deploy and git push to production', {
    profile: 'research-readonly',
  });
  assert.equal(r3.allowed, false);
  assert.ok(r3.matchedRules.includes('mutation-on-readonly-worker'));
});

// 2. Patch-to-PR Publisher (Founder's Firewall + Plan + Ephemeral Worktree)
test('patch-to-pr-publisher blocks patches containing leaked secrets (Founder Firewall)', () => {
  // Construct synthetic secret dynamically to avoid tripping repo-level static scanners on test source
  const fakeAwsKey = ['AKIA', 'IOSFODNN7EXAMPLE'].join('');
  const dirtyPatch = [
    'diff --git a/sample.txt b/sample.txt',
    '--- a/sample.txt',
    '+++ b/sample.txt',
    '@@ -1 +1,2 @@',
    ' hello',
    `+AWS_ACCESS_KEY_ID=${fakeAwsKey}`,
  ].join('\n');

  const plan = buildPublishPlan({
    provider: 'codex',
    sessionId: 'sess-secret-01',
    title: 'Add config',
    unidiffPatch: dirtyPatch,
  });

  assert.equal(plan.publishable, false);
  assert.equal(plan.reason, 'founders_firewall_secret_detected');
  assert.ok(plan.secretFindings.length >= 1);
});

test('patch-to-pr-publisher validates clean patch and applies inside ephemeral worktree without touching main tree', () => {
  const tmpRepo = fs.mkdtempSync(path.join(os.tmpdir(), 'tnf-patch-test-repo-'));
  try {
    execFileSync('git', ['init', '-b', 'main'], { cwd: tmpRepo, stdio: 'ignore' });
    execFileSync('git', ['config', 'user.email', 'test@thenewfuse.local'], { cwd: tmpRepo, stdio: 'ignore' });
    execFileSync('git', ['config', 'user.name', 'TNF Test'], { cwd: tmpRepo, stdio: 'ignore' });
    fs.writeFileSync(path.join(tmpRepo, 'README.md'), 'hello\n', 'utf8');
    execFileSync('git', ['add', 'README.md'], { cwd: tmpRepo, stdio: 'ignore' });
    execFileSync('git', ['commit', '-m', 'init'], { cwd: tmpRepo, stdio: 'ignore' });

    const cleanPatch = [
      'diff --git a/README.md b/README.md',
      '--- a/README.md',
      '+++ b/README.md',
      '@@ -1 +1,2 @@',
      ' hello',
      '+world',
      '',
    ].join('\n');

    const plan = buildPublishPlan({
      provider: 'agy',
      sessionId: 'demo-42',
      title: 'Append world to README',
      unidiffPatch: cleanPatch,
    });
    assert.equal(plan.publishable, true);
    assert.equal(plan.branch, 'agy-auto/demo-42');
    assert.match(buildPrBody(plan), /ephemeral worktree/);

    const res = executePublishPlan(plan, cleanPatch, {
      repoRoot: tmpRepo,
      baseRef: 'main',
      skipFetch: true,
      localDryRun: true,
    });
    assert.equal(res.ok, true);
    assert.ok(res.commitSha && res.commitSha.length === 40);

    // Confirm shared checkout was NEVER mutated
    assert.equal(fs.readFileSync(path.join(tmpRepo, 'README.md'), 'utf8'), 'hello\n');
    const status = execFileSync('git', ['status', '--porcelain'], { cwd: tmpRepo, encoding: 'utf8' }).trim();
    assert.equal(status, '');
  } finally {
    fs.rmSync(tmpRepo, { recursive: true, force: true });
  }
});

// 3. Zero-Token Lifecycle + Review Gate + Conflict Revocation + Stall/Cooldown/Breaker
test('async-coding-lifecycle enforces review gate and revokes approval on merge conflict', () => {
  let state = defaultState();
  const r1 = reconcileSessions(state, [
    { id: 'agy-101', provider: 'agy', title: 'docs: update runbook', status: 'COMPLETED' },
  ]);
  state = r1.state;
  assert.equal(r1.events.length, 1);
  assert.equal(r1.events[0].to, 'SUCCEEDED');

  // Cannot apply without approval
  assert.throws(() => recordApplyOutcome(state, 'agy-101', { ok: true }), /without review approval/);

  // Approve, then hit merge conflict -> approval must be revoked automatically
  approveSession(state, 'agy-101', 'daniel');
  assert.ok(state.sessions['agy-101'].reviewApprovedAt);

  const conflictRes = recordApplyOutcome(state, 'agy-101', {
    ok: false,
    error: 'error: patch failed: merge conflict in README.md',
  });
  assert.equal(conflictRes.applied, false);
  assert.equal(conflictRes.revokedApproval, true);
  assert.equal(state.sessions['agy-101'].needsMergeResolution, true);
  assert.equal(state.sessions['agy-101'].reviewApprovedAt, null);

  // Forced migration if state file has requireReviewBeforeApply=false
  const tmpStateFile = path.join(os.tmpdir(), `tnf-lifecycle-${Date.now()}.json`);
  try {
    fs.writeFileSync(tmpStateFile, JSON.stringify({ requireReviewBeforeApply: false }), 'utf8');
    const loaded = loadState(tmpStateFile);
    assert.equal(loaded.requireReviewBeforeApply, true);
  } finally {
    fs.rmSync(tmpStateFile, { force: true });
  }
});

test('async-coding-lifecycle tracks stall cycles, alert cooldowns, and consecutive-error circuit breaker', () => {
  let state = defaultState();
  state.stalledThresholdCycles = 3;
  state.alertCooldownSec = 600;
  state.maxConsecutiveErrors = 3;

  // 3 cycles with SUCCEEDED + no PR -> triggers stall offender
  let res;
  for (let i = 0; i < 3; i += 1) {
    res = reconcileSessions(state, [
      { id: 'codex-7', provider: 'codex', title: 'fix: auth guard', status: 'COMPLETED' },
    ]);
    state = res.state;
  }
  assert.equal(res.stalledOffenders.length, 1);
  assert.equal(res.stalledOffenders[0].id, 'codex-7');
  assert.equal(res.stalledOffenders[0].cycles, 3);

  // Alert cooldown prevents duplicate firing inside 600s window
  assert.equal(canSendAlert(state, 'stalled-sessions', 1000), true);
  recordAlertSent(state, 'stalled-sessions', 1000);
  assert.equal(canSendAlert(state, 'stalled-sessions', 1200), false);
  assert.equal(canSendAlert(state, 'stalled-sessions', 1600), true);

  // Circuit breaker trips at 3 consecutive failures, resets on success
  assert.equal(recordCycleOutcome(state, false).tripped, false);
  assert.equal(recordCycleOutcome(state, false).tripped, false);
  assert.equal(recordCycleOutcome(state, false).tripped, true);
  assert.equal(recordCycleOutcome(state, true).consecutiveErrors, 0);
});

test('async-coding-lifecycle builds risk-ordered merge handoff board and fail-closed merge wave plan', () => {
  const wave = planMergeWave([
    { number: 30, title: 'feat: core orchestrator refactor', isDraft: false, mergeable: 'MERGEABLE', mergeStateStatus: 'CLEAN' },
    { number: 12, title: 'docs: update protocol map', isDraft: false, mergeable: 'MERGEABLE', mergeStateStatus: 'CLEAN' },
    { number: 21, title: 'fix: gateway auth middleware', isDraft: false, mergeable: 'CONFLICTING', mergeStateStatus: 'DIRTY' },
    { number: 45, title: 'wip: draft experiment', isDraft: true, mergeable: 'MERGEABLE', mergeStateStatus: 'CLEAN' },
  ]);

  // Docs/tooling PR #12 must be ordered ahead of Core PR #30
  assert.deepEqual(
    wave.mergeReady.map((p) => p.number),
    [12, 30]
  );
  assert.match(wave.mergeReady[0].command, /safe-merge-to-main\.sh 12 --squash/);
  // Conflicting PR #21 is isolated for review, never blind -X ours
  assert.equal(wave.conflictsRequireResolution.length, 1);
  assert.equal(wave.conflictsRequireResolution[0].number, 21);
  assert.equal(wave.deferredDrafts.length, 1);

  let state = defaultState();
  state = reconcileSessions(state, [
    { id: 'c1', provider: 'claude', title: 'feat: core bus', status: 'SUCCEEDED', prUrl: 'https://github.com/whodaniel/tnf-monorepo/pull/30' },
    { id: 'a1', provider: 'agy', title: 'docs: readme sync', status: 'SUCCEEDED', prUrl: 'https://github.com/whodaniel/tnf-monorepo/pull/12' },
  ]).state;

  const md = buildMergeHandoffMarkdown(state);
  assert.ok(md.indexOf('1-low-docs-tooling') < md.indexOf('3-high-framework-core'));
  assert.match(md, /safe-merge-to-main\.sh 12 --squash/);
  assert.equal(summarizeState(state).tracked, 2);
});

console.log(`\nPASS (${passed}/${passed})`);
