/** Shared credential patterns for mirrors and outbound critic evidence. */
const SECRET_PATTERNS = [
  { class: 'private_key_pem', re: /-----BEGIN [A-Z0-9 ]*PRIVATE KEY-----/ },
  { class: 'aws_access_key_id', re: /\bAKIA[0-9A-Z]{16}\b/ },
  { class: 'slack_token', re: /\bxox[abprs]-[0-9A-Za-z-]{10,}\b/ },
  { class: 'anthropic_api_key', re: /\bsk-ant-[0-9A-Za-z_-]{20,}\b/ },
  { class: 'openai_api_key', re: /\bsk-(proj-)?[0-9A-Za-z_-]{20,}\b/ },
  { class: 'github_token', re: /\bgh[pousr]_[0-9A-Za-z]{30,}\b/ },
  { class: 'google_api_key', re: /\bAIza[0-9A-Za-z_-]{30,}\b/ },
  { class: 'stripe_secret_key', re: /\b[sr]k_(?:live|test)_[0-9A-Za-z]{16,}\b/ },
  { class: 'npm_token', re: /\bnpm_[0-9A-Za-z]{30,}\b/ },
  { class: 'jwt', re: /\beyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\b/ },
  { class: 'service_account_json', re: /"private_key"\s*:/ },
  {
    class: 'credential_assignment',
    // Boundary is any non-alphanumeric char so snake_case_field_names match:
    // \b alone fails between "_" and the key word.
    // Added 'i' flag for case-insensitive matching of key names
    re: /(?:^|[^A-Za-z0-9])(?:api[_-]?key|apikey|secret|access[_-]?token|auth[_-]?token|password)["']?\s*[:=]\s*["']?[A-Za-z0-9+/_=-]{24,}/i,
  },
];
module.exports = { SECRET_PATTERNS };