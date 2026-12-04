#!/usr/bin/env node
/**
 * scripts/protocols/ledger-module-registry.cjs
 *
 * Implements the Federated Ledger Module Registry, Master-Cycle Fresh-Read
 * Delta/Stall Scanner, and Sovereign Member-Side Signal Reader (CLNP Entry 0088).
 *
 * Sovereignty Principle:
 *   The Master Cycle NEVER executes a member's local process remotely. It writes
 *   a signed, Founder's-Firewall-clean Signal Envelope (`tnf.ledger-signal.v1`)
 *   into the member's own ledger module; the member's local cycle independently
 *   verifies sender allowlist, SHA-256 integrity, idempotency, and local policy
 *   before firing its own scheduled routine and ledgering both ends.
 *
 * Usage:
 *   node scripts/protocols/ledger-module-registry.cjs validate [--registry <path>] [--json]
 *   node scripts/protocols/ledger-module-registry.cjs scan [--registry <path>] [--tier SUPER_ADMIN_MASTER_DEV] [--json]
 *   node scripts/protocols/ledger-module-registry.cjs signal --module <id> --sender <id> --routine <name> [--reason "..."] [--json]
 *   node scripts/protocols/ledger-module-registry.cjs --help
 */

'use strict';

const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.resolve(__dirname, '..', '..');
const DEFAULT_REGISTRY_PATH = path.join(ROOT, 'data', 'harness', 'ledger-module-registry.json');
const { scanFoundersFirewall, parseLatestEntryNumber } = require('./clnp-sync.cjs');

const VALID_TIERS = new Set(['SUPER_ADMIN_MASTER_DEV', 'TENANT_ADMIN', 'STANDARD_USER']);
const VALID_SCOPES = new Set(['GLOBAL_SYSTEM', 'TENANT_ISOLATED', 'USER_PRIVATE']);
const VALID_KINDS = new Set(['gdrive-rclone', 'local-fs', 'cloudflare-sharedstate', 'github-repo']);
const VALID_STATUSES = new Set(['ACTIVE', 'DEGRADED', 'DORMANT', 'QUARANTINED']);
const VALID_AUTH_MODELS = new Set(['OPERATOR_GOVERNED', 'ALLOWLIST_ONLY', 'SELF_SOVEREIGN_VERIFY']);
const VALID_EXEC_MODES = new Set(['VERIFY_THEN_FIRE_LOCAL', 'QUEUE_FOR_APPROVAL']);

function sha256Hex(text) {
  return crypto.createHash('sha256').update(String(text || ''), 'utf8').digest('hex');
}

function loadRegistry(registryPath = DEFAULT_REGISTRY_PATH) {
  return JSON.parse(fs.readFileSync(registryPath, 'utf8'));
}

/**
 * Validate Ledger Module Registry structure and fail-closed AccessTier <-> tenantScope coherence.
 */
