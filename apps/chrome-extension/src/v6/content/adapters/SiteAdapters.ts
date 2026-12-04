/**
 * Fuse Connect v7 - Per-Site AI Chat Adapter Configs
 *
 * Centralizes DOM selectors, editor flavor hints (React textarea, ProseMirror,
 * Quill), submission ordering, and MutationObserver completion signals for each
 * supported web chat UI while preserving a universal fallback adapter.
 */

export type SiteEditorKind = 'textarea' | 'prosemirror' | 'quill' | 'contenteditable' | 'auto';

export type SiteSubmitStrategy = 'enter-then-click' | 'click-then-enter';

export interface SiteAdapterConfig {
  id: string;
  label: string;
  domains: readonly string[];
  editorKind: SiteEditorKind;
  submitStrategy: SiteSubmitStrategy;
  inputSelectors: readonly string[];
  sendButtonSelectors: readonly string[];
  chatContainerSelectors: readonly string[];
  assistantMsgSelectors: readonly string[];
  stopButtonSelectors: readonly string[];
  streamingSelectors: readonly string[];
  doneActionSelectors: readonly string[];
  /** Extra non-answer DOM nodes to strip from cloned assistant nodes before scraping. */
  noiseSelectors?: readonly string[];
  /** When true, streaming detection ignores generic loading/thinking classes. */
  strictStreamingIndicators?: boolean;
  /** Trailing debounce once streaming stops and content stabilizes. */
  silenceMs: number;
  inactivityTimeoutMs: number;
  maxWaitMs: number;
}

const DEFAULT_TIMINGS = {
  silenceMs: 1200,
  inactivityTimeoutMs: 180000,
  maxWaitMs: 600000,
};

const COMMON_DONE_ACTION_SELECTORS: readonly string[] = [
  'button[aria-label*="Copy" i]',
  'button[data-testid*="copy" i]',
  'button[aria-label*="Regenerate" i]',
  'button[aria-label*="Retry" i]',
  'button[aria-label*="Good response" i]',
  'button[aria-label*="Thumbs up" i]',
];

const COMMON_STOP_BUTTON_SELECTORS: readonly string[] = [
  'button[data-testid="stop-button"]',
  'button[data-testid*="stop" i]',
  'button[aria-label*="Stop generating" i]',
  'button[aria-label*="Stop response" i]',
  'button[aria-label*="Stop" i]',
  'button[title*="Stop" i]',
];

const COMMON_STREAMING_SELECTORS: readonly string[] = [
  '[data-is-streaming="true"]',
  '[data-streaming="true"]',
  '.result-streaming',
  '.is-streaming',
  'span[class*="cursor"][class*="blink"]',
  '[class*="thinking"]',
  '[class*="loading-spinner"]',
  '[class*="generating"]',
  '[data-testid*="generat" i]',
  '[data-testid*="typing" i]',
];

