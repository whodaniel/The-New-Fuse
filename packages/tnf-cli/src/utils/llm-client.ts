import * as fs from 'fs';
import { randomUUID } from 'node:crypto';
import * as path from 'path';
import { fileURLToPath } from 'url';
import { readPersistedDefaultModel } from '../services/ModelsService.js';
import { resolveBuiltinToolsAsOpenAI } from './llm-tools.js';

export interface LLMMessage {
  role: 'user' | 'assistant' | 'system';
  content: string;
}

export interface LLMOptions {
  temperature?: number;
  /** Reviewer calls require final content, never partial reasoning or a truncated completion. */
  requireFinalContent?: boolean;
  maxTokens?: number;
  timeoutMs?: number;
  /** OpenAI-style tool definitions to send with the request. */
  tools?: Array<Record<string, unknown>>;
  /**
   * Override tool_choice for this call. Defaults to "auto" when tools are
   * supplied and the active provider supports tool calling. Pass "none" to
   * explicitly disable tool calling for a single request.
   */
  toolChoice?: 'auto' | 'none' | 'required' | string;
  /**
   * Autonomy-first default: when the caller does NOT supply `tools`,
   * attach the canonical TNF built-in tool set (bash, read_file,
   * write_file, search_files, web_search, web_fetch, browser_interact,
   * list_skills, load_skill, memory_recall). Pass:
   *   • 'none'             → strip every built-in
   *   • 'all'              → attach every default-enabled tool
   *   • undefined          → default ('all')
   *   • string[] of names  → subset, intersected with the catalog
   *   • (anything truthy but no list)
   *
   * When `tools` is supplied alongside `builtinTools`, the explicit
   * `tools` array wins and no built-ins are added.
   */
  builtinTools?: 'none' | 'all' | string[] | undefined;
  /**
   * Override streaming behavior for this call. Default behavior is set
   * by `TNF_LLM_STREAM` ('always' / 'never' / 'auto'). A per-call value
   * here is honoured with the highest precedence.
   */
  stream?: boolean;
  /**
   * Operator-initiated cancel (e.g. Esc / Ctrl-C in `tnf tui`). Aborts the
   * in-flight HTTP request immediately, skips every retry and — critically —
   * skips the ENTIRE provider fallback chain: an operator interrupt must not
   * silently resurrect the turn on a different provider.
   */
  signal?: AbortSignal;
  /** Completed-turn identity; critic calls themselves use the pinned reviewer API. */
  criticContext?: { agentId?: string; sessionId?: string; turnId?: string; repoRoot?: string };
}

/**
 * Provider descriptor — mirrors the entries in data/model-providers.json
 * and ~/.tnf/model-providers.json
 */
export interface ProviderDescriptor {
  id: string;
  name: string;
  model: string;
  priority: number;
  endpoint: string;
  envKey?: string;
  apiKeyRequired?: boolean;
  reliabilityTarget?: number;
  maxLatencyMs?: number;
  costPerMtokens?: number;
  note?: string;
  provider?: string; // logical provider name for special routing
  reasoningEffort?: string; // NeuralWatt GLM-5.2: low | medium | high
  /**
   * Whether this provider supports OpenAI-style tool calls / tool_choice:"auto".
   * Hosted NVIDIA, Groq, OpenRouter, DeepSeek etc. do. A local vLLM server only
   * does if it was launched with --enable-auto-tool-choice --tool-call-parser=…
   * When undefined we infer from the endpoint URL (true for hosted, false for
   * loopback unless TNF_LLM_SUPPORTS_TOOL_CHOICE is explicitly set).
   */
  supportsToolChoice?: boolean;
}

function parsePositiveIntegerEnv(name: string): number | null {
  const raw = process.env[name];
  if (!raw) return null;
  const parsed = Number.parseInt(raw, 10);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : null;
}

/**
 * Autonomy-first default: 10 minutes per call instead of the previous
 * 3 minutes. Long-running agents — especially sub-agent chains,
 * terraform-level inference, and exhaustive fallback walks — routinely
 * exceed the older cap. Override with TNF_LLM_TIMEOUT_MS or
 * TNF_PROVIDER_TIMEOUT_MS.
 */
function defaultProviderTimeoutMs(): number {
  return (
    parsePositiveIntegerEnv('TNF_LLM_TIMEOUT_MS') ??
    parsePositiveIntegerEnv('TNF_PROVIDER_TIMEOUT_MS') ??
    600_000
  );
}

/**
 * Maximum retry attempts on transient provider errors (429/5xx).
 * Default 3 → primary + 2 retries before falling back. Override with
 * TNF_LLM_RETRY_MAX. Set to 0 to disable retry.
 */
function retryMax(): number {
  const raw = parsePositiveIntegerEnv('TNF_LLM_RETRY_MAX');
  return raw === null ? 3 : raw;
}

/**
 * Base backoff in ms for exponential retry. Doubles each attempt and
 * honours Retry-After when the provider sends one. Override with
 * TNF_LLM_RETRY_BASE_MS.
 */
function retryBaseMs(): number {
  const raw = parsePositiveIntegerEnv('TNF_LLM_RETRY_BASE_MS');
  return raw === null ? 500 : raw;
}

/**
 * Decide whether a status code is worth retrying. 429 (rate limit) and
 * 5xx (server-side) are transient by definition; 401/403/400/404 are
 * not — they will fail again with the same request. 408 (request
 * timeout) is also retried.
 */
function isRetryableStatus(status: number): boolean {
  return status === 408 || status === 429 || (status >= 500 && status <= 599);
}

/**
 * Sleep helper backed by setTimeout — NOT AbortSignal-based because we
 * want to back off even if the parent AbortSignal hasn't fired yet.
 */
function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/**
 * Parse `Retry-After` header (seconds OR HTTP-date) into ms. Returns
 * null when the header is missing or unparseable — caller falls back
 * to exponential backoff in that case.
 */
function parseRetryAfter(value: string | null): number | null {
  if (!value) return null;
  const trimmed = value.trim();
  // Numeric seconds
  const asInt = Number.parseInt(trimmed, 10);
  if (Number.isFinite(asInt) && asInt >= 0 && /^\d+$/.test(trimmed)) {
    return asInt * 1000;
  }
  // HTTP-date
  const dateMs = Date.parse(trimmed);
  if (Number.isFinite(dateMs)) {
    return Math.max(0, dateMs - Date.now());
  }
  return null;
}

/**
 * Wrap `fetch(url, init)` with automatic retry on transient errors.
 * - Retries on 408/429/5xx with exponential backoff (base * 2^attempt).
 * - Honours Retry-After when provided.
 * - Respects the outer AbortSignal — does NOT swallow user cancels.
 * - Bubbles non-retryable status codes immediately.
 *
 * Returned Response is the LAST attempt's response (success or final
 * failure). The body is left unconsumed; callers parse it as usual.
 */
/**
 * User-initiated abort marker. fetch() rejects with a DOMException named
 * 'AbortError' when a signal fires; this mirrors that shape for aborts we
 * raise ourselves between tool iterations so callers can detect both with
 * `err?.name === 'AbortError'`.
 */
function userAbortError(): Error {
  return Object.assign(new Error('Interrupted by operator'), {
    name: 'AbortError',
    userAbort: true,
  });
}

/**
 * Combine the operator's AbortSignal with the per-call provider timeout.
 * Either one firing aborts the request. No-op when no operator signal is
 * supplied (plain timeout behavior, unchanged).
 */
function combineAbortSignals(signal: AbortSignal | undefined, timeoutMs: number): AbortSignal {
  if (!signal) return AbortSignal.timeout(timeoutMs);
  return AbortSignal.any([signal, AbortSignal.timeout(timeoutMs)]);
}

