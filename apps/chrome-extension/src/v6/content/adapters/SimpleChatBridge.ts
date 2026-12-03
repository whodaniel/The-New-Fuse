/**
 * Fuse Connect v7 - Simple Chat Bridge
 *
 * NOTE: This file still contains legacy v5 comments, but it is used by the current extension build.
 *
 * Cloudflare upgrade (2026-02): when a target UI is unreliable (e.g. OpenClaw cloud
 * transcript rendering issues), we can use the TNF Agent Orchestration worker as a
 * canonical transcript store and poll it from the content script.
 */

export interface ChatElements {
  input: HTMLElement | null;
  sendButton: HTMLElement | null;
  isReady: boolean;
}

export interface ChatBridgeCallbacks {
  // Called when we detect assistant output (DOM scrape or TNF transcript poll)
  onResponse?: (content: string) => void;
  onError?: (error: string) => void;

  // Optional: raw transcript events (edge DO)
  onTranscriptEntry?: (entry: {
    role: string;
    content: string;
    ts: number;
    seq?: number;
    id?: string;
  }) => void;
}

export interface ChatSendResult {
  success: boolean;
  injected: boolean;
  submitted: boolean;
  method?: string;
  error?: string;
}

export interface ChatSendOptions {
  preserveUserFocus?: boolean;
  /** Populate and fire editor input events without pressing Enter or clicking Send. */
  injectOnly?: boolean;
  /** Optional hostname override (primarily for deterministic adapter testing). */
  hostnameOverride?: string;
}

import { DEFAULT_NODES } from '../../shared/constants';
import { isControlPlaneRelayMessage } from '../../shared/utils';
import { TnfTranscriptClient } from '../utils/TnfTranscriptClient';
import {
  DEFAULT_SITE_ADAPTER,
  getSiteAdapter,
  isKnownSiteAdapterHost,
  type SiteAdapterConfig,
} from './SiteAdapters';

class SimpleChatBridge {
  private lastResponseText = '';
  private responseObserver: MutationObserver | null = null;
  private stopObserver: MutationObserver | null = null;
  private silenceTimer: number | null = null;
  private callbacks: ChatBridgeCallbacks = {};
  private isWaitingForResponse = false;
  private responseCheckInterval: number | null = null;
  private responseTimeoutTimer: number | null = null;
  private _sendingGuard = false; // Safety guard for UI lag between click and streaming state

  // TNF Transcript polling (Cloudflare DO)
  private transcriptClient: TnfTranscriptClient | null = null;
  private transcriptPollTimer: number | null = null;
  private transcriptLastSeq: number = 0;

  // ORCHESTRATOR IMPROVEMENT: Element caching to reduce DOM scanning
  private cachedElements: ChatElements | null = null;
  private cacheValidUntil: number = 0;
  private readonly CACHE_DURATION = 10000; // 10 seconds
  private lastSentText = '';
  private lastSendResult: ChatSendResult = {
    success: false,
    injected: false,
    submitted: false,
    error: 'No send attempted yet',
  };

  // Supported AI chat platforms for element detection logging
  // NOTE: Only include actual AI chat interfaces - thenewfuse.com is NOT a chat interface
  private readonly SUPPORTED_CHAT_PLATFORMS = [
    'gemini.google.com',
    'bard.google.com',
    'chatgpt.com',
    'chat.openai.com',
    'claude.ai',
    'cursor.com',
    'cursor.sh',
    'perplexity.ai',
    'poe.com',
    'aistudio.google.com',
    'chat.qwen.ai',
    'qwen.ai',
    'kimi.com',
    'kimi.moonshot.cn',
    'moonshot.cn',
    'openclaw-gateway.workers.dev',
    'thenewfuse.com',
    'app.thenewfuse.com',
    'localhost:3000',
    'localhost:3001',
  ];

  private customSites: string[] = [];

  /**
   * Guard against matching Fuse extension UI elements while scanning the page.
   * We only want host-page chat inputs/buttons, not our own floating panel controls.
   */
  private isExtensionUiElement(el: Element | null): boolean {
    if (!el) return false;
    return !!el.closest(
      [
        '#fuse-connect-panel-v7',
        '#fuse-connect-panel',
        '#fuse-panel-minimized',
        '#fuse-auto-send-consent-prompt',
        '[data-testid="fuse-connect-panel"]',
        '[data-testid="fuse-panel-content"]',
        '.fcp6-panel',
        '.fcp6-input-row',
      ].join(', ')
    );
  }

  private isTextControl(el: Element | null): el is HTMLInputElement | HTMLTextAreaElement {
    return el instanceof HTMLTextAreaElement || el instanceof HTMLInputElement;
  }

  private isEditableElement(el: Element | null): boolean {
    if (!(el instanceof HTMLElement)) return false;
    return (
      this.isTextControl(el) ||
      el.isContentEditable ||
      el.getAttribute('contenteditable') === 'true'
    );
  }

  /**
   * Some AI UIs expose placeholder children inside a real editor, e.g.
   * Gemini `rich-textarea p[data-placeholder]`. Mutating that child can create
   * a fake `.value` without touching the page composer. Resolve those matches
   * back to the actual editable control before injection.
   */
  private resolveEditableTarget(candidate: HTMLElement): HTMLElement | null {
    if (this.isEditableElement(candidate)) return candidate;

    const descendant = candidate.querySelector(
      'textarea, input[type="text"], input:not([type]), [contenteditable="true"]'
    );
    if (this.isEditableElement(descendant)) return descendant as HTMLElement;

    const ancestor = candidate.closest(
      'textarea, input[type="text"], input:not([type]), [contenteditable="true"], .ql-editor[contenteditable="true"], .ProseMirror[contenteditable="true"]'
    );
    if (this.isEditableElement(ancestor)) return ancestor as HTMLElement;

    const richTextarea = candidate.closest('rich-textarea');
    const richEditable = richTextarea?.querySelector('[contenteditable="true"]');
    if (this.isEditableElement(richEditable)) return richEditable as HTMLElement;

    return null;
  }

  /**
   * Check if current page is a supported chat platform
   * Used to suppress noisy logging on non-chat sites
   */
  private isSupportedPlatform(hostname?: string): boolean {
    const resolvedHost = (hostname || window.location.hostname || '').toLowerCase();
    const isDefault = this.SUPPORTED_CHAT_PLATFORMS.some(
      (platform) => resolvedHost === platform || resolvedHost.endsWith('.' + platform)
    );

    if (isDefault) return true;
    return isKnownSiteAdapterHost(resolvedHost, this.customSites);
  }

  private getActiveAdapter(hostnameOverride?: string): SiteAdapterConfig {
    return getSiteAdapter(hostnameOverride || window.location.hostname);
  }

  /**
   * Initialize the bridge with callbacks
   */
  init(callbacks: ChatBridgeCallbacks): void {
    this.callbacks = callbacks;
    // Suppress initialization log unless explicitly debugging or first time
    if ((window as any).__FUSE_DEBUG_SELECTORS) {
      console.log('[SimpleChatBridge] Initialized');
    }

    // Load custom sites from storage
    this.loadCustomSites();

    // Always enable transcript polling on cloud chat UIs where DOM scraping is unreliable.
    // workers.dev (and similar) host whichever agent currently staffs the chat surface.
    try {
      const host = window.location.hostname.toLowerCase();
      if (host.includes('openclaw') || host.endsWith('workers.dev')) {
        const workerUrl = DEFAULT_NODES.tnfWorker;
        const sessionKey = this.deriveSessionKey();
        this.enableTranscriptPolling(workerUrl, sessionKey);
      }
    } catch (e) {
      // non-fatal
    }
  }

  /**
   * Load custom allowed sites from storage
   */
  private loadCustomSites(): void {
    if (typeof chrome !== 'undefined' && chrome.storage) {
      chrome.storage.local.get(['fuse_settings'], (result) => {
        if (result.fuse_settings && result.fuse_settings.allowedSites) {
          this.customSites = result.fuse_settings.allowedSites;
          if ((window as any).__FUSE_DEBUG_SELECTORS) {
            console.log('[SimpleChatBridge] Loaded custom sites:', this.customSites);
          }
        }
      });
    }
  }

