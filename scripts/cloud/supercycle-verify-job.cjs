#!/usr/bin/env node
/**
 * [CLASS:OPERATIONAL] [STATUS:ACTIVE] [DOC_TYPE:SCRIPT] [DOMAIN_SCOPE:CLOUD_SUPERCYCLE]
 * TNF Cloud-Native Autonomous Super-Cycle Verification Job
 *
 * Designed to run unattended on GCP Cloud Run Jobs (+ Cloud Scheduler) in us-central1,
 * zero npm dependencies (pure Node 22 built-ins), zero baked-in secrets.
 *
 * Responsibilities:
 *   1. Validate data/harness/ledger-module-registry.json schema & invariants.
 *   2. Execute live synthetic federation gate check against Cloudflare tnf-sharedstate
 *      (expects HTTP 200 allow on valid envelope + HTTP 422 deny on invalid envelope).
 *   3. Probe GET /context/tnf-live-capsule for reachability, Founder's Firewall safety,
 *      and freshness SLA tracking.
 *   4. When running on GCP (or with GCP_ACCESS_TOKEN), probe Cloud Run v2 REST API
 *      natively via Metadata Server token to verify live services & jobs without gcloud CLI.
 *   5. Publish a Founder's-Firewall-verified receipt to PUT /mirror/tnf-supercycle-verify-latest
 *      (deliberately separate from tnf-live-capsule so local Subdirector state is never clobbered).
 */

const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');

const REPO_ROOT = path.resolve(__dirname, '../..');
const { resolveGateToken } = require(path.join(REPO_ROOT, 'scripts/lib/tnf-gate-token.cjs'));
const { SECRET_PATTERNS } = require(path.join(REPO_ROOT, 'scripts/security/secret-patterns.cjs'));
const { validateRegistry } = require(path.join(REPO_ROOT, 'scripts/protocols/ledger-module-registry.cjs'));

const SHAREDSTATE_BASE = (
  process.env.TNF_GATE_POLICY_ENDPOINT || 'https://tnf-sharedstate.bizsynth.workers.dev'
).replace(/\/+$/, '');
const GCP_PROJECT = process.env.GCP_PROJECT || 'the-new-fuse-2025';
const GCP_REGION = process.env.GCP_REGION || 'us-central1';
const JOB_ID = process.env.TNF_JOB_ID || 'tnf-supercycle-verify-job';
const EXECUTION_ID = process.env.CLOUD_RUN_EXECUTION || `local-${Date.now()}`;
const DRY_RUN = process.argv.includes('--dry-run');

function scanSecrets(text) {
  const hits = [];
  const str = typeof text === 'string' ? text : JSON.stringify(text);
  for (const p of SECRET_PATTERNS) {
    const rx = p.regex || p.pattern || p;
    if (rx instanceof RegExp && rx.test(str)) {
      hits.push(p.name || String(rx));
    }
  }
  return hits;
}

async function fetchJson(url, opts = {}, timeoutMs = 12000) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const res = await fetch(url, { ...opts, signal: ctrl.signal });
    const text = await res.text();
    let json = null;
    try {
      json = JSON.parse(text);
    } catch {
      json = null;
    }
    return { ok: res.ok, status: res.status, text, json };
  } finally {
    clearTimeout(timer);
  }
}

function buildGateDecisions() {
  const now = new Date().toISOString();
  return [
    { gate: 'TENANT_SCOPE_GATE', decision: 'allow', at: now },
    { gate: 'TRACE_CONTINUITY_GATE', decision: 'allow', at: now },
    { gate: 'TERMINAL_BINDING_GATE', decision: 'allow', at: now },
    { gate: 'HIGH_RISK_RUNTIME_GATE', decision: 'allow', at: now },
    { gate: 'CHANNEL_MEMBERSHIP_GATE', decision: 'allow', at: now },
  ];
}

