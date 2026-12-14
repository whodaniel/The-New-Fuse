/**
 * Keep startup evidence distinct from a shell that can render a prompt.
 * The injected checks run before voice helpers, agent sessions or model calls.
 */
export async function runCanonicalOnboardAttempt(
  run: () => Promise<void>,
  markComplete: () => void
): Promise<{ ok: true } | { ok: false; error: unknown }> {
  try {
    await run();
  } catch (error) {
    return { ok: false, error };
  }
  markComplete();
  return { ok: true };
}

export class TuiAgentNotReadyError extends Error {}

export function assertCanonicalTuiOnboard(ok: boolean): void {
  if (!ok) {
    throw new TuiAgentNotReadyError(
      'TNF CLI is installed, but no model-ready agent was started: canonical Turn Zero failed. ' +
        'Match the checkout\'s pinned package manager, then run `pnpm run tnf:onboard -- --json` ' +
        'and resolve its reported checkout or hydration blockers before retrying.'
    );
  }
}

export async function prepareTuiAgent<T extends { hasCompletionCredentials(): boolean }>(
  onboard: () => Promise<boolean>,
  createClient: () => Promise<T>
): Promise<T> {
  assertCanonicalTuiOnboard(await onboard());
  const client = await createClient();
  if (!client.hasCompletionCredentials()) {
    throw new TuiAgentNotReadyError(
      'TNF CLI is installed, but no model-ready agent was started: no completion provider credentials were resolved. ' +
        'Configure a model provider, then rerun `tnf tui`. TNF account sign-in alone does not configure the model.'
    );
  }
  return client;
}
