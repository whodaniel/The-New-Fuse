/**
 * API Service - HTTP client for backend communication
 */
import { probeRestApiUrl } from '../config/endpointDiscovery';
import type {
  Agent,
  AnalyticsExportPayload,
  AnalyticsOverview,
  AnalyticsPerformancePoint,
  ApiResponse,
  ChatSession,
  DashboardStats,
  MCPServer,
  Workflow,
} from '../types';

// API Configuration
const API_BASE_URL = import.meta.env.VITE_API_URL || 'http://localhost:3001';

function friendlyApiError(error: unknown): string {
  const msg = error instanceof Error ? error.message : String(error);
  if (
    /load failed|failed to fetch|networkerror|network request failed|connection refused|econnrefused/i.test(
      msg
    )
  ) {
    return 'REST API offline — start the TNF API on port 3001 or check Settings → environment.';
  }
  return msg || 'Unknown error';
}

class ApiService {
  private baseUrl: string = API_BASE_URL;
  private token: string | null = null;
  // Set by AuthProvider so a 401 (e.g. the platform token's 15-minute expiry
  // outliving a much longer Supabase session) can trigger one re-exchange +
  // retry instead of silently failing every request until the user reloads.
  private tokenRefresher: (() => Promise<string | null>) | null = null;

  constructor() {}

  setTokenRefresher(fn: (() => Promise<string | null>) | null) {
    this.tokenRefresher = fn;
  }

  setBaseUrl(url: string) {
    this.baseUrl = url;
    console.log(`🚀 API Base URL updated to: ${url}`);
  }

  setToken(token: string) {
    this.token = token;
  }

  clearToken() {
    this.token = null;
  }

  /**
   * Exchange a Supabase-issued access token for this platform's own short-lived
   * JWT. Every guarded route on the backend (secure-auth.guard.ts, the gateway's
   * GatewayAuthGuard) verifies bearer tokens against this app's own JWT_SECRET —
   * a raw Supabase token will never pass that check. This must be called before
   * `setToken()` is given a Supabase session token, or every authenticated
   * request will 401 even though the user is "signed in" from Supabase's POV.
   */
  async exchangeSupabaseToken(
    supabaseAccessToken: string
  ): Promise<{ accessToken: string; refreshToken?: string } | null> {
    const result = await this.request<{
      accessToken?: string;
      access_token?: string;
      token?: string;
      refreshToken?: string;
      refresh_token?: string;
    }>('/api/auth/supabase', {
      method: 'POST',
      body: JSON.stringify({ accessToken: supabaseAccessToken }),
    });

    if (!result.success || !result.data) {
      console.error('Supabase → platform token exchange failed:', result.error);
      return null;
    }

    const accessToken = result.data.accessToken || result.data.access_token || result.data.token;
    if (!accessToken) {
      console.error('Supabase → platform token exchange returned no access token');
      return null;
    }

    return {
      accessToken,
      refreshToken: result.data.refreshToken || result.data.refresh_token,
    };
  }

  /**
   * Only attach the bearer token when the request targets the configured API
   * origin. This prevents the Supabase access token from leaking to a different
   * host if an absolute, cross-origin endpoint is ever passed in.
   */
  private shouldAttachToken(targetUrl: string): boolean {
    try {
      const target = new URL(targetUrl, this.baseUrl);
      const base = new URL(this.baseUrl);
      return target.origin === base.origin;
    } catch {
      // Relative endpoints resolve against baseUrl → same origin.
      return true;
    }
  }

  private inflightRefresh: Promise<string | null> | null = null;

  private async refreshAuthToken(): Promise<string | null> {
    if (!this.tokenRefresher) return null;
    if (this.inflightRefresh) return this.inflightRefresh;
    this.inflightRefresh = Promise.resolve(this.tokenRefresher())
      .catch(() => null)
      .finally(() => {
        this.inflightRefresh = null;
      });
    return this.inflightRefresh;
  }

