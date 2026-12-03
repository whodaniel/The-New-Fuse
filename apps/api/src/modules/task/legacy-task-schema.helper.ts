import type { Logger } from '@nestjs/common';
import { sql } from 'drizzle-orm';

export interface LegacyTaskDbClient {
  execute: (query: unknown) => Promise<any>;
}

const LEGACY_SCHEMA_ERROR_CODES = new Set(['42703', '42P01']);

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

/**
 * Detect PostgreSQL errors caused by querying modern Drizzle task/execution columns
 * or tables (e.g. `tenant_id`, `task_executions`) against a legacy `tasks` table.
 */
export function isLegacyTaskSchemaError(error: unknown): boolean {
  const code = extractErrorCode(error);
  if (code && LEGACY_SCHEMA_ERROR_CODES.has(code)) {
    return true;
  }

  const message = extractErrorMessage(error);
  return (
    /column\s+["'`]?[a-zA-Z0-9_.]+["'`]?\s+does not exist/i.test(message) ||
    /relation\s+["'`]?[a-zA-Z0-9_.]+["'`]?\s+does not exist/i.test(message)
  );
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

/**
 * Normalize a legacy `tasks` row into the shape expected by modern `Task` callers
 * (`TaskService`, `TaskHealthMonitorService`, `DirectorService`).
 */
export function mapLegacyTaskRow<T = Record<string, any>>(
  row: Record<string, any> | null | undefined
): T | null {
  if (!row || typeof row !== 'object') return null;

  const createdAt = toOptionalDate(row.createdAt ?? row.created_at) ?? new Date(0);
  const updatedAt = toOptionalDate(row.updatedAt ?? row.updated_at) ?? createdAt;
  const startTime = toOptionalDate(
    row.startTime ?? row.start_time ?? row.createdAt ?? row.created_at
  );
  const endTime = toOptionalDate(
    row.endTime ?? row.end_time ?? row.completedAt ?? row.completed_at
  );

  return {
    ...row,
    userId: row.userId ?? row.user_id ?? row.createdBy ?? row.created_by ?? null,
    pipelineId: row.pipelineId ?? row.pipeline_id ?? null,
    assignedToId: row.assignedToId ?? row.assigned_to_id ?? row.agentId ?? row.agent_id ?? null,
    tenantId: row.tenantId ?? row.tenant_id ?? null,
    workspaceId: row.workspaceId ?? row.workspace_id ?? null,
    startTime,
    endTime,
    createdAt,
    updatedAt,
  } as unknown as T;
}

/**
 * Query active/status-matched tasks using `SELECT *` so legacy databases missing modern
 * Drizzle columns (`tenant_id`, `workspace_id`, `start_time`, etc.) remain queryable.
 */
export async function queryLegacyTasksByStatus<T = Record<string, any>>(
  client: LegacyTaskDbClient,
  status: string
): Promise<T[]> {
  const result = await client.execute(sql`SELECT * FROM tasks WHERE status::text = ${status}`);
  const rows = extractRows(result);
  const mapped: T[] = [];

  for (const row of rows) {
    if (row?.deletedAt ?? row?.deleted_at) continue;
    const normalized = mapLegacyTaskRow<T>(row);
    if (normalized) mapped.push(normalized);
  }

  return mapped;
}

/**
 * Update a task status directly against the legacy `tasks` table without referencing
 * modern columns that may not exist.
 */
export async function updateLegacyTaskStatus<T = Record<string, any>>(
  client: LegacyTaskDbClient,
  taskId: string,
  status: string
): Promise<T | null> {
  const result = await client.execute(
    sql`UPDATE tasks SET status = ${status} WHERE id::text = ${taskId} RETURNING *`
  );
  const rows = extractRows(result);
  return rows.length > 0 ? mapLegacyTaskRow<T>(rows[0]) : null;
}

/**
 * Persist an execution log entry onto `tasks.metadata.executionLogs` when the modern
 * `task_executions` table is absent in the connected database.
 */
export async function appendLegacyExecutionLog(
  client: LegacyTaskDbClient,
  taskId: string,
  logEntry: Record<string, unknown>,
  logger?: Logger
): Promise<void> {
  logger?.warn(
    `Falling back to tasks.metadata execution log append for task ${taskId} (task_executions unavailable).`
  );

  const selectResult = await client.execute(
    sql`SELECT metadata FROM tasks WHERE id::text = ${taskId} LIMIT 1`
  );
  const rows = extractRows(selectResult);
  const rawMetadata = rows[0]?.metadata;

  let metadata: Record<string, any> = {};
  if (typeof rawMetadata === 'string') {
    try {
      const parsed = JSON.parse(rawMetadata);
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        metadata = parsed;
      }
    } catch {
      metadata = {};
    }
  } else if (rawMetadata && typeof rawMetadata === 'object' && !Array.isArray(rawMetadata)) {
    metadata = { ...rawMetadata };
  }

  const existingLogs = Array.isArray(metadata.executionLogs) ? metadata.executionLogs : [];
  const nextMetadata = {
    ...metadata,
    executionLogs: [...existingLogs, logEntry],
  };

  await client.execute(
    sql`UPDATE tasks SET metadata = ${JSON.stringify(nextMetadata)}::jsonb WHERE id::text = ${taskId}`
  );
}
