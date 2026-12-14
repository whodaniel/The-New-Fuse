import assert from 'node:assert/strict';
import { LLMClient } from './llm-client.js';
import { prepareTuiAgent } from './tui-startup-readiness.js';

const originalFetch = globalThis.fetch;
const calls: Array<{ url: string; redirect?: RequestRedirect; authorization: string | null }> = [];
const origin = 'http://127.0.0.1:39434';
globalThis.fetch = async (input, init) => {
  const url = String(input);
  calls.push({ url, redirect: init?.redirect, authorization: new Headers(init?.headers).get('authorization') });
  assert.ok(url.startsWith(origin + '/'));
  const payload = JSON.parse(String(init?.body));
  if (url.startsWith(origin + '/reject/')) return new Response('synthetic failure', {status: 400});
  return payload.stream
    ? new Response('data: {"choices":[{"delta":{"content":"local stream"}}]}\n\ndata: [DONE]\n\n', {
        headers: { 'Content-Type': 'text/event-stream' },
      })
    : Response.json({ choices: [{ message: { content: 'local chat' } }] });
};

async function client(url: string, key = ''): Promise<LLMClient> {
  const c = new LLMClient('orchestrator');
  const fixture = c as unknown as { getEnv(name: string): string; providers: unknown[] };
  const env: Record<string, string> = {
    TNF_LLM_BASE_URL: url, TNF_LLM_MODEL: 'fixture',
    TNF_LLM_API_KEY: key, PAID_FIXTURE_KEY: 'fixture-only',
  };
  fixture.getEnv = (name) => env[name] || '';
  fixture.providers = [{
    id: 'paid-fixture', endpoint: 'https://never.test/v1', model: 'paid', envKey: 'PAID_FIXTURE_KEY',
  }];
  await c.resolveProvider();
  return c;
}

const msgs = [{ role: 'user' as const, content: 'fixture' }];
try {
  const local = await client(origin + '/v1');
  assert.equal(await prepareTuiAgent(async () => true, async () => local), local);
  await assert.rejects(prepareTuiAgent(async () => false, async () => local), /Turn Zero/);
  assert.equal(await local.chatComplete(msgs, {stream: false}), 'local chat');
  let text = '';
  for await (const chunk of local.chatStream(msgs)) text += chunk;
  assert.equal(text, 'local stream');
  assert.equal(calls.length, 2);
  assert.ok(calls.every((call) => call.authorization === null && call.redirect === 'error'));

  const reject = await client(origin + '/reject');
  await assert.rejects(reject.chatComplete(msgs, {stream: false}));
  assert.equal(calls.length, 3); // A configured paid fallback was not contacted.

  const remote = await client('https://remote.test/v1', 'missing-key');
  await assert.rejects(prepareTuiAgent(async () => true, async () => remote), /credentials/);
  await assert.rejects(remote.chatComplete(msgs, {stream: false}), /API key not found/);
  await assert.rejects(async () => {
    for await (const _ of remote.chatStream(msgs)) assert.fail('unexpected stream');
  }, /API key not found/);
  assert.equal(calls.length, 3);
  console.log('loopback startup, ordinary chat/SSE, no authorization/redirect/fallback, remote rejection passed');
} finally {
  globalThis.fetch = originalFetch;
}
