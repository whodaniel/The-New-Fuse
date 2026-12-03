#!/usr/bin/env node
/**
 * Tests for Cryptographic Session Attestation Chain (session-attestation.cjs +
 * validate-session-handoff.cjs) and Supercycle Fleet-Mode/Resource Admission.
 */

'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const {
  ATTESTATION_SPEC,
  buildSessionAttestation,
  verifySessionAttestation,
  computeBodySha256,
} = require('./session-attestation.cjs');
const { validateHandoff } = require('./validate-session-handoff.cjs');
const { checkAdmission } = require('../orchestrator/supercycle-flywheel.cjs');

function sampleHandoff(overrides = {}) {
  return {
    spec: 'tnf/session-handoff/0.3',
    handoff_id: '7d2d9c9e-5d47-4d7e-a4a1-2e66b1234567',
    created_at: '2026-11-20T18:10:12.345Z',
    repository: 'whodaniel/tnf-monorepo',
    repository_context: {
      canonical_source: 'whodaniel/tnf-monorepo',
      actual: 'whodaniel/tnf-monorepo',
      origin: 'https://github.com/whodaniel/tnf-monorepo.git',
      dirty: false,
      operation_in_progress: null,
      publication_targets: ['whodaniel/The-New-Fuse', 'whodaniel/fuse-control-plane'],
    },
    branch: 'main',
    head_sha: '7fc5b4f54160e37da8329fd925b206340e759216',
    protocol_ack: 'TNF_PROTOCOL_ACK',
    sensitive_scope: 'public',
    classification: {
      work_domain: 'core',
      artifact_destination: 'oss_runtime',
      data_residency: 'product_state',
      sensitivity: 'public',
    },
    capabilities: { required: ['protocol'], staffed_by: ['antigravity'] },
    publication: { public_runtime_affected: false, control_plane_affected: false, satellites: [] },
    freshness_receipts: [],
    work_summary: ['Implemented cryptographic session attestation chain'],
    changed_paths: ['scripts/protocols/session-attestation.cjs'],
    verification: {
      privacy_guard: 'pass',
      secret_sweep: 'pass',
      docs_pii_guard: 'pass',
      supabase_rls_audit: 'na',
      notes: 'All protocol tests green.',
    },
    continuation: {
      owner: 'operator',
      targets: ['operator'],
      priority: 'medium',
      resume_checklist: ['Verify conformance gate'],
    },
    next_actions: ['Proceed with next protocol milestone'],
    ...overrides,
  };
}

test('buildSessionAttestation binds body digest, prior handoff chain, Turn Zero receipt, and substrate seal', () => {
  const repoRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'tnf-attest-'));
  try {
    const tzPath = path.join(repoRoot, '.agent/runtime-logs/turn-zero-stage-a.latest.json');
    fs.mkdirSync(path.dirname(tzPath), { recursive: true });
    fs.writeFileSync(
      tzPath,
      JSON.stringify({
        stageA: {
          entries: [
            { path: 'docs/protocols/TURN_ZERO_MANDATE.md', sha256: 'a'.repeat(64) },
          ],
        },
      })
    );
    const sealPath = path.join(repoRoot, 'docs/operations/tnf-substrate-seal.json');
    fs.mkdirSync(path.dirname(sealPath), { recursive: true });
    fs.writeFileSync(sealPath, JSON.stringify({ schema: 'tnf/substrate-seal/0.1' }));

    const prev = sampleHandoff({ handoff_id: '11111111-2222-4333-8444-555555555555' });
    const prevSha = computeBodySha256(prev);

    const current = sampleHandoff();
    current.attestation = buildSessionAttestation({
      repoRoot,
      handoff: current,
      previousHandoff: prev,
      key: 'test-hmac-secret',
    });

    assert.equal(current.attestation.spec, ATTESTATION_SPEC);
    assert.equal(current.attestation.prev_handoff_id, prev.handoff_id);
    assert.equal(current.attestation.prev_handoff_sha256, prevSha);
    assert.match(current.attestation.turn_zero_receipt_sha256, /^[0-9a-f]{64}$/);
    assert.match(current.attestation.substrate_seal_sha256, /^[0-9a-f]{64}$/);
    assert.equal(current.attestation.stage_a_rail_hashes['docs/protocols/TURN_ZERO_MANDATE.md'], 'a'.repeat(64));
    assert.match(current.attestation.body_sha256, /^[0-9a-f]{64}$/);
    assert.match(current.attestation.hmac_sha256, /^[0-9a-f]{64}$/);

    const verified = verifySessionAttestation(current, {
      key: 'test-hmac-secret',
      expectedPrevSha256: prevSha,
      repoRoot,
      verifyChain: true,
    });
    assert.equal(verified.ok, true);
    assert.deepEqual(verified.findings, []);

    // Schema + validate-on-read end-to-end check
    const handoffFile = path.join(repoRoot, 'SESSION_HANDOFF_LATEST.json');
    fs.writeFileSync(handoffFile, JSON.stringify(current, null, 2));
    const readCheck = validateHandoff({ handoffPath: handoffFile, explicitPath: true, key: 'test-hmac-secret' });
    assert.equal(readCheck.ok, true, `unexpected findings: ${JSON.stringify(readCheck.findings)}`);
    assert.equal(readCheck.attestation.ok, true);
  } finally {
    fs.rmSync(repoRoot, { recursive: true, force: true });
  }
});

