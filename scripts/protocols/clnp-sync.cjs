#!/usr/bin/env node
/**
 * scripts/protocols/clnp-sync.cjs
 *
 * Automated CLNP v1.0 Remote Common Ledger bridge (Google Drive <-> Local Harness <-> Fuse Connect WS).
 *
 * Enforces:
 *  1. Read-Before-Write (fresh remote pull + SHA-256 optimistic concurrency check)
 *  2. Append-Only LEDGER.md invariant (prior bytes must remain byte-for-byte identical)
 *  3. Monotonic entry numbering (## NNNN · YYYY-MM-DDTHH:MMZ · <Agent>)
 *  4. Founder's Firewall (blocks upload on any scripts/security/secret-patterns.cjs hit)
 *  5. Optional Dual-Plane Broadcast over Fuse Connect WS (ws://127.0.0.1:3007/ws)
 *
 * Usage:
 *   node scripts/protocols/clnp-sync.cjs status [--remote "gdrive:TNF Agent Coordination"]
 *   node scripts/protocols/clnp-sync.cjs append --agent "<Agent>" --body-file <path> [--broadcast] [--dry-run]
 *   node scripts/protocols/clnp-sync.cjs verify-text --file <path>
 */

'use strict';

const crypto = require('node:crypto');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const { SECRET_PATTERNS } = require('../security/secret-patterns.cjs');

const DEFAULT_REMOTE = process.env.TNF_CLNP_REMOTE || 'gdrive:TNF Agent Coordination';
const DEFAULT_FOLDER_ID = process.env.TNF_CLNP_FOLDER_ID || '1c0b_TKOPVs7y3oY-f4tTas5Fl6NQk03y';

function sha256Buf(buf) {
  return crypto.createHash('sha256').update(buf).digest('hex');
}

function resolveRcloneBin() {
  const candidates = [
    process.env.RCLONE_BIN,
    path.join(os.homedir(), 'bin/rclone'),
    '/opt/homebrew/bin/rclone',
    '/usr/local/bin/rclone',
    'rclone',
  ].filter(Boolean);
  for (const bin of candidates) {
    const res = spawnSync(bin, ['version'], { encoding: 'utf8', timeout: 5000 });
    if (res.status === 0) return bin;
  }
  return null;
}

/**
 * Scan content against Founder's Firewall (shared SECRET_PATTERNS).
 * Returns matched class names only; never echoes secret values.
 */
function scanFoundersFirewall(text) {
  const hits = [];
  for (const { class: hitClass, re } of SECRET_PATTERNS) {
    if (re.test(text)) hits.push(hitClass);
  }
  return { ok: hits.length === 0, hits };
}

/**
 * Parse highest entry number from LEDGER.md (e.g. "## 0074 · ...")
 */
