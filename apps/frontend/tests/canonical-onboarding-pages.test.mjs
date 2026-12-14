import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const source = readFileSync(new URL('../functions/[[path]].js', import.meta.url), 'utf8');
const { onRequest } = await import('data:text/javascript;base64,' + Buffer.from(source).toString('base64'));

test('Pages routes only the exact well-known agent discovery to canonical API', async () => {
  const original = globalThis.fetch;
  const gateway = [];
  const assets = [];
  globalThis.fetch = async (request) => {
    gateway.push(request);
    return new Response(request.method === 'HEAD' ? null : '{"orientation":true}', {
      status: 200, headers: { 'X-TNF-Origin': 'v3', 'Content-Type': 'application/json' },
    });
  };
  const request = (path, method = 'GET') => onRequest({
    request: new Request('https://app.thenewfuse.com' + path, {
      method, headers: { Authorization: 'Bearer synthetic', Cookie: 'synthetic=1' },
    }),
    env: { ASSETS: { fetch: async (req) => { assets.push(new URL(req.url).pathname); return new Response('asset'); } } },
  });
  try {
    const exact = '/.well-known/tnf-agent-onboarding';
    const response = await request(exact);
    assert.equal(response.headers.get('X-TNF-Origin'), 'v3');
    assert.deepEqual(await response.json(), { orientation: true });
    assert.equal((await request(exact, 'HEAD')).body, null);
    assert.equal((await request(exact, 'POST')).status, 405);
    for (const neighbor of ['/.well-known/security.txt', '/.well-known/assetlinks.json', exact + '/other', '/robots.txt']) {
      assert.equal(await (await request(neighbor)).text(), 'asset');
    }
    assert.equal(assets.length, 4);
    assert.equal(gateway.length, 2);
    for (const upstream of gateway) {
      assert.equal(upstream.url, 'https://api.thenewfuse.com/api/onboarding/agent');
      assert.equal(upstream.headers.get('authorization'), null);
      assert.equal(upstream.headers.get('cookie'), null);
    }
  } finally {
    globalThis.fetch = original;
  }
});
