/**
 * Protocol Primitive: User-Level Channel Map (DACC-v1 / Multi-Tenant)
 * Schema: tnf.channel-map.v1
 *
 * Canonical multi-tenant channel topology and RBAC/ABAC projection primitive
 * across SUPER_ADMIN_MASTER_DEV, TENANT_ADMIN, and STANDARD_USER access tiers.
 */

export type AccessTier = 'SUPER_ADMIN_MASTER_DEV' | 'TENANT_ADMIN' | 'STANDARD_USER';

export type TransportModality =
  | 'ws-federation'
  | 'mcp-bus'
  | 'drive-clnp'
  | 'chrome-dom-actuation'
  | 'webhook'
  | 'direct-api';

export type ChannelNodeKind =
  | 'human'
  | 'local-cli-agent'
  | 'cloud-agent'
  | 'browser-surface'
  | 'ledger';

export type ChannelEdgeStatus = 'VERIFIED' | 'DEGRADED' | 'QUARANTINED' | 'UNVERIFIED';

export type ChannelTenantScope = 'GLOBAL_SYSTEM' | 'TENANT_ISOLATED' | 'USER_PRIVATE';

export type ChannelGovernancePolicy =
  | 'HUMAN_AUTH_REQUIRED'
  | 'WEIGHTED_INPUT_ONLY'
  | 'AUTONOMOUS_SAFE';

export interface ChannelNode {
  nodeId: string;
  kind: ChannelNodeKind;
  capabilities: string[];
  label?: string;
}

export interface ChannelEdge {
  edgeId: string;
  sourceNodeId: string;
  targetNodeId: string;
  modality: TransportModality;
  direction: 'unidirectional' | 'bidirectional';
  status: ChannelEdgeStatus;
  minAccessTier: AccessTier;
  tenantScope: ChannelTenantScope;
  governancePolicy: ChannelGovernancePolicy;
  lastVerifiedAt: string; // ISO-8601
  notes?: string;
}

export interface UserChannelMapBlueprint {
  schemaVersion: 'tnf.channel-map.v1';
  ownerId: string;
  tenantId: string;
  accessTier: AccessTier;
  nodes: ChannelNode[];
  edges: ChannelEdge[];
}

export interface ChannelMapViewerContext {
  accessTier: AccessTier;
  tenantId: string;
  ownerId: string;
}

export interface ChannelMapValidationResult {
  ok: boolean;
  errors: string[];
}

export type EdgeActuationKind = 'observe' | 'weighted_input' | 'autonomous_order';

export interface EdgeActuationRequest extends ChannelMapViewerContext {
  blueprintTenantId: string;
  blueprintOwnerId: string;
  actionKind: EdgeActuationKind;
  humanAuthorized?: boolean;
}

export interface EdgeActuationDecision {
  allowed: boolean;
  reason: string;
}

export const ACCESS_TIER_RANK: Readonly<Record<AccessTier, number>> = Object.freeze({
  STANDARD_USER: 0,
  TENANT_ADMIN: 1,
  SUPER_ADMIN_MASTER_DEV: 2,
});

const VALID_ACCESS_TIERS = new Set<AccessTier>([
  'SUPER_ADMIN_MASTER_DEV',
  'TENANT_ADMIN',
  'STANDARD_USER',
]);

const VALID_MODALITIES = new Set<TransportModality>([
  'ws-federation',
  'mcp-bus',
  'drive-clnp',
  'chrome-dom-actuation',
  'webhook',
  'direct-api',
]);

const VALID_NODE_KINDS = new Set<ChannelNodeKind>([
  'human',
  'local-cli-agent',
  'cloud-agent',
  'browser-surface',
  'ledger',
]);

const VALID_STATUSES = new Set<ChannelEdgeStatus>([
  'VERIFIED',
  'DEGRADED',
  'QUARANTINED',
  'UNVERIFIED',
]);

const VALID_TENANT_SCOPES = new Set<ChannelTenantScope>([
  'GLOBAL_SYSTEM',
  'TENANT_ISOLATED',
  'USER_PRIVATE',
]);

const VALID_GOVERNANCE_POLICIES = new Set<ChannelGovernancePolicy>([
  'HUMAN_AUTH_REQUIRED',
  'WEIGHTED_INPUT_ONLY',
  'AUTONOMOUS_SAFE',
]);

function isIso8601(value: unknown): boolean {
  if (typeof value !== 'string' || !value.trim()) return false;
  const parsed = Date.parse(value);
  return Number.isFinite(parsed) && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}/.test(value);
}

/**
 * Validate structural integrity, enums, referential integrity, and tier/scope invariants.
 */
