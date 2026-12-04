#!/usr/bin/env node
/**
 * scripts/harness/context-nesting.test.cjs
 *
 * Automated test suite for:
 *   1. scripts/harness/live-resource-capsule.cjs
 *   2. data/harness/context-nesting-experiments.json
 *   3. scripts/harness/context-nesting-eval.cjs
 */

'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const {
  VALID_VARIANTS,
  projectCapsuleForTier,
  renderCapsule,
  buildLiveCapsule,
  publishCapsuleToCloud,
} = require('./live-resource-capsule.cjs');
const {
  loadRegistry,
  recordTrial,
  readTrials,
  evaluateExperiments,
  selectVariant,
} = require('./context-nesting-eval.cjs');

let passed = 0;
async function test(name, fn) {
  await fn();
  passed += 1;
  console.log(`  PASS ${name}`);
}

(async () => {
  console.log('=== TNF Live Resource Capsule & Graduated Context Nesting Tests ===');

  await test('renders all 3 nesting variants strictly within Depth-0 token budget', async () => {
    const base = buildLiveCapsule({ write: false, refresh: true, variant: 'v2-tiered-matrix' });
    assert.equal(base.schema, 'tnf.live-resource-capsule.v1');
    assert.ok(base.capsuleSha256 && base.capsuleSha256.length === 64);

    for (const variant of VALID_VARIANTS) {
      const rendered = renderCapsule(base, variant, 700);
      assert.ok(rendered.estimatedTokens <= 700, `${variant} exceeded 700 tokens (${rendered.estimatedTokens})`);
      assert.match(rendered.text, new RegExp(variant));
    }

    // Tight budget triggers deterministic truncation rather than blowing up context
    const tight = renderCapsule(base, 'v2-tiered-matrix', 60);
    assert.equal(tight.truncated, true);
    assert.ok(tight.estimatedTokens <= 65);
  });

  await test('enforces multi-tenant AccessTier projection fail-closed', async () => {
    const raw = {
      schema: 'tnf.live-resource-capsule.v1',
      generatedAt: new Date().toISOString(),
      directive: { directive: 'Product-first' },
      fleet: { mode: 'running' },
      cloud: { region: 'us-central1', services: ['tnf-review-critic', 'api-gateway'], jobs: [] },
      buses: { relay: { ok: true, agents: 10, channels: 13 }, redis: { ok: true } },
      providers: { policyVersion: '1.1.1', defaultChain: ['nvidia', 'plugsky'], plugskyCap: '100req/d' },
      channels: [
        { edgeId: 'edge:global-dev', modality: 'ws-federation', status: 'VERIFIED', tenantScope: 'GLOBAL_SYSTEM' },
        { edgeId: 'edge:tenant-ops', modality: 'webhook', status: 'VERIFIED', tenantScope: 'TENANT_ISOLATED' },
        { edgeId: 'edge:user-priv', modality: 'direct-api', status: 'VERIFIED', tenantScope: 'USER_PRIVATE' },
      ],
      drillDown: { D1: ['docs/core/FRONTLOAD_MANIFEST.md'], D2: [] },
    };

    const superView = projectCapsuleForTier(raw, 'SUPER_ADMIN_MASTER_DEV');
    assert.equal(superView.channels.length, 3);
    assert.equal(superView.cloud.services.length, 2);

    const tenantView = projectCapsuleForTier(raw, 'TENANT_ADMIN');
    assert.equal(tenantView.channels.length, 2);
    assert.equal(tenantView.cloud.services.length, 0);
    assert.equal(tenantView.buses.relay.redacted, true);

    const userView = projectCapsuleForTier(raw, 'STANDARD_USER');
    assert.equal(userView.channels.length, 1);
    assert.equal(userView.channels[0].edgeId, 'edge:user-priv');
    assert.equal(userView.providers.plugskyCap, null);
  });

  await test('publishCapsuleToCloud blocks secret leaks (Founder Firewall) and mirrors clean capsules', async () => {
    const fakeKey = ['sk-ant-', '1234567890abcdefghijklmno'].join('');
    const dirty = {
      schema: 'tnf.live-resource-capsule.v1',
      generatedAt: new Date().toISOString(),
      variant: 'v2-tiered-matrix',
      capsuleSha256: 'abc',
      estimatedTokens: 10,
      renderedMarkdown: `leaked=${fakeKey}`,
    };
    const blocked = await publishCapsuleToCloud(dirty, { token: 'dummy-token' });
    assert.equal(blocked.ok, false);
    assert.equal(blocked.blocked, 'founders_firewall_secret_detected');

    let capturedUrl = null;
    const clean = {
      ...dirty,
      renderedMarkdown: '## [D0 LIVE RESOURCE CAPSULE]\nClean telemetry only.',
    };
    const okRes = await publishCapsuleToCloud(clean, {
      token: 'dummy-token',
      endpoint: 'https://example.workers.dev',
      fetchFn: async (url) => {
        capturedUrl = url;
        return { ok: true, status: 200, text: async () => '{"ok":true}' };
      },
    });
    assert.equal(okRes.ok, true);
    assert.equal(capturedUrl, 'https://example.workers.dev/mirror/tnf-live-capsule');
    assert.equal(okRes.readUrl, 'https://example.workers.dev/context/tnf-live-capsule');
  });

  await test('context-nesting-eval records trials, selects epsilon-greedy, and emits PROMOTE/ROLLBACK LCs', async () => {
    const registry = loadRegistry();
    const tmpFile = path.join(os.tmpdir(), `tnf-nesting-trials-${Date.now()}.jsonl`);
    try {
      // Deterministic epsilon-greedy selection
      const exploit = selectVariant({ randomValue: 0.9 }, registry);
      assert.equal(exploit.mode, 'exploit-baseline');
      assert.equal(exploit.variantId, 'v2-tiered-matrix');

      const explore = selectVariant({ randomValue: 0.01 }, registry);
      assert.equal(explore.mode, 'explore-candidate');
      assert.notEqual(explore.variantId, 'v2-tiered-matrix');

      // 5 baseline trials (decent)
      for (let i = 0; i < 5; i += 1) {
        recordTrial(
          {
            variantId: 'v2-tiered-matrix',
            host: 'agy',
            injectedTokens: 500,
            firstHopHits: 3,
            firstHopAttempts: 4,
            wastedReads: 2,
            totalReads: 10,
            taskSuccess: true,
            compactionDrift: false,
          },
          tmpFile
        );
      }
      // 5 superior candidate trials (v3-intent-router -> PROMOTE)
      for (let i = 0; i < 5; i += 1) {
        recordTrial(
          {
            variantId: 'v3-intent-router',
            host: 'agy',
            injectedTokens: 350,
            firstHopHits: 4,
            firstHopAttempts: 4,
            wastedReads: 0,
            totalReads: 10,
            taskSuccess: true,
            compactionDrift: false,
          },
          tmpFile
        );
      }
      // 5 regressing candidate trials (v1-compact-bullets -> ROLLBACK)
      for (let i = 0; i < 5; i += 1) {
        recordTrial(
          {
            variantId: 'v1-compact-bullets',
            host: 'codex',
            injectedTokens: 550,
            firstHopHits: 1,
            firstHopAttempts: 4,
            wastedReads: 5,
            totalReads: 10,
            taskSuccess: false,
            compactionDrift: true,
          },
          tmpFile
        );
      }

      const trials = readTrials(tmpFile);
      assert.equal(trials.length, 15);
      const report = evaluateExperiments(trials, registry);
      const v3 = report.decisions.find((d) => d.variantId === 'v3-intent-router');
      const v1 = report.decisions.find((d) => d.variantId === 'v1-compact-bullets');
      assert.equal(v3.verdict, 'PROMOTE');
      assert.equal(v1.verdict, 'ROLLBACK');
      assert.ok(report.learningCandidates.some((lc) => lc.action === 'PROMOTE_NESTING_VARIANT'));
      assert.ok(report.learningCandidates.some((lc) => lc.action === 'ROLLBACK_NESTING_VARIANT'));
    } finally {
      fs.rmSync(tmpFile, { force: true });
    }
  });

  console.log(`\nPASS (${passed}/${passed})`);
})().catch((err) => {
  console.error(err);
  process.exit(1);
});
