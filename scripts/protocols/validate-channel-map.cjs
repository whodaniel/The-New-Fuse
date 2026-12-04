#!/usr/bin/env node
/**
 * scripts/protocols/validate-channel-map.cjs
 *
 * Protocol conformance gate for TNF User-Level Channel Map (tnf.channel-map.v1).
 * Validates blueprint schema, referential integrity, tier-to-scope coherence,
 * and multi-tenant projection isolation (SUPER_ADMIN_MASTER_DEV, TENANT_ADMIN, STANDARD_USER).
 */

'use strict';

const fs = require('node:fs');
const path = require('node:path');

const REPO_ROOT = path.resolve(__dirname, '..', '..');
const DEFAULT_BLUEPRINT = path.join(REPO_ROOT, 'data/harness/channel-map.super-admin.json');
const DEFAULT_SCHEMA = path.join(REPO_ROOT, 'docs/protocols/schemas/tnf-channel-map.schema.json');

const ACCESS_TIER_RANK = Object.freeze({
  STANDARD_USER: 0,
  TENANT_ADMIN: 1,
  SUPER_ADMIN_MASTER_DEV: 2,
});

const VALID_ACCESS_TIERS = new Set(Object.keys(ACCESS_TIER_RANK));
const VALID_MODALITIES = new Set([
  'ws-federation',
  'mcp-bus',
  'drive-clnp',
  'chrome-dom-actuation',
  'webhook',
  'direct-api',
]);
const VALID_NODE_KINDS = new Set([
  'human',
  'local-cli-agent',
  'cloud-agent',
  'browser-surface',
  'ledger',
]);
const VALID_STATUSES = new Set(['VERIFIED', 'DEGRADED', 'QUARANTINED', 'UNVERIFIED']);
const VALID_TENANT_SCOPES = new Set(['GLOBAL_SYSTEM', 'TENANT_ISOLATED', 'USER_PRIVATE']);
const VALID_GOVERNANCE_POLICIES = new Set([
  'HUMAN_AUTH_REQUIRED',
  'WEIGHTED_INPUT_ONLY',
  'AUTONOMOUS_SAFE',
]);

function isIso8601(value) {
  if (typeof value !== 'string' || !value.trim()) return false;
  return Number.isFinite(Date.parse(value)) && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}/.test(value);
}

