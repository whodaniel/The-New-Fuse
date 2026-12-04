#!/usr/bin/env node

const fs = require('node:fs');
const path = require('node:path');

const repoRoot = process.cwd();
const schemaDir = path.join(repoRoot, 'docs', 'protocols', 'schemas');

const requiredFiles = [
  'twip-envelope.schema.json',
  'twip-identity.schema.json',
  'sgp-envelope.schema.json',
  'sgp-payloads.schema.json',
  'tnf-master-cumulative-id.schema.json',
  'tnf-agent-self-edit.schema.json',
  'tnf-cron-governance.schema.json',
  'tnf-session-handoff.schema.json',
  'tnf-hook-chain.schema.json',
  'tnf-extension-manifest.schema.json',
  'tnf-channel-map.schema.json',
  'tnf-ledger-module-registry.schema.json',
];

function fail(message) {
  console.error(`[protocol-schema-gate] ${message}`);
  process.exitCode = 1;
}

function readJson(filePath) {
  try {
    return JSON.parse(fs.readFileSync(filePath, 'utf8'));
  } catch (error) {
    fail(`Invalid JSON in ${filePath}: ${error.message}`);
    return null;
  }
}

function assert(condition, message) {
  if (!condition) {
    fail(message);
  }
}

function validateCommonSchema(fileName, schema) {
  if (!schema) return;
  assert(schema.$schema === 'https://json-schema.org/draft/2020-12/schema', `${fileName}: must declare draft 2020-12`);
  assert(typeof schema.$id === 'string' && schema.$id.length > 0, `${fileName}: missing $id`);
  const hasObjectRoot = schema.type === 'object';
  const hasDefsCatalog = schema.$defs && typeof schema.$defs === 'object';
  assert(
    hasObjectRoot || hasDefsCatalog,
    `${fileName}: must define object root or $defs catalog`
  );
}

function validateTwipEnvelope(schema) {
  if (!schema) return;
  const required = new Set(schema.required || []);
  ['id', 'spec', 'type', 'sent_at', 'scope', 'trace', 'payload'].forEach((key) => {
    assert(required.has(key), `twip-envelope.schema.json: required must include ${key}`);
  });

  const typeEnum = schema?.properties?.type?.enum || [];
  ['IDENTITY.PUBLISH', 'IDENTITY.RESOLVE', 'IDENTITY.REVOKE', 'POLICY.DECISION', 'ERROR'].forEach((t) => {
    assert(typeEnum.includes(t), `twip-envelope.schema.json: type enum missing ${t}`);
  });

  assert(schema?.properties?.spec?.const === 'twip/0.1', 'twip-envelope.schema.json: spec const must be twip/0.1');
}

function validateTwipIdentity(schema) {
  if (!schema) return;
  const required = new Set(schema.required || []);
  ['twid', 'spec', 'created_at', 'scope', 'provenance'].forEach((key) => {
    assert(required.has(key), `twip-identity.schema.json: required must include ${key}`);
  });

  assert(schema?.properties?.spec?.const === 'twip/0.1', 'twip-identity.schema.json: spec const must be twip/0.1');

  const scopeRequired = new Set(schema?.properties?.scope?.required || []);
  ['tenant_id', 'host_id', 'emulator_id'].forEach((key) => {
    assert(scopeRequired.has(key), `twip-identity.schema.json: scope.required must include ${key}`);
  });
}

function validateMasterCumulativeId(schema) {
  if (!schema) return;
  const required = new Set(schema.required || []);
  ['spec', 'id', 'scope', 'lineage'].forEach((key) => {
    assert(required.has(key), `tnf-master-cumulative-id.schema.json: required must include ${key}`);
  });
  assert(
    schema?.properties?.spec?.const === 'tnf/mcid/0.1',
    'tnf-master-cumulative-id.schema.json: spec const must be tnf/mcid/0.1'
  );
}

