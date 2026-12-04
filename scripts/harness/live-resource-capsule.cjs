#!/usr/bin/env node
/**
 * scripts/harness/live-resource-capsule.cjs
 *
 * Proactive Depth-0 Live Resource Capsule emitter, multi-variant graduated
 * renderer, and cloud mirror publisher (`tnf-sharedstate` `/mirror/tnf-live-capsule`).
 *
 * Ensures every harnessed TNF agent (local CLI/TUI and cloud peers like TNF Muse,
 * Gemini Cloud, and Cloud Run Jobs) starts with a strictly token-budgeted
 * (~400-700 tokens) live edge map + 1-hop Depth-1/2 drill-down pointers, filtered
 * fail-closed by `AccessTier` (`SUPER_ADMIN_MASTER_DEV` | `TENANT_ADMIN` | `STANDARD_USER`).
 *
 * Usage:
 *   node scripts/harness/live-resource-capsule.cjs [--refresh] [--probe-cloud] [--variant v2-tiered-matrix] [--tier SUPER_ADMIN_MASTER_DEV] [--publish-cloud] [--json]
 *   node scripts/harness/live-resource-capsule.cjs --help
 */

'use strict';

const crypto = require('node:crypto');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { execFileSync } = require('node:child_process');

const ROOT = path.resolve(__dirname, '..', '..');
const STATE_DIR = path.join(ROOT, '.agent', 'runtime-state');
const CAPSULE_JSON_PATH = path.join(STATE_DIR, 'live-resource-capsule.latest.json');
const CAPSULE_MD_PATH = path.join(STATE_DIR, 'live-resource-capsule.latest.md');
const DEFAULT_TTL_MS = 15 * 60 * 1000;
const DEFAULT_MAX_TOKENS = 700;
const SHAREDSTATE_ENDPOINT =
  process.env.TNF_GATE_POLICY_ENDPOINT || 'https://tnf-sharedstate.bizsynth.workers.dev';

const { SECRET_PATTERNS } = require(path.join(ROOT, 'scripts', 'security', 'secret-patterns.cjs'));
const { resolveGateToken } = require(path.join(ROOT, 'scripts', 'lib', 'tnf-gate-token.cjs'));

const VALID_TIERS = new Set(['SUPER_ADMIN_MASTER_DEV', 'TENANT_ADMIN', 'STANDARD_USER']);
const VALID_VARIANTS = new Set(['v1-compact-bullets', 'v2-tiered-matrix', 'v3-intent-router']);

function readJsonSafe(absPath, fallback = null) {
  try {
    return JSON.parse(fs.readFileSync(absPath, 'utf8'));
  } catch {
    return fallback;
  }
}

function estimateTokens(text) {
  return Math.ceil(String(text || '').length / 4);
}

function sha256(text) {
  return crypto.createHash('sha256').update(String(text || ''), 'utf8').digest('hex');
}

function scanSecrets(text) {
  const findings = [];
  for (const p of SECRET_PATTERNS) {
    if (p.re.test(String(text || ''))) {
      findings.push(p.class || 'secret_match');
    }
  }
  return findings;
}

function probeLocalRelay() {
  try {
    const raw = execFileSync('curl', ['-sS', '-m', '1', 'http://127.0.0.1:3007/health'], {
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
      timeout: 2000,
    });
    const parsed = JSON.parse(raw);
    return {
      ok: parsed.status === 'ok',
      endpoint: 'ws://127.0.0.1:3007/ws',
      agents: parsed.agents ?? null,
      channels: parsed.channels ?? null,
    };
  } catch {
    return { ok: false, endpoint: 'ws://127.0.0.1:3007/ws', agents: 0, channels: 0 };
  }
}

function probeRedis() {
  try {
    const out = execFileSync('redis-cli', ['ping'], {
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
      timeout: 1500,
    }).trim();
    return { ok: out === 'PONG', endpoint: 'redis://127.0.0.1:6379' };
  } catch {
    return { ok: false, endpoint: 'redis://127.0.0.1:6379' };
  }
}