async function checkFederationGate(token) {
  const endpoint = `${SHAREDSTATE_BASE}/gates/federation/evaluate`;
  const headers = {
    'content-type': 'application/json',
    'x-auth-token': token,
  };

  const tenant = 'tnf-prod';
  const decisions = buildGateDecisions();
  const validPayload = {
    scope: { tenantId: tenant },
    cumulativeId: {
      spec: 'tnf/mcid/0.1',
      id: `mcid-cloud-verify-${EXECUTION_ID}`,
      scope: {
        tenant_id: tenant,
        session_key: EXECUTION_ID,
        workflow_id: JOB_ID,
        channel_id: 'federation-gate-check',
      },
      lineage: {
        correlation_id: `corr-${crypto.randomUUID()}`,
        causation_id: null,
        handoff_packet_id: null,
        twid: 'TWIP-CLOUD-VERIFY',
      },
      federation: {
        domain: 'tnf-cloud',
        route: [JOB_ID],
        hop_count: 1,
        gate_decisions: decisions,
      },
    },
    gateDecisions: decisions,
    tags: ['terminal-bound', 'cloud-verify'],
    payload: {
      twipRef: { twid: 'TWIP-CLOUD-VERIFY' },
      executionId: EXECUTION_ID,
    },
  };
  const invalidPayload = {
    scope: { tenantId: tenant },
    payload: { executionId: EXECUTION_ID, probe: 'deny' },
  };

  const allowRes = await fetchJson(endpoint, {
    method: 'POST',
    headers,
    body: JSON.stringify(validPayload),
  });
  const denyRes = await fetchJson(endpoint, {
    method: 'POST',
    headers,
    body: JSON.stringify(invalidPayload),
  });

  const allowOk =
    allowRes.status === 200 &&
    (allowRes.json?.decision === 'allow' || allowRes.json?.allowed === true || allowRes.json?.ok === true);
  const denyOk =
    denyRes.status === 422 &&
    (denyRes.json?.decision === 'deny' || denyRes.json?.allowed === false || denyRes.json?.ok === false);

  return {
    ok: allowOk && denyOk,
    endpoint,
    allowStatus: allowRes.status,
    allowDecision: allowRes.json?.decision ?? null,
    denyStatus: denyRes.status,
    denyDecision: denyRes.json?.decision ?? null,
  };
}

function parseTimestampMs(raw) {
  if (raw === null || raw === undefined) return null;
  if (typeof raw === 'number' && Number.isFinite(raw)) {
    return raw < 1e12 ? raw * 1000 : raw;
  }
  const s = String(raw).trim();
  if (!s) return null;
  if (/^\d+$/.test(s)) {
    const n = Number(s);
    return n < 1e12 ? n * 1000 : n;
  }
  const ms = Date.parse(s);
  return Number.isFinite(ms) ? ms : null;
}

async function checkLiveCapsule(token) {
  const url = `${SHAREDSTATE_BASE}/context/tnf-live-capsule`;
  const res = await fetchJson(url, {
    method: 'GET',
    headers: token ? { 'x-auth-token': token } : {},
  });
  const firewallHits = scanSecrets(res.text || '');
  const rawTs =
    res.json?.latest?.updated_at ??
    res.json?.updatedAt ??
    res.json?.updated_at ??
    res.json?.contextPack?.generatedAt ??
    null;
  const tsMs = parseTimestampMs(rawTs);
  const updatedAt = tsMs ? new Date(tsMs).toISOString() : null;
  const ageMinutes = tsMs ? Math.round((Date.now() - tsMs) / 60000) : null;
  return {
    ok: res.status === 200 && firewallHits.length === 0,
    status: res.status,
    firewallClean: firewallHits.length === 0,
    firewallHits,
    updatedAt,
    ageMinutes,
    slaMinutes: 60,
    withinSla: ageMinutes !== null ? ageMinutes <= 60 : null,
    sha256: res.json?.latest?.sha256 ?? null,
    sizeBytes: res.json?.latest?.size_bytes ?? null,
  };
}

async function probeCloudRunNative() {
  let accessToken = process.env.GCP_ACCESS_TOKEN || '';
  if (!accessToken) {
    try {
      const meta = await fetchJson(
        'http://metadata.google.internal/computeMetadata/v1/instance/service-accounts/default/token',
        { headers: { 'Metadata-Flavor': 'Google' } },
        2500
      );
      if (meta.ok && meta.json?.access_token) {
        accessToken = meta.json.access_token;
      }
    } catch {
      return { probed: false, reason: 'not_running_on_gcp_metadata' };
    }
  }
  if (!accessToken) {
    return { probed: false, reason: 'no_gcp_access_token' };
  }

  const headers = { authorization: `Bearer ${accessToken}` };
  const svcUrl = `https://run.googleapis.com/v2/projects/${GCP_PROJECT}/locations/${GCP_REGION}/services`;
  const jobUrl = `https://run.googleapis.com/v2/projects/${GCP_PROJECT}/locations/${GCP_REGION}/jobs`;

  const [svcRes, jobRes] = await Promise.all([
    fetchJson(svcUrl, { headers }, 10000),
    fetchJson(jobUrl, { headers }, 10000),
  ]);

  if (!svcRes.ok && !jobRes.ok) {
    return {
      probed: false,
      reason: `cloud_run_api_denied_or_failed (svc=${svcRes.status}, job=${jobRes.status})`,
    };
  }

  const services = (svcRes.json?.services || []).map((s) => path.basename(s.name || ''));
  const jobs = (jobRes.json?.jobs || []).map((j) => path.basename(j.name || ''));
  return {
    probed: true,
    project: GCP_PROJECT,
    region: GCP_REGION,
    serviceCount: services.length,
    services,
    jobCount: jobs.length,
    jobs,
  };
}

