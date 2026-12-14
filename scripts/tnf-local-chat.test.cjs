'use strict';
const assert = require('node:assert/strict');
const { spawn } = require('node:child_process');
const http = require('node:http');
const path = require('node:path');
const { once } = require('node:events');
const test = require('node:test');
const entry = path.join(__dirname, 'tnf-local-chat.cjs');
const model = 'synthetic-local:model';

async function run(args, input, extraEnv) {
  const child = spawn(process.execPath, [entry, ...args], { env: { ...process.env, ...extraEnv }, stdio: 'pipe' });
  let stdout = '', stderr = '';
  child.stdout.on('data', (chunk) => { stdout += chunk; });
  child.stderr.on('data', (chunk) => { stderr += chunk; });
  child.stdin.end(input);
  const [exitCode] = await once(child, 'close');
  return { exitCode, stdout, stderr };
}

async function fixture(t, reply) {
  const requests = [];
  const server = http.createServer(async (req, res) => {
    const chunks = [];
    for await (const chunk of req) chunks.push(chunk);
    requests.push({ method: req.method, url: req.url, auth: req.headers.authorization, json: JSON.parse(Buffer.concat(chunks)) });
    reply(res);
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => new Promise((resolve) => server.close(resolve)));
  return { requests, port: String(server.address().port) };
}

test('actual standalone command makes only an unauthenticated local text request', { timeout: 5000 }, async (t) => {
  const api = await fixture(t, (res) => res.end(JSON.stringify({ choices: [{message: {content: 'fixed \u001btext reply'}}] })));
  const result = await run(['--model', model, '--port', api.port], '/deploy\nSay hello\n.exit\n', {
    TNF_LLM_BASE_URL: 'http://127.0.0.1:1', TNF_LLM_API_KEY: 'do-not-send', HTTP_PROXY: 'http://127.0.0.1:1', NODE_USE_ENV_PROXY: '1',
  });
  assert.equal(result.exitCode, 0);
  assert.match(result.stdout, /No canonical onboarding, tools, cloud, or federation/);
  assert.match(result.stdout, /fixed text reply/);
  assert.match(result.stderr, /Slash actions are not available/);
  assert.deepEqual(api.requests, [{ url: '/v1/chat/completions', method: 'POST', auth: undefined,
    json: { model, messages: [{ role: 'user', content: 'Say hello' }], stream: false, max_tokens: 512 } }]);
});

test('refuses unknown endpoint overrides and redirects', { timeout: 5000 }, async (t) => {
  const bad = await run(['--model', model, '--endpoint', 'http://example.invalid'], 'hello\n');
  assert.equal(bad.exitCode, 1);
  const api = await fixture(t, (res) => { res.writeHead(302, { Location: '/never-follow' }); res.end(); });
  const result = await run(['--model', model, '--port', api.port], 'hello\n');
  assert.equal(result.exitCode, 1);
  assert.match(result.stderr, /HTTP 302/);
  assert.equal(api.requests.length, 1);
});

test('rejects model tool calls rather than dispatching any action', { timeout: 5000 }, async (t) => {
  const api = await fixture(t, (res) => res.end(JSON.stringify({ choices: [{ message: { content: 'unused', tool_calls: [{id: 'fixture'}] } }] })));
  const result = await run(['--model', model, '--port', api.port], 'hello\n');
  assert.equal(result.exitCode, 1);
  assert.match(result.stderr, /text-only completion/);
  assert.doesNotMatch(result.stdout, /unused/);
});