function probeCloudRun(enabled = false, priorCloud = null) {
  if (!enabled && priorCloud && Array.isArray(priorCloud.services) && priorCloud.services.length > 0) {
    return { ...priorCloud, source: 'cached' };
  }
  if (!enabled) {
    return {
      region: 'us-central1',
      services: [],
      jobs: [],
      source: 'deferred (run with --probe-cloud)',
    };
  }
  try {
    const svcOut = execFileSync(
      'gcloud',
      ['run', 'services', 'list', '--region=us-central1', '--format=value(SERVICE)'],
      { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], timeout: 12000 }
    );
    const services = svcOut
      .split('\n')
      .map((s) => s.trim())
      .filter(Boolean)
      .sort();
    let jobs = [];
    try {
      const jobOut = execFileSync(
        'gcloud',
        ['run', 'jobs', 'list', '--region=us-central1', '--format=value(metadata.name)'],
        { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], timeout: 12000 }
      );
      jobs = jobOut
        .split('\n')
        .map((s) => s.trim())
        .filter(Boolean)
        .sort();
    } catch {
      jobs = [];
    }
    return {
      region: 'us-central1',
      services,
      jobs,
      probedAt: new Date().toISOString(),
      source: 'live-gcloud',
    };
  } catch {
    return (
      priorCloud || {
        region: 'us-central1',
        services: [],
        jobs: [],
        source: 'gcloud-unavailable',
      }
    );
  }
}

function readFleetMode() {
  const p = path.join(os.homedir(), '.tnf', 'fleet', 'mode.json');
  const data = readJsonSafe(p, null);
  return data ? { mode: data.mode || 'running', reason: data.reason || null, updatedAt: data.updatedAt || null } : { mode: 'running', reason: null, updatedAt: null };
}

function readProviderSummary() {
  const policy = readJsonSafe(path.join(ROOT, 'data', 'harness', 'provider-failover-policy.json'), {});
  const catalog = readJsonSafe(path.join(ROOT, 'data', 'providers', 'catalog.json'), {});
  const providers = Array.isArray(catalog?.providers) ? catalog.providers : [];
  const plugsky = providers.find((p) => p.id === 'plugsky');
  const freeTier = plugsky?.supplierProfile?.freeTier || null;
  return {
    policyVersion: policy.version || 'unknown',
    defaultChain: (policy.defaultChain || []).slice(0, 6),
    system1Chain: policy.roleTiers?.system1_classifier?.prefer || [],
    plugskyCap: freeTier
      ? `${freeTier.requestsPerDay}req/d,${freeTier.tokensPerDay}tok/d,${freeTier.concurrency}conc,${freeTier.rpm}rpm`
      : null,
  };
}

function readVerifiedChannels(tier) {
  const map = readJsonSafe(path.join(ROOT, 'data', 'harness', 'channel-map.super-admin.json'), null);
  if (!map || !Array.isArray(map.edges)) return [];
  return map.edges
    .filter((edge) => {
      if (tier === 'SUPER_ADMIN_MASTER_DEV') return true;
      if (tier === 'TENANT_ADMIN') {
        return edge.tenantScope === 'TENANT_ISOLATED' || edge.tenantScope === 'USER_PRIVATE';
      }
      return edge.tenantScope === 'USER_PRIVATE';
    })
    .map((e) => ({
      edgeId: e.edgeId,
      modality: e.modality,
      status: e.status,
      governancePolicy: e.governancePolicy,
      tenantScope: e.tenantScope,
    }));
}

function readDirectiveSummary() {
  const handoff = readJsonSafe(
    path.join(ROOT, 'docs', 'protocols', 'reports', 'SESSION_HANDOFF_LATEST.json'),
    null
  );
  return {
    handoffId: handoff?.handoff_id || handoff?.id || null,
    generatedAt: handoff?.generated_at || handoff?.timestamp || null,
    directive: 'Product-first (docs/REORIENTATION_2026-09-09.md)',
  };
}

/**
 * Filter full capsule data fail-closed according to AccessTier.
 */