  /**
   * Derive a stable sessionKey for Cloudflare transcript storage.
   * Best effort: host + session query param (if present).
   */
  private deriveSessionKey(): string {
    const host = window.location.hostname.toLowerCase();
    const url = new URL(window.location.href);
    const session = url.searchParams.get('session') || 'main';
    return `harness-ui:${host}:session:${session}`;
  }

  private enableTranscriptPolling(workerUrl: string, sessionKey: string): void {
    // Avoid double-start
    if (this.transcriptPollTimer) return;

    this.transcriptClient = new TnfTranscriptClient(workerUrl, sessionKey);

    const poll = async () => {
      if (!this.transcriptClient) return;
      try {
        // First pull: load latest and set cursor.
        if (this.transcriptLastSeq === 0) {
          const { lastSeq, entries } = await this.transcriptClient.latest(50);
          this.transcriptLastSeq = lastSeq || 0;
          for (const e of entries) {
            this.callbacks.onTranscriptEntry?.({
              role: e.role,
              content: e.content,
              ts: e.ts,
              seq: e.seq,
              id: e.id,
            });
            // CRITICAL FIX: Polled transcript entries from Cloudflare are for DISPLAY ONLY.
            // We must NEVER call onResponse() here, because onResponse() triggers the "Response Complete"
            // flow which broadcasts back to the relay, creating an infinite loop.
            // Scraped responses from the actual page DOM are still handled by the MutationObserver.
          }
          return;
        }

        const { lastSeq, entries } = await this.transcriptClient.since(this.transcriptLastSeq, 200);
        for (const e of entries) {
          this.transcriptLastSeq = Math.max(
            this.transcriptLastSeq,
            e.seq || this.transcriptLastSeq
          );
          this.callbacks.onTranscriptEntry?.({
            role: e.role,
            content: e.content,
            ts: e.ts,
            seq: e.seq,
            id: e.id,
          });
          // CRITICAL FIX: Same as above. Polled entries are for UI rendering only.
        }
        this.transcriptLastSeq = Math.max(this.transcriptLastSeq, lastSeq || 0);
      } catch (err: any) {
        this.callbacks.onError?.(String(err?.message || err));
      }
    };

    // Kick off now, then poll.
    poll();
    this.transcriptPollTimer = window.setInterval(poll, 1500);
  }

  /**
   * Find chat elements on the page - Enhanced with per-site adapter configs
   * ORCHESTRATOR IMPROVEMENT: Added caching to reduce DOM scanning overhead
   */
  findElements(hostnameOverride?: string): ChatElements {
    // Check cache first (skip cache when an explicit hostname override is requested)
    const now = Date.now();
    if (!hostnameOverride && this.cachedElements?.isReady && now < this.cacheValidUntil) {
      return this.cachedElements;
    }

    // Enable debug mode via console: window.__FUSE_DEBUG_SELECTORS = true
    const DEBUG = (window as any).__FUSE_DEBUG_SELECTORS || false;

    // IMPORTANT: Always attempt generic detection, including unknown sites.
    // We only use support status to tune logging verbosity, not to disable detection.
    const isSupportedSite = this.isSupportedPlatform(hostnameOverride);
    const adapter = this.getActiveAdapter(hostnameOverride);

    const inputSelectors = Array.from(
      new Set([...adapter.inputSelectors, ...DEFAULT_SITE_ADAPTER.inputSelectors])
    );
    const sendButtonSelectors = Array.from(
      new Set([...adapter.sendButtonSelectors, ...DEFAULT_SITE_ADAPTER.sendButtonSelectors])
    );

    if (DEBUG) {
      console.log('[SimpleChatBridge DEBUG] Starting element search...');
      const allContentEditable = Array.from(document.querySelectorAll('[contenteditable="true"]'));
      const allButtons = Array.from(document.querySelectorAll('button[aria-label]'));

      console.log(
        '[SimpleChatBridge DEBUG] All contenteditable elements:',
        allContentEditable.length
      );
      allContentEditable.forEach((el, i) => {
        console.log(`  [${i}]`, {
          tag: el.tagName,
          classes: el.className,
          ariaLabel: el.getAttribute('aria-label'),
          placeholder: el.getAttribute('data-placeholder'),
          parent: el.parentElement?.tagName,
          parentClass: el.parentElement?.className,
          visible: this.isVisible(el as HTMLElement),
        });
      });

      console.log('[SimpleChatBridge DEBUG] All buttons with aria-label:', allButtons.length);
      allButtons.forEach((el, i) => {
        console.log(`  [${i}]`, {
          ariaLabel: el.getAttribute('aria-label'),
          title: el.getAttribute('title'),
          visible: this.isVisible(el as HTMLElement),
        });
      });
    }

    // Try each input selector - first pass with visibility, second pass without
    let input: HTMLElement | null = null;

    // First try: visible elements only
    for (const selector of inputSelectors) {
      try {
        const candidates = this.queryAllIncludingShadow(selector);
        for (const el of candidates) {
          if (this.isExtensionUiElement(el)) continue;
          const target = this.resolveEditableTarget(el);
          if (!target || this.isExtensionUiElement(target)) continue;
          if (this.isVisible(target)) {
            input = target;
            break;
          }
        }
        if (input) break;
      } catch (e) {
        // Invalid selector, skip
      }
    }

    // Fallback: any matching element (visibility check may have failed)
    if (!input) {
      for (const selector of inputSelectors) {
        try {
          const candidates = this.queryAllIncludingShadow(selector);
          for (const el of candidates) {
            if (this.isExtensionUiElement(el)) continue;
            const target = this.resolveEditableTarget(el);
            if (!target || this.isExtensionUiElement(target)) continue;
            input = target;
            if (DEBUG) {
              console.log(
                '[SimpleChatBridge] Using fallback input (no visibility check):',
                selector
              );
            }
            break;
          }
          if (input) break;
        } catch (e) {
          // Invalid selector, skip
        }
      }
    }

    // Prefer a send control next to the composer. Page-wide SVG/icon matches
    // (lucide stroke="currentColor") otherwise grab Chat hub mode tabs first.
    let sendButton: HTMLElement | null = input ? this.findSendButtonNear(input) : null;

    if (!sendButton) {
      for (const selector of sendButtonSelectors) {
        try {
          const candidates = this.queryAllIncludingShadow(selector);
          for (const el of candidates) {
            if (this.isExtensionUiElement(el)) continue;
            if (this.isVisible(el)) {
              sendButton = el;
              break;
            }
          }
          if (sendButton) break;
        } catch (e) {
          // Invalid selector, skip
        }
      }
    }

    // Fallback for button
    if (!sendButton) {
      for (const selector of sendButtonSelectors) {
        try {
          const candidates = this.queryAllIncludingShadow(selector);
          for (const el of candidates) {
            if (this.isExtensionUiElement(el)) continue;
            sendButton = el;
            if (DEBUG) {
              console.log(
                '[SimpleChatBridge] Using fallback button (no visibility check):',
                selector
              );
            }
            break;
          }
          if (sendButton) break;
        } catch (e) {
          // Invalid selector, skip
        }
      }
    }

    // Accessible-name fallback: match buttons whose aria-label / title / text content is
    // a send-like action. Handles shadcn-style icon buttons whose label lives in an
    // sr-only span (e.g. the send button on app.thenewfuse.com/chat).
    if (!sendButton) {
      const candidateButtons = this.queryAllIncludingShadow('button, [role="button"]');
      for (const el of candidateButtons) {
        if (this.isExtensionUiElement(el)) continue;
        if (!this.isVisible(el)) continue;
        if (this.looksLikeSendButton(el)) {
          sendButton = el;
          if (DEBUG) {
            console.log('[SimpleChatBridge] Send button found via accessible-name fallback');
          }
          break;
        }
      }
    }

    // Non-debug fallback: accept any visible textarea outside extension UI.
    if (!input) {
      const allTextareas = this.queryAllIncludingShadow('textarea');
      for (const el of allTextareas) {
        if (this.isExtensionUiElement(el)) continue;
        const target = this.resolveEditableTarget(el);
        if (!target || this.isExtensionUiElement(target)) continue;
        if (this.isVisible(target) && !(target as HTMLTextAreaElement).disabled) {
          input = target;
          break;
        }
      }
    }

    if (input && !sendButton) {
      sendButton = this.findSendButtonNear(input);
    }

    // ULTRA FALLBACK: If we still don't have elements, try to find the FIRST visible contenteditable
    // and the FIRST visible button (in desperation mode)
    if (!input && DEBUG) {
      console.warn('[SimpleChatBridge] Ultra fallback: Looking for ANY contenteditable element...');
      const allEditable = Array.from(document.querySelectorAll('[contenteditable="true"]'));
      for (const el of allEditable) {
        if (this.isExtensionUiElement(el)) continue;
        const target = this.resolveEditableTarget(el as HTMLElement);
        if (!target || this.isExtensionUiElement(target)) continue;
        if (this.isVisible(target)) {
          input = target;
          console.warn('[SimpleChatBridge] Ultra fallback input found:', {
            tag: target.tagName,
            classes: target.className,
            parent: target.parentElement?.tagName,
          });
          break;
        }
      }

      if (!input) {
        console.warn('[SimpleChatBridge] Ultra fallback: Looking for ANY visible textarea...');
        const allTextareas = Array.from(document.querySelectorAll('textarea'));
        for (const el of allTextareas) {
          if (this.isExtensionUiElement(el)) continue;
          const target = this.resolveEditableTarget(el as HTMLElement);
          if (!target || this.isExtensionUiElement(target)) continue;
          if (this.isVisible(target) && !(target as HTMLTextAreaElement).disabled) {
            input = target;
            console.warn('[SimpleChatBridge] Ultra fallback textarea found');
            break;
          }
        }
      }
    }

    if (!sendButton && DEBUG) {
      console.warn('[SimpleChatBridge] Ultra fallback: Looking for ANY button...');
      const allButtons = Array.from(document.querySelectorAll('button'));
      for (const btn of allButtons) {
        if (this.isExtensionUiElement(btn)) continue;
        const ariaLabel = btn.getAttribute('aria-label')?.toLowerCase() || '';
        const title = btn.getAttribute('title')?.toLowerCase() || '';
        if ((ariaLabel.includes('send') || title.includes('send')) && this.isVisible(btn)) {
          sendButton = btn;
          console.warn('[SimpleChatBridge] Ultra fallback button found:', {
            ariaLabel: btn.getAttribute('aria-label'),
            title: btn.getAttribute('title'),
          });
          break;
        }
      }
    }

    const isReady = Boolean(input && (sendButton || isSupportedSite));
    const result = { input, sendButton, isReady };

    // Enhanced logging with selector diagnostics
    // ONLY log if state changed or debug mode is on to preventing spamming
    const prevStateReady = this.cachedElements ? this.cachedElements.isReady : null;
    const stateChanged = prevStateReady === null || result.isReady !== prevStateReady;

    if (stateChanged || DEBUG) {
      const logData: any = {
        hasInput: !!input,
        hasSendButton: !!sendButton,
        isReady,
        url: window.location.href,
        timestamp: new Date().toISOString(),
      };

      // Add which selector matched (if any)
      if (input) {
        for (const selector of inputSelectors) {
          try {
            if (document.querySelector(selector) === input) {
              logData.matchedInputSelector = selector;
              break;
            }
          } catch (e) {
            // Invalid selector
          }
        }
      }

      if (sendButton) {
        for (const selector of sendButtonSelectors) {
          try {
            if (document.querySelector(selector) === sendButton) {
              logData.matchedButtonSelector = selector;
              break;
            }
          } catch (e) {
            // Invalid selector
          }
        }
      }

      if (!isReady) {
        // Only log on supported AI chat platforms AND when DEBUG is enabled
        // This prevents confusing users on non-chat sites
        if (stateChanged && isSupportedSite && DEBUG) {
          // Add platform info to help debugging
          logData.isKnownPlatform = isSupportedSite;

          console.log('[SimpleChatBridge] Elements NOT ready:', logData);

          // Provide hints for debugging
          if (!input) {
            console.log(
              '[SimpleChatBridge] 💡 Enable debug mode: window.__FUSE_DEBUG_SELECTORS = true'
            );
            console.log(
              '[SimpleChatBridge] 💡 Available elements:',
              'contenteditable count:',
              document.querySelectorAll('[contenteditable="true"]').length,
              'buttons with aria-label:',
              document.querySelectorAll('button[aria-label]').length
            );
          }
        }
      } else if (stateChanged) {
        // Only log ready state when it actually changes (not on every scan)
        console.log('[SimpleChatBridge] ✅ Elements ready:', logData);
      }
    }

    // Update cache - ALWAYS update to maintain state tracking, but only set expiry if ready
    this.cachedElements = result;
    if (result.isReady) {
      this.cacheValidUntil = Date.now() + this.CACHE_DURATION;
    } else {
      this.cacheValidUntil = 0; // Force re-scan next time if not ready
    }

    return result;
  }

