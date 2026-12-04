#!/usr/bin/env node
/* eslint-disable no-console */

/**
 * TNF Relay Server - Standalone WebSocket Relay
 * Part of @the-new-fuse/relay-core package
 *
 * Usage:
 *   pnpm run relay          # Start on default port 3000
 *   PORT=3002 pnpm run relay  # Start on custom port
 *
 * Endpoints:
 *   WebSocket: ws://127.0.0.1:3000/ws
 *   Health:    http://localhost:3000/health
 *   Agents:    http://localhost:3000/agents
 *   Channels:  http://localhost:3000/channels
 */

import { EventEmitter } from 'events';
import http from 'http';
import type { Duplex } from 'stream';

import { Redis as UpstashRedis } from '@upstash/redis';
import type { Cluster, Redis } from 'ioredis';
import { createClient, RedisClientType } from 'redis';
import WebSocket, { WebSocketServer } from 'ws';

import {
  connectStandaloneRedisClient,
  createStandaloneRedisClient,
  createUpstashRestClient,
  type StandaloneRedisClient,
} from '@the-new-fuse/infrastructure';

import { createAuthService } from './auth/JWTAuthService.js';
import { attachAuditTrace } from './contracts/audit.js';
import { createAgentIdentityRecord } from './contracts/identity.js';
import {
  normalizeAgentLifecycleStatus,
  type TnfAgentLifecycleStatus,
} from './contracts/lifecycle.js';
import {
  buildStallRecoveryFederationMetadata,
  deterministicIdNumber,
} from './contracts/recovery-federation.js';
import {
  ConversationPhase,
  ConversationStateMachine,
} from './orchestrator/conversation-state-machine.js';
import { SubscriptionRegistry } from './orchestrator/subscription-registry.js';
import { createRedisRelayBridge } from './redis-relay-bridge.js';
import { createStallDetector } from './services/stall-detector.js';
import { Logger } from './utils/Logger.js';
import { relay as fmt } from './utils/TerminalFormatter.js';

import type { JWTAuthService } from './auth/JWTAuthService.js';
import type { OrchestrationTask } from './protocol/task-protocol.js';
import type { TNFEnvelope } from './protocol/tnf-envelope.js';
import type { RedisRelayBridge } from './redis-relay-bridge.js';
import type { StallDetector } from './services/stall-detector.js';
import { buildInternalLedgerHeaders } from './utils/internal-ledger-auth.js';

// Configuration
function resolveRelayPort(argv: string[] = process.argv): number {
  // CLI: `--port 3007` or `--port=3007` (ignored previously → false :3000 binds)
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === '--port' && argv[i + 1]) {
      const n = Number.parseInt(argv[i + 1], 10);
      if (Number.isFinite(n) && n > 0) return n;
    }
    if (arg.startsWith('--port=')) {
      const n = Number.parseInt(arg.slice('--port='.length), 10);
      if (Number.isFinite(n) && n > 0) return n;
    }
  }
  const fromEnv = Number.parseInt(process.env.RELAY_PORT || process.env.PORT || '3000', 10);
  return Number.isFinite(fromEnv) && fromEnv > 0 ? fromEnv : 3000;
}

const PORT = resolveRelayPort();
const RELAY_HOST = (process.env.RELAY_HOST || '0.0.0.0').trim() || '0.0.0.0';
const HEARTBEAT_INTERVAL = 30000;
const AGENT_TIMEOUT = 60000;

// Types
interface Agent {
  id: string;
  canonicalEntityId?: string | null;
  operationalHandle: string;
  runtimeSessionId?: string | null;
  aliases: string[];
  name: string;
  platform: string;
  status: TnfAgentLifecycleStatus;
  capabilities: string[];
  channels: string[];
  connectedAt: number;
  lastSeen: number;
  metadata?: Record<string, unknown>;
}

interface Channel {
  id: string;
  name: string;
  description: string;
  createdBy: string;
  createdAt: number;
  isPrivate: boolean;
  members: string[];
}

/**
 * The canonical federated channel set, mirroring CONFIG.CHANNELS in
 * master-clock.ts / channel-manager.service.ts plus the activity log the
 * chrome extension publishes to (ACTIVITY_CHANNEL).
 *
 * IDs are stable slugs on purpose: channels created through CHANNEL_CREATE used
 * to get `channel-${Date.now()}`, so an id persisted by any client stopped
 * resolving the moment the relay restarted.
 */
const STANDARD_CHANNELS: ReadonlyArray<{ id: string; name: string; description: string }> = [
  { id: 'general', name: 'General', description: 'Default channel for all agents' },
  { id: 'green', name: 'Green', description: 'Primary agent channel' },
  { id: 'blue', name: 'Blue', description: 'Secondary agent channel' },
  { id: 'red', name: 'Red', description: 'Escalation and incident channel' },
  { id: 'yellow', name: 'Yellow', description: 'Warning and review channel' },
  { id: 'purple', name: 'Purple', description: 'Coordination channel' },
  {
    id: 'fuse-activity-log',
    name: 'Fuse Activity Log',
    description: 'Federation activity event stream',
  },
];

interface Message {
  id: string;
  type: string;
  from: string;
  to?: string;
  content: string;
  channel?: string;
  timestamp: number;
}

interface ProtocolMessage {
  id?: string;
  type: string;
  source?: string;
  channel?: string;
  payload?: unknown;
  timestamp?: number;
  resource?: any;
  metadata?: Record<string, unknown>;
}

interface PersistedActivityEvent {
  id: string;
  streamId?: string;
  relayTimestamp: number;
  originalTimestamp?: number;
  type: string;
  eventType?: string;
  source: string;
  channel?: string;
  activityChannel?: string;
  content: string;
  metadata?: Record<string, unknown>;
}

interface BridgeOperatorContext {
  actor: string;
  remoteAddress?: string | null;
  userAgent?: string | null;
  reason?: string | null;
}

interface RelayAgentRegistrationRequest {
  agentId: string;
  sourceId: string;
  platform: string;
  name: string;
  capabilities: string[];
  channels: string[];
  runtimeSessionId: string;
  metadata?: Record<string, unknown>;
}

interface PendingAgentRegistration {
  ws: WebSocket;
  requestedAt: number;
  registrationRequest: RelayAgentRegistrationRequest;
  authenticated: boolean;
  timeout: NodeJS.Timeout;
}

function buildRelayAgentIdentity(input: {
  id: string;
  canonicalEntityId?: unknown;
  operationalHandle?: unknown;
  runtimeSessionId?: unknown;
  aliases?: unknown;
}) {
  return createAgentIdentityRecord({
    canonicalEntityId:
      typeof input.canonicalEntityId === 'string' ? input.canonicalEntityId : undefined,
    operationalHandle:
      typeof input.operationalHandle === 'string' && input.operationalHandle.trim()
        ? input.operationalHandle
        : input.id,
    runtimeSessionId:
      typeof input.runtimeSessionId === 'string' && input.runtimeSessionId.trim()
        ? input.runtimeSessionId
        : input.id,
    aliases: [input.id, ...(Array.isArray(input.aliases) ? input.aliases : [])] as Array<
      string | null | undefined
    >,
  });
}

function resolveRelayAgentStatus(input: unknown): TnfAgentLifecycleStatus {
  return normalizeAgentLifecycleStatus(typeof input === 'string' ? input : null) || 'active';
}

function buildBridgeOperatorContext(req: http.IncomingMessage): BridgeOperatorContext {
  const headerActor = req.headers['x-tnf-operator'];
  const actor =
    typeof headerActor === 'string' && headerActor.trim() ? headerActor.trim() : 'relay-admin-http';

  return {
    actor,
    remoteAddress: req.socket.remoteAddress || null,
    userAgent: typeof req.headers['user-agent'] === 'string' ? req.headers['user-agent'] : null,
  };
}

function parseCsvSet(raw: string | undefined, normalize = true): Set<string> {
  if (!raw) return new Set();
  return new Set(
    raw
      .split(',')
      .map((item) => (normalize ? item.trim().toLowerCase() : item.trim()))
      .filter(Boolean)
  );
}

function isLoopbackAddress(address: string | null | undefined): boolean {
  if (!address) return false;
  const normalized = address.trim();
  if (!normalized) return false;
  return (
    normalized === '127.0.0.1' ||
    normalized === '::1' ||
    normalized === '::ffff:127.0.0.1' ||
    normalized.startsWith('localhost')
  );
}

function shouldRetryListenOnLoopback(
  error: NodeJS.ErrnoException,
  attemptedHost: string,
  fallbackHost: string
): boolean {
  const code = String(error?.code || '').toUpperCase();
  if (attemptedHost === fallbackHost) return false;
  return code === 'EPERM' || code === 'EACCES' || code === 'EADDRNOTAVAIL';
}

// Relay Server Class
export class TNFRelayServer extends EventEmitter {
  private server: http.Server;
  private sessionId: string;
  private wss: WebSocketServer;
  private agents: Map<string, Agent> = new Map();
  private sockets: Map<string, WebSocket> = new Map();
  private channels: Map<string, Channel> = new Map();
  private agentChannels: Map<string, Set<string>> = new Map();
  private heartbeatInterval: NodeJS.Timeout | null = null;
  private port: number;
  private bridge: RedisRelayBridge | null = null;
  private bridgeSubscribedAgents: Set<string> = new Set();
  private pendingBridgeAgents: Map<
    string,
    { agent: Agent; socket: WebSocket; requestedAt: number }
  > = new Map();
  private approvedBridgeAgents: Set<string> = new Set();
  private bridgeGateEnabled: boolean;
  private bridgeAutoApproveLoopback: boolean;
  private bridgeAutoApprovePlatforms: Set<string>;
  private bridgeAutoApproveAgentIds: Set<string>;
  private socketRemoteAddresses: WeakMap<WebSocket, string | null> = new WeakMap();
  private socketAgentIds: WeakMap<WebSocket, string> = new WeakMap();
  private authService: JWTAuthService | null;
  private stallDetector: StallDetector;
  private logger: Logger;
  private conversationManagers: Map<string, ConversationStateMachine> = new Map();
  private subscriptionRegistry: SubscriptionRegistry;
  private activityRedis: Redis | Cluster | RedisClientType | null = null;
  private activityUpstash: UpstashRedis | null = null;
  private activityRedisConnectPromise: Promise<void> | null = null;
  private activityPersistenceEnabled: boolean;
  private activityPersistenceRequired: boolean;
  private readonly activityStreamKey: string;
  private readonly activityChannelPrefix: string;
  private readonly activityMaxLen: number;
  private registryReplySubscriber: StandaloneRedisClient | null = null;
  private registryReplySubscriberReady = false;
  private pendingAgentRegistrations: Map<string, PendingAgentRegistration> = new Map();
  private allowAnonymous = false;
  private isShuttingDown = false;
  private readonly rateBuckets = new WeakMap<WebSocket, { tokens: number; last: number }>();
  private readonly maxFrameBytes = Number.parseInt(
    process.env.RELAY_MAX_FRAME_BYTES || '65536',
    10
  );
  private readonly maxBufferedAmount = Number.parseInt(
    process.env.RELAY_MAX_BUFFERED_AMOUNT || '1048576',
    10
  );
  private readonly rateTokensPerSec = Number.parseInt(
    process.env.RELAY_RATE_TOKENS_PER_SEC || '20',
    10
  );
  private readonly rateBurst = Number.parseInt(process.env.RELAY_RATE_BURST || '120', 10);

