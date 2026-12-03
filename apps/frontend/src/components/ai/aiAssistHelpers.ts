import { ALL_PAGES_CATALOG } from '@/config/routeCatalog';
import type { AISourceChatMessage } from '@/types/aiSource';

export interface AIAssistMessage {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  createdAt: string;
  pageName?: string;
  pagePath?: string;
  sourceLabel?: string;
  screenshotDataUrl?: string | null;
  isError?: boolean;
  retryPrompt?: string;
}

const SESSION_STORAGE_KEY = 'tnf.aiAssist.session.v1';
const MAX_PERSISTED_MESSAGES = 40;
const MAX_HISTORY_TURNS = 8;

export function createMessageId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `msg-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

export function findPageInfo(path: string) {
  const exactMatch = ALL_PAGES_CATALOG.find((page) => page.path === path);
  if (exactMatch) return exactMatch;

  return ALL_PAGES_CATALOG.find((page) => {
    if (!page.path.includes(':')) return false;
    const pattern = page.path.replace(/:[^/]+/g, '[^/]+');
    const regex = new RegExp(`^${pattern}$`);
    return regex.test(path);
  });
}

export function extractText(payload: any): string | null {
  if (!payload) return null;
  const text =
    payload?.message ||
    payload?.response ||
    payload?.reply ||
    payload?.text ||
    payload?.output?.text ||
    payload?.data?.message ||
    payload?.data?.text ||
    payload?.data?.response;

  if (typeof text === 'string' && text.trim().length > 0) {
    return text.trim();
  }
  return null;
}

export function readPersistedMessages(): AIAssistMessage[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.sessionStorage.getItem(SESSION_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter(
        (item): item is AIAssistMessage =>
          Boolean(item) &&
          (item.role === 'user' || item.role === 'assistant') &&
          typeof item.content === 'string'
      )
      .slice(-MAX_PERSISTED_MESSAGES);
  } catch {
    return [];
  }
}

export function writePersistedMessages(messages: AIAssistMessage[]): void {
  if (typeof window === 'undefined') return;
  try {
    const trimmed = messages.slice(-MAX_PERSISTED_MESSAGES).map((msg) => ({
      ...msg,
      // Avoid filling sessionStorage with large inline screenshots
      screenshotDataUrl: undefined,
    }));
    window.sessionStorage.setItem(SESSION_STORAGE_KEY, JSON.stringify(trimmed));
  } catch {
    /* ignore storage quota errors */
  }
}

export function clearPersistedMessages(): void {
  if (typeof window === 'undefined') return;
  try {
    window.sessionStorage.removeItem(SESSION_STORAGE_KEY);
  } catch {
    /* ignore */
  }
}

export function getStarterPromptsForPage(pageName?: string, path?: string): string[] {
  const safePath = path || '/';
  if (safePath.startsWith('/agents')) {
    return [
      'Summarize the agents and capabilities visible here',
      'Suggest which agent or template fits my current goal',
      'What should I configure before deploying an agent?',
    ];
  }
  if (safePath.startsWith('/workflows')) {
    return [
      'Suggest a workflow automation suited to this screen',
      'Explain the visible workflow controls and status',
      'Spot any missing steps or failure guards',
    ];
  }
  if (safePath.startsWith('/settings')) {
    return [
      'Explain what the settings on this page control',
      'Help me configure a local AI relay or provider key',
      'Check if anything here looks misconfigured',
    ];
  }
  return [
    `Summarize what is on ${pageName || 'this page'}`,
    `What can I do from ${pageName || 'this view'}?`,
    'Help me troubleshoot or optimize this screen',
  ];
}

export function buildChatPayload({
  priorMessages,
  promptContentBits,
  rawUserMessage,
  systemPrompt,
}: {
  priorMessages: AIAssistMessage[];
  promptContentBits: string;
  rawUserMessage: string;
  systemPrompt: string;
}): {
  messages: AISourceChatMessage[];
  singleTurnMessage: string;
} {
  const recentTurns = priorMessages
    .filter((m) => !m.isError && m.content.trim().length > 0)
    .slice(-MAX_HISTORY_TURNS);

  const messages: AISourceChatMessage[] = [];
  if (systemPrompt.trim()) {
    messages.push({ role: 'system', content: systemPrompt.trim() });
  }
  for (const turn of recentTurns) {
    messages.push({
      role: turn.role,
      content: turn.content,
    });
  }
  messages.push({ role: 'user', content: promptContentBits });

  if (recentTurns.length === 0) {
    return { messages, singleTurnMessage: promptContentBits };
  }

  const transcript = recentTurns
    .slice(-4)
    .map((turn) => `${turn.role === 'user' ? 'User' : 'Assistant'}: ${turn.content.slice(0, 600)}`)
    .join('\n');

  const singleTurnMessage = [
    promptContentBits,
    `\n\nRecent conversation context:\n${transcript}`,
    `\nLatest request: ${rawUserMessage}`,
  ].join('');

  return { messages, singleTurnMessage };
}
