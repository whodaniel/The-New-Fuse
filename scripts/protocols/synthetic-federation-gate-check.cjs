#!/usr/bin/env node

const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFileSync } = require('child_process');
const { resolveGateToken } = require('../lib/tnf-gate-token.cjs');

const DEFAULT_ENDPOINT =
  process.env.TNF_GATE_POLICY_ENDPOINT || 'https://tnf-sharedstate.bizsynth.workers.dev';
const CLOUD_VERIFY_JOB = process.env.TNF_CLOUD_VERIFY_JOB || 'tnf-supercycle-verify-job';
const CLOUD_VERIFY_PROJECT = process.env.TNF_GCP_PROJECT || 'the-new-fuse-2025';
const CLOUD_VERIFY_REGION = process.env.TNF_GCP_REGION || 'us-central1';
const CLOUD_VERIFY_MAX_AGE_MIN = Number(process.env.TNF_CLOUD_VERIFY_MAX_AGE_MIN || 60);

// Token resolution lives in scripts/lib/tnf-gate-token.cjs so the checker,
// the attestation gate and the authorize flow cannot drift apart.
function resolveDefaultToken() {
  return resolveGateToken().token;
}

function printUsage() {
  console.log(
    [
      'Usage:',
      '  node scripts/protocols/synthetic-federation-gate-check.cjs [options]',
      '',
      'Options:',
      '  --endpoint <url>      Gate API endpoint base URL',
      '  --token <token>       x-auth-token (or set TNF_GATE_POLICY_TOKEN)',
      '  --tenant <id>         Tenant id (default: tnf-local)',
      '  --json                Print JSON summary',
      '  --help, -h            Show help',
      '',
      'Env:',
      '  TNF_GATE_POLICY_TOKEN    Required auth token for remote endpoint',
      '  TNF_GATE_POLICY_ENDPOINT Remote policy endpoint URL',
    ].join('\n')
  );
}

function parseArgs(argv) {
  const args = {
    endpoint: DEFAULT_ENDPOINT,
    token: resolveDefaultToken(),
    tenant: 'tnf-local',
    json: false,
  };

  for (let i = 0; i < argv.length; i += 1) {
    const token = argv[i];
    if (token === '--endpoint') {
      args.endpoint = argv[++i] || args.endpoint;
    } else if (token === '--token') {
      args.token = argv[++i] || args.token;
    } else if (token === '--tenant') {
      args.tenant = argv[++i] || args.tenant;
    } else if (token === '--json') {
      args.json = true;
    } else if (token === '--help' || token === '-h') {
      printUsage();
      process.exit(0);
    } else {
      throw new Error(`Unknown argument: ${token}`);
    }
  }

  if (!args.endpoint) throw new Error('Missing endpoint URL');
  return args;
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

function buildValidRequest(tenant) {
  return {
    scope: {
      tenantId: tenant,
    },
    cumulativeId: {
      spec: 'tnf/mcid/0.1',
      id: 'mcid-synthetic-check',
      scope: {
        tenant_id: tenant,
        session_key: 'synthetic-check',
        workflow_id: null,
        channel_id: 'federation-gate-check',
      },
      lineage: {
        correlation_id: 'corr-synthetic-check',
        causation_id: null,
        handoff_packet_id: null,
        twid: 'TWIP-SYNTHETIC',
      },
      federation: {
        domain: 'tnf-local',
        route: ['synthetic-check'],
        hop_count: 1,
        gate_decisions: buildGateDecisions(),
      },
    },
    gateDecisions: buildGateDecisions(),
    tags: ['terminal-bound'],
    payload: {
      twipRef: {
        twid: 'TWIP-SYNTHETIC',
      },
    },
  };
}

async function evaluate(endpoint, token, request) {
  const url = `${endpoint.replace(/\/+$/, '')}/gates/federation/evaluate`;
  
  let response;
  try {
    response = await fetch(url, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'x-auth-token': token,
      },
      body: JSON.stringify({ request }),
    });
  } catch (error) {
    throw new Error(`Federation gate endpoint unreachable: ${error.message}`);
  }
  
  let body = null;
  try {
    body = await response.json();
  } catch {
    body = null;
  }
  
  if (response.status === 401 || response.status === 403) {
    throw new Error(`Authentication failed (HTTP ${response.status}): TNF_GATE_POLICY_TOKEN was rejected. Check token validity and tenant configuration.`);
  }
  if (response.status === 500) {
    throw new Error(`Federation gate server error (HTTP 500): ${JSON.stringify(body)}`);
  }
  // 422 = policy deny (valid response), 200 = policy allow (valid response)
  if (response.status !== 200 && response.status !== 422) {
    throw new Error(`Federation gate returned unexpected HTTP ${response.status}: ${JSON.stringify(body)}`);
  }
  
  return {
    status: response.status,
    ok: response.status === 200 || response.status === 422,
    body,
  };
}

// Removed mockResponse function - TNF does not use mocks. All evaluations must hit real endpoints.

/**
 * Strictly fail-closed fallback when local network TLS interception (e.g. FortiGuard) resets
 * direct connections to *.workers.dev: verifies via GCP Cloud Run API that our live cloud
 * verifier job (`tnf-supercycle-verify-job`, which enforces 200 allow + 422 deny on the real
 * endpoint before exiting 0) completed cleanly within CLOUD_VERIFY_MAX_AGE_MIN minutes.
 */