function projectCapsuleForTier(rawCapsule, tier = 'SUPER_ADMIN_MASTER_DEV') {
  if (!VALID_TIERS.has(tier)) {
    throw new Error(`Invalid access tier: ${tier}`);
  }
  const edges = (rawCapsule.channels || []).filter((e) => {
    if (tier === 'SUPER_ADMIN_MASTER_DEV') return true;
    if (tier === 'TENANT_ADMIN') {
      return e.tenantScope === 'TENANT_ISOLATED' || e.tenantScope === 'USER_PRIVATE';
    }
    return e.tenantScope === 'USER_PRIVATE';
  });

  if (tier === 'SUPER_ADMIN_MASTER_DEV') {
    return { ...rawCapsule, accessTier: tier, channels: edges };
  }

  // Strip global dev cloud services, local host buses, and system bridges for non-super-admin tiers
  return {
    schema: rawCapsule.schema,
    generatedAt: rawCapsule.generatedAt,
    accessTier: tier,
    directive: rawCapsule.directive,
    fleet: { mode: rawCapsule.fleet?.mode || 'running' },
    cloud: { region: rawCapsule.cloud?.region || 'us-central1', services: [], jobs: [], sharedState: 'tenant-scoped' },
    buses: { relay: { ok: false, redacted: true }, redis: { ok: false, redacted: true } },
    providers: {
      policyVersion: rawCapsule.providers?.policyVersion || 'unknown',
      defaultChain: ['catalog_primary'],
      system1Chain: [],
      plugskyCap: null,
    },
    channels: edges,
    drillDown: {
      D1: ['docs/core/FRONTLOAD_MANIFEST.md', 'docs/protocols/PROTOCOL_MAP.md'],
      D2: ['docs/protocols/TURN_ZERO_MANDATE.md'],
    },
  };
}

function enforceTokenBudget(text, maxTokens = DEFAULT_MAX_TOKENS) {
  const maxChars = maxTokens * 4;
  if (text.length <= maxChars) {
    return { text, truncated: false, estimatedTokens: estimateTokens(text) };
  }
  const suffix = '\n... [truncated to Depth-0 token budget; expand D1/D2 pointers above]\n';
  const cut = text.slice(0, Math.max(0, maxChars - suffix.length)).trimEnd() + suffix;
  return { text: cut, truncated: true, estimatedTokens: estimateTokens(cut) };
}

/**
 * Render Depth-0 Live Resource Capsule in one of the registered experimental nesting variants.
 */