function validateRegistry(registry) {
  const errors = [];
  if (!registry || typeof registry !== 'object') {
    return { ok: false, errors: ['Registry must be a JSON object'] };
  }
  if (registry.schemaVersion !== 'tnf.ledger-module-registry.v1') {
    errors.push(`Invalid schemaVersion: ${registry.schemaVersion}`);
  }
  if (!Array.isArray(registry.modules) || registry.modules.length === 0) {
    errors.push('modules must be a non-empty array');
    return { ok: false, errors };
  }

  const seenIds = new Set();
  const seenFedIds = new Set();

  for (const mod of registry.modules) {
    const label = mod?.moduleId || '<unnamed>';
    if (!mod.moduleId || !/^[a-z0-9._-]+$/.test(mod.moduleId)) {
      errors.push(`Invalid moduleId: ${label}`);
    } else if (seenIds.has(mod.moduleId)) {
      errors.push(`Duplicate moduleId: ${mod.moduleId}`);
    } else {
      seenIds.add(mod.moduleId);
    }

    if (!mod.federatedId || String(mod.federatedId).length < 6) {
      errors.push(`${label}: missing or short federatedId`);
    } else if (seenFedIds.has(mod.federatedId)) {
      errors.push(`Duplicate federatedId: ${mod.federatedId}`);
    } else {
      seenFedIds.add(mod.federatedId);
    }

    if (!mod.locator || !VALID_KINDS.has(mod.locator.kind) || !mod.locator.uri || !mod.locator.ledgerFile) {
      errors.push(`${label}: invalid locator`);
    }
    if (!VALID_TIERS.has(mod.minAccessTier)) {
      errors.push(`${label}: invalid minAccessTier=${mod.minAccessTier}`);
    }
    if (!VALID_SCOPES.has(mod.tenantScope)) {
      errors.push(`${label}: invalid tenantScope=${mod.tenantScope}`);
    }
    // Fail-closed tier-to-scope coherence (mirrors user-channel-map.ts)
    if (mod.tenantScope === 'GLOBAL_SYSTEM' && mod.minAccessTier !== 'SUPER_ADMIN_MASTER_DEV') {
      errors.push(`${label}: GLOBAL_SYSTEM module must require SUPER_ADMIN_MASTER_DEV`);
    }
    if (mod.tenantScope === 'TENANT_ISOLATED' && mod.minAccessTier === 'STANDARD_USER') {
      errors.push(`${label}: TENANT_ISOLATED module cannot allow STANDARD_USER`);
    }

    if (!VALID_STATUSES.has(mod.status)) {
      errors.push(`${label}: invalid status=${mod.status}`);
    }
    if (!Number.isInteger(mod.freshnessSlaMinutes) || mod.freshnessSlaMinutes < 5) {
      errors.push(`${label}: freshnessSlaMinutes must be integer >= 5`);
    }
    if (
      !mod.signalPolicy ||
      !VALID_AUTH_MODELS.has(mod.signalPolicy.authorizationModel) ||
      !VALID_EXEC_MODES.has(mod.signalPolicy.localExecutionMode) ||
      !Array.isArray(mod.signalPolicy.allowedSignalers)
    ) {
      errors.push(`${label}: invalid signalPolicy`);
    }
  }

  return { ok: errors.length === 0, errors, moduleCount: registry.modules.length };
}

/**
 * Project registry modules for a viewer using fail-closed RBAC/ABAC rules.
 */
function projectRegistryForViewer(registry, viewer = {}) {
  const tier = viewer.accessTier || 'STANDARD_USER';
  const tenantId = viewer.tenantId || '';
  const ownerId = viewer.ownerId || '';

  const modules = (registry.modules || []).filter((mod) => {
    if (tier === 'SUPER_ADMIN_MASTER_DEV') return true;
    if (tier === 'TENANT_ADMIN') {
      return (
        mod.tenantId === tenantId &&
        (mod.tenantScope === 'TENANT_ISOLATED' || mod.tenantScope === 'USER_PRIVATE')
      );
    }
    if (tier === 'STANDARD_USER') {
      return (
        mod.tenantId === tenantId &&
        mod.ownerId === ownerId &&
        mod.tenantScope === 'USER_PRIVATE'
      );
    }
    return false;
  });

  return { ...registry, modules };
}

/**
 * Default local-fs module probe (cloud/rclone probes can be injected via `probeFn`).
 */
function defaultProbeModule(mod, repoRoot = ROOT) {
  if (mod.locator.kind === 'local-fs') {
    const absDir = path.isAbsolute(mod.locator.uri)
      ? mod.locator.uri
      : path.join(repoRoot, mod.locator.uri);
    const ledgerPath = path.join(absDir, mod.locator.ledgerFile);
    if (!fs.existsSync(ledgerPath)) {
      return { reachable: false, reason: 'ledger_file_absent' };
    }
    const stat = fs.statSync(ledgerPath);
    const content = fs.readFileSync(ledgerPath, 'utf8');
    return {
      reachable: true,
      sha256: sha256Hex(content),
      latestEntry: String(parseLatestEntryNumber(content)).padStart(4, '0'),
      lastModifiedAt: stat.mtime.toISOString(),
    };
  }
  return {
    reachable: false,
    reason: `remote_probe_deferred:${mod.locator.kind}`,
  };
}

/**
 * Master-Cycle Fresh-Read Scan across all registered modules.
 * Computes delta (vs priorShaByModule) and stall status (vs freshnessSlaMinutes).
 */