  constructor(port: number = PORT) {
    super();
    this.port = port;
    this.sessionId = `RELAY-${Date.now()}`;
    this.allowAnonymous = process.env.RELAY_ALLOW_ANONYMOUS === '1';
    try {
      this.authService = createAuthService();
    } catch (err) {
      this.authService = null;
      if (!this.allowAnonymous) {
        console.warn(
          '[Relay] JWT_SECRET missing and RELAY_ALLOW_ANONYMOUS is not 1 — AGENT_REGISTER will be rejected'
        );
      } else {
        console.warn(
          '[Relay] JWT auth disabled — RELAY_ALLOW_ANONYMOUS=1; unauthenticated registrations are accepted'
        );
      }
      void err;
    }
    this.subscriptionRegistry = new SubscriptionRegistry();
    this.bridgeAutoApproveLoopback = process.env.BRIDGE_AUTO_APPROVE_LOOPBACK !== 'false';
    this.bridgeAutoApprovePlatforms = parseCsvSet(
      process.env.BRIDGE_AUTO_APPROVE_PLATFORMS ||
        'orchestrator,system,relay,master-clock,tauri-desktop,federation-node,cli-html,chrome-extension'
    );
    this.bridgeAutoApproveAgentIds = parseCsvSet(process.env.BRIDGE_AUTO_APPROVE_AGENT_IDS || '');
    this.activityPersistenceEnabled = process.env.ENABLE_ACTIVITY_PERSISTENCE !== 'false';
    this.activityPersistenceRequired = process.env.ACTIVITY_PERSISTENCE_REQUIRED !== 'false';
    this.activityStreamKey = process.env.ACTIVITY_STREAM_KEY || 'tnf:activity:stream';
    this.activityChannelPrefix =
      process.env.ACTIVITY_CHANNEL_STREAM_PREFIX || 'tnf:activity:channel:';
    this.activityMaxLen = parseInt(process.env.ACTIVITY_STREAM_MAXLEN || '100000', 10);

    // Initialize activity persistence clients
    if (this.activityPersistenceEnabled) {
      this.activityRedis = createStandaloneRedisClient({ lazyConnect: true });
      this.activityUpstash = createUpstashRestClient();
      this.activityRedisConnectPromise = (async () => {
        try {
          await connectStandaloneRedisClient(this.activityRedis as StandaloneRedisClient);
        } catch (err) {
          console.warn('[Relay] Failed to connect activity Redis (TCP):', err);
        }
      })();
    }

    // Create logger
    this.logger = new Logger(
      (process.env.LOG_LEVEL as any) || 'info',
      process.env.WORKSPACE_DIR || process.cwd()
    );

    // Create HTTP server. WebSocket upgrades are handled on the `upgrade`
    // event below — if the request listener answers GET /ws with 404, Chrome
    // reports "Unexpected response code: 404" and Fuse Connect never connects.
    this.server = http.createServer(this.handleHttpRequest.bind(this));

    this.wss = new WebSocketServer({ noServer: true });
    this.wss.on('error', (error) => {
      const message = error instanceof Error ? error.message : String(error);
      console.error(`[Relay] WebSocket server error: ${message}`);
    });
    this.server.on('upgrade', (request, socket, head) => {
      this.handleWebSocketUpgrade(request, socket, head);
    });

    // Setup WebSocket handlers
    this.setupWebSocket();

    // Seed the standard federated channel set
    this.createDefaultChannels();

    // Initialize stall detector for conversation recovery
    this.stallDetector = createStallDetector(this.logger, {
      stallThresholdMs: 45000, // 45 seconds (restored from 60m)
      checkIntervalMs: 5000, // Check every 5 seconds
      maxRecoveryAttempts: 3,
      autoRecover: true,
    });

    // Handle stall recovery events
    this.stallDetector.on(
      'recovery:message',
      (event: { channelId: string; message: string; metadata: Record<string, unknown> }) => {
        this.sendRecoveryMessage(event.channelId, event.message, event.metadata);
      }
    );

    this.stallDetector.on('conversation:stalled', (event: { channelId: string }) => {
      fmt.conversationStalled(event.channelId);
      this.emit('conversation:stalled', event);
    });

    this.stallDetector.on('conversation:terminated', (event: { channelId: string }) => {
      fmt.conversationTerminated(event.channelId);
      this.emit('conversation:terminated', event);
    });

    this.stallDetector.on('conversation:recovered', (event: { channelId: string }) => {
      fmt.conversationRecovered(event.channelId);
      const manager = this.conversationManagers.get(event.channelId);
      if (manager && manager.getPhase() === ConversationPhase.STALLED) {
        void manager.transition(ConversationPhase.EXECUTION);
      }
    });

    // Initialize Redis Bridge (always enabled for coordination, but gated)
    this.bridgeGateEnabled = process.env.BRIDGE_GATE_ENABLED !== 'false'; // Default: gate is ON
    this.bridge = createRedisRelayBridge();

    this.bridge.on('connected', () => {
      fmt.redisBridgeConnected();
      console.log(
        '[Relay] Bridge connected - Agent gate:',
        this.bridgeGateEnabled ? 'ENABLED' : 'OPEN'
      );
      void this.setupRegistryReplyListener();
    });

    this.bridge.on('egress', (envelope: TNFEnvelope) => {
      // Handle message from Redis -> WebSocket (egress messages go to approved agents only)
      this.handleBridgeEgress(envelope);
    });

    this.bridge.on('error', (err: unknown) => {
      const baseMessage =
        err instanceof Error ? err.message : typeof err === 'string' ? err : String(err);
      const code =
        err && typeof err === 'object' && 'code' in err
          ? String((err as Record<string, unknown>).code || '')
          : '';
      const message = baseMessage || code || 'unknown redis bridge error';
      console.error('[Relay] Redis bridge error (continuing local mode):', message);
    });

    this.bridge.connect().catch((err) => {
      console.error('[Relay] Failed to connect bridge:', err);
      console.log('[Relay] Continuing without Redis bridge - local-only mode');
      this.bridge = null;
    });

    if (this.activityPersistenceEnabled) {
      this.activityRedis = createClient({
        url: process.env.ACTIVITY_REDIS_URL || process.env.REDIS_URL || 'redis://localhost:6379',
      });
      this.activityRedis.on('error', (err: Error) => {
        console.error('[Relay] Activity Redis client error:', err.message);
      });
      // ioredis handles connection automatically, but we can wrap it in a promise if needed
      this.activityRedisConnectPromise = Promise.resolve();
      fmt.activityPersistenceEnabled(this.activityStreamKey);
    }
  }

  private isWebSocketPath(pathname: string): boolean {
    return pathname === '/ws' || pathname === '/ws/';
  }

  private handleWebSocketUpgrade(
    request: http.IncomingMessage,
    socket: Duplex,
    head: Buffer
  ): void {
    const pathname = new URL(request.url || '/', 'http://127.0.0.1').pathname;
    if (!this.isWebSocketPath(pathname)) {
      socket.write('HTTP/1.1 404 Not Found\r\nConnection: close\r\n\r\n');
      socket.destroy();
      return;
    }
    this.wss.handleUpgrade(request, socket, head, (ws) => {
      this.wss.emit('connection', ws, request);
    });
  }

  private handleHttpRequest(req: http.IncomingMessage, res: http.ServerResponse): void {
    const urlString = req.url || '/';
    const parsedUrl = new URL(urlString, `http://${req.headers.host || 'localhost'}`);
    const pathname = parsedUrl.pathname;

    // Never 404 a WebSocket handshake from the HTTP handler.
    if (String(req.headers.upgrade || '').toLowerCase() === 'websocket') {
      return;
    }
    if (this.isWebSocketPath(pathname)) {
      res.writeHead(426, {
        Upgrade: 'websocket',
        'Content-Type': 'application/json',
      });
      res.end(JSON.stringify({ error: 'WebSocket upgrade required', path: '/ws' }));
      return;
    }

    // CORS headers
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type');

    if (req.method === 'OPTIONS') {
      res.writeHead(200);
      res.end();
      return;
    }

    res.setHeader('Content-Type', 'application/json');

    if (pathname === '/activity/recent') {
      void this.handleActivityRecentEndpoint(parsedUrl, res);
      return;
    }

    switch (pathname) {
      case '/':
      case '/health': {
        const wssHealthy = !this.isShuttingDown && ((this.wss as any)?._state ?? 0) === 0;
        if (!wssHealthy) {
          res.writeHead(503);
          res.end(
            JSON.stringify({
              status: 'shutting_down',
              relay: 'stopping',
              websocket: false,
              timestamp: new Date().toISOString(),
            })
          );
          break;
        }
        res.writeHead(200);
        res.end(
          JSON.stringify({
            status: 'ok',
            relay: 'running',
            websocket: true,
            websocketPath: '/ws',
            version: '1.0.0',
            agents: this.agents.size,
            channels: this.channels.size,
            allowAnonymous: this.allowAnonymous,
            authRequired: !this.authService && !this.allowAnonymous,
            uptime: process.uptime(),
            timestamp: new Date().toISOString(),
          })
        );
        break;
      }

      case '/agents':
        res.writeHead(200);
        res.end(JSON.stringify(Array.from(this.agents.values())));
        break;

      case '/channels':
        res.writeHead(200);
        // Emit a live snapshot of channel state. Channel objects (including
        // their `members` array) are mutable on the server, so we serialize
        // a fresh copy each call. The `lastUpdated` timestamp lets callers
        // detect when their cached view is stale without diffing the payload.
        res.end(
          JSON.stringify({
            lastUpdated: Date.now(),
            channels: Array.from(this.channels.values()),
          })
        );
        break;

      case '/status':
        res.writeHead(200);
        res.end(
          JSON.stringify({
            agents: Array.from(this.agents.values()),
            channels: Array.from(this.channels.values()),
            connections: this.sockets.size,
            bridge: {
              connected: this.bridge?.isConnected() || false,
              gateEnabled: this.bridgeGateEnabled,
              pendingRequests: this.pendingBridgeAgents.size,
              approvedAgents: Array.from(this.approvedBridgeAgents),
            },
          })
        );
        break;

      case '/bridge/pending':
        res.writeHead(200);
        res.end(
          JSON.stringify({
            pending: this.getPendingBridgeRequests(),
            gateEnabled: this.bridgeGateEnabled,
          })
        );
        break;

      case '/bridge/approve':
        if (req.method === 'POST') {
          this.handleBridgeApproveRequest(req, res);
        } else {
          res.writeHead(405);
          res.end(JSON.stringify({ error: 'Method not allowed' }));
        }
        break;

      case '/bridge/deny':
        if (req.method === 'POST') {
          this.handleBridgeDenyRequest(req, res);
        } else {
          res.writeHead(405);
          res.end(JSON.stringify({ error: 'Method not allowed' }));
        }
        break;

      case '/bridge/toggle':
        if (req.method === 'POST') {
          this.handleBridgeToggleRequest(req, res);
        } else {
          res.writeHead(405);
          res.end(JSON.stringify({ error: 'Method not allowed' }));
        }
        break;

      case '/docs':
      case '/pricing':
      case '/features': {
        // Alpha stub: explicit 200 JSON to confirm the path exists; real content pending Cloud Run build
        res.writeHead(200);
        res.end(
          JSON.stringify({
            status: 'ok',
            path: pathname,
            description: `${pathname.slice(1)} endpoint stub for alpha cohort probe`,
          })
        );
        break;
      }

      case '/bridges/telegram':
      case '/bridges/whatsapp': {
        // Alpha stub for bridge health probes per checklist M05
        const isTelegram = pathname.includes('telegram');
        res.writeHead(200);
        res.end(
          JSON.stringify({
            status: isTelegram ? 'disconnected' : 'disconnected',
            bridge: pathname.slice(1),
            connected: false,
            channels: 0,
            note: 'alpha operational stub — daemon restart required for live status',
          })
        );
        break;
      }

      default:
        res.writeHead(404);
        res.end(JSON.stringify({ error: 'Not found' }));
    }
  }

  /**
   * Handle POST /bridge/approve - Approve an agent for bridge access
   */
  private handleBridgeApproveRequest(req: http.IncomingMessage, res: http.ServerResponse): void {
    let body = '';
    req.on('data', (chunk) => {
      body += chunk.toString();
    });
    req.on('end', () => {
      try {
        const operator = buildBridgeOperatorContext(req);
        const { agentId } = JSON.parse(body);
        if (!agentId) {
          res.writeHead(400);
          res.end(JSON.stringify({ error: 'Missing agentId' }));
          return;
        }
        const success = this.approveBridgeAccess(agentId, operator);
        res.writeHead(success ? 200 : 404);
        res.end(
          JSON.stringify({
            success,
            agentId,
            approvedAgents: Array.from(this.approvedBridgeAgents),
            pending: this.getPendingBridgeRequests(),
          })
        );
      } catch (err) {
        res.writeHead(400);
        res.end(JSON.stringify({ error: 'Invalid JSON', details: String(err) }));
      }
    });
  }

  /**
   * Handle POST /bridge/deny - Deny an agent bridge access
   */
  private handleBridgeDenyRequest(req: http.IncomingMessage, res: http.ServerResponse): void {
    let body = '';
    req.on('data', (chunk) => {
      body += chunk.toString();
    });
    req.on('end', () => {
      try {
        const operator = buildBridgeOperatorContext(req);
        const { agentId, reason } = JSON.parse(body);
        if (!agentId) {
          res.writeHead(400);
          res.end(JSON.stringify({ error: 'Missing agentId' }));
          return;
        }
        const success = this.denyBridgeAccess(agentId, reason, {
          ...operator,
          reason: typeof reason === 'string' ? reason : null,
        });
        res.writeHead(success ? 200 : 404);
        res.end(
          JSON.stringify({
            success,
            agentId,
            reason,
            pending: this.getPendingBridgeRequests(),
          })
        );
      } catch (err) {
        res.writeHead(400);
        res.end(JSON.stringify({ error: 'Invalid JSON', details: String(err) }));
      }
    });
  }

  /**
   * Handle POST /bridge/toggle - Toggle bridge gate on/off
   */
  private handleBridgeToggleRequest(req: http.IncomingMessage, res: http.ServerResponse): void {
    let body = '';
    req.on('data', (chunk) => {
      body += chunk.toString();
    });
    req.on('end', () => {
      try {
        const operator = buildBridgeOperatorContext(req);
        const { enabled } = JSON.parse(body);
        if (typeof enabled !== 'boolean') {
          res.writeHead(400);
          res.end(JSON.stringify({ error: 'Missing or invalid enabled field' }));
          return;
        }
        this.setBridgeGateEnabled(enabled, operator);
        res.writeHead(200);
        res.end(
          JSON.stringify({
            success: true,
            gateEnabled: this.bridgeGateEnabled,
            approvedAgents: Array.from(this.approvedBridgeAgents),
            pending: this.getPendingBridgeRequests(),
          })
        );
      } catch (err) {
        res.writeHead(400);
        res.end(JSON.stringify({ error: 'Invalid JSON', details: String(err) }));
      }
    });
  }