  private async request<T>(
    endpoint: string,
    options: RequestInit = {},
    isRetry = false
  ): Promise<ApiResponse<T>> {
    let status: number | undefined;
    const timeoutController = new AbortController();
    const callerSignal = options.signal;
    const onCallerAbort = () => timeoutController.abort();
    if (callerSignal) {
      if (callerSignal.aborted) {
        timeoutController.abort();
      } else {
        callerSignal.addEventListener('abort', onCallerAbort, { once: true });
      }
    }
    const timeoutId = setTimeout(() => timeoutController.abort(), 10000);

    try {
      const targetUrl = `${this.baseUrl}${endpoint}`;
      const canAttachToken = this.shouldAttachToken(targetUrl);
      const attachToken = Boolean(this.token) && canAttachToken;
      const headers: HeadersInit = {
        'Content-Type': 'application/json',
        ...(attachToken ? { Authorization: `Bearer ${this.token}` } : {}),
        ...options.headers,
      };

      const response = await fetch(targetUrl, {
        ...options,
        headers,
        signal: timeoutController.signal,
      });

      if (!response.ok) {
        status = response.status;
        if (response.status === 429) {
          const retryAfter = response.headers.get('Retry-After');
          const hint = retryAfter ? ` (retry after ${retryAfter}s)` : '';
          throw new Error(`HTTP 429: Too Many Requests${hint}`);
        }
        if (
          response.status === 401 &&
          canAttachToken &&
          !isRetry &&
          endpoint !== '/api/auth/supabase' &&
          this.tokenRefresher
        ) {
          // Platform token (15 min) can legitimately outlive itself mid-session,
          // OR an initial mount request can race ahead of `syncApiToken()`.
          // Exchange once before surfacing 401 to callers.
          const refreshed = await this.refreshAuthToken();
          if (refreshed) {
            this.setToken(refreshed);
            return this.request<T>(endpoint, options, true);
          }
        }
        throw new Error(`HTTP ${response.status}: ${response.statusText || 'Error'}`);
      }

      const data = await response.json();
      return { success: true, data, status: response.status };
    } catch (error) {
      const isTimeoutAbort =
        error instanceof Error && error.name === 'AbortError' && !options.signal?.aborted;
      if (isTimeoutAbort) {
        console.error(`API Timeout [${endpoint}]: request exceeded 10000ms`);
        return {
          success: false,
          error: 'Request timed out — local API did not respond in time.',
        };
      }
      console.error(`API Error [${endpoint}]:`, error);
      const authError = status === 401 || status === 403;
      return {
        success: false,
        status,
        authError,
        error: authError
          ? `HTTP ${status}: ${status === 403 ? 'Forbidden' : 'Unauthorized'} — REST API reachable, authentication required`
          : friendlyApiError(error),
      };
    } finally {
      clearTimeout(timeoutId);
      callerSignal?.removeEventListener('abort', onCallerAbort);
    }
  }

  // Agent endpoints
  async getAgents(): Promise<ApiResponse<Agent[]>> {
    return this.request<Agent[]>('/api/agents');
  }

  async getAgent(id: string): Promise<ApiResponse<Agent>> {
    return this.request<Agent>(`/api/agents/${id}`);
  }

  async createAgent(agent: Partial<Agent>): Promise<ApiResponse<Agent>> {
    return this.request<Agent>('/api/agents', {
      method: 'POST',
      body: JSON.stringify(agent),
    });
  }

  async updateAgent(id: string, agent: Partial<Agent>): Promise<ApiResponse<Agent>> {
    return this.request<Agent>(`/api/agents/${id}`, {
      method: 'PATCH',
      body: JSON.stringify(agent),
    });
  }

  async deleteAgent(id: string): Promise<ApiResponse<void>> {
    return this.request<void>(`/api/agents/${id}`, {
      method: 'DELETE',
    });
  }

  async startAgent(id: string): Promise<ApiResponse<Agent>> {
    return this.request<Agent>(`/api/agents/${id}/start`, {
      method: 'POST',
    });
  }

  async stopAgent(id: string): Promise<ApiResponse<Agent>> {
    return this.request<Agent>(`/api/agents/${id}/stop`, {
      method: 'POST',
    });
  }

  // Workflow endpoints
  private async workflowRequest<T>(
    subpath: string,
    options: RequestInit = {}
  ): Promise<ApiResponse<T>> {
    const bases = ['/workflows', '/api/workflows'];
    let lastError = 'Workflow endpoint unavailable';

    for (const base of bases) {
      const result = await this.request<T>(`${base}${subpath}`, options);
      if (result.success) {
        return result;
      }
      lastError = result.error || lastError;
    }

    return { success: false, error: lastError };
  }

