import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';

const LOOPBACK_HOSTS = new Set(['localhost', '127.0.0.1', '::1', '[::1]']);

function parseEnvValue(rawValue: string): string {
  const value = rawValue.trim();
  if (
    (value.startsWith('"') && value.endsWith('"')) ||
    (value.startsWith("'") && value.endsWith("'"))
  ) {
    return value.slice(1, -1);
  }
  return value;
}

export function isLoopbackLedgerUrl(targetUrl?: string): boolean {
  if (!targetUrl) return true;
  try {
    const parsed = new URL(targetUrl);
    return LOOPBACK_HOSTS.has(parsed.hostname.toLowerCase());
  } catch {
    return false;
  }
}

function readLocalInternalSecret(): string | undefined {
  const home = process.env.HOME || os.homedir();
  const candidates = [
    path.join(home, '.tnf', 'secrets', 'internal-ingest.env'),
    path.join(home, '.tnf', 'credentials.env'),
    path.join(home, '.tnf.local.env'),
  ];

  for (const filePath of candidates) {
    try {
      if (!fs.existsSync(filePath)) continue;
      for (const rawLine of fs.readFileSync(filePath, 'utf8').split(/\r?\n/)) {
        const trimmed = rawLine.trim();
        if (!trimmed || trimmed.startsWith('#')) continue;
        const normalized = trimmed.startsWith('export ')
          ? trimmed.slice('export '.length).trim()
          : trimmed;
        const eq = normalized.indexOf('=');
        if (eq <= 0) continue;
        const key = normalized.slice(0, eq).trim();
        if (key !== 'TNF_INTERNAL_INGEST_SECRET' && key !== 'UNIFIED_LEDGER_INTERNAL_SECRET') {
          continue;
        }
        const value = parseEnvValue(normalized.slice(eq + 1));
        if (value.length > 0) {
          return value;
        }
      }
    } catch {
      // Ignore unreadable optional local secret files.
    }
  }

  return undefined;
}

/**
 * Resolve the shared internal secret for TNF service-to-service calls to
 * Unified Ledger internal endpoints. Explicit env vars always win; local
 * `~/.tnf` secret files are consulted only for loopback targets.
 */
export function resolveInternalIngestSecret(targetUrl?: string): string | undefined {
  const fromEnv =
    process.env.TNF_INTERNAL_INGEST_SECRET || process.env.UNIFIED_LEDGER_INTERNAL_SECRET;
  const trimmedEnv = typeof fromEnv === 'string' ? fromEnv.trim() : '';
  if (trimmedEnv.length > 0) {
    return trimmedEnv;
  }
  if (!isLoopbackLedgerUrl(targetUrl)) {
    return undefined;
  }
  return readLocalInternalSecret();
}

export function buildInternalLedgerHeaders(
  baseHeaders: Record<string, string> = {},
  targetUrl?: string
): Record<string, string> {
  const headers: Record<string, string> = { ...baseHeaders };
  const secret = resolveInternalIngestSecret(targetUrl);
  if (secret) {
    headers['x-tnf-internal-secret'] = secret;
  }
  return headers;
}