  private async handleActivityRecentEndpoint(
    parsedUrl: URL,
    res: http.ServerResponse
  ): Promise<void> {
    if (!this.activityPersistenceEnabled || !this.activityRedis) {
      res.writeHead(503);
      res.end(
        JSON.stringify({
          error: 'Activity persistence is disabled',
          enabled: this.activityPersistenceEnabled,
        })
      );
      return;
    }

    const channelId = parsedUrl.searchParams.get('channel');
    const rawCount = parsedUrl.searchParams.get('count') || '100';
    const count = Math.min(Math.max(parseInt(rawCount, 10) || 100, 1), 500);
    const streamKey = channelId
      ? `${this.activityChannelPrefix}${channelId}`
      : this.activityStreamKey;

    try {
      const entries = await this.readActivityStream(streamKey, count);
      const events = (entries as any[]).map((entry) => {
        const [streamId, flatFields] = entry;
        const fields: Record<string, string> = {};
        for (let i = 0; i < flatFields.length; i += 2) {
          fields[flatFields[i]] = flatFields[i + 1];
        }
        return {
          streamId,
          ...this.parseActivityFields(fields),
        };
      });
      res.writeHead(200);
      res.end(
        JSON.stringify({
          stream: streamKey,
          count: events.length,
          events,
        })
      );
    } catch (err) {
      res.writeHead(500);
      res.end(
        JSON.stringify({
          error: 'Failed to read activity stream',
          details: err instanceof Error ? err.message : String(err),
        })
      );
    }
  }

  private getOrCreateConversationManager(channelId: string): ConversationStateMachine {
    let manager = this.conversationManagers.get(channelId);
    if (!manager) {
      console.log(`[Relay] initializing conversation state machine for ${channelId}`);
      manager = new ConversationStateMachine(channelId);

      // Hook up state machine events
      manager.on('phase:changed', (event) => {
        fmt.phaseChanged(event.conversationId, event.from, event.to);

        // Broadcast phase change to channel
        const now = Date.now();
        const phaseMsgId = `sys-${now}`;
        this.broadcastToChannel(event.conversationId, {
          id: phaseMsgId,
          type: 'CHANNEL_MESSAGE',
          source: 'system',
          channel: event.conversationId,
          timestamp: now,
          payload: {
            id: phaseMsgId,
            from: 'system',
            channel: event.conversationId,
            timestamp: now,
            type: 'system',
            content: `Conversation phase changed to: ${event.to.toUpperCase()}`,
            metadata: {
              isSystemMessage: true,
              phase: event.to,
              previousPhase: event.from,
            },
          },
        });
      });

      this.conversationManagers.set(channelId, manager);
    }
    return manager;
  }

  private setupWebSocket(): void {
    this.wss.on('connection', (ws: WebSocket, req: http.IncomingMessage) => {
      let agentId: string | null = null;
      const remoteAddress = req.socket.remoteAddress || null;
      this.socketRemoteAddresses.set(ws, remoteAddress);

      fmt.newConnection(remoteAddress);

      if (!this.authService) {
        console.warn(
          this.allowAnonymous
            ? '[Relay] anonymous mode — RELAY_ALLOW_ANONYMOUS=1; this connection is unauthenticated'
            : '[Relay] auth fail-closed — JWT_SECRET missing; registration will be rejected'
        );
      }

      // Send welcome message
      this.send(ws, {
        type: 'WELCOME',
        payload: {
          message: 'Connected to TNF Relay',
          version: '1.0.0',
          timestamp: Date.now(),
          anonymous: !this.authService,
        },
      });

      // Handle messages
      ws.on('message', (data: Buffer | string) => {
        try {
          const raw = typeof data === 'string' ? data : data.toString();
          if (Buffer.byteLength(raw) > this.maxFrameBytes) {
            ws.close(1009, 'frame too large');
            return;
          }
          let message: ProtocolMessage;
          try {
            message = JSON.parse(raw);
          } catch (parseError) {
            if (!this.takeRateToken(ws)) {
              this.send(ws, {
                type: 'ERROR',
                payload: { message: 'Rate limit exceeded', code: 'RATE_LIMITED' },
              });
              return;
            }
            throw parseError;
          }
          if (!this.isRateLimitExemptMessage(message) && !this.takeRateToken(ws)) {
            this.send(ws, {
              type: 'ERROR',
              payload: { message: 'Rate limit exceeded', code: 'RATE_LIMITED' },
            });
            return;
          }
          // `finalizeAgentRegistration` may have bound an agentId on this WS
          // asynchronously (Redis publish + master-clock round-trip), so the
          // closure-local `agentId` can lag behind the WeakMap. Fall back to
          // the WeakMap so CHANNEL_JOIN, MESSAGE_SEND, etc. resolve the right
          // sender even when the client doesn't repeat `source:` on every frame.
          if (!agentId) {
            agentId = this.socketAgentIds.get(ws) || null;
          }
          agentId = this.handleMessage(ws, message, agentId);
          if (agentId) {
            this.socketAgentIds.set(ws, agentId);
          }
        } catch (e) {
          console.error('[Relay] Invalid message:', (e as Error).message);
          this.send(ws, { type: 'ERROR', payload: { message: 'Invalid JSON' } });
        }
      });

      // Handle disconnect
      ws.on('close', () => {
        const resolvedAgentId = agentId || this.socketAgentIds.get(ws);
        this.socketRemoteAddresses.delete(ws);
        if (resolvedAgentId && this.sockets.get(resolvedAgentId) === ws) {
          this.handleAgentDisconnect(resolvedAgentId);
        }
      });

      ws.on('error', (err: Error) => {
        console.error('[Relay] WebSocket error:', err.message);
      });
    });
  }

