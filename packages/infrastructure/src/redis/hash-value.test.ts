/**
 * Contract for the Redis hash-value shape normalizer.
 *
 * The bug this pins: `@upstash/redis` auto-deserializes JSON-looking hash
 * values, so `hgetall()` returns already-parsed objects, while ioredis returns
 * the raw JSON strings we wrote. Code that called `JSON.parse()` on a hash value
 * unconditionally therefore threw on EVERY Upstash row, and because those loops
 * are wrapped in a per-row `catch` (so one bad row cannot kill the loop) the
 * throw was swallowed and the caller received an empty map — indistinguishable
 * from "nothing is registered".
 *
 * On 2026-09-21 that produced a fleet-wide dispatch outage while 204 registry
 * rows sat in both backends. These assertions are what makes the reader
 * independent of which client is configured, and what makes an unreadable hash
 * report as a READ FAILURE instead of an empty result set.
 *
 * Run: tsx src/redis/hash-value.test.ts
 */
import {
  describeTotalParseFailure,
  isTotalParseFailure,
  parseHashRecord,
  parseHashValue,
} from './hash-value.js';

let pass = 0;
let fail = 0;

function check(name: string, cond: boolean, detail = ''): void {
  if (cond) {
    console.log(`  PASS  ${name}`);
    pass += 1;
  } else {
    console.log(`  FAIL  ${name}${detail ? ` — ${detail}` : ''}`);
    fail += 1;
  }
}

const AGENT = { id: 'tnf-cli-agent', name: 'tnf-cli-agent', isOnline: true };

// ---------------------------------------------------------------------------
// parseHashValue — one value, both client shapes
// ---------------------------------------------------------------------------

const fromIoredis = parseHashValue<typeof AGENT>(JSON.stringify(AGENT));
check(
  'ioredis shape: a raw JSON string is parsed',
  fromIoredis.ok && fromIoredis.value.id === 'tnf-cli-agent'
);

const fromUpstash = parseHashValue<typeof AGENT>(AGENT);
check(
  'upstash shape: an already-parsed object is returned as-is',
  fromUpstash.ok && fromUpstash.value.isOnline === true
);

// The exact pre-fix failure, asserted rather than assumed: JSON.parse on the
// Upstash shape throws, which is what emptied every roster.
let parseThrew = false;
try {
  JSON.parse(AGENT as unknown as string);
} catch {
  parseThrew = true;
}
check('falsifier: JSON.parse() on the upstash shape really does throw', parseThrew);

const scalar = parseHashValue<number>('123');
check('a numeric scalar survives as a number', scalar.ok && scalar.value === 123);

const liveScalar = parseHashValue<boolean>(true);
check('a non-string scalar is returned as-is', liveScalar.ok && liveScalar.value === true);

const nullValue = parseHashValue(null);
check('null is a reported failure, not a throw', !nullValue.ok && /null/.test(nullValue.reason));

const undefinedValue = parseHashValue(undefined);
check('undefined is a reported failure', !undefinedValue.ok);

const emptyString = parseHashValue('');
check('an empty string is a reported failure', !emptyString.ok);

const garbage = parseHashValue('{not json');
check(
  'unparseable text reports why instead of throwing',
  !garbage.ok && /not valid JSON/.test(garbage.reason)
);

// ---------------------------------------------------------------------------
// parseHashRecord — a whole hash, with failures accounted for
// ---------------------------------------------------------------------------

const mixed = parseHashRecord<typeof AGENT>({
  ioredis: JSON.stringify(AGENT),
  upstash: AGENT,
});
check(
  'a hash written by one client and read by the other yields both rows',
  Object.keys(mixed.values).length === 2 && mixed.failures.length === 0 && mixed.total === 2
);

for (const [shape, raw] of [
  ['ioredis', JSON.stringify(AGENT)],
  ['upstash', AGENT],
] as const) {
  const specialField = parseHashRecord<typeof AGENT>(Object.fromEntries([['__proto__', raw]]));
  check(
    `${shape}: __proto__ is retained as an own hash field without changing the prototype`,
    specialField.total === 1 &&
      specialField.failures.length === 0 &&
      Object.entries(specialField.values).length === 1 &&
      Object.hasOwn(specialField.values, '__proto__') &&
      specialField.values['__proto__'].id === AGENT.id &&
      Object.getPrototypeOf(specialField.values) === null
  );
}

const oneBad = parseHashRecord<typeof AGENT>({
  good: JSON.stringify(AGENT),
  bad: '{not json',
});
check(
  'a malformed row is counted, not silently dropped',
  Object.keys(oneBad.values).length === 1 &&
    oneBad.failures.length === 1 &&
    oneBad.failures[0].key === 'bad'
);

check(
  'total is parsed + failed, so an empty values map is never ambiguous',
  oneBad.total === 2 && Object.keys(oneBad.values).length + oneBad.failures.length === oneBad.total
);

const nonRecord = parseHashRecord<typeof AGENT>({ scalar: '123' });
check(
  'a non-record row is rejected as drift rather than passed downstream',
  Object.keys(nonRecord.values).length === 0 &&
    nonRecord.failures.length === 1 &&
    /expected an object/.test(nonRecord.failures[0].reason)
);

const emptyHash = parseHashRecord<typeof AGENT>({});
check(
  'a genuinely empty hash is not a failure',
  emptyHash.total === 0 && emptyHash.failures.length === 0 && !isTotalParseFailure(emptyHash)
);

const nullHash = parseHashRecord<typeof AGENT>(null);
check('a null hash reads as empty, not as a crash', nullHash.total === 0);

// ---------------------------------------------------------------------------
// isTotalParseFailure — the difference between drift and a shape mismatch
// ---------------------------------------------------------------------------

const allBad = parseHashRecord<typeof AGENT>({ a: '{bad', b: '{bad', c: '{bad' });
check('every row unreadable is a total failure', isTotalParseFailure(allBad));
check('a partial failure is NOT a total failure', !isTotalParseFailure(oneBad));
check('an empty hash is NOT a total failure', !isTotalParseFailure(emptyHash));

const diagnostic = describeTotalParseFailure('tnf:agent-registry', allBad);
check(
  'the diagnostic names the hash and the row count',
  diagnostic.includes('tnf:agent-registry') && diagnostic.includes('all 3 field(s)')
);
check(
  'the diagnostic says read failure, NOT empty registry',
  /read failure/.test(diagnostic) && /NOT an empty registry/.test(diagnostic)
);

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail === 0 ? 0 : 1);