function renderCapsule(capsule, variant = 'v2-tiered-matrix', maxTokens = DEFAULT_MAX_TOKENS) {
  if (!VALID_VARIANTS.has(variant)) {
    throw new Error(`Unsupported nesting variant: ${variant}`);
  }
  const cloudSvcs = (capsule.cloud?.services || []).join(', ') || 'none-probed';
  const cloudJobs = (capsule.cloud?.jobs || []).join(', ') || '0';
  const verifiedEdges = (capsule.channels || [])
    .filter((e) => e.status === 'VERIFIED')
    .map((e) => `${e.edgeId}(${e.modality})`)
    .slice(0, 6);
  const d1 = (capsule.drillDown?.D1 || []).join(' | ');
  const d2 = (capsule.drillDown?.D2 || []).join(' | ');

  let body;
  if (variant === 'v1-compact-bullets') {
    body = [
      `## [D0 LIVE RESOURCE CAPSULE · ${variant} · ${capsule.accessTier}]`,
      `- **Directive**: ${capsule.directive?.directive || 'Product-first'} | Fleet: \`${capsule.fleet?.mode}\` | Handoff: \`${(capsule.directive?.handoffId || 'none').slice(0, 8)}\``,
      `- **Cloud Run (${capsule.cloud?.region || 'us-central1'})**: services=[${cloudSvcs}] jobs=[${cloudJobs}] | SharedState: \`${capsule.cloud?.sharedState || 'n/a'}\``,
      `- **Buses**: relay=${capsule.buses?.relay?.ok ? `UP(${capsule.buses.relay.agents}a/${capsule.buses.relay.channels}c)` : 'scoped/down'} | redis=${capsule.buses?.redis?.ok ? 'PONG' : 'scoped/down'}`,
      `- **Providers (v${capsule.providers?.policyVersion})**: chain=[${(capsule.providers?.defaultChain || []).join('>')}]${capsule.providers?.plugskyCap ? ` | plugsky-free=[${capsule.providers.plugskyCap}]` : ''}`,
      `- **Verified Edges (${verifiedEdges.length})**: ${verifiedEdges.join('; ') || 'tenant-scoped'}`,
      `- **Expand [D1 Index]**: ${d1}`,
      `- **Expand [D2 Specs]**: ${d2}`,
    ].join('\n');
  } else if (variant === 'v3-intent-router') {
    body = [
      `## [D0 LIVE INTENT ROUTER · ${variant} · ${capsule.accessTier}]`,
      `Directive: ${capsule.directive?.directive || 'Product-first'} · Fleet=\`${capsule.fleet?.mode}\``,
      `- **Verify / Review PRs** -> Cloud Run \`tnf-review-critic\` · \`run-protocol-conformance.cjs --fast\``,
      `- **Cloud State / Gates** -> \`${capsule.cloud?.sharedState || 'scoped'}\` (Live Cloud Run: ${cloudSvcs}; Jobs: ${cloudJobs})`,
      `- **Coordinate Peers** -> Relay \`${capsule.buses?.relay?.ok ? `UP ${capsule.buses.relay.agents}a/${capsule.buses.relay.channels}c` : 'scoped'}\` · Redis \`${capsule.buses?.redis?.ok ? 'PONG' : 'scoped'}\` · CLNP \`scripts/protocols/clnp-sync.cjs\``,
      `- **Model Routing** -> \`${(capsule.providers?.defaultChain || []).join(' -> ')}\`${capsule.providers?.plugskyCap ? ` (Plugsky cap: ${capsule.providers.plugskyCap})` : ''}`,
      `- **Async Coding / PRs** -> \`scripts/orchestration/{task-dispatch-guard,patch-to-pr-publisher,async-coding-lifecycle}.cjs\``,
      `- **Zoom Out/In**: D1=\`${d1}\` | D2=\`${d2}\``,
    ].join('\n');
  } else {
    // v2-tiered-matrix (default)
    body = [
      `## [D0 LIVE RESOURCE CAPSULE · ${variant} · ${capsule.accessTier}]`,
      `Directive: ${capsule.directive?.directive || 'Product-first'} | Fleet: \`${capsule.fleet?.mode}\` | At: \`${capsule.generatedAt}\``,
      '',
      '| Plane | Live Status / Resources | 1-Hop Zoom Handle |',
      '|---|---|---|',
      `| **Cloud** | Run(${capsule.cloud?.region || 'us-central1'}): ${cloudSvcs} · Jobs: ${cloudJobs} · SharedState: \`${capsule.cloud?.sharedState || 'n/a'}\` | \`docs/operations/TNF_SUPERCYCLE_OPERATIONAL_RUNBOOK.md\` |`,
      `| **Buses** | Relay: ${capsule.buses?.relay?.ok ? `UP (${capsule.buses.relay.agents} agents, ${capsule.buses.relay.channels} ch)` : 'scoped/down'} · Redis: ${capsule.buses?.redis?.ok ? 'PONG' : 'scoped/down'} | \`data/harness/channel-map.super-admin.json\` |`,
      `| **Providers** | v${capsule.providers?.policyVersion}: \`${(capsule.providers?.defaultChain || []).join('>')}\`${capsule.providers?.plugskyCap ? ` · Plugsky(${capsule.providers.plugskyCap})` : ''} | \`data/harness/provider-failover-policy.json\` |`,
      `| **Edges** | ${verifiedEdges.join(', ') || 'tenant-scoped'} | \`scripts/protocols/clnp-sync.cjs\` |`,
      '',
      `- **[D1 Index]**: ${d1}`,
      `- **[D2 Specs]**: ${d2}`,
    ].join('\n');
  }

  return enforceTokenBudget(body, maxTokens);
}

