#!/usr/bin/env node
/**
 * Unit tests for TNF User-Level Channel Map (tnf.channel-map.v1)
 * Covers TypeScript contract parity, multi-tenant projection stripping,
 * cross-tenant fail-closed isolation, and governancePolicy actuation rules.
 */

'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { test } = require('node:test');
const { validateBlueprint, projectForViewer } = require('./validate-channel-map.cjs');

const REPO_ROOT = path.resolve(__dirname, '..', '..');
const SUPER_ADMIN_BP_PATH = path.join(REPO_ROOT, 'data/harness/channel-map.super-admin.json');

test('canonical Super Admin Master Dev blueprint passes validation and contains verified Gemini->Muse Chrome DOM edge', () => {
  const bp = JSON.parse(fs.readFileSync(SUPER_ADMIN_BP_PATH, 'utf8'));
  const res = validateBlueprint(bp);
  assert.equal(res.ok, true, `unexpected errors: ${res.errors.join('; ')}`);

  const edge = bp.edges.find((e) => e.edgeId === 'edge:gemini-cloud->muse-chat:chrome-dom');
  assert.ok(edge, 'expected edge:gemini-cloud->muse-chat:chrome-dom in Super Admin blueprint');
  assert.equal(edge.modality, 'chrome-dom-actuation');
  assert.equal(edge.status, 'VERIFIED');
  assert.equal(edge.minAccessTier, 'SUPER_ADMIN_MASTER_DEV');
  assert.equal(edge.tenantScope, 'GLOBAL_SYSTEM');
  assert.equal(edge.governancePolicy, 'WEIGHTED_INPUT_ONLY');
});

test('multi-tenant projection strips GLOBAL_SYSTEM and cross-tenant edges/nodes cleanly', () => {
  const bp = JSON.parse(fs.readFileSync(SUPER_ADMIN_BP_PATH, 'utf8'));

  // SUPER_ADMIN_MASTER_DEV sees all edges
  const superProj = projectForViewer(bp, {
    accessTier: 'SUPER_ADMIN_MASTER_DEV',
    tenantId: bp.tenantId,
    ownerId: bp.ownerId,
  });
  assert.equal(superProj.edges.length, bp.edges.length);

  // TENANT_ADMIN sees only TENANT_ISOLATED + USER_PRIVATE within same tenant
  const tenantProj = projectForViewer(bp, {
    accessTier: 'TENANT_ADMIN',
    tenantId: bp.tenantId,
    ownerId: 'tenant-admin:other',
  });
  assert.ok(tenantProj.edges.length > 0);
  assert.ok(
    tenantProj.edges.every(
      (e) =>
        (e.tenantScope === 'TENANT_ISOLATED' || e.tenantScope === 'USER_PRIVATE') &&
        e.minAccessTier !== 'SUPER_ADMIN_MASTER_DEV'
    )
  );
  assert.equal(
    tenantProj.edges.some((e) => e.edgeId === 'edge:gemini-cloud->muse-chat:chrome-dom'),
    false
  );
  // System-only nodes must be pruned
  assert.equal(
    tenantProj.nodes.some((n) => n.nodeId === 'cloud-agent:gemini-cloud'),
    false
  );

  // STANDARD_USER sees only USER_PRIVATE for matching tenant + owner
  const stdProj = projectForViewer(bp, {
    accessTier: 'STANDARD_USER',
    tenantId: bp.tenantId,
    ownerId: bp.ownerId,
  });
  assert.ok(stdProj.edges.length > 0);
  assert.ok(stdProj.edges.every((e) => e.tenantScope === 'USER_PRIVATE'));

  // Different standard user in same tenant cannot see another user's USER_PRIVATE edges
  const otherStdProj = projectForViewer(bp, {
    accessTier: 'STANDARD_USER',
    tenantId: bp.tenantId,
    ownerId: 'user:different-person',
  });
  assert.equal(otherStdProj.edges.length, 0);
  assert.equal(otherStdProj.nodes.length, 0);

  // Cross-tenant admin fails closed
  const crossTenantProj = projectForViewer(bp, {
    accessTier: 'TENANT_ADMIN',
    tenantId: 'tenant:foreign',
    ownerId: 'admin:foreign',
  });
  assert.equal(crossTenantProj.edges.length, 0);
  assert.equal(crossTenantProj.nodes.length, 0);
});