  private queryAllIncludingShadow(selector: string): HTMLElement[] {
    const results: HTMLElement[] = [];
    const seen = new Set<Element>();

    const collect = (root: ParentNode): void => {
      const matches = root.querySelectorAll(selector);
      for (const node of matches) {
        if (seen.has(node)) continue;
        seen.add(node);
        if (node instanceof HTMLElement) {
          results.push(node);
        }
      }

      const allInRoot = root.querySelectorAll('*');
      for (const node of allInRoot) {
        if (node instanceof HTMLElement && node.shadowRoot) {
          collect(node.shadowRoot);
        }
      }
    };

    try {
      collect(document);
    } catch {
      // Ignore invalid selector/root traversal issues and return partial results.
    }
    return results;
  }

  /**
   * Check if element is visible (relaxed check with multiple strategies)
   */
  /**
   * Matches buttons by accessible name (aria-label, then title, then text content)
   * against common send/submit vocabulary. Disabled send buttons still count —
   * host UIs often keep Send disabled until React state catches the injected text.
   */
  private looksLikeSendButton(el: HTMLElement): boolean {
    const testId = (el.getAttribute('data-testid') || '').toLowerCase();
    if (testId === 'chat-send' || testId.includes('send-button') || testId.includes('chat-send')) {
      return true;
    }
    const name = (el.getAttribute('aria-label') || el.getAttribute('title') || el.textContent || '')
      .replace(/\s+/g, ' ')
      .trim()
      .toLowerCase();
    if (!name || name.length > 40) return false;
    return /^(send|submit|send message|send chat|send reply|submit prompt|send prompt)\b/.test(
      name
    );
  }

  /**
   * Find a send control in the same composer row as `input`.
   * Avoids matching unrelated lucide icon buttons elsewhere on the page.
   */
  private findSendButtonNear(input: HTMLElement): HTMLElement | null {
    const scopes: ParentNode[] = [];
    const row = input.closest(
      'form, [data-testid*="composer" i], [class*="composer" i], [class*="chat-input" i], [class*="input-row" i], .flex'
    );
    if (row) scopes.push(row);
    if (input.parentElement) scopes.push(input.parentElement);
    if (input.parentElement?.parentElement) scopes.push(input.parentElement.parentElement);

    const localSelectors = [
      'button[data-testid="chat-send"]',
      'button[data-testid*="send" i]',
      'button[aria-label="Send" i]',
      'button[aria-label*="Send" i]',
      'button[title*="Send" i]',
      'button[type="submit"]',
    ];

    for (const scope of scopes) {
      for (const selector of localSelectors) {
        try {
          const matches = scope.querySelectorAll(selector);
          for (const node of matches) {
            if (!(node instanceof HTMLElement)) continue;
            if (this.isExtensionUiElement(node)) continue;
            return node;
          }
        } catch {
          // Invalid selector in this document
        }
      }
      const buttons = scope.querySelectorAll('button, [role="button"]');
      for (const node of buttons) {
        if (!(node instanceof HTMLElement)) continue;
        if (this.isExtensionUiElement(node)) continue;
        if (this.looksLikeSendButton(node)) return node;
      }
    }
    return null;
  }

