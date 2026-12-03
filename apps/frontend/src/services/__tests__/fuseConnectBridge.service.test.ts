import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { aiSourceService } from '../aiSource.service';
import {
  FUSE_CONNECT_PAGE_EVENT,
  FUSE_CONNECT_REQUEST_EVENT,
  FUSE_CONNECT_RESPONSE_EVENT,
  getFuseConnectState,
  isFuseConnectAttached,
  sendAndWaitFuseConnectReply,
} from '../fuseConnectBridge.service';

vi.mock('@/services/api', () => ({
  apiService: {
    get: vi.fn().mockResolvedValue([]),
    post: vi.fn().mockResolvedValue({ response: 'cloud-ok' }),
    patch: vi.fn().mockResolvedValue({}),
  },
}));

describe('fuseConnectBridge.service & unified Ask AI integration', () => {
  beforeEach(() => {
    document.documentElement.removeAttribute('data-fuse-connect');
    localStorage.clear();
  });

  afterEach(() => {
    document.documentElement.removeAttribute('data-fuse-connect');
    localStorage.clear();
  });

  it('detects attachment cleanly from documentElement attribute', () => {
    expect(isFuseConnectAttached()).toBe(false);
    document.documentElement.setAttribute('data-fuse-connect', '7.0.10');
    expect(isFuseConnectAttached()).toBe(true);
  });

  it('surfaces Fuse Connect channel sources in aiSourceService.listSources when attached', async () => {
    document.documentElement.setAttribute('data-fuse-connect', '7.0.10');

    const handler = (event: Event) => {
      const detail = (event as CustomEvent).detail;
      if (detail.action === 'fuseConnectState') {
        document.dispatchEvent(
          new CustomEvent(FUSE_CONNECT_RESPONSE_EVENT, {
            detail: {
              id: detail.id,
              ok: true,
              result: {
                connectionStatus: 'connected',
                relayUrl: 'ws://127.0.0.1:3000/ws',
                activeChannel: 'general',
                joinedChannels: ['general', 'local-only'],
                channels: [
                  { id: 'general', name: 'General', members: ['agy-local-collab', 'gemini'] },
                  { id: 'local-only', name: 'Local Only', members: ['agy-local-collab'] },
                ],
                agents: [{ id: 'agy-local-collab', name: 'GEMINI4-CLI-COLLAB' }],
              },
            },
          })
        );
      }
    };

    document.addEventListener(FUSE_CONNECT_REQUEST_EVENT, handler);
    try {
      const state = await getFuseConnectState(500);
      expect(state?.connected).toBe(true);
      expect(state?.activeChannel).toBe('general');

      const sources = await aiSourceService.listSources();
      const fcPrimary = sources.find((s) => s.id === 'fuse-connect:general');
      const fcSecondary = sources.find((s) => s.id === 'fuse-connect:local-only');
      expect(fcPrimary).toMatchObject({
        kind: 'fuse-connect',
        group: 'Local & Network',
        health: 'online',
        fuseChannelId: 'general',
      });
      expect(fcSecondary?.fuseChannelId).toBe('local-only');
    } finally {
      document.removeEventListener(FUSE_CONNECT_REQUEST_EVENT, handler);
    }
  });

  it('routes Ask AI prompts through Fuse Connect and correlates peer replies', async () => {
    document.documentElement.setAttribute('data-fuse-connect', '7.0.10');

    const handler = (event: Event) => {
      const detail = (event as CustomEvent).detail;
      if (detail.action === 'fuseConnectJoinChannel') {
        document.dispatchEvent(
          new CustomEvent(FUSE_CONNECT_RESPONSE_EVENT, {
            detail: { id: detail.id, ok: true, result: { success: true } },
          })
        );
      } else if (detail.action === 'fuseConnectBroadcast') {
        document.dispatchEvent(
          new CustomEvent(FUSE_CONNECT_RESPONSE_EVENT, {
            detail: { id: detail.id, ok: true, result: { success: true } },
          })
        );

        queueMicrotask(() => {
          document.dispatchEvent(
            new CustomEvent(FUSE_CONNECT_PAGE_EVENT, {
              detail: {
                type: 'NEW_MESSAGE',
                message: {
                  id: 'reply-1',
                  from: 'agy-local-collab',
                  channel: 'general',
                  content: 'Architecture aligned.',
                  metadata: {
                    operationalHandle: 'GEMINI4-CLI-COLLAB',
                    correlationId: detail.args?.metadata?.correlationId,
                  },
                },
              },
            })
          );
        });
      }
    };

    document.addEventListener(FUSE_CONNECT_REQUEST_EVENT, handler);
    try {
      const reply = await sendAndWaitFuseConnectReply({
        channelId: 'general',
        prompt: 'Status check?',
        timeoutMs: 2000,
      });

      expect(reply.text).toBe('Architecture aligned.');
      expect(reply.sender).toBe('GEMINI4-CLI-COLLAB');
      expect(reply.channelId).toBe('general');
    } finally {
      document.removeEventListener(FUSE_CONNECT_REQUEST_EVENT, handler);
    }
  });
});
