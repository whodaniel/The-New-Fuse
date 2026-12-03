/**
 * Fuse Connect v7 - Unattended Auto-Send Permission Store
 *
 * Persists explicit one-time user authorization in isolated `chrome.storage.local`
 * (never accessible to page scripts) so Fuse Connect content scripts can
 * inject and submit relayed messages into AI web tabs without manual clicks.
 *
 * Defaults to OFF (`globalAutoSend: false`, per-domain `unset`) to comply with
 * explicit-consent expectations.
 */

import { STORAGE_KEYS } from './constants';
import type {
  AutoSendDomainGrant,
  AutoSendEvaluation,
  AutoSendGrantSource,
  AutoSendPermissionStore,
} from './types';

export const AUTO_SEND_STORAGE_KEY = STORAGE_KEYS.autoSendPermissions;

export const AUTO_SEND_DISCLOSURE =
  'Enabling unattended auto-send allows Fuse Connect to automatically inject and submit relayed messages to connected AI web tabs without manual confirmation.';

const DOMAIN_ALIASES: Record<string, string> = {
  'chat.openai.com': 'chatgpt.com',
  'bard.google.com': 'gemini.google.com',
  'kimi.moonshot.cn': 'kimi.com',
  'moonshot.cn': 'kimi.com',
  'chat.qwen.ai': 'qwen.ai',
  'cursor.sh': 'cursor.com',
  'app.thenewfuse.com': 'thenewfuse.com',
};

/**
 * Normalize a host/URL into a canonical permission domain key.
 */