  private isVisible(el: HTMLElement): boolean {
    // Strategy 1: Check if element is connected to DOM and has offsetParent
    // (offsetParent is null for display:none or detached elements)
    if (el.offsetParent !== null) {
      return true;
    }

    // Strategy 2: Try getBoundingClientRect
    try {
      const rect = el.getBoundingClientRect();
      // Element has some dimensions
      if (rect.width > 0 && rect.height > 0) {
        const style = window.getComputedStyle(el);
        // Not explicitly hidden
        if (style.display !== 'none' && style.visibility !== 'hidden' && style.opacity !== '0') {
          return true;
        }
      }
    } catch (e) {
      // getBoundingClientRect failed - not necessarily invisible
    }

    // Strategy 3: Check if element is in viewport but with zero dimensions
    // (some chat inputs are positioned off-screen or have min-height only)
    try {
      const style = window.getComputedStyle(el);
      if (style.display !== 'none' && style.visibility !== 'hidden') {
        // Element exists in layout tree
        return true;
      }
    } catch (e) {
      // Style check failed
    }

    return false;
  }

  /**
   * Count model responses (for detecting new responses)
   */
  countModelResponses(): number {
    // Qwen-specific assistant message count
    if (this.isQwenHost()) {
      const strictNodes = this.getQwenResponseNodes(false);
      if (strictNodes.length > 0) return strictNodes.length;

      // If strict assistant-role matching fails on current Qwen DOM, use relaxed candidates.
      const relaxedNodes = this.getQwenResponseNodes(true);
      if (relaxedNodes.length > 0) return relaxedNodes.length;
    }

    // Primary path for Gemini-style UIs
    const modelResponses = this.queryAllIncludingShadow('model-response').length;
    if (modelResponses > 0) return modelResponses;

    // OpenClaw chat UI fallback
    const openClawThread = document.querySelector('.chat-thread');
    if (openClawThread) {
      const entries = Array.from(openClawThread.querySelectorAll(':scope > *')).filter((el) => {
        const text = (el.textContent || '').trim();
        return text.length > 0;
      });
      return entries.length;
    }

    // Perplexity Fallback (Expanded)
    const perplexity = document.querySelectorAll(
      'div.prose, div[class*="prose"], div[data-testid*="answer"], div.font-sans.text-base.text-text-main'
    ).length;
    if (perplexity > 0) return perplexity;

    // Generic assistant-like message fallback
    const generic = this.getGenericAssistantResponseNodes(true).length;
    return generic;
  }

  /**
   * Get latest response text
   */
  getLatestResponse(): string | null {
    // Primary path for Gemini-style UIs
    const responses = this.queryAllIncludingShadow('model-response');
    if (responses.length > 0) {
      const lastResponse = responses[responses.length - 1];
      const markdown = lastResponse.querySelector('.markdown');
      const txt = this.extractCleanText(markdown || lastResponse);
      if (txt) return txt;
    }

    // Qwen fallback: assistant-tagged message nodes.
    if (this.isQwenHost()) {
      const strict = this.getLatestQwenResponse(false);
      if (strict) return strict;

      // Relaxed fallback for guest/new Qwen layouts where assistant role attrs are absent.
      const relaxed = this.getLatestQwenResponse(true);
      if (relaxed) return relaxed;
    }

    // Generic chat-thread fallback: inspect thread-scoped entries
    const chatThread = document.querySelector('.chat-thread');
    if (chatThread) {
      const candidates = Array.from(chatThread.querySelectorAll(':scope > *'));
      for (let i = candidates.length - 1; i >= 0; i--) {
        const text = this.extractCleanText(candidates[i]);
        if (!text) continue;
        // Skip obvious non-reply/system status text
        const low = text.toLowerCase();
        if (low.includes('disconnected from gateway')) continue;
        if (low === 'openclaw' || low === '🦞') continue;
        if (
          low.startsWith('u ') ||
          low.startsWith('you ') ||
          low.includes(' you ') ||
          (low.startsWith('u') && low.length < 5)
        )
          continue;
        return text;
      }
    }

    // Perplexity Fallback (Expanded)
    const perplexityResponses = document.querySelectorAll(
      'div.prose, div[class*="prose"], div[data-testid*="answer"], div.font-sans.text-base.text-text-main'
    );
    if (perplexityResponses.length > 0) {
      // Get the last one
      const last = perplexityResponses[perplexityResponses.length - 1];
      const text = this.extractCleanText(last);
      // Perplexity often has "Sources" or "Related" sections at the bottom, we might need to be careful
      // But usually 'prose' contains the main answer.
      if (text) return text;
    }

    // Generic assistant fallback across regular + shadow DOM.
    const generic = this.getGenericAssistantResponseNodes(true);
    for (let i = generic.length - 1; i >= 0; i--) {
      const text = this.extractCleanText(generic[i]);
      if (!text) continue;
      // extractCleanText() collapses whitespace but lastSentText keeps the
      // header newline, so a raw compare never matched and the message we just
      // injected could be returned as though it were the assistant's reply.
      if (
        this.lastSentText &&
        this.normalizeForComparison(text) === this.normalizeForComparison(this.lastSentText)
      ) {
        continue;
      }
      return text;
    }

    return null;
  }

  /**
   * Check if AI is currently streaming a response
   */
  isStreaming(): boolean {
    if (this._sendingGuard) return true; // Force streaming state if we recently sent a message
    return this.isPageStreaming();
  }

  private hasVisibleStopButton(adapter: SiteAdapterConfig): boolean {
    const selectors = Array.from(
      new Set([...adapter.stopButtonSelectors, ...DEFAULT_SITE_ADAPTER.stopButtonSelectors])
    );
    for (const selector of selectors) {
      const matches = this.queryAllIncludingShadow(selector);
      for (const el of matches) {
        if (this.isExtensionUiElement(el)) continue;
        if (this.isVisible(el)) return true;
      }
    }
    return false;
  }

  private isPageStreaming(hostnameOverride?: string): boolean {
    const adapter = this.getActiveAdapter(hostnameOverride);
    if (this.hasVisibleStopButton(adapter)) return true;

    // Qwen (strictStreamingIndicators) can keep generic "loading/thinking"
    // classes mounted even after completion; stop buttons are authoritative there.
    if (adapter.strictStreamingIndicators) return false;

    const streamingSelectors = Array.from(
      new Set([...adapter.streamingSelectors, ...DEFAULT_SITE_ADAPTER.streamingSelectors])
    );

    for (const selector of streamingSelectors) {
      const matches = this.queryAllIncludingShadow(selector);
      for (const el of matches) {
        if (this.isExtensionUiElement(el)) continue;
        if (this.isVisible(el)) return true;
      }
    }
    return false;
  }

  getLastSendResult(): ChatSendResult {
    return { ...this.lastSendResult };
  }

  private setLastSendResult(result: ChatSendResult): boolean {
    this.lastSendResult = result;
    return result.success;
  }

  private getInputText(input: HTMLElement): string {
    if (input.isContentEditable || input.getAttribute('contenteditable') === 'true') {
      return (input.textContent || '').trim();
    }
    const value = (input as HTMLInputElement | HTMLTextAreaElement).value;
    return typeof value === 'string' ? value.trim() : (input.textContent || '').trim();
  }

  /**
   * Strip whitespace entirely for comparison purposes.
   *
   * Injected messages carry a `[Sender: ...][Channel: ...]\n` header, and rich
   * editors do not round-trip that newline: ProseMirror (claude.ai, kimi,
   * cursor) splits it into sibling block nodes whose textContent concatenates
   * with NO separator, while Quill (gemini) can substitute a space or a
   * non-breaking space. Collapsing runs to a single space is not enough —
   * "A\nB" becomes "A B" but the DOM reads "AB" — so whitespace is dropped on
   * both sides. Comparing raw strings reported "chat input did not accept
   * injected text" for text that was sitting in the composer, and aborted the
   * send.
   */
  private normalizeForComparison(text: string): string {
    return String(text || '').replace(/\s+/g, '');
  }

  private inputContainsText(input: HTMLElement, text: string): boolean {
    const expected = this.normalizeForComparison(text);
    if (!expected) return false;
    return this.normalizeForComparison(this.getInputText(input)).includes(expected);
  }

