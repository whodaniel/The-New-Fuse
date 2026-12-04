import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { gzipSync } from 'node:zlib';
import {
  MAX_SCAN_BYTES,
  redactJSONSecrets,
  redactTextSecrets,
  redactUploadContent,
  scanForSecrets,
  SECRET_PATTERNS,
} from './secret-scan.ts';

const ENC = new TextEncoder();

test('every declared pattern class is independently detected', async () => {
  const samples: Record<string, string> = {
    private_key_pem: '-----BEGIN RSA PRIVATE KEY-----\nMIIEowIBAAKCAQEA',
    aws_access_key_id: 'aws_access_key_id = AKIAIOSFODNN7EXAMPLE and more text here',
    slack_token: 'token: xoxb-123456789012-ABCDEFabcdef',
    anthropic_api_key: 'ANTHROPIC_API_KEY=sk-ant-api03-AAAAAAAAAAAAAAAAAAAAAAAAAA',
    openai_api_key: 'OPENAI_API_KEY: "sk-proj-AAAAAAAAAAAAAAAAAAAAAAAAAAAHere"',
    github_token: 'GITHUB_TOKEN=ghp_0123456789abcdefghijklmnopqrstuvwxyzABCD',
    google_api_key: 'key=AIzaSyA-1234567890abcdefghijklmnopqrstuvw',
    stripe_secret_key: 'STRIPE_SECRET_KEY=sk_test_0123456789abcdef',
    npm_token: '//registry.npmjs.org/:_authToken=npm_0123456789abcdefghijklmnopqrstuvwxyzAB',
    jwt: 'Authorization: Bearer eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxMjM0NTY3ODkifQ.SflKxwRJSMeKKF2QT4fwpMeJf36POk6yJVadQssw5c',
    service_account_json:
      '{"client_email":"x@y.iam.gserviceaccount.com","private_key":"-----BEGIN"}',
    credential_assignment: 'database_password = "0123456789abcdef0123456789abcdef"',
  };

  for (const pattern of SECRET_PATTERNS) {
    const sample = samples[pattern.class];
    assert.ok(sample, `test sample missing for class ${pattern.class}`);
    const result = await scanForSecrets(ENC.encode(sample));
    assert.ok(
      result.hits.includes(pattern.class),
      `expected class ${pattern.class} to be detected`
    );
  }
});

test('clean content produces no hits', async () => {
  const clean = `
# Project README

This project builds a shared-state mirror of build artifacts.
config:
  endpoint: https://api.example.com
  retries: 3
Some long hex digest: 9f86d081884c7d659a2feaa0c55ad015a3bf4f1b2b0b822cd15d6c15b0f00a08
`.trim();
  const result = await scanForSecrets(ENC.encode(clean));
  assert.deepEqual(result.hits, []);
  assert.equal(result.gzipDecompressed, false);
});

test('gzip snapshots are decompressed before scanning', async () => {
  const secret = '-----BEGIN OPENSSH PRIVATE KEY-----\nb3BlbnNzaC1rZXktdjEAAAAA';
  const zipped = gzipSync(ENC.encode(secret));
  const result = await scanForSecrets(new Uint8Array(zipped));
  assert.equal(result.gzipDecompressed, true);
  assert.ok(result.hits.includes('private_key_pem'));
});

test('corrupt gzip falls back to raw scan instead of throwing', async () => {
  const bogus = new Uint8Array([0x1f, 0x8b, 0x99, 0x99, 0x99, 0x99]);
  const result = await scanForSecrets(bogus);
  assert.equal(result.hits.length, 0);
});

test('empty upload is clean', async () => {
  const result = await scanForSecrets(new Uint8Array(0));
  assert.deepEqual(result.hits, []);
  assert.equal(result.scannedBytes, 0);
});

test('matched content is never echoed — hits are class names only', async () => {
  const secret = 'AKIAIOSFODNN7EXAMPLE';
  const result = await scanForSecrets(ENC.encode(`aws key ${secret} end`));
  for (const hit of result.hits) {
    assert.equal(typeof hit, 'string');
    assert.ok(!hit.includes('AKIA'), 'hit must not contain matched material');
    assert.ok(!hit.includes(secret));
  }
});

test('scannedBytes respects the cap', async () => {
  const big = new Uint8Array(MAX_SCAN_BYTES + 1024).fill(0x41); // 'A'
  const result = await scanForSecrets(big);
  assert.equal(result.scannedBytes, MAX_SCAN_BYTES);
});

test('format-aware redaction preserves structure and removes credential values', async () => {
  const textInput =
    'OPENAI_API_KEY=sk-1234567890abcdef1234567890abcdef\n' +
    'GITHUB_TOKEN=ghp_abcdefghijklmnopqrstuvwxyz123456\n' +
    'DB_PASSWORD=supersecretpassword_0123456789\n' +
    'NORMAL_VAR=hello-world';
  const { text, result } = redactTextSecrets(textInput);
  assert.equal(result.redacted, true);
  assert.ok(text.includes('OPENAI_API_KEY=[REDACTED:openai_api_key]'));
  assert.ok(text.includes('GITHUB_TOKEN=[REDACTED:github_token]'));
  assert.ok(text.includes('DB_PASSWORD=[REDACTED:credential_assignment]'));
  assert.ok(text.includes('NORMAL_VAR=hello-world'));
  assert.ok(!text.includes('sk-1234567890abcdef'));
  assert.ok(!text.includes('ghp_abcdefghijklmnopqrstuvwxyz123456'));
  assert.ok(!text.includes('supersecretpassword_0123456789'));

  const { obj, result: jsonRes } = redactJSONSecrets({
    apiKey: 'sk-1234567890abcdef1234567890abcdef',
    publicSetting: 'hello',
  });
  assert.equal(jsonRes.redacted, true);
  assert.deepEqual(obj, {
    apiKey: '[REDACTED:openai_api_key]',
    publicSetting: 'hello',
  });

  const uploadRes = await redactUploadContent(
    ENC.encode(
      '{"token":"ghp_abcdefghijklmnopqrstuvwxyz123456","db_password":"supersecretpassword_0123456789","note":"café"}'
    ),
    'application/json',
    'config.json'
  );
  assert.equal(uploadRes.redacted, true);
  const decoded = new TextDecoder().decode(uploadRes.sanitizedContent);
  assert.ok(decoded.includes('[REDACTED:github_token]'));
  assert.ok(decoded.includes('[REDACTED:credential_assignment]'));
  assert.ok(decoded.includes('café'));
  assert.ok(!decoded.includes('ghp_abcdefghijklmnopqrstuvwxyz123456'));
  assert.ok(!decoded.includes('supersecretpassword_0123456789'));
});