  async getWorkflows(): Promise<ApiResponse<Workflow[]>> {
    return this.workflowRequest<Workflow[]>('');
  }

  async getWorkflow(id: string): Promise<ApiResponse<Workflow>> {
    return this.workflowRequest<Workflow>(`/${id}`);
  }

  async createWorkflow(workflow: Partial<Workflow>): Promise<ApiResponse<Workflow>> {
    return this.workflowRequest<Workflow>('', {
      method: 'POST',
      body: JSON.stringify(workflow),
    });
  }

  async updateWorkflow(id: string, workflow: Partial<Workflow>): Promise<ApiResponse<Workflow>> {
    return this.workflowRequest<Workflow>(`/${id}`, {
      method: 'PUT',
      body: JSON.stringify(workflow),
    });
  }

  async saveWorkflowCanvas(payload: {
    id?: string;
    name: string;
    nodes: unknown[];
    edges: unknown[];
    description?: string;
    localGraphId?: string;
  }): Promise<ApiResponse<{ id: string }>> {
    // Nest POST/PATCH /api/workflows expects flat nodes/edges (controller wraps definition).
    const body = {
      name: payload.name,
      description: payload.description || 'Synced from TNF Desktop Workflow Builder',
      nodes: payload.nodes,
      edges: payload.edges,
      status: 'DRAFT',
      tags: ['tauri-desktop', 'canvas-sync'],
      version: 1,
      triggers: [],
      variables: {
        source: 'tauri-desktop',
        localGraphId: payload.localGraphId || null,
      },
      // Some older gateways still expect nested definition — harmless duplicate.
      definition: {
        nodes: payload.nodes,
        edges: payload.edges,
        client: 'tauri-desktop',
      },
    };

    const extractId = (data: unknown, fallback?: string): string | undefined => {
      if (!data || typeof data !== 'object') return fallback;
      const row = data as Record<string, unknown>;
      const nested =
        row.data && typeof row.data === 'object' ? (row.data as Record<string, unknown>) : null;
      const id = row.id || nested?.id || row.workflowId || (row.workflow as any)?.id;
      return id ? String(id) : fallback;
    };

    if (payload.id) {
      const updated = await this.workflowRequest<unknown>(`/${payload.id}`, {
        method: 'PATCH',
        body: JSON.stringify(body),
      });
      if (updated.success) {
        return { success: true, data: { id: payload.id } };
      }
      // Some stacks only expose PUT
      const put = await this.workflowRequest<unknown>(`/${payload.id}`, {
        method: 'PUT',
        body: JSON.stringify(body),
      });
      return put.success
        ? { success: true, data: { id: payload.id } }
        : { success: false, error: put.error || updated.error };
    }

    const created = await this.workflowRequest<unknown>('', {
      method: 'POST',
      body: JSON.stringify(body),
    });
    if (!created.success) {
      return { success: false, error: created.error };
    }
    const id = extractId(created.data);
    if (!id) {
      return { success: false, error: 'API created workflow but returned no id' };
    }
    return { success: true, data: { id } };
  }

  async executeWorkflow(
    id: string
  ): Promise<ApiResponse<{ executionId: string; status?: string }>> {
    return this.workflowRequest<{ executionId: string; status?: string }>(`/${id}/execute`, {
      method: 'POST',
      body: JSON.stringify({}),
    });
  }

  // MCP endpoints
  async getMCPServers(): Promise<ApiResponse<MCPServer[]>> {
    return this.request<MCPServer[]>('/api/mcp/servers');
  }

  async installMCPServer(
    serverId: string,
    config?: Record<string, any>
  ): Promise<ApiResponse<MCPServer>> {
    return this.request<MCPServer>(`/api/mcp/servers/${serverId}/install`, {
      method: 'POST',
      body: JSON.stringify({ config }),
    });
  }

  async uninstallMCPServer(serverId: string): Promise<ApiResponse<void>> {
    return this.request<void>(`/api/mcp/servers/${serverId}/uninstall`, {
      method: 'POST',
    });
  }