async function maybeRefreshStaleCapsule(token, capsuleCheck, cloudRunProbe) {
  if (capsuleCheck?.withinSla === true) {
    return { refreshed: false, reason: 'within_sla', ageMinutes: capsuleCheck.ageMinutes };
  }
  if (!token) {
    return { refreshed: false, reason: 'missing_token' };
  }
  const policyPath = path.join(REPO_ROOT, 'data/harness/provider-failover-policy.json');
  let policyVersion = 'unknown';
  let defaultChain = ['catalog_primary', 'nvidia', 'plugsky', 'openrouter', 'openai', 'anthropic'];
  try {
    const p = JSON.parse(fs.readFileSync(policyPath, 'utf8'));
    policyVersion = p.version || p.policyVersion || '1.1.1';
    if (Array.isArray(p.defaultChain) && p.defaultChain.length > 0) defaultChain = p.defaultChain;
  } catch {}

  const nowIso = new Date().toISOString();
  const svcs = (cloudRunProbe?.services || []).join(', ') || 'probed-via-gcp';
  const jobs = (cloudRunProbe?.jobs || []).join(', ') || JOB_ID;
  const renderedMarkdown = [
    `## [D0 LIVE RESOURCE CAPSULE · v2-tiered-matrix · CLOUD_VERIFIED]`,
    `Directive: Product-first (docs/REORIENTATION_2026-09-09.md) | Fleet: \`cloud-autonomous\` | At: \`${nowIso}\``,
    '',
    '| Plane | Live Status / Resources | 1-Hop Zoom Handle |',
    '|---|---|---|',
    `| **Cloud** | Run(${GCP_REGION}): ${svcs} · Jobs: ${jobs} · SharedState: \`${SHAREDSTATE_BASE} (GET /context/tnf-live-capsule)\` | \`docs/operations/TNF_SUPERCYCLE_OPERATIONAL_RUNBOOK.md\` |`,
    `| **Providers** | v${policyVersion}: \`${defaultChain.join('>')}\` · Plugsky(100req/d,50000tok/d,1conc,30rpm) | \`data/harness/provider-failover-policy.json\` |`,
    `| **Verify** | Cloud Run Job \`${JOB_ID}\` (\`*/30 * * * * UTC\`) · Receipt: \`GET /context/tnf-supercycle-verify-latest\` | \`scripts/cloud/supercycle-verify-job.cjs\` |`,
    '',
    '- **[D1 Index]**: docs/core/FRONTLOAD_MANIFEST.md | docs/protocols/PROTOCOL_MAP.md | .agent/SKILL_MANIFEST.md',
    '- **[D2 Specs]**: docs/operations/TNF_SUPERCYCLE_OPERATIONAL_RUNBOOK.md | docs/operations/JULES_EOL_MIGRATION_AND_PROCESS_PRESERVATION.md',
  ].join('\n');

  const capsuleSha256 = crypto.createHash('sha256').update(renderedMarkdown).digest('hex');
  const payload = {
    by: JOB_ID,
    agent: 'live-resource-capsule',
    visibility: 'team',
    contextPack: {
      schema: 'tnf.live-resource-capsule.v1',
      generatedAt: nowIso,
      source: 'cloud-sla-fallback',
      variant: 'v2-tiered-matrix',
      capsuleSha256,
      estimatedTokens: Math.ceil(renderedMarkdown.length / 4),
      renderedMarkdown,
    },
  };
  const firewallHits = scanSecrets(payload);
  if (firewallHits.length > 0) {
    return { refreshed: false, blockedByFirewall: true, firewallHits };
  }
  if (DRY_RUN) {
    return { refreshed: true, dryRun: true, endpoint: `${SHAREDSTATE_BASE}/mirror/tnf-live-capsule` };
  }
  const res = await fetchJson(`${SHAREDSTATE_BASE}/mirror/tnf-live-capsule`, {
    method: 'PUT',
    headers: {
      'content-type': 'application/json',
      'x-auth-token': token,
    },
    body: JSON.stringify(payload),
  });
  return {
    refreshed: res.status >= 200 && res.status < 300,
    status: res.status,
    priorAgeMinutes: capsuleCheck?.ageMinutes ?? null,
    capsuleSha256,
  };
}

