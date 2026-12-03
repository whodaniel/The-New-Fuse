import { z } from 'zod';

/**
 * Provider-agnostic Asynchronous Coding Agent contracts for TNF.
 *
 * Generalizes the legacy Google Jules contracts (`./jules.ts`, read-only until
 * 2026-12-31 EOL) so any async coding worker (Antigravity `agy`, Codex,
 * Claude, Gemini, Hermes, local worktree runners, or archived Jules sessions)
 * shares one canonical lifecycle, webhook, changeset, and task-guard schema.
 */

/** Supported asynchronous coding-agent providers (jules retained as deprecated/read-only until 2026-12-31). */
export const AsyncCodingProviderIdSchema = z.enum([
  'agy',
  'codex',
  'claude',
  'gemini',
  'hermes',
  'local-worktree',
  'patch-file',
  'jules',
]);
export type AsyncCodingProviderId = z.infer<typeof AsyncCodingProviderIdSchema>;

/** Canonical lifecycle state across all asynchronous coding sessions. */
export const AsyncCodingSessionStateSchema = z.enum([
  'STATE_UNSPECIFIED',
  'PENDING',
  'PLANNING',
  'AWAITING_PLAN_APPROVAL',
  'RUNNING',
  'AWAITING_FEEDBACK',
  'REVIEW',
  'SUCCEEDED',
  'FAILED',
  'CANCELLED',
]);
export type AsyncCodingSessionState = z.infer<typeof AsyncCodingSessionStateSchema>;

/** Coarse webhook notification state emitted to TNF orchestration listeners. */
export const AsyncCodingWebhookStateSchema = z.enum([
  'IN_PROGRESS',
  'NEEDS_APPROVAL',
  'USER_INPUT_REQUIRED',
  'COMPLETED',
  'FAILED',
]);
export type AsyncCodingWebhookState = z.infer<typeof AsyncCodingWebhookStateSchema>;

/** Provider-agnostic inbound webhook payload delivered to TNF gateway/orchestrator. */
export const AsyncCodingWebhookPayloadSchema = z
  .object({
    provider: AsyncCodingProviderIdSchema.default('agy'),
    sessionId: z.string().min(1),
    state: AsyncCodingWebhookStateSchema,
    status: z.string(),
    message: z.string().optional(),
    branch: z.string().optional(),
    prUrl: z.string().url().optional(),
    timestamp: z.string().datetime(),
  })
  .strict();
export type AsyncCodingWebhookPayload = z.infer<typeof AsyncCodingWebhookPayloadSchema>;

/** Provider-agnostic unified-diff changeset artifact for worktree-safe PR publishing. */
export const AsyncCodingChangeSetSchema = z
  .object({
    provider: AsyncCodingProviderIdSchema,
    sessionId: z.string().min(1),
    repo: z.string().min(1),
    baseBranch: z.string().min(1).default('main'),
    branch: z.string().min(1).optional(),
    title: z.string().min(1).max(200),
    suggestedCommitMessage: z.string().min(1).optional(),
    sourceUrl: z.string().url().optional(),
    unidiffPatch: z.string().min(1),
    createdAt: z.string().datetime().optional(),
  })
  .strict();
export type AsyncCodingChangeSet = z.infer<typeof AsyncCodingChangeSetSchema>;

/** Target worker capability profiles evaluated by the pre-dispatch task suitability guard. */
export const WorkerCapabilityProfileSchema = z.enum([
  'headless-coding',
  'browser-vision',
  'local-gui',
  'research-readonly',
]);
export type WorkerCapabilityProfile = z.infer<typeof WorkerCapabilityProfileSchema>;

/** Structured output from TNF's zero-token capability-aware pre-dispatch guard. */
export const TaskDispatchGuardResultSchema = z
  .object({
    allowed: z.boolean(),
    targetProfile: WorkerCapabilityProfileSchema,
    blockedReason: z.string().nullable(),
    recommendedSurface: z.string().nullable(),
    matchedRules: z.array(z.string()),
  })
  .strict();
export type TaskDispatchGuardResult = z.infer<typeof TaskDispatchGuardResultSchema>;
