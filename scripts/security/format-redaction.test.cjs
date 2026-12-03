/**
 * Tests for format-aware redaction module (Gate 5 completion).
 */

const assert = require('node:assert/strict');
const { test } = require('node:test');
const zlib = require('node:zlib');
const { redactText, redactJSON, redactContent } = require('./format-redaction.cjs');

test('redacts OpenAI API key in code without corrupting quotes', () => {
  const input = 'const apiKey = "sk-1234567890abcdef1234567890abcdef";';
  const { text, result } = redactText(input);
  assert.equal(result.redacted, true);
  assert.ok(result.classes.includes('openai_api_key'));
  assert.equal(text, 'const apiKey = "[REDACTED:openai_api_key]";');
});

test('redacts 24+ char credential assignment value while keeping key name', () => {
  const input = 'DB_PASSWORD=supersecretpassword_0123456789';
  const { text, result } = redactText(input);
  assert.equal(result.redacted, true);
  assert.ok(result.classes.includes('credential_assignment'));
  assert.equal(text, 'DB_PASSWORD=[REDACTED:credential_assignment]');
});

test('redacts nested JSON strings while preserving non-secret values', () => {
  const jsonObj = {
    apiKey: 'sk-1234567890abcdef1234567890abcdef',
    config: {
      publicSetting: 'hello',
    },
    tokens: ['ghp_abcdefghijklmnopqrstuvwxyz123456', 'public-token'],
  };
  const { obj, result } = redactJSON(jsonObj);
  assert.equal(result.redacted, true);
  assert.ok(result.classes.includes('openai_api_key'));
  assert.ok(result.classes.includes('github_token'));
  assert.equal(obj.apiKey, '[REDACTED:openai_api_key]');
  assert.equal(obj.config.publicSetting, 'hello');
  assert.deepEqual(obj.tokens, ['[REDACTED:github_token]', 'public-token']);
});

test('redacts multiple secrets across lines without offset corruption', () => {
  const input = [
    'OPENAI_API_KEY=sk-1234567890abcdef1234567890abcdef',
    'GITHUB_TOKEN=ghp_abcdefghijklmnopqrstuvwxyz123456',
    'DB_PASSWORD=supersecretpassword_0123456789',
    'NORMAL_VAR=hello-world',
  ].join('\n');
  const { text, result } = redactText(input);
  assert.equal(result.redacted, true);
  assert.ok(text.includes('OPENAI_API_KEY=[REDACTED:openai_api_key]'));
  assert.ok(text.includes('GITHUB_TOKEN=[REDACTED:github_token]'));
  assert.ok(text.includes('DB_PASSWORD=[REDACTED:credential_assignment]'));
  assert.ok(text.includes('NORMAL_VAR=hello-world'));
});

test('redactContent handles JSON and .env payloads', async () => {
  const jsonContent = Buffer.from('{"apiKey": "sk-1234567890abcdef1234567890abcdef"}');
  const { content: c5, result: r5 } = await redactContent(
    jsonContent,
    'application/json',
    'config.json'
  );
  assert.equal(r5.redacted, true);
  assert.ok(c5.toString().includes('[REDACTED:openai_api_key]'));

  const envContent = Buffer.from(
    'DB_PASSWORD=supersecretpassword_0123456789\nPUBLIC_VAR=hello'
  );
  const { content: c6, result: r6 } = await redactContent(envContent, 'text/plain', '.env');
  assert.equal(r6.redacted, true);
  assert.ok(c6.toString().includes('DB_PASSWORD=[REDACTED:credential_assignment]'));
  assert.ok(c6.toString().includes('PUBLIC_VAR=hello'));
});

test('redactJSON catches key-context credential assignments without corrupting UTF-8', async () => {
  const { obj, result } = redactJSON({
    db_password: 'supersecretpassword_0123456789',
    greeting: 'héllo — TNF 🔥',
  });
  assert.equal(result.redacted, true);
  assert.ok(result.classes.includes('credential_assignment'));
  assert.equal(obj.db_password, '[REDACTED:credential_assignment]');
  assert.equal(obj.greeting, 'héllo — TNF 🔥');

  const utf8Buf = Buffer.from('note: café — clean text 🚀', 'utf8');
  const { content, result: rClean } = await redactContent(utf8Buf, 'text/plain', 'notes.md');
  assert.equal(rClean.redacted, false);
  assert.equal(content.toString('utf8'), 'note: café — clean text 🚀');
});

test('redactContent decompresses single-file gzip and fails closed on tar.gz archives', async () => {
  const gzJson = zlib.gzipSync(
    Buffer.from(JSON.stringify({ api_key: 'supersecretvalue_0123456789abcdef' }), 'utf8')
  );
  const { content, result } = await redactContent(gzJson, 'application/gzip', 'secrets.json.gz');
  assert.equal(result.redacted, true);
  assert.equal(result.gzipDecompressed, true);
  const unpacked = JSON.parse(zlib.gunzipSync(content).toString('utf8'));
  assert.equal(unpacked.api_key, '[REDACTED:credential_assignment]');

  await assert.rejects(
    () => redactContent(gzJson, 'application/gzip', 'bundle.tar.gz'),
    /cannot safely rewrite archive/
  );
});