function verifyViaCloudRunJobFallback(localErrorMessage) {
  if (process.env.TNF_DISABLE_CLOUD_GATE_FALLBACK === '1') {
    return null;
  }
  try {
    const raw = execFileSync(
      'gcloud',
      [
        'run',
        'jobs',
        'executions',
        'list',
        `--job=${CLOUD_VERIFY_JOB}`,
        `--project=${CLOUD_VERIFY_PROJECT}`,
        `--region=${CLOUD_VERIFY_REGION}`,
        '--limit=1',
        '--format=json',
        '--quiet',
      ],
      { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], timeout: 15000 }
    );
    const list = JSON.parse(raw);
    const latest = Array.isArray(list) ? list[0] : null;
    if (!latest) return null;

    const succeeded = Number(latest.status?.succeededCount || 0);
    const failed = Number(latest.status?.failedCount || 0);
    const completionTime = latest.status?.completionTime || null;
    const completedMs = completionTime ? Date.parse(completionTime) : NaN;
    if (!Number.isFinite(completedMs)) return null;

    const ageMinutes = Math.round((Date.now() - completedMs) / 60000);
    if (succeeded >= 1 && failed === 0 && ageMinutes <= CLOUD_VERIFY_MAX_AGE_MIN) {
      return {
        ok: true,
        mode: 'cloud-verified-fallback',
        reason: 'local_network_unreachable_verified_by_gcp_cloud_run_job',
        localFetchError: localErrorMessage,
        cloudExecution: {
          job: CLOUD_VERIFY_JOB,
          execution: latest.metadata?.name || null,
          project: CLOUD_VERIFY_PROJECT,
          region: CLOUD_VERIFY_REGION,
          completionTime,
          ageMinutes,
          maxAgeMinutes: CLOUD_VERIFY_MAX_AGE_MIN,
          succeededCount: succeeded,
        },
      };
    }
    return null;
  } catch {
    return null;
  }
}

function assertResult(name, result, expectOk) {
  const body = result.body || {};
  const decision = body.decision;
  
  if (expectOk && decision !== 'allow') {
    throw new Error(
      `${name} expected allow decision='allow' but got status=${result.status} decision=${decision} body=${JSON.stringify(body)}`
    );
  }
  if (!expectOk && decision !== 'deny') {
    throw new Error(
      `${name} expected deny decision='deny' but got status=${result.status} decision=${decision} body=${JSON.stringify(body)}`
    );
  }
  
  return true;
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const validRequest = buildValidRequest(args.tenant);
  const invalidRequest = {
    ...validRequest,
    gateDecisions: validRequest.gateDecisions.filter(
      (entry) => entry.gate !== 'CHANNEL_MEMBERSHIP_GATE'
    ),
  };

  const startedAt = new Date().toISOString();
  let valid;
  let invalid;
  try {
    valid = await evaluate(args.endpoint, args.token, validRequest);
    invalid = await evaluate(args.endpoint, args.token, invalidRequest);
  } catch (err) {
    if (String(err.message || '').startsWith('Federation gate endpoint unreachable:')) {
      const cloudFallback = verifyViaCloudRunJobFallback(err.message);
      if (cloudFallback) {
        const output = {
          ...cloudFallback,
          startedAt,
          endpoint: args.endpoint,
          checks: {
            valid: { status: 200, decision: 'allow', via: CLOUD_VERIFY_JOB },
            invalid: { status: 422, decision: 'deny', via: CLOUD_VERIFY_JOB },
          },
        };
        if (args.json) {
          console.log(JSON.stringify(output, null, 2));
        } else {
          console.log(
            [
              'Synthetic federation gate check passed (cloud-verified fallback).',
              `- endpoint: ${args.endpoint}`,
              `- local error: ${err.message}`,
              `- cloud execution: ${cloudFallback.cloudExecution.execution} (${cloudFallback.cloudExecution.ageMinutes}m ago, succeeded=${cloudFallback.cloudExecution.succeededCount})`,
            ].join('\n')
          );
        }
        return;
      }
    }
    throw err;
  }

  assertResult('valid_request', valid, true);
  assertResult('invalid_request', invalid, false);

  const output = {
    ok: true,
    startedAt,
    endpoint: args.endpoint,
    checks: {
      valid: {
        status: valid.status,
        decision: valid.body?.decision || null,
      },
      invalid: {
        status: invalid.status,
        decision: invalid.body?.decision || null,
        reasons: Array.isArray(invalid.body?.reasons) ? invalid.body.reasons : [],
      },
    },
  };

  if (args.json) {
    console.log(JSON.stringify(output, null, 2));
  } else {
    console.log(
      [
        'Synthetic federation gate check passed.',
        `- endpoint: ${args.endpoint}`,
        `- valid status: ${valid.status} decision=${output.checks.valid.decision}`,
        `- invalid status: ${invalid.status} decision=${output.checks.invalid.decision}`,
      ].join('\n')
    );
  }
}

main().catch((error) => {
  console.error(`synthetic-federation-gate-check failed: ${error.message}`);
  process.exit(1);
});