export function normalizePermissionDomain(rawHost: string): string {
  const cleaned = String(rawHost || '')
    .trim()
    .toLowerCase()
    .replace(/^https?:\/\//, '')
    .split('/')[0]
    .split(':')[0]
    .replace(/^www\./, '');

  if (!cleaned) return '';
  return DOMAIN_ALIASES[cleaned] || cleaned;
}

export function createDefaultAutoSendStore(now = Date.now()): AutoSendPermissionStore {
  return {
    version: 1,
    globalAutoSend: false,
    domains: {},
    channels: {},
    updatedAt: now,
  };
}

export function normalizeAutoSendStore(raw: unknown): AutoSendPermissionStore {
  const fallback = createDefaultAutoSendStore();
  if (!raw || typeof raw !== 'object') return fallback;

  const obj = raw as Record<string, unknown>;
  const domains: Record<string, AutoSendDomainGrant> = {};

  if (obj.domains && typeof obj.domains === 'object') {
    for (const [key, val] of Object.entries(obj.domains as Record<string, unknown>)) {
      if (!val || typeof val !== 'object') continue;
      const entry = val as Record<string, unknown>;
      const domainKey = normalizePermissionDomain(
        typeof entry.domain === 'string' && entry.domain ? entry.domain : key
      );
      if (!domainKey || typeof entry.granted !== 'boolean') continue;
      const source: AutoSendGrantSource =
        entry.source === 'in-page-dialog' ||
        entry.source === 'panel-settings' ||
        entry.source === 'popup-settings'
          ? entry.source
          : 'panel-settings';
      domains[domainKey] = {
        domain: domainKey,
        granted: entry.granted,
        grantedAt: typeof entry.grantedAt === 'number' ? entry.grantedAt : undefined,
        updatedAt: typeof entry.updatedAt === 'number' ? entry.updatedAt : fallback.updatedAt,
        source,
      };
    }
  }

  const channels: AutoSendPermissionStore['channels'] = {};
  if (obj.channels && typeof obj.channels === 'object') {
    for (const [key, val] of Object.entries(obj.channels as Record<string, unknown>)) {
      if (!val || typeof val !== 'object') continue;
      const entry = val as Record<string, unknown>;
      const channelId = String(entry.channelId || key).trim();
      if (!channelId || typeof entry.granted !== 'boolean') continue;
      channels[channelId] = {
        channelId,
        granted: entry.granted,
        updatedAt: typeof entry.updatedAt === 'number' ? entry.updatedAt : fallback.updatedAt,
      };
    }
  }

  return {
    version: 1,
    globalAutoSend: obj.globalAutoSend === true,
    domains,
    channels,
    acknowledgedAt: typeof obj.acknowledgedAt === 'number' ? obj.acknowledgedAt : undefined,
    updatedAt: typeof obj.updatedAt === 'number' ? obj.updatedAt : fallback.updatedAt,
  };
}

/**
 * Evaluate effective unattended auto-send permission for `(hostname, channelId)`.
 *
 * Precedence:
 * 1. Explicit per-domain decision (allows overriding global ON to Draft Only for sensitive sites)
 * 2. Explicit per-channel decision
 * 3. Global opt-in (`globalAutoSend === true`)
 * 4. Default `'unset'` -> draft-only until user grants permission
 */
export function evaluateAutoSendPermission(
  store: AutoSendPermissionStore | null | undefined,
  hostname: string,
  channelId?: string | null
): AutoSendEvaluation {
  const normalizedStore = normalizeAutoSendStore(store);
  const domainKey = normalizePermissionDomain(hostname);

  if (domainKey && normalizedStore.domains[domainKey]) {
    const domainGrant = normalizedStore.domains[domainKey];
    return {
      allowed: domainGrant.granted,
      status: domainGrant.granted ? 'granted' : 'denied',
      scope: 'domain',
      domainKey,
    };
  }

  const cleanChannel = typeof channelId === 'string' ? channelId.trim() : '';
  if (cleanChannel && normalizedStore.channels[cleanChannel]) {
    const channelGrant = normalizedStore.channels[cleanChannel];
    return {
      allowed: channelGrant.granted,
      status: channelGrant.granted ? 'granted' : 'denied',
      scope: 'channel',
      domainKey,
    };
  }

  if (normalizedStore.globalAutoSend) {
    return {
      allowed: true,
      status: 'granted',
      scope: 'global',
      domainKey,
    };
  }

  return {
    allowed: false,
    status: 'unset',
    scope: 'unset',
    domainKey,
  };
}

export async function loadAutoSendPermissions(): Promise<AutoSendPermissionStore> {
  if (typeof chrome === 'undefined' || !chrome.storage?.local) {
    return createDefaultAutoSendStore();
  }
  try {
    const result = await chrome.storage.local.get([AUTO_SEND_STORAGE_KEY]);
    return normalizeAutoSendStore(result?.[AUTO_SEND_STORAGE_KEY]);
  } catch {
    return createDefaultAutoSendStore();
  }
}

export async function saveAutoSendPermissions(
  store: AutoSendPermissionStore
): Promise<AutoSendPermissionStore> {
  const normalized = normalizeAutoSendStore({ ...store, updatedAt: Date.now() });
  if (typeof chrome !== 'undefined' && chrome.storage?.local) {
    await chrome.storage.local.set({ [AUTO_SEND_STORAGE_KEY]: normalized });
  }
  return normalized;
}

export async function setDomainAutoSendPermission(
  hostname: string,
  granted: boolean,
  source: AutoSendGrantSource
): Promise<AutoSendPermissionStore> {
  const domainKey = normalizePermissionDomain(hostname);
  const store = await loadAutoSendPermissions();
  if (!domainKey) return store;

  const now = Date.now();
  store.domains[domainKey] = {
    domain: domainKey,
    granted,
    grantedAt: granted ? now : store.domains[domainKey]?.grantedAt,
    updatedAt: now,
    source,
  };
  store.acknowledgedAt = store.acknowledgedAt ?? now;
  return saveAutoSendPermissions(store);
}

export async function clearDomainAutoSendPermission(
  hostname: string
): Promise<AutoSendPermissionStore> {
  const domainKey = normalizePermissionDomain(hostname);
  const store = await loadAutoSendPermissions();
  if (!domainKey || !store.domains[domainKey]) return store;
  delete store.domains[domainKey];
  return saveAutoSendPermissions(store);
}

export async function setChannelAutoSendPermission(
  channelId: string,
  granted: boolean
): Promise<AutoSendPermissionStore> {
  const clean = String(channelId || '').trim();
  const store = await loadAutoSendPermissions();
  if (!clean) return store;

  const now = Date.now();
  store.channels[clean] = {
    channelId: clean,
    granted,
    updatedAt: now,
  };
  store.acknowledgedAt = store.acknowledgedAt ?? now;
  return saveAutoSendPermissions(store);
}

export async function clearChannelAutoSendPermission(
  channelId: string
): Promise<AutoSendPermissionStore> {
  const clean = String(channelId || '').trim();
  const store = await loadAutoSendPermissions();
  if (!clean || !store.channels[clean]) return store;
  delete store.channels[clean];
  return saveAutoSendPermissions(store);
}

export async function setGlobalAutoSendPermission(
  enabled: boolean,
  source: AutoSendGrantSource
): Promise<AutoSendPermissionStore> {
  const store = await loadAutoSendPermissions();
  const now = Date.now();
  store.globalAutoSend = !!enabled;
  if (enabled || source) {
    store.acknowledgedAt = store.acknowledgedAt ?? now;
  }
  return saveAutoSendPermissions(store);
}