  // Dashboard endpoints
  async getDashboardStats(): Promise<ApiResponse<DashboardStats>> {
    return this.request<DashboardStats>('/api/dashboard/stats');
  }

  private async analyticsRequest<T>(subpath: string, timeframe?: string): Promise<ApiResponse<T>> {
    const query = timeframe ? `?timeframe=${encodeURIComponent(timeframe)}` : '';
    const bases = ['/analytics/default', '/api/analytics/default'];
    let lastError = 'Analytics endpoint unavailable';

    for (const base of bases) {
      const result = await this.request<T>(`${base}${subpath}${query}`);
      if (result.success) {
        return result;
      }
      lastError = result.error || lastError;
    }

    return { success: false, error: lastError };
  }

  async getAnalyticsOverview(timeframe?: string): Promise<ApiResponse<AnalyticsOverview>> {
    return this.analyticsRequest<AnalyticsOverview>('/overview', timeframe);
  }

  async getAnalyticsPerformance(
    timeframe?: string
  ): Promise<ApiResponse<{ timeRange: string; dataPoints: AnalyticsPerformancePoint[] }>> {
    return this.analyticsRequest<{ timeRange: string; dataPoints: AnalyticsPerformancePoint[] }>(
      '/performance',
      timeframe
    );
  }

  async getAnalyticsProviders(timeframe?: string): Promise<
    ApiResponse<
      Array<{
        provider: string;
        totalRequests: number;
        successRate: number;
        avgLatency: number;
        costPerRequest: number;
      }>
    >
  > {
    return this.analyticsRequest('/providers/performance', timeframe);
  }

  async exportAnalytics(timeframe?: string): Promise<ApiResponse<AnalyticsExportPayload>> {
    return this.analyticsRequest<AnalyticsExportPayload>('/export', timeframe);
  }

  // Chat endpoints
  async getChatSessions(): Promise<ApiResponse<ChatSession[]>> {
    return this.request<ChatSession[]>('/api/chat/sessions');
  }

  async createChatSession(agents: string[]): Promise<ApiResponse<ChatSession>> {
    return this.request<ChatSession>('/api/chat/sessions', {
      method: 'POST',
      body: JSON.stringify({ agents }),
    });
  }

  async sendMessage(sessionId: string, content: string): Promise<ApiResponse<void>> {
    return this.request<void>(`/api/chat/sessions/${sessionId}/messages`, {
      method: 'POST',
      body: JSON.stringify({ content }),
    });
  }

  // Local runtime (Mission Control) endpoints
  async getLocalRuntimeSummary(): Promise<ApiResponse<unknown>> {
    return this.request<unknown>('/api/local-runtime/summary');
  }

  async getLocalRuntimeTerminalMirror(): Promise<ApiResponse<unknown>> {
    return this.request<unknown>('/api/local-runtime/terminal-mirror');
  }

  // Health check — REST capability, not gateway-only /health.
  async healthCheck(): Promise<boolean> {
    return probeRestApiUrl(this.baseUrl, 2500);
  }

  /** Dynamic LLM catalog for Create Agent (NVIDIA-first verified + optional live). */
  async getAvailableModels(options?: { provider?: string; refresh?: boolean }): Promise<
    ApiResponse<{
      defaultProvider: string;
      providers: Array<{
        id: string;
        name: string;
        configured: boolean;
        source: string;
        priority: number;
        models: Array<{ id: string; name: string; provider: string }>;
      }>;
    }>
  > {
    const params = new URLSearchParams();
    if (options?.provider) params.set('provider', options.provider);
    if (options?.refresh) params.set('refresh', '1');
    const qs = params.toString() ? `?${params.toString()}` : '';
    const bases = [`/api/llm/models${qs}`, `/llm/models${qs}`];
    let lastError = 'Models endpoint unavailable';
    for (const path of bases) {
      const result = await this.request<{
        defaultProvider: string;
        providers: Array<{
          id: string;
          name: string;
          configured: boolean;
          source: string;
          priority: number;
          models: Array<{ id: string; name: string; provider: string }>;
        }>;
      }>(path);
      if (result.success) return result;
      lastError = result.error || lastError;
    }
    return { success: false, error: lastError };
  }
}

// Singleton instance
export const apiService = new ApiService();
export default apiService;