function scanModules(registry, opts = {}) {
  const nowMs = typeof opts.nowMs === 'number' ? opts.nowMs : Date.now();
  const priorShaByModule = opts.priorShaByModule || {};
  const probeFn = opts.probeFn || defaultProbeModule;

  const projected = opts.viewer ? projectRegistryForViewer(registry, opts.viewer) : registry;
  const results = [];

  for (const mod of projected.modules) {
    if (mod.status === 'DORMANT' || mod.status === 'QUARANTINED') {
      results.push({
        moduleId: mod.moduleId,
        federatedId: mod.federatedId,
        status: mod.status,
        skipped: true,
        delta: false,
        stalled: false,
      });
      continue;
    }

    const obs = probeFn(mod, opts.repoRoot || ROOT) || { reachable: false, reason: 'no_probe_result' };
    const priorSha = priorShaByModule[mod.moduleId] || null;
    const delta = Boolean(obs.reachable && obs.sha256 && priorSha && obs.sha256 !== priorSha);
    let ageMinutes = null;
    let stalled = false;
    if (obs.reachable && obs.lastModifiedAt) {
      const mtimeMs = Date.parse(obs.lastModifiedAt);
      if (Number.isFinite(mtimeMs)) {
        ageMinutes = Number(((nowMs - mtimeMs) / 60000).toFixed(1));
        stalled = ageMinutes > mod.freshnessSlaMinutes;
      }
    }

    results.push({
      moduleId: mod.moduleId,
      federatedId: mod.federatedId,
      status: mod.status,
      reachable: Boolean(obs.reachable),
      reason: obs.reason || null,
      sha256: obs.sha256 || null,
      latestEntry: obs.latestEntry || null,
      lastModifiedAt: obs.lastModifiedAt || null,
      ageMinutes,
      freshnessSlaMinutes: mod.freshnessSlaMinutes,
      delta,
      stalled,
      members: mod.members,
    });
  }

  return {
    scannedAt: new Date(nowMs).toISOString(),
    totalModules: results.length,
    activeScanned: results.filter((r) => !r.skipped).length,
    deltasDetected: results.filter((r) => r.delta).length,
    stalledModules: results.filter((r) => r.stalled).map((r) => r.moduleId),
    results,
  };
}

function canonicalSignalPayload(signal) {
  return JSON.stringify({
    schema: signal.schema,
    moduleId: signal.moduleId,
    federatedId: signal.federatedId,
    correlationId: signal.correlationId,
    senderId: signal.senderId,
    targetMembers: signal.targetMembers,
    macroRoutine: signal.macroRoutine,
    reason: signal.reason,
    issuedAt: signal.issuedAt,
  });
}

/**
 * Build a verifiable, Founder's-Firewall-clean Fan-Out Signal Envelope (`tnf.ledger-signal.v1`).
 * Fail-closed if sender is not allowlisted by the target module's signalPolicy or module is QUARANTINED/DORMANT.
 */
function buildFanOutSignal({ module: mod, senderId, targetMembers, macroRoutine, reason = '', correlationId, issuedAt }) {
  if (!mod) throw new Error('target module is required');
  if (mod.status === 'QUARANTINED' || mod.status === 'DORMANT') {
    throw new Error(`Cannot signal ${mod.status} module: ${mod.moduleId}`);
  }
  if (!senderId || !mod.signalPolicy.allowedSignalers.includes(senderId)) {
    throw new Error(`Unauthorized signaler "${senderId}" for module ${mod.moduleId}`);
  }
  if (!macroRoutine || !String(macroRoutine).trim()) {
    throw new Error('macroRoutine is required');
  }

  const firewall = scanFoundersFirewall(`${senderId}\n${macroRoutine}\n${reason}`);
  if (!firewall.ok) {
    throw new Error(`Founder's Firewall blocked fan-out signal: ${firewall.hits.join(', ')}`);
  }

  const members = Array.isArray(targetMembers) && targetMembers.length > 0 ? targetMembers : mod.members;
  const signal = {
    schema: 'tnf.ledger-signal.v1',
    moduleId: mod.moduleId,
    federatedId: mod.federatedId,
    correlationId: correlationId || `sig_${Date.now()}_${crypto.randomBytes(4).toString('hex')}`,
    senderId,
    targetMembers: members,
    macroRoutine: String(macroRoutine).trim(),
    reason: String(reason || '').trim(),
    issuedAt: issuedAt || new Date().toISOString(),
  };
  signal.digestSha256 = sha256Hex(canonicalSignalPayload(signal));
  return signal;
}

/**
 * Sovereign Member-Side Signal Reader.
 * Verifies every incoming signal before allowing the member's local cycle to fire.
 */
