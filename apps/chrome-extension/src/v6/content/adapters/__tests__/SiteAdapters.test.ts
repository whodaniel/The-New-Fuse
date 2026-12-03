import {
  DEFAULT_SITE_ADAPTER,
  getSiteAdapter,
  getSiteAdapterById,
  isKnownSiteAdapterHost,
} from '../SiteAdapters';

describe('SiteAdapters', () => {
  it('resolves exact per-site adapters for major AI web chat platforms', () => {
    expect(getSiteAdapter('gemini.google.com').id).toBe('gemini');
    expect(getSiteAdapter('gemini.google.com').editorKind).toBe('quill');

    expect(getSiteAdapter('chatgpt.com').id).toBe('chatgpt');
    expect(getSiteAdapter('chat.openai.com').id).toBe('chatgpt');
    expect(getSiteAdapter('chatgpt.com').editorKind).toBe('prosemirror');

    expect(getSiteAdapter('claude.ai').id).toBe('claude');
    expect(getSiteAdapter('claude.ai').editorKind).toBe('prosemirror');

    expect(getSiteAdapter('www.perplexity.ai').id).toBe('perplexity');
    expect(getSiteAdapter('chat.qwen.ai').id).toBe('qwen');
    expect(getSiteAdapter('chat.qwen.ai').strictStreamingIndicators).toBe(true);
    expect(getSiteAdapter('kimi.com').id).toBe('kimi');
    expect(getSiteAdapter('cursor.com').id).toBe('cursor');
    expect(getSiteAdapter('poe.com').id).toBe('poe');
    expect(getSiteAdapter('openclaw-gateway.workers.dev').id).toBe('openclaw');
    expect(getSiteAdapter('aistudio.google.com').id).toBe('aistudio');
    expect(getSiteAdapter('app.thenewfuse.com').id).toBe('tnf');
  });

  it('falls back to DEFAULT_SITE_ADAPTER on unknown or loopback hosts', () => {
    expect(getSiteAdapter('localhost')).toBe(DEFAULT_SITE_ADAPTER);
    expect(getSiteAdapter('unknown.example.com')).toBe(DEFAULT_SITE_ADAPTER);
    expect(getSiteAdapterById('claude')?.label).toBe('Claude');
  });

  it('detects supported platforms and user-added custom sites', () => {
    expect(isKnownSiteAdapterHost('claude.ai')).toBe(true);
    expect(isKnownSiteAdapterHost('sub.claude.ai')).toBe(true);
    expect(isKnownSiteAdapterHost('localhost')).toBe(true);
    expect(isKnownSiteAdapterHost('internal-ai.corp.local', [])).toBe(false);
    expect(isKnownSiteAdapterHost('internal-ai.corp.local', ['corp.local'])).toBe(true);
  });
});
