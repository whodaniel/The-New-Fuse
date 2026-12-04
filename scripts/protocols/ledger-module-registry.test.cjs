#!/usr/bin/env node
/**
 * scripts/protocols/ledger-module-registry.test.cjs
 *
 * Tests for the Federated Ledger Module Registry, Master-Cycle Delta/Stall Scan,
 * and Sovereign Member-Side Signal Reader (CLNP Entry 0088).
 */

'use strict';

const assert = require('node:assert/strict');
const {
  loadRegistry,
  validateRegistry,
  projectRegistryForViewer,
  scanModules,
  buildFanOutSignal,
  verifyAndConsumeMemberSignals,
} = require('./ledger-module-registry.cjs');

let passed = 0;
function test(name, fn) {
  fn();
  passed += 1;
  console.log(`  PASS ${name}`);
}

console.log('=== TNF Federated Ledger Module Registry & Fan-Out Tests ===');

test('canonical ledger-module-registry.json passes validation and rejects tier downgrade', () => {
  const reg = loadRegistry();
  const res = validateRegistry(reg);
  assert.equal(res.ok, true, `validation errors: ${res.errors.join('; ')}`);
  assert.ok(res.moduleCount >= 2);

  // Downgrading a GLOBAL_SYSTEM module to TENANT_ADMIN must fail closed
  const bad = JSON.parse(JSON.stringify(reg));
  bad.modules[0].minAccessTier = 'TENANT_ADMIN';
  const badRes = validateRegistry(bad);
  assert.equal(badRes.ok, false);
  assert.ok(badRes.errors.some((e) => e.includes('GLOBAL_SYSTEM')));
});

test('multi-tenant projection strips GLOBAL_SYSTEM modules from lower tiers', () => {
  const reg = loadRegistry();
  const superView = projectRegistryForViewer(reg, { accessTier: 'SUPER_ADMIN_MASTER_DEV' });
  assert.equal(superView.modules.length, reg.modules.length);

  const tenantView = projectRegistryForViewer(reg, {
    accessTier: 'TENANT_ADMIN',
    tenantId: 'tenant-default',
  });
  assert.equal(tenantView.modules.length, 1);
  assert.equal(tenantView.modules[0].moduleId, 'cln-tenant-template');

  const foreignTenantView = projectRegistryForViewer(reg, {
    accessTier: 'TENANT_ADMIN',
    tenantId: 'other-tenant',
  });
  assert.equal(foreignTenantView.modules.length, 0);
});

test('master-cycle scan detects fresh deltas and SLA stalls across federated modules', () => {
  const reg = loadRegistry();
  const nowMs = Date.parse('2026-12-03T17:00:00.000Z');
  const scan = scanModules(reg, {
    nowMs,
    priorShaByModule: { 'cln-tnf-alpha-main': 'old-sha-111' },
    probeFn: (mod) => {
      if (mod.moduleId === 'cln-tnf-alpha-main') {
        return {
          reachable: true,
          sha256: 'new-sha-222',
          latestEntry: '0089',
          lastModifiedAt: '2026-12-03T16:30:00.000Z', // 30m old (< 420m SLA)
        };
      }
      return {
        reachable: true,
        sha256: 'same-sha',
        latestEntry: '0001',
        lastModifiedAt: '2026-12-03T14:00:00.000Z', // 180m old (> 60m SLA -> STALLED)
      };
    },
  });

  assert.equal(scan.deltasDetected, 1);
  assert.deepEqual(scan.stalledModules, ['cln-tnf-sharedstate-capsule']);
});

test('fan-out signal enforces allowlist, Founder Firewall, digest integrity, idempotency, and local sovereignty', () => {
  const reg = loadRegistry();
  const alpha = reg.modules.find((m) => m.moduleId === 'cln-tnf-alpha-main');
  const tenantMod = { ...reg.modules.find((m) => m.moduleId === 'cln-tenant-template'), status: 'ACTIVE' };

  // Unauthorized signaler fails closed
  assert.throws(
    () => buildFanOutSignal({ module: alpha, senderId: 'rogue-agent', macroRoutine: 'supercycle' }),
    /Unauthorized signaler/
  );

  // Founder's Firewall blocks secret in reason
  const fakeTok = ['ghp_', '1234567890abcdef1234567890abcdef12'].join('');
  assert.throws(
    () =>
      buildFanOutSignal({
        module: alpha,
        senderId: 'tnf-master-clock',
        macroRoutine: 'supercycle',
        reason: `token=${fakeTok}`,
      }),
    /Founder's Firewall/
  );

  // Valid signal accepted by sovereign member reader; tampered & duplicate rejected
  const validSig = buildFanOutSignal({
    module: alpha,
    senderId: 'tnf-master-clock',
    targetMembers: ['agy', 'tnf-muse'],
    macroRoutine: 'tnf-supercycle-orient',
    reason: 'New peer ledger delta detected',
    correlationId: 'corr-001',
  });
  const tamperedSig = { ...validSig, correlationId: 'corr-002', reason: 'mutated' };
  const duplicateSig = { ...validSig };

  const consumed = verifyAndConsumeMemberSignals({
    module: alpha,
    memberId: 'agy',
    signals: [validSig, tamperedSig, duplicateSig],
    seenCorrelationIds: new Set(),
  });
  // First valid accepted; tampered rejected; intra-batch duplicate also rejected
  assert.equal(consumed.acceptedToFire.length, 1);
  assert.equal(consumed.rejected.length, 2);
  assert.equal(consumed.rejected[0].reason, 'digest_tampered');
  assert.equal(consumed.rejected[1].reason, 'duplicate_correlation_id');

  const deduped = verifyAndConsumeMemberSignals({
    module: alpha,
    memberId: 'agy',
    signals: [validSig],
    seenCorrelationIds: new Set(['corr-001']),
  });
  assert.equal(deduped.acceptedToFire.length, 0);
  assert.equal(deduped.rejected[0].reason, 'duplicate_correlation_id');

  // QUEUE_FOR_APPROVAL module never auto-fires even for valid signals
  const tenantSig = buildFanOutSignal({
    module: tenantMod,
    senderId: 'tnf-master-clock',
    macroRoutine: 'tenant-daily-sync',
  });
  const tenantConsumed = verifyAndConsumeMemberSignals({
    module: tenantMod,
    memberId: 'tenant-orchestrator',
    signals: [tenantSig],
  });
  assert.equal(tenantConsumed.acceptedToFire.length, 0);
  assert.equal(tenantConsumed.queuedForApproval.length, 1);
});

console.log(`\nPASS (${passed}/${passed})`);