async function publishReceipt(token, receipt) {
  const firewallHits = scanSecrets(receipt);
  if (firewallHits.length > 0) {
    return { ok: false, blockedByFirewall: true, firewallHits };
  }
  if (DRY_RUN) {
    return { ok: true, dryRun: true, endpoint: `${SHAREDSTATE_BASE}/mirror/tnf-supercycle-verify-latest` };
  }
  const endpoint = `${SHAREDSTATE_BASE}/mirror/tnf-supercycle-verify-latest`;
  const body = {
    by: JOB_ID,
    agent: JOB_ID,
    visibility: 'system',
    contextPack: receipt,
  };
  const res = await fetchJson(endpoint, {
    method: 'PUT',
    headers: {
      'content-type': 'application/json',
      'x-auth-token': token,
    },
    body: JSON.stringify(body),
  });
  return {
    ok: res.status >= 200 && res.status < 300,
    status: res.status,
    endpoint,
  };
}

async function main() {
  const startedAt = new Date().toISOString();
  const tokenInfo = resolveGateToken();
  const token = tokenInfo?.token || process.env.TNF_GATE_POLICY_TOKEN || '';

  // 1. Validate Ledger Module Registry
  const registryPath = path.join(REPO_ROOT, 'data/harness/ledger-module-registry.json');
  const registryData = JSON.parse(fs.readFileSync(registryPath, 'utf8'));
  const registryCheck = validateRegistry(registryData);

  // 2. Live Federation Gate Synthetic Check
  let gateCheck;
  if (!token) {
    gateCheck = { ok: false, error: 'missing_TNF_GATE_POLICY_TOKEN' };
  } else {
    try {
      gateCheck = await checkFederationGate(token);
    } catch (err) {
      gateCheck = { ok: false, error: err.message };
    }
  }

  // 3. Live Cloud Capsule Reachability & Founder's Firewall Check
  let capsuleCheck;
  try {
    capsuleCheck = await checkLiveCapsule(token);
  } catch (err) {
    capsuleCheck = { ok: false, error: err.message };
  }

  // 4. Native Cloud Run Inventory Probe (when on GCP)
  const cloudRunProbe = await probeCloudRunNative();

  // 4b. Auto-refresh cloud tnf-live-capsule ONLY when stale (>60m SLA) so local Subdirector is never clobbered
  let capsuleRefresh = { refreshed: false, reason: 'skipped' };
  if (capsuleCheck?.ok && capsuleCheck.withinSla === false) {
    try {
      capsuleRefresh = await maybeRefreshStaleCapsule(token, capsuleCheck, cloudRunProbe);
    } catch (err) {
      capsuleRefresh = { refreshed: false, error: err.message };
    }
  }

  const finishedAt = new Date().toISOString();
  const coreOk = Boolean(registryCheck.ok && gateCheck.ok && capsuleCheck.ok);

  const receipt = {
    schema: 'tnf.supercycle-cloud-verify.v1',
    jobId: JOB_ID,
    executionId: EXECUTION_ID,
    startedAt,
    finishedAt,
    verdict: coreOk ? 'PASS' : 'DEGRADED',
    checks: {
      ledgerModuleRegistry: {
        ok: registryCheck.ok,
        moduleCount: Array.isArray(registryData.modules) ? registryData.modules.length : 0,
        errorCount: (registryCheck.errors || []).length,
      },
      federationGate: gateCheck,
      liveCapsuleMirror: capsuleCheck,
      liveCapsuleSlaRecovery: capsuleRefresh,
      cloudRunInventory: cloudRunProbe,
    },
  };

  // 5. Publish receipt to dedicated mirror slot
  let publishResult = { ok: false, skipped: 'missing_token' };
  if (token) {
    try {
      publishResult = await publishReceipt(token, receipt);
    } catch (err) {
      publishResult = { ok: false, error: err.message };
    }
  }

  const output = {
    ok: coreOk && (DRY_RUN || publishResult.ok),
    receipt,
    publish: publishResult,
  };
  console.log(JSON.stringify(output, null, 2));

  if (!output.ok) {
    process.exitCode = 1;
  }
}

main().catch((err) => {
  console.error(JSON.stringify({ ok: false, fatal: err.message }));
  process.exit(1);
});