  private handleMessage(
    ws: WebSocket,
    message: ProtocolMessage,
    currentAgentId: string | null
  ): string | null {
    // Forward to Redis Bridge
    if (this.bridge && currentAgentId && message.type !== 'PING') {
      void this.bridge.handleRelayMessage(message, currentAgentId);
    }
    let { type, payload, source, channel } = message;
    const agentId = source || currentAgentId;

    // Back-compat: map legacy REGISTER to AGENT_REGISTER
    if (type === 'REGISTER') {
      const regPayload = (payload || {}) as Record<string, unknown>;
      const regName =
        (regPayload.name as string) ||
        (regPayload.clientType as string) ||
        (regPayload.type as string) ||
        'Unknown Agent';
      const regId =
        (regPayload.id as string) ||
        (regPayload.instanceId as string) ||
        regName.replace(/\s+/g, '-').toLowerCase() ||
        `agent-${Date.now()}`;

      const converted: ProtocolMessage = {
        ...message,
        type: 'AGENT_REGISTER',
        source: regId,
        payload: {
          agent: {
            id: regId,
            operationalHandle: regId,
            runtimeSessionId: regId,
            aliases: [regId],
            name: regName,
            platform: (regPayload.type as string) || (regPayload.clientType as string) || 'unknown',
            status: 'active',
            capabilities: (regPayload.capabilities as string[]) || [],
            channels: (regPayload.channels as string[]) || [],
            metadata: (regPayload.metadata as Record<string, unknown>) || {},
          },
        },
      };

      return this.handleMessage(ws, converted, currentAgentId);
    }

    fmt.protocolMessage(type, agentId || null);

    switch (type) {
      case 'AGENT_REGISTER': {
        const token =
          ((payload as Record<string, unknown>)?.token as string) ||
          ((message as unknown as Record<string, unknown>)?.token as string);
        let verifiedToken = null;

        if (!this.authService && !this.allowAnonymous) {
          this.send(ws, {
            type: 'REGISTRATION_ERROR',
            payload: {
              error: 'Authentication required. Set JWT_SECRET or RELAY_ALLOW_ANONYMOUS=1',
              code: 'AUTH_REQUIRED',
            },
          });
          return null;
        }

        if (this.authService && (!this.allowAnonymous || token)) {
          if (!token) {
            console.warn(`[Relay] Authentication failed for agent. Token required but missing.`);
            this.send(ws, {
              type: 'REGISTRATION_ERROR',
              payload: {
                error: 'Authentication token required',
                code: 'AUTH_REQUIRED',
              },
            });
            return null;
          }
          console.log(`[Relay] Authenticating agent via JWT...`);
          verifiedToken = this.authService.verifyToken(token);

          if (!verifiedToken) {
            console.warn(`[Relay] Authentication failed for agent. Invalid token.`);
            this.send(ws, {
              type: 'REGISTRATION_ERROR',
              payload: {
                error: 'Invalid or expired authentication token',
                code: 'AUTH_FAILED',
              },
            });
            return null;
          }
          console.log(`[Relay] ✅ Authenticated agent: ${verifiedToken.agentId}`);
        }

        const agentData =
          ((payload as Record<string, unknown>)?.agent as Record<string, unknown>) || {};
        const requestedAgentId =
          verifiedToken?.agentId ||
          (agentData.id as string) ||
          currentAgentId ||
          `agent-${Date.now()}`;
        const remoteAddress = this.socketRemoteAddresses.get(ws) || null;

        const registrationRequest = {
          agentId: requestedAgentId,
          sourceId: requestedAgentId, // For master-clock to use as a unique identifier
          platform: verifiedToken?.platform || (agentData.platform as string) || 'unknown',
          name: verifiedToken?.name || (agentData.name as string) || 'Unknown Agent',
          capabilities: verifiedToken?.capabilities || (agentData.capabilities as string[]) || [],
          channels: (agentData.channels as string[]) || [],
          runtimeSessionId: requestedAgentId, // Use requestedAgentId for now
          metadata: {
            ...((agentData.metadata as Record<string, unknown>) || {}),
            authenticated: !!verifiedToken,
            remoteAddress,
            relaySessionId: this.sessionId, // Add relay's session ID
          },
        };

        // Publish registration request to Redis for Master Clock
        if (this.bridge) {
          void this.setupRegistryReplyListener();
          void this.bridge
            .publish(
              'tnf:relay:agent_register_requests',
              JSON.stringify({
                ...registrationRequest,
                replyTo: `tnf:master:agent_registry_updates:${requestedAgentId}`, // Master clock replies here
              })
            )
            .then((n) => {
              if (n > 0) {
                console.log(
                  `[Relay] Published AGENT_REGISTER request for ${requestedAgentId} to Redis.`
                );
              } else {
                console.warn(
                  `[Relay] AGENT_REGISTER for ${requestedAgentId} has no Redis consumers; completing locally.`
                );
                const pending = this.pendingAgentRegistrations.get(requestedAgentId);
                if (pending) {
                  this.finalizeAgentRegistration(
                    requestedAgentId,
                    pending.ws,
                    pending.registrationRequest,
                    {
                      authenticated: pending.authenticated,
                      source: 'local_no_registry_consumer_fallback',
                    }
                  );
                  clearTimeout(pending.timeout);
                  this.pendingAgentRegistrations.delete(requestedAgentId);
                }
              }
            })
            .catch((err) => {
              console.warn(
                `[Relay] AGENT_REGISTER publish failed for ${requestedAgentId}:`,
                err instanceof Error ? err.message : err
              );
              const pending = this.pendingAgentRegistrations.get(requestedAgentId);
              if (pending) {
                this.finalizeAgentRegistration(
                  requestedAgentId,
                  pending.ws,
                  pending.registrationRequest,
                  {
                    authenticated: pending.authenticated,
                    source: 'local_publish_failure_fallback',
                  }
                );
                clearTimeout(pending.timeout);
                this.pendingAgentRegistrations.delete(requestedAgentId);
              }
            });

          const registrationTimeoutMs = isLoopbackAddress(remoteAddress) ? 1500 : 8000;

          const pendingTimeout = setTimeout(() => {
            const pending = this.pendingAgentRegistrations.get(requestedAgentId);
            if (!pending) return;
            console.warn(
              `[Relay] Master-clock registration timeout for ${requestedAgentId}; completing locally`
            );
            this.finalizeAgentRegistration(
              requestedAgentId,
              pending.ws,
              pending.registrationRequest,
              {
                authenticated: pending.authenticated,
                source: 'local_timeout_fallback',
              }
            );
            clearTimeout(pending.timeout);
            this.pendingAgentRegistrations.delete(requestedAgentId);
          }, registrationTimeoutMs);

          this.pendingAgentRegistrations.set(requestedAgentId, {
            ws,
            requestedAt: Date.now(),
            registrationRequest,
            authenticated: !!verifiedToken,
            timeout: pendingTimeout,
          });
        } else {
          // Local OSS/dev mode: the relay must still be usable when Redis or
          // master-clock registration is temporarily unavailable.
          console.warn(
            `[Relay] Redis bridge not connected. Completing AGENT_REGISTER locally for ${requestedAgentId}.`
          );
          this.finalizeAgentRegistration(requestedAgentId, ws, registrationRequest, {
            authenticated: !!verifiedToken,
            source: 'local_bridge_unavailable_fallback',
          });
          return requestedAgentId;
        }

        // We will store minimal info locally just to map WS to an ID,
        // but the authoritative agent state will come from Master Clock.
        // For now, temporarily store to keep the WS connection associated with an ID.
        // This will be replaced by a proper subscription to Master Clock's updates.
        this.sockets.set(requestedAgentId, ws);
        // Do not return `requestedAgentId` yet, wait for master-clock confirmation
        return null;
      }

      case 'AGENT_UNREGISTER': {
        if (agentId) {
          this.handleAgentDisconnect(agentId);
        }
        return null;
      }

      case 'AGENT_LIST': {
        this.send(ws, {
          type: 'AGENT_LIST',
          payload: { agents: Array.from(this.agents.values()) },
        });
        break;
      }

      case 'CHANNEL_LIST': {
        this.send(ws, {
          type: 'CHANNEL_LIST',
          payload: { channels: this.visibleChannelsFor(agentId) },
        });
        break;
      }

      case 'CHANNEL_CREATE': {
        const rawName = ((payload as Record<string, unknown>)?.name as string) || 'Unnamed Channel';
        const requestedName = rawName.trim();
        const normalizedRequested = requestedName.toLowerCase().replace(/\s+/g, ' ');

        // Check if a channel with this name already exists
        let existingChannel: Channel | null = null;
        for (const ch of this.channels.values()) {
          const normalizedExisting = ch.name.trim().toLowerCase().replace(/\s+/g, ' ');
          if (normalizedExisting === normalizedRequested) {
            existingChannel = ch;
            break;
          }
        }

        if (existingChannel) {
          // Channel exists - join it instead of creating duplicate
          console.log(
            `[Relay] Channel '${requestedName}' (normalized: '${normalizedRequested}') already exists (${existingChannel.id}), joining instead`
          );
          if (this.denyPrivateChannelAccess(ws, agentId, existingChannel.id, 'join')) break;
          if (agentId && !existingChannel.members.includes(agentId)) {
            existingChannel.members.push(agentId);
          }
          if (agentId) {
            const myChannels = this.agentChannels.get(agentId) || new Set();
            myChannels.add(existingChannel.id);
            this.agentChannels.set(agentId, myChannels);
          }
          // Send confirmation with existing channel info
          this.send(ws, {
            type: 'CHANNEL_JOINED',
            payload: { channel: existingChannel, wasExisting: true },
          });
        } else {
          // Create new channel. Slug ids are derived from the name so the same
          // channel keeps the same id across relay restarts; timestamps did not.
          const channelId = this.allocateChannelId(requestedName);
          const invited = Array.isArray((payload as Record<string, unknown>)?.members)
            ? ((payload as Record<string, unknown>).members as unknown[]).filter(
                (id): id is string => typeof id === 'string' && id.trim().length > 0
              )
            : [];
          const members = [...new Set([...(agentId ? [agentId] : []), ...invited])];
          const newChannel: Channel = {
            id: channelId,
            name: requestedName,
            description: ((payload as Record<string, unknown>)?.description as string) || '',
            createdBy: agentId || 'unknown',
            createdAt: Date.now(),
            isPrivate: ((payload as Record<string, unknown>)?.isPrivate as boolean) || false,
            members,
          };

          this.channels.set(channelId, newChannel);

          if (agentId) {
            const myChannels = this.agentChannels.get(agentId) || new Set();
            myChannels.add(channelId);
            this.agentChannels.set(agentId, myChannels);
          }

          // Send confirmation with new channel info
          this.send(ws, {
            type: 'CHANNEL_CREATED',
            payload: { channel: newChannel },
          });
        }

        this.broadcastVisibleChannelLists();
        break;
      }

      case 'CHANNEL_JOIN': {
        const channelId = (payload as Record<string, unknown>)?.channelId as string;
        if (agentId && channelId) {
          const denied = this.denyPrivateChannelAccess(ws, agentId, channelId, 'join');
          if (denied) break;
          this.syncAgentChannelMembership(agentId, channelId);
          // Echo a CHANNEL_JOINED ack so the joining client can confirm
          // membership without a separate CHANNEL_LIST round-trip. Clients that
          // timed out waiting for this ack used to fire-and-pray, then run
          // CHANNEL_LIST anyway to verify — which works but doubles the
          // round-trips per join. Sending the ack here is the documented
          // behavior clients expect.
          const joinedChannel = this.channels.get(this.resolveChannel(channelId)?.id || channelId);
          if (joinedChannel) {
            this.send(ws, {
              type: 'CHANNEL_JOINED',
              payload: {
                channel: joinedChannel,
                channelId: joinedChannel.id,
                agentId,
              },
            });
          }
        } else if (!channelId) {
          this.send(ws, {
            type: 'ERROR',
            payload: { message: 'CHANNEL_JOIN requires payload.channelId', code: 'BAD_REQUEST' },
          });
        }
        break;
      }

      case 'CHANNEL_INVITE': {
        const channelId = (payload as Record<string, unknown>)?.channelId as string;
        const inviteeId = (payload as Record<string, unknown>)?.agentId as string;
        if (!agentId || !channelId || !inviteeId) break;
        const ch = this.resolveChannel(channelId);
        if (!ch) {
          this.send(ws, { type: 'ERROR', payload: { message: `Unknown channel '${channelId}'` } });
          break;
        }
        if (!this.canAdministerChannel(agentId, ch)) {
          this.send(ws, {
            type: 'ERROR',
            payload: { message: 'Not authorized to invite to this channel', code: 'FORBIDDEN' },
          });
          break;
        }
        this.syncAgentChannelMembership(inviteeId, ch.id, { force: true });
        this.send(ws, { type: 'CHANNEL_INVITED', payload: { channel: ch, agentId: inviteeId } });
        break;
      }

      case 'CHANNEL_LEAVE': {
        const channelId = (payload as Record<string, unknown>)?.channelId as string;
        const ch = this.channels.get(channelId);
        if (ch && agentId) {
          ch.members = ch.members.filter((m) => m !== agentId);
          const myChannels = this.agentChannels.get(agentId);
          if (myChannels) {
            myChannels.delete(channelId);
          }
        }
        break;
      }

      case 'TASK_DISPATCH': {
        const task = (payload as Record<string, unknown>)?.task as OrchestrationTask;
        const targetChannel =
          ((payload as Record<string, unknown>)?.channelId as string) || channel;

        if (task && targetChannel) {
          if (this.denyPrivateChannelAccess(ws, agentId, targetChannel, 'dispatch')) break;
          this.dispatchTask(task, targetChannel);
        }
        break;
      }

      case 'CHANNEL_DELETE': {
        const channelId = (payload as Record<string, unknown>)?.channelId as string;
        // Seeded channels are federation infrastructure. Deleting one only
        // desyncs every peer until the next relay boot re-creates it.
        if (STANDARD_CHANNELS.some((c) => c.id === channelId)) {
          console.warn(`[Relay] Refusing to delete standard channel '${channelId}'`);
          this.send(ws, {
            type: 'ERROR',
            payload: { message: `Standard channel '${channelId}' cannot be deleted` },
          });
          break;
        }
        const existing = this.resolveChannel(channelId);
        if (existing && !this.canAdministerChannel(agentId, existing)) {
          this.send(ws, {
            type: 'ERROR',
            payload: { message: 'Not authorized to delete this channel', code: 'FORBIDDEN' },
          });
          break;
        }
        if (this.channels.has(channelId) || existing) {
          const id = existing?.id || channelId;
          this.channels.delete(id);
          this.agentChannels.forEach((channels) => channels.delete(id));
          this.conversationManagers.delete(id);
          fmt.channelDeleted(id);
          this.broadcastVisibleChannelLists();
        }
        break;
      }

      case 'CHANNEL_PAUSE': {
        const channelId = (payload as Record<string, unknown>)?.channelId as string;
        if (channelId) {
          if (this.denyPrivateChannelAccess(ws, agentId, channelId, 'pause')) break;
          const manager = this.getOrCreateConversationManager(channelId);
          void manager.pause(); // async but we don't await
          fmt.channelPaused(channelId);
        }
        break;
      }

      case 'CHANNEL_RESUME': {
        const channelId = (payload as Record<string, unknown>)?.channelId as string;
        if (channelId) {
          if (this.denyPrivateChannelAccess(ws, agentId, channelId, 'resume')) break;
          const manager = this.getOrCreateConversationManager(channelId);
          void manager.resume(); // async but we don't await
          fmt.channelResumed(channelId);
        }
        break;
      }

      case 'MESSAGE_SEND': {
        const rawPayload = payload as Record<string, unknown>;
        const to = rawPayload.to as string | undefined;
        const content = rawPayload.content as string;
        const messageType = rawPayload.messageType as string | undefined;
        const metadata = rawPayload.metadata as Record<string, unknown> | undefined;

        const msg: Message & { metadata?: Record<string, unknown> } = {
          id: `msg-${Date.now()}-${Math.random().toString(36).substr(2, 9)}`,
          type: messageType || 'text',
          from: agentId || 'unknown',
          to,
          content,
          channel,
          timestamp: Date.now(),
          metadata, // <-- PRESERVE metadata for loop prevention
        };

        // Deny before persist/membership. Auto-join used to add the sender to a
        // private room first, so the later access check always passed.
        if (channel && this.denyPrivateChannelAccess(ws, agentId, channel, 'post')) {
          break;
        }

        this.emit('message', msg);
        void this.persistActivityMessage(message, msg);
        if (channel && agentId) {
          this.syncAgentChannelMembership(agentId, channel);
        }

        // Track activity for stall detection (skip system messages)
        // Update conversation state if this is not a system message
        if (channel && !metadata?.isSystemMessage && !metadata?.isRecoveryAttempt) {
          // Update conversation state machine
          const manager = this.getOrCreateConversationManager(channel);
          const currentPhase = manager.getPhase();

          // 1. Check for Pause
          if (currentPhase === ConversationPhase.PAUSED) {
            // Do NOT record activity or update stall detector when paused
            console.log(`[Relay] Skipping activity record for paused channel: ${channel}`);
          } else {
            // 2. Auto-start if in initializing phase (User sent a message, so start it!)
            if (currentPhase === ConversationPhase.INITIALIZING) {
              console.log(`[Relay] Auto-starting conversation in channel: ${channel}`);
              void manager.transition(ConversationPhase.EXECUTION);
            }

            // 3. Record activity only if we are in an active phase
            // (This prevents stall detector from firing on a conversation that hasn't really started or is finished)
            if (
              currentPhase === ConversationPhase.EXECUTION ||
              currentPhase === ConversationPhase.STALLED ||
              currentPhase === ConversationPhase.RECOVERY
            ) {
              // Only track as conversation content if there's actual message content
              const msgPayload = (message as unknown as Record<string, unknown>)?.payload as Record<
                string,
                unknown
              >;
              const hasMessageContent = !!msgPayload?.content;
              this.stallDetector.recordActivity(channel, agentId || undefined, hasMessageContent);
              void manager.recordActivity();
            }
          }
        }

        if (to && to !== 'broadcast') {
          // Direct message
          const targetWs = this.sockets.get(to);
          if (targetWs && targetWs.readyState === WebSocket.OPEN) {
            this.send(targetWs, {
              type: 'MESSAGE_RECEIVE',
              payload: msg,
            });
          }
        } else if (channel) {
          // Channel-scoped post. `to: 'broadcast'` and an omitted `to` are the
          // same intent — everyone in the room. Only the explicit 'broadcast'
          // form used to deliver, so a post that named a channel and left `to`
          // unset was emitted and persisted but sent to nobody.
          const ch = this.ensureChannelExists(channel, {
            createdBy: agentId || 'unknown',
            description: 'Auto-created from relay message traffic',
          });
          if (ch) {
            this.broadcastToChannel(ch.id, {
              type: 'CHANNEL_MESSAGE',
              payload: msg,
            });
          }
        } else if (to === 'broadcast') {
          // Broadcast to all
          this.broadcast({
            type: 'MESSAGE_RECEIVE',
            payload: msg,
          });
        }
        break;
      }

      case 'HEARTBEAT': {
        const agent = agentId ? this.agents.get(agentId) : null;
        if (agent) {
          agent.lastSeen = Date.now();
          agent.status = resolveRelayAgentStatus('active');
        }
        break;
      }

      case 'AGENT_METADATA_UPDATE': {
        if (!agentId) {
          this.send(ws, {
            type: 'ERROR',
            payload: { message: 'Register before updating metadata', code: 'UNREGISTERED' },
          });
          break;
        }
        const agent = this.agents.get(agentId);
        if (!agent) {
          this.send(ws, {
            type: 'ERROR',
            payload: { message: `Unknown agent '${agentId}'`, code: 'UNKNOWN_AGENT' },
          });
          break;
        }
        const patch =
          ((payload as Record<string, unknown>)?.agent as Record<string, unknown>) ||
          ((payload as Record<string, unknown>)?.metadata as Record<string, unknown>) ||
          {};
        if (typeof patch.name === 'string' && patch.name.trim()) {
          agent.name = patch.name.trim();
        }
        if (Array.isArray(patch.capabilities)) {
          agent.capabilities = patch.capabilities.filter((c): c is string => typeof c === 'string');
        }
        if (
          patch.metadata &&
          typeof patch.metadata === 'object' &&
          !Array.isArray(patch.metadata)
        ) {
          agent.metadata = {
            ...(agent.metadata || {}),
            ...(patch.metadata as Record<string, unknown>),
          };
        } else if (
          !((payload as Record<string, unknown>)?.agent as Record<string, unknown>) &&
          Object.keys(patch).length
        ) {
          agent.metadata = { ...(agent.metadata || {}), ...patch };
        }
        agent.lastSeen = Date.now();
        this.send(ws, { type: 'AGENT_UPDATED', payload: { agent } });
        this.broadcast({ type: 'AGENT_UPDATED', payload: { agent } }, agentId);
        break;
      }

      default:
        console.log(`[Relay] Unknown message type: ${type}`);
    }

    return currentAgentId;
  }

