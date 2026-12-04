import { randomUUID } from 'crypto';
import { sql } from 'drizzle-orm';

export interface LegacyAgentDbClient {
  execute: (query: any) => Promise<any>;
}

interface LegacyAgentTableMeta {
  userCol: 'userId' | 'user_id' | null;
  systemPromptCol: 'systemPrompt' | 'system_prompt' | null;
  avatarCol: 'avatarUrl' | 'avatar_url' | null;
  createdCol: 'createdAt' | 'created_at' | null;
  updatedCol: 'updatedAt' | 'updated_at' | null;
  deletedCol: 'deletedAt' | 'deleted_at' | null;
  lastActiveCol: 'lastActiveAt' | 'last_active_at' | 'lastActive' | null;
  hasMetadata: boolean;
  hasConfig: boolean;
  capabilitiesUdt: string | null;
  statusLabels: string[];
  typeLabels: string[];
}

const LEGACY_AGENT_ERROR_CODES = new Set(['42703', '42P01', '22P02']);
const metaCache = new WeakMap<object, Promise<LegacyAgentTableMeta>>();

function extractErrorCode(error: unknown): string | undefined {
  if (!error || typeof error !== 'object') return undefined;
  const err = error as Record<string, any>;
  if (typeof err.code === 'string') return err.code;
  if (err.cause && typeof err.cause === 'object' && typeof err.cause.code === 'string') {
    return err.cause.code;
  }
  return undefined;
}

function extractErrorMessage(error: unknown): string {
  if (error instanceof Error) {
    const causeMsg =
      (error as any).cause instanceof Error ? ` ${(error as any).cause.message}` : '';
    return `${error.message}${causeMsg}`;
  }
  return String(error ?? '');
}

function extractRows<T = Record<string, any>>(result: any): T[] {
  if (Array.isArray(result)) return result as T[];
  if (result && Array.isArray(result.rows)) return result.rows as T[];
  return [];
}

function toOptionalDate(value: unknown): Date | null {
  if (value === null || value === undefined || value === '') return null;
  if (value instanceof Date) return Number.isNaN(value.getTime()) ? null : value;
  const parsed = new Date(value as string | number);
  return Number.isNaN(parsed.getTime()) ? null : parsed;
}

function parseJsonObject(value: unknown): Record<string, unknown> | undefined {
  if (!value) return undefined;
  if (typeof value === 'string') {
    try {
      const parsed = JSON.parse(value);
      return parsed && typeof parsed === 'object' && !Array.isArray(parsed)
        ? (parsed as Record<string, unknown>)
        : undefined;
    } catch {
      return undefined;
    }
  }
  if (typeof value === 'object' && !Array.isArray(value)) {
    return value as Record<string, unknown>;
  }
  return undefined;
}

/**
 * Detect PostgreSQL errors caused by querying Drizzle `snake_case` / `uuid` agent
 * columns or companion tables against legacy Prisma/camelCase `agents` tables.
 */
