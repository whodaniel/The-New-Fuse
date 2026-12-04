#!/usr/bin/env node
/**
 * scripts/protocols/run-protocol-conformance.cjs
 *
 * Unified, honest-failure TNF Protocol Conformance Suite.
 *
 * Runs every core TNF protocol gate (TWIP, SGP, Role/Notation coherence,
 * Command Surface, Cleanroom, Turn Zero Authority, Orchestration Governance,
 * D24 Operator Terminal Inviolability, Strict Cryptographic Session Handoff)
 * and, unless --fast is passed, every `scripts/protocols/*.test.cjs` suite.
 *
 * Emits a deterministically hashed conformance receipt so CI, agents, and
 * operators can verify the entire protocol stack in one command.
 *
 * Usage:
 *   node scripts/protocols/run-protocol-conformance.cjs [--fast] [--json]
 */

'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const { sha256Hex, canonicalize } = require('./session-attestation.cjs');

const REPO_ROOT = path.resolve(__dirname, '..', '..');

const CORE_GATES = [
  { id: 'twip-conformance', script: 'scripts/protocols/twip-conformance.cjs', args: [] },
  { id: 'verify-twip-signed-fixtures', script: 'scripts/protocols/verify-twip-signed-fixtures.cjs', args: [] },
  { id: 'validate-sgp-schemas', script: 'scripts/protocols/validate-sgp-schemas.cjs', args: [] },
  { id: 'role-coherence-gate', script: 'scripts/protocols/role-coherence-gate.cjs', args: [] },
  { id: 'notation-coherence-gate', script: 'scripts/protocols/notation-coherence-gate.cjs', args: [] },
  { id: 'command-surface-gate', script: 'scripts/protocols/command-surface-gate.cjs', args: [] },
  { id: 'validate-cleanroom-boundary', script: 'scripts/protocols/validate-cleanroom-boundary.cjs', args: [] },
  { id: 'validate-turn-zero-authority', script: 'scripts/protocols/validate-turn-zero-authority.cjs', args: [] },
  { id: 'validate-orchestration-health', script: 'scripts/protocols/validate-orchestration-health.cjs', args: [] },
  { id: 'operator-terminal-inviolability-d24', script: 'scripts/protocols/check-operator-terminal-inviolability.cjs', args: [] },
  { id: 'validate-channel-map', script: 'scripts/protocols/validate-channel-map.cjs', args: [] },
  { id: 'validate-ledger-module-registry', script: 'scripts/protocols/ledger-module-registry.cjs', args: ['validate'] },
  { id: 'session-handoff-strict', script: 'scripts/protocols/validate-session-handoff.cjs', args: ['--strict', '--verify-chain'] },
];

function discoverProtocolTests() {
  return fs
    .readdirSync(__dirname)
    .filter((f) => f.endsWith('.test.cjs'))
    .sort()
    .map((f) => ({
      id: `test:${f.replace(/\.test\.cjs$/, '')}`,
      script: path.join('scripts', 'protocols', f),
      args: [],
    }));
}

function runCheck(check) {
  const start = Date.now();
  const abs = path.join(REPO_ROOT, check.script);
  if (!fs.existsSync(abs)) {
    return {
      id: check.id,
      script: check.script,
      ok: false,
      exitCode: -1,
      durationMs: 0,
      error: 'script missing',
    };
  }
  const res = spawnSync(process.execPath, [abs, ...check.args], {
    cwd: REPO_ROOT,
    encoding: 'utf8',
    timeout: 60_000,
    env: process.env,
  });
  const ok = res.status === 0 && !res.error;
  return {
    id: check.id,
    script: check.script,
    ok,
    exitCode: res.status,
    durationMs: Date.now() - start,
    error: ok ? null : (res.error?.message || res.stderr || res.stdout || 'failed').trim().slice(0, 400),
  };
}

function main() {
  const argv = process.argv.slice(2);
  if (argv.includes('--help') || argv.includes('-h')) {
    console.log('Usage: node scripts/protocols/run-protocol-conformance.cjs [--fast] [--json]');
    process.exit(0);
  }
  const fast = argv.includes('--fast');
  const asJson = argv.includes('--json');

  const startedAt = new Date().toISOString();
  const startMs = Date.now();
  const checks = fast ? [...CORE_GATES] : [...CORE_GATES, ...discoverProtocolTests()];
  const results = checks.map(runCheck);
  const failed = results.filter((r) => !r.ok);

  const report = {
    spec: 'tnf/protocol-conformance/0.1',
    startedAt,
    durationMs: Date.now() - startMs,
    mode: fast ? 'gates-only' : 'full',
    ok: failed.length === 0,
    summary: {
      total: results.length,
      passed: results.length - failed.length,
      failed: failed.length,
    },
    results,
  };
  report.report_sha256 = sha256Hex(canonicalize(report));

  if (asJson) {
    console.log(JSON.stringify(report, null, 2));
  } else {
    console.log(`=== TNF Protocol Conformance (${report.mode}) ===`);
    for (const r of results) {
      console.log(`  ${r.ok ? 'PASS' : 'FAIL'} ${r.id} (${r.durationMs}ms)${r.error ? ` :: ${r.error}` : ''}`);
    }
    console.log(
      `\nVerdict: ${report.ok ? 'PASS' : 'FAIL'} (${report.summary.passed}/${report.summary.total}) in ${report.durationMs}ms | digest=${report.report_sha256.slice(0, 12)}`
    );
  }

  process.exit(report.ok ? 0 : 1);
}

if (require.main === module) main();

module.exports = { CORE_GATES, discoverProtocolTests, runCheck };