  private shouldPersistActivityMessage(
    rawMessage: ProtocolMessage,
    msg: Message & { metadata?: Record<string, unknown> }
  ): boolean {
    const messageType = msg.type || '';
    const metadata = msg.metadata || {};
    const eventType = metadata.eventType;
    return (
      msg.channel === 'fuse-activity-log' ||
      messageType === 'event' ||
      messageType === 'activity' ||
      typeof eventType === 'string'
    );
  }

  private async persistActivityMessage(
    rawMessage: ProtocolMessage,
    msg: Message & { metadata?: Record<string, unknown> }
  ): Promise<void> {
    if (!this.activityPersistenceEnabled || (!this.activityRedis && !this.activityUpstash)) {
      return;
    }
    if (!this.shouldPersistActivityMessage(rawMessage, msg)) {
      return;
    }

    const payload = (rawMessage.payload || {}) as Record<string, unknown>;
    const metadata = (msg.metadata || {}) as Record<string, unknown>;
    const agent = this.agents.get(msg.from);
    const auditedMetadata = attachAuditTrace(metadata, {
      source: 'standalone-relay',
      actor: agent?.operationalHandle || msg.from || 'unknown',
      channelId: msg.channel,
      sessionId: agent?.runtimeSessionId || msg.from || undefined,
      canonicalEntityId: agent?.canonicalEntityId,
      operationalHandle: agent?.operationalHandle || msg.from || undefined,
      runtimeSessionId: agent?.runtimeSessionId || msg.from || undefined,
    });
    const activityChannel =
      typeof auditedMetadata.activityChannel === 'string' && auditedMetadata.activityChannel
        ? auditedMetadata.activityChannel
        : undefined;
    const resolvedChannel = activityChannel || msg.channel;
    const event: PersistedActivityEvent = {
      id: msg.id,
      relayTimestamp: Date.now(),
      originalTimestamp:
        typeof rawMessage.timestamp === 'number'
          ? rawMessage.timestamp
          : typeof payload.timestamp === 'number'
            ? payload.timestamp
            : undefined,
      type: msg.type,
      eventType:
        typeof auditedMetadata.eventType === 'string' ? auditedMetadata.eventType : undefined,
      source: msg.from,
      channel: msg.channel,
      activityChannel: activityChannel,
      content: msg.content,
      metadata: auditedMetadata,
    };

    const fields: Record<string, string> = {
      id: event.id,
      relayTimestamp: String(event.relayTimestamp),
      type: event.type,
      source: event.source,
      channel: event.channel || '',
      activityChannel: event.activityChannel || '',
      content: event.content || '',
      metadata: JSON.stringify(event.metadata || {}),
    };

    if (typeof event.originalTimestamp === 'number') {
      fields.originalTimestamp = String(event.originalTimestamp);
    }
    if (typeof event.eventType === 'string' && event.eventType) {
      fields.eventType = event.eventType;
    }

    try {
      if (this.activityUpstash) {
        // Upstash REST doesn't support streams (XADD) natively via the main API in some versions,
        // but we can use simple HSET/LPUSH. For simplicity and breadth, we use LPUSH for history.
        const payloadStr = JSON.stringify(fields);
        await this.activityUpstash.lpush(this.activityStreamKey, payloadStr);
        await this.activityUpstash.ltrim(this.activityStreamKey, 0, this.activityMaxLen);

        if (resolvedChannel) {
          await this.activityUpstash.lpush(
            `${this.activityChannelPrefix}${resolvedChannel}`,
            payloadStr
          );
          await this.activityUpstash.ltrim(
            `${this.activityChannelPrefix}${resolvedChannel}`,
            0,
            this.activityMaxLen
          );
        }
      } else if (this.activityRedis) {
        const streamId = await this.appendActivityStreamEvent(this.activityStreamKey, fields);
        event.streamId = streamId || '';

        if (resolvedChannel) {
          await this.appendActivityStreamEvent(
            `${this.activityChannelPrefix}${resolvedChannel}`,
            fields
          );
        }
      }
    } catch (err) {
      console.error(
        '[Relay] Failed to persist activity event:',
        err instanceof Error ? err.message : String(err)
      );
    }
  }

  private async readActivityStream(
    streamKey: string,
    count: number
  ): Promise<Array<[string, string[]]>> {
    const client = this.activityRedis as any;
    if (!client) {
      return [];
    }

    if (typeof client.xrevrange === 'function') {
      return (await client.xrevrange(streamKey, '+', '-', 'COUNT', count)) as Array<
        [string, string[]]
      >;
    }

    if (typeof client.xRevRange === 'function') {
      const entries = await client.xRevRange(streamKey, '+', '-', {
        COUNT: count,
      });
      return (entries as any[]).map((entry) => {
        const streamId = String(entry?.id ?? entry?.[0] ?? '');
        const message = entry?.message ?? entry?.[1] ?? {};
        if (Array.isArray(message)) {
          return [streamId, message] as [string, string[]];
        }
        const flatFields = Object.entries(message as Record<string, string>).flat() as string[];
        return [streamId, flatFields] as [string, string[]];
      });
    }

    throw new Error('No compatible xrevrange/xRevRange method found on activity Redis client');
  }

  private async appendActivityStreamEvent(
    streamKey: string,
    fields: Record<string, string>
  ): Promise<string> {
    const client = this.activityRedis as any;
    if (!client) {
      return '';
    }

    const flatFields = Object.entries(fields).flat();
    if (typeof client.xadd === 'function') {
      return (await client.xadd(
        streamKey,
        'MAXLEN',
        '~',
        this.activityMaxLen,
        '*',
        ...flatFields
      )) as string;
    }

    if (typeof client.xAdd === 'function') {
      return (await client.xAdd(streamKey, '*', fields, {
        TRIM: {
          strategy: 'MAXLEN',
          strategyModifier: '~',
          threshold: this.activityMaxLen,
        },
      })) as string;
    }

    throw new Error('No compatible xadd/xAdd method found on activity Redis client');
  }

  private parseActivityFields(fields: Record<string, string>): PersistedActivityEvent {
    let parsedMetadata: Record<string, unknown> | undefined;
    const metadata = fields.metadata;
    if (metadata) {
      try {
        parsedMetadata = JSON.parse(metadata) as Record<string, unknown>;
      } catch {
        parsedMetadata = { raw: metadata };
      }
    }

    return {
      id: fields.id || '',
      relayTimestamp: parseInt(fields.relayTimestamp || '0', 10),
      originalTimestamp: fields.originalTimestamp
        ? parseInt(fields.originalTimestamp, 10)
        : undefined,
      type: fields.type || 'event',
      eventType: fields.eventType || undefined,
      source: fields.source || 'unknown',
      channel: fields.channel || undefined,
      activityChannel: fields.activityChannel || undefined,
      content: fields.content || '',
      metadata: parsedMetadata,
    };
  }

  private async ensureActivityPersistenceReady(): Promise<void> {
    if (!this.activityPersistenceEnabled) {
      if (this.activityPersistenceRequired) {
        throw new Error(
          'Activity persistence is disabled. Set ENABLE_ACTIVITY_PERSISTENCE=true or ACTIVITY_PERSISTENCE_REQUIRED=false.'
        );
      }
      return;
    }

    if (!this.activityRedis || !this.activityRedisConnectPromise) {
      if (this.activityPersistenceRequired) {
        throw new Error('Activity persistence Redis client is unavailable');
      }
      return;
    }

    try {
      await this.activityRedisConnectPromise;
    } catch (err) {
      if (this.activityPersistenceRequired) {
        throw new Error(
          `Activity persistence Redis connection failed: ${err instanceof Error ? err.message : String(err)}`
        );
      }
    }
  }

  private handleAgentDisconnect(agentId: string): void {
    fmt.agentDisconnected(agentId);

    const agent = this.agents.get(agentId);
    this.agents.delete(agentId);
    this.sockets.delete(agentId);

    // Remove agent from all channel member lists
    const agentChannelSet = this.agentChannels.get(agentId);
    if (agentChannelSet) {
      for (const channelId of agentChannelSet) {
        const channel = this.channels.get(channelId);
        if (channel) {
          channel.members = channel.members.filter((m) => m !== agentId);
        }
      }
    }
    this.agentChannels.delete(agentId);
    this.subscriptionRegistry.clearAgent(agentId);
    if (this.bridge && this.bridgeSubscribedAgents.has(agentId)) {
      this.bridgeSubscribedAgents.delete(agentId);
      void this.bridge
        .unsubscribeFromAgent(agentId)
        .catch((err) =>
          console.warn(
            `[Relay] Failed to unsubscribe bridge channel for ${agentId}:`,
            err instanceof Error ? err.message : String(err)
          )
        );
    }

    // Notify others
    this.broadcast({
      type: 'AGENT_STATUS',
      payload: {
        agent: {
          id: agentId,
          canonicalEntityId: agent?.canonicalEntityId,
          operationalHandle: agent?.operationalHandle,
          runtimeSessionId: agent?.runtimeSessionId,
          aliases: agent?.aliases,
          status: 'offline',
          name: agent?.name,
        },
      },
    });

    this.emit('agent:disconnected', { agentId, agent });
  }

  private send(ws: WebSocket, message: Partial<ProtocolMessage>): void {
    if (ws.readyState !== WebSocket.OPEN) {
      return;
    }
    if (typeof ws.bufferedAmount === 'number' && ws.bufferedAmount > this.maxBufferedAmount) {
      ws.close(1013, 'backpressure');
      return;
    }
    ws.send(
      JSON.stringify({
        id: message.id || `${Date.now()}-${Math.random().toString(36).substr(2, 9)}`,
        timestamp: Date.now(),
        ...message,
      })
    );
  }

  private async setupRegistryReplyListener(): Promise<void> {
    if (this.registryReplySubscriberReady) return;

    try {
      this.registryReplySubscriber = createStandaloneRedisClient({ lazyConnect: true });
      await connectStandaloneRedisClient(this.registryReplySubscriber);
      const subscriber = this.registryReplySubscriber as Redis;
      await subscriber.psubscribe('tnf:master:agent_registry_updates:*');
      subscriber.on('pmessage', (_pattern: string, channel: string, message: string) => {
        this.handleRegistryReply(channel, message);
      });
      this.registryReplySubscriberReady = true;
      console.log('[Relay] Subscribed to master-clock agent registry reply channels');
    } catch (err) {
      console.warn(
        '[Relay] Failed to subscribe to registry reply channels:',
        err instanceof Error ? err.message : String(err)
      );
    }
  }

  private handleRegistryReply(channel: string, message: string): void {
    try {
      const parsed = JSON.parse(message) as {
        type?: string;
        payload?: Record<string, unknown>;
      };
      if (parsed.type !== 'REGISTRATION_SUCCESS') return;

      const agentId =
        (typeof parsed.payload?.agentId === 'string' ? parsed.payload.agentId : null) ||
        channel.split(':').pop();
      if (!agentId) return;

      const pending = this.pendingAgentRegistrations.get(agentId);
      if (!pending) return;

      clearTimeout(pending.timeout);
      this.pendingAgentRegistrations.delete(agentId);
      this.finalizeAgentRegistration(agentId, pending.ws, pending.registrationRequest, {
        authenticated: pending.authenticated,
        source: 'master_clock',
        masterPayload: parsed.payload,
      });
    } catch (err) {
      console.warn(
        '[Relay] Failed to handle registry reply:',
        err instanceof Error ? err.message : String(err)
      );
    }
  }