export const SITE_ADAPTERS: readonly SiteAdapterConfig[] = [
  {
    id: 'gemini',
    label: 'Google Gemini',
    domains: ['gemini.google.com', 'bard.google.com'],
    editorKind: 'quill',
    submitStrategy: 'enter-then-click',
    inputSelectors: [
      'rich-textarea p[contenteditable="true"]',
      'rich-textarea p[data-placeholder]',
      'rich-textarea div[contenteditable="true"]',
      'rich-textarea [contenteditable="true"]',
      '.ql-editor.textarea[contenteditable="true"]',
      'rich-textarea .ql-editor[contenteditable="true"]',
      'div.ql-editor.textarea',
      'div.ql-editor[contenteditable="true"]',
      'textarea.ql-editor[contenteditable="true"]',
      '[data-placeholder*="Ask Gemini" i][contenteditable="true"]',
      '[data-placeholder*="Enter a prompt" i][contenteditable="true"]',
      'div[aria-label*="Enter a prompt" i][contenteditable="true"]',
      'div[aria-label*="Type your message" i][contenteditable="true"]',
      'div[contenteditable="true"][data-placeholder*="Enter"]',
      'div[contenteditable="true"][aria-label*="prompt" i]',
      'p[contenteditable="true"][data-placeholder]',
    ],
    sendButtonSelectors: [
      'button[aria-label*="Send message" i]',
      'button[aria-label*="Send" i]',
      'button[aria-label*="submit" i]',
      'button[data-testid*="send" i]',
      'button.send-button-container button',
      'button[title*="Send" i]',
      'button:has(svg[aria-label*="Send" i])',
    ],
    chatContainerSelectors: ['chat-window', 'infinite-scroller', 'main', '[role="main"]'],
    assistantMsgSelectors: [
      'model-response .markdown',
      'model-response',
      'div[data-message-author-role="model"]',
      '.model-response-text',
    ],
    stopButtonSelectors: [
      'button[aria-label*="Stop generating" i]',
      'button[aria-label*="Stop response" i]',
      'button[aria-label*="Stop" i]',
      'button[data-testid*="stop" i]',
    ],
    streamingSelectors: [
      'span[class*="cursor"][class*="blink"]',
      '[class*="thinking-indicator"]',
      '[class*="loading-spinner"]',
      '[data-is-streaming="true"]',
    ],
    doneActionSelectors: [
      ...COMMON_DONE_ACTION_SELECTORS,
      'message-actions button',
      'button[aria-label*="More" i]',
    ],
    silenceMs: 1500,
    inactivityTimeoutMs: DEFAULT_TIMINGS.inactivityTimeoutMs,
    maxWaitMs: DEFAULT_TIMINGS.maxWaitMs,
  },
  {
    id: 'chatgpt',
    label: 'ChatGPT',
    domains: ['chatgpt.com', 'chat.openai.com'],
    editorKind: 'prosemirror',
    submitStrategy: 'enter-then-click',
    inputSelectors: [
      '#prompt-textarea',
      'div.ProseMirror#prompt-textarea',
      'textarea[data-id="root"]',
      'textarea[placeholder*="Message" i]',
      'div[contenteditable="true"][role="textbox"]',
    ],
    sendButtonSelectors: [
      'button[data-testid="send-button"]',
      'button[aria-label="Send prompt"]',
      'button[aria-label*="Send" i]',
      'form button[type="submit"]',
    ],
    chatContainerSelectors: ['main', '[role="main"]', 'div[class*="react-scroll-to-bottom"]'],
    assistantMsgSelectors: [
      '[data-message-author-role="assistant"] .markdown',
      '[data-message-author-role="assistant"]',
      '[data-testid^="conversation-turn-"] .markdown',
    ],
    stopButtonSelectors: [
      'button[data-testid="stop-button"]',
      'button[aria-label="Stop generating"]',
      'button[aria-label*="Stop streaming" i]',
      'button[aria-label*="Stop" i]',
    ],
    streamingSelectors: ['.result-streaming', '[data-is-streaming="true"]'],
    doneActionSelectors: [
      'button[data-testid="copy-turn-action-button"]',
      ...COMMON_DONE_ACTION_SELECTORS,
    ],
    silenceMs: 1000,
    inactivityTimeoutMs: DEFAULT_TIMINGS.inactivityTimeoutMs,
    maxWaitMs: DEFAULT_TIMINGS.maxWaitMs,
  },
  {
    id: 'claude',
    label: 'Claude',
    domains: ['claude.ai'],
    editorKind: 'prosemirror',
    submitStrategy: 'enter-then-click',
    inputSelectors: [
      'div.ProseMirror[contenteditable="true"]',
      'div[contenteditable="true"][aria-label*="Message" i]',
      'div[contenteditable="true"][aria-label*="Write your prompt" i]',
      'div[contenteditable="true"][data-placeholder]',
      'div[contenteditable="true"][role="textbox"]',
    ],
    sendButtonSelectors: [
      'button[aria-label*="Send Message" i]',
      'button[aria-label*="Send message" i]',
      'button[data-testid="send-button"]',
      'fieldset button[aria-label*="Send" i]',
      'button[aria-label*="Send" i]',
    ],
    chatContainerSelectors: ['main', 'div[role="main"]'],
    assistantMsgSelectors: [
      '.font-claude-message',
      '[data-testid="assistant-message"]',
      '[data-testid="message-content"]',
      '[aria-label="Claude\'s response"]',
      '[data-is-streaming]',
    ],
    stopButtonSelectors: [
      'button[aria-label="Stop response"]',
      'button[aria-label*="Stop" i]',
      'button[data-testid*="stop" i]',
    ],
    streamingSelectors: ['.is-streaming', '[data-is-streaming="true"]'],
    doneActionSelectors: [
      'button[data-testid*="action-bar-copy" i]',
      ...COMMON_DONE_ACTION_SELECTORS,
    ],
    silenceMs: 1200,
    inactivityTimeoutMs: DEFAULT_TIMINGS.inactivityTimeoutMs,
    maxWaitMs: DEFAULT_TIMINGS.maxWaitMs,
  },
  {
    id: 'perplexity',
    label: 'Perplexity',
    domains: ['perplexity.ai', 'www.perplexity.ai'],
    editorKind: 'textarea',
    submitStrategy: 'enter-then-click',
    inputSelectors: [
      'textarea[placeholder*="Ask" i]',
      'textarea[placeholder*="follow-up" i]',
      'div[class*="search-bar-input"] textarea',
      'div[contenteditable="true"][role="textbox"]',
      'textarea',
    ],
    sendButtonSelectors: [
      'button[aria-label="Submit"]',
      'button[aria-label="Send"]',
      'button[data-testid*="submit" i]',
      'div[class*="search-bar"] button:not([disabled])',
      'button[type="submit"]',
    ],
    chatContainerSelectors: ['main', '[role="main"]'],
    assistantMsgSelectors: [
      'div[data-testid*="answer"]',
      'div.prose',
      'div[class*="prose"]',
      'div.font-sans.text-base.text-text-main',
    ],
    stopButtonSelectors: ['button[aria-label*="Stop" i]', 'button[data-testid*="stop" i]'],
    streamingSelectors: ['.p-streaming', '[data-streaming="true"]', '[data-is-streaming="true"]'],
    doneActionSelectors: COMMON_DONE_ACTION_SELECTORS,
    noiseSelectors: ['[data-testid*="sources" i]', '[class*="related-questions" i]'],
    silenceMs: 1100,
    inactivityTimeoutMs: DEFAULT_TIMINGS.inactivityTimeoutMs,
    maxWaitMs: DEFAULT_TIMINGS.maxWaitMs,
  },
  {
    id: 'qwen',
    label: 'Qwen Chat',
    domains: ['chat.qwen.ai', 'qwen.ai'],
    editorKind: 'textarea',
    submitStrategy: 'enter-then-click',
    inputSelectors: [
      'textarea[data-testid*="chat" i]',
      'textarea[data-testid*="input" i]',
      'textarea[data-testid*="compose" i]',
      'textarea[data-testid*="prompt" i]',
      'textarea[placeholder*="Send" i]',
      'textarea[placeholder*="message" i]',
      'textarea[aria-label*="chat" i]',
      'textarea[aria-label*="message" i]',
      'form textarea',
      'main textarea',
      'textarea',
      'div[contenteditable="true"][role="textbox"]',
      'div[contenteditable="true"][data-testid*="input" i]',
      'div[role="textbox"][contenteditable="true"]',
    ],
    sendButtonSelectors: [
      'button[data-testid*="send" i]',
      'button[aria-label*="Send" i]',
      'button[title*="Send" i]',
      'form button[type="submit"]',
    ],
    chatContainerSelectors: ['main', '[role="main"]'],
    assistantMsgSelectors: [
      '[data-message-author-role="assistant"]',
      '[data-role="assistant"]',
      '[data-author-role="assistant"]',
      '[data-testid*="assistant" i]',
      '[class*="assistant-message" i]',
      '[class*="assistant" i]',
      '[class*="bot" i]',
    ],
    stopButtonSelectors: [
      '[data-testid*="stop" i]',
      'button[aria-label*="Stop generating" i]',
      'button[aria-label*="Stop response" i]',
      'button[aria-label*="Stop" i]',
      'button[title*="Stop" i]',
    ],
    streamingSelectors: [],
    doneActionSelectors: COMMON_DONE_ACTION_SELECTORS,
    strictStreamingIndicators: true,
    silenceMs: 1200,
    inactivityTimeoutMs: DEFAULT_TIMINGS.inactivityTimeoutMs,
    maxWaitMs: DEFAULT_TIMINGS.maxWaitMs,
  },
  {
    id: 'kimi',
    label: 'Kimi',
    domains: ['kimi.com', 'kimi.moonshot.cn', 'moonshot.cn'],
    editorKind: 'prosemirror',
    submitStrategy: 'enter-then-click',
    inputSelectors: [
      '.ProseMirror[contenteditable="true"]',
      'div[class*="ProseMirror"][contenteditable="true"]',
      'div[class*="chat-input" i][contenteditable="true"]',
      'div[class*="input" i] [contenteditable="true"]',
      'main [contenteditable="true"][role="textbox"]',
      'main [contenteditable="true"]',
      'textarea[placeholder*="Kimi" i]',
      'textarea[aria-label*="Kimi" i]',
      'div[contenteditable="true"][aria-label*="Kimi" i]',
      'textarea[placeholder*="Ask" i]',
      'textarea[placeholder*="Send" i]',
    ],
    sendButtonSelectors: [
      'button[data-testid*="send" i]',
      'button[aria-label*="Send" i]',
      'button[title*="Send" i]',
      'button.send-button',
      'button[type="submit"]',
    ],
    chatContainerSelectors: ['main', '[role="main"]'],
    assistantMsgSelectors: [
      '[data-message-author-role="assistant"]',
      '[class*="assistant" i]',
      '[class*="markdown" i]',
    ],
    stopButtonSelectors: COMMON_STOP_BUTTON_SELECTORS,
    streamingSelectors: COMMON_STREAMING_SELECTORS,
    doneActionSelectors: COMMON_DONE_ACTION_SELECTORS,
    silenceMs: 1200,
    inactivityTimeoutMs: DEFAULT_TIMINGS.inactivityTimeoutMs,
    maxWaitMs: DEFAULT_TIMINGS.maxWaitMs,
  },
  {
    id: 'cursor',
    label: 'Cursor Web',
    domains: ['cursor.com', 'cursor.sh'],
    editorKind: 'prosemirror',
    submitStrategy: 'enter-then-click',
    inputSelectors: [
      'div.ProseMirror[contenteditable="true"]',
      'div[contenteditable="true"][role="textbox"]',
      'textarea[placeholder*="Agent" i]',
      'textarea[placeholder*="Ask" i]',
      'textarea[placeholder*="Plan" i]',
      'main [contenteditable="true"][role="textbox"]',
    ],
    sendButtonSelectors: [
      'button[aria-label*="Send" i]',
      'button[title*="Submit" i]',
      'form button[type="submit"]',
    ],
    chatContainerSelectors: ['main', '[role="main"]'],
    assistantMsgSelectors: [
      '[data-message-author-role="assistant"]',
      '[class*="assistant" i]',
      '[class*="markdown" i]',
    ],
    stopButtonSelectors: COMMON_STOP_BUTTON_SELECTORS,
    streamingSelectors: COMMON_STREAMING_SELECTORS,
    doneActionSelectors: COMMON_DONE_ACTION_SELECTORS,
    silenceMs: 1200,
    inactivityTimeoutMs: DEFAULT_TIMINGS.inactivityTimeoutMs,
    maxWaitMs: DEFAULT_TIMINGS.maxWaitMs,
  },
  {
    id: 'poe',
    label: 'Poe',
    domains: ['poe.com'],
    editorKind: 'textarea',
    submitStrategy: 'enter-then-click',
    inputSelectors: [
      'textarea[class*="GrowingTextArea"]',
      'textarea[class*="TextInput"]',
      'textarea[placeholder*="Talk to" i]',
      'textarea',
    ],
    sendButtonSelectors: [
      'button[class*="SendButton"]',
      'button[aria-label*="Send" i]',
      'button[type="submit"]',
    ],
    chatContainerSelectors: ['[class*="ChatMessagesView"]', 'main'],
    assistantMsgSelectors: ['[class*="Message_botMessageBubble"]', '[class*="Markdown"]'],
    stopButtonSelectors: COMMON_STOP_BUTTON_SELECTORS,
    streamingSelectors: [
      '[class*="ChatMessageActionBar_isStreaming"]',
      '[data-is-streaming="true"]',
    ],
    doneActionSelectors: COMMON_DONE_ACTION_SELECTORS,
    silenceMs: 1000,
    inactivityTimeoutMs: DEFAULT_TIMINGS.inactivityTimeoutMs,
    maxWaitMs: DEFAULT_TIMINGS.maxWaitMs,
  },
  {
    id: 'openclaw',
    label: 'OpenClaw Gateway',
    domains: ['openclaw-gateway.workers.dev', 'workers.dev'],
    editorKind: 'textarea',
    submitStrategy: 'enter-then-click',
    inputSelectors: [
      '.chat-compose textarea',
      'textarea[placeholder*="Message" i]',
      'textarea[placeholder*="start chatting" i]',
      'textarea',
    ],
    sendButtonSelectors: [
      '.chat-compose button.primary',
      '.chat-compose .btn.primary',
      '.chat-compose button[type="submit"]',
      'button[type="submit"]',
    ],
    chatContainerSelectors: ['.chat-thread', 'main'],
    assistantMsgSelectors: ['.chat-thread > *'],
    stopButtonSelectors: COMMON_STOP_BUTTON_SELECTORS,
    streamingSelectors: COMMON_STREAMING_SELECTORS,
    doneActionSelectors: COMMON_DONE_ACTION_SELECTORS,
    silenceMs: 1000,
    inactivityTimeoutMs: DEFAULT_TIMINGS.inactivityTimeoutMs,
    maxWaitMs: DEFAULT_TIMINGS.maxWaitMs,
  },
  {
    id: 'aistudio',
    label: 'Google AI Studio',
    domains: ['aistudio.google.com'],
    editorKind: 'textarea',
    submitStrategy: 'enter-then-click',
    inputSelectors: [
      'ms-autosize-textarea textarea',
      'textarea[aria-label*="prompt" i]',
      'textarea',
      'div[contenteditable="true"][role="textbox"]',
    ],
    sendButtonSelectors: [
      'button[aria-label="Run"]',
      'button[aria-label*="Run" i]',
      'button[aria-label*="Send" i]',
      'button[type="submit"]',
    ],
    chatContainerSelectors: ['ms-chat-session', 'main'],
    assistantMsgSelectors: ['ms-chat-turn[data-turn-role="Model"]', 'model-response', '.markdown'],
    stopButtonSelectors: COMMON_STOP_BUTTON_SELECTORS,
    streamingSelectors: COMMON_STREAMING_SELECTORS,
    doneActionSelectors: COMMON_DONE_ACTION_SELECTORS,
    silenceMs: 1500,
    inactivityTimeoutMs: DEFAULT_TIMINGS.inactivityTimeoutMs,
    maxWaitMs: DEFAULT_TIMINGS.maxWaitMs,
  },
  {
    id: 'tnf',
    label: 'The New Fuse',
    domains: ['thenewfuse.com', 'app.thenewfuse.com'],
    editorKind: 'textarea',
    submitStrategy: 'enter-then-click',
    inputSelectors: [
      'input[placeholder="Type a message..."]',
      'input[placeholder="Type a message..."][type="text"]',
      'textarea[placeholder*="Message" i]',
      'textarea',
    ],
    sendButtonSelectors: [
      'button[data-testid="chat-send"]',
      'button[data-testid*="chat-send" i]',
      'button[data-testid="send-button"]',
      'button[aria-label*="Send" i]',
    ],
    chatContainerSelectors: ['main', '[role="log"]', '[role="main"]'],
    assistantMsgSelectors: ['[data-message-author-role="assistant"]', '.markdown'],
    stopButtonSelectors: COMMON_STOP_BUTTON_SELECTORS,
    streamingSelectors: COMMON_STREAMING_SELECTORS,
    doneActionSelectors: COMMON_DONE_ACTION_SELECTORS,
    silenceMs: 1000,
    inactivityTimeoutMs: DEFAULT_TIMINGS.inactivityTimeoutMs,
    maxWaitMs: DEFAULT_TIMINGS.maxWaitMs,
  },
];

