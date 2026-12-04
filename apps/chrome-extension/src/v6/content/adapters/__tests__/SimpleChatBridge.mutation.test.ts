import {
  hideAutoSendConsentPrompt,
  showAutoSendConsentPrompt,
} from '../../utils/AutoSendConsentPrompt';
import { simpleChatBridge } from '../SimpleChatBridge';

describe('SimpleChatBridge React/ProseMirror auto-submit & MutationObserver watcher', () => {
  beforeEach(() => {
    jest.useRealTimers();
    document.body.innerHTML = '';
    simpleChatBridge.destroy();
    hideAutoSendConsentPrompt();
  });

  afterEach(() => {
    jest.useRealTimers();
    document.body.innerHTML = '';
    simpleChatBridge.destroy();
    hideAutoSendConsentPrompt();
  });

  it('updates React _valueTracker and enables an aria-disabled send button', async () => {
    document.body.innerHTML = `
      <main>
        <textarea placeholder="Message"></textarea>
        <button type="button" aria-label="Send message" aria-disabled="true">Send</button>
      </main>
    `;

    const textarea = document.querySelector('textarea') as HTMLTextAreaElement & {
      _valueTracker?: { setValue: (v: string) => void };
    };
    const send = document.querySelector('button') as HTMLButtonElement;
    const trackerSetValue = jest.fn();
    textarea._valueTracker = { setValue: trackerSetValue };

    textarea.addEventListener('input', () => {
      if (textarea.value.trim().length > 0) {
        send.removeAttribute('aria-disabled');
      }
    });
    send.addEventListener('click', () => {
      if (send.getAttribute('aria-disabled') === 'true') return;
      textarea.value = '';
    });

    const success = await simpleChatBridge.sendMessage('react payload');

    expect(success).toBe(true);
    expect(trackerSetValue).toHaveBeenCalledWith('');
    expect(send.hasAttribute('aria-disabled')).toBe(false);
    expect(simpleChatBridge.getLastSendResult()).toMatchObject({
      success: true,
      injected: true,
      submitted: true,
      method: 'button-click',
    });
  });

  it('builds structured <p> blocks in ProseMirror when preserveUserFocus skips focus', async () => {
    document.body.innerHTML = `
      <div id="fuse-connect-panel-v7">
        <textarea class="fcp6-input" data-input="message"></textarea>
      </div>
      <main>
        <div class="ProseMirror" contenteditable="true" role="textbox"></div>
        <button type="button" aria-label="Send">Send</button>
      </main>
    `;

    const panelInput = document.querySelector('.fcp6-input') as HTMLTextAreaElement;
    const editor = document.querySelector('.ProseMirror') as HTMLElement;
    const send = document.querySelector('main button') as HTMLButtonElement;
    let paragraphCountAtSend = 0;

    send.addEventListener('click', () => {
      paragraphCountAtSend = editor.querySelectorAll('p').length;
      editor.textContent = '';
    });

    panelInput.focus();
    const payload = '[Sender: AGENT (@ID#:abc)][Channel: general]\nLine 2';
    const success = await simpleChatBridge.sendMessage(payload, {
      preserveUserFocus: true,
      hostnameOverride: 'claude.ai',
    });

    expect(success).toBe(true);
    expect(paragraphCountAtSend).toBe(2);
    expect(document.activeElement).toBe(panelInput);
  });

  it('supports draft-only injection (injectOnly: true) without triggering submit', async () => {
    document.body.innerHTML = `
      <main>
        <textarea placeholder="Message"></textarea>
        <button type="button" aria-label="Send message">Send</button>
      </main>
    `;

    const textarea = document.querySelector('textarea') as HTMLTextAreaElement;
    const send = document.querySelector('button') as HTMLButtonElement;
    const onSubmitClick = jest.fn();
    send.addEventListener('click', onSubmitClick);

    const ok = await simpleChatBridge.sendMessage('draft only message', { injectOnly: true });

    expect(ok).toBe(true);
    expect(textarea.value).toBe('draft only message');
    expect(onSubmitClick).not.toHaveBeenCalled();
    expect(simpleChatBridge.getLastSendResult()).toMatchObject({
      success: true,
      injected: true,
      submitted: false,
      method: 'inject-only',
    });
  });

  it('waits while Stop button is mounted and finalizes deterministically once toolbar appears', async () => {
    jest.useFakeTimers();
    const onResponse = jest.fn();
    simpleChatBridge.init({ onResponse });

    document.body.innerHTML = `
      <main>
        <div id="thread"></div>
        <form>
          <div id="prompt-textarea" contenteditable="true" role="textbox"></div>
          <button type="button" aria-label="Stop response">Stop</button>
        </form>
      </main>
    `;

    const thread = document.getElementById('thread') as HTMLElement;
    const stopBtn = document.querySelector('button[aria-label="Stop response"]') as HTMLElement;

    simpleChatBridge.startWatchingForResponse(0, 'claude.ai');

    // Assistant starts streaming, then pauses to think with Stop button still visible
    const assistantMsg = document.createElement('div');
    assistantMsg.setAttribute('data-message-author-role', 'assistant');
    assistantMsg.textContent = 'First chunk of assistant output';
    thread.appendChild(assistantMsg);

    await Promise.resolve();
    jest.advanceTimersByTime(3000);
    expect(onResponse).not.toHaveBeenCalled();

    // Streaming completes: Stop button unmounts and Copy toolbar mounts
    stopBtn.remove();
    assistantMsg.textContent = 'Final completed assistant output';
    const copyBtn = document.createElement('button');
    copyBtn.setAttribute('aria-label', 'Copy');
    copyBtn.textContent = 'Copy code';
    assistantMsg.appendChild(copyBtn);

    await Promise.resolve();
    // Deterministic 150ms flush window fires without needing full silenceMs
    jest.advanceTimersByTime(200);

    expect(onResponse).toHaveBeenCalledTimes(1);
    expect(onResponse).toHaveBeenCalledWith('Final completed assistant output');
  });

  it('finalizes via debounced silence after data-is-streaming clears without action toolbar', async () => {
    jest.useFakeTimers();
    const onResponse = jest.fn();
    simpleChatBridge.init({ onResponse });

    document.body.innerHTML = `
      <main>
        <div id="transcript" role="log"></div>
      </main>
    `;

    const transcript = document.getElementById('transcript') as HTMLElement;
    simpleChatBridge.startWatchingForResponse(0);

    const msg = document.createElement('div');
    msg.setAttribute('data-message-author-role', 'assistant');
    msg.setAttribute('data-is-streaming', 'true');
    msg.textContent = 'Streaming response';
    transcript.appendChild(msg);

    await Promise.resolve();
    jest.advanceTimersByTime(2500);
    expect(onResponse).not.toHaveBeenCalled();

    msg.textContent = 'Streaming response complete';
    msg.removeAttribute('data-is-streaming');

    await Promise.resolve();
    jest.advanceTimersByTime(1300);

    expect(onResponse).toHaveBeenCalledTimes(1);
    expect(onResponse).toHaveBeenCalledWith('Streaming response complete');
  });

  it('renders and dispatches decisions from the non-blocking auto-send consent dialog', () => {
    const onDecision = jest.fn();
    const prompt = showAutoSendConsentPrompt({
      domainKey: 'claude.ai',
      channelId: 'general',
      senderLabel: 'AGENT-1',
      previewText: 'Please review the release diff',
      onDecision,
    });

    expect(prompt).not.toBeNull();
    expect(document.getElementById('fuse-auto-send-consent-prompt')).toBe(prompt);

    const allowBtn = prompt?.querySelector(
      '[data-fuse-consent="allow-domain"]'
    ) as HTMLButtonElement;
    allowBtn.click();

    expect(onDecision).toHaveBeenCalledWith('allow-domain');
    expect(document.getElementById('fuse-auto-send-consent-prompt')).toBeNull();
  });
});