function verifyAndConsumeMemberSignals({ module: mod, memberId, signals = [], seenCorrelationIds = new Set() }) {
  const acceptedToFire = [];
  const queuedForApproval = [];
  const rejected = [];
  const seen = new Set(seenCorrelationIds);

  for (const sig of signals) {
    if (!sig || sig.schema !== 'tnf.ledger-signal.v1') {
      rejected.push({ correlationId: sig?.correlationId || null, reason: 'invalid_schema' });
      continue;
    }
    if (sig.moduleId !== mod.moduleId || sig.federatedId !== mod.federatedId) {
      rejected.push({ correlationId: sig.correlationId, reason: 'module_mismatch' });
      continue;
    }
    if (seen.has(sig.correlationId)) {
      rejected.push({ correlationId: sig.correlationId, reason: 'duplicate_correlation_id' });
      continue;
    }
    if (!mod.signalPolicy.allowedSignalers.includes(sig.senderId)) {
      rejected.push({ correlationId: sig.correlationId, reason: `unauthorized_signaler:${sig.senderId}` });
      continue;
    }
    const expectedDigest = sha256Hex(canonicalSignalPayload(sig));
    if (sig.digestSha256 !== expectedDigest) {
      rejected.push({ correlationId: sig.correlationId, reason: 'digest_tampered' });
      continue;
    }
    if (memberId && Array.isArray(sig.targetMembers) && !sig.targetMembers.includes(memberId)) {
      continue; // Not addressed to this member
    }
    const fw = scanFoundersFirewall(`${sig.macroRoutine}\n${sig.reason}`);
    if (!fw.ok) {
      rejected.push({ correlationId: sig.correlationId, reason: `founders_firewall:${fw.hits.join(',')}` });
      continue;
    }

    seen.add(sig.correlationId);
    if (mod.signalPolicy.localExecutionMode === 'VERIFY_THEN_FIRE_LOCAL') {
      acceptedToFire.push(sig);
    } else {
      queuedForApproval.push(sig);
    }
  }

  return {
    moduleId: mod.moduleId,
    memberId: memberId || null,
    localExecutionMode: mod.signalPolicy.localExecutionMode,
    acceptedToFire,
    queuedForApproval,
    rejected,
  };
}

function main(argv = process.argv.slice(2)) {
  if (argv.includes('--help') || argv.includes('-h')) {
    console.log(
      [
        'Usage: node scripts/protocols/ledger-module-registry.cjs <validate|scan|signal> [options]',
        '  validate [--registry <path>] [--json]',
        '  scan     [--registry <path>] [--tier SUPER_ADMIN_MASTER_DEV] [--json]',
        '  signal   --module <id> --sender <id> --routine <name> [--reason "..."] [--json]',
      ].join('\n')
    );
    process.exit(0);
  }

  const cmd = argv[0] || 'validate';
  const getArg = (flag, fallback = null) => {
    const idx = argv.indexOf(flag);
    return idx >= 0 && argv[idx + 1] ? argv[idx + 1] : fallback;
  };
  const registryPath = getArg('--registry', DEFAULT_REGISTRY_PATH);
  const registry = loadRegistry(registryPath);

  if (cmd === 'validate') {
    const res = validateRegistry(registry);
    console.log(JSON.stringify(res, null, 2));
    process.exit(res.ok ? 0 : 1);
  }

  if (cmd === 'scan') {
    const tier = getArg('--tier', 'SUPER_ADMIN_MASTER_DEV');
    const report = scanModules(registry, { viewer: { accessTier: tier } });
    console.log(JSON.stringify(report, null, 2));
    return;
  }

  if (cmd === 'signal') {
    const modId = getArg('--module');
    const mod = (registry.modules || []).find((m) => m.moduleId === modId);
    if (!mod) throw new Error(`Unknown module: ${modId}`);
    const sig = buildFanOutSignal({
      module: mod,
      senderId: getArg('--sender', 'tnf-master-clock'),
      macroRoutine: getArg('--routine', ''),
      reason: getArg('--reason', ''),
    });
    console.log(JSON.stringify(sig, null, 2));
    return;
  }

  throw new Error(`Unknown command: ${cmd}`);
}

if (require.main === module) {
  try {
    main();
  } catch (err) {
    console.error(`ledger-module-registry: ${err.message}`);
    process.exit(1);
  }
}

module.exports = {
  DEFAULT_REGISTRY_PATH,
  loadRegistry,
  validateRegistry,
  projectRegistryForViewer,
  scanModules,
  buildFanOutSignal,
  verifyAndConsumeMemberSignals,
};