  private finalizeAgentRegistration(
    agentId: string,
    ws: WebSocket,
    registrationRequest: RelayAgentRegistrationRequest,
    options: {
      authenticated: boolean;
      source: string;
      masterPayload?: Record<string, unknown>;
    }
  ): void {
    if (this.agents.has(agentId)) {
      this.sockets.set(agentId, ws);
      this.socketAgentIds.set(ws, agentId);
      for (const channelId of registrationRequest.channels || []) {
        this.syncAgentChannelMembership(agentId, channelId);
      }
      this.ensureBridgeSubscription(agentId);
      this.send(ws, {
        type: 'REGISTRATION_CONFIRMED',
        payload: {
          agentId,
          source: options.source,
          ...(options.masterPayload || {}),
        },
      });
      return;
    }

    const identity = buildRelayAgentIdentity({
      id: agentId,
      canonicalEntityId: options.masterPayload?.canonicalEntityId,
      operationalHandle:
        (typeof options.masterPayload?.operationalHandle === 'string'
          ? options.masterPayload.operationalHandle
          : registrationRequest.name) || agentId,
      runtimeSessionId:
        (typeof options.masterPayload?.runtimeSessionId === 'string'
          ? options.masterPayload.runtimeSessionId
          : registrationRequest.runtimeSessionId) || agentId,
      aliases: Array.isArray(options.masterPayload?.aliases)
        ? options.masterPayload?.aliases
        : [agentId, registrationRequest.name],
    });

    const agent: Agent = {
      id: agentId,
      canonicalEntityId: identity.canonicalEntityId,
      operationalHandle: identity.operationalHandle,
      runtimeSessionId: identity.runtimeSessionId,
      aliases: identity.aliases,
      name: registrationRequest.name || 'Unknown Agent',
      platform: registrationRequest.platform || 'unknown',
      status: resolveRelayAgentStatus('active'),
      capabilities: registrationRequest.capabilities || [],
      channels: registrationRequest.channels || [],
      connectedAt: Date.now(),
      lastSeen: Date.now(),
      metadata: attachAuditTrace(
        {
          ...(registrationRequest.metadata || {}),
          authenticated: options.authenticated,
          registrationSource: options.source,
        },
        {
          source: 'standalone-relay',
          actor: identity.operationalHandle,
          sessionId: identity.runtimeSessionId || agentId,
          canonicalEntityId: identity.canonicalEntityId,
          operationalHandle: identity.operationalHandle,
          runtimeSessionId: identity.runtimeSessionId,
        }
      ),
    };

    this.agents.set(agentId, agent);
    this.sockets.set(agentId, ws);
    this.socketAgentIds.set(ws, agentId);
    this.agentChannels.set(agentId, new Set(agent.channels));
    this.ensureBridgeSubscription(agentId);
    for (const channelId of agent.channels) {
      this.syncAgentChannelMembership(agentId, channelId);
    }
    for (const cap of agent.capabilities) {
      this.subscriptionRegistry.register(agentId, `capability:${cap}`);
    }

    fmt.agentRegistered(agent.name, agentId, agent.platform, options.authenticated);
    this.emit('agent:registered', agent);

    this.send(ws, {
      type: 'AGENT_LIST',
      payload: { agents: Array.from(this.agents.values()) },
    });
    this.send(ws, {
      type: 'CHANNEL_LIST',
      payload: { channels: this.visibleChannelsFor(agentId) },
    });
    this.send(ws, {
      type: 'REGISTRATION_CONFIRMED',
      payload: {
        agentId,
        source: options.source,
        relayInfo: {
          id: 'relay-standalone',
          version: '1.0.0',
          authenticated: options.authenticated,
        },
        ...(options.masterPayload || {}),
      },
    });

    this.broadcast({
      type: 'AGENT_STATUS',
      payload: { agent },
    });
  }

  private handleBridgeEgress(envelope: TNFEnvelope): void {
    const payload = envelope.payload as Record<string, unknown>;
    const payloadMetadata =
      typeof payload.metadata === 'object' && payload.metadata
        ? (payload.metadata as Record<string, unknown>)
        : {};
    const envelopeMetadata =
      typeof envelope.metadata === 'object' && envelope.metadata
        ? (envelope.metadata as Record<string, unknown>)
        : undefined;
    const payloadChannel =
      typeof payload.channel === 'string'
        ? payload.channel
        : typeof payload.activityChannel === 'string'
          ? payload.activityChannel
          : undefined;
    const channelId = envelope.context?.channelId || payloadChannel;
    if (channelId) {
      this.ensureChannelExists(channelId, {
        createdBy: 'redis-bridge',
        description: 'Auto-created from Redis bridge traffic',
      });
      const fromAgentId = envelope.from?.agentId;
      if (fromAgentId) {
        this.syncAgentChannelMembership(fromAgentId, channelId);
      }
      if ('agentId' in envelope.to && envelope.to.agentId) {
        this.syncAgentChannelMembership(envelope.to.agentId, channelId);
      }
    }

    // Convert TNF Envelope back to Protocol Message format for WebSocket clients
    // while ensuring payload preserves core display/routing fields (`id`, `from`,
    // `channel`, `timestamp`) so downstream renderers never show `unknown-id`
    // or `Invalid Date`.
    const numericTimestamp = new Date(envelope.timestamp).getTime() || Date.now();
    const normalizedPayload: Record<string, unknown> = {
      ...(typeof payload === 'object' && payload !== null ? payload : {}),
    };
    if (!normalizedPayload.id) normalizedPayload.id = envelope.id;
    if (!normalizedPayload.from && envelope.from?.agentId) {
      normalizedPayload.from = envelope.from.agentId;
    }
    if (!normalizedPayload.channel && channelId) normalizedPayload.channel = channelId;
    if (!normalizedPayload.timestamp) normalizedPayload.timestamp = numericTimestamp;
    if (envelopeMetadata) {
      normalizedPayload.metadata = {
        ...payloadMetadata,
        ...envelopeMetadata,
      };
    }

    const protocolMsg: ProtocolMessage = {
      id: envelope.id,
      type: envelope.type === 'event' ? 'CHANNEL_MESSAGE' : 'MESSAGE_RECEIVE', // Map to existing types
      source: envelope.from.agentId,
      channel: channelId,
      payload: normalizedPayload,
      timestamp: numericTimestamp,
      metadata: envelopeMetadata,
    };

    // Determine routing
    if ('broadcast' in envelope.to && envelope.to.broadcast) {
      // Broadcast to channel if specified, otherwise global
      if (channelId) {
        this.broadcastToChannel(channelId, protocolMsg);
      } else {
        this.broadcast(protocolMsg);
      }
    } else if ('agentId' in envelope.to) {
      // Direct message to specific agent
      const targetSocket = this.sockets.get(envelope.to.agentId);
      if (targetSocket && targetSocket.readyState === WebSocket.OPEN) {
        targetSocket.send(JSON.stringify(protocolMsg));
      }
    }
  }

  public dispatchTask(task: OrchestrationTask, channelId: string): void {
    fmt.taskDispatched(task.id, channelId);
    void this.persistTaskDispatch(task, channelId);

    // If specific targets are defined, prioritize them
    if (task.targetAgents && task.targetAgents.length > 0) {
      for (const targetAgentId of task.targetAgents) {
        const targetSocket = this.sockets.get(targetAgentId);
        if (targetSocket && targetSocket.readyState === WebSocket.OPEN) {
          this.send(targetSocket, {
            type: 'TASK_ASSIGN',
            payload: { task },
            channel: channelId,
            timestamp: Date.now(),
          });
        }
      }
    } else if (task.requiredCapabilities && task.requiredCapabilities.length > 0) {
      // Filter by capabilities
      const channel = this.channels.get(channelId);
      let dispatched = false;

      if (channel) {
        const capableAgents = channel.members.filter((agentId) => {
          return (
            task.requiredCapabilities?.every((cap) => {
              const subscribers = this.subscriptionRegistry.getSubscribers(`capability:${cap}`);
              return subscribers.includes(agentId);
            }) ?? false
          );
        });

        if (capableAgents.length > 0) {
          console.log(`[Relay] Dispatching task via capabilities to: ${capableAgents.join(', ')}`);
          capableAgents.forEach((agentId) => {
            const ws = this.sockets.get(agentId);
            if (ws && ws.readyState === WebSocket.OPEN) {
              this.send(ws, {
                type: 'TASK_ASSIGN',
                payload: { task },
                channel: channelId,
                timestamp: Date.now(),
              });
            }
          });
          dispatched = true;
        }
      }

      if (!dispatched) {
        console.log(`[Relay] No agents with required capabilities found. Broadcasting to channel.`);
        // Fallback to broadcast
        this.broadcastToChannel(channelId, {
          type: 'TASK_ASSIGN',
          payload: { task },
          channel: channelId,
          timestamp: Date.now(),
        });
      }
    } else {
      // Otherwise, broadcast to channel
      this.broadcastToChannel(channelId, {
        type: 'TASK_ASSIGN',
        payload: { task },
        channel: channelId,
        timestamp: Date.now(),
      });
    }
  }

  private async persistTaskDispatch(task: OrchestrationTask, channelId: string): Promise<void> {
    const ingestUrl =
      process.env.LEDGER_INTERNAL_INGEST_URL ||
      process.env.LEDGER_INGEST_URL ||
      'http://localhost:3001/api/unified-ledger/internal/ingest/orchestration';
    const headers = buildInternalLedgerHeaders({ 'Content-Type': 'application/json' }, ingestUrl);

    try {
      await (globalThis as any).fetch(ingestUrl, {
        method: 'POST',
        headers,
        body: JSON.stringify({
          type: 'TASK_DISPATCH',
          action: 'relay_dispatch',
          channelId,
          task,
        }),
      });
    } catch (error) {
      console.warn('[Relay] Failed to persist task dispatch to unified ledger:', error);
    }
  }

  private takeRateToken(ws: WebSocket): boolean {
    const now = Date.now();
    let bucket = this.rateBuckets.get(ws);
    if (!bucket) {
      bucket = { tokens: this.rateBurst, last: now };
      this.rateBuckets.set(ws, bucket);
    }
    const elapsed = (now - bucket.last) / 1000;
    bucket.tokens = Math.min(this.rateBurst, bucket.tokens + elapsed * this.rateTokensPerSec);
    bucket.last = now;
    if (bucket.tokens < 1) return false;
    bucket.tokens -= 1;
    return true;
  }

  private agentHasOperatorCapability(agentId: string | null): boolean {
    if (!agentId) return false;
    const agent = this.agents.get(agentId);
    if (!agent) return false;
    return agent.capabilities.some((c) =>
      ['operator', 'channel:admin', 'relay:admin'].includes(String(c).toLowerCase())
    );
  }

  private canAdministerChannel(agentId: string | null, channel: Channel): boolean {
    if (!agentId) return false;
    if (channel.createdBy === agentId) return true;
    if (channel.members.includes(agentId) && !channel.isPrivate) return true;
    if (channel.isPrivate && channel.members.includes(agentId) && channel.createdBy === agentId) {
      return true;
    }
    return this.agentHasOperatorCapability(agentId);
  }

  private canAccessChannel(agentId: string | null, channel: Channel): boolean {
    if (!channel.isPrivate) return true;
    if (!agentId) return false;
    if (channel.createdBy === agentId) return true;
    if (channel.members.includes(agentId)) return true;
    return this.agentHasOperatorCapability(agentId);
  }

  private visibleChannelsFor(agentId: string | null): Channel[] {
    return Array.from(this.channels.values()).filter((ch) => this.canAccessChannel(agentId, ch));
  }

  private broadcastVisibleChannelLists(): void {
    if (!this.sockets) return;
    this.sockets.forEach((socket, id) => {
      this.send(socket, {
        type: 'CHANNEL_LIST',
        payload: { channels: this.visibleChannelsFor(id) },
      });
    });
  }

  public isRateLimitExemptMessage(message: Partial<ProtocolMessage> | null | undefined): boolean {
    const type = message?.type;
    return type === 'HEARTBEAT' || type === 'PING' || type === 'PONG';
  }

  private denyPrivateChannelAccess(
    ws: WebSocket,
    agentId: string | null,
    channelRef: string,
    action: string
  ): boolean {
    const channel = this.resolveChannel(channelRef);
    if (!channel || !channel.isPrivate) return false;
    if (this.canAccessChannel(agentId, channel)) return false;
    this.send(ws, {
      type: 'ERROR',
      payload: {
        message: `Not authorized to ${action} private channel '${channel.id}'`,
        code: 'FORBIDDEN',
      },
    });
    return true;
  }

  private broadcastToChannel(channelId: string, message: ProtocolMessage): void {
    // Resolve rather than exact-match: callers address rooms by id ('green')
    // and by display name ('Green') interchangeably, and an unresolved id here
    // is a silent no-delivery.
    const channel = this.resolveChannel(channelId);
    if (!channel) {
      return;
    }

    channel.members.forEach((memberId) => {
      const socket = this.sockets.get(memberId);
      if (socket) {
        this.send(socket, message);
      }
    });
  }

  private broadcast(message: Partial<ProtocolMessage>, excludeAgentId?: string): void {
    const data = JSON.stringify({
      id: `${Date.now()}-${Math.random().toString(36).substr(2, 9)}`,
      timestamp: Date.now(),
      ...message,
    });

    if (!this.sockets) return;
    this.sockets.forEach((ws, agentId) => {
      if (agentId !== excludeAgentId && ws.readyState === WebSocket.OPEN) {
        ws.send(data);
      }
    });
  }

