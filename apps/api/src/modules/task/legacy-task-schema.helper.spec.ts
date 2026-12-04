import {
  appendLegacyExecutionLog,
  isLegacyTaskSchemaError,
  mapLegacyTaskRow,
  queryLegacyTasksByStatus,
  updateLegacyTaskStatus,
} from './legacy-task-schema.helper';

describe('legacy-task-schema.helper', () => {
  it('identifies missing column and missing relation schema errors only', () => {
    expect(isLegacyTaskSchemaError(new Error('column "tenant_id" does not exist'))).toBe(true);
    expect(isLegacyTaskSchemaError(new Error('relation "task_executions" does not exist'))).toBe(
      true
    );
    expect(isLegacyTaskSchemaError({ code: '42703' })).toBe(true);
    expect(isLegacyTaskSchemaError({ cause: { code: '42P01' } })).toBe(true);
    expect(isLegacyTaskSchemaError(new Error('connection timeout'))).toBe(false);
  });

  it('maps legacy Prisma-style task rows to modern Task fields and filters deleted rows', () => {
    const mapped = mapLegacyTaskRow({
      id: 'task_1',
      title: 'Legacy task',
      status: 'IN_PROGRESS',
      createdBy: 'user_42',
      createdAt: '2026-10-01T10:00:00.000Z',
      updatedAt: '2026-10-01T10:05:00.000Z',
      completedAt: null,
      agentId: 'agent_9',
    });

    expect(mapped).toMatchObject({
      id: 'task_1',
      userId: 'user_42',
      assignedToId: 'agent_9',
      endTime: null,
    });
    expect(mapped?.startTime).toBeInstanceOf(Date);
    expect(mapped?.createdAt).toBeInstanceOf(Date);
  });

  it('supports both array results and { rows } results across query and update', async () => {
    const client = {
      execute: jest
        .fn()
        .mockResolvedValueOnce([
          {
            id: 'active_1',
            status: 'IN_PROGRESS',
            createdBy: 'u1',
            createdAt: '2026-09-01T00:00:00.000Z',
          },
          {
            id: 'deleted_1',
            status: 'IN_PROGRESS',
            deletedAt: '2026-09-02T00:00:00.000Z',
          },
        ])
        .mockResolvedValueOnce({
          rows: [{ id: 'active_1', status: 'COMPLETED', createdAt: '2026-09-01T00:00:00.000Z' }],
        }),
    };

    const active = await queryLegacyTasksByStatus(client, 'IN_PROGRESS');
    expect(active).toHaveLength(1);
    expect(active[0].id).toBe('active_1');

    const updated = await updateLegacyTaskStatus(client, 'active_1', 'COMPLETED');
    expect(updated?.status).toBe('COMPLETED');
  });

  it('appends execution logs into metadata.executionLogs safely', async () => {
    const client = {
      execute: jest
        .fn()
        .mockResolvedValueOnce({
          rows: [{ metadata: JSON.stringify({ executionLogs: [{ message: 'first' }] }) }],
        })
        .mockResolvedValueOnce({ rows: [] }),
    };

    await appendLegacyExecutionLog(client, 't_9', { message: 'second', level: 'info' });
    expect(client.execute).toHaveBeenCalledTimes(2);
  });
});