export function validateChannelMapBlueprint(
  blueprint: UserChannelMapBlueprint
): ChannelMapValidationResult {
  const errors: string[] = [];
  if (!blueprint || typeof blueprint !== 'object') {
    return { ok: false, errors: ['blueprint must be an object'] };
  }
  if (blueprint.schemaVersion !== 'tnf.channel-map.v1') {
    errors.push(
      `schemaVersion must be "tnf.channel-map.v1" (got ${String(blueprint.schemaVersion)})`
    );
  }
  if (!blueprint.ownerId || typeof blueprint.ownerId !== 'string') {
    errors.push('ownerId must be a non-empty string');
  }
  if (!blueprint.tenantId || typeof blueprint.tenantId !== 'string') {
    errors.push('tenantId must be a non-empty string');
  }
  if (!VALID_ACCESS_TIERS.has(blueprint.accessTier)) {
    errors.push(`invalid blueprint accessTier: ${String(blueprint.accessTier)}`);
  }

  const nodeIds = new Set<string>();
  if (!Array.isArray(blueprint.nodes)) {
    errors.push('nodes must be an array');
  } else {
    for (const node of blueprint.nodes) {
      if (!node || typeof node.nodeId !== 'string' || !node.nodeId.trim()) {
        errors.push('node missing non-empty nodeId');
        continue;
      }
      if (nodeIds.has(node.nodeId)) {
        errors.push(`duplicate nodeId: ${node.nodeId}`);
      }
      nodeIds.add(node.nodeId);
      if (!VALID_NODE_KINDS.has(node.kind)) {
        errors.push(`node ${node.nodeId} has invalid kind: ${String(node.kind)}`);
      }
      if (!Array.isArray(node.capabilities)) {
        errors.push(`node ${node.nodeId} capabilities must be an array`);
      }
    }
  }

  const edgeIds = new Set<string>();
  if (!Array.isArray(blueprint.edges)) {
    errors.push('edges must be an array');
  } else {
    for (const edge of blueprint.edges) {
      if (!edge || typeof edge.edgeId !== 'string' || !edge.edgeId.trim()) {
        errors.push('edge missing non-empty edgeId');
        continue;
      }
      if (edgeIds.has(edge.edgeId)) {
        errors.push(`duplicate edgeId: ${edge.edgeId}`);
      }
      edgeIds.add(edge.edgeId);
      if (!nodeIds.has(edge.sourceNodeId)) {
        errors.push(`edge ${edge.edgeId} references unknown sourceNodeId: ${edge.sourceNodeId}`);
      }
      if (!nodeIds.has(edge.targetNodeId)) {
        errors.push(`edge ${edge.edgeId} references unknown targetNodeId: ${edge.targetNodeId}`);
      }
      if (!VALID_MODALITIES.has(edge.modality)) {
        errors.push(`edge ${edge.edgeId} has invalid modality: ${String(edge.modality)}`);
      }
      if (edge.direction !== 'unidirectional' && edge.direction !== 'bidirectional') {
        errors.push(`edge ${edge.edgeId} has invalid direction: ${String(edge.direction)}`);
      }
      if (!VALID_STATUSES.has(edge.status)) {
        errors.push(`edge ${edge.edgeId} has invalid status: ${String(edge.status)}`);
      }
      if (!VALID_ACCESS_TIERS.has(edge.minAccessTier)) {
        errors.push(`edge ${edge.edgeId} has invalid minAccessTier: ${String(edge.minAccessTier)}`);
      }
      if (!VALID_TENANT_SCOPES.has(edge.tenantScope)) {
        errors.push(`edge ${edge.edgeId} has invalid tenantScope: ${String(edge.tenantScope)}`);
      }
      if (!VALID_GOVERNANCE_POLICIES.has(edge.governancePolicy)) {
        errors.push(
          `edge ${edge.edgeId} has invalid governancePolicy: ${String(edge.governancePolicy)}`
        );
      }
      if (!isIso8601(edge.lastVerifiedAt)) {
        errors.push(
          `edge ${edge.edgeId} has invalid ISO-8601 lastVerifiedAt: ${String(edge.lastVerifiedAt)}`
        );
      }
      // Tier-to-scope coherence invariant (fail-closed)
      if (edge.tenantScope === 'GLOBAL_SYSTEM' && edge.minAccessTier !== 'SUPER_ADMIN_MASTER_DEV') {
        errors.push(
          `edge ${edge.edgeId} is GLOBAL_SYSTEM and must require minAccessTier=SUPER_ADMIN_MASTER_DEV`
        );
      }
      if (edge.tenantScope === 'TENANT_ISOLATED' && edge.minAccessTier === 'STANDARD_USER') {
        errors.push(
          `edge ${edge.edgeId} is TENANT_ISOLATED and cannot declare minAccessTier=STANDARD_USER`
        );
      }
    }
  }

  return { ok: errors.length === 0, errors };
}

/**
 * Determine whether a single edge is visible under multi-tenant RBAC/ABAC rules.
 */
