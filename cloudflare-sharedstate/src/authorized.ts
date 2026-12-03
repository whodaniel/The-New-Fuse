export interface AuthEnv {
  SHAREDSTATE_AUTH_TOKEN?: string;
  V3_CONTEXT_AUTH_TOKEN?: string;
  V3_CONTEXT_ALLOWED_NAMESPACES?: string;
  V3_CONTEXT_ALLOWED_CLAIMS?: string;
}

const NAMESPACE = /^v3-cf-[a-f0-9]{64}$/;
const CLAIM = /^v3-cf-attempt:[a-f0-9]{64}$/;
const UUID = '[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}';
const RUNTIME = new RegExp(`^/(context|mirror)/(v3-cf-[a-f0-9]{64})-${UUID}$`);
const SCOPE = 'v3-context-fabric-persistence-attempt';

function allowlist(raw: string | undefined, pattern: RegExp): Set<string> | null {
  if (!raw || new TextEncoder().encode(raw).byteLength > 4096) return null;
  try {
    const list: unknown = JSON.parse(raw);
    if (
      !Array.isArray(list) ||
      list.length === 0 ||
      list.length > 16 ||
      list.some((value) => typeof value !== 'string' || !pattern.test(value)) ||
      new Set(list).size !== list.length
    )
      return null;
    return new Set(list as string[]);
  } catch {
    return null;
  }
}

/** Clone once; retain the original stream for the existing route consumer. */
async function boundedBody(req: Request, maximum: number): Promise<Uint8Array | null> {
  const declared = req.headers.get('content-length');
  if (declared !== null && (!/^(0|[1-9][0-9]*)$/.test(declared) || Number(declared) > maximum))
    return null;
  const clone = req.clone();
  if (!clone.body) return new Uint8Array();
  const reader = clone.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > maximum) {
        // A cloned Request tees the body. Awaiting cancellation can deadlock
        // until the untouched consumer branch also cancels or drains.
        void reader.cancel().catch(() => {});
        return null;
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }
  const body = new Uint8Array(size);
  let offset = 0;
  for (const chunk of chunks) {
    body.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return body;
}

/** Preserve the primary credential and local dev contract; secondary authority
 * is confined to explicitly configured V3 context runtimes and claim IDs.
 */
export async function authorized(
  req: Request,
  env: AuthEnv,
  localRuntime: boolean
): Promise<boolean> {
  if (!env.SHAREDSTATE_AUTH_TOKEN && localRuntime) return true;
  const token = req.headers.get('x-auth-token');
  if (env.SHAREDSTATE_AUTH_TOKEN && token === env.SHAREDSTATE_AUTH_TOKEN) return true;
  if (!env.V3_CONTEXT_AUTH_TOKEN || token !== env.V3_CONTEXT_AUTH_TOKEN) return false;

  const namespaces = allowlist(env.V3_CONTEXT_ALLOWED_NAMESPACES, NAMESPACE);
  const claims = allowlist(env.V3_CONTEXT_ALLOWED_CLAIMS, CLAIM);
  if (!namespaces || !claims) return false;
  try {
    const url = new URL(req.url);
    if (req.url.includes('#') || url.pathname.includes('%')) return false;
    const runtime = url.pathname.match(RUNTIME);
    if (runtime && namespaces.has(runtime[2]!)) {
      if (runtime[1] === 'context')
        return req.method === 'GET' && url.search === '?inline=1' && req.body === null;
      if (req.method !== 'PUT' || req.url.includes('?')) return false;
      if (req.headers.get('content-type')?.split(';')[0]?.trim() !== 'application/json')
        return false;
      return (await boundedBody(req, 256 * 1024)) !== null;
    }
    if (
      url.pathname !== '/idempotency/claim' ||
      req.method !== 'POST' ||
      req.url.includes('?') ||
      req.headers.get('content-type')?.split(';')[0]?.trim() !== 'application/json'
    )
      return false;
    const bytes = await boundedBody(req, 4 * 1024);
    if (!bytes) return false;
    const text = new TextDecoder().decode(bytes);
    const encoded = new TextEncoder().encode(text);
    if (encoded.length !== bytes.length || encoded.some((value, index) => value !== bytes[index]))
      return false;
    const body: unknown = JSON.parse(text);
    if (!body || typeof body !== 'object' || Array.isArray(body)) return false;
    const value = body as Record<string, unknown>;
    return (
      Object.keys(value).length === 2 &&
      typeof value.requestId === 'string' &&
      claims.has(value.requestId) &&
      value.scope === SCOPE
    );
  } catch {
    return false;
  }
}