function validateAgentSelfEdit(schema) {
  if (!schema) return;
  const required = new Set(schema.required || []);
  [
    'spec',
    'action_id',
    'tenant_id',
    'agent',
    'target',
    'operation',
    'cumulative_id',
    'gate_decisions',
    'created_at',
  ].forEach((key) => {
    assert(required.has(key), `tnf-agent-self-edit.schema.json: required must include ${key}`);
  });

  assert(
    schema?.properties?.spec?.const === 'tnf/agent-self-edit/0.1',
    'tnf-agent-self-edit.schema.json: spec const must be tnf/agent-self-edit/0.1'
  );

  const gateEnum = schema?.properties?.gate_decisions?.items?.properties?.gate?.enum || [];
  [
    'TENANT_SCOPE_GATE',
    'TRACE_CONTINUITY_GATE',
    'CHANNEL_MEMBERSHIP_GATE',
    'OWNERSHIP_GATE',
    'PATH_SCOPE_GATE',
    'CONTENT_POLICY_GATE',
  ].forEach((gate) => {
    assert(gateEnum.includes(gate), `tnf-agent-self-edit.schema.json: gate enum missing ${gate}`);
  });
}

function validateCronGovernance(schema) {
  if (!schema) return;
  const required = new Set(schema.required || []);
  [
    'spec',
    'request_id',
    'tenant_id',
    'actor',
    'target',
    'cumulative_id',
    'gate_decisions',
    'created_at',
  ].forEach((key) => {
    assert(required.has(key), `tnf-cron-governance.schema.json: required must include ${key}`);
  });

  assert(
    schema?.properties?.spec?.const === 'tnf/cron-governance/0.1',
    'tnf-cron-governance.schema.json: spec const must be tnf/cron-governance/0.1'
  );

  const scopeEnum = schema?.properties?.target?.properties?.scope?.enum || [];
  ['system_framework', 'tenant'].forEach((scope) => {
    assert(scopeEnum.includes(scope), `tnf-cron-governance.schema.json: scope enum missing ${scope}`);
  });

  const gateEnum = schema?.properties?.gate_decisions?.items?.properties?.gate?.enum || [];
  [
    'TENANT_SCOPE_GATE',
    'TRACE_CONTINUITY_GATE',
    'CHANNEL_MEMBERSHIP_GATE',
    'CRON_SCOPE_GATE',
    'CRON_CATEGORY_GATE',
    'CRON_OWNERSHIP_GATE',
  ].forEach((gate) => {
    assert(gateEnum.includes(gate), `tnf-cron-governance.schema.json: gate enum missing ${gate}`);
  });
}

function validateSessionHandoff(schema) {
  if (!schema) return;
  const required = new Set(schema.required || []);
  [
    'spec',
    'handoff_id',
    'created_at',
    'repository',
    'repository_context',
    'branch',
    'head_sha',
    'protocol_ack',
    'classification',
    'capabilities',
    'publication',
    'freshness_receipts',
    'work_summary',
    'changed_paths',
    'verification',
    'continuation',
    'next_actions',
  ].forEach((key) => {
    assert(required.has(key), `tnf-session-handoff.schema.json: required must include ${key}`);
  });

  // 0.3 added individually-addressable registry fields while keeping 0.2
  // artifacts valid, so spec widened from a const to an enum. Pin the accepted
  // set exactly: dropping or adding a version must update this gate.
  const specProperty = schema?.properties?.spec || {};
  const acceptedSpecs = specProperty.const ? [specProperty.const] : specProperty.enum || [];
  const supportedSpecs = ['tnf/session-handoff/0.2', 'tnf/session-handoff/0.3'];
  supportedSpecs.forEach((spec) => {
    assert(
      acceptedSpecs.includes(spec),
      `tnf-session-handoff.schema.json: spec must accept ${spec}`,
    );
  });
  acceptedSpecs.forEach((spec) => {
    assert(
      supportedSpecs.includes(spec),
      `tnf-session-handoff.schema.json: spec accepts unsupported ${spec}`,
    );
  });

  assert(
    schema?.properties?.protocol_ack?.const === 'TNF_PROTOCOL_ACK',
    'tnf-session-handoff.schema.json: protocol_ack const must be TNF_PROTOCOL_ACK',
  );

  const priorityEnum = schema?.properties?.continuation?.properties?.priority?.enum || [];
  ['low', 'medium', 'high', 'critical'].forEach((priority) => {
    assert(priorityEnum.includes(priority), `tnf-session-handoff.schema.json: priority enum missing ${priority}`);
  });
}