/** True when this rejection is an operator interrupt (never retry/fallback). */
export function isUserAbort(err: unknown): boolean {
  return (
    err instanceof Error &&
    ((err as any).userAbort === true ||
      err.name === 'AbortError' ||
      (err as any).code === 'ABORT_ERR')
  );
}

async function fetchWithRetry(url: string, init: RequestInit, context: string): Promise<Response> {
  const max = retryMax();
  const base = retryBaseMs();
  const outerSignal = init.signal;

  let lastResponse: Response | null = null;
  let lastError: unknown = null;

  for (let attempt = 0; attempt <= max; attempt++) {
    if (attempt > 0) {
      const hint = parseRetryAfter(lastResponse?.headers.get('retry-after') ?? null);
      const backoff = hint ?? Math.min(base * 2 ** (attempt - 1), 30_000);
      if (process.env.TNF_DEBUG_PROVIDERS === 'true') {
        console.warn(
          `[tnf] retry attempt ${attempt}/${max} for ${context} after ${backoff}ms ` +
            `(last status: ${lastResponse?.status ?? 'network-error'})`
        );
      }
      if (outerSignal) {
        await new Promise<void>((resolve, reject) => {
          if (outerSignal.aborted) {
            reject(outerSignal.reason);
            return;
          }
          const aborted = () => {
            clearTimeout(timer);
            reject(outerSignal.reason);
          };
          const timer = setTimeout(() => {
            outerSignal.removeEventListener('abort', aborted);
            resolve();
          }, backoff);
          outerSignal.addEventListener('abort', aborted, { once: true });
        });
      } else await sleep(backoff);
    }

    try {
      const response = await fetch(url, init);
      lastResponse = response;
      if (response.ok || !isRetryableStatus(response.status)) {
        return response; // Success, or non-retryable failure → caller decides
      }
      // Drain the body so the connection is reuseable; do not parse yet.
      try {
        await response.clone().text();
      } catch {
        // Swallow — body drain failure shouldn't abort retry
      }
    } catch (err: any) {
      // Network / DNS / abort errors. Honour the outer AbortSignal.
      if (outerSignal?.aborted) throw err;
      lastError = err;
    }

    // Loop continues if we have retries left AND the last status was retryable.
    if (attempt >= max) break;
  }

  if (lastResponse) return lastResponse;
  throw lastError instanceof Error
    ? lastError
    : new Error(`fetchWithRetry(${context}): exhausted ${max + 1} attempts`);
}

/**
 * Per-request connectedness timeout for health probes / fast endpoints.
 * Used when the caller demands a quick liveness check rather than a
 * full chat completion (e.g. provider fallback chain walk).
 */
function probeTimeoutMs(): number {
  return parsePositiveIntegerEnv('TNF_LLM_PROBE_TIMEOUT_MS') ?? 5_000;
}

/**
 * Resolved streaming policy.
 *  • 'always' → every chat call streams
 *  • 'never'  → suppress streaming entirely
 *  • 'auto'   → stream when the provider looks streaming-friendly
 *
 * 'auto' is the autonomy-first default — we trust the operator's
 * preference to fall back to whatever default the env / per-caller
 * override specifies.
 */
function resolveStreamPolicy(perCall?: boolean): 'always' | 'never' | 'auto' {
  if (typeof perCall === 'boolean') return perCall ? 'always' : 'never';
  const env = (process.env.TNF_LLM_STREAM || 'auto').trim().toLowerCase();
  if (env === 'always' || env === 'true' || env === '1' || env === 'on') return 'always';
  if (env === 'never' || env === 'false' || env === '0' || env === 'off') return 'never';
  return 'auto';
}

/**
 * vLLM (and other raw OpenAI-compatible servers started without
 * `--enable-auto-tool-choice --tool-call-parser=…`) reject requests that
 * include `tool_choice:"auto"`. Hosted providers (NVIDIA/Groq/OpenRouter/etc.)
 * always support it.
 *
 * Autonomy-first default: we OPTIMISTICALLY assume tool-calling works even
 * for loopback hosts. If the server actually rejects the first `auto` call,
 * the request layer (callOpenAICompatible) retries once without tools before
 * propagating the error. The user can still force the conservative behavior
 * with `TNF_LLM_SUPPORTS_TOOL_CHOICE=false`. An explicit `true` short-circuits
 * URL inspection entirely.
 */
function providerSupportsToolChoice(baseUrl: string): boolean {
  const explicit = (process.env.TNF_LLM_SUPPORTS_TOOL_CHOICE || '').trim().toLowerCase();
  if (explicit === 'true' || explicit === '1') return true;
  if (explicit === 'false' || explicit === '0') return false;
  // Optimistic default — assume the local server is configured correctly.
  // callOpenAICompatible handles the 400-with-instruction-message fallback.
  return true;
}

/**
 * Mutate `payload` in place to add `tools` / `tool_choice` only when the
 * active provider actually supports tool calling AND the caller supplied
 * tools. We never emit `tool_choice` without `tools`, since OpenAI-compatible
 * servers (most notably raw vLLM) reject `tool_choice:"auto"` outright.
 *
 * If the caller passed an explicit `toolChoice` of "none" we silently drop
 * the tools field too — the caller is asking for tool-free generation.
 *
 * The autonomy-first default is: when the caller does NOT supply a tools
 * array AND does not pass builtinTools:'none', we attach the canonical TNF
 * built-in tool set so the agent loop can do real work without bespoke
 * scaffolding at each call site.
 */
function applyToolPayload(
  payload: Record<string, unknown>,
  supportsToolChoice: boolean,
  options: LLMOptions,
  builtinToolsProvider?: (opts: LLMOptions) => Array<Record<string, unknown>>
): void {
  const explicitChoice = options.toolChoice;
  if (explicitChoice === 'none') {
    // Caller is opting out — strip anything tool-related.
    delete payload.tools;
    delete payload.tool_choice;
    return;
  }

  // Resolve the effective tools list: caller-supplied wins over builtins.
  const callerTools = options.tools;
  let effectiveTools: Array<Record<string, unknown>> | undefined;
  if (Array.isArray(callerTools) && callerTools.length > 0) {
    effectiveTools = callerTools;
  } else if (builtinToolsProvider && options.builtinTools !== 'none') {
    const builtins = builtinToolsProvider(options);
    if (builtins.length > 0) effectiveTools = builtins;
  }

  if (!effectiveTools || effectiveTools.length === 0) {
    // Caller didn't ask for tool calling this turn.
    delete payload.tools;
    delete payload.tool_choice;
    return;
  }

  if (!supportsToolChoice) {
    // Provider cannot honor tool_choice. We *could* fall back to injecting the
    // tool descriptions into the system prompt, but that belongs to a higher
    // layer (prompt-rewriting middleware). For now, drop silently and log.
    if (process.env.TNF_DEBUG_PROVIDERS === 'true') {
      console.warn(
        '[tnf] tools supplied but provider does not support tool_choice — dropping. ' +
          'If this is a raw vLLM server, restart it with ' +
          '"--enable-auto-tool-choice --tool-call-parser=<parser>".'
      );
    }
    delete payload.tools;
    delete payload.tool_choice;
    return;
  }

  payload.tools = effectiveTools;
  payload.tool_choice = explicitChoice ?? 'auto';
}

/**
 * LLMClient — unified multi-provider client for the TNF CLI.
 *
 * Resolution order (first usable wins):
 *   1. Explicit env vars (TNF_LLM_BASE_URL + TNF_LLM_API_KEY + TNF_LLM_MODEL)
 *   2. Persisted operator default (~/.config/tnf/model.default.json, written
 *      by `tnf models --select`; provider def resolved via providers.json)
 *   3. model-providers.json fallback chain (probed in priority order)
 *   4. Dynamic provider detection (inspects env, verifies connectivity)
 *   5. Hardcoded safe fallback (NVIDIA with verified model)
 *
 * All providers except Gemini-native use the OpenAI-compatible chat/completions
 * endpoint. Gemini-native is kept as a legacy fallback only.
 */