test('validateHandoff detects post-emit tampering and broken HMAC/chain immediately', () => {
  const repoRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'tnf-attest-tamper-'));
  try {
    const h = sampleHandoff();
    h.attestation = buildSessionAttestation({ repoRoot, handoff: h, key: 'secret-1' });

    // Tamper with a single field after emission
    const tampered = JSON.parse(JSON.stringify(h));
    tampered.verification.supabase_rls_audit = 'pass';
    const handoffFile = path.join(repoRoot, 'tampered.json');
    fs.writeFileSync(handoffFile, JSON.stringify(tampered, null, 2));

    const res = validateHandoff({ handoffPath: handoffFile, explicitPath: true, key: 'secret-1' });
    assert.equal(res.ok, false);
    assert.ok(res.findings.some((f) => /ATTESTATION_TAMPERED/.test(f.message)));

    // Wrong HMAC key must fail constant-time check
    const badHmac = verifySessionAttestation(h, { key: 'wrong-key' });
    assert.equal(badHmac.ok, false);
    assert.ok(badHmac.findings.some((f) => /ATTESTATION_HMAC_INVALID/.test(f.message)));

    // Broken ancestor hash must fail chain check
    const badChain = verifySessionAttestation(h, { key: 'secret-1', expectedPrevSha256: 'f'.repeat(64) });
    assert.equal(badChain.ok, false);
    assert.ok(badChain.findings.some((f) => /CHAIN_BROKEN/.test(f.message)));
  } finally {
    fs.rmSync(repoRoot, { recursive: true, force: true });
  }
});

test('legacy 0.3 handoffs without attestation remain schema-valid with advisory signal', () => {
  const legacy = sampleHandoff();
  const res = verifySessionAttestation(legacy);
  assert.equal(res.present, false);
  assert.equal(res.ok, true);
  assert.equal(res.findings.length, 0);
  assert.ok(res.signals.length >= 1);
});

test('supercycle-flywheel checkAdmission defers cleanly on fleet pause or host overload', () => {
  const paused = checkAdmission({
    fleet: { readFleetMode: () => ({ mode: 'paused', reason: 'watchdog load spike', updatedBy: 'resource-watchdog' }) },
    guard: { systemSnapshot: () => ({ load1: 1, memPressurePercent: 20 }), isOverloaded: () => ({ overloaded: false, thresholds: { loadThreshold: 16, memPressureThreshold: 85 } }) },
  });
  assert.equal(paused.admit, false);
  assert.equal(paused.status, 'deferred_fleet_paused');

  const overloaded = checkAdmission({
    fleet: { readFleetMode: () => ({ mode: 'running', reason: '' }) },
    guard: {
      systemSnapshot: () => ({ load1: 42.5, memPressurePercent: 70 }),
      isOverloaded: () => ({ overloaded: true, thresholds: { loadThreshold: 16, memPressureThreshold: 85 } }),
    },
  });
  assert.equal(overloaded.admit, false);
  assert.equal(overloaded.status, 'deferred_host_overloaded');

  const healthy = checkAdmission({
    fleet: { readFleetMode: () => ({ mode: 'running', reason: '' }) },
    guard: {
      systemSnapshot: () => ({ load1: 2.1, memPressurePercent: 45 }),
      isOverloaded: () => ({ overloaded: false, thresholds: { loadThreshold: 16, memPressureThreshold: 85 } }),
    },
  });
  assert.equal(healthy.admit, true);
  assert.equal(healthy.status, 'admitted');
});
