import assert from 'node:assert/strict';
import { test } from 'node:test';
import { authorized, type AuthEnv } from './authorized.ts';

const namespace = `v3-cf-${'a'.repeat(64)}`;
const other = `v3-cf-${'b'.repeat(64)}`;
const runtime = `${namespace}-12345678-1234-4234-8234-123456789abc`;
const claim = `v3-cf-attempt:${'c'.repeat(64)}`;
const scope = 'v3-context-fabric-persistence-attempt';
const env: AuthEnv = {
  SHAREDSTATE_AUTH_TOKEN: 'legacy-secret-fixture',
  V3_CONTEXT_AUTH_TOKEN: 'secondary-secret-fixture',
  V3_CONTEXT_ALLOWED_NAMESPACES: JSON.stringify([namespace]),
  V3_CONTEXT_ALLOWED_CLAIMS: JSON.stringify([claim]),
};
function request(route: string, method = 'GET', body?: string, token = env.V3_CONTEXT_AUTH_TOKEN) {
  return new Request(`https://sharedstate.example.invalid${route}`, {
    method,
    headers: { 'x-auth-token': token!, 'content-type': 'application/json' },
    ...(body === undefined ? {} : { body }),
  });
}

test('legacy x-auth-token and absent-primary local runtime behavior remain exact', async () => {
  for (const method of ['GET', 'POST', 'PUT', 'DELETE'])
    assert.equal(
      await authorized(
        request(
          '/arbitrary/admin?anything=1',
          method,
          method === 'GET' ? undefined : 'not-json',
          env.SHAREDSTATE_AUTH_TOKEN
        ),
        env,
        false
      ),
      true
    );
  assert.equal(await authorized(request('/deposit', 'POST', '{}', 'wrong'), env, true), false);
  assert.equal(
    await authorized(
      request('/deposit', 'POST', '{}', 'wrong'),
      { ...env, SHAREDSTATE_AUTH_TOKEN: undefined },
      true
    ),
    true
  );
  assert.equal(
    await authorized(
      request('/deposit', 'POST', '{}', 'wrong'),
      { ...env, SHAREDSTATE_AUTH_TOKEN: undefined },
      false
    ),
    false
  );
  const bearer = new Request('https://sharedstate.example.invalid/context/x', {
    headers: { authorization: `Bearer ${env.SHAREDSTATE_AUTH_TOKEN}` },
  });
  assert.equal(await authorized(bearer, env, false), false);
});

test('secondary admits only the exact scoped routes and preserves bodies for the Worker', async () => {
  assert.equal(await authorized(request(`/context/${runtime}?inline=1`), env, false), true);
  const mirror = request(
    `/mirror/${runtime}`,
    'PUT',
    JSON.stringify({ contextPack: { value: 'safe fixture' } })
  );
  assert.equal(await authorized(mirror, env, false), true);
  assert.equal(mirror.bodyUsed, false);
  assert.deepEqual(await mirror.json(), { contextPack: { value: 'safe fixture' } });
  const claimRequest = request(
    '/idempotency/claim',
    'POST',
    JSON.stringify({ requestId: claim, scope })
  );
  assert.equal(await authorized(claimRequest, env, false), true);
  assert.deepEqual(await claimRequest.json(), { requestId: claim, scope });
  assert.equal(
    await authorized(
      request(`/context/${runtime}?inline=1`),
      { ...env, SHAREDSTATE_AUTH_TOKEN: undefined },
      false
    ),
    true
  );
});