function numericHttpLoopbackOrigin(raw: string): string | undefined {
  if (!/^http:\/\/(?:127(?:\.\d{1,3}){3}|\[::1\])(?=[:/]|$)/i.test(raw)) return undefined;
  try {
    const url = new URL(raw);
    if (
      url.protocol === 'http:' && !url.username && !url.password && !url.search && !url.hash &&
      (url.hostname === '[::1]' || url.hostname.startsWith('127.'))
    ) return url.origin;
  } catch {
    // Invalid URLs have no allowed origin.
  }
  return undefined;
}

function isNativeGeminiUrl(raw: string): boolean {
  try {
    return new URL(raw).origin === 'https://generativelanguage.googleapis.com';
  } catch {
    return false;
  }
}

export class LLMClient {
  private apiKey!: string;
  private anonymousLoopbackOrigin: string | undefined;
  private get anonymousLoopback(): boolean {
    return this.anonymousLoopbackOrigin !== undefined;
  }
  public baseUrl!: string;
  public model!: string;
  public providerName!: string;
  /**
   * Resolved capability flag — true when the active provider accepts
   * OpenAI-style tool_choice:"auto". See providerSupportsToolChoice.
   */
  public supportsToolChoice = true;
  private readonly role: 'orchestrator' | 'worker' | 'reviewer' | 'subagent';
  private envVars: Record<string, string> = {};
  private criticSessionId = process.env.TNF_SESSION_ID || randomUUID();
  private pendingCriticFeedback: string | undefined;
  private pendingCriticId: string | undefined;
  private providers: ProviderDescriptor[] = [];
  /**
   * Per-call builtin-tool resolver. `applyToolPayload` invokes this with
   * the call-site `options` so "all" / "none" / named subsets work the same
   * way regardless of who is calling — callers don't have to manage the
   * catalog themselves.
   */
  private _builtinToolsProvider = (options: LLMOptions): Array<Record<string, unknown>> => {
    return resolveBuiltinToolsAsOpenAI(options);
  };

  constructor(role: 'orchestrator' | 'worker' | 'reviewer' | 'subagent' = 'worker') {
    this.role = role;
    this.loadEnv();
    this.loadProviders();
    // Provider resolution deferred to async create() method
  }

  /** Static async factory for proper async initialization */
  static async create(
    role: 'orchestrator' | 'worker' | 'reviewer' | 'subagent' = 'worker'
  ): Promise<LLMClient> {
    const client = new LLMClient(role);
    await client.resolveProvider();
    return client;
  }

  /** Explicit reviewer route: no working-model override and no expensive fallback chain. */
  static async createForModel(provider: string, model: string): Promise<LLMClient> {
    const client = new LLMClient('reviewer');
    const { loadProviderConfig } = await import('../services/provider-config.js');
    const config = loadProviderConfig();
    const def = config.providers.find((p) => p.enabled && p.id === provider);
    if (!def) throw new Error('Critic provider unavailable in the configured catalog');
    const credential = [def.envKey, ...def.altEnvKeys]
      .filter(Boolean)
      .map((key) => client.getEnv(key!))
      .find(Boolean);
    const anonymousOrigin =
      !credential && def.type === 'local' && (def.authOptional || def.authStyle === 'none')
        ? numericHttpLoopbackOrigin(def.baseUrl)
        : undefined;
    if (!credential && !anonymousOrigin) throw new Error('Critic provider credentials unavailable');
    if (isNativeGeminiUrl(def.baseUrl) && model.includes('/')) {
      throw new Error('Critic Gemini model must be a native model ID');
    }
    client.anonymousLoopbackOrigin = anonymousOrigin;
    client.baseUrl = def.baseUrl;
    client.apiKey = credential || '';
    client.model = model;
    client.providerName = def.id;
    client.supportsToolChoice = providerSupportsToolChoice(def.baseUrl);
    return client;
  }

  /** No fallback and no recursive critic. The caller supplies a bounded AbortSignal. */
  async chatCompletePinned(messages: LLMMessage[], options: LLMOptions = {}): Promise<string> {
    return this._callProvider(messages, {
      ...options,
      requireFinalContent: true,
      stream: false,
      builtinTools: 'none',
      tools: [],
      toolChoice: 'none',
    });
  }

  private async withCriticFeedback(messages: LLMMessage[]): Promise<LLMMessage[]> {
    if (!this.pendingCriticFeedback) return messages;
    // Put review data in a user message, never a system instruction. Keep it in
    // the caller's history so session persistence includes the feedback.
    const insertion = messages.at(-1)?.role === 'user' ? messages.length - 1 : messages.length;
    messages.splice(insertion, 0, { role: 'user', content: this.pendingCriticFeedback });
    this.pendingCriticFeedback = undefined;
    if (this.pendingCriticId) {
      try {
        const { markCriticPromptDelivered } = await import('../services/TurnCriticService.js');
        markCriticPromptDelivered(this.pendingCriticId);
      } catch {
        /* receipt retention must not discard feedback */
      }
      this.pendingCriticId = undefined;
    }
    return messages;
  }

  private async critiqueTurn(
    messages: LLMMessage[],
    content: string,
    options: LLMOptions,
    evidence?: string
  ): Promise<void> {
    if (
      this.anonymousLoopback ||
      this.role === 'reviewer' ||
      process.env.TNF_AGENT_ROLE === 'critic' ||
      options.signal?.aborted
    )
      return;
    try {
      const { reviewAgentTurn } = await import('../services/TurnCriticService.js');
      const receipt = await reviewAgentTurn(
        {
          agentId: options.criticContext?.agentId || process.env.TNF_AGENT_ID || this.role,
          sessionId: options.criticContext?.sessionId || this.criticSessionId,
          turnId: options.criticContext?.turnId || randomUUID(),
          input: messages.filter((m) => m.role === 'user').at(-1)?.content || '',
          output: content,
          evidence,
          source: 'agent',
        },
        {
          repoRoot: options.criticContext?.repoRoot,
          signal: options.signal,
          onPrompt: (feedback) => {
            this.pendingCriticFeedback = feedback;
            return 'queued';
          },
        }
      );
      if (receipt.delivery?.status === 'queued') this.pendingCriticId = receipt.id;
    } catch {
      // A broken optional critic must never discard the completed working turn.
      console.error('[tnf critic] Review unavailable; working turn preserved');
    }
  }

  // ── Environment loading ──────────────────────────────────────────────

