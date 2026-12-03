/**
 * Hash-value shape normalization for the Redis backends TNF runs on.
 *
 * TNF reads the same hashes (`tnf:agent-registry`, `tnf:alive:status`, ...)
 * through two different client implementations, and they do NOT agree on the
 * value type:
 *
 *   ioredis          `hgetall()` -> `Record<string, string>`
 *                    the raw JSON text that was written
 *   @upstash/redis   `hgetall()` -> `Record<string, unknown>`
 *                    already deserialized, because the client auto-parses
 *                    JSON-looking values
 *
 * Which client is active is an environment fact (`UPSTASH_REDIS_REST_URL` /
 * `_TOKEN` present or not), not a property of the data. So any code doing
 * `JSON.parse(value)` on a hash value is correct on one backend and throws on
 * the other, and the same input can produce different results on two machines.
 *
 * The failure is invisible by construction. These call sites are almost always
 * wrapped in a per-row `catch` (so one bad row cannot kill the loop), so the
 * throw is swallowed and the caller receives an EMPTY result set — which is
 * indistinguishable from "the registry really is empty". That is how a type
 * mismatch became a fleet-wide dispatch outage on 2026-09-21: `tnf send`
 * answered "no agent registered" for every recipient, and `tnf list` reported
 * `liveCount: 0`, while 204 registry rows sat in both backends.
 *
 * Two rules follow:
 *
 *   1. Never call `JSON.parse()` directly on a hash value. Use
 *      {@link parseHashValue} or {@link parseHashRecord}.
 *   2. Never swallow a parse failure into an empty result without counting it.
 *      Use {@link parseHashRecord} and consult `failures` /
 *      {@link isTotalParseFailure}, so a shape mismatch is reported as a bug
 *      instead of being laundered into "no results".
 *
 * Both rules are enforced statically by
 * `scripts/protocols/redis-hash-shape-guard.cjs`.
 */

/** One hash field that could not be read as JSON. */
export interface HashParseFailure {
  /** Hash field (agent id, task id, ...). */
  key: string;
  /** Why it failed, for the operator-facing diagnostic. */
  reason: string;
}

/** Result of reading a whole hash. */
export interface ParsedHash<T> {
  /** Successfully parsed fields, keyed by hash field name. */
  values: Record<string, T>;
  /** Fields that were present but unreadable. */
  failures: HashParseFailure[];
  /** Total fields seen (parsed + failed). */
  total: number;
}

/** Discriminated result for a single value, so a failure cannot be missed. */
export type HashValueResult<T> = { ok: true; value: T } | { ok: false; reason: string };

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/**
 * Normalize one hash value into its deserialized form.
 *
 * Accepts both client shapes: a JSON string (ioredis) or an already-parsed
 * value (Upstash). Never throws — a failure is returned, not raised, so the
 * caller must decide what an unreadable row means instead of losing it to a
 * bare `catch`.
 *
 * Scalars are returned as-is (a hash field holding `"123"` deserializes to the
 * number 123), because generic cache helpers legitimately store non-records.
 * Callers that require a record must use {@link parseHashRecord}, which adds
 * that check — silently handing a scalar to a registry reader would move the
 * type error downstream instead of reporting it here.
 */
export function parseHashValue<T = Record<string, unknown>>(raw: unknown): HashValueResult<T> {
  if (raw === null || raw === undefined) {
    return { ok: false, reason: 'value is null or undefined' };
  }

  if (typeof raw === 'string') {
    const text = raw.trim();
    if (!text) return { ok: false, reason: 'value is an empty string' };
    try {
      return { ok: true, value: JSON.parse(text) as T };
    } catch (error) {
      const detail = error instanceof Error ? error.message : String(error);
      return { ok: false, reason: `value is not valid JSON (${detail})` };
    }
  }

  // Already deserialized by the client (Upstash path), or a scalar.
  if (typeof raw === 'object' || typeof raw === 'number' || typeof raw === 'boolean') {
    return { ok: true, value: raw as T };
  }

  return { ok: false, reason: `value has unsupported type ${typeof raw}` };
}

/**
 * Read a whole hash, tolerating either client shape and accounting for failures.
 *
 * This is the shape every registry/liveness reader should use: it cannot return
 * a silently-empty result when rows existed but were unreadable. `total` and
 * `failures` are what make that distinction visible.
 */
export function parseHashRecord<T = Record<string, unknown>>(
  raw: Record<string, unknown> | null | undefined
): ParsedHash<T> {
  // Hash field names are data; even __proto__ must remain an own entry.
  const values: Record<string, T> = Object.create(null);
  const failures: HashParseFailure[] = [];
  const entries = Object.entries(raw ?? {});

  for (const [key, value] of entries) {
    const result = parseHashValue<T>(value);
    if (!result.ok) {
      failures.push({ key, reason: result.reason });
    } else if (!isPlainObject(result.value)) {
      // A registry/liveness row that is not a record is data drift, not a
      // usable entry; report it rather than letting it type-error downstream.
      failures.push({ key, reason: `value is ${typeof result.value}, expected an object` });
    } else {
      values[key] = result.value;
    }
  }

  return { values, failures, total: entries.length };
}

/**
 * True when rows existed and EVERY one of them was unreadable.
 *
 * A partially-unreadable hash is data drift; a totally-unreadable hash is a
 * client-shape mismatch (or a corrupt hash), and it must never be reported to
 * an operator or an agent as "nothing is registered". Callers should surface
 * {@link describeTotalParseFailure} instead of an empty roster.
 */
export function isTotalParseFailure(
  result: Pick<ParsedHash<unknown>, 'total' | 'failures'>
): boolean {
  return result.total > 0 && result.failures.length === result.total;
}

/**
 * Operator-facing diagnostic for a totally-unreadable hash.
 *
 * Deliberately says what it is (a read failure) rather than what it looks like
 * (an empty registry), because the look-alike is what hid this bug for as long
 * as it hid it.
 */
export function describeTotalParseFailure(
  hashName: string,
  result: Pick<ParsedHash<unknown>, 'total' | 'failures'>
): string {
  const sample = result.failures[0];
  const detail = sample ? `${sample.key}: ${sample.reason}` : 'no detail';
  return (
    `${hashName}: all ${result.total} field(s) present but unreadable — this is a read failure, ` +
    `NOT an empty registry (first: ${detail}). Likely cause: hash values are being JSON.parse()d ` +
    `directly, so one Redis client shape (ioredis raw string vs @upstash/redis parsed object) ` +
    `throws on every row. Use parseHashValue/parseHashRecord from ` +
    `@the-new-fuse/infrastructure (see scripts/protocols/redis-hash-shape-guard.cjs).`
  );
}