  private dispatchInputEvents(input: HTMLElement, text: string): void {
    const inputInit = {
      bubbles: true,
      cancelable: true,
      composed: true,
      inputType: 'insertText',
      data: text,
    } as InputEventInit;

    try {
      input.dispatchEvent(new InputEvent('beforeinput', inputInit));
    } catch {
      input.dispatchEvent(
        new Event('beforeinput', { bubbles: true, cancelable: true, composed: true })
      );
    }

    try {
      input.dispatchEvent(new InputEvent('input', inputInit));
    } catch {
      input.dispatchEvent(new Event('input', { bubbles: true, composed: true }));
    }

    input.dispatchEvent(new Event('change', { bubbles: true, composed: true }));
  }

  private setNativeTextValue(input: HTMLElement, text: string): void {
    const previousValue = (input as HTMLInputElement | HTMLTextAreaElement).value ?? '';
    const prototype = Object.getPrototypeOf(input);
    const ownValueSetter = Object.getOwnPropertyDescriptor(input, 'value')?.set;
    const prototypeValueSetter = Object.getOwnPropertyDescriptor(prototype, 'value')?.set;

    if (prototypeValueSetter && ownValueSetter !== prototypeValueSetter) {
      prototypeValueSetter.call(input, text);
    } else if (ownValueSetter) {
      ownValueSetter.call(input, text);
    } else {
      (input as HTMLInputElement | HTMLTextAreaElement).value = text;
    }

    // React 16+ tracks input values via an internal `_valueTracker`; reset it so
    // synthetic `input` events reliably trigger controlled onChange handlers.
    const tracker = (
      input as HTMLInputElement & { _valueTracker?: { setValue?: (value: string) => void } }
    )._valueTracker;
    if (tracker && typeof tracker.setValue === 'function') {
      tracker.setValue(previousValue === text ? '' : previousValue);
    }

    this.dispatchInputEvents(input, text);
  }

  private isProseMirrorEditor(input: HTMLElement, adapter: SiteAdapterConfig): boolean {
    return (
      adapter.editorKind === 'prosemirror' ||
      input.classList.contains('ProseMirror') ||
      input.id === 'prompt-textarea'
    );
  }

  private isQuillEditor(input: HTMLElement, adapter: SiteAdapterConfig): boolean {
    return (
      adapter.editorKind === 'quill' ||
      input.classList.contains('ql-editor') ||
      Boolean(input.closest('rich-textarea'))
    );
  }

  private populateRichParagraphs(input: HTMLElement, text: string): void {
    const lines = String(text ?? '').split(/\r?\n/);
    input.textContent = '';
    for (const line of lines) {
      const p = document.createElement('p');
      if (line.length > 0) {
        p.textContent = line;
      } else {
        p.appendChild(document.createElement('br'));
      }
      input.appendChild(p);
    }
  }

  private setContentEditableText(
    input: HTMLElement,
    text: string,
    options?: { skipFocus?: boolean; adapter?: SiteAdapterConfig }
  ): void {
    const adapter = options?.adapter || this.getActiveAdapter();
    const isRichBlockEditor =
      this.isProseMirrorEditor(input, adapter) || this.isQuillEditor(input, adapter);

    if (!options?.skipFocus) {
      input.focus();
    }

    // execCommand requires focus; when preserving focus on our own panel or when
    // targeting ProseMirror/Quill directly, build structured <p> blocks instead of
    // blowing away block semantics with flat text.
    if (options?.skipFocus && document.activeElement !== input) {
      if (isRichBlockEditor) {
        this.populateRichParagraphs(input, text);
      } else {
        input.textContent = text;
      }
      this.dispatchInputEvents(input, text);
      return;
    }

    try {
      const selection = window.getSelection();
      const range = document.createRange();
      range.selectNodeContents(input);
      selection?.removeAllRanges();
      selection?.addRange(range);
      document.execCommand('delete', false);
      const inserted = document.execCommand('insertText', false, text);
      if (inserted && this.inputContainsText(input, text)) {
        this.dispatchInputEvents(input, text);
        return;
      }
    } catch {
      // Fall through to direct DOM update below.
    }

    if (isRichBlockEditor) {
      this.populateRichParagraphs(input, text);
    } else {
      input.textContent = text;
    }
    this.dispatchInputEvents(input, text);
  }

  private isSendButtonDisabled(button: HTMLElement): boolean {
    if (button.hasAttribute('disabled')) return true;
    if ((button as HTMLButtonElement).disabled === true) return true;
    return button.getAttribute('aria-disabled') === 'true';
  }

  private isInputCleared(input: HTMLElement): boolean {
    if (input.isContentEditable || input.getAttribute('contenteditable') === 'true') {
      return !input.textContent || input.textContent.trim().length === 0;
    }
    return (
      !(input as HTMLTextAreaElement).value ||
      (input as HTMLTextAreaElement).value.trim().length === 0
    );
  }

  private async waitForSubmissionConfirmation(
    input: HTMLElement,
    timeoutMs: number,
    hostnameOverride?: string
  ): Promise<{ confirmed: boolean; wasCleared: boolean; isNowStreaming: boolean }> {
    const deadline = Date.now() + timeoutMs;
    while (Date.now() <= deadline) {
      const wasCleared = this.isInputCleared(input);
      const isNowStreaming = this.isPageStreaming(hostnameOverride);
      if (wasCleared || isNowStreaming) {
        return { confirmed: true, wasCleared, isNowStreaming };
      }
      await this.delay(50);
    }
    const wasCleared = this.isInputCleared(input);
    const isNowStreaming = this.isPageStreaming(hostnameOverride);
    return { confirmed: wasCleared || isNowStreaming, wasCleared, isNowStreaming };
  }

  private async verifyInjectedText(input: HTMLElement, text: string): Promise<boolean> {
    for (let attempt = 0; attempt < 5; attempt++) {
      if (this.inputContainsText(input, text)) return true;
      await this.delay(100);
    }
    return false;
  }

