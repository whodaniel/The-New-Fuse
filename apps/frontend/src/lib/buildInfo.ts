// Build stamp: which build is actually running — commit SHA + build time,
// baked into the bundle at build time via vite `define` (vite.config.ts;
// the deploy workflow supplies VITE_BUILD_SHA / VITE_BUILD_TIME).
// Rendered discreetly in the site footer (components/BuildStamp.tsx) so a
// screenshot or a live page can always be matched to the exact deployed
// build. Unstamped local builds report 'dev' — never a fabricated SHA.

// The two globals below are injected by vite `define`; they are declared
// here rather than in a .d.ts because this repo gitignores **/*.d.ts.
declare global {
  const __APP_BUILD_SHA__: string;
  const __APP_BUILD_TIME__: string;
}

export const BUILD_SHA: string =
  typeof __APP_BUILD_SHA__ !== 'undefined' && __APP_BUILD_SHA__ ? __APP_BUILD_SHA__ : 'dev';

export const BUILD_TIME: string =
  typeof __APP_BUILD_TIME__ !== 'undefined' && __APP_BUILD_TIME__ ? __APP_BUILD_TIME__ : '';

export const BUILD_SHA_SHORT: string = BUILD_SHA === 'dev' ? 'dev' : BUILD_SHA.slice(0, 7);

/** Footer label, e.g. "build 14917f2 · 2026-12-13 14:37 UTC". */
export const BUILD_LABEL: string = (() => {
  if (!BUILD_TIME) return `build ${BUILD_SHA_SHORT}`;
  const d = new Date(BUILD_TIME);
  if (Number.isNaN(d.getTime())) return `build ${BUILD_SHA_SHORT}`;
  const pad = (n: number) => String(n).padStart(2, '0');
  const stamp =
    `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())} ` +
    `${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())} UTC`;
  return `build ${BUILD_SHA_SHORT} · ${stamp}`;
})();