export const DEFAULT_SITE_ADAPTER: SiteAdapterConfig = {
  id: 'default',
  label: 'Generic Web Chat',
  domains: [],
  editorKind: 'auto',
  submitStrategy: 'enter-then-click',
  inputSelectors: [
    'input[placeholder="Type a message..."]',
    'input[placeholder="Type a message..."][type="text"]',
    '.chat-compose textarea',
    '#prompt-textarea',
    'textarea[data-id="root"]',
    'rich-textarea p[contenteditable="true"]',
    'rich-textarea div[contenteditable="true"]',
    'rich-textarea [contenteditable="true"]',
    '.ql-editor.textarea[contenteditable="true"]',
    'div.ql-editor[contenteditable="true"]',
    'div[contenteditable="true"][aria-label*="Message" i]',
    '.ProseMirror[contenteditable="true"]',
    'div[class*="ProseMirror"][contenteditable="true"]',
    'div[contenteditable="true"][role="textbox"]',
    'p[contenteditable="true"]',
    'div[contenteditable="true"][data-placeholder]',
    'div[contenteditable="true"]:not([role="button"])',
    'textarea[placeholder*="Message" i]',
    'textarea[placeholder*="Ask" i]',
    'form textarea',
    'main textarea',
    'textarea',
    'textarea[contenteditable="true"]',
    'div.textarea[contenteditable="true"]',
  ],
  sendButtonSelectors: [
    'button[data-testid="chat-send"]',
    'button[data-testid*="chat-send" i]',
    'button[data-testid="send-button"]',
    'button[aria-label="Submit"]',
    'button[aria-label="Send"]',
    'button[aria-label*="Send message" i]',
    'button[aria-label*="Send" i]',
    'button[aria-label*="submit" i]',
    'button[data-testid*="send" i]',
    'button[title*="Send" i]',
    'button:has(svg[aria-label*="Send" i])',
    'button:has(path[d*="M2.01"])',
    'button.send-button',
    'button[type="submit"]',
    'form button[type="submit"]',
  ],
  chatContainerSelectors: ['#transcript', '[role="log"]', '.chat-thread', 'main', '[role="main"]'],
  assistantMsgSelectors: [
    '[data-message-author-role="assistant"]',
    '[data-role="assistant"]',
    '[data-author-role="assistant"]',
    'model-response',
    '[data-testid*="assistant" i]',
    '[class*="assistant-message" i]',
    '[class*="assistant-response" i]',
  ],
  stopButtonSelectors: COMMON_STOP_BUTTON_SELECTORS,
  streamingSelectors: COMMON_STREAMING_SELECTORS,
  doneActionSelectors: COMMON_DONE_ACTION_SELECTORS,
  silenceMs: DEFAULT_TIMINGS.silenceMs,
  inactivityTimeoutMs: DEFAULT_TIMINGS.inactivityTimeoutMs,
  maxWaitMs: DEFAULT_TIMINGS.maxWaitMs,
};

