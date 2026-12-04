`[CLASS:OPS] [STATUS:ACTIVE] [DOC_TYPE:ENGINEERING_JOURNAL] [DOMAIN_SCOPE:TNF_MONOREPO]`

# TNF Engineering Learnings Journal (Preserved & Provider-Agnostic)

> **Provenance & Attribution:** Consolidated on 2026-12-02 from the Google Jules
> specialist persona journals (`.Jules/bolt.md` Performance, `.Jules/palette.md`
> Accessibility/UI, and `.Jules/sentinel.md` Security) ahead of Google Jules's
> December 31, 2026 wind-down. Preserved as a living, provider-agnostic TNF
> engineering reference for `PerfAgent`, `SecurityAgent`, `CodeQuality-Agent`,
> `frontend-verification-qa-agent`, and all harness coding agents.

---

## 1. Performance & React Rendering (Origin: Bolt Persona)

1. **Broken hook imports block Vitest even when mocked**
   - **Context:** `apps/frontend/src/hooks/useWebSocket.ts` referencing missing
     packages or stale service filenames prevents Vitest import analysis from
     parsing the test file even with `vi.mock()`.
   - **Rule:** Fix broken module specifiers or provide explicit Vitest module
     aliases before relying on `vi.mock()`.

2. **Avoid inline child components inside high-frequency parent renders**
   - **Context:** Defining list-item components (e.g., `MessageBubble`) inline
     inside `MultiAgentChatUI` creates a new function reference on every
     keystroke, causing O(n) re-renders across the entire message list.
   - **Rule:** Hoist list-item components to module scope and wrap them in
     `React.memo`.

3. **Pass primitive comparison booleans, not unstable route/object references,
   into `React.memo` children**
   - **Context:** Passing `slug` from `useParams()` into every list row so the
     child can evaluate `workspace.slug === slug` invalidates shallow
     memoization across every row on route changes.
   - **Rule:** Pre-compute primitive booleans in the parent `.map()` (e.g.,
     `isActive={workspace.slug === slug}`).

4. **Shield derived array transformations (`groupMessagesByDate`, filters,
   sorts) with `useMemo`**
   - **Context:** Re-running O(n) grouping or O(n log n) sorting (e.g.,
     `BundleAnalyzer`, `ChatContainer`) inline during keystroke renders stalls
     the main thread even when leaf components are memoized.
   - **Rule:** Wrap all derived collection transforms, sorts, and filters in
     `useMemo` with minimal dependency arrays.

5. **Eliminate `useState` + `useEffect` derived-state double renders**
   - **Context:** Computing `filteredItems` inside `useEffect` and calling
     `setFilteredItems` triggers unnecessary double renders on every
     filter/search change.
   - **Rule:** Replace `useState` + `useEffect` derived-state mirrors with pure
     `useMemo` calculations.

6. **Never instantiate `lodash.debounce` inline in a component render body**
   - **Context:** Calling `const watch = debounce(...)` directly inside render
     creates a brand-new timer on every render, breaking cancellation and
     multiplying callbacks.
   - **Rule:** Memoize the debounced function with `useMemo(..., [])`, read
     latest reactive values via a `useRef` synced in `useEffect`, and call
     `.cancel()` in an unmount cleanup `useEffect`.

7. **TypeScript `moduleResolution: bundler` + `ESNext` requires ESM Jest
   alignment**
   - **Context:** Migrating packages off deprecated `moduleResolution: node10`
     (`TS5107`, e.g., `core-vector-db`) broke Jest until
     `ts-jest/presets/default-esm` and `.js` extension mappings were configured.
   - **Rule:** Pair `moduleResolution: bundler` upgrades with ESM-compatible
     `jest.config` mapper updates in the same changeset.

---

## 2. UI & Accessibility Contracts (Origin: Palette Persona)

1. **Use `React.useId()` fallback in reusable form controls (`PremiumInput`)**
   - **Context:** Reusable form inputs accepting `label`, `error`, and `hint`
     broke `<label htmlFor>`, `aria-invalid`, and `aria-describedby` linkage
     whenever callers omitted an explicit `id` prop.
   - **Rule:** Always synthesize a fallback ID via `React.useId()` inside custom
     form primitives so ARIA associations never break.

2. **`PremiumButton` consumes `ariaLabel` (camelCase), not `aria-label`**
   - **Context:** Passing standard `aria-label` to `PremiumButton` failed to set
     the accessible name because the component expects `ariaLabel`.
   - **Rule:** When naming `PremiumButton` instances, pass `ariaLabel` (or
     update the component cleanly to forward both while preserving backward
     compatibility).

---

## 3. Security & Secret Hygiene (Origin: Sentinel Persona)

1. **Manual HTML escaping required in non-framework public HTML files**
   - **Context:** Pure HTML/JS surfaces in the monorepo (e.g.,
     `apps/chrome-extension/aivi/backend/public/dashboard.html` and
     `reports.html`) interpolated API fields (`video.title`,
     `video.channel_name`, `excerpt`, `tags`) into `innerHTML` template
     literals, exposing DOM-based XSS.
   - **Rule:** Never interpolate external or user data into `innerHTML` in
     vanilla HTML/JS surfaces; use `textContent`, `document.createTextNode`, an
     `escapeHTML` helper, or `DOMPurify`.

2. **Never hardcode fallback secrets in test scripts or services**
   - **Context:** Hardcoded `JWT_SECRET` values in test scripts
     (`test-auth-registration.js`) or runtime service fallbacks can leak into
     production copy-paste or misconfigured production environments.
   - **Rule:** Read secrets strictly from `process.env` and fail closed
     (throw/exit) when `NODE_ENV === 'production'` and required secrets
     (`ENCRYPTION_KEY`, `JWT_SECRET`) are missing or weak.

---

## Maintenance Cadence

All TNF specialist agents (`PerfAgent`, `SecurityAgent`, `CodeQuality-Agent`,
`frontend-verification-qa-agent`) should append verified repo-specific pitfalls
here in `Context → Rule` format whenever a recurring class of defect is
resolved.