  /**
   * Send a message to the AI - Enhanced with button re-fetch and robust clicking
   */
  async sendMessage(text: string, options?: ChatSendOptions): Promise<boolean> {
    const previousFocus =
      document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const previousSelection =
      previousFocus && this.isTextControl(previousFocus)
        ? {
            start: previousFocus.selectionStart ?? 0,
            end: previousFocus.selectionEnd ?? 0,
            value: previousFocus.value,
          }
        : null;
    const preserveUserFocus =
      options?.preserveUserFocus === true ||
      this.isExtensionUiElement(previousFocus) ||
      isControlPlaneRelayMessage({ content: text });

    const restoreUserFocus = () => {
      if (!preserveUserFocus || !previousFocus || !previousFocus.isConnected) return;
      const stolen = document.activeElement !== previousFocus;
      if (stolen) {
        previousFocus.focus({ preventScroll: true });
      }
      // Never yank the caret while the user is still typing in the injectable composer.
      if (!stolen || !this.isTextControl(previousFocus) || !previousSelection) return;
      if (previousFocus.value !== previousSelection.value) return;
      try {
        previousFocus.setSelectionRange(previousSelection.start, previousSelection.end);
      } catch {
        // Some inputs (number/email) do not support setSelectionRange.
      }
    };

    this.lastSendResult = {
      success: false,
      injected: false,
      submitted: false,
      error: 'Send in progress',
    };
    this.lastSentText = text.trim();
    const adapter = this.getActiveAdapter(options?.hostnameOverride);
    let initialElements = this.findElements(options?.hostnameOverride);

    if (!initialElements.input) {
      const maxWaitMs = 4000;
      const intervalMs = 250;
      const start = Date.now();
      while (!initialElements.input && Date.now() - start < maxWaitMs) {
        await this.delay(intervalMs);
        initialElements = this.findElements(options?.hostnameOverride);
      }
    }

    if (!initialElements.input) {
      console.warn('[SimpleChatBridge] Chat elements not ready');
      if (initialElements.sendButton) {
        this.callbacks.onError?.('Chat elements not found');
      }
      return this.setLastSendResult({
        success: false,
        injected: false,
        submitted: false,
        error: 'Chat input not found',
      });
    }

    // Activate Sending Guard (reduced from 10s to 3s for faster federation)
    // This prevents queue processing during the gap between click and AI streaming start
    if (!options?.injectOnly) {
      this._sendingGuard = true;
      setTimeout(() => {
        this._sendingGuard = false;
      }, 3000); // 3s protection window - balanced for federation speed vs streaming protection
    }

    const input = initialElements.input;

    try {
      if (!preserveUserFocus) {
        input.focus();
        await this.delay(100);
      }
      restoreUserFocus();

      const isContentEditable =
        input.isContentEditable || input.getAttribute('contenteditable') === 'true';

      // Input simulation
      if (isContentEditable) {
        this.setContentEditableText(input, text, { skipFocus: preserveUserFocus, adapter });
      } else {
        this.setNativeTextValue(input, text);
      }
      restoreUserFocus();

      if (!(await this.verifyInjectedText(input, text))) {
        console.warn('[SimpleChatBridge] Text injection verification failed; retrying once');
        if (isContentEditable) {
          this.setContentEditableText(input, text, { skipFocus: preserveUserFocus, adapter });
        } else {
          this.setNativeTextValue(input, text);
        }
        restoreUserFocus();
      }

      if (!(await this.verifyInjectedText(input, text))) {
        const observed = this.getInputText(input).slice(0, 120);
        const error = `Chat input did not accept injected text; observed="${observed}"`;
        console.error('[SimpleChatBridge]', error);
        this.callbacks.onError?.(error);
        return this.setLastSendResult({
          success: false,
          injected: false,
          submitted: false,
          error,
        });
      }

      // Draft-only mode (used before unattended auto-send opt-in or on user denial):
      // leave verified text in the composer without triggering Enter or Send.
      if (options?.injectOnly) {
        this._sendingGuard = false;
        return this.setLastSendResult({
          success: true,
          injected: true,
          submitted: false,
          method: 'inject-only',
        });
      }

      // Wait for UI to react to the text input
      await this.delay(200);

      // Composer DOM may have changed after injection; drop stale cache.
      this.cachedElements = null;
      this.cacheValidUntil = 0;

      // RE-FIND the send button AFTER text input - it may have become enabled
      // Gemini and other chat UIs often disable the send button until there's text
      const updatedElements = this.findElements(options?.hostnameOverride);
      let sendButton = updatedElements.sendButton;

      if (!sendButton) {
        console.warn('[SimpleChatBridge] Send button not found after text input, retrying...');
        await this.delay(200);
        sendButton = this.findElements(options?.hostnameOverride).sendButton;
      }

      if (sendButton) {
        // Wait for button to be enabled (check both `disabled` and `aria-disabled`)
        let attempts = 0;
        while (this.isSendButtonDisabled(sendButton) && attempts < 10) {
          await this.delay(100);
          sendButton = this.findElements(options?.hostnameOverride).sendButton;
          if (!sendButton) break;
          attempts++;
        }
      } else {
        console.warn('[SimpleChatBridge] Send button not found; attempting Enter-only submission');
      }

      // Count responses before sending
      const responsesBefore = this.countModelResponses();
      console.log('[SimpleChatBridge] Responses before send:', responsesBefore);

      // Try send methods ONE AT A TIME, checking for confirmation after each
      console.log('[SimpleChatBridge] Sending message...');

      const attemptEnter = async (): Promise<boolean> => {
        const enterKeyInit = {
          key: 'Enter',
          code: 'Enter',
          keyCode: 13,
          which: 13,
          bubbles: true,
          cancelable: true,
          composed: true,
        };

        input.dispatchEvent(new KeyboardEvent('keydown', enterKeyInit));
        await this.delay(50);
        input.dispatchEvent(new KeyboardEvent('keypress', enterKeyInit));
        await this.delay(50);
        input.dispatchEvent(new KeyboardEvent('keyup', enterKeyInit));
        restoreUserFocus();
        console.log('[SimpleChatBridge] Dispatched Enter key sequence on input');

        if (!isContentEditable) {
          const form = input.closest('form');
          if (form) {
            form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
            console.log('[SimpleChatBridge] Dispatched form submit fallback');
          }
        }

        const check = await this.waitForSubmissionConfirmation(
          input,
          750,
          options?.hostnameOverride
        );
        if (check.confirmed) {
          console.log('[SimpleChatBridge] Message sent via Enter key', {
            wasCleared: check.wasCleared,
            isNowStreaming: check.isNowStreaming,
          });
          this.startWatchingForResponse(responsesBefore, options?.hostnameOverride);
          this.setLastSendResult({
            success: true,
            injected: true,
            submitted: true,
            method: 'enter',
          });
          return true;
        }
        return false;
      };

      const attemptButtonClick = async (): Promise<boolean> => {
        if (!sendButton) return false;
        if (!preserveUserFocus) {
          sendButton.focus();
          await this.delay(80);
        }
        sendButton.click();
        restoreUserFocus();
        console.log('[SimpleChatBridge] Clicked send button directly');

        const check = await this.waitForSubmissionConfirmation(
          input,
          750,
          options?.hostnameOverride
        );
        if (check.confirmed) {
          console.log('[SimpleChatBridge] Message sent via button click');
          this.startWatchingForResponse(responsesBefore, options?.hostnameOverride);
          this.setLastSendResult({
            success: true,
            injected: true,
            submitted: true,
            method: 'button-click',
          });
          return true;
        }
        return false;
      };

      const attemptSyntheticPointerClick = async (): Promise<boolean> => {
        if (!sendButton) return false;
        const mouseEventInit = {
          bubbles: true,
          cancelable: true,
          view: window,
          buttons: 1,
        };
        if (typeof PointerEvent !== 'undefined') {
          sendButton.dispatchEvent(new PointerEvent('pointerdown', mouseEventInit));
        }
        sendButton.dispatchEvent(new MouseEvent('mousedown', mouseEventInit));
        await this.delay(50);
        if (typeof PointerEvent !== 'undefined') {
          sendButton.dispatchEvent(new PointerEvent('pointerup', mouseEventInit));
        }
        sendButton.dispatchEvent(new MouseEvent('mouseup', mouseEventInit));
        sendButton.dispatchEvent(new MouseEvent('click', mouseEventInit));

        console.log('[SimpleChatBridge] Dispatched MouseEvent click sequence on button');
        const check = await this.waitForSubmissionConfirmation(
          input,
          500,
          options?.hostnameOverride
        );
        if (check.confirmed) {
          console.log('[SimpleChatBridge] Message sent via MouseEvent');
          this.startWatchingForResponse(responsesBefore, options?.hostnameOverride);
          this.setLastSendResult({
            success: true,
            injected: true,
            submitted: true,
            method: 'mouse-event',
          });
          return true;
        }
        return false;
      };

      if (adapter.submitStrategy === 'click-then-enter') {
        if (await attemptButtonClick()) return true;
        if (await attemptEnter()) return true;
        if (await attemptSyntheticPointerClick()) return true;
      } else {
        if (await attemptEnter()) return true;
        if (await attemptButtonClick()) return true;
        if (await attemptSyntheticPointerClick()) return true;
      }

      console.warn('[SimpleChatBridge] Submission not confirmed after Enter/button fallbacks');
      return this.setLastSendResult({
        success: false,
        injected: true,
        submitted: false,
        method: 'unconfirmed-submit',
        error: 'Injected text was verified, but submit was not confirmed',
      });
    } catch (error) {
      console.error('[SimpleChatBridge] Error sending message:', error);
      this.callbacks.onError?.(`Send failed: ${error}`);
      return this.setLastSendResult({
        success: false,
        injected: false,
        submitted: false,
        error: `Send failed: ${error}`,
      });
    } finally {
      restoreUserFocus();
      if (preserveUserFocus) {
        setTimeout(restoreUserFocus, 0);
        setTimeout(restoreUserFocus, 50);
      }
    }
  }

  /**
   * Inject message (alias for sendMessage)
   */
  async injectMessage(text: string, options?: ChatSendOptions): Promise<boolean> {
    return this.sendMessage(text, options);
  }

  private resolveChatContainer(adapter: SiteAdapterConfig): HTMLElement | null {
    const selectors = Array.from(
      new Set([...adapter.chatContainerSelectors, ...DEFAULT_SITE_ADAPTER.chatContainerSelectors])
    );
    for (const selector of selectors) {
      for (const el of this.queryAllIncludingShadow(selector)) {
        if (this.isExtensionUiElement(el)) continue;
        if (this.isVisible(el)) return el;
      }
    }
    return document.body || document.documentElement;
  }