export function isEdgeVisibleToViewer(
  edge: ChannelEdge,
  blueprintTenantId: string,
  blueprintOwnerId: string,
  viewer: ChannelMapViewerContext
): boolean {
  if (!VALID_ACCESS_TIERS.has(viewer.accessTier)) return false;

  // Minimum access tier gate
  if (ACCESS_TIER_RANK[viewer.accessTier] < ACCESS_TIER_RANK[edge.minAccessTier]) {
    return false;
  }

  if (viewer.accessTier === 'SUPER_ADMIN_MASTER_DEV') {
    return true;
  }

  if (viewer.accessTier === 'TENANT_ADMIN') {
    if (viewer.tenantId !== blueprintTenantId) return false;
    return edge.tenantScope === 'TENANT_ISOLATED' || edge.tenantScope === 'USER_PRIVATE';
  }

  // STANDARD_USER: strictly USER_PRIVATE within matching tenant & owner
  if (viewer.tenantId !== blueprintTenantId || viewer.ownerId !== blueprintOwnerId) {
    return false;
  }
  return edge.tenantScope === 'USER_PRIVATE';
}

/**
 * Project a UserChannelMapBlueprint for a viewer, stripping unauthorized edges
 * and pruning unreferenced system/cross-tenant nodes at projection time.
 */
export function projectChannelMapForViewer(
  blueprint: UserChannelMapBlueprint,
  viewer: ChannelMapViewerContext
): UserChannelMapBlueprint {
  const visibleEdges = blueprint.edges.filter((edge) =>
    isEdgeVisibleToViewer(edge, blueprint.tenantId, blueprint.ownerId, viewer)
  );

  if (viewer.accessTier === 'SUPER_ADMIN_MASTER_DEV') {
    return {
      schemaVersion: 'tnf.channel-map.v1',
      ownerId: blueprint.ownerId,
      tenantId: blueprint.tenantId,
      accessTier: viewer.accessTier,
      nodes: blueprint.nodes.map((n) => ({ ...n, capabilities: [...n.capabilities] })),
      edges: visibleEdges.map((e) => ({ ...e })),
    };
  }

  const referencedNodeIds = new Set<string>();
  for (const edge of visibleEdges) {
    referencedNodeIds.add(edge.sourceNodeId);
    referencedNodeIds.add(edge.targetNodeId);
  }

  const visibleNodes = blueprint.nodes
    .filter((node) => referencedNodeIds.has(node.nodeId))
    .map((n) => ({ ...n, capabilities: [...n.capabilities] }));

  return {
    schemaVersion: 'tnf.channel-map.v1',
    ownerId: viewer.ownerId,
    tenantId: viewer.tenantId,
    accessTier: viewer.accessTier,
    nodes: visibleNodes,
    edges: visibleEdges.map((e) => ({ ...e })),
  };
}

/**
 * Evaluate whether an edge actuation is authorized under RBAC/ABAC, edge status,
 * and governancePolicy (fail-closed).
 */
export function evaluateEdgeActuation(
  edge: ChannelEdge,
  req: EdgeActuationRequest
): EdgeActuationDecision {
  if (!isEdgeVisibleToViewer(edge, req.blueprintTenantId, req.blueprintOwnerId, req)) {
    return {
      allowed: false,
      reason: `denied: viewer tier=${req.accessTier} tenant=${req.tenantId} cannot access edge ${edge.edgeId}`,
    };
  }

  if (req.actionKind === 'observe') {
    return { allowed: true, reason: 'observe allowed within viewer projection' };
  }

  if (edge.status === 'QUARANTINED' || edge.status === 'UNVERIFIED') {
    return {
      allowed: false,
      reason: `denied: edge ${edge.edgeId} has status=${edge.status}`,
    };
  }

  if (edge.governancePolicy === 'HUMAN_AUTH_REQUIRED') {
    if (req.humanAuthorized === true) {
      return { allowed: true, reason: 'allowed with explicit human operator authorization' };
    }
    return {
      allowed: false,
      reason: `denied: edge ${edge.edgeId} requires HUMAN_AUTH_REQUIRED`,
    };
  }

  if (edge.governancePolicy === 'WEIGHTED_INPUT_ONLY') {
    if (req.actionKind === 'weighted_input') {
      return { allowed: true, reason: 'weighted input allowed under WEIGHTED_INPUT_ONLY' };
    }
    if (req.actionKind === 'autonomous_order' && req.humanAuthorized === true) {
      return {
        allowed: true,
        reason: 'autonomous order escalated with explicit human operator authorization',
      };
    }
    return {
      allowed: false,
      reason: `denied: edge ${edge.edgeId} is WEIGHTED_INPUT_ONLY; autonomous orders require explicit human operator authorization`,
    };
  }

  // AUTONOMOUS_SAFE
  if (edge.status !== 'VERIFIED') {
    return {
      allowed: false,
      reason: `denied: AUTONOMOUS_SAFE actuation requires status=VERIFIED (got ${edge.status})`,
    };
  }
  return { allowed: true, reason: 'allowed under AUTONOMOUS_SAFE on VERIFIED edge' };
}
