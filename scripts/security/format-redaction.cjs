/**
 * Format-aware redaction for mirror/mirrorfs content (Gate 5 completion).
 * 
 * Unlike pattern-based screening which only REJECTS, this module REWRITES
 * sensitive content with [REDACTED:<class>] placeholders, allowing sanitized uploads
 * to proceed.
 */

const zlib = require('node:zlib');
const { SECRET_PATTERNS } = require('./secret-patterns.cjs');

const CREDENTIAL_ASSIGNMENT_PATTERN = SECRET_PATTERNS.find(
  (p) => p.class === 'credential_assignment'
);

/**
 * Redact sensitive patterns in text content, replacing with [REDACTED:<class>] placeholders.
 * Preserves file structure and only replaces the matched secret values.
 */
function redactText(text) {
  let redacted = false;
  const classes = [];
  let resultText = text;

  for (const { class: hitClass, re } of SECRET_PATTERNS) {
    // Ensure regex has global flag for matchAll
    const globalRe = new RegExp(re.source, re.flags + (re.flags.includes('g') ? '' : 'g'));
    
    // For credential_assignment, we need to be more careful - only redact the value
    if (hitClass === 'credential_assignment') {
      // Match against resultText (not original text) so offsets stay valid after prior replacements
      const matches = [...resultText.matchAll(globalRe)];
      for (const match of matches.reverse()) { // reverse to preserve indices
        const fullMatch = match[0];
        // Find the value part (after = or :)
        const valueMatch = fullMatch.match(/[:=]\s*["']?([A-Za-z0-9+/_=-]{24,})/);
        if (valueMatch) {
          const valueStart = match.index + valueMatch.index + valueMatch[0].length - valueMatch[1].length;
          const valueEnd = valueStart + valueMatch[1].length;
          resultText = resultText.slice(0, valueStart) + `[REDACTED:${hitClass}]` + resultText.slice(valueEnd);
          redacted = true;
          if (!classes.includes(hitClass)) classes.push(hitClass);
        }
      }
    } else {
      // For other patterns (API keys, tokens, etc.), replace the entire match
      const newText = resultText.replace(globalRe, `[REDACTED:${hitClass}]`);
      if (newText !== resultText) {
        redacted = true;
        if (!classes.includes(hitClass)) classes.push(hitClass);
        resultText = newText;
      }
    }
  }

  return { text: resultText, result: { redacted, classes, bytesProcessed: text.length } };
}

/**
 * Redact a JSON object recursively, preserving structure.
 */
function redactJSON(obj, path = '') {
  const classes = [];
  let redacted = false;
  let bytesProcessed = 0;

  function process(value, currentPath, keyName = '') {
    if (typeof value === 'string') {
      bytesProcessed += value.length;
      const { text, result } = redactText(value);
      if (result.redacted) {
        redacted = true;
        for (const c of result.classes) if (!classes.includes(c)) classes.push(c);
        return text;
      }
      if (
        keyName &&
        CREDENTIAL_ASSIGNMENT_PATTERN &&
        CREDENTIAL_ASSIGNMENT_PATTERN.re.test(`${keyName}=${value}`)
      ) {
        redacted = true;
        if (!classes.includes('credential_assignment')) classes.push('credential_assignment');
        return '[REDACTED:credential_assignment]';
      }
      return text;
    } else if (Array.isArray(value)) {
      return value.map((v, i) => process(v, `${currentPath}[${i}]`));
    } else if (value && typeof value === 'object') {
      const newObj = {};
      for (const [k, v] of Object.entries(value)) {
        newObj[k] = process(v, `${currentPath}.${k}`, k);
      }
      return newObj;
    }
    return value;
  }

  const newObj = process(obj, path);
  return { obj: newObj, result: { redacted, classes, bytesProcessed } };
}

function isGzipBuffer(buf) {
  return buf.length > 2 && buf[0] === 0x1f && buf[1] === 0x8b;
}

/**
 * Redact content based on detected format.
 */
async function redactContent(content, contentType = '', filename = '') {
  const rawBuffer = Buffer.isBuffer(content) ? content : Buffer.from(content);
  const ct = String(contentType || '').toLowerCase();
  const fn = String(filename || '').toLowerCase();

  // Detect format and apply appropriate redaction
  const isJSON = ct.includes('json') || fn.endsWith('.json');
  const isYAML = ct.includes('yaml') || fn.endsWith('.yaml') || fn.endsWith('.yml');
  const isEnv = fn === '.env' || fn.endsWith('.env') || fn.includes('.env.');
  const isArchive = fn.endsWith('.tar.gz') || fn.endsWith('.tgz') || fn.endsWith('.tar');
  const isGzip = ct.includes('gzip') || fn.endsWith('.gz') || isGzipBuffer(rawBuffer);

  // Fail closed on binary tar/gzip archives instead of running regex over compressed bytes
  // or corrupting binary framing through text re-encoding.
  if (isArchive) {
    throw new Error(
      `format-redaction cannot safely rewrite archive "${filename || 'archive'}"; decompress and redact member files before archiving`
    );
  }

  if (isGzip) {
    const inflated = zlib.gunzipSync(rawBuffer);
    const innerFilename = fn.endsWith('.gz') ? filename.slice(0, -3) : filename;
    const innerContentType = ct.replace(/\+?gzip/g, '').trim();
    const inner = await redactContent(inflated, innerContentType, innerFilename);
    return {
      content: inner.result.redacted ? zlib.gzipSync(inner.content) : rawBuffer,
      result: { ...inner.result, gzipDecompressed: true },
    };
  }

  const text = rawBuffer.toString('utf8');
  let redacted = false;
  const classes = [];
  let bytesProcessed = 0;
  let resultText = text;

  if (isJSON) {
    try {
      const parsed = JSON.parse(text);
      const { obj, result } = redactJSON(parsed);
      resultText = JSON.stringify(obj, null, 2);
      redacted = result.redacted;
      classes.push(...result.classes);
      bytesProcessed = result.bytesProcessed;
    } catch {
      // Fall back to text redaction if JSON parse fails
      const { text: redactedText, result } = redactText(text);
      resultText = redactedText;
      redacted = result.redacted;
      classes.push(...result.classes);
      bytesProcessed = result.bytesProcessed;
    }
  } else if (isYAML || isEnv) {
    // For YAML/env files, use text redaction
    const { text: redactedText, result } = redactText(text);
    resultText = redactedText;
    redacted = result.redacted;
    classes.push(...result.classes);
    bytesProcessed = result.bytesProcessed;
  } else {
    // Generic UTF-8 text - use text redaction
    const { text: redactedText, result } = redactText(text);
    resultText = redactedText;
    redacted = result.redacted;
    classes.push(...result.classes);
    bytesProcessed = result.bytesProcessed;
  }

  return {
    content: redacted ? Buffer.from(resultText, 'utf8') : rawBuffer,
    result: { redacted, classes, bytesProcessed },
  };
}

module.exports = { redactText, redactJSON, redactContent };