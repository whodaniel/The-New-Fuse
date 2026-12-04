/**
 * Pure helpers for SharedState receipt hash-chain integrity.
 * Kept free of Cloudflare Worker types so Node can unit-test them.
 */

export type ChainReceipt = {
  id: string;
  ts: string;
  prevHash?: string;
  hash?: string;
  [key: string]: unknown;
};

export async function sha256Hex(input: string): Promise<string> {
  const data = new TextEncoder().encode(input);
  const hash = await crypto.subtle.digest('SHA-256', data);
  return [...new Uint8Array(hash)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

/** Digest excludes `hash` so the claim can be verified after the fact. */
export async function receiptContentDigest(receipt: ChainReceipt): Promise<string> {
  const { hash: _omit, ...body } = receipt;
  return sha256Hex(JSON.stringify(body));
}

export type ChainValidation =
  | { ok: true; valid: true; count: number; lastHash?: string }
  | {
      ok: false;
      valid: false;
      error: 'CHAIN_BROKEN' | 'HASH_MISMATCH' | 'PARSE_ERROR';
      index: number;
      expectedPrev?: string;
      actualPrev?: string;
      id?: string;
    };

export async function validateReceiptChain(lines: string[]): Promise<ChainValidation> {
  let expectedPrev: string | undefined = undefined;
  for (let i = 0; i < lines.length; i++) {
    try {
      const rcpt = JSON.parse(lines[i]) as ChainReceipt;
      if (rcpt.prevHash !== expectedPrev) {
        return {
          ok: false,
          valid: false,
          error: 'CHAIN_BROKEN',
          index: i,
          expectedPrev,
          actualPrev: rcpt.prevHash,
        };
      }
      const claimedHash = rcpt.hash;
      const actualHash = await receiptContentDigest(rcpt);
      if (claimedHash !== actualHash) {
        return {
          ok: false,
          valid: false,
          error: 'HASH_MISMATCH',
          index: i,
          id: rcpt.id,
        };
      }
      expectedPrev = claimedHash;
    } catch {
      return { ok: false, valid: false, error: 'PARSE_ERROR', index: i };
    }
  }
  return { ok: true, valid: true, count: lines.length, lastHash: expectedPrev };
}