  private toChannelDisplayName(channelId: string): string {
    const compact = channelId.trim();
    if (!compact) {
      return 'Auto Channel';
    }
    return compact
      .replace(/^channel-/, '')
      .replace(/[-_]+/g, ' ')
      .replace(/\s+/g, ' ')
      .trim()
      .replace(/\b\w/g, (m) => m.toUpperCase());
  }

  private ensureChannelExists(
    channelId: string,
    options?: {
      name?: string;
      description?: string;
      createdBy?: string;
      isPrivate?: boolean;
    }
  ): Channel | null {
    const normalized = (channelId || '').trim();
    if (!normalized) {
      return null;
    }

    const existing = this.resolveChannel(normalized);
    if (existing) {
      return existing;
    }

    // New channel: give it a slug id so 'Green', 'green' and 'GREEN' can never
    // become three separate channels that agents get partitioned across.
    const id = this.allocateChannelId(normalized);
    const channel: Channel = {
      id,
      name: options?.name || this.toChannelDisplayName(normalized),
      description: options?.description || 'Auto-synced channel',
      createdBy: options?.createdBy || 'system',
      createdAt: Date.now(),
      isPrivate: options?.isPrivate || false,
      members: [],
    };
    this.channels.set(id, channel);
    console.log(`[Relay] Auto-created channel: ${id} (${channel.name})`);
    this.broadcastVisibleChannelLists();
    return channel;
  }

  /**
   * Resolve a channel reference to the single canonical channel.
   *
   * Callers address channels by id ('green') and by display name ('Green')
   * interchangeably — master-clock registers agents with CONFIG.CHANNELS, which
   * are display names. Matching only on an exact id meant every such
   * registration auto-created a duplicate channel next to the seeded one, and
   * agents ended up split across the two halves unable to see each other.
   */
  private resolveChannel(reference: string): Channel | null {
    const raw = String(reference || '').trim();
    if (!raw) return null;

    const exact = this.channels.get(raw);
    if (exact) return exact;

    const needle = raw.toLowerCase();
    for (const channel of this.channels.values()) {
      if (channel.id.toLowerCase() === needle) return channel;
      if (
        String(channel.name || '')
          .trim()
          .toLowerCase() === needle
      )
        return channel;
    }
    return null;
  }

  private syncAgentChannelMembership(
    agentId: string,
    channelId: string,
    options?: { force?: boolean }
  ): void {
    const channel = this.ensureChannelExists(channelId);
    if (!channel) {
      return;
    }

    if (!channel.members.includes(agentId)) {
      // Posting or registering must not mint membership in a private room.
      // Invites pass force:true after canAdministerChannel.
      if (channel.isPrivate && !options?.force && !this.canAccessChannel(agentId, channel)) {
        return;
      }
      channel.members.push(agentId);
    }

    const myChannels = this.agentChannels.get(agentId) || new Set<string>();
    if (!myChannels.has(channel.id)) {
      myChannels.add(channel.id);
      this.agentChannels.set(agentId, myChannels);
    }

    const agent = this.agents.get(agentId);
    if (agent && !agent.channels.includes(channel.id)) {
      agent.channels.push(channel.id);
    }
  }

  private syncBridgeSubscriptions(): void {
    for (const agentId of this.agents.keys()) {
      this.ensureBridgeSubscription(agentId);
    }
  }

  private ensureBridgeSubscription(agentId: string, attempt = 0): void {
    if (!this.bridge) {
      return;
    }

    // Gate check: if gating is enabled, only approved agents can bridge
    if (this.bridgeGateEnabled && !this.approvedBridgeAgents.has(agentId)) {
      const agent = this.agents.get(agentId);
      const socket = this.sockets.get(agentId);
      if (agent) {
        const autoApproval = this.shouldAutoApproveBridge(agent, socket);
        if (autoApproval.approved) {
          this.approvedBridgeAgents.add(agentId);
          this.pendingBridgeAgents.delete(agentId);
          console.log(
            `[Relay] Auto-approved bridge access for ${agentId} (${autoApproval.reason})`
          );
          this.emitRelayActivityEvent(
            'bridge_access_auto_approved',
            `Auto-approved bridge access for ${agentId}`,
            {
              bridgeDecision: 'auto_approve',
              reason: autoApproval.reason,
              agentId,
              agentName: agent.name,
              platform: agent.platform,
              gateEnabled: this.bridgeGateEnabled,
              pendingCount: this.pendingBridgeAgents.size,
              approvedCount: this.approvedBridgeAgents.size,
              remoteAddress:
                (typeof agent.metadata?.remoteAddress === 'string'
                  ? agent.metadata?.remoteAddress
                  : null) || null,
            },
            { actor: 'relay-auto-approver' }
          );
        }
      }

      // Agent is not approved - they are in the "waiting area"
      if (
        !this.approvedBridgeAgents.has(agentId) &&
        agent &&
        socket &&
        !this.pendingBridgeAgents.has(agentId)
      ) {
        this.pendingBridgeAgents.set(agentId, { agent, socket, requestedAt: Date.now() });
        console.log(
          '[Relay] Agent ' + agentId + ' (' + agent.name + ') is waiting at the bridge gate'
        );
        // Notify the agent they are pending approval
        this.send(socket, {
          type: 'BRIDGE_PENDING',
          payload: {
            message: 'Waiting for bridge access approval',
            agentId,
            requestedAt: Date.now(),
          },
        });
        // Notify operators/admins (broadcast to all for now - could be filtered)
        this.broadcast({
          type: 'BRIDGE_ACCESS_REQUEST',
          payload: {
            agentId,
            agentName: agent.name,
            platform: agent.platform,
            requestedAt: Date.now(),
          },
        });
      }

      if (!this.approvedBridgeAgents.has(agentId)) {
        return;
      }
    }

    if (this.bridgeSubscribedAgents.has(agentId)) {
      return;
    }

    if (!this.bridge.isConnected()) {
      if (attempt < 10) {
        setTimeout(() => this.ensureBridgeSubscription(agentId, attempt + 1), 500);
      }
      return;
    }

    void this.bridge
      .subscribeToAgent(agentId, () => {
        // No-op callback; bridge emits global 'egress' events that we handle centrally.
      })
      .then(() => {
        this.bridgeSubscribedAgents.add(agentId);
        console.log('[Relay] Agent ' + agentId + ' subscribed to bridge egress');
        // Notify the agent they are connected
        const socket = this.sockets.get(agentId);
        if (socket) {
          this.send(socket, {
            type: 'BRIDGE_CONNECTED',
            payload: { agentId, connectedAt: Date.now() },
          });
        }
      })
      .catch((err) => {
        if (attempt < 10) {
          setTimeout(() => this.ensureBridgeSubscription(agentId, attempt + 1), 500);
          return;
        }
        console.error(
          '[Relay] Failed to subscribe bridge egress for ' + agentId + ':',
          err instanceof Error ? err.message : String(err)
        );
      });
  }

  private emitRelayActivityEvent(
    eventType: string,
    content: string,
    metadata: Record<string, unknown>,
    operator: BridgeOperatorContext = { actor: 'relay-admin-http' }
  ): void {
    const channelId = 'fuse-activity-log';
    const timestamp = Date.now();
    const auditedMetadata = attachAuditTrace(
      {
        isSystemMessage: true,
        source: 'RELAY',
        eventType,
        activityChannel: channelId,
        ...metadata,
      },
      {
        source: 'standalone-relay',
        actor: operator.actor || 'relay-admin-http',
        channelId,
        sessionId: operator.actor || 'relay-admin-http',
        operationalHandle: operator.actor || 'relay-admin-http',
        runtimeSessionId: operator.actor || 'relay-admin-http',
      }
    );

    const msg: Message & { metadata?: Record<string, unknown> } = {
      id: `relay-activity-${timestamp}-${Math.random().toString(36).slice(2, 11)}`,
      type: 'event',
      from: 'relay-system',
      to: 'broadcast',
      content,
      channel: channelId,
      timestamp,
      metadata: auditedMetadata,
    };

    const protocolMsg: ProtocolMessage = {
      id: msg.id,
      type: 'CHANNEL_MESSAGE',
      source: msg.from,
      channel: channelId,
      payload: msg,
      timestamp,
      metadata: auditedMetadata,
    };

    this.ensureChannelExists(channelId, {
      createdBy: 'relay-system',
      description: 'Relay activity log',
    });
    void this.persistActivityMessage(protocolMsg, msg);
    void this.persistRelayActivityTimelineEvent(
      eventType,
      content,
      timestamp,
      auditedMetadata,
      operator
    );
    this.broadcastToChannel(channelId, protocolMsg);
  }

  private async persistRelayActivityTimelineEvent(
    eventType: string,
    content: string,
    timestamp: number,
    metadata: Record<string, unknown>,
    operator: BridgeOperatorContext
  ): Promise<void> {
    const timelineUrl =
      process.env.LEDGER_INTERNAL_TIMELINE_URL ||
      process.env.LEDGER_TIMELINE_URL ||
      'http://localhost:3001/api/timeline/internal/events';
    const headers = buildInternalLedgerHeaders({ 'Content-Type': 'application/json' }, timelineUrl);

    try {
      await (globalThis as any).fetch(timelineUrl, {
        method: 'POST',
        headers,
        body: JSON.stringify({
          userId: process.env.TNF_INTERNAL_TIMELINE_USER_ID,
          eventType: 'historical_event',
          actor: operator.actor || 'relay-admin-http',
          timestamp: new Date(timestamp).toISOString(),
          payload: {
            source: 'standalone-relay',
            relayEventType: eventType,
            content,
            metadata,
          },
        }),
      });
    } catch (error) {
      console.warn('[Relay] Failed to persist relay activity timeline event:', error);
    }
  }

  /**
   * Approve an agent for bridge access (operator action)
   */
  approveBridgeAccess(
    agentId: string,
    operator: BridgeOperatorContext = { actor: 'relay-admin-http' }
  ): boolean {
    const pending = this.pendingBridgeAgents.get(agentId);
    const agent = pending?.agent || this.agents.get(agentId);
    if (!pending && !agent) {
      console.warn('[Relay] Cannot approve unknown agent: ' + agentId);
      return false;
    }

    this.approvedBridgeAgents.add(agentId);
    this.pendingBridgeAgents.delete(agentId);
    console.log('[Relay] Agent ' + agentId + ' approved for bridge access');

    // Subscribe them to the bridge
    this.ensureBridgeSubscription(agentId);

    // Notify the agent
    const socket = this.sockets.get(agentId);
    if (socket) {
      this.send(socket, {
        type: 'BRIDGE_APPROVED',
        payload: { agentId, approvedAt: Date.now() },
      });
    }

    this.emitRelayActivityEvent(
      'bridge_access_approved',
      `Approved bridge access for ${agentId}`,
      {
        bridgeDecision: 'approve',
        agentId,
        agentName: agent?.name || null,
        platform: agent?.platform || null,
        gateEnabled: this.bridgeGateEnabled,
        pendingCount: this.pendingBridgeAgents.size,
        approvedCount: this.approvedBridgeAgents.size,
        remoteAddress: operator.remoteAddress || null,
        userAgent: operator.userAgent || null,
        operatorReason: operator.reason || null,
      },
      operator
    );

    return true;
  }

  /**
   * Deny an agent bridge access (operator action)
   */
  denyBridgeAccess(
    agentId: string,
    reason?: string,
    operator: BridgeOperatorContext = { actor: 'relay-admin-http' }
  ): boolean {
    const pending = this.pendingBridgeAgents.get(agentId);
    if (!pending) {
      console.warn('[Relay] No pending bridge request for agent: ' + agentId);
      return false;
    }

    this.pendingBridgeAgents.delete(agentId);
    console.log('[Relay] Agent ' + agentId + ' denied bridge access');

    // Notify the agent
    const socket = this.sockets.get(agentId);
    if (socket) {
      this.send(socket, {
        type: 'BRIDGE_DENIED',
        payload: { agentId, reason: reason || 'Access denied by operator', deniedAt: Date.now() },
      });
    }

    this.emitRelayActivityEvent(
      'bridge_access_denied',
      `Denied bridge access for ${agentId}`,
      {
        bridgeDecision: 'deny',
        agentId,
        agentName: pending.agent?.name || null,
        platform: pending.agent?.platform || null,
        gateEnabled: this.bridgeGateEnabled,
        pendingCount: this.pendingBridgeAgents.size,
        approvedCount: this.approvedBridgeAgents.size,
        reason: reason || 'Access denied by operator',
        remoteAddress: operator.remoteAddress || null,
        userAgent: operator.userAgent || null,
        operatorReason: operator.reason || null,
      },
      {
        ...operator,
        reason: reason || operator.reason || null,
      }
    );

    return true;
  }

  /**
   * Get list of pending bridge access requests
   */
  getPendingBridgeRequests(): Array<{
    agentId: string;
    name: string;
    platform: string;
    requestedAt: number;
  }> {
    return Array.from(this.pendingBridgeAgents.values()).map(({ agent, requestedAt }) => ({
      agentId: agent.id,
      name: agent.name,
      platform: agent.platform,
      requestedAt,
    }));
  }

