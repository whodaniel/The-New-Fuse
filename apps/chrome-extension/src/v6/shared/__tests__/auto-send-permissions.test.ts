import {
  AUTO_SEND_STORAGE_KEY,
  clearChannelAutoSendPermission,
  clearDomainAutoSendPermission,
  createDefaultAutoSendStore,
  evaluateAutoSendPermission,
  loadAutoSendPermissions,
  normalizeAutoSendStore,
  normalizePermissionDomain,
  setChannelAutoSendPermission,
  setDomainAutoSendPermission,
  setGlobalAutoSendPermission,
} from '../auto-send-permissions';

describe('auto-send-permissions', () => {
  let memoryStore: Record<string, unknown>;
  let originalChrome: unknown;

  beforeEach(() => {
    memoryStore = {};
    originalChrome = (globalThis as { chrome?: unknown }).chrome;
    (globalThis as { chrome?: unknown }).chrome = {
      storage: {
        local: {
          get: jest.fn((keys, cb) => {
            const keyList = Array.isArray(keys) ? keys : typeof keys === 'string' ? [keys] : [];
            const result: Record<string, unknown> = {};
            for (const k of keyList) {
              if (k in memoryStore) result[k] = memoryStore[k];
            }
            if (typeof cb === 'function') cb(result);
            return Promise.resolve(result);
          }),
          set: jest.fn((items, cb) => {
            Object.assign(memoryStore, items);
            if (typeof cb === 'function') cb();
            return Promise.resolve();
          }),
        },
      },
    };
  });

  afterEach(() => {
    if (originalChrome === undefined) {
      delete (globalThis as { chrome?: unknown }).chrome;
    } else {
      (globalThis as { chrome?: unknown }).chrome = originalChrome;
    }
  });

  it('defaults to OFF (unset) when storage is empty', async () => {
    const store = await loadAutoSendPermissions();
    expect(store.globalAutoSend).toBe(false);
    expect(store.domains).toEqual({});

    const evalClaude = evaluateAutoSendPermission(store, 'claude.ai', 'general');
    expect(evalClaude).toEqual({
      allowed: false,
      status: 'unset',
      scope: 'unset',
      domainKey: 'claude.ai',
    });
  });

  it('normalizes URLs, ports, www prefixes, and well-known domain aliases', () => {
    expect(normalizePermissionDomain('https://www.perplexity.ai/search?q=hi')).toBe(
      'perplexity.ai'
    );
    expect(normalizePermissionDomain('chat.openai.com')).toBe('chatgpt.com');
    expect(normalizePermissionDomain('bard.google.com')).toBe('gemini.google.com');
    expect(normalizePermissionDomain('localhost:4599')).toBe('localhost');
    expect(normalizePermissionDomain('  CLAUDE.AI  ')).toBe('claude.ai');
  });

  it('persists one-time domain opt-ins and clears them cleanly', async () => {
    await setDomainAutoSendPermission('claude.ai', true, 'in-page-dialog');
    const loaded = await loadAutoSendPermissions();

    expect(memoryStore[AUTO_SEND_STORAGE_KEY]).toBeDefined();
    expect(evaluateAutoSendPermission(loaded, 'claude.ai')).toMatchObject({
      allowed: true,
      status: 'granted',
      scope: 'domain',
      domainKey: 'claude.ai',
    });

    // Unrelated domain remains unset
    expect(evaluateAutoSendPermission(loaded, 'chatgpt.com')).toMatchObject({
      allowed: false,
      status: 'unset',
      scope: 'unset',
    });

    await clearDomainAutoSendPermission('claude.ai');
    const afterClear = await loadAutoSendPermissions();
    expect(evaluateAutoSendPermission(afterClear, 'claude.ai').status).toBe('unset');
  });

  it('applies precedence: domain override > channel override > global toggle', async () => {
    await setGlobalAutoSendPermission(true, 'popup-settings');
    await setChannelAutoSendPermission('general', false);
    await setDomainAutoSendPermission('chatgpt.com', false, 'panel-settings');

    const store = await loadAutoSendPermissions();

    // Global allows unconfigured domains
    expect(evaluateAutoSendPermission(store, 'gemini.google.com')).toMatchObject({
      allowed: true,
      status: 'granted',
      scope: 'global',
    });

    // Channel override denies unless domain explicitly grants
    expect(evaluateAutoSendPermission(store, 'gemini.google.com', 'general')).toMatchObject({
      allowed: false,
      status: 'denied',
      scope: 'channel',
    });

    // Domain denial overrides global ON (aliased chat.openai.com -> chatgpt.com)
    expect(evaluateAutoSendPermission(store, 'chat.openai.com')).toMatchObject({
      allowed: false,
      status: 'denied',
      scope: 'domain',
      domainKey: 'chatgpt.com',
    });

    await clearChannelAutoSendPermission('general');
    const updated = await loadAutoSendPermissions();
    expect(evaluateAutoSendPermission(updated, 'gemini.google.com', 'general').allowed).toBe(true);
  });

  it('sanitizes malformed storage payloads without throwing', () => {
    expect(normalizeAutoSendStore(null)).toMatchObject({
      version: 1,
      globalAutoSend: false,
      domains: {},
      channels: {},
    });
    expect(
      normalizeAutoSendStore({
        globalAutoSend: 'yes',
        domains: {
          'claude.ai': { granted: 'invalid' },
          'perplexity.ai': { granted: true, source: 'unknown-source' },
        },
      })
    ).toMatchObject({
      globalAutoSend: false,
      domains: {
        'perplexity.ai': {
          domain: 'perplexity.ai',
          granted: true,
          source: 'panel-settings',
        },
      },
    });

    const def = createDefaultAutoSendStore(1000);
    expect(def.updatedAt).toBe(1000);
  });
});
