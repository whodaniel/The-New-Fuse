import { describe, expect, it, jest } from '@jest/globals';
import {
  isLegacyAgentSchemaError,
  mapLegacyAgentRow,
  queryLegacyAgentsPaginated,
} from './legacy-agent-schema.helper';

describe('legacy-agent-schema.helper', () => {
  it('detects legacy column, table, and uuid syntax errors', () => {
    expect(isLegacyAgentSchemaError(new Error('column "system_prompt" does not exist'))).toBe(true);
    expect(isLegacyAgentSchemaError(new Error('column agents.user_id does not exist'))).toBe(true);
    expect(isLegacyAgentSchemaError(new Error('relation "agent_metadata" does not exist'))).toBe(
      true
    );
    expect(
      isLegacyAgentSchemaError(new Error('invalid input syntax for type uuid: "usr_78cab885"'))
    ).toBe(true);
    expect(isLegacyAgentSchemaError({ code: '42703' })).toBe(true);
    expect(isLegacyAgentSchemaError({ cause: { code: '42P01' } })).toBe(true);
    expect(isLegacyAgentSchemaError(new Error('connection timeout'))).toBe(false);
  });

  it('normalizes camelCase legacy rows into modern agent shape', () => {
    const mapped = mapLegacyAgentRow({
      id: 'agt_123',
      name: 'Claude 4.5 Opus',
      type: 'GENERIC',
      status: 'IDLE',
      userId: 'usr_78cab885',
      systemPrompt: 'You are helpful.',
      avatarUrl: 'https://example.com/a.png',
      capabilities: ['code', 'analysis'],
      metadata: { category: 'coding', ownerUserId: 'usr_78cab885' },
      lastActive: '2026-10-01T00:00:00.000Z',
      createdAt: '2026-09-01T00:00:00.000Z',
      updatedAt: '2026-09-02T00:00:00.000Z',
    });

    expect(mapped).toMatchObject({
      id: 'agt_123',
      userId: 'usr_78cab885',
      systemPrompt: 'You are helpful.',
      avatarUrl: 'https://example.com/a.png',
      capabilities: ['code', 'analysis'],
      metadata: { category: 'coding', ownerUserId: 'usr_78cab885' },
    });
    expect(mapped?.createdAt).toBeInstanceOf(Date);
    expect(mapped?.lastActiveAt).toBeInstanceOf(Date);
  });

  it('queries paginated legacy agents using introspected camelCase columns', async () => {
    const client = {
      execute: jest
        .fn<any>()
        .mockResolvedValueOnce([
          { column_name: 'id', udt_name: 'text' },
          { column_name: 'name', udt_name: 'text' },
          { column_name: 'userId', udt_name: 'text' },
          { column_name: 'createdAt', udt_name: 'timestamp' },
          { column_name: 'systemPrompt', udt_name: 'text' },
          { column_name: 'metadata', udt_name: 'jsonb' },
        ])
        .mockResolvedValueOnce([{ typname: 'AgentStatus', enumlabel: 'IDLE' }])
        .mockResolvedValueOnce([
          {
            id: 'agt_1',
            name: 'Worker',
            userId: 'usr_1',
            capabilities: ['relay'],
            createdAt: '2026-11-01T00:00:00.000Z',
          },
        ])
        .mockResolvedValueOnce([{ count: 1 }]),
    };

    const result = await queryLegacyAgentsPaginated(client, 'usr_1', 1, 20);
    expect(result.total).toBe(1);
    expect(result.data).toHaveLength(1);
    expect(result.data[0].id).toBe('agt_1');
  });
});