export function normalizeHostname(hostname?: string): string {
  const raw =
    typeof hostname === 'string'
      ? hostname
      : typeof window !== 'undefined'
        ? window.location.hostname
        : '';
  return raw.trim().toLowerCase();
}

function hostMatchesDomain(host: string, domain: string): boolean {
  const d = domain.trim().toLowerCase();
  return Boolean(host && d && (host === d || host.endsWith('.' + d)));
}

/**
 * Resolve the per-site adapter config for the given hostname (defaults to `window.location.hostname`).
 */
export function getSiteAdapter(hostname?: string): SiteAdapterConfig {
  const host = normalizeHostname(hostname);
  if (!host) return DEFAULT_SITE_ADAPTER;

  for (const adapter of SITE_ADAPTERS) {
    if (adapter.domains.some((domain) => hostMatchesDomain(host, domain))) {
      return adapter;
    }
  }
  return DEFAULT_SITE_ADAPTER;
}

export function getSiteAdapterById(id: string): SiteAdapterConfig | undefined {
  return SITE_ADAPTERS.find((adapter) => adapter.id === id);
}

/**
 * Check if hostname matches a built-in AI chat platform or user-configured custom site.
 */
export function isKnownSiteAdapterHost(hostname?: string, customSites: string[] = []): boolean {
  const host = normalizeHostname(hostname);
  if (!host) return false;

  if (host === 'localhost' || host === '127.0.0.1') {
    return true;
  }

  for (const adapter of SITE_ADAPTERS) {
    if (adapter.domains.some((domain) => hostMatchesDomain(host, domain))) {
      return true;
    }
  }

  return customSites.some((site) => hostMatchesDomain(host, site));
}
