/**
 * Server-side secret screening and format-aware redaction for mirrored content (Gate 5).
 *
 * The mirror/mirrorfs endpoints historically trusted the client to sanitize
 * snapshots before upload ("Ensure excludes/redaction were applied
 * client-side"). This module is the server-side half of the policy:
 *
 *  - Uploads (PUT /mirrorfs/:runtime, PUT /mirror/:runtime) are scanned for
 *    high-confidence credential material and REJECTED (HTTP 422) when a hit
 *    is found. Nothing is stored on rejection.
 *  - Out-of-band blobs (POST /mirrorfs_ref/:runtime) cannot be scanned here,
 *    so the caller must explicitly attest sanitization and the manifest
 *    records `redactionPolicy: "client-attested"` instead of pretending the
 *    server verified anything.
 *  - Format-aware redaction helpers (`redactTextSecrets`, `redactJSONSecrets`,
 *    `redactUploadContent`) are also exported for callers that explicitly
 *    request sanitization into `[REDACTED:<class>]` placeholders.
 *
 * Scan results only ever name the matched CLASS ("private_key_pem") — the
 * matched content itself is never echoed back or logged.
 */

/** Scan cap: stop after this many decompressed bytes (CPU determinism). */
export const MAX_SCAN_BYTES = 64 * 1024 * 1024;

export type SecretScanHit = {
  /** Match class name only. Never contains matched content. */
  class: string;
};

export type SecretScanResult = {
  /** Distinct match classes found, in pattern order. Empty = clean. */
  hits: string[];
  /** Whether a gzip layer was detected and decompressed before scanning. */
  gzipDecompressed: boolean;
  /** Bytes actually scanned (post-decompression, post-cap). */
  scannedBytes: number;
};

export interface RedactionResult {
  /** Whether any redactions were made */
  redacted: boolean;
  /** Distinct classes of secrets redacted */
  classes: string[];
  /** Sanitized content bytes */
  sanitizedContent: Uint8Array;
  /** Original content size in bytes */
  originalSize: number;
  /** Sanitized content size in bytes */
  sanitizedSize: number;
}

/**
 * High-confidence credential patterns. A match is enough to reject an upload;
 * tuning bar is "false positives must be rare on real filesystem snapshots".
 * The `credential_assignment` class is deliberately looser (medium
 * confidence) — it only fires on 24+ char unbroken values, which real
 * credentials nearly always are.
 */
export { SECRET_PATTERNS } from '../../scripts/security/secret-patterns.cjs';
import { SECRET_PATTERNS } from '../../scripts/security/secret-patterns.cjs';

function scanText(text: string, gzipDecompressed: boolean, scannedBytes: number): SecretScanResult {
  const hits: string[] = [];
  for (const { class: hitClass, re } of SECRET_PATTERNS) {
    if (re.test(text)) hits.push(hitClass);
  }
  return { hits, gzipDecompressed, scannedBytes };
}

function isGzip(bytes: Uint8Array): boolean {
  return bytes.length > 2 && bytes[0] === 0x1f && bytes[1] === 0x8b;
}

/** Byte-preserving decode: latin1 maps every byte to one U+0000–U+00FF char. */
function decodeLatin1(bytes: Uint8Array): string {
  return new TextDecoder('latin1').decode(bytes);
}

async function gunzip(bytes: Uint8Array): Promise<Uint8Array | null> {
  const GS = (globalThis as { DecompressionStream?: typeof DecompressionStream })
    .DecompressionStream;
  if (!GS) return null;
  try {
    const stream = new ReadableStream<BufferSource>({
      start(controller) {
        // Own an ArrayBuffer-backed view; DOM stream inputs exclude shared
        // backing buffers even when callers supply a generic Uint8Array.
        controller.enqueue(new Uint8Array(bytes));
        controller.close();
      },
    }).pipeThrough(new GS('gzip'));
    const out = await new Response(stream).arrayBuffer();
    return new Uint8Array(out);
  } catch {
    return null;
  }
}

/**
 * Scan raw bytes (any content type) for credential material. Gzip payloads
 * are decompressed first when the runtime supports it; if decompression
 * fails, the raw bytes are scanned as-is (a corrupt archive is scannable
 * garbage, not a policy bypass vector — the client gets its upload stored
 * but the manifest records the reduced scan depth).
 */
export async function scanForSecrets(bytes: Uint8Array): Promise<SecretScanResult> {
  if (bytes.length === 0) {
    return { hits: [], gzipDecompressed: false, scannedBytes: 0 };
  }

  if (isGzip(bytes)) {
    const inflated = await gunzip(bytes);
    if (inflated) {
      const capped =
        inflated.length > MAX_SCAN_BYTES ? inflated.subarray(0, MAX_SCAN_BYTES) : inflated;
      const result = scanText(decodeLatin1(capped), true, capped.length);
      // The archive name/metadata outside the compressed stream is tiny but
      // still scannable — check the raw header bytes too for class coverage.
      if (result.hits.length === 0) {
        const raw = scanText(decodeLatin1(bytes.subarray(0, 4096)), true, capped.length);
        if (raw.hits.length > 0) result.hits = raw.hits;
      }
      return result;
    }
  }

  const capped = bytes.length > MAX_SCAN_BYTES ? bytes.subarray(0, MAX_SCAN_BYTES) : bytes;
  return scanText(decodeLatin1(capped), false, capped.length);
}