function buildLiveCapsule(opts = {}) {
  const tier = opts.tier || 'SUPER_ADMIN_MASTER_DEV';
  const variant = opts.variant || 'v2-tiered-matrix';
  const maxTokens = Number(opts.maxTokens || DEFAULT_MAX_TOKENS);
  const prior = readJsonSafe(CAPSULE_JSON_PATH, null);

  if (
    !opts.refresh &&
    !opts.probeCloud &&
    prior &&
    prior.generatedAt &&
    Date.now() - Date.parse(prior.generatedAt) < (opts.ttlMs || DEFAULT_TTL_MS) &&
    prior.accessTier === tier &&
    prior.variant === variant
  ) {
    return { ...prior, cacheHit: true };
  }

  const raw = {
    schema: 'tnf.live-resource-capsule.v1',
    generatedAt: new Date().toISOString(),
    accessTier: 'SUPER_ADMIN_MASTER_DEV',
    directive: readDirectiveSummary(),
    fleet: readFleetMode(),
    cloud: {
      ...probeCloudRun(Boolean(opts.probeCloud), prior?.cloud || null),
      sharedState: `${SHAREDSTATE_ENDPOINT} (GET /context/tnf-live-capsule)`,
    },
    buses: {
      relay: probeLocalRelay(),
      redis: probeRedis(),
    },
    providers: readProviderSummary(),
    channels: readVerifiedChannels('SUPER_ADMIN_MASTER_DEV'),
    drillDown: {
      D1: [
        'docs/core/FRONTLOAD_MANIFEST.md',
        'docs/protocols/PROTOCOL_MAP.md',
        '.agent/SKILL_MANIFEST.md',
      ],
      D2: [
        'docs/operations/TNF_SUPERCYCLE_OPERATIONAL_RUNBOOK.md',
        'docs/operations/JULES_EOL_MIGRATION_AND_PROCESS_PRESERVATION.md',
        'docs/operations/ENGINEERING_LEARNINGS_JOURNAL.md',
      ],
    },
  };

  const projected = projectCapsuleForTier(raw, tier);
  const rendered = renderCapsule(projected, variant, maxTokens);
  const capsule = {
    ...projected,
    variant,
    maxTokens,
    estimatedTokens: rendered.estimatedTokens,
    truncated: rendered.truncated,
    renderedMarkdown: rendered.text,
    capsuleSha256: sha256(rendered.text),
    cacheHit: false,
  };

  if (opts.write !== false && tier === 'SUPER_ADMIN_MASTER_DEV') {
    fs.mkdirSync(STATE_DIR, { recursive: true });
    fs.writeFileSync(CAPSULE_JSON_PATH, `${JSON.stringify(capsule, null, 2)}\n`, 'utf8');
    fs.writeFileSync(CAPSULE_MD_PATH, `${rendered.text}\n`, 'utf8');
  }

  return capsule;
}

/**
 * Publish sanitized Depth-0 capsule to Cloudflare `tnf-sharedstate` (`PUT /mirror/tnf-live-capsule`).
 * Fails closed if Founder's Firewall detects any secret pattern.
 */
async function publishCapsuleToCloud(capsule, opts = {}) {
  const payloadText = JSON.stringify({
    by: opts.by || 'agy-super-admin',
    agent: opts.agent || 'live-resource-capsule',
    visibility: opts.visibility || 'team',
    contextPack: {
      schema: capsule.schema,
      generatedAt: capsule.generatedAt,
      variant: capsule.variant,
      capsuleSha256: capsule.capsuleSha256,
      estimatedTokens: capsule.estimatedTokens,
      renderedMarkdown: capsule.renderedMarkdown,
    },
  });

  const findings = scanSecrets(payloadText);
  if (findings.length > 0) {
    return {
      ok: false,
      blocked: 'founders_firewall_secret_detected',
      findings,
    };
  }

  const token = opts.token || resolveGateToken().token;
  if (!token) {
    return { ok: false, error: 'missing TNF_GATE_POLICY_TOKEN' };
  }

  const endpoint = (opts.endpoint || SHAREDSTATE_ENDPOINT).replace(/\/+$/, '');
  const runtimeKey = opts.runtimeKey || 'tnf-live-capsule';
  const fetchFn = opts.fetchFn || globalThis.fetch;

  const res = await fetchFn(`${endpoint}/mirror/${encodeURIComponent(runtimeKey)}`, {
    method: 'PUT',
    headers: {
      'content-type': 'application/json',
      'x-auth-token': token,
    },
    body: payloadText,
  });

  const text = await res.text();
  return {
    ok: res.ok,
    status: res.status,
    readUrl: `${endpoint}/context/${encodeURIComponent(runtimeKey)}`,
    bodyPreview: text.slice(0, 200),
  };
}