test('secondary denies admin, legacy surfaces, arbitrary namespaces, encoded slashes and query/method escapes', async () => {
  for (const [route, method] of [
    ['/withdraw', 'POST'],
    ['/deposit', 'POST'],
    ['/admin', 'GET'],
    ['/seq/status', 'GET'],
    [`/context/${other}-12345678-1234-4234-8234-123456789abc?inline=1`, 'GET'],
    [`/context/${namespace}?inline=1`, 'GET'],
    [`/context/${runtime}/more?inline=1`, 'GET'],
    [`/context/${runtime}%2fmore?inline=1`, 'GET'],
    [`/context/${runtime.replace('v3-cf', 'v3%2dcf')}?inline=1`, 'GET'],
    [`/context/${runtime}`, 'GET'],
    [`/context/${runtime}?inline=0`, 'GET'],
    [`/context/${runtime}?inline=%31`, 'GET'],
    [`/context/${runtime}?inline=1&admin=1`, 'GET'],
    [`/context/${runtime}?inline=1&inline=1`, 'GET'],
    [`/context/${runtime}?inline=1#fragment`, 'GET'],
    [`/context/${runtime}?inline=1#`, 'GET'],
    [`/context/${runtime}?inline=1`, 'HEAD'],
    [`/context/${runtime}?inline=1`, 'DELETE'],
    [`/mirror/${runtime}`, 'POST'],
    [`/mirror/${runtime}?inline=1`, 'PUT'],
    [`/mirror/${runtime}?`, 'PUT'],
    ['/idempotency/claim?scope=admin', 'POST'],
    ['/idempotency/claim', 'PUT'],
  ])
    assert.equal(
      await authorized(
        request(route!, method!, ['POST', 'PUT'].includes(method!) ? '{}' : undefined),
        env,
        false
      ),
      false,
      route
    );
  for (const body of [
    { requestId: claim, scope: 'admin' },
    { requestId: `v3-cf-attempt:${'d'.repeat(64)}`, scope },
    { requestId: `${claim} `, scope },
    { requestId: claim, scope, extra: 'escape' },
    [],
    null,
  ])
    assert.equal(
      await authorized(request('/idempotency/claim', 'POST', JSON.stringify(body)), env, false),
      false
    );
});

test('missing, malformed, excessive or noncanonical allowlists fail closed', async () => {
  for (const name of ['V3_CONTEXT_ALLOWED_NAMESPACES', 'V3_CONTEXT_ALLOWED_CLAIMS'] as const) {
    const value = name === 'V3_CONTEXT_ALLOWED_NAMESPACES' ? namespace : claim;
    for (const malformed of [
      undefined,
      '',
      'not-json',
      '{}',
      'null',
      '[]',
      JSON.stringify([123]),
      JSON.stringify([`${value} `]),
      JSON.stringify([value, value]),
      JSON.stringify(
        Array.from({ length: 17 }, (_, i) =>
          name === 'V3_CONTEXT_ALLOWED_NAMESPACES'
            ? `v3-cf-${i.toString(16).padStart(64, '0')}`
            : `v3-cf-attempt:${i.toString(16).padStart(64, '0')}`
        )
      ),
      ' '.repeat(4097) + JSON.stringify([value]),
    ])
      assert.equal(
        await authorized(
          request(`/context/${runtime}?inline=1`),
          { ...env, [name]: malformed },
          false
        ),
        false
      );
  }
});

test('actual UTF-8 bytes and streamed content enforce bounds regardless of Content-Length', async () => {
  const route = `/mirror/${runtime}`;
  assert.equal(await authorized(request(route, 'PUT', 'x'.repeat(256 * 1024)), env, false), true);
  assert.equal(
    await authorized(request(route, 'PUT', 'x'.repeat(256 * 1024 + 1)), env, false),
    false
  );
  assert.equal(await authorized(request(route, 'PUT', '雪'.repeat(100000)), env, false), false);
  const oversizeClaim = JSON.stringify({ requestId: claim, scope }) + ' '.repeat(4096);
  assert.equal(
    await authorized(request('/idempotency/claim', 'POST', oversizeClaim), env, false),
    false
  );
  const streamed = new Request(`https://sharedstate.example.invalid${route}`, {
    method: 'PUT',
    headers: {
      'x-auth-token': env.V3_CONTEXT_AUTH_TOKEN!,
      'content-type': 'application/json',
      'content-length': '1',
    },
    body: new ReadableStream({
      start(controller) {
        controller.enqueue(new Uint8Array(256 * 1024));
        controller.enqueue(new Uint8Array(1));
        controller.close();
      },
    }),
    duplex: 'half',
  } as RequestInit);
  assert.equal(await authorized(streamed, env, false), false);
  const malformed = request('/idempotency/claim', 'POST', 'not-json');
  assert.equal(await authorized(malformed, env, false), false);
  const malformedUtf8 = new Request('https://sharedstate.example.invalid/idempotency/claim', {
    method: 'POST',
    headers: { 'x-auth-token': env.V3_CONTEXT_AUTH_TOKEN!, 'content-type': 'application/json' },
    body: new Uint8Array([0xff]),
  });
  assert.equal(await authorized(malformedUtf8, env, false), false);
});