/**
 * Redact secrets from text content, replacing matched secrets with `[REDACTED:<class>]`.
 */
export function redactTextSecrets(content: string): { text: string; result: RedactionResult } {
  let redacted = false;
  const classes: string[] = [];
  let resultText = content;
  const encoder = new TextEncoder();

  for (const { class: hitClass, re } of SECRET_PATTERNS) {
    const flags = re.flags.includes('g') ? re.flags : `${re.flags}g`;
    const globalRe = new RegExp(re.source, flags);

    if (hitClass === 'credential_assignment') {
      // Match against resultText so offsets remain valid after earlier replacements.
      const matches = [...resultText.matchAll(globalRe)];
      for (const match of matches.reverse()) {
        const fullMatch = match[0];
        const valueMatch = fullMatch.match(/[:=]\s*["']?([A-Za-z0-9+/_=-]{24,})/);
        if (valueMatch && match.index !== undefined && valueMatch.index !== undefined) {
          const valueStart =
            match.index + valueMatch.index + valueMatch[0].length - valueMatch[1].length;
          const valueEnd = valueStart + valueMatch[1].length;
          resultText =
            resultText.slice(0, valueStart) + `[REDACTED:${hitClass}]` + resultText.slice(valueEnd);
          redacted = true;
          if (!classes.includes(hitClass)) classes.push(hitClass);
        }
      }
    } else {
      const newText = resultText.replace(globalRe, `[REDACTED:${hitClass}]`);
      if (newText !== resultText) {
        redacted = true;
        if (!classes.includes(hitClass)) classes.push(hitClass);
        resultText = newText;
      }
    }
  }

  const sanitizedContent = encoder.encode(resultText);
  return {
    text: resultText,
    result: {
      redacted,
      classes,
      sanitizedContent,
      originalSize: encoder.encode(content).length,
      sanitizedSize: sanitizedContent.length,
    },
  };
}

/**
 * Redact secrets from a JSON value recursively while preserving structure.
 */
export function redactJSONSecrets(obj: unknown): { obj: unknown; result: RedactionResult } {
  const classes: string[] = [];
  let redacted = false;
  let originalSize = 0;
  const credentialAssignmentPattern = SECRET_PATTERNS.find(
    (p) => p.class === 'credential_assignment'
  );

  function processValue(value: unknown, keyName = ''): unknown {
    if (typeof value === 'string') {
      originalSize += value.length;
      const { text, result } = redactTextSecrets(value);
      if (result.redacted) {
        redacted = true;
        for (const c of result.classes) {
          if (!classes.includes(c)) classes.push(c);
        }
        return text;
      }
      if (
        keyName &&
        credentialAssignmentPattern &&
        credentialAssignmentPattern.re.test(`${keyName}=${value}`)
      ) {
        redacted = true;
        if (!classes.includes('credential_assignment')) classes.push('credential_assignment');
        return '[REDACTED:credential_assignment]';
      }
      return text;
    }
    if (Array.isArray(value)) {
      return value.map((v) => processValue(v));
    }
    if (value && typeof value === 'object') {
      const newObj: Record<string, unknown> = {};
      for (const [k, v] of Object.entries(value)) {
        newObj[k] = processValue(v, k);
      }
      return newObj;
    }
    return value;
  }

  const newObj = processValue(obj);
  const sanitizedContent = new TextEncoder().encode(JSON.stringify(newObj, null, 2));
  return {
    obj: newObj,
    result: {
      redacted,
      classes,
      sanitizedContent,
      originalSize,
      sanitizedSize: sanitizedContent.length,
    },
  };
}

/**
 * Format-aware upload redaction helper for JSON, YAML, env, and generic text payloads.
 */
export async function redactUploadContent(
  content: Uint8Array,
  contentType: string,
  filename: string
): Promise<RedactionResult> {
  const text = new TextDecoder('utf-8').decode(content);
  const isJSON = contentType.includes('json') || filename.endsWith('.json');

  if (isJSON) {
    try {
      const parsed = JSON.parse(text);
      const { result } = redactJSONSecrets(parsed);
      return {
        ...result,
        originalSize: content.length,
      };
    } catch {
      // Fall back to text redaction if JSON parse fails.
    }
  }

  const { result } = redactTextSecrets(text);
  return {
    ...result,
    originalSize: content.length,
  };
}
