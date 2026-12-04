import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { apiService } from '../services/api';
import { useAgentStore } from './agentStore';

describe('apiService 401 token refresh race & agentStore auth vs offline classification', () => {
  beforeEach(() => {
    apiService.clearToken();
    apiService.setTokenRefresher(null);
    apiService.setBaseUrl('http://127.0.0.1:3001');
    useAgentStore.setState({
      agents: [],
      loading: false,
      error: null,
      apiOffline: false,
      apiAuthRequired: false,
    });
  });

  afterEach(() => {
    apiService.clearToken();
    apiService.setTokenRefresher(null);
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('invokes tokenRefresher on 401 even before an initial token is set and retries once', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(
        new Response('Unauthorized', { status: 401, statusText: 'Unauthorized' })
      )
      .mockResolvedValueOnce(
        new Response(JSON.stringify([{ id: 'agt_1', name: 'Pilot Agent', status: 'active' }]), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        })
      );
    vi.stubGlobal('fetch', fetchMock);

    const refresher = vi.fn().mockResolvedValue('fresh-jwt-token');
    apiService.setTokenRefresher(refresher);

    const res = await apiService.getAgents();
    expect(res.success).toBe(true);
    expect(res.data).toHaveLength(1);
    expect(refresher).toHaveBeenCalledTimes(1);
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('classifies HTTP 401 as apiAuthRequired (not apiOffline) in useAgentStore', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValue(new Response('Unauthorized', { status: 401, statusText: 'Unauthorized' }));
    vi.stubGlobal('fetch', fetchMock);

    await useAgentStore.getState().fetchAgents({ force: true });

    const state = useAgentStore.getState();
    expect(state.loading).toBe(false);
    expect(state.apiAuthRequired).toBe(true);
    expect(state.apiOffline).toBe(false);
    expect(state.error).toContain('401');
  });

  it('classifies unreachable network failures as apiOffline (not apiAuthRequired)', async () => {
    const fetchMock = vi.fn().mockRejectedValue(new TypeError('Failed to fetch'));
    vi.stubGlobal('fetch', fetchMock);

    await useAgentStore.getState().fetchAgents({ force: true });

    const state = useAgentStore.getState();
    expect(state.loading).toBe(false);
    expect(state.apiOffline).toBe(true);
    expect(state.apiAuthRequired).toBe(false);
  });
});
