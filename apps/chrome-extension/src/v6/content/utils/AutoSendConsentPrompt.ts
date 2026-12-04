/**
 * Fuse Connect v7 - Non-Blocking One-Time Auto-Send Consent Dialog
 *
 * Rendered only when an unattended relay message arrives for an AI web tab whose
 * `fuse_auto_send_permissions` state is still `unset`. Never uses `window.confirm`
 * or `window.alert` so the host page's main thread stays responsive.
 */

import { AUTO_SEND_DISCLOSURE } from '../../shared/auto-send-permissions';

export type ConsentPromptDecision = 'allow-domain' | 'allow-global' | 'deny-domain' | 'dismiss';

export interface AutoSendConsentPromptOptions {
  domainKey: string;
  channelId?: string | null;
  senderLabel?: string;
  previewText: string;
  onDecision: (decision: ConsentPromptDecision) => void;
}

const PROMPT_ROOT_ID = 'fuse-auto-send-consent-prompt';

function escapeHtml(text: string): string {
  const div = document.createElement('div');
  div.textContent = text == null ? '' : String(text);
  return div.innerHTML;
}

export function hideAutoSendConsentPrompt(): void {
  document.getElementById(PROMPT_ROOT_ID)?.remove();
}

export function showAutoSendConsentPrompt(
  options: AutoSendConsentPromptOptions
): HTMLElement | null {
  if (!document.body) return null;

  hideAutoSendConsentPrompt();

  const root = document.createElement('div');
  root.id = PROMPT_ROOT_ID;
  root.setAttribute('role', 'dialog');
  root.setAttribute('aria-label', 'Fuse Connect Unattended Auto-Send Permission');
  root.style.cssText =
    [
      'position: fixed',
      'right: 20px',
      'bottom: 20px',
      'width: 360px',
      'max-width: calc(100vw - 32px)',
      'z-index: 2147483647',
      'background: rgba(13, 18, 28, 0.98)',
      'color: #f4f7fb',
      'border: 1px solid rgba(0, 217, 255, 0.45)',
      'border-radius: 12px',
      'box-shadow: 0 14px 36px rgba(0, 0, 0, 0.55)',
      "font-family: 'Inter', -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif",
      'font-size: 12px',
      'line-height: 1.45',
      'padding: 14px 16px',
      'box-sizing: border-box',
    ].join(' !important; ') + ' !important;';

  const domain = options.domainKey || window.location.hostname || 'this site';
  const cleanPreview = String(options.previewText || '')
    .trim()
    .slice(0, 140);
  const channelBadge = options.channelId
    ? `<span style="background: rgba(0, 217, 255, 0.14); color: #7be8ff; padding: 2px 6px; border-radius: 4px; font-size: 10px; font-family: monospace;">#${escapeHtml(options.channelId)}</span>`
    : '';
  const senderLine = options.senderLabel
    ? `<span style="color: rgba(255,255,255,0.65); font-size: 11px;">From ${escapeHtml(options.senderLabel)}</span>`
    : '';

  root.innerHTML = `
    <div style="display:flex; align-items:flex-start; justify-content:space-between; gap:8px; margin-bottom:8px;">
      <div style="display:flex; align-items:center; gap:8px; font-weight:600; font-size:13px; color:#00d9ff;">
        <span>⚡</span>
        <span>Allow Auto-Send on ${escapeHtml(domain)}?</span>
      </div>
      <button type="button" data-fuse-consent="dismiss" aria-label="Dismiss" style="
        background: transparent; border: none; color: rgba(255,255,255,0.6);
        cursor: pointer; font-size: 15px; line-height: 1; padding: 2px 4px;
      ">✕</button>
    </div>
    <div style="color: rgba(255,255,255,0.82); margin-bottom:8px;">
      ${escapeHtml(AUTO_SEND_DISCLOSURE)}
    </div>
    <div style="background: rgba(255,255,255,0.05); border: 1px solid rgba(255,255,255,0.1); border-radius: 8px; padding: 8px 10px; margin-bottom: 10px;">
      <div style="display:flex; align-items:center; justify-content:space-between; gap:6px; margin-bottom:4px;">
        ${senderLine}
        ${channelBadge}
      </div>
      <div style="color: #dce6f5; font-size: 11px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis;">
        Draft waiting: ${escapeHtml(cleanPreview || '(message ready in composer)')}
      </div>
    </div>
    <div style="display:flex; flex-wrap:wrap; gap:6px;">
      <button type="button" data-fuse-consent="allow-domain" style="
        flex: 1 1 auto; padding: 7px 10px; border-radius: 7px; border: 1px solid rgba(0,217,255,0.5);
        background: rgba(0,217,255,0.2); color: #7be8ff; font-weight: 600; font-size: 11px; cursor: pointer;
      ">Allow ${escapeHtml(domain)} Always</button>
      <button type="button" data-fuse-consent="allow-global" style="
        flex: 1 1 auto; padding: 7px 10px; border-radius: 7px; border: 1px solid rgba(0,255,136,0.4);
        background: rgba(0,255,136,0.14); color: #84ffbf; font-weight: 600; font-size: 11px; cursor: pointer;
      ">Allow All AI Tabs</button>
      <button type="button" data-fuse-consent="deny-domain" style="
        flex: 0 1 auto; padding: 7px 10px; border-radius: 7px; border: 1px solid rgba(255,255,255,0.18);
        background: rgba(255,255,255,0.06); color: rgba(255,255,255,0.8); font-size: 11px; cursor: pointer;
      ">Draft Only</button>
    </div>
  `;

  root.addEventListener('click', (event: MouseEvent) => {
    const target = event.target as HTMLElement | null;
    const button = target?.closest('[data-fuse-consent]') as HTMLElement | null;
    if (!button) return;
    const decision = button.getAttribute('data-fuse-consent') as ConsentPromptDecision | null;
    if (!decision) return;
    hideAutoSendConsentPrompt();
    options.onDecision(decision);
  });

  document.body.appendChild(root);
  return root;
}
