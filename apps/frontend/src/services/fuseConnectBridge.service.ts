/**
 * Page-world CustomEvent bridge to the Fuse Connect Chrome extension.
 * Enables the in-page "Ask AI" assistant on app.thenewfuse.com (and loopback
 * dev servers) to inspect Fuse Connect state, publish prompts to live relay
 * channels, and receive agent responses without separate HTTP polling.
 */

export const FUSE_CONNECT_REQUEST_EVENT = 'fuse-connect:request';
export const FUSE_CONNECT_RESPONSE_EVENT = 'fuse-connect:response';
export const FUSE_CONNECT_PAGE_EVENT = 'fuse-connect:event';

export interface FuseConnectChannelInfo {
  id: string;
  name?: string;
  members?: string[];
  isPrivate?: boolean;
}

export interface FuseConnectAgentInfo {
  id: string;
  name?: string;
  operationalHandle?: string;
  platform?: string;
  status?: string;
  channels?: string[];
}

export interface FuseConnectBridgeState {
  version: string | null;
  connected: boolean;
  connectionStatus?: string;
  relayUrl?: string;
  activeChannel?: string | null;
  joinedChannels: string[];
  channels: FuseConnectChannelInfo[];
  agents: FuseConnectAgentInfo[];
}

export interface FuseConnectReply {
  text: string;
  sender: string;
  channelId: string;
  raw: unknown;
}

function nextRequestId(prefix = 'askai'): string {
  try {
    if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
      return `${prefix}-${crypto.randomUUID()}`;
    }
  } catch {
    // Fallback below
  }
  return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

export function isFuseConnectAttached(): boolean {
  if (typeof document === 'undefined') return false;
  return document.documentElement.hasAttribute('data-fuse-connect');
}

export function getFuseConnectVersion(): string | null {
  if (typeof document === 'undefined') return null;
  return document.documentElement.getAttribute('data-fuse-connect');
}

export async function dispatchFuseConnectAction<T = any>(
  action: string,
  args: Record<string, unknown> = {},
  timeoutMs = 2000
): Promise<T> {
  if (!isFuseConnectAttached()) {
    throw new Error('Fuse Connect extension is not attached to this page.');
  }

  const requestId = nextRequestId('fc-req');

  return new Promise<T>((resolve, reject) => {
    let settled = false;
    const cleanup = () => {
      document.removeEventListener(FUSE_CONNECT_RESPONSE_EVENT, onResponse);
      window.clearTimeout(timer);
    };

    const onResponse = (event: Event) => {
      const detail = (event as CustomEvent)?.detail;
      if (!detail || detail.id !== requestId || settled) return;
      settled = true;
      cleanup();
      if (detail.ok === false) {
        reject(new Error(String(detail.error || 'Fuse Connect request failed')));
        return;
      }
      resolve(detail.result as T);
    };

    const timer = window.setTimeout(() => {
      if (settled) return;
      settled = true;
      cleanup();
      reject(new Error(`Fuse Connect bridge timed out after ${timeoutMs}ms (${action})`));
    }, timeoutMs);

    document.addEventListener(FUSE_CONNECT_RESPONSE_EVENT, onResponse);
    document.dispatchEvent(
      new CustomEvent(FUSE_CONNECT_REQUEST_EVENT, {
        detail: { id: requestId, action, args },
      })
    );
  });
}

export async function getFuseConnectState(
  timeoutMs = 1500
): Promise<FuseConnectBridgeState | null> {
  if (!isFuseConnectAttached()) return null;
  try {
    const result = await dispatchFuseConnectAction<Record<string, any>>(
      'fuseConnectState',
      {},
      timeoutMs
    );
    if (!result || typeof result !== 'object') return null;
    const status = String(result.connectionStatus || '');
    return {
      version: getFuseConnectVersion(),
      connected: status === 'connected' || result.connected === true,
      connectionStatus: status || undefined,
      relayUrl: typeof result.relayUrl === 'string' ? result.relayUrl : undefined,
      activeChannel:
        typeof result.activeChannel === 'string'
          ? result.activeChannel
          : typeof result.currentChannel === 'string'
            ? result.currentChannel
            : null,
      joinedChannels: Array.isArray(result.joinedChannels) ? result.joinedChannels : [],
      channels: Array.isArray(result.channels) ? result.channels : [],
      agents: Array.isArray(result.agents) ? result.agents : [],
    };
  } catch {
    return null;
  }
}