function validateBlueprint(blueprint) {
  const errors = [];
  if (!blueprint || typeof blueprint !== 'object') {
    return { ok: false, errors: ['blueprint must be an object'] };
  }
  if (blueprint.schemaVersion !== 'tnf.channel-map.v1') {
    errors.push(`schemaVersion must be "tnf.channel-map.v1" (got ${blueprint.schemaVersion})`);
  }
  if (typeof blueprint.ownerId !== 'string' || !blueprint.ownerId.trim()) {
    errors.push('ownerId must be a non-empty string');
  }
  if (typeof blueprint.tenantId !== 'string' || !blueprint.tenantId.trim()) {
    errors.push('tenantId must be a non-empty string');
  }
  if (!VALID_ACCESS_TIERS.has(blueprint.accessTier)) {
    errors.push(`invalid accessTier: ${blueprint.accessTier}`);
  }

  const nodeIds = new Set();
  if (!Array.isArray(blueprint.nodes)) {
    errors.push('nodes must be an array');
  } else {
    for (const node of blueprint.nodes) {
      if (!node || typeof node.nodeId !== 'string' || !node.nodeId.trim()) {
        errors.push('node missing non-empty nodeId');
        continue;
      }
      if (nodeIds.has(node.nodeId)) errors.push(`duplicate nodeId: ${node.nodeId}`);
      nodeIds.add(node.nodeId);
      if (!VALID_NODE_KINDS.has(node.kind)) errors.push(`invalid node kind on ${node.nodeId}: ${node.kind}`);
      if (!Array.isArray(node.capabilities)) errors.push(`node ${node.nodeId} capabilities must be an array`);
    }
  }

  const edgeIds = new Set();
  if (!Array.isArray(blueprint.edges)) {
    errors.push('edges must be an array');
  } else {
    for (const edge of blueprint.edges) {
      if (!edge || typeof edge.edgeId !== 'string' || !edge.edgeId.trim()) {
        errors.push('edge missing non-empty edgeId');
        continue;
      }
      if (edgeIds.has(edge.edgeId)) errors.push(`duplicate edgeId: ${edge.edgeId}`);
      edgeIds.add(edge.edgeId);
      if (!nodeIds.has(edge.sourceNodeId)) errors.push(`unknown sourceNodeId on ${edge.edgeId}: ${edge.sourceNodeId}`);
      if (!nodeIds.has(edge.targetNodeId)) errors.push(`unknown targetNodeId on ${edge.edgeId}: ${edge.targetNodeId}`);
      if (!VALID_MODALITIES.has(edge.modality)) errors.push(`invalid modality on ${edge.edgeId}: ${edge.modality}`);
      if (edge.direction !== 'unidirectional' && edge.direction !== 'bidirectional') {
        errors.push(`invalid direction on ${edge.edgeId}: ${edge.direction}`);
      }
      if (!VALID_STATUSES.has(edge.status)) errors.push(`invalid status on ${edge.edgeId}: ${edge.status}`);
      if (!VALID_ACCESS_TIERS.has(edge.minAccessTier)) errors.push(`invalid minAccessTier on ${edge.edgeId}: ${edge.minAccessTier}`);
      if (!VALID_TENANT_SCOPES.has(edge.tenantScope)) errors.push(`invalid tenantScope on ${edge.edgeId}: ${edge.tenantScope}`);
      if (!VALID_GOVERNANCE_POLICIES.has(edge.governancePolicy)) {
        errors.push(`invalid governancePolicy on ${edge.edgeId}: ${edge.governancePolicy}`);
      }
      if (!isIso8601(edge.lastVerifiedAt)) errors.push(`invalid lastVerifiedAt on ${edge.edgeId}: ${edge.lastVerifiedAt}`);
      if (edge.tenantScope === 'GLOBAL_SYSTEM' && edge.minAccessTier !== 'SUPER_ADMIN_MASTER_DEV') {
        errors.push(`GLOBAL_SYSTEM edge ${edge.edgeId} must require SUPER_ADMIN_MASTER_DEV`);
      }
      if (edge.tenantScope === 'TENANT_ISOLATED' && edge.minAccessTier === 'STANDARD_USER') {
        errors.push(`TENANT_ISOLATED edge ${edge.edgeId} cannot allow STANDARD_USER`);
      }
    }
  }

  return { ok: errors.length === 0, errors };
}

function isEdgeVisible(edge, blueprintTenantId, blueprintOwnerId, viewer) {
  if (!VALID_ACCESS_TIERS.has(viewer.accessTier)) return false;
  if (ACCESS_TIER_RANK[viewer.accessTier] < ACCESS_TIER_RANK[edge.minAccessTier]) return false;
  if (viewer.accessTier === 'SUPER_ADMIN_MASTER_DEV') return true;
  if (viewer.accessTier === 'TENANT_ADMIN') {
    if (viewer.tenantId !== blueprintTenantId) return false;
    return edge.tenantScope === 'TENANT_ISOLATED' || edge.tenantScope === 'USER_PRIVATE';
  }
  if (viewer.tenantId !== blueprintTenantId || viewer.ownerId !== blueprintOwnerId) return false;
  return edge.tenantScope === 'USER_PRIVATE';
}

