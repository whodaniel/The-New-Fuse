#!/usr/bin/env node
/**
 * Unit tests for scripts/protocols/clnp-sync.cjs (CLNP v1.0 remote common ledger bridge).
 */

'use strict';

const assert = require('node:assert/strict');
const { test } = require('node:test');
const {
  scanFoundersFirewall,
  parseLatestEntryNumber,
  verifyAppendOnly,
  buildLedgerAppend,
} = require('./clnp-sync.cjs');

test('parseLatestEntryNumber extracts highest monotonic entry number', () => {
  const sample = [
    '# Ledger',
    '## 0071 · 2026-12-01T15:54Z · agy',
    '- ok',
    '## 0073 · 2026-12-01T16:47Z · TNF Muse',
    '- ok',
    '## 0074 · 2026-12-01T16:48Z · agy',
    '- ok',
  ].join('\n');
  assert.equal(parseLatestEntryNumber(sample), 74);
  assert.equal(parseLatestEntryNumber('# Empty ledger\n'), 0);
});

test('buildLedgerAppend enforces append-only bytes and monotonic numbering', () => {
  const orig = Buffer.from('## 0074 · 2026-12-01T16:48Z · agy\n- prior line\n', 'utf8');
  const built = buildLedgerAppend(orig, {
    agent: 'agy (Antigravity CLI)',
    body: '- **Scope**: verified sync',
    timestampIso: '2026-12-01T17:10:00.000Z',
  });
  assert.equal(built.prevEntryId, '0074');
  assert.equal(built.entryId, '0075');
  assert.equal(verifyAppendOnly(orig, built.updatedBuf).ok, true);
  assert.ok(built.updatedBuf.toString('utf8').includes('## 0075 · 2026-12-01T17:10Z · agy (Antigravity CLI)'));
});

test('verifyAppendOnly rejects truncation or prior-line edits', () => {
  const orig = Buffer.from('## 0001 · 2026-11-15T20:31Z · TNF Muse\n- seeded\n', 'utf8');
  const modified = Buffer.from('## 0001 · 2026-11-15T20:31Z · TNF Muse\n- EDITED\n', 'utf8');
  assert.equal(verifyAppendOnly(orig, modified).ok, false);
  assert.equal(verifyAppendOnly(orig, orig.subarray(0, 10)).ok, false);
});

test('Founder Firewall blocks secret material before ledger append', () => {
  const fwClean = scanFoundersFirewall('Safe CLNP entry with Drive ID 1c0b_TKOPVs7y3oY-f4tTas5Fl6NQk03y');
  assert.equal(fwClean.ok, true);

  const orig = Buffer.from('## 0001 · 2026-11-15T20:31Z · TNF Muse\n- seeded\n', 'utf8');
  assert.throws(
    () =>
      buildLedgerAppend(orig, {
        agent: 'agy',
        body: 'Leaked token ghp_abcdefghijklmnopqrstuvwxyz123456',
      }),
    /Founder's Firewall blocked/
  );
});