test('validator rejects GLOBAL_SYSTEM edge downgraded below SUPER_ADMIN_MASTER_DEV and unknown node references', () => {
  const bad = {
    schemaVersion: 'tnf.channel-map.v1',
    ownerId: 'u1',
    tenantId: 't1',
    accessTier: 'SUPER_ADMIN_MASTER_DEV',
    nodes: [{ nodeId: 'n1', kind: 'human', capabilities: [] }],
    edges: [
      {
        edgeId: 'bad-edge',
        sourceNodeId: 'n1',
        targetNodeId: 'missing-node',
        modality: 'chrome-dom-actuation',
        direction: 'unidirectional',
        status: 'VERIFIED',
        minAccessTier: 'STANDARD_USER',
        tenantScope: 'GLOBAL_SYSTEM',
        governancePolicy: 'WEIGHTED_INPUT_ONLY',
        lastVerifiedAt: '2026-12-01T16:42:00Z',
      },
    ],
  };
  const res = validateBlueprint(bad);
  assert.equal(res.ok, false);
  assert.ok(res.errors.some((e) => e.includes('unknown targetNodeId')));
  assert.ok(res.errors.some((e) => e.includes('GLOBAL_SYSTEM')));
});

test('TypeScript primitive evaluateEdgeActuation enforces WEIGHTED_INPUT_ONLY, HUMAN_AUTH_REQUIRED, and QUARANTINED', async () => {
  const modPath = path.join(REPO_ROOT, 'packages/relay-core/src/contracts/user-channel-map.ts');
  const mod = await import(`file://${modPath}`);
  const bp = JSON.parse(fs.readFileSync(SUPER_ADMIN_BP_PATH, 'utf8'));
  const chromeEdge = bp.edges.find((e) => e.edgeId === 'edge:gemini-cloud->muse-chat:chrome-dom');

  // WEIGHTED_INPUT_ONLY allows weighted_input for SUPER_ADMIN_MASTER_DEV
  const weighted = mod.evaluateEdgeActuation(chromeEdge, {
    accessTier: 'SUPER_ADMIN_MASTER_DEV',
    tenantId: bp.tenantId,
    ownerId: bp.ownerId,
    blueprintTenantId: bp.tenantId,
    blueprintOwnerId: bp.ownerId,
    actionKind: 'weighted_input',
  });
  assert.equal(weighted.allowed, true);

  // WEIGHTED_INPUT_ONLY blocks autonomous_order without humanAuthorized
  const blockedAuto = mod.evaluateEdgeActuation(chromeEdge, {
    accessTier: 'SUPER_ADMIN_MASTER_DEV',
    tenantId: bp.tenantId,
    ownerId: bp.ownerId,
    blueprintTenantId: bp.tenantId,
    blueprintOwnerId: bp.ownerId,
    actionKind: 'autonomous_order',
    humanAuthorized: false,
  });
  assert.equal(blockedAuto.allowed, false);

  // WEIGHTED_INPUT_ONLY permits autonomous_order with explicit humanAuthorized=true
  const approvedAuto = mod.evaluateEdgeActuation(chromeEdge, {
    accessTier: 'SUPER_ADMIN_MASTER_DEV',
    tenantId: bp.tenantId,
    ownerId: bp.ownerId,
    blueprintTenantId: bp.tenantId,
    blueprintOwnerId: bp.ownerId,
    actionKind: 'autonomous_order',
    humanAuthorized: true,
  });
  assert.equal(approvedAuto.allowed, true);

  // TENANT_ADMIN denied on SUPER_ADMIN_MASTER_DEV / GLOBAL_SYSTEM edge
  const deniedTenant = mod.evaluateEdgeActuation(chromeEdge, {
    accessTier: 'TENANT_ADMIN',
    tenantId: bp.tenantId,
    ownerId: 'tenant-admin',
    blueprintTenantId: bp.tenantId,
    blueprintOwnerId: bp.ownerId,
    actionKind: 'weighted_input',
  });
  assert.equal(deniedTenant.allowed, false);

  // QUARANTINED edge blocks actuation even for SUPER_ADMIN_MASTER_DEV
  const quarantined = mod.evaluateEdgeActuation(
    { ...chromeEdge, status: 'QUARANTINED' },
    {
      accessTier: 'SUPER_ADMIN_MASTER_DEV',
      tenantId: bp.tenantId,
      ownerId: bp.ownerId,
      blueprintTenantId: bp.tenantId,
      blueprintOwnerId: bp.ownerId,
      actionKind: 'weighted_input',
      humanAuthorized: true,
    }
  );
  assert.equal(quarantined.allowed, false);
});