export async function joinFuseConnectChannel(
  channelId: string,
  timeoutMs = 2000
): Promise<boolean> {
  const target = String(channelId || '').trim();
  if (!target || !isFuseConnectAttached()) return false;
  try {
    await dispatchFuseConnectAction('fuseConnectJoinChannel', { channelId: target }, timeoutMs);
    return true;
  } catch {
    return false;
  }
}

function isConversationalReplyPayload(
  msg: Record<string, any>,
  ownSenderId: string,
  targetChannelId: string
): boolean {
  const from = String(msg.from || msg.metadata?.senderId || '');
  if (!from || from === ownSenderId) return false;
  if (msg.metadata?.isSystemMessage || msg.metadata?.isRecoveryAttempt) return false;
  const content = typeof msg.content === 'string' ? msg.content.trim() : '';
  if (!content) return false;
  if (/^(?:\[RECOVERY\]|DOCTOR PING|\[A2A_BRIDGE_)/i.test(content)) return false;
  const msgChannel = String(msg.channel || msg.metadata?.channel || '')
    .trim()
    .toLowerCase();
  if (msgChannel && targetChannelId && msgChannel !== targetChannelId.toLowerCase()) {
    return false;
  }
  return true;
}

export async function sendAndWaitFuseConnectReply(options: {
  channelId?: string;
  prompt: string;
  systemPrompt?: string;
  context?: Record<string, unknown>;
  timeoutMs?: number;
}): Promise<FuseConnectReply> {
  const channelId = String(options.channelId || 'general').trim() || 'general';
  const timeoutMs = Math.max(1000, Number(options.timeoutMs || 45000));
  const correlationId = nextRequestId('askai-corr');
  const senderId = 'ask-ai-web';

  await joinFuseConnectChannel(channelId);

  const outboundText = options.systemPrompt?.trim()
    ? `${options.prompt}\n\n[Ask AI Context: ${options.systemPrompt.trim()}]`
    : options.prompt;

  return new Promise<FuseConnectReply>((resolve, reject) => {
    let settled = false;
    const cleanup = () => {
      document.removeEventListener(FUSE_CONNECT_PAGE_EVENT, onPageEvent);
      window.clearTimeout(timer);
    };

    const onPageEvent = (event: Event) => {
      if (settled) return;
      const detail = (event as CustomEvent)?.detail;
      if (!detail || detail.type !== 'NEW_MESSAGE') return;
      const msg = (detail.message || detail) as Record<string, any>;
      if (!isConversationalReplyPayload(msg, senderId, channelId)) return;

      const msgCorrelation = msg.metadata?.correlationId;
      if (msgCorrelation && msgCorrelation !== correlationId) return;

      settled = true;
      cleanup();
      resolve({
        text: String(msg.content).trim(),
        sender: String(msg.metadata?.operationalHandle || msg.from || 'fuse-connect'),
        channelId,
        raw: msg,
      });
    };

    const timer = window.setTimeout(() => {
      if (settled) return;
      settled = true;
      cleanup();
      reject(
        new Error(
          `No agent replied on Fuse Connect channel #${channelId} within ${Math.round(timeoutMs / 1000)}s.`
        )
      );
    }, timeoutMs);

    document.addEventListener(FUSE_CONNECT_PAGE_EVENT, onPageEvent);

    void dispatchFuseConnectAction(
      'fuseConnectBroadcast',
      {
        channel: channelId,
        senderId,
        content: outboundText,
        metadata: {
          senderId,
          source: 'ask-ai-dock',
          correlationId,
          pagePath: options.context?.path,
          pageName: options.context?.page,
        },
      },
      3000
    ).catch((err) => {
      if (settled) return;
      settled = true;
      cleanup();
      reject(err instanceof Error ? err : new Error(String(err)));
    });
  });
}
