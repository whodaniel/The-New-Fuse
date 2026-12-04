#!/usr/bin/env node
/**
 * scripts/protocols/session-attestation.cjs
 *
 * Cryptographic Session Attestation Chain for TNF Turn Zero V2 -> Turn End V2.
 *
 * Binds each canonical session handoff to:
 *   1. Its own canonical body digest (`body_sha256`) — detects any post-emit
 *      hand-editing or silent field forgery on read.
 *   2. The preceding handoff (`prev_handoff_id`, `prev_handoff_sha256`) —
 *      tamper-evident hash chain across sessions.
 *   3. The live Turn Zero V2 Stage A receipt (`turn_zero_receipt_sha256`,
 *      `stage_a_rail_hashes`) — binds the handoff to the exact protocol law
 *      digests observed at session entry.
 *   4. The runtime substrate seal (`substrate_seal_sha256`) — binds the
 *      handoff to the attested CLI/runtime build.
 *   5. Optional HMAC-SHA256 (`hmac_sha256`) when TNF_ATTESTATION_KEY or
 *      TWIP_SIGNING_KEY is configured, verified in constant time.
 *
 * Zero external dependencies; uses Node built-in crypto/fs/path only.
 */

'use strict';

const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');

const ATTESTATION_SPEC = 'tnf/session-attestation/0.1';
const TURN_ZERO_RECEIPT_REL = '.agent/runtime-logs/turn-zero-stage-a.latest.json';
const SUBSTRATE_SEAL_REL = 'docs/operations/tnf-substrate-seal.json';