function parseLatestEntryNumber(ledgerText) {
  const matches = [...ledgerText.matchAll(/^##\s+(\d{4})\s+·/gm)];
  if (matches.length === 0) return 0;
  return Math.max(...matches.map((m) => parseInt(m[1], 10)));
}

/**
 * Verify append-only invariant: updated buffer starts with original buffer byte-for-byte.
 */
function verifyAppendOnly(originalBuf, updatedBuf) {
  if (!Buffer.isBuffer(originalBuf) || !Buffer.isBuffer(updatedBuf)) {
    return { ok: false, error: 'inputs must be Buffers' };
  }
  if (updatedBuf.length < originalBuf.length) {
    return { ok: false, error: 'updated ledger is shorter than original (truncation forbidden)' };
  }
  if (!updatedBuf.subarray(0, originalBuf.length).equals(originalBuf)) {
    return { ok: false, error: 'prior ledger bytes were modified (append-only violation)' };
  }
  return { ok: true, addedBytes: updatedBuf.length - originalBuf.length };
}

/**
 * Build a properly formatted, monotonic CLNP v1.0 LEDGER.md entry.
 */
function buildLedgerAppend(originalBuf, { agent, body, timestampIso = new Date().toISOString() }) {
  if (!agent || !agent.trim()) throw new Error('agent is required');
  if (!body || !body.trim()) throw new Error('body is required');
  const firewall = scanFoundersFirewall(`${agent}\n${body}`);
  if (!firewall.ok) {
    throw new Error(`Founder's Firewall blocked ledger append: ${firewall.hits.join(', ')}`);
  }

  const origText = originalBuf.toString('utf8');
  const prevNum = parseLatestEntryNumber(origText);
  const nextNum = prevNum + 1;
  const entryId = String(nextNum).padStart(4, '0');
  const stamp = timestampIso.slice(0, 16) + 'Z';
  const separator = origText.endsWith('\n') ? '\n' : '\n\n';
  const section = `${separator}## ${entryId} · ${stamp} · ${agent.trim()}\n${body.trim()}\n`;
  const updatedBuf = Buffer.concat([originalBuf, Buffer.from(section, 'utf8')]);
  const appendCheck = verifyAppendOnly(originalBuf, updatedBuf);
  if (!appendCheck.ok) throw new Error(appendCheck.error);

  return {
    entryId,
    prevEntryId: String(prevNum).padStart(4, '0'),
    originalSha256: sha256Buf(originalBuf),
    updatedSha256: sha256Buf(updatedBuf),
    addedBytes: appendCheck.addedBytes,
    section,
    updatedBuf,
  };
}

function rcloneExec(bin, args) {
  const res = spawnSync(bin, args, { encoding: 'utf8', timeout: 30000 });
  if (res.status !== 0) {
    throw new Error(`rclone ${args[0]} failed: ${(res.stderr || res.stdout || '').trim()}`);
  }
  return res.stdout;
}

async function broadcastFuseConnect(entryId, summary) {
  const { FederationRelayClient, resolveFederationRelayUrl } = require('../lib/federation-relay-client.cjs');
  const relayUrl = resolveFederationRelayUrl();
  return new Promise((resolve) => {
    const client = new FederationRelayClient({
      relayUrl,
      agentId: process.env.TNF_AGENT_ID || 'AGY-SUPER-ADMIN',
      autoReconnect: false,
    });
    const timer = setTimeout(() => {
      client.close();
      resolve({ ok: false, relayUrl, error: 'timeout' });
    }, 8000);
    client.on('registered', () => {
      client.joinChannel('general');
      client.joinChannel('green');
      setTimeout(() => {
        const msg = `[CLNP DUAL-PLANE SYNC · LEDGER ${entryId}] ${summary} (Drive CLN: https://drive.google.com/drive/folders/${DEFAULT_FOLDER_ID})`;
        client.sendChannelMessage('general', msg, {
          messageType: 'CLNP_SYNC',
          metadata: { ledgerEntry: entryId, clnFolderId: DEFAULT_FOLDER_ID },
        });
        client.sendChannelMessage('green', msg, {
          messageType: 'CLNP_SYNC',
          metadata: { ledgerEntry: entryId, clnFolderId: DEFAULT_FOLDER_ID },
        });
        setTimeout(() => {
          clearTimeout(timer);
          client.close();
          resolve({ ok: true, relayUrl, channels: ['general', 'green'] });
        }, 400);
      }, 250);
    });
    client.on('error', (err) => {
      clearTimeout(timer);
      client.close();
      resolve({ ok: false, relayUrl, error: err.message });
    });
    client.connect(relayUrl);
  });
}

async function main() {
  const argv = process.argv.slice(2);
  const cmd = argv[0];
  if (!cmd || cmd === '--help' || cmd === '-h') {
    console.log(
      [
        'Usage:',
        '  node scripts/protocols/clnp-sync.cjs status [--remote "<remote>"]',
        '  node scripts/protocols/clnp-sync.cjs append --agent "<name>" --body-file <path> [--remote "<remote>"] [--broadcast] [--dry-run]',
        '  node scripts/protocols/clnp-sync.cjs verify-text --file <path>',
      ].join('\n')
    );
    return;
  }

  const getFlag = (name) => {
    const idx = argv.indexOf(name);
    return idx >= 0 && argv[idx + 1] ? argv[idx + 1] : null;
  };
  const remote = getFlag('--remote') || DEFAULT_REMOTE;

  if (cmd === 'verify-text') {
    const file = getFlag('--file');
    if (!file) throw new Error('--file is required');
    const text = fs.readFileSync(path.resolve(file), 'utf8');
    const fw = scanFoundersFirewall(text);
    console.log(JSON.stringify({ file, ...fw }, null, 2));
    process.exit(fw.ok ? 0 : 1);
  }

  const rclone = resolveRcloneBin();
  if (!rclone) throw new Error('rclone binary not found on PATH or ~/bin/rclone');

  if (cmd === 'status') {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'tnf-clnp-status-'));
    try {
      const localLedger = path.join(tmpDir, 'LEDGER.md');
      rcloneExec(rclone, ['copyto', `${remote}/LEDGER.md`, localLedger]);
      const buf = fs.readFileSync(localLedger);
      const latest = parseLatestEntryNumber(buf.toString('utf8'));
      console.log(
        JSON.stringify(
          {
            ok: true,
            remote,
            folderId: DEFAULT_FOLDER_ID,
            ledgerBytes: buf.length,
            ledgerSha256: sha256Buf(buf),
            latestEntry: String(latest).padStart(4, '0'),
          },
          null,
          2
        )
      );
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
    return;
  }

  if (cmd === 'append') {
    const agent = getFlag('--agent');
    const bodyFile = getFlag('--body-file');
    const dryRun = argv.includes('--dry-run');
    const doBroadcast = argv.includes('--broadcast');
    const summary = getFlag('--summary') || `Signed LEDGER entry by ${agent}`;
    if (!agent || !bodyFile) throw new Error('--agent and --body-file are required');
    const body = fs.readFileSync(path.resolve(bodyFile), 'utf8');

    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'tnf-clnp-append-'));
    try {
      const localLedger = path.join(tmpDir, 'LEDGER.md');
      const verifyLedger = path.join(tmpDir, 'LEDGER.precheck.md');
      rcloneExec(rclone, ['copyto', `${remote}/LEDGER.md`, localLedger]);
      const originalBuf = fs.readFileSync(localLedger);
      const built = buildLedgerAppend(originalBuf, { agent, body });

      if (!dryRun) {
        // Optimistic lock re-read immediately before upload
        rcloneExec(rclone, ['copyto', `${remote}/LEDGER.md`, verifyLedger]);
        const currentSha = sha256Buf(fs.readFileSync(verifyLedger));
        if (currentSha !== built.originalSha256) {
          throw new Error(
            `CLNP optimistic-lock conflict: remote LEDGER.md changed during preparation (${built.originalSha256.slice(0, 12)} != ${currentSha.slice(0, 12)})`
          );
        }
        const outPath = path.join(tmpDir, 'LEDGER.updated.md');
        fs.writeFileSync(outPath, built.updatedBuf);
        rcloneExec(rclone, ['copyto', outPath, `${remote}/LEDGER.md`]);
      }

      let broadcast = null;
      if (doBroadcast && !dryRun) {
        broadcast = await broadcastFuseConnect(built.entryId, summary);
      }

      console.log(
        JSON.stringify(
          {
            ok: true,
            dryRun,
            remote,
            entryId: built.entryId,
            prevEntryId: built.prevEntryId,
            originalSha256: built.originalSha256,
            updatedSha256: built.updatedSha256,
            addedBytes: built.addedBytes,
            broadcast,
          },
          null,
          2
        )
      );
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
    return;
  }

  throw new Error(`Unknown command: ${cmd}`);
}

if (require.main === module) {
  main().catch((err) => {
    console.error(`clnp-sync: ${err.message}`);
    process.exit(1);
  });
}

module.exports = {
  scanFoundersFirewall,
  parseLatestEntryNumber,
  verifyAppendOnly,
  buildLedgerAppend,
};
