export interface OpenAIAssistDetail {
  prompt?: string;
  openSetup?: boolean;
}

/** Open the global FeatureAIAssistDock dialog from any chrome/button. */
export const AI_ASSIST_OPEN_EVENT = 'ai-assist:open';

export function openAIAssist(detail?: OpenAIAssistDetail): void {
  if (typeof window === 'undefined') return;
  window.dispatchEvent(
    new CustomEvent<OpenAIAssistDetail | undefined>(AI_ASSIST_OPEN_EVENT, { detail })
  );
}