function parseArgs(argv) {
  const out = {
    refresh: false,
    probeCloud: false,
    publishCloud: false,
    tier: 'SUPER_ADMIN_MASTER_DEV',
    variant: 'v2-tiered-matrix',
    maxTokens: DEFAULT_MAX_TOKENS,
    json: false,
    help: false,
  };
  for (let i = 0; i < argv.length; i += 1) {
    const a = argv[i];
    if (a === '--help' || a === '-h') out.help = true;
    else if (a === '--refresh') out.refresh = true;
    else if (a === '--probe-cloud') out.probeCloud = true;
    else if (a === '--publish-cloud') out.publishCloud = true;
    else if (a === '--json') out.json = true;
    else if (a === '--tier') out.tier = argv[++i] || out.tier;
    else if (a === '--variant') out.variant = argv[++i] || out.variant;
    else if (a === '--max-tokens') out.maxTokens = Number(argv[++i] || out.maxTokens);
    else throw new Error(`Unknown argument: ${a}`);
  }
  return out;
}

async function main(argv = process.argv.slice(2)) {
  const opts = parseArgs(argv);
  if (opts.help) {
    console.log(
      [
        'Usage: node scripts/harness/live-resource-capsule.cjs [options]',
        '  --refresh              Bypass 15m TTL cache and re-probe local state',
        '  --probe-cloud          Probe live GCP Cloud Run services & jobs via gcloud',
        '  --publish-cloud        Mirror sanitized capsule to tnf-sharedstate (/mirror/tnf-live-capsule)',
        '  --tier <AccessTier>    SUPER_ADMIN_MASTER_DEV | TENANT_ADMIN | STANDARD_USER',
        '  --variant <id>         v1-compact-bullets | v2-tiered-matrix | v3-intent-router',
        '  --max-tokens <n>       Hard Depth-0 token budget (default: 700)',
        '  --json                 Emit JSON payload',
      ].join('\n')
    );
    process.exit(0);
  }

  const capsule = buildLiveCapsule(opts);
  let cloudPublish = null;
  if (opts.publishCloud) {
    cloudPublish = await publishCapsuleToCloud(capsule);
  }

  if (opts.json) {
    console.log(JSON.stringify({ ...capsule, cloudPublish }, null, 2));
  } else {
    console.log(capsule.renderedMarkdown);
    console.log(
      `\n[live-resource-capsule] variant=${capsule.variant} tokens~=${capsule.estimatedTokens}/${capsule.maxTokens} sha256=${capsule.capsuleSha256.slice(0, 12)} cacheHit=${capsule.cacheHit}`
    );
    if (cloudPublish) {
      console.log(
        `[live-resource-capsule] cloudPublish ok=${cloudPublish.ok} status=${cloudPublish.status || 'n/a'} readUrl=${cloudPublish.readUrl || 'n/a'}`
      );
    }
  }

  if (cloudPublish && !cloudPublish.ok) process.exit(1);
}

if (require.main === module) {
  main().catch((err) => {
    console.error(`live-resource-capsule: ${err.message}`);
    process.exit(1);
  });
}

module.exports = {
  CAPSULE_JSON_PATH,
  CAPSULE_MD_PATH,
  VALID_TIERS,
  VALID_VARIANTS,
  estimateTokens,
  scanSecrets,
  projectCapsuleForTier,
  renderCapsule,
  buildLiveCapsule,
  publishCapsuleToCloud,
};
