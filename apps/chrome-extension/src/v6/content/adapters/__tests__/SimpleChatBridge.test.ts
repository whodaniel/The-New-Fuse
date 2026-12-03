import { simpleChatBridge } from '../SimpleChatBridge';

describe('SimpleChatBridge injection', () => {
  beforeEach(() => {
    document.body.innerHTML = '';
    simpleChatBridge.destroy();
  });

  afterEach(() => {
    document.body.innerHTML = '';
    simpleChatBridge.destroy();
  });

  it('injects text into a textarea and submits through the send button', async () => {
    document.body.innerHTML = `
      <main>
        <form>
          <textarea placeholder="Message"></textarea>
          <button type="button" aria-label="Send message">Send</button>
        </form>
      </main>
    `;

    const textarea = document.querySelector('textarea') as HTMLTextAreaElement;
    const send = document.querySelector('button') as HTMLButtonElement;
    send.addEventListener('click', () => {
      textarea.value = '';
    });

    const success = await simpleChatBridge.sendMessage('hello from fuse');

    expect(success).toBe(true);
    expect(simpleChatBridge.getLastSendResult()).toMatchObject({
      success: true,
      injected: true,
      submitted: true,
      method: 'button-click',
    });
  });

  it('injects text into a contenteditable chat composer before submitting', async () => {
    jest.setTimeout(10000);
    document.body.innerHTML = `
      <main>
        <div role="textbox" contenteditable="true" aria-label="Message"></div>
        <button type="button" aria-label="Send">Send</button>
      </main>
    `;

    const input = document.querySelector('[contenteditable="true"]') as HTMLElement;
    const send = document.querySelector('button') as HTMLButtonElement;
    send.addEventListener('click', () => {
      input.textContent = '';
    });

    const success = await simpleChatBridge.sendMessage('contenteditable payload');

    expect(success).toBe(true);
    expect(simpleChatBridge.getLastSendResult()).toMatchObject({
      success: true,
      injected: true,
      submitted: true,
      method: 'button-click',
    });
  });

  it('resolves Gemini placeholder children to the actual editable composer', async () => {
    jest.setTimeout(10000);
    document.body.innerHTML = `
      <main>
        <rich-textarea>
          <div class="ql-editor textarea" contenteditable="true" aria-label="Enter a prompt">
            <p data-placeholder="Ask Gemini"></p>
          </div>
        </rich-textarea>
        <button type="button" aria-label="Send message">Send</button>
      </main>
    `;

    const editor = document.querySelector('.ql-editor') as HTMLElement;
    const placeholder = document.querySelector('p[data-placeholder]') as HTMLElement;
    const send = document.querySelector('button') as HTMLButtonElement;
    send.addEventListener('click', () => {
      editor.textContent = '';
    });

    const elements = simpleChatBridge.findElements();
    expect(elements.input).toBe(editor);
    expect(elements.input).not.toBe(placeholder);

    const success = await simpleChatBridge.sendMessage('gemini page payload');

    expect(success).toBe(true);
    expect((placeholder as any).value).toBeUndefined();
    expect(simpleChatBridge.getLastSendResult()).toMatchObject({
      success: true,
      injected: true,
      submitted: true,
    });
  });

  it('injects into Kimi ProseMirror-style contenteditable composers', async () => {
    jest.setTimeout(10000);
    document.body.innerHTML = `
      <main>
        <div class="kimi-chat-input">
          <div class="ProseMirror" contenteditable="true" role="textbox"></div>
        </div>
        <button type="button" aria-label="Send">Send</button>
      </main>
    `;

    const editor = document.querySelector('.ProseMirror') as HTMLElement;
    const send = document.querySelector('button') as HTMLButtonElement;
    send.addEventListener('click', () => {
      editor.textContent = '';
    });

    const success = await simpleChatBridge.sendMessage('kimi page payload');

    expect(success).toBe(true);
    expect(simpleChatBridge.getLastSendResult()).toMatchObject({
      success: true,
      injected: true,
      submitted: true,
    });
  });

  it('does not use the Fuse Connect panel textarea as the page chat target', async () => {
    document.body.innerHTML = `
      <div id="fuse-connect-panel-v7">
        <textarea class="fcp6-input" data-input="message" placeholder="Message the channel..."></textarea>
        <button type="button" aria-label="Send">Panel Send</button>
      </div>
      <main>
        <textarea placeholder="Message"></textarea>
        <button type="button" aria-label="Send message">Page Send</button>
      </main>
    `;

    const pageTextarea = document.querySelector('main textarea') as HTMLTextAreaElement;
    const elements = simpleChatBridge.findElements();

    expect(elements.input).toBe(pageTextarea);
  });

  it('does not steal focus from the injectable composer when injecting a heartbeat', async () => {
    jest.setTimeout(10000);
    document.body.innerHTML = `
      <div id="fuse-connect-panel-v7">
        <textarea class="fcp6-input" data-input="message" placeholder="Message the channel..."></textarea>
      </div>
      <main>
        <textarea placeholder="Message"></textarea>
        <button type="button" aria-label="Send message">Send</button>
      </main>
    `;

    const panel = document.querySelector('.fcp6-input') as HTMLTextAreaElement;
    const page = document.querySelector('main textarea') as HTMLTextAreaElement;
    const send = document.querySelector('main button') as HTMLButtonElement;
    send.addEventListener('click', () => {
      page.value = '';
    });

    panel.value = 'hello I am typ';
    panel.focus();
    panel.setSelectionRange(14, 14);

    const success = await simpleChatBridge.sendMessage('TNF heartbeat from page-agent', {
      preserveUserFocus: true,
    });

    expect(success).toBe(true);
    expect(document.activeElement).toBe(panel);
    expect(panel.value).toBe('hello I am typ');
    expect(panel.selectionStart).toBe(14);
    expect(panel.selectionEnd).toBe(14);
  });

  it('keeps the injectable caret in place when the user keeps typing during injection', async () => {
    jest.setTimeout(10000);
    document.body.innerHTML = `
      <div id="fuse-connect-panel-v7">
        <textarea class="fcp6-input" data-input="message" placeholder="Message the channel..."></textarea>
      </div>
      <main>
        <textarea placeholder="Message"></textarea>
        <button type="button" aria-label="Send message">Send</button>
      </main>
    `;

    const panel = document.querySelector('.fcp6-input') as HTMLTextAreaElement;
    const page = document.querySelector('main textarea') as HTMLTextAreaElement;
    const send = document.querySelector('main button') as HTMLButtonElement;
    send.addEventListener('click', () => {
      page.value = '';
    });

    panel.value = 'hello I am typ';
    panel.focus();
    panel.setSelectionRange(14, 14);

    const sendPromise = simpleChatBridge.sendMessage('TNF heartbeat from page-agent');
    panel.value = 'hello I am typing a full sentence';
    panel.setSelectionRange(panel.value.length, panel.value.length);

    const success = await sendPromise;

    expect(success).toBe(true);
    expect(document.activeElement).toBe(panel);
    expect(panel.value).toBe('hello I am typing a full sentence');
    expect(panel.selectionStart).toBe(panel.value.length);
  });

  it('finds the TNF SaaS send button even when it is disabled and lucide tabs exist', () => {
    document.body.innerHTML = `
      <div class="flex flex-wrap gap-2">
        <button type="button">
          <svg stroke="currentColor"></svg>
          <span>Agents</span>
        </button>
      </div>
      <div class="flex space-x-2 items-center">
        <input type="text" placeholder="Type a message..." />
        <button type="button" aria-label="Send" data-testid="chat-send" disabled>
          <svg stroke="currentColor"><path d="m22 2-7 20-4-9-9-4Z"></path></svg>
          <span class="sr-only">Send</span>
        </button>
      </div>
    `;

    const input = document.querySelector('input') as HTMLInputElement;
    const send = document.querySelector('[data-testid="chat-send"]') as HTMLButtonElement;
    const elements = simpleChatBridge.findElements();

    expect(elements.input).toBe(input);
    expect(elements.sendButton).toBe(send);
  });

  it('does not start a long response watch when submit is not confirmed', async () => {
    document.body.innerHTML = `
      <main>
        <textarea placeholder="Message"></textarea>
      </main>
    `;

    const success = await simpleChatBridge.sendMessage('orphan payload');

    expect(success).toBe(false);
    expect(simpleChatBridge.getLastSendResult()).toMatchObject({
      injected: true,
      submitted: false,
      method: 'unconfirmed-submit',
    });
  });

  it('fails quietly without onError callback on non-chat pages lacking input and send button', async () => {
    jest.setTimeout(10000);
    document.body.innerHTML = '<main><h1>Model Catalog</h1><div class="cards"></div></main>';
    const onError = jest.fn();
    simpleChatBridge.init({ onError });

    const success = await simpleChatBridge.sendMessage('test ping');

    expect(success).toBe(false);
    expect(simpleChatBridge.getLastSendResult()).toMatchObject({
      success: false,
      injected: false,
      submitted: false,
      error: 'Chat input not found',
    });
    expect(onError).not.toHaveBeenCalled();
  });
});