function projectForViewer(blueprint, viewer) {
  const edges = blueprint.edges.filter((edge) =>
    isEdgeVisible(edge, blueprint.tenantId, blueprint.ownerId, viewer)
  );
  if (viewer.accessTier === 'SUPER_ADMIN_MASTER_DEV') {
    return { ...blueprint, accessTier: viewer.accessTier, edges };
  }
  const refs = new Set();
  for (const e of edges) {
    refs.add(e.sourceNodeId);
    refs.add(e.targetNodeId);
  }
  return {
    schemaVersion: 'tnf.channel-map.v1',
    ownerId: viewer.ownerId,
    tenantId: viewer.tenantId,
    accessTier: viewer.accessTier,
    nodes: blueprint.nodes.filter((n) => refs.has(n.nodeId)),
    edges,
  };
}

function main() {
  const argv = process.argv.slice(2);
  const targetIdx = argv.indexOf('--file');
  const filePath = targetIdx >= 0 && argv[targetIdx + 1] ? path.resolve(argv[targetIdx + 1]) : DEFAULT_BLUEPRINT;
  const asJson = argv.includes('--json');

  if (!fs.existsSync(DEFAULT_SCHEMA)) {
    console.error(`FAIL missing schema: ${DEFAULT_SCHEMA}`);
    process.exit(1);
  }
  if (!fs.existsSync(filePath)) {
    console.error(`FAIL missing blueprint: ${filePath}`);
    process.exit(1);
  }

  const schema = JSON.parse(fs.readFileSync(DEFAULT_SCHEMA, 'utf8'));
  const blueprint = JSON.parse(fs.readFileSync(filePath, 'utf8'));
  const validation = validateBlueprint(blueprint);

  // Verify multi-tenant projection invariants live against this blueprint
  const tenantProj = projectForViewer(blueprint, {
    accessTier: 'TENANT_ADMIN',
    tenantId: blueprint.tenantId,
    ownerId: 'tenant-admin:probe',
  });
  const stdProj = projectForViewer(blueprint, {
    accessTier: 'STANDARD_USER',
    tenantId: blueprint.tenantId,
    ownerId: blueprint.ownerId,
  });
  const crossTenantProj = projectForViewer(blueprint, {
    accessTier: 'TENANT_ADMIN',
    tenantId: 'other-tenant',
    ownerId: 'other-admin',
  });

  const projectionErrors = [];
  if (tenantProj.edges.some((e) => e.tenantScope === 'GLOBAL_SYSTEM' || e.minAccessTier === 'SUPER_ADMIN_MASTER_DEV')) {
    projectionErrors.push('TENANT_ADMIN projection leaked GLOBAL_SYSTEM or SUPER_ADMIN_MASTER_DEV edge');
  }
  if (stdProj.edges.some((e) => e.tenantScope !== 'USER_PRIVATE' || e.minAccessTier !== 'STANDARD_USER')) {
    projectionErrors.push('STANDARD_USER projection leaked non-USER_PRIVATE edge');
  }
  if (crossTenantProj.edges.length !== 0 || crossTenantProj.nodes.length !== 0) {
    projectionErrors.push('Cross-tenant TENANT_ADMIN projection did not fail closed');
  }

  const allErrors = [...validation.errors, ...projectionErrors];
  const report = {
    ok: allErrors.length === 0,
    schemaId: schema.$id,
    blueprintPath: path.relative(REPO_ROOT, filePath),
    counts: {
      nodes: blueprint.nodes?.length || 0,
      edges: blueprint.edges?.length || 0,
      tenantAdminVisibleEdges: tenantProj.edges.length,
      standardUserVisibleEdges: stdProj.edges.length,
    },
    errors: allErrors,
  };

  if (asJson) {
    console.log(JSON.stringify(report, null, 2));
  } else if (report.ok) {
    console.log(
      `PASS validate-channel-map (${report.counts.nodes} nodes, ${report.counts.edges} edges; tenant_admin=${report.counts.tenantAdminVisibleEdges}, standard_user=${report.counts.standardUserVisibleEdges})`
    );
  } else {
    console.error('FAIL validate-channel-map:\n  - ' + allErrors.join('\n  - '));
  }
  process.exit(report.ok ? 0 : 1);
}

if (require.main === module) main();

module.exports = { validateBlueprint, isEdgeVisible, projectForViewer };