  private getLatestAssistantNode(adapter: SiteAdapterConfig): HTMLElement | null {
    const selectors = Array.from(
      new Set([...adapter.assistantMsgSelectors, ...DEFAULT_SITE_ADAPTER.assistantMsgSelectors])
    );
    for (const selector of selectors) {
      const matches = this.queryAllIncludingShadow(selector).filter(
        (el) =>
          !this.isExtensionUiElement(el) &&
          !this.isLikelyUserMessageNode(el) &&
          !this.isLikelyNonConversationNode(el)
      );
      if (matches.length > 0) {
        return matches[matches.length - 1];
      }
    }
    const generic = this.getGenericAssistantResponseNodes(true);
    return generic.length > 0 ? generic[generic.length - 1] : null;
  }

  private hasDoneActionToolbar(
    latestNode: HTMLElement | null,
    adapter: SiteAdapterConfig
  ): boolean {
    if (!latestNode) return false;
    const selectors = Array.from(
      new Set([...adapter.doneActionSelectors, ...DEFAULT_SITE_ADAPTER.doneActionSelectors])
    );
    const parent = latestNode.parentElement;
    for (const selector of selectors) {
      try {
        const inside = latestNode.querySelector(selector);
        if (inside && !this.isExtensionUiElement(inside)) return true;
        if (parent) {
          const sibling = parent.querySelector(selector);
          if (sibling && !this.isExtensionUiElement(sibling)) return true;
        }
      } catch {
        // Ignore invalid selector in older DOM engines
      }
    }
    return false;
  }

  /**
   * Start watching for AI response using a two-signal MutationObserver state machine:
   *  1. Primary semantic signal: Stop/streaming indicator mounts then unmounts + post-response toolbar appears.
   *  2. Fallback signal: Trailing debounced DOM silence after assistant content mutates.
   */
  startWatchingForResponse(responsesBefore: number, hostnameOverride?: string): void {
    this.stopWatching();
    this.isWaitingForResponse = true;

    const adapter = this.getActiveAdapter(hostnameOverride);
    const startAt = Date.now();
    const initialContent = this.getLatestResponse() || '';

    let hasStartedStreaming = false;
    let sawStopButton = false;
    let lastContentSignature = '';
    let lastChangeAt = Date.now();
    let settled = false;
    let scheduledFastFlush = false;

    const clearSilenceTimer = () => {
      if (this.silenceTimer !== null) {
        clearTimeout(this.silenceTimer);
        this.silenceTimer = null;
      }
      scheduledFastFlush = false;
    };

    const finalize = () => {
      if (settled || !this.isWaitingForResponse) return;
      settled = true;

      let content = this.getLatestResponse();
      if (!content && this.isQwenHost()) {
        content = this.getLatestQwenResponse(true);
      }
      const hasMedia = this.checkForMediaContent();

      this.stopWatching();

      const finalContent = content || (hasMedia ? '[AI generated media content]' : null);
      if (finalContent && finalContent !== this.lastResponseText) {
        this.lastResponseText = finalContent;
        console.log('[SimpleChatBridge] Response complete!', finalContent.substring(0, 100));
        this.callbacks.onResponse?.(finalContent);
      }
    };

    const scheduleFinalize = (delayMs: number, fastFlush: boolean) => {
      if (settled) return;
      if (this.silenceTimer !== null) {
        // Already armed for fast flush or waiting on the same signature: don't push out.
        if (scheduledFastFlush || !fastFlush) return;
        clearTimeout(this.silenceTimer);
      }
      scheduledFastFlush = fastFlush;
      this.silenceTimer = window.setTimeout(finalize, delayMs);
    };

    const evaluateState = () => {
      if (settled || !this.isWaitingForResponse) return;

      const currentResponseCount = this.countModelResponses();
      let content = this.getLatestResponse();
      if (!content && this.isQwenHost()) {
        content = this.getLatestQwenResponse(true);
      }
      const hasMedia = this.checkForMediaContent();
      const streaming = this.isPageStreaming(hostnameOverride);

      const hasNewResponse = currentResponseCount > responsesBefore;
      const hasUpdatedLatest = Boolean(content && content !== initialContent);

      if (hasNewResponse || hasUpdatedLatest || streaming) {
        hasStartedStreaming = true;
      }

      const currentSignature = content || hasMedia ? `${content || ''}-${hasMedia}` : '';
      const contentMutated = Boolean(currentSignature) && currentSignature !== lastContentSignature;

      if (contentMutated) {
        lastContentSignature = currentSignature;
        lastChangeAt = Date.now();
        clearSilenceTimer();
      }

      if (streaming) {
        sawStopButton = true;
        const streamStalled =
          hasStartedStreaming && Boolean(currentSignature) && Date.now() - lastChangeAt > 12000;
        if (!streamStalled) {
          clearSilenceTimer();
          return;
        }
      }

      if (!hasStartedStreaming || !currentSignature) {
        return;
      }

      const latestNode = this.getLatestAssistantNode(adapter);
      const hasActionToolbar = this.hasDoneActionToolbar(latestNode, adapter);

      if (sawStopButton && hasActionToolbar && !streaming) {
        // Brief flush allows syntax-highlighted code blocks to swap in after streaming ends.
        scheduleFinalize(150, true);
        return;
      }

      scheduleFinalize(adapter.silenceMs, false);
    };

    const chatContainer = this.resolveChatContainer(adapter);
    if (chatContainer && typeof MutationObserver !== 'undefined') {
      this.responseObserver = new MutationObserver(() => {
        evaluateState();
      });
      this.responseObserver.observe(chatContainer, {
        childList: true,
        subtree: true,
        characterData: true,
        attributes: true,
        attributeFilter: ['data-is-streaming', 'data-streaming', 'class'],
      });
    }

    if (document.body && typeof MutationObserver !== 'undefined') {
      this.stopObserver = new MutationObserver(() => {
        evaluateState();
      });
      this.stopObserver.observe(document.body, {
        childList: true,
        subtree: true,
        attributes: true,
        attributeFilter: [
          'disabled',
          'aria-disabled',
          'data-is-streaming',
          'data-streaming',
          'class',
        ],
      });
    }

    // Evaluate once immediately in case the host rendered synchronously.
    evaluateState();

    // Watchdog enforces hard/inactivity timeouts and rescues stalled streaming indicators.
    this.responseTimeoutTimer = window.setInterval(() => {
      if (!this.isWaitingForResponse || settled) return;

      const elapsedMs = Date.now() - startAt;
      const inactiveMs = Date.now() - lastChangeAt;

      if (elapsedMs < adapter.maxWaitMs && inactiveMs < adapter.inactivityTimeoutMs) {
        evaluateState();
        return;
      }

      const timeoutReason =
        elapsedMs >= adapter.maxWaitMs
          ? `hard timeout after ${Math.round(elapsedMs / 1000)}s`
          : `inactivity timeout after ${Math.round(inactiveMs / 1000)}s`;
      console.warn(`[SimpleChatBridge] Response timeout (${timeoutReason})`);
      settled = true;
      this.stopWatching();

      const finalContent = this.getLatestResponse() || this.getLatestQwenResponse(true);
      if (finalContent && finalContent !== this.lastResponseText) {
        console.log(
          '[SimpleChatBridge] Captured response on timeout:',
          finalContent.substring(0, 100)
        );
        this.lastResponseText = finalContent;
        this.callbacks.onResponse?.(finalContent);
      } else {
        this.callbacks.onError?.('Response timeout');
      }
    }, 1000);
  }

  /**
   * Check if the latest response contains media (images, videos)
   */
  private checkForMediaContent(): boolean {
    const modelResponses = this.queryAllIncludingShadow('model-response');
    let lastResponse: Element | null = modelResponses.length
      ? modelResponses[modelResponses.length - 1]
      : null;

    if (!lastResponse) {
      const assistantNodes = this.getGenericAssistantResponseNodes(true);
      if (assistantNodes.length > 0) {
        lastResponse = assistantNodes[assistantNodes.length - 1];
      }
    }

    if (!lastResponse) return false;

    // Check for various media elements
    const hasImage = lastResponse.querySelector('img') !== null;
    const hasVideo = lastResponse.querySelector('video') !== null;
    const hasCanvas = lastResponse.querySelector('canvas') !== null;
    const hasIframe = lastResponse.querySelector('iframe') !== null;

    // Check for Gemini-specific image generation indicators
    const hasGeneratedImage =
      lastResponse.querySelector('[data-generated-image]') !== null ||
      lastResponse.querySelector('.generated-image') !== null ||
      lastResponse.querySelector('[class*="image-output"]') !== null;

    return hasImage || hasVideo || hasCanvas || hasIframe || hasGeneratedImage;
  }