function validateHookChain(schema) {
  if (!schema) return;
  const required = new Set(schema.required || []);
  ['apiVersion', 'kind', 'metadata', 'spec'].forEach((key) => {
    assert(required.has(key), `tnf-hook-chain.schema.json: required must include ${key}`);
  });

  assert(
    schema?.properties?.apiVersion?.const === 'tnf.hooks/v2',
    'tnf-hook-chain.schema.json: apiVersion const must be tnf.hooks/v2'
  );
  assert(
    schema?.properties?.kind?.const === 'HookChain',
    'tnf-hook-chain.schema.json: kind const must be HookChain'
  );

  const specRequired = new Set(schema?.properties?.spec?.required || []);
  ['trigger', 'execution', 'context', 'steps', 'security'].forEach((key) => {
    assert(specRequired.has(key), `tnf-hook-chain.schema.json: spec.required must include ${key}`);
  });

  const modeEnum = schema?.properties?.spec?.properties?.trigger?.properties?.mode?.enum || [];
  ['async', 'sync_gate'].forEach((mode) => {
    assert(modeEnum.includes(mode), `tnf-hook-chain.schema.json: trigger.mode enum missing ${mode}`);
  });
}

function validateExtensionManifest(schema) {
  if (!schema) return;
  const required = new Set(schema.required || []);
  [
    'apiVersion',
    'kind',
    'id',
    'name',
    'version',
    'description',
    'compatibility',
    'capabilities',
    'entrypoints',
    'permissions',
  ].forEach((key) => {
    assert(required.has(key), `tnf-extension-manifest.schema.json: required must include ${key}`);
  });
  assert(
    schema?.properties?.apiVersion?.const === 'tnf.extension/v1',
    'tnf-extension-manifest.schema.json: apiVersion const must be tnf.extension/v1',
  );
  const kinds = schema?.properties?.kind?.enum || [];
  ['loadable-extension', 'external-service', 'form-factor', 'standalone-product'].forEach(
    (kind) => assert(kinds.includes(kind), `tnf-extension-manifest.schema.json: kind enum missing ${kind}`),
  );
}

function main() {
  if (!fs.existsSync(schemaDir)) {
    fail(`Missing schema directory: ${schemaDir}`);
    process.exit(process.exitCode || 1);
  }

  for (const file of requiredFiles) {
    const fullPath = path.join(schemaDir, file);
    if (!fs.existsSync(fullPath)) {
      fail(`Missing required schema: docs/protocols/schemas/${file}`);
    }
  }

  const parsed = {};
  for (const file of requiredFiles) {
    const fullPath = path.join(schemaDir, file);
    if (fs.existsSync(fullPath)) {
      parsed[file] = readJson(fullPath);
      validateCommonSchema(file, parsed[file]);
    }
  }

  validateTwipEnvelope(parsed['twip-envelope.schema.json']);
  validateTwipIdentity(parsed['twip-identity.schema.json']);
  validateMasterCumulativeId(parsed['tnf-master-cumulative-id.schema.json']);
  validateAgentSelfEdit(parsed['tnf-agent-self-edit.schema.json']);
  validateCronGovernance(parsed['tnf-cron-governance.schema.json']);
  validateSessionHandoff(parsed['tnf-session-handoff.schema.json']);
  validateHookChain(parsed['tnf-hook-chain.schema.json']);
  validateExtensionManifest(parsed['tnf-extension-manifest.schema.json']);

  if (process.exitCode) {
    process.exit(process.exitCode);
  }

  console.log('[protocol-schema-gate] OK');
}

main();
