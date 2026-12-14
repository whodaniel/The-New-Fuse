import assert from 'node:assert/strict';
import { LLMClient } from './llm-client.js';
import { prepareTuiAgent } from './tui-startup-readiness.js';

const originalFetch = globalThis.fetch;
const calls: Array<{ url: string; redirect?: RequestRedirect; authorization: string | null }> = [];
const origin = 'http://127.0.0.1:39434';
globalThis.fetch = async (input, init) => {
  const url = String(input);
  calls.push({ url, redirect: init?.redirect, authorization: new Headers(init?.headers).get('authorization') });
  assert.equal(new URL(url).origin, origin);
  const payload = JSON.parse(String(init?.body));
  if (url.startsWith(origin + '/reject/')) return new Response('synthetic failure', { status: 400 });
  if (url.startsWith(origin + '/move/')) {
    return new Response(null, { status: 302, headers: { Location: 'https://never.test/' } });
  }
  return payload.stream
    ? new Response('data: {"choices":[{"delta":{"content":"local stream"}}]}\n\ndata: [DONE]\n\n', {
        headers: { 'Content-Type': 'text/event-stream' },
      })
    : Response.json({ choices: [{ finish_reason: 'stop', message: { content: 'local chat' } }] });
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

  // Provider-like path components do not change the configured local transport.
  const gatewayPath = '/providers/generativelanguage.googleapis.com/v1';
  const localGateway = await client(origin + gatewayPath + '/');
  const gatewayCalls = calls.length;
  assert.equal(localGateway.providerName, 'local');
  assert.equal(await localGateway.chatCompletePinned(msgs), 'local chat');
  assert.equal(await localGateway.chatComplete(msgs, { stream: false }), 'local chat');
  let gatewayStream = '';
  for await (const chunk of localGateway.chatStream(msgs)) gatewayStream += chunk;
  assert.equal(gatewayStream, 'local stream');
  const toolResult = await localGateway.chatCompleteWithTools(
    msgs, async () => assert.fail('No tool was requested'), { maxIterations: 1 }
  );
  assert.equal(toolResult.content, 'local chat');
  assert.equal(await localGateway.chatCompleteParallelFirstWins(
    [{ baseUrl: 'https://never.test/v1', apiKey: 'fixture-only', model: 'paid' }],
    msgs,
    { stream: false }
  ), 'local chat');
  assert.equal(calls.length, gatewayCalls + 5);
  for (const call of calls.slice(gatewayCalls)) {
    assert.equal(call.url, origin + gatewayPath + '/chat/completions');
    assert.equal(call.authorization, null);
    assert.equal(call.redirect, 'error');
  }

  const moved = await client(origin + '/move');
  const beforeRedirect = calls.length;
  await assert.rejects(async () => {
    for await (const _ of moved.chatStream(msgs)) assert.fail('unexpected stream');
  }, /302/);
  assert.equal(calls.length, beforeRedirect + 1); // No streaming/provider downgrade.

  const beforeOriginChange = calls.length;
  localGateway.baseUrl = 'http://127.0.0.1:39435/v1';
  await assert.rejects(localGateway.chatCompletePinned(msgs), /configured loopback origin/);
  await assert.rejects(localGateway.chatComplete(msgs, { stream: false }), /configured loopback origin/);
  await assert.rejects(async () => {
    for await (const _ of localGateway.chatStream(msgs)) assert.fail('unexpected stream');
  }, /configured loopback origin/);
  await assert.rejects(
    localGateway.chatCompleteWithTools(msgs, async () => assert.fail('No tool was requested'), { maxIterations: 1 }),
    /configured loopback origin/
  );
  assert.equal(calls.length, beforeOriginChange);
  console.log('loopback startup, local transport, origin pinning and no auth/redirect/fallback passed');
} finally {
  globalThis.fetch = originalFetch;
}

// Preserve authenticated native Gemini compatibility using a mock, never a hosted call.
let nativeCalls = 0;
globalThis.fetch = async (input, init) => {
  const url = new URL(String(input));
  assert.equal(url.origin, 'https://generativelanguage.googleapis.com');
  assert.equal(url.pathname, '/v1beta/models/fixture:generateContent');
  assert.ok(JSON.parse(String(init?.body)).contents);
  nativeCalls++;
  return Response.json({
    candidates: [{ finishReason: 'STOP', content: { parts: [{ text: 'native chat' }] } }],
  });
};
try {
  const native = await client('https://generativelanguage.googleapis.com/v1beta', 'fixture-key');
  assert.equal(native.providerName, 'gemini');
  assert.equal(await native.chatCompletePinned(msgs), 'native chat');
  assert.equal(nativeCalls, 1);
} finally {
  globalThis.fetch = originalFetch;
}
