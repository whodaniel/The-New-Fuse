import assert from 'node:assert/strict';
import test from 'node:test';
import { RedisAgentClient } from './RedisAgentClient.js';

test('listAgents merges local Redis strings and Upstash pre-parsed objects by freshest lastSeen', async () => {
  const client = new RedisAgentClient() as any;
  const now = new Date();
  const older = new Date(now.getTime() - 60_000).toISOString();
  const newer = now.toISOString();

  client.publisher = {
    async hgetall() {
      return {
        'agent-local-only': JSON.stringify({
          id: 'agent-local-only',
          name: 'LocalWorker',
          role: 'worker',
          platform: 'tnf',
          status: 'idle',
          capabilities: ['protocol'],
          registeredAt: newer,
          lastSeen: newer,
          expectedCadenceSec: 900,
        }),
        'agent-shared': JSON.stringify({
          id: 'agent-shared',
          name: 'SharedWorker',
          role: 'worker',
          platform: 'cursor',
          status: 'active',
          capabilities: ['code_edit'],
          registeredAt: older,
          lastSeen: newer,
          expectedCadenceSec: 900,
        }),
      };
    },
  };

  // Upstash REST auto-deserializes JSON hash values into plain objects.
  client.upstash = {
    async hgetall() {
      return {
        'agent-upstash-only': {
          id: 'agent-upstash-only',
          name: 'CloudWorker',
          role: 'worker',
          platform: 'claude',
          status: 'idle',
          capabilities: ['review'],
          registeredAt: newer,
          lastSeen: newer,
          expectedCadenceSec: 900,
        },
        'agent-shared': {
          id: 'agent-shared',
          name: 'SharedWorker-Stale',
          role: 'worker',
          platform: 'cursor',
          status: 'offline',
          capabilities: [],
          registeredAt: older,
          lastSeen: older,
          expectedCadenceSec: 900,
        },
      };
    },
  };

  const list = await client.listAgents();
  assert.equal(list.length, 3);
  const byId = new Map(list.map((a: any) => [a.id, a]));
  assert.equal(byId.get('agent-local-only')?.isOnline, true);
  assert.equal(byId.get('agent-upstash-only')?.isOnline, true);
  assert.equal(byId.get('agent-shared')?.name, 'SharedWorker');
  assert.equal(byId.get('agent-shared')?.status, 'active');
});

test('listAgents survives Upstash failure and preserves local Redis agents', async () => {
  const client = new RedisAgentClient() as any;
  const now = new Date().toISOString();

  client.publisher = {
    async hgetall() {
      return {
        'agent-local': JSON.stringify({
          id: 'agent-local',
          name: 'LocalSubdirector',
          role: 'sub-director',
          platform: 'tnf',
          status: 'active',
          capabilities: ['dispatch'],
          registeredAt: now,
          lastSeen: now,
          expectedCadenceSec: 900,
        }),
      };
    },
  };
  client.upstash = {
    async hgetall() {
      throw new Error('simulated upstash network error');
    },
  };

  const list = await client.listAgents();
  assert.equal(list.length, 1);
  assert.equal(list[0].id, 'agent-local');
  assert.equal(list[0].isOnline, true);
});