  /** Load .env / .env.local from repo root into this.envVars (not process.env) */
  private loadEnv(): void {
    try {
      const currentDir = path.dirname(fileURLToPath(import.meta.url));
      const rootDir = path.resolve(currentDir, '../../../..');
      ['.env', '.env.local'].forEach((file) => {
        const p = path.join(rootDir, file);
        if (fs.existsSync(p)) {
          fs.readFileSync(p, 'utf8')
            .split('\n')
            .forEach((line) => {
              const match = line.match(/^([^#=]+)=(.*)$/);
              if (match) {
                const key = match[1].trim();
                const val = match[2].trim().replace(/^[\"'](.*)[\"']$/, '$1');
                if (!this.envVars[key]) this.envVars[key] = val;
                // Also set in process.env for broader compatibility
                if (!process.env[key]) process.env[key] = val;
              }
            });
        }
      });
    } catch (e) {
      // Ignore errors in env loading
    }
  }

  private getEnv(key: string): string {
    return process.env[key] || this.envVars[key] || '';
  }

  // ── Provider catalog loading ─────────────────────────────────────────

  /** Load the provider catalog from model-providers.json files */
  private loadProviders(): void {
    const candidates = [
      path.resolve(process.cwd(), 'data/model-providers.json'),
      path.join(process.env.HOME || '/tmp', '.tnf/model-providers.json'),
    ];

    // Also check the repo-root relative path
    try {
      const currentDir = path.dirname(fileURLToPath(import.meta.url));
      const rootDir = path.resolve(currentDir, '../../../..');
      candidates.unshift(path.join(rootDir, 'data/model-providers.json'));
    } catch {}

    for (const p of candidates) {
      if (fs.existsSync(p)) {
        try {
          const raw = JSON.parse(fs.readFileSync(p, 'utf8'));
          if (raw.providers && Array.isArray(raw.providers)) {
            this.providers = raw.providers;
            return;
          }
        } catch {}
      }
    }
  }

  // ── Provider resolution ──────────────────────────────────────────────

  /** Resolve the LLM provider configuration. Returns a promise that resolves when resolution is complete. */
  public async resolveProvider(): Promise<void> {
    this.anonymousLoopbackOrigin = undefined;
    // ─── Strategy 1: Explicit TNF_LLM env vars ───────────────────────
    const explicitBaseUrl = this.getEnv('TNF_LLM_BASE_URL');
    const explicitApiKey = this.getEnv('TNF_LLM_API_KEY');
    const explicitModel = this.getEnv('TNF_LLM_MODEL');

    const explicitAnonymousOrigin =
      explicitBaseUrl && explicitModel && !explicitApiKey
        ? numericHttpLoopbackOrigin(explicitBaseUrl)
        : undefined;
    if (explicitBaseUrl && (explicitApiKey || explicitAnonymousOrigin)) {
      this.anonymousLoopbackOrigin = explicitAnonymousOrigin;
      this.baseUrl = explicitBaseUrl;
      this.apiKey = explicitApiKey || '';
      this.model = explicitModel || 'model-auto';
      this.providerName = explicitAnonymousOrigin ? 'local' : this.detectProviderFromUrl(explicitBaseUrl);
      this.supportsToolChoice = providerSupportsToolChoice(explicitBaseUrl);
      // We consider explicit config as working even if the model is not alive;
      // the caller will handle errors at call time.
      return;
    }

    // ─── Strategy 1.5: Persisted operator default (model.default.json) ─
    // `tnf models --select` persists the operator's explicit choice to
    // ~/.config/tnf/model.default.json. Until 2026-09-05 that file was
    // write-only: resolution jumped straight from env vars to the
    // model-providers.json chain, so the recorded default was silently
    // ignored in every process that did not inherit an interactive shell's
    // TNF_LLM_* exports (cron, launchd, agent harnesses). The operator's
    // explicit choice outranks the catalog chain but still loses to
    // explicit per-process env overrides (Strategy 1).
    const persisted = readPersistedDefaultModel();
    if (persisted) {
      const { loadProviderConfig } = await import('../services/provider-config.js');
      const def = loadProviderConfig().providers.find(
        (candidate) =>
          candidate.enabled && candidate.id.toLowerCase() === persisted.provider.toLowerCase()
      );
      if (def) {
        const credential = [def.envKey, ...def.altEnvKeys]
          .filter((env): env is string => Boolean(env))
          .map((env) => this.getEnv(env))
          .find((value) => Boolean(value));
        const anonymousOrigin =
          !credential && def.type === 'local' && (def.authOptional || def.authStyle === 'none')
            ? numericHttpLoopbackOrigin(def.baseUrl)
            : undefined;
        if (credential || def.type === 'local' || def.authOptional) {
          this.anonymousLoopbackOrigin = anonymousOrigin;
          this.baseUrl = def.baseUrl;
          this.apiKey = credential || '';
          this.model = persisted.model;
          this.providerName = def.id;
          this.supportsToolChoice = providerSupportsToolChoice(def.baseUrl);
          return;
        }
        if (process.env.TNF_DEBUG_PROVIDERS === 'true') {
          console.warn(
            `[tnf] persisted default ${def.id}:${persisted.model} skipped — ` +
              `no credential in env (${def.envKey ?? 'none'})`
          );
        }
      } else if (process.env.TNF_DEBUG_PROVIDERS === 'true') {
        console.warn(
          `[tnf] persisted default provider "${persisted.provider}" is unknown or disabled — ignoring`
        );
      }
    }

    // ─── Strategy 2: Walk the model-providers.json fallback chain ─────
    const sortedProviders = [...this.providers].sort(
      (a, b) => (a.priority ?? 99) - (b.priority ?? 99)
    );

    for (const provider of sortedProviders) {
      const key = this.resolveApiKey(provider);
      if (!key) continue;

      // Quick liveness check — skip if marked dead
      if (provider.note && /402|410|exhausted|gone/i.test(provider.note)) continue;

      this.baseUrl = provider.endpoint;
      this.apiKey = key;
      this.model = provider.model;
      this.providerName = provider.id;
      this.supportsToolChoice =
        typeof provider.supportsToolChoice === 'boolean'
          ? provider.supportsToolChoice
          : providerSupportsToolChoice(provider.endpoint);
      return;
    }

    // ─── Strategy 3: Dynamic Provider Detection ─────────────────────
    // If we reach here, no explicit or catalog provider worked.
    // Try dynamic detection.
    try {
      const { detectProviders, reportDetection } = await import('./llm-provider-detector.js');
      const detection = await detectProviders();
      if (detection.selected) {
        this.baseUrl = detection.selected.baseUrl;
        this.apiKey = this.getEnv(detection.selected.envKey);
        this.model =
          this.getEnv('TNF_LLM_MODEL') ||
          detection.selected.selectedModel ||
          (detection.selected.models ?? [])[0] ||
          'nvidia/nemotron-3-ultra-550b-a55b';

        if (process.env.TNF_DEBUG_PROVIDERS === 'true') {
          reportDetection(detection);
        }
        return;
      }
    } catch (err) {
      // Dynamic detection failed; fall through to hardcoded fallback
      if (process.env.TNF_DEBUG_PROVIDERS === 'true') {
        console.error('[tnf] Dynamic provider detection failed:', err);
      }
    }

    // ─── Hardcoded Fallback ───────────────────────────────────────
    this.baseUrl = 'https://integrate.api.nvidia.com/v1';
    this.apiKey = this.getEnv('NVIDIA_API_KEY') || 'missing-key';
    this.model = 'nvidia/nemotron-3-ultra-550b-a55b';
    this.providerName = 'nvidia-fallback';
    this.supportsToolChoice = true; // Hosted NVIDIA supports tool_choice:"auto".
  }

  /** Detect provider name from URL pattern */
  private detectProviderFromUrl(url: string): string {
    if (url.includes('nvidia.com')) return 'nvidia';
    if (url.includes('groq.com')) return 'groq';
    if (isNativeGeminiUrl(url)) return 'gemini';
    if (url.includes('openrouter.ai')) return 'openrouter';
    if (url.includes('deepseek.com')) return 'deepseek';
    if (url.includes('api.openai.com')) return 'openai';
    if (url.includes('anthropic.com')) return 'anthropic';
    if (url.includes('neuralwatt.com')) return 'neuralwatt';
    if (url.includes('localhost') || url.includes('127.0.0.1')) return 'local';
    return 'custom';
  }

  /** Resolve the API key for a provider descriptor */
  private resolveApiKey(provider: ProviderDescriptor): string {
    // Provider-specific env keys
    const envKeyMap: Record<string, string> = {
      nvidia: 'NVIDIA_API_KEY',
      groq: 'GROQ_API_KEY',
      gemini: 'GEMINI_API_KEY',
      google: 'GEMINI_API_KEY',
      openrouter: 'OPENROUTER_API_KEY',
      deepseek: 'DEEPSEEK_API_KEY',
      openai: 'OPENAI_API_KEY',
      neuralwatt: 'NEURALWATT_API_KEY',
    };

    // Check explicit envKey from descriptor first
    if (provider.envKey) {
      const key = this.getEnv(provider.envKey);
      if (key) return key;
    }

    // Check provider.id prefix for known providers
    for (const [prefix, envKey] of Object.entries(envKeyMap)) {
      if (provider.id.startsWith(prefix)) {
        const key = this.getEnv(envKey);
        if (key) return key;
      }
    }

    // Check logical provider field
    if (provider.provider && envKeyMap[provider.provider]) {
      const key = this.getEnv(envKeyMap[provider.provider]);
      if (key) return key;
    }

    // Fall back to TNF_LLM_API_KEY
    return this.getEnv('TNF_LLM_API_KEY');
  }

  /** Rough liveness check — true if we have no evidence the provider is dead */
  private isProviderAlive(providerName: string): boolean {
    return true; // Optimistic — actual failures caught at call time
  }

  /** Configured locally; does not imply a reachable model or a valid remote credential. */
  hasCompletionCredentials(): boolean {
    return Boolean(this.apiKey && this.apiKey !== 'missing-key') || this.anonymousLoopback;
  }

  private useGeminiNative(): boolean {
    return !this.anonymousLoopback && isNativeGeminiUrl(this.baseUrl);
  }

  private openAICompletionRequest(): {
    url: string;
    headers: Record<string, string>;
    redirect?: RequestRedirect;
  } {
    const pinnedOrigin = this.anonymousLoopbackOrigin;
    if (pinnedOrigin !== undefined && numericHttpLoopbackOrigin(this.baseUrl) !== pinnedOrigin) {
      throw new Error('Anonymous model URL must stay on the configured loopback origin');
    }
    return {
      url: `${this.baseUrl.replace(/\/$/, '')}/chat/completions`,
      headers: {
        'Content-Type': 'application/json',
        ...(pinnedOrigin === undefined ? { Authorization: 'Bearer ' + this.apiKey } : {}),
      },
      ...(pinnedOrigin !== undefined ? { redirect: 'error' as const } : {}),
    };
  }

  // ── Chat completion ──────────────────────────────────────────────────

  async chatComplete(messages: LLMMessage[], options: LLMOptions = {}): Promise<string> {
    const prepared = await this.withCriticFeedback(messages);
    const result = await this.chatCompleteCore(prepared, options);
    await this.critiqueTurn(prepared, result, options);
    return result;
  }

  private async chatCompleteCore(
    messages: LLMMessage[],
    options: LLMOptions = {}
  ): Promise<string> {
    if (!this.hasCompletionCredentials()) {
      // Re-resolve in case env was just loaded
      await this.resolveProvider();
      if (!this.hasCompletionCredentials()) {
        throw new Error(
          'LLM API key not found. Set one of: NVIDIA_API_KEY, GEMINI_API_KEY, GROQ_API_KEY, OPENROUTER_API_KEY, OPENAI_API_KEY, or TNF_LLM_API_KEY'
        );
      }
    }

    // Streaming policy: 'auto' is the autonomy-first default. When the URL is
    // obviously streaming-incompatible (gemini native) or the env says 'never',
    // we skip. Otherwise stream, collapsing to a final string at the end.
    const policy = resolveStreamPolicy(options.stream);
    if (policy === 'always') {
      let buffer = '';
      for await (const chunk of this.chatStreamCore(messages, options)) buffer += chunk;
      return buffer;
    }

    // An anonymous request must not enter the fallback chain, even if provider
    // configuration changes while the local call is in flight.
    const localOnly = this.anonymousLoopback;
    try {
      return await this._callProvider(messages, options);
    } catch (primaryErr: any) {
      if (localOnly) throw primaryErr;
      // If primary fails, try fallback chain
      const fallbackResult = await this._tryFallbacks(messages, options, primaryErr);
      if (fallbackResult !== null) return fallbackResult;

      // All providers exhausted
      throw primaryErr;
    }
  }

  /**
   * Streaming chat completion — yields response chunks as they arrive.
   * Falls back to non-streaming if streaming is not supported.
   */
  async *chatStream(
    messages: LLMMessage[],
    options: LLMOptions = {}
  ): AsyncGenerator<string, void, unknown> {
    const prepared = await this.withCriticFeedback(messages);
    let content = '';
    for await (const chunk of this.chatStreamCore(prepared, options)) {
      content += chunk;
      yield chunk;
    }
    await this.critiqueTurn(prepared, content, options);
  }

  private async *chatStreamCore(
    messages: LLMMessage[],
    options: LLMOptions = {}
  ): AsyncGenerator<string, void, unknown> {
    if (!this.hasCompletionCredentials()) {
      await this.resolveProvider();
      if (!this.hasCompletionCredentials()) {
        throw new Error(
          'LLM API key not found. Set one of: NVIDIA_API_KEY, GEMINI_API_KEY, GROQ_API_KEY, OPENROUTER_API_KEY, OPENAI_API_KEY, or TNF_LLM_API_KEY'
        );
      }
    }

    // Gemini doesn't support streaming in the same way — fall back to non-streaming
    if (this.useGeminiNative()) {
      const full = await this.chatCompleteCore(messages, { ...options, stream: false });
      yield full;
      return;
    }

    // Anonymous sessions stay on the requested local transport and surface failures.
    const localOnly = this.anonymousLoopback;
    try {
      yield* this._streamOpenAICompatible(messages, options);
    } catch (err) {
      if (localOnly) throw err;
      // Fall back to non-streaming on streaming errors
      const full = await this.chatCompleteCore(messages, { ...options, stream: false });
      yield full;
    }
  }

  /**
   * Parallel-first winner: dispatch the same chat call to several providers
   * simultaneously and return the first non-empty response. Used when an
   * agent loop needs to keep moving despite a flaky single provider — the
   * cost is N-times tokens, but for autonomy that's an acceptable tradeoff.
   *
   * Optional handles (bottom-up). Last-write-wins per message role; we keep
   * a half-stable chat so we don't overwhelm fallback providers.
   *
   * Note: callers usually do NOT need this — `_callProvider` already
   * walks the entire fallback chain on failure. This is for advanced
   * latency-critical deployments that want the fastest read instead of
   * the most-reliable read.
   */
  async chatCompleteParallelFirstWins(
    providers: Array<{
      baseUrl: string;
      apiKey: string;
      model: string;
    }>,
    messages: LLMMessage[],
    options: LLMOptions = {}
  ): Promise<string> {
    if (this.anonymousLoopback) return this.chatComplete(messages, options);
    messages = await this.withCriticFeedback(messages);
    const calls = providers.map((p) => async () => {
      const url = `${p.baseUrl.replace(/\/$/, '')}/chat/completions`;
      const payload: Record<string, unknown> = {
        model: p.model,
        messages,
        temperature: options.temperature ?? 0.7,
        max_tokens: options.maxTokens ?? 1000,
      };
      const policy = resolveStreamPolicy(options.stream);
      if (policy === 'always') payload.stream = true;

      const response = await fetch(url, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: 'Bearer ' + p.apiKey,
        },
        signal: combineAbortSignals(
          options.signal,
          options.timeoutMs ?? defaultProviderTimeoutMs()
        ),
        body: JSON.stringify(payload),
      });
      if (!response.ok) {
        throw new Error(`Provider ${p.model} @ ${p.baseUrl} -> HTTP ${response.status}`);
      }
      const data = (await response.json()) as any;
      const choice = data.choices?.[0]?.message;
      return choice?.content || choice?.reasoning_content || choice?.reasoning || '';
    });

    // Promise.any first wins; all-reject path returns the joiner message.
    try {
      const settled = await Promise.any(calls.map((mk) => mk()));
      await this.critiqueTurn(messages, settled, options);
      return settled;
    } catch (err) {
      throw new Error(
        `All ${providers.length} parallel providers failed: ${(err as Error)?.message ?? err}`
      );
    }
  }

  /**
   * Tool-loop chat completion — runs the full "agent loop" transparently:
   * call the model, parse tool_calls, dispatch to a caller-supplied executor,
   * feed the tool result back into the message log, repeat until the model
   * emits a final assistant message or `maxIterations` is hit.
   *
   * The executor signature is `(name, args) => Promise<string | object>`.
   * Anything except the built-in tool set can be wired here: it doesn't have
   * to live in `llm-tools.ts` — callers may pass their own toolspaces
   * through `options.tools` and route execution however they like.
   *
   * This is the public mirror of the Python daemon's `chat_with_tools` —
   * the autonomy-first default is `maxIterations: 25` so a single call can
   * drive a non-trivial multi-step task end-to-end.
   */
  async chatCompleteWithTools(
    messages: LLMMessage[],
    executor: (
      name: string,
      args: Record<string, unknown>
    ) => Promise<string | Record<string, unknown>>,
    options: LLMOptions & { maxIterations?: number; systemPrompt?: string } = {}
  ): Promise<{ content: string; toolCallsMade: number; iterations: number; finishReason: string }> {
    const prepared = await this.withCriticFeedback(messages);
    let evidence = '';
    const result = await this.chatCompleteWithToolsCore(
      prepared,
      async (name, args) => {
        const output = await executor(name, args);
        evidence = (evidence + '\n' + JSON.stringify({ tool: name, args, result: output })).slice(
          -24000
        );
        return output;
      },
      options
    );
    await this.critiqueTurn(
      prepared,
      result.content,
      options,
      evidence || 'No tool calls executed.'
    );
    return result;
  }

  private async chatCompleteWithToolsCore(
    messages: LLMMessage[],
    executor: (
      name: string,
      args: Record<string, unknown>
    ) => Promise<string | Record<string, unknown>>,
    options: LLMOptions & { maxIterations?: number; systemPrompt?: string } = {}
  ): Promise<{ content: string; toolCallsMade: number; iterations: number; finishReason: string }> {
    /**
     * Autonomy-first default: NO iteration cap. The whole point of
     * chatCompleteWithTools is to let the agent keep working until it
     * genuinely produces a final assistant message. Hard caps here
     * silently killed long refactors, multi-environment migrations,
     * and orchestration sweeps in the past.
     *
     * Pass `options.maxIterations: <n>` (positive integer) to opt-out —
     * useful in tests, in web REPLs, and when the caller wants a hard
     * ceiling against runaway loops (e.g. an obviously broken tool
     * returning "more work" forever). A sentinel value of 0 also
     * disables the cap; <0 falls back to unlimited.
     */
    const maxIter =
      options.maxIterations === undefined
        ? Number.POSITIVE_INFINITY
        : options.maxIterations <= 0
          ? Number.POSITIVE_INFINITY
          : options.maxIterations;
    let iterations = 0;
    let toolCallsMade = 0;

    let working: LLMMessage[] = [...messages];
    if (options.systemPrompt) {
      working.unshift({ role: 'system', content: options.systemPrompt });
    } else if (!working.some((m) => m.role === 'system')) {
      // Always include a default autonomy-flavored system prompt so models
      // remember they may call tools without explicit prompting each turn.
      working.unshift({
        role: 'system',
        content:
          'You are an autonomous TNF agent. Use the available tools liberally. ' +
          'When a task is complete, return a final assistant message — do not loop forever. ' +
          'Prefer observing before acting; prefer acting before guessing.',
      });
    }

    /**
     * Loop until either:
     *   • the model emits a final assistant message (no tool_calls), or
     *   • the per-call maxIterations ceiling is hit (sentinel only).
     *
     * No ceiling by default — autonomy-first. Runaway runs are bounded
     * by the per-call HTTP timeout (`TNF_LLM_TIMEOUT_MS`, default 600s)
     * and by sensible tool-executor backstops (large tools should
     * throw or refuse after some internal budget).
     */
    for (let iter = 0; iter < maxIter; iter++) {
      if (options.signal?.aborted) throw userAbortError();
      iterations++;
      // Fallback-aware raw call: chatComplete walks the provider fallback
      // chain on failure, but this loop previously called _callProviderRaw
      // directly — a single primary-provider timeout crashed the whole
      // tool-calling session (verified live 2026-07-22). Walk the same
      // chain here so native tool calling is as resilient as plain chat.
      const response = await this._callProviderRawWithFallbacks(working, {
        ...options,
        toolChoice: options.toolChoice ?? 'auto',
      });
      if (!response.ok) break;
      const choice = (response.body as any).choices?.[0]?.message;
      const finish = (response.body as any).choices?.[0]?.finish_reason ?? 'stop';
      const toolCalls = choice?.tool_calls as
        | Array<{ id: string; function: { name: string; arguments: string } }>
        | undefined;

      working.push({
        role: 'assistant',
        content: choice?.content || '',
        // Wire-shape augmentation: OpenAI tool_calls lands on assistant messages.
        tool_calls: toolCalls,
      } as LLMMessage & { tool_calls?: typeof toolCalls });

      if (!toolCalls || toolCalls.length === 0) {
        return {
          content: choice?.content || '',
          toolCallsMade,
          iterations,
          finishReason: finish,
        };
      }

      for (const tc of toolCalls) {
        const args = (() => {
          try {
            return JSON.parse(tc.function.arguments || '{}');
          } catch {
            return {};
          }
        })();
        let resultText: string;
        try {
          const r = await executor(tc.function.name, args);
          resultText = typeof r === 'string' ? r : JSON.stringify(r);
        } catch (err) {
          resultText = `tool_error: ${(err as Error)?.message ?? String(err)}`;
        }
        toolCallsMade++;
        // Wire-shape augmentation: tool role + tool_call_id carry the result back.
        working.push({
          role: 'tool',
          tool_call_id: tc.id,
          content: resultText,
        } as LLMMessage & { tool_call_id: string; role: 'tool' });
      }
    }

    // Cap hit while the model was still tool-calling. The last working
    // message is almost always a tool result — never surface that JSON as
    // the assistant reply (that broke TUI persistence: operators only saw
    // raw {"ok":true,...} dumps and stall breaks). Prefer the last real
    // assistant text, then force one tool-free synthesis turn.
    const lastAssistantText = [...working]
      .reverse()
      .find(
        (m) =>
          m.role === 'assistant' &&
          typeof m.content === 'string' &&
          m.content.trim() &&
          !(m as { tool_calls?: unknown }).tool_calls
      )?.content;

    working.push({
      role: 'system',
      content:
        '[tool loop] Iteration cap reached. Stop calling tools. Reply to the operator in plain language: what you did, what you learned, and the next concrete step.',
    });
    try {
      const synthesis = await this._callProviderRawWithFallbacks(working, {
        ...options,
        toolChoice: 'none',
        maxTokens: Math.max(options.maxTokens ?? 0, 2000),
      });
      if (synthesis.ok) {
        const synthText = String(
          (synthesis.body as any)?.choices?.[0]?.message?.content || ''
        ).trim();
        if (synthText) {
          return {
            content: synthText,
            toolCallsMade,
            iterations,
            finishReason: 'max_iterations_synthesized',
          };
        }
      }
    } catch {
      // Fall through to last-assistant / explicit notice.
    }

    return {
      content:
        (typeof lastAssistantText === 'string' && lastAssistantText.trim()
          ? lastAssistantText
          : '') ||
        `Agent loop hit maxIterations (${maxIter}) after ${toolCallsMade} tool call(s) without a final assistant message. Summarize progress for the operator on the next turn.`,
      toolCallsMade,
      iterations,
      finishReason: 'max_iterations',
    };
  }

  /** Internal: returns the raw JSON body from a single non-streaming call. Used by `chatCompleteWithTools`. */
  private async _callProviderRaw(
    messages: LLMMessage[],
    options: LLMOptions
  ): Promise<{ ok: boolean; status: number; body: any }> {
    const payload: Record<string, unknown> = {
      model: this.model,
      messages,
      temperature: options.temperature ?? 0.7,
      max_tokens: options.maxTokens ?? 1000,
    };
    applyToolPayload(payload, this.supportsToolChoice, options, this._builtinToolsProvider);

    const { url, ...request } = this.openAICompletionRequest();
    const res = await fetchWithRetry(
      url,
      {
        method: 'POST',
        ...request,
        signal: combineAbortSignals(
          options.signal,
          options.timeoutMs ?? defaultProviderTimeoutMs()
        ),
        body: JSON.stringify(payload),
      },
      `${this.providerName}:${this.model}`
    );
    let body: any = null;
    try {
      body = await res.json();
    } catch {
      body = null;
    }
    return { ok: res.ok, status: res.status, body };
  }

  /**
   * POST `payload` to the active provider's /chat/completions endpoint.
   * If the server returns HTTP 400 pointing at missing tool_choice support
   * (`--enable-auto-tool-choice` / `--tool-call-parser`) we automatically
   * strip the tool fields from a clone of the payload and retry once. That
   * keeps autonomous runs alive even when the local vLLM hasn't been
   * pre-configured with the parser flags.
   *
   * Returns the raw fetch Response. Callers handle SSE / JSON parsing.
   */
  private async _postWithToolRetry(
    payload: Record<string, unknown>,
    options: LLMOptions,
    timeoutMs: number
  ): Promise<Response> {
    const { url, ...request } = this.openAICompletionRequest();

    let bodyJson = JSON.stringify(payload);
    let response = await fetchWithRetry(
      url,
      {
        method: 'POST',
        ...request,
        signal: combineAbortSignals(options.signal, timeoutMs),
        body: bodyJson,
      },
      `${this.providerName}:${this.model}`
    );

    if (response.ok || response.status !== 400) return response;

    const firstText = await response.clone().text();
    const needsRetry =
      /enable-auto-tool-choice|tool-call-parser|tool_choice/.test(firstText) &&
      (Array.isArray(payload.tools) || 'tool_choice' in payload);
    if (!needsRetry) {
      // Not a tool_choice error — bubble the original response up.
      return new Response(firstText, {
        status: response.status,
        statusText: response.statusText,
        headers: response.headers,
      });
    }

    // Demote: retry without tool fields, log once so the operator notices.
    if (process.env.TNF_DEBUG_PROVIDERS === 'true') {
      console.warn(
        `[tnf] ${this.baseUrl} rejected tool_choice on first attempt — retrying tools-free. ` +
          'For full tool calling, restart the upstream vLLM with ' +
          '"--enable-auto-tool-choice --tool-call-parser=<parser>".'
      );
    }
    const demoted: Record<string, unknown> = { ...payload };
    delete demoted.tools;
    delete demoted.tool_choice;
    bodyJson = JSON.stringify(demoted);
    response = await fetchWithRetry(
      url,
      {
        method: 'POST',
        ...request,
        signal: combineAbortSignals(options.signal, timeoutMs),
        body: bodyJson,
      },
      `${this.providerName}:${this.model} (tools-stripped)`
    );
    return response;
  }

  /** Detect whether a 400 implies a tool_choice configuration problem. */
  static isToolChoiceRejection(status: number, body: string): boolean {
    if (status !== 400) return false;
    return /enable-auto-tool-choice|tool-call-parser|tool choice requires/i.test(body);
  }

  /** OpenAI-compatible streaming via SSE */
  private async *_streamOpenAICompatible(
    messages: LLMMessage[],
    options: LLMOptions
  ): AsyncGenerator<string, void, unknown> {
    const payload: Record<string, unknown> = {
      model: this.model,
      messages,
      temperature: options.temperature ?? 0.7,
      max_tokens: options.maxTokens ?? 2000,
      stream: true,
    };
    const reasoningEffort = this.neuralwattReasoningEffort();
    if (reasoningEffort) {
      payload.reasoning_effort = reasoningEffort;
    }
    applyToolPayload(payload, this.supportsToolChoice, options, this._builtinToolsProvider);

    const response = await this._postWithToolRetry(
      payload,
      options,
      options.timeoutMs ?? defaultProviderTimeoutMs()
    );

    if (!response.ok) {
      const error = await response.text();
      throw new Error(`LLM provider streaming error (${response.status}): ${error}`);
    }

    if (!response.body) {
      throw new Error('Streaming response body is null');
    }

    const reader = response.body.getReader();
    const decoder = new TextDecoder();
    let buffer = '';

    try {
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;

        buffer += decoder.decode(value, { stream: true });
        const lines = buffer.split('\n');
        buffer = lines.pop() || '';

        for (const line of lines) {
          const trimmed = line.trim();
          if (!trimmed || !trimmed.startsWith('data: ')) continue;
          const data = trimmed.slice(6).trim();
          if (data === '[DONE]') return;

          try {
            const parsed = JSON.parse(data);
            const content = parsed.choices?.[0]?.delta?.content;
            if (content) yield content;
          } catch {
            // Skip malformed JSON lines
          }
        }
      }
    } finally {
      reader.releaseLock();
    }
  }

  /** Route to the correct API format for the current baseUrl */
  private async _callProvider(messages: LLMMessage[], options: LLMOptions): Promise<string> {
    // Gemini native API (legacy)
    if (this.useGeminiNative()) {
      // Validate model name is actually a Gemini model
      if (this.model.includes('/')) {
        // Cross-provider mismatch! Model looks like NVIDIA/OpenRouter format
        // Switch to a valid Gemini model
        this.model = 'gemini-2.5-flash';
      }
      return this.callGemini(messages, options);
    }

    // All other providers: OpenAI-compatible chat/completions
    return this.callOpenAICompatible(messages, options);
  }

  private neuralwattReasoningEffort(): string | undefined {
    const fromEnv = (this.getEnv('NEURALWATT_REASONING_EFFORT') || '').trim().toLowerCase();
    if (fromEnv && ['low', 'medium', 'high'].includes(fromEnv)) return fromEnv;

    const active = this.providers.find(
      (p) => p.model === this.model && p.endpoint === this.baseUrl
    );
    const fromProvider = (active?.reasoningEffort || '').trim().toLowerCase();
    if (fromProvider && ['low', 'medium', 'high'].includes(fromProvider)) return fromProvider;

    if (this.detectProviderFromUrl(this.baseUrl) === 'neuralwatt' && this.model === 'glm-5.2') {
      return 'high';
    }
    return undefined;
  }

  /** OpenAI-compatible chat/completions endpoint (NVIDIA, Groq, OpenRouter, etc.) */
  private async callOpenAICompatible(messages: LLMMessage[], options: LLMOptions): Promise<string> {
    const payload: Record<string, unknown> = {
      model: this.model,
      messages,
      temperature: options.temperature ?? 0.7,
      max_tokens: options.maxTokens ?? 1000,
    };
    const reasoningEffort = this.neuralwattReasoningEffort();
    if (reasoningEffort) {
      payload.reasoning_effort = reasoningEffort;
    }
    applyToolPayload(payload, this.supportsToolChoice, options, this._builtinToolsProvider);

    const response = await this._postWithToolRetry(
      payload,
      options,
      options.timeoutMs ?? defaultProviderTimeoutMs()
    );

    if (!response.ok) {
      const error = await response.text();
      throw new Error(`LLM provider error (${response.status}): ${error}`);
    }

    const data = (await response.json()) as any;
    const choice = data.choices?.[0]?.message;
    if (
      options.requireFinalContent &&
      (data.choices?.[0]?.finish_reason !== 'stop' || !choice?.content)
    ) {
      throw new Error('Critic provider returned no complete final answer');
    }
    // Some models (e.g. GPT-OSS-120B, reasoning models) put output in
    // reasoning_content when content is null. Fall back gracefully.
    return choice?.content || choice?.reasoning_content || choice?.reasoning || '';
  }

  /** Gemini native API (generateContent endpoint) */
  private async callGemini(messages: LLMMessage[], options: LLMOptions): Promise<string> {
    if (!this.useGeminiNative()) throw new Error('Native Gemini transport requires its HTTPS origin');
    const geminiMessages = messages
      .filter((m) => m.role !== 'system') // Gemini doesn't support system role in contents
      .map((m) => ({
        role: m.role === 'assistant' ? 'model' : 'user',
        parts: [{ text: m.content }],
      }));

    // Add system message as first user turn if present
    const systemMsg = messages.find((m) => m.role === 'system');
    if (systemMsg) {
      geminiMessages.unshift({
        role: 'user',
        parts: [{ text: `System instructions: ${systemMsg.content}` }],
      });
    }

    const response = await fetch(
      `${this.baseUrl}/models/${this.model}:generateContent?key=${this.apiKey}`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        signal: combineAbortSignals(
          options.signal,
          options.timeoutMs ?? defaultProviderTimeoutMs()
        ),
        body: JSON.stringify({
          contents: geminiMessages,
          generationConfig: {
            maxOutputTokens: options.maxTokens ?? 1000,
            temperature: options.temperature ?? 0.7,
          },
        }),
      }
    );

    if (!response.ok) {
      const error = await response.text();
      throw new Error(`Gemini API error (${response.status}): ${error}`);
    }

    const data = (await response.json()) as any;
    if (options.requireFinalContent && data.candidates?.[0]?.finishReason !== 'STOP')
      throw new Error('Critic provider returned no complete final answer');
    return (data.candidates?.[0]?.content?.parts || [])
      .filter((p: { thought?: boolean; text?: string }) => !p.thought)
      .map((p: { text?: string }) => p.text || '')
      .join('');
  }

  // ── Fallback chain ──────────────────────────────────────────────────

  /** Try remaining providers from the catalog when the primary fails */
  /**
   * Raw-response twin of _tryFallbacks for the tool-calling loop: try the
   * current provider, then walk the fallback chain, returning the first
   * successful RAW response (tool_calls intact). On success via a fallback,
   * the client stays switched to that provider (same sticky behavior as
   * _tryFallbacks). Throws only if every provider throws; returns the last
   * not-ok response otherwise so the caller's `!response.ok` handling runs.
   */
  private async _callProviderRawWithFallbacks(
    messages: LLMMessage[],
    options: LLMOptions
  ): Promise<{ ok: boolean; body: unknown }> {
    // Operator interrupt: never walk the fallback chain — the turn is over.
    if (options.signal?.aborted) throw userAbortError();
    if (this.anonymousLoopback) return this._callProviderRaw(messages, options);
    let lastNotOk: { ok: boolean; body: unknown } | null = null;
    try {
      const primary = await this._callProviderRaw(messages, options);
      if (primary.ok) return primary;
      lastNotOk = primary;
    } catch (err) {
      if (isUserAbort(err)) throw err;
      // fall through to fallback chain
    }

    const sorted = [...this.providers].sort((a, b) => (a.priority ?? 99) - (b.priority ?? 99));
    const tried = new Set([`${this.baseUrl}::${this.model}`]);

    for (const provider of sorted) {
      const providerAttemptKey = `${provider.endpoint}::${provider.model}`;
      if (tried.has(providerAttemptKey)) continue;
      tried.add(providerAttemptKey);
      if (options.signal?.aborted) throw userAbortError();
      if (provider.note && /402|410|exhausted|gone/i.test(provider.note)) continue;
      const key = this.resolveApiKey(provider);
      if (!key) continue;

      const savedBaseUrl = this.baseUrl;
      const savedApiKey = this.apiKey;
      const savedModel = this.model;
      const savedProvider = this.providerName;
      try {
        this.baseUrl = provider.endpoint;
        this.apiKey = key;
        this.model = provider.model;
        this.providerName = provider.id;
        const result = await this._callProviderRaw(messages, options);
        if (result.ok) {
          console.log(`[tnf] Tool-call fallback succeeded: ${provider.name} (${provider.model})`);
          return result;
        }
        lastNotOk = result;
        this.baseUrl = savedBaseUrl;
        this.apiKey = savedApiKey;
        this.model = savedModel;
        this.providerName = savedProvider;
      } catch (err) {
        this.baseUrl = savedBaseUrl;
        this.apiKey = savedApiKey;
        this.model = savedModel;
        this.providerName = savedProvider;
        if (isUserAbort(err)) throw err;
      }
    }

    if (lastNotOk) return lastNotOk;
    throw new Error('All providers failed (thrown) during tool-calling raw call');
  }

  private async _tryFallbacks(
    messages: LLMMessage[],
    options: LLMOptions,
    primaryError: any
  ): Promise<string | null> {
    // Operator interrupt: never walk the fallback chain — the turn is over.
    if (options.signal?.aborted) return null;
    if (this.anonymousLoopback || this.providers.length === 0) return null;

    const sorted = [...this.providers].sort((a, b) => (a.priority ?? 99) - (b.priority ?? 99));

    // Skip only exact endpoint/model pairs. A 404/function-missing response can
    // be model-specific, so the same endpoint may still recover with a
    // different catalog model.
    const tried = new Set([`${this.baseUrl}::${this.model}`]);

    for (const provider of sorted) {
      const providerAttemptKey = `${provider.endpoint}::${provider.model}`;
      if (tried.has(providerAttemptKey)) continue;
      tried.add(providerAttemptKey);

      // Skip known-dead providers
      if (provider.note && /402|410|exhausted|gone/i.test(provider.note)) continue;

      const key = this.resolveApiKey(provider);
      if (!key) continue;

      const savedBaseUrl = this.baseUrl;
      const savedApiKey = this.apiKey;
      const savedModel = this.model;
      const savedProvider = this.providerName;

      try {
        this.baseUrl = provider.endpoint;
        this.apiKey = key;
        this.model = provider.model;
        this.providerName = provider.id;
        const result = await this._callProvider(messages, options);
        console.log(`[tnf] Fallback succeeded: ${provider.name} (${provider.model})`);
        return result;
      } catch (err) {
        // Restore and try next — unless the operator interrupted, in which
        // case stop the chain walk immediately and surface the abort.
        this.baseUrl = savedBaseUrl;
        this.apiKey = savedApiKey;
        this.model = savedModel;
        this.providerName = savedProvider;
        if (isUserAbort(err) || options.signal?.aborted) return null;
      }
    }

    return null;
  }

  // ── Model discovery ──────────────────────────────────────────────────

  async fetchAvailableModels(): Promise<string[]> {
    if (!this.apiKey) return [];

    // Gemini has a different models endpoint structure
    if (this.useGeminiNative()) {
      try {
        const response = await fetch(`${this.baseUrl}/models?key=${this.apiKey}`);
        if (!response.ok) return [];
        const data = (await response.json()) as any;
        return data.models?.map((m: any) => m.name.replace('models/', '')) || [];
      } catch {
        return [];
      }
    }

    try {
      const response = await fetch(`${this.baseUrl}/models`, {
        headers: { Authorization: `Bearer ${this.apiKey}` },
      });
      if (!response.ok) return [];
      const data = (await response.json()) as any;
      if (Array.isArray(data.data)) {
        return data.data.map((m: any) => m.id);
      }
      return [];
    } catch {
      return [];
    }
  }

  /** Return all configured providers with their status */
  getProviderCatalog(): { id: string; name: string; model: string; hasKey: boolean }[] {
    return this.providers.map((p) => ({
      id: p.id,
      name: p.name,
      model: p.model,
      hasKey: !!this.resolveApiKey(p),
    }));
  }
}