export function isLegacyAgentSchemaError(error: unknown): boolean {
  const code = extractErrorCode(error);
  if (code && LEGACY_AGENT_ERROR_CODES.has(code)) {
    return true;
  }

  const message = extractErrorMessage(error);
  return (
    /column\s+["'`]?[a-zA-Z0-9_.]+["'`]?\s+does not exist/i.test(message) ||
    /relation\s+["'`]?[a-zA-Z0-9_.]+["'`]?\s+does not exist/i.test(message) ||
    /invalid input syntax for type uuid/i.test(message)
  );
}

/**
 * Normalize a legacy Prisma/camelCase or mixed `agents` row into the shape expected by
 * modern `AgentService` callers.
 */
export function mapLegacyAgentRow(
  row: Record<string, any> | null | undefined
): Record<string, any> | null {
  if (!row || typeof row !== 'object') return null;

  const createdAt = toOptionalDate(row.createdAt ?? row.created_at) ?? new Date(0);
  const updatedAt = toOptionalDate(row.updatedAt ?? row.updated_at) ?? createdAt;
  const lastActiveAt = toOptionalDate(row.lastActiveAt ?? row.last_active_at ?? row.lastActive);
  const deletedAt = toOptionalDate(row.deletedAt ?? row.deleted_at);
  const metadata = parseJsonObject(row.metadata);

  let capabilities: string[] = [];
  if (Array.isArray(row.capabilities)) {
    capabilities = row.capabilities.map((c: unknown) => String(c));
  } else if (typeof row.capabilities === 'string') {
    try {
      const parsed = JSON.parse(row.capabilities);
      if (Array.isArray(parsed)) capabilities = parsed.map((c: unknown) => String(c));
    } catch {
      capabilities = [];
    }
  }

  return {
    ...row,
    systemPrompt: row.systemPrompt ?? row.system_prompt ?? undefined,
    avatarUrl: row.avatarUrl ?? row.avatar_url ?? undefined,
    userId: row.userId ?? row.user_id ?? (metadata?.ownerUserId as string | undefined) ?? undefined,
    config: parseJsonObject(row.config) ?? row.config ?? {},
    capabilities,
    metadata,
    lastActiveAt: lastActiveAt ?? createdAt,
    createdAt,
    updatedAt,
    deletedAt,
  };
}

async function inspectLegacyAgentTableMeta(
  client: LegacyAgentDbClient
): Promise<LegacyAgentTableMeta> {
  const colRes = await client.execute(sql`
    SELECT column_name, udt_name
    FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'agents'
  `);
  const cols = new Map<string, string>();
  for (const row of extractRows<{ column_name: string; udt_name: string }>(colRes)) {
    if (row?.column_name) {
      cols.set(row.column_name, String(row.udt_name || ''));
    }
  }

  let statusLabels: string[] = [];
  let typeLabels: string[] = [];
  try {
    const enumRes = await client.execute(sql`
      SELECT t.typname, e.enumlabel
      FROM pg_type t
      JOIN pg_enum e ON t.oid = e.enumtypid
      WHERE t.typname IN ('AgentStatus', 'AgentType')
      ORDER BY e.enumsortorder
    `);
    for (const row of extractRows<{ typname: string; enumlabel: string }>(enumRes)) {
      if (row.typname === 'AgentStatus') statusLabels.push(row.enumlabel);
      if (row.typname === 'AgentType') typeLabels.push(row.enumlabel);
    }
  } catch {
    statusLabels = [];
    typeLabels = [];
  }

  return {
    userCol: cols.has('userId') ? 'userId' : cols.has('user_id') ? 'user_id' : null,
    systemPromptCol: cols.has('systemPrompt')
      ? 'systemPrompt'
      : cols.has('system_prompt')
        ? 'system_prompt'
        : null,
    avatarCol: cols.has('avatarUrl') ? 'avatarUrl' : cols.has('avatar_url') ? 'avatar_url' : null,
    createdCol: cols.has('createdAt') ? 'createdAt' : cols.has('created_at') ? 'created_at' : null,
    updatedCol: cols.has('updatedAt') ? 'updatedAt' : cols.has('updated_at') ? 'updated_at' : null,
    deletedCol: cols.has('deletedAt') ? 'deletedAt' : cols.has('deleted_at') ? 'deleted_at' : null,
    lastActiveCol: cols.has('lastActiveAt')
      ? 'lastActiveAt'
      : cols.has('last_active_at')
        ? 'last_active_at'
        : cols.has('lastActive')
          ? 'lastActive'
          : null,
    hasMetadata: cols.has('metadata'),
    hasConfig: cols.has('config'),
    capabilitiesUdt: cols.get('capabilities') ?? null,
    statusLabels,
    typeLabels,
  };
}

export function getLegacyAgentTableMeta(
  client: LegacyAgentDbClient
): Promise<LegacyAgentTableMeta> {
  if (!client || typeof client !== 'object') {
    return inspectLegacyAgentTableMeta(client);
  }
  let cached = metaCache.get(client);
  if (!cached) {
    cached = inspectLegacyAgentTableMeta(client).catch((err) => {
      metaCache.delete(client);
      throw err;
    });
    metaCache.set(client, cached);
  }
  return cached;
}

function userColExpr(col: LegacyAgentTableMeta['userCol']) {
  return col === 'userId' ? sql.raw('"userId"') : sql.raw('user_id');
}

function deletedClause(col: LegacyAgentTableMeta['deletedCol']) {
  if (col === 'deletedAt') return sql.raw('"deletedAt" IS NULL');
  if (col === 'deleted_at') return sql.raw('deleted_at IS NULL');
  return sql.raw('TRUE');
}

function orderByCreatedDesc(col: LegacyAgentTableMeta['createdCol']) {
  if (col === 'createdAt') return sql.raw('"createdAt" DESC');
  if (col === 'created_at') return sql.raw('created_at DESC');
  return sql.raw('id DESC');
}

function ownerPredicate(meta: LegacyAgentTableMeta, userId: string) {
  if (!meta.userCol) {
    return meta.hasMetadata ? sql`(metadata->>'ownerUserId' = ${userId})` : sql`FALSE`;
  }
  const col = userColExpr(meta.userCol);
  if (meta.hasMetadata) {
    return sql`(${col}::text = ${userId} OR metadata->>'ownerUserId' = ${userId})`;
  }
  return sql`${col}::text = ${userId}`;
}

export async function queryLegacyAgentsPaginated(
  client: LegacyAgentDbClient,
  userId: string,
  page = 1,
  limit = 50
): Promise<{ data: Record<string, any>[]; total: number }> {
  const meta = await getLegacyAgentTableMeta(client);
  const offset = Math.max(0, (page - 1) * limit);
  const ownerWhere = ownerPredicate(meta, userId);
  const notDeleted = deletedClause(meta.deletedCol);
  const orderBy = orderByCreatedDesc(meta.createdCol);

  const [rowsRes, countRes] = await Promise.all([
    client.execute(sql`
      SELECT *
      FROM agents
      WHERE ${ownerWhere} AND ${notDeleted}
      ORDER BY ${orderBy}
      LIMIT ${limit} OFFSET ${offset}
    `),
    client.execute(sql`
      SELECT cast(count(*) as integer) as count
      FROM agents
      WHERE ${ownerWhere} AND ${notDeleted}
    `),
  ]);

  const data = extractRows(rowsRes)
    .map((row) => mapLegacyAgentRow(row))
    .filter((row): row is Record<string, any> => row !== null);
  const countRows = extractRows<{ count: number }>(countRes);
  return { data, total: Number(countRows[0]?.count ?? data.length) };
}

export async function queryLegacyAgentsAll(
  client: LegacyAgentDbClient,
  userId: string,
  limit = 100
): Promise<Record<string, any>[]> {
  const { data } = await queryLegacyAgentsPaginated(client, userId, 1, limit);
  return data;
}

export async function queryLegacyAgentsActive(
  client: LegacyAgentDbClient,
  userId: string
): Promise<Record<string, any>[]> {
  const meta = await getLegacyAgentTableMeta(client);
  const ownerWhere = ownerPredicate(meta, userId);
  const notDeleted = deletedClause(meta.deletedCol);
  const orderBy = orderByCreatedDesc(meta.createdCol);

  const res = await client.execute(sql`
    SELECT *
    FROM agents
    WHERE ${ownerWhere}
      AND ${notDeleted}
      AND status::text = 'ACTIVE'
    ORDER BY ${orderBy}
  `);
  return extractRows(res)
    .map((row) => mapLegacyAgentRow(row))
    .filter((row): row is Record<string, any> => row !== null);
}

export async function searchLegacyAgents(
  client: LegacyAgentDbClient,
  userId: string,
  query: string,
  limit = 50
): Promise<Record<string, any>[]> {
  const meta = await getLegacyAgentTableMeta(client);
  const ownerWhere = ownerPredicate(meta, userId);
  const notDeleted = deletedClause(meta.deletedCol);
  const orderBy = orderByCreatedDesc(meta.createdCol);
  const pattern = `%${query}%`;

  const res = await client.execute(sql`
    SELECT *
    FROM agents
    WHERE ${ownerWhere}
      AND ${notDeleted}
      AND (name ILIKE ${pattern} OR coalesce(description, '') ILIKE ${pattern})
    ORDER BY ${orderBy}
    LIMIT ${limit}
  `);
  return extractRows(res)
    .map((row) => mapLegacyAgentRow(row))
    .filter((row): row is Record<string, any> => row !== null);
}

export async function queryLegacyAgentById(
  client: LegacyAgentDbClient,
  id: string,
  userId: string
): Promise<Record<string, any> | null> {
  const meta = await getLegacyAgentTableMeta(client);
  const ownerWhere = ownerPredicate(meta, userId);
  const notDeleted = deletedClause(meta.deletedCol);

  const res = await client.execute(sql`
    SELECT *
    FROM agents
    WHERE id::text = ${id}
      AND ${ownerWhere}
      AND ${notDeleted}
    LIMIT 1
  `);
  const rows = extractRows(res);
  return rows.length > 0 ? mapLegacyAgentRow(rows[0]) : null;
}

export async function queryLegacyAgentsSystemAll(
  client: LegacyAgentDbClient,
  limit = 500
): Promise<Record<string, any>[]> {
  const meta = await getLegacyAgentTableMeta(client);
  const notDeleted = deletedClause(meta.deletedCol);
  const orderBy = orderByCreatedDesc(meta.createdCol);

  const res = await client.execute(sql`
    SELECT *
    FROM agents
    WHERE ${notDeleted}
    ORDER BY ${orderBy}
    LIMIT ${limit}
  `);
  return extractRows(res)
    .map((row) => mapLegacyAgentRow(row))
    .filter((row): row is Record<string, any> => row !== null);
}

export async function queryLegacyStatusCounts(
  client: LegacyAgentDbClient
): Promise<Array<{ status: string; count: number }>> {
  const meta = await getLegacyAgentTableMeta(client);
  const notDeleted = deletedClause(meta.deletedCol);

  const res = await client.execute(sql`
    SELECT status::text as status, cast(count(*) as integer) as count
    FROM agents
    WHERE ${notDeleted}
    GROUP BY status
  `);
  return extractRows<{ status: string; count: number }>(res).map((r) => ({
    status: String(r.status || 'UNKNOWN'),
    count: Number(r.count ?? 0),
  }));
}

function resolveLegacyStatus(requested: string | undefined, allowed: string[]): string {
  const raw = String(requested || 'IDLE').toUpperCase();
  if (!allowed.length || allowed.includes(raw)) return raw;
  if ((raw === 'INACTIVE' || raw === 'PAUSED') && allowed.includes('IDLE')) return 'IDLE';
  if (raw === 'ACTIVE' && allowed.includes('IDLE')) return 'IDLE';
  if (raw === 'OFFLINE' && allowed.includes('INACTIVE')) return 'INACTIVE';
  return allowed[0] || 'IDLE';
}

function resolveLegacyType(requested: string | undefined, allowed: string[]): string {
  const raw = String(requested || 'GENERIC').toUpperCase();
  if (!allowed.length || allowed.includes(raw)) return raw;
  if ((raw === 'CHAT' || raw === 'CONVERSATIONAL') && allowed.includes('COMMUNICATOR')) {
    return 'COMMUNICATOR';
  }
  if ((raw === 'CODE' || raw === 'CODE_GENERATION') && allowed.includes('CODER')) {
    return 'CODER';
  }
  if ((raw === 'RESEARCH' || raw === 'ANALYTICS') && allowed.includes('ANALYZER')) {
    return 'ANALYZER';
  }
  if ((raw === 'ORCHESTRATOR' || raw === 'WORKFLOW') && allowed.includes('COORDINATOR')) {
    return 'COORDINATOR';
  }
  if (allowed.includes('GENERIC')) return 'GENERIC';
  return allowed[0] || 'GENERIC';
}

export async function createLegacyAgent(
  client: LegacyAgentDbClient,
  input: {
    id?: string;
    name: string;
    type?: string;
    status?: string;
    description?: string;
    systemPrompt?: string;
    capabilities?: string[];
    config?: Record<string, unknown>;
    provider?: string;
    userId: string;
    metadata?: Record<string, unknown> | null;
  }
): Promise<Record<string, any> | null> {
  const meta = await getLegacyAgentTableMeta(client);
  const id = input.id || `agent_${randomUUID().replace(/-/g, '').slice(0, 16)}`;
  const typeVal = resolveLegacyType(input.type, meta.typeLabels);
  const statusVal = resolveLegacyStatus(input.status, meta.statusLabels);
  const capabilities = Array.isArray(input.capabilities) ? input.capabilities.map(String) : [];
  const metadata = {
    ...(input.metadata || {}),
    ownerUserId: input.userId,
  };

  let fkUserId: string | null = input.userId;
  if (meta.userCol) {
    try {
      const userCheck = await client.execute(
        sql`SELECT id::text as id FROM users WHERE id::text = ${input.userId} LIMIT 1`
      );
      if (extractRows(userCheck).length === 0) {
        fkUserId = null;
      }
    } catch {
      fkUserId = null;
    }
  }

  const now = new Date();
  const isTextArray = meta.capabilitiesUdt === '_text' || meta.capabilitiesUdt === 'ARRAY';
  const capabilitiesSql = isTextArray
    ? capabilities.length === 0
      ? sql`ARRAY[]::text[]`
      : sql`ARRAY[${sql.join(
          capabilities.map((c) => sql`${c}`),
          sql`, `
        )}]::text[]`
    : sql`${JSON.stringify(capabilities)}::jsonb`;

  if (meta.userCol === 'userId') {
    const res = await client.execute(sql`
      INSERT INTO agents (
        id, name, description, status, capabilities, provider,
        ${meta.lastActiveCol === 'lastActive' ? sql.raw('"lastActive", ') : sql.raw('')}
        ${meta.hasMetadata ? sql.raw('metadata, ') : sql.raw('')}
        "createdAt", "updatedAt", "userId", type
        ${meta.systemPromptCol === 'systemPrompt' ? sql.raw(', "systemPrompt"') : sql.raw('')}
        ${meta.hasConfig ? sql.raw(', config') : sql.raw('')}
      )
      VALUES (
        ${id}, ${input.name}, ${input.description ?? null}, ${statusVal}::"AgentStatus",
        ${capabilitiesSql}, ${input.provider || 'default'},
        ${meta.lastActiveCol === 'lastActive' ? sql`${now}, ` : sql.raw('')}
        ${meta.hasMetadata ? sql`${JSON.stringify(metadata)}::jsonb, ` : sql.raw('')}
        ${now}, ${now}, ${fkUserId}, ${typeVal}::"AgentType"
        ${meta.systemPromptCol === 'systemPrompt' ? sql`, ${input.systemPrompt ?? null}` : sql.raw('')}
        ${meta.hasConfig ? sql`, ${JSON.stringify(input.config || {})}::jsonb` : sql.raw('')}
      )
      RETURNING *
    `);
    return mapLegacyAgentRow(extractRows(res)[0]);
  }

  const res = await client.execute(sql`
    INSERT INTO agents (
      id, name, description, status, capabilities, provider,
      created_at, updated_at, user_id, type
      ${meta.systemPromptCol === 'system_prompt' ? sql.raw(', system_prompt') : sql.raw('')}
      ${meta.hasConfig ? sql.raw(', config') : sql.raw('')}
    )
    VALUES (
      ${id}, ${input.name}, ${input.description ?? null}, ${statusVal}::"AgentStatus",
      ${capabilitiesSql}, ${input.provider || 'default'},
      ${now}, ${now}, ${fkUserId}, ${typeVal}::"AgentType"
      ${meta.systemPromptCol === 'system_prompt' ? sql`, ${input.systemPrompt ?? null}` : sql.raw('')}
      ${meta.hasConfig ? sql`, ${JSON.stringify(input.config || {})}::jsonb` : sql.raw('')}
    )
    RETURNING *
  `);
  return mapLegacyAgentRow(extractRows(res)[0]);
}

export async function updateLegacyAgent(
  client: LegacyAgentDbClient,
  id: string,
  userId: string,
  patch: {
    name?: string;
    description?: string;
    systemPrompt?: string;
    config?: Record<string, unknown>;
    type?: string;
    status?: string;
    capabilities?: string[];
  }
): Promise<Record<string, any> | null> {
  const meta = await getLegacyAgentTableMeta(client);
  const ownerWhere = ownerPredicate(meta, userId);
  const notDeleted = deletedClause(meta.deletedCol);
  const sets: ReturnType<typeof sql>[] = [];

  if (patch.name !== undefined) sets.push(sql`name = ${patch.name}`);
  if (patch.description !== undefined) sets.push(sql`description = ${patch.description}`);
  if (patch.systemPrompt !== undefined && meta.systemPromptCol) {
    const col =
      meta.systemPromptCol === 'systemPrompt'
        ? sql.raw('"systemPrompt"')
        : sql.raw('system_prompt');
    sets.push(sql`${col} = ${patch.systemPrompt}`);
  }
  if (patch.config !== undefined && meta.hasConfig) {
    sets.push(sql`config = ${JSON.stringify(patch.config)}::jsonb`);
  }
  if (patch.type !== undefined) {
    const typeVal = resolveLegacyType(patch.type, meta.typeLabels);
    sets.push(sql`type = ${typeVal}::"AgentType"`);
  }
  if (patch.status !== undefined) {
    const statusVal = resolveLegacyStatus(patch.status, meta.statusLabels);
    sets.push(sql`status = ${statusVal}::"AgentStatus"`);
  }
  if (patch.capabilities !== undefined) {
    const isTextArray = meta.capabilitiesUdt === '_text' || meta.capabilitiesUdt === 'ARRAY';
    const caps = patch.capabilities.map(String);
    if (isTextArray) {
      const arr =
        caps.length === 0
          ? sql`ARRAY[]::text[]`
          : sql`ARRAY[${sql.join(
              caps.map((c) => sql`${c}`),
              sql`, `
            )}]::text[]`;
      sets.push(sql`capabilities = ${arr}`);
    } else {
      sets.push(sql`capabilities = ${JSON.stringify(caps)}::jsonb`);
    }
  }
  if (meta.updatedCol) {
    const ucol = meta.updatedCol === 'updatedAt' ? sql.raw('"updatedAt"') : sql.raw('updated_at');
    sets.push(sql`${ucol} = ${new Date()}`);
  }

  if (sets.length === 0) {
    return queryLegacyAgentById(client, id, userId);
  }

  const res = await client.execute(sql`
    UPDATE agents
    SET ${sql.join(sets, sql`, `)}
    WHERE id::text = ${id} AND ${ownerWhere} AND ${notDeleted}
    RETURNING *
  `);
  const rows = extractRows(res);
  return rows.length > 0 ? mapLegacyAgentRow(rows[0]) : null;
}

export async function softDeleteLegacyAgent(
  client: LegacyAgentDbClient,
  id: string,
  userId: string
): Promise<boolean> {
  const meta = await getLegacyAgentTableMeta(client);
  const ownerWhere = ownerPredicate(meta, userId);

  if (meta.deletedCol) {
    const dcol = meta.deletedCol === 'deletedAt' ? sql.raw('"deletedAt"') : sql.raw('deleted_at');
    const res = await client.execute(sql`
      UPDATE agents
      SET ${dcol} = ${new Date()}
      WHERE id::text = ${id} AND ${ownerWhere}
      RETURNING id
    `);
    return extractRows(res).length > 0;
  }

  const res = await client.execute(sql`
    DELETE FROM agents
    WHERE id::text = ${id} AND ${ownerWhere}
    RETURNING id
  `);
  return extractRows(res).length > 0;
}