/** Deterministic, key-sorted JSON serialization (canonical form). */
function canonicalize(value) {
  if (value === null || typeof value !== 'object') return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map(canonicalize).join(',')}]`;
  const keys = Object.keys(value).sort();
  const pairs = [];
  for (const key of keys) {
    if (value[key] === undefined) continue;
    pairs.push(`${JSON.stringify(key)}:${canonicalize(value[key])}`);
  }
  return `{${pairs.join(',')}}`;
}

function sha256Hex(input) {
  return crypto.createHash('sha256').update(input).digest('hex');
}

function sha256File(absPath) {
  try {
    if (!fs.existsSync(absPath)) return null;
    return sha256Hex(fs.readFileSync(absPath));
  } catch {
    return null;
  }
}

function stripSelfAttestationFields(handoff) {
  if (!handoff || typeof handoff !== 'object') return {};
  const clone = JSON.parse(JSON.stringify(handoff));
  delete clone.record_hash;
  if (clone.attestation && typeof clone.attestation === 'object') {
    delete clone.attestation.body_sha256;
    delete clone.attestation.hmac_sha256;
  }
  return clone;
}

function computeBodySha256(handoff) {
  return sha256Hex(canonicalize(stripSelfAttestationFields(handoff)));
}

function resolveSigningKey(explicitKey) {
  return String(
    explicitKey ||
      process.env.TNF_ATTESTATION_KEY ||
      process.env.TWIP_SIGNING_KEY ||
      ''
  ).trim();
}

function computeHmacSha256(bodySha256, key) {
  return crypto.createHmac('sha256', key).update(bodySha256).digest('hex');
}

function timingSafeHexEqual(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string') return false;
  if (!/^[0-9a-f]+$/i.test(a) || !/^[0-9a-f]+$/i.test(b)) return false;
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(Buffer.from(a.toLowerCase(), 'hex'), Buffer.from(b.toLowerCase(), 'hex'));
}

function readTurnZeroEvidence(repoRoot) {
  const receiptPath = path.join(repoRoot, TURN_ZERO_RECEIPT_REL);
  const receiptSha = sha256File(receiptPath);
  const railHashes = {};
  if (receiptSha) {
    try {
      const parsed = JSON.parse(fs.readFileSync(receiptPath, 'utf8'));
      const entries = parsed?.stageA?.entries || [];
      for (const entry of entries) {
        if (entry && typeof entry.path === 'string' && typeof entry.sha256 === 'string' && entry.sha256) {
          railHashes[entry.path] = entry.sha256;
        }
      }
    } catch {
      // keep receiptSha with empty railHashes if unparseable
    }
  }
  return {
    turn_zero_receipt_sha256: receiptSha,
    stage_a_rail_hashes: railHashes,
  };
}

/**
 * Build a complete `attestation` block for a canonical handoff.
 * Call after all other handoff fields (including `reflection`) are finalized.
 */
function buildSessionAttestation({ repoRoot, handoff, previousHandoff = null, key = '' } = {}) {
  const root = repoRoot || process.cwd();
  const tz = readTurnZeroEvidence(root);
  const substrateSealSha = sha256File(path.join(root, SUBSTRATE_SEAL_REL));

  let prevId = null;
  let prevSha = null;
  if (previousHandoff && typeof previousHandoff === 'object') {
    prevId = typeof previousHandoff.handoff_id === 'string' ? previousHandoff.handoff_id : null;
    prevSha =
      typeof previousHandoff?.attestation?.body_sha256 === 'string' &&
      /^[0-9a-f]{64}$/i.test(previousHandoff.attestation.body_sha256)
        ? previousHandoff.attestation.body_sha256
        : computeBodySha256(previousHandoff);
  }

  const attestation = {
    spec: ATTESTATION_SPEC,
    algorithm: 'sha256',
    prev_handoff_id: prevId,
    prev_handoff_sha256: prevSha,
    turn_zero_receipt_sha256: tz.turn_zero_receipt_sha256,
    stage_a_rail_hashes: tz.stage_a_rail_hashes,
    substrate_seal_sha256: substrateSealSha,
    attested_at: new Date().toISOString(),
  };

  const withAttestation = { ...handoff, attestation };
  const bodySha = computeBodySha256(withAttestation);
  attestation.body_sha256 = bodySha;

  const signingKey = resolveSigningKey(key);
  if (signingKey) {
    attestation.hmac_sha256 = computeHmacSha256(bodySha, signingKey);
  }

  return attestation;
}

/**
 * Verify a handoff's cryptographic attestation block.
 * Returns { present, ok, findings, signals, computedBodySha256 }.
 */
function verifySessionAttestation(
  handoff,
  { key = '', expectedPrevSha256 = null, repoRoot = null, verifyChain = false } = {}
) {
  const att = handoff && typeof handoff === 'object' ? handoff.attestation : null;
  if (!att) {
    return {
      present: false,
      ok: true,
      findings: [],
      signals: ['handoff has no cryptographic attestation block (pre-attestation or legacy emitter)'],
      computedBodySha256: computeBodySha256(handoff),
    };
  }

  const findings = [];
  const signals = [];
  const computed = computeBodySha256(handoff);

  if (att.spec !== ATTESTATION_SPEC) {
    findings.push({
      severity: 'error',
      pointer: 'attestation.spec',
      message: `unsupported attestation spec ${JSON.stringify(att.spec)} (expected ${ATTESTATION_SPEC})`,
    });
  }

  if (typeof att.body_sha256 !== 'string' || !/^[0-9a-f]{64}$/i.test(att.body_sha256)) {
    findings.push({
      severity: 'error',
      pointer: 'attestation.body_sha256',
      message: 'missing or malformed 64-hex SHA-256 body digest',
    });
  } else if (!timingSafeHexEqual(att.body_sha256, computed)) {
    findings.push({
      severity: 'error',
      pointer: 'attestation.body_sha256',
      message: `ATTESTATION_TAMPERED: recorded ${att.body_sha256.slice(0, 12)} != computed ${computed.slice(0, 12)} (handoff modified after canonical emission)`,
    });
  }

  const signingKey = resolveSigningKey(key);
  if (att.hmac_sha256 !== undefined && att.hmac_sha256 !== null) {
    if (!signingKey) {
      signals.push('attestation carries hmac_sha256 but no TNF_ATTESTATION_KEY/TWIP_SIGNING_KEY is set to verify it');
    } else {
      const expectedHmac = computeHmacSha256(computed, signingKey);
      if (!timingSafeHexEqual(att.hmac_sha256, expectedHmac)) {
        findings.push({
          severity: 'error',
          pointer: 'attestation.hmac_sha256',
          message: 'ATTESTATION_HMAC_INVALID: HMAC-SHA256 signature verification failed',
        });
      }
    }
  }

  if (expectedPrevSha256) {
    if (!att.prev_handoff_sha256 || !timingSafeHexEqual(att.prev_handoff_sha256, expectedPrevSha256)) {
      findings.push({
        severity: 'error',
        pointer: 'attestation.prev_handoff_sha256',
        message: `CHAIN_BROKEN: prev_handoff_sha256 ${String(att.prev_handoff_sha256 || 'null').slice(0, 12)} != expected ${expectedPrevSha256.slice(0, 12)}`,
      });
    }
  }

  if (verifyChain && repoRoot) {
    const liveSeal = sha256File(path.join(repoRoot, SUBSTRATE_SEAL_REL));
    if (att.substrate_seal_sha256 && liveSeal && !timingSafeHexEqual(att.substrate_seal_sha256, liveSeal)) {
      signals.push(
        `substrate seal changed since handoff emission (recorded ${att.substrate_seal_sha256.slice(0, 12)}, current ${liveSeal.slice(0, 12)})`
      );
    }
    const liveTz = sha256File(path.join(repoRoot, TURN_ZERO_RECEIPT_REL));
    if (att.turn_zero_receipt_sha256 && liveTz && !timingSafeHexEqual(att.turn_zero_receipt_sha256, liveTz)) {
      signals.push(
        `Turn Zero Stage A receipt updated since handoff emission (recorded ${att.turn_zero_receipt_sha256.slice(0, 12)}, current ${liveTz.slice(0, 12)})`
      );
    }
  }

  return {
    present: true,
    ok: findings.length === 0,
    findings,
    signals,
    computedBodySha256: computed,
  };
}

module.exports = {
  ATTESTATION_SPEC,
  TURN_ZERO_RECEIPT_REL,
  SUBSTRATE_SEAL_REL,
  canonicalize,
  sha256Hex,
  sha256File,
  computeBodySha256,
  computeHmacSha256,
  timingSafeHexEqual,
  buildSessionAttestation,
  verifySessionAttestation,
};