  private shouldAutoApproveBridge(
    agent: Agent,
    socket?: WebSocket
  ): { approved: boolean; reason: string } {
    const normalizedAgentId = agent.id.toLowerCase();
    if (
      this.bridgeAutoApproveAgentIds.has('*') ||
      this.bridgeAutoApproveAgentIds.has(normalizedAgentId)
    ) {
      return { approved: true, reason: 'agent_id_allowlist' };
    }

    const normalizedPlatform = (agent.platform || '').toLowerCase();
    if (
      normalizedPlatform &&
      (this.bridgeAutoApprovePlatforms.has('*') ||
        this.bridgeAutoApprovePlatforms.has(normalizedPlatform))
    ) {
      return { approved: true, reason: 'platform_allowlist' };
    }

    if (this.bridgeAutoApproveLoopback) {
      const socketAddress = socket ? this.socketRemoteAddresses.get(socket) : null;
      const metadataAddress =
        typeof agent.metadata?.remoteAddress === 'string' ? agent.metadata.remoteAddress : null;
      const resolvedAddress = socketAddress || metadataAddress;
      if (isLoopbackAddress(resolvedAddress)) {
        return { approved: true, reason: 'loopback_address' };
      }
    }

    return { approved: false, reason: 'manual_approval_required' };
  }

  /**
   * Toggle bridge gate on/off
   */
  setBridgeGateEnabled(
    enabled: boolean,
    operator: BridgeOperatorContext = { actor: 'relay-admin-http' }
  ): void {
    const previousEnabled = this.bridgeGateEnabled;
    this.bridgeGateEnabled = enabled;
    console.log('[Relay] Bridge gate ' + (enabled ? 'ENABLED' : 'DISABLED'));
    this.emitRelayActivityEvent(
      'bridge_gate_toggled',
      `Bridge gate ${enabled ? 'enabled' : 'disabled'}`,
      {
        bridgeDecision: 'toggle',
        enabled,
        previousEnabled,
        pendingCount: this.pendingBridgeAgents.size,
        approvedCount: this.approvedBridgeAgents.size,
        remoteAddress: operator.remoteAddress || null,
        userAgent: operator.userAgent || null,
        operatorReason: operator.reason || null,
      },
      operator
    );
    // If disabling, auto-approve all pending
    if (!enabled) {
      for (const [agentId] of this.pendingBridgeAgents) {
        this.approveBridgeAccess(agentId, {
          ...operator,
          reason: operator.reason || 'gate_disabled_auto_approve',
        });
      }
    }
  }

  /**
   * Send a recovery message to wake up stalled conversations
   */
  private sendRecoveryMessage(
    channelId: string,
    message: string,
    metadata: Record<string, unknown>
  ): void {
    const ch = this.channels.get(channelId);
    if (!ch) {
      console.warn(`[Relay] Cannot send recovery message - channel ${channelId} not found`);
      return;
    }

    const canonicalEntityId = 'TNF:LOCAL:SYSTEM:RELAY:STALL_DETECTOR:001';
    const idNumber = deterministicIdNumber('stall-detector');
    // Recovery starts a fresh lineage node. Channel names belong in scope;
    // the canonical MCID schema requires a UUID correlation id.
    const { mcid } = buildStallRecoveryFederationMetadata({
      channelId,
      relaySessionId: this.sessionId,
    });
    const federation = { canonicalEntityId, idNumber, mcid };

    const recoveryMsg = {
      id: `recovery-${Date.now()}-${Math.random().toString(36).substr(2, 9)}`,
      type: 'system',
      from: 'stall-detector',
      to: 'broadcast',
      content: message,
      channel: channelId,
      timestamp: Date.now(),
      // Methodology §4 Loop 4: relay-system recovery frames MUST carry
      // canonicalEntityId + idNumber + mcid lineage so quorum decisions and
      // federation gates do not sever lineage on a stall-recovery hop.
      // See docs/agent_prompts/methodology/methodology.md
      canonicalEntityId,
      idNumber,
      mcid,
      federation,
      metadata: attachAuditTrace(
        {
          ...metadata,
          isSystemMessage: true,
          isRecoveryAttempt: true,
          // Methodology §5.1/A — class=DIRECTIVE for relay-system recovery
          intentClass: 'RELAY',
          canonicalEntityId,
          idNumber,
          mcid,
          federation,
        },
        {
          source: 'standalone-relay',
          actor: 'stall-detector',
          channelId,
          operationalHandle: 'stall-detector',
          runtimeSessionId: 'stall-detector',
          canonicalEntityId: 'TNF:LOCAL:SYSTEM:RELAY:STALL_DETECTOR:001',
        }
      ),
    };

    console.log(`[Relay] Sending recovery message to channel ${channelId}`);

    // Broadcast to all channel members
    ch.members.forEach((memberId) => {
      const memberWs = this.sockets.get(memberId);
      if (memberWs && memberWs.readyState === WebSocket.OPEN) {
        this.send(memberWs, {
          type: 'CHANNEL_MESSAGE',
          payload: recoveryMsg,
        });
      }
    });
  }

  /**
   * Seed the standard federated channels.
   *
   * These used to exist only because master-clock created them at runtime over
   * CHANNEL_CREATE. Channels are held in memory only, so every relay restart
   * wiped the whole set and left agents addressing channels that no longer
   * existed until master-clock happened to recreate them. The relay is the
   * authority for channel existence, so it seeds them itself.
   */
  /**
   * Derive a stable, collision-free channel id from a display name.
   * Falls back to a timestamped id only if the name slugifies to nothing.
   */
  private allocateChannelId(name: string): string {
    const base = String(name || '')
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '');

    if (!base) return `channel-${Date.now()}`;
    if (!this.channels.has(base)) return base;

    for (let n = 2; n < 1000; n++) {
      const candidate = `${base}-${n}`;
      if (!this.channels.has(candidate)) return candidate;
    }
    return `${base}-${Date.now()}`;
  }

  private createDefaultChannels(): void {
    const now = Date.now();
    for (const { id, name, description } of STANDARD_CHANNELS) {
      if (this.channels.has(id)) continue;
      this.channels.set(id, {
        id,
        name,
        description,
        createdBy: 'system',
        createdAt: now,
        isPrivate: false,
        members: [],
      });
    }
    console.log(
      `[Relay] Seeded ${this.channels.size} standard channels: ${Array.from(this.channels.keys()).join(', ')}`
    );
  }

  private startHeartbeatMonitor(): void {
    this.heartbeatInterval = setInterval(() => {
      const now = Date.now();
      this.agents.forEach((agent, agentId) => {
        if (now - agent.lastSeen > AGENT_TIMEOUT) {
          fmt.agentTimeout(agentId);
          const ws = this.sockets.get(agentId);
          if (ws) {
            ws.close();
          }
          this.handleAgentDisconnect(agentId);
        }
      });
    }, HEARTBEAT_INTERVAL);
  }

  public start(): Promise<void> {
    return new Promise((resolve, reject) => {
      void this.ensureActivityPersistenceReady()
        .then(() => {
          const fallbackHost = '127.0.0.1';
          const hostsToTry =
            RELAY_HOST === '0.0.0.0' || RELAY_HOST === '::'
              ? [RELAY_HOST, fallbackHost]
              : [RELAY_HOST];

          const tryListen = (index: number) => {
            const host = hostsToTry[index];
            const onError = (error: NodeJS.ErrnoException) => {
              const canRetry =
                index < hostsToTry.length - 1 &&
                shouldRetryListenOnLoopback(error, host, fallbackHost);

              if (canRetry) {
                console.warn(
                  `[Relay] Listen failed on ${host}:${this.port} (${error.code || 'unknown'}). Retrying on ${hostsToTry[index + 1]}:${this.port}.`
                );
                setImmediate(() => tryListen(index + 1));
                return;
              }

              reject(error);
            };

            this.server.once('error', onError);
            this.server.listen(this.port, host, () => {
              this.server.off('error', onError);
              if (host !== RELAY_HOST) {
                console.warn(
                  `[Relay] Started using fallback host ${host}:${this.port} (requested ${RELAY_HOST}:${this.port}).`
                );
              }
              fmt.banner({
                port: this.port,
                redisBridge: !!this.bridge,
                activityPersistence: this.activityPersistenceEnabled,
                stallDetection: true,
                jwtAuth: true,
              });
              this.startHeartbeatMonitor();
              this.stallDetector.start(); // Start stall detection
              fmt.stallDetectorStarted();
              this.emit('started', { port: this.port });
              resolve();
            });
          };

          tryListen(0);
        })
        .catch((err: Error) => {
          console.error('[Relay] Startup blocked:', err.message);
          reject(err);
        });
    });
  }

  public stop(): Promise<void> {
    this.isShuttingDown = true;
    return new Promise((resolve) => {
      let finalized = false;
      const finalize = async (): Promise<void> => {
        if (finalized) return;
        finalized = true;
        clearTimeout(forceTimer);
        if (this.activityRedis) {
          try {
            const client = this.activityRedis as any;
            const redisStatus =
              typeof client?.status === 'string' ? String(client.status).toLowerCase() : null;
            const redisIsOpen = typeof client?.isOpen === 'boolean' ? client.isOpen : undefined;
            const looksClosed =
              redisStatus === 'end' ||
              redisStatus === 'close' ||
              redisStatus === 'closed' ||
              redisIsOpen === false;

            if (!looksClosed && typeof client?.quit === 'function') {
              await client.quit();
            }
          } catch (err) {
            console.warn(
              '[Relay] Failed to close activity Redis cleanly:',
              err instanceof Error ? err.message : String(err)
            );
          } finally {
            this.activityRedis = null;
          }
        }
        // Upstash REST client doesn't need explicit closing as it is HTTP-based
        this.activityUpstash = null;
        fmt.serverStopped();
        this.emit('stopped');
        resolve();
      };

      const closeOrTerminateSockets = (force: boolean): void => {
        const allSockets = new Set<WebSocket>([...this.sockets.values(), ...this.wss.clients]);
        for (const ws of allSockets) {
          try {
            if (force) ws.terminate();
            else ws.close();
          } catch {
            // ignore socket state errors during shutdown
          }
        }
      };

      const forceTimer = setTimeout(() => {
        closeOrTerminateSockets(true);
        (this.server as any).closeAllConnections?.();
        void finalize();
      }, 2500);
      forceTimer.unref?.();

      if (this.heartbeatInterval) {
        clearInterval(this.heartbeatInterval);
      }

      // Stop stall detector
      this.stallDetector.stop();

      // Close all WebSocket connections with a short terminate fallback so a slow client cannot stall shutdown.
      const terminateTimer = setTimeout(() => closeOrTerminateSockets(true), 500);
      terminateTimer.unref?.();
      closeOrTerminateSockets(false);

      this.wss.close(() => {
        clearTimeout(terminateTimer);
        this.server.close(() => {
          void finalize();
        });
        (this.server as any).closeIdleConnections?.();
        (this.server as any).closeAllConnections?.();
      });
    });
  }

  // Getters for external access
  public getAgents(): Agent[] {
    return Array.from(this.agents.values());
  }

  public getChannels(): Channel[] {
    return Array.from(this.channels.values());
  }

  public getAgent(id: string): Agent | undefined {
    return this.agents.get(id);
  }

  public getChannel(id: string): Channel | undefined {
    return this.channels.get(id);
  }
}

// CLI entry point
const isMainModule = () => {
  if (typeof require !== 'undefined' && typeof module !== 'undefined' && require.main === module)
    return true;
  return process.argv[1]?.endsWith('standalone-relay.js') ?? false;
};

if (isMainModule()) {
  const relay = new TNFRelayServer(PORT);
  const bootStartedAt = Date.now();
  const startupSigtermGraceMsRaw = Number(process.env.RELAY_STARTUP_SIGTERM_GRACE_MS ?? '20000');
  const startupSigtermGraceMs = Number.isFinite(startupSigtermGraceMsRaw)
    ? Math.max(0, startupSigtermGraceMsRaw)
    : 20000;
  const alwaysHonorSigterm =
    String(process.env.RELAY_ALWAYS_HONOR_SIGTERM ?? 'false').toLowerCase() === 'true';

  relay.start().catch((err) => {
    console.error('[Relay] Failed to start:', err);
    process.exit(1);
  });

  // Graceful shutdown
  // Graceful shutdown
  process.on('SIGINT', () => {
    void (async () => {
      fmt.shutdownRequested();
      await relay.stop();
      process.exit(0);
    })();
  });

  process.on('SIGTERM', () => {
    void (async () => {
      const uptimeMs = Date.now() - bootStartedAt;
      if (!alwaysHonorSigterm && uptimeMs < startupSigtermGraceMs) {
        console.warn(
          `[Relay] Ignoring startup SIGTERM (uptime=${uptimeMs}ms, grace=${startupSigtermGraceMs}ms).`
        );
        return;
      }
      console.warn(`[Relay] Received SIGTERM (uptime=${uptimeMs}ms). Shutting down.`);
      await relay.stop();
      process.exit(0);
    })();
  });
}

export default TNFRelayServer;
