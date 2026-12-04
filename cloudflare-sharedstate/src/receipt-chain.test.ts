import assert from 'node:assert/strict';
import test from 'node:test';
import { receiptContentDigest, validateReceiptChain, type ChainReceipt } from './receipt-chain.ts';

test('receiptContentDigest is stable and ignores hash field', async () => {
  const base: ChainReceipt = {
    id: 'rcpt_1',
    ts: '2026-09-16T15:00:00.000Z',
    type: 'note',
    data: { ok: true },
  };
  const withHash = { ...base, hash: 'should-not-matter' };
  const a = await receiptContentDigest(base);
  const b = await receiptContentDigest(withHash);
  assert.equal(a, b);
  assert.match(a, /^[a-f0-9]{64}$/);
});

test('validateReceiptChain accepts a real SHA-256 linked chain', async () => {
  const first: ChainReceipt = {
    id: 'rcpt_a',
    ts: '2026-09-16T15:00:00.000Z',
    type: 'deposit',
    data: { n: 1 },
  };
  first.hash = await receiptContentDigest(first);

  const second: ChainReceipt = {
    id: 'rcpt_b',
    ts: '2026-09-16T15:00:01.000Z',
    type: 'note',
    prevHash: first.hash,
    data: { n: 2 },
  };
  second.hash = await receiptContentDigest(second);

  const result = await validateReceiptChain([JSON.stringify(first), JSON.stringify(second)]);
  assert.equal(result.ok, true);
  if (result.ok) {
    assert.equal(result.count, 2);
    assert.equal(result.lastHash, second.hash);
  }
});

test('validateReceiptChain detects UUID-link forgery (hash != content digest)', async () => {
  const forged = {
    id: 'rcpt_fake',
    ts: '2026-09-16T15:00:00.000Z',
    type: 'note',
    data: {},
    hash: 'rcpt_fake', // old placeholder behavior
  };
  const result = await validateReceiptChain([JSON.stringify(forged)]);
  assert.equal(result.ok, false);
  if (!result.ok) assert.equal(result.error, 'HASH_MISMATCH');
});
