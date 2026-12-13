/**
 * Canonical timezone handling for profile/settings surfaces.
 *
 * Stored timezone values are IANA names (e.g. "America/New_York"), never the
 * legacy abbreviations ('utc' | 'est' | 'pst' | 'gmt') that the personal
 * Settings page used to persist to localStorage. `normalizeTimezone` upgrades
 * legacy values on read so every surface renders and re-saves a proper IANA
 * name.
 */

const FALLBACK_ZONES: string[] = [
  'UTC',
  'America/New_York',
  'America/Detroit',
  'America/Toronto',
  'America/Chicago',
  'America/Winnipeg',
  'America/Denver',
  'America/Phoenix',
  'America/Los_Angeles',
  'America/Vancouver',
  'America/Anchorage',
  'Pacific/Honolulu',
  'America/Mexico_City',
  'America/Bogota',
  'America/Lima',
  'America/Santiago',
  'America/Sao_Paulo',
  'Atlantic/Reykjavik',
  'Europe/London',
  'Europe/Paris',
  'Europe/Berlin',
  'Europe/Madrid',
  'Europe/Rome',
  'Europe/Moscow',
  'Africa/Cairo',
  'Africa/Johannesburg',
  'Asia/Dubai',
  'Asia/Karachi',
  'Asia/Kolkata',
  'Asia/Dhaka',
  'Asia/Bangkok',
  'Asia/Singapore',
  'Asia/Hong_Kong',
  'Asia/Shanghai',
  'Asia/Tokyo',
  'Asia/Seoul',
  'Australia/Perth',
  'Australia/Sydney',
  'Pacific/Auckland',
];

/** Full IANA zone list where the runtime provides one; curated list otherwise. */
export const IANA_TIMEZONES: string[] = (() => {
  try {
    const supported = (
      Intl as unknown as { supportedValuesOf?: (key: string) => string[] }
    ).supportedValuesOf?.('timeZone');
    if (Array.isArray(supported) && supported.length > 0) {
      return supported.includes('UTC') ? supported : ['UTC', ...supported];
    }
  } catch {
    /* fall through to the curated list */
  }
  return FALLBACK_ZONES;
})();

const ZONE_SET = new Set(IANA_TIMEZONES);

/** Legacy values written by older Settings versions, mapped to IANA names. */
export const LEGACY_TIMEZONE_MAP: Record<string, string> = {
  utc: 'UTC',
  gmt: 'UTC',
  est: 'America/New_York',
  edt: 'America/New_York',
  cst: 'America/Chicago',
  cdt: 'America/Chicago',
  mst: 'America/Denver',
  mdt: 'America/Denver',
  pst: 'America/Los_Angeles',
  pdt: 'America/Los_Angeles',
};

/** The browser's own IANA zone, or 'UTC' when it cannot be determined. */
export function detectTimezone(): string {
  try {
    const zone = Intl.DateTimeFormat().resolvedOptions().timeZone;
    if (zone && ZONE_SET.has(zone)) return zone;
    if (zone) return zone;
  } catch {
    /* ignore */
  }
  return 'UTC';
}

/**
 * Normalize any stored timezone value to a proper IANA name. Legacy
 * abbreviations are upgraded; unknown values fall back to the detected zone.
 */
export function normalizeTimezone(value?: string | null): string {
  if (!value) return detectTimezone();
  const trimmed = value.trim();
  if (ZONE_SET.has(trimmed)) return trimmed;
  const legacy = LEGACY_TIMEZONE_MAP[trimmed.toLowerCase()];
  if (legacy) return legacy;
  return detectTimezone();
}

/** Options for timezone <select> elements: `{ value, label }` with IANA values. */
export function timezoneOptions(): { value: string; label: string }[] {
  return IANA_TIMEZONES.map((zone) => ({
    value: zone,
    label: zone === 'UTC' ? 'UTC (Coordinated Universal Time)' : zone.replace(/_/g, ' '),
  }));
}