  /**
   * Stop watching for response
   */
  stopWatching(): void {
    this.isWaitingForResponse = false;
    if (this.silenceTimer !== null) {
      clearTimeout(this.silenceTimer);
      this.silenceTimer = null;
    }
    if (this.responseObserver) {
      this.responseObserver.disconnect();
      this.responseObserver = null;
    }
    if (this.stopObserver) {
      this.stopObserver.disconnect();
      this.stopObserver = null;
    }
    if (this.responseCheckInterval) {
      clearInterval(this.responseCheckInterval);
      this.responseCheckInterval = null;
    }
    if (this.responseTimeoutTimer) {
      clearInterval(this.responseTimeoutTimer);
      this.responseTimeoutTimer = null;
    }
  }

  /**
   * Get last response
   */
  getLastResponse(): string | null {
    return this.getLatestResponse();
  }

  /**
   * Destroy/cleanup
   */
  destroy(): void {
    this.stopWatching();
    this.cachedElements = null;
    this.cacheValidUntil = 0;
    this.lastSentText = '';
    this.lastSendResult = {
      success: false,
      injected: false,
      submitted: false,
      error: 'No send attempted yet',
    };
  }

  /**
   * Delay helper
   */
  private delay(ms: number): Promise<void> {
    return new Promise((resolve) => setTimeout(resolve, ms));
  }

  private extractCleanText(node: Element | null): string | null {
    if (!node) return null;
    const clone = node.cloneNode(true) as HTMLElement;
    const adapter = this.getActiveAdapter();
    const extraNoise = adapter.noiseSelectors?.length
      ? `, ${adapter.noiseSelectors.join(', ')}`
      : '';
    clone
      .querySelectorAll(
        `button, [role="button"], [role="toolbar"], .sr-only, .chip, [class*="action"], .chat-compose, textarea, input${extraNoise}`
      )
      .forEach((el) => el.remove());
    const text = (clone.textContent || '').replace(/\s+/g, ' ').trim();
    if (!text) return null;
    if (text.length < 8) return null;
    return text;
  }

  private getQwenResponseNodes(relaxed: boolean): HTMLElement[] {
    const strictSelectors = [
      '[data-message-author-role="assistant"]',
      '[data-role="assistant"]',
      '[data-author-role="assistant"]',
      '[data-testid*="assistant" i]',
      '[class*="assistant-message" i]',
      '[class*="assistant" i]',
      '[class*="bot" i]',
    ];

    const relaxedSelectors = [
      '[data-testid*="message" i]',
      '[data-testid*="chat-message" i]',
      '[class*="message-content" i]',
      '[class*="markdown" i]',
      '[class*="chat-message" i]',
      '[role="article"]',
      'article',
      'main p',
    ];

    const selectors = relaxed ? [...strictSelectors, ...relaxedSelectors] : strictSelectors;
    const candidates: HTMLElement[] = [];
    const seen = new Set<HTMLElement>();
    for (const selector of selectors) {
      for (const node of this.queryAllIncludingShadow(selector)) {
        if (seen.has(node)) continue;
        seen.add(node);
        candidates.push(node);
      }
    }

    const filtered: HTMLElement[] = [];
    for (const node of candidates) {
      if (this.isExtensionUiElement(node)) continue;
      if (!this.isVisible(node)) continue;
      if (this.isLikelyUserMessageNode(node)) continue;
      if (this.isLikelyNonConversationNode(node)) continue;

      const text = this.extractCleanText(node);
      if (!text) continue;
      filtered.push(node);
    }

    // Deduplicate identical text blocks, keeping the last DOM occurrence.
    const bySignature = new Map<string, HTMLElement>();
    for (const node of filtered) {
      const text = this.extractCleanText(node) || '';
      const signature = `${text.slice(0, 240)}|${text.length}`;
      bySignature.set(signature, node);
    }

    return Array.from(bySignature.values());
  }

  private getGenericAssistantResponseNodes(relaxed: boolean): HTMLElement[] {
    const strictSelectors = [
      '[data-message-author-role="assistant"]',
      '[data-role="assistant"]',
      '[data-author-role="assistant"]',
      '[data-testid*="assistant" i]',
      '[class*="assistant-message" i]',
      '[class*="assistant-response" i]',
      '[class*="assistant" i]',
      '[class*="bot-message" i]',
      '[class*="bot-response" i]',
    ];

    const relaxedSelectors = [
      '[data-testid*="message" i]',
      '[data-testid*="chat-message" i]',
      '[class*="message-content" i]',
      '[class*="message-body" i]',
      '[class*="markdown" i]',
      '[role="article"]',
      'article',
      'main p',
    ];

    const selectors = relaxed ? [...strictSelectors, ...relaxedSelectors] : strictSelectors;
    const candidates: HTMLElement[] = [];
    const seen = new Set<HTMLElement>();

    for (const selector of selectors) {
      for (const node of this.queryAllIncludingShadow(selector)) {
        if (seen.has(node)) continue;
        seen.add(node);
        candidates.push(node);
      }
    }

    const filtered: HTMLElement[] = [];
    const bySignature = new Map<string, HTMLElement>();
    for (const node of candidates) {
      if (this.isExtensionUiElement(node)) continue;
      if (!this.isVisible(node)) continue;
      if (this.isLikelyUserMessageNode(node)) continue;
      if (this.isLikelyNonConversationNode(node)) continue;
      const text = this.extractCleanText(node);
      const hasMedia =
        node.querySelector(
          'img, video, canvas, iframe, [data-generated-image], .generated-image'
        ) !== null;
      if (!text && !hasMedia) continue;
      filtered.push(node);
      const signature = text ? `${text.slice(0, 240)}|${text.length}` : `media:${filtered.length}`;
      bySignature.set(signature, node);
    }

    return Array.from(bySignature.values());
  }

  private getLatestQwenResponse(relaxed: boolean): string | null {
    const nodes = this.getQwenResponseNodes(relaxed);
    for (let i = nodes.length - 1; i >= 0; i--) {
      const text = this.extractCleanText(nodes[i]);
      if (!text) continue;
      // extractCleanText() collapses whitespace but lastSentText keeps the
      // header newline, so a raw compare never matched and the message we just
      // injected could be returned as though it were the assistant's reply.
      if (
        this.lastSentText &&
        this.normalizeForComparison(text) === this.normalizeForComparison(this.lastSentText)
      ) {
        continue;
      }
      return text;
    }
    return null;
  }

  private isQwenHost(): boolean {
    const host = window.location.hostname.toLowerCase();
    return host === 'chat.qwen.ai' || host.endsWith('.qwen.ai');
  }

  private isLikelyUserMessageNode(node: HTMLElement): boolean {
    const role =
      node.getAttribute('data-message-author-role') ||
      node.getAttribute('data-role') ||
      node.getAttribute('data-author-role') ||
      '';
    if (role.toLowerCase() === 'user') return true;

    const cls = `${node.className || ''}`.toLowerCase();
    if (cls.includes('user') || cls.includes('human') || cls.includes('me-message')) return true;

    if (node.matches('textarea, input, [contenteditable="true"]')) return true;
    if (node.closest('form')) return true;

    return false;
  }

  private isLikelyNonConversationNode(node: HTMLElement): boolean {
    if (node.closest('header, nav, aside, footer, [role="navigation"], [role="complementary"]')) {
      return true;
    }

    if (node.matches('button, [role="button"], a, label')) {
      return true;
    }

    if (node.querySelector('textarea, input, [contenteditable="true"]')) {
      return true;
    }

    const aria = `${node.getAttribute('aria-label') || ''}`.toLowerCase();
    if (
      aria.includes('send') ||
      aria.includes('new chat') ||
      aria.includes('search') ||
      aria.includes('history')
    ) {
      return true;
    }

    return false;
  }
}

// Export singleton instance
export const simpleChatBridge = new SimpleChatBridge();
export default simpleChatBridge;
