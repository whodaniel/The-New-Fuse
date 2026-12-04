# TNF Cloud Launch Gates (Go/No-Go)

Date: 2026-02-11 (last re-evaluated 2026-11-14) Owner: Super Admin

Use this checklist before each staging/prod rollout.

**Re-evaluation method (2026-11-14):** source review of
`cloudflare-openclaw-runtime/src/index.ts` and the ported
`cloudflare-sharedstate/src/` tree on main (from harness-absorption worktree),
plus `pnpm test` in `cloudflare-sharedstate` (15/15 pass). Live
Wrangler/Telegram secret probes were **not** re-run in this pass — mark Gate 6
smoke before prod.

## Critical Gates (must pass)

### Gate 1 — Ingress Authenticity — PASS (source)

- [x] Telegram webhook secret verification is enforced (fail-closed;
      `TELEGRAM_WEBHOOK_SECRET_TOKEN` required outside local runtime;
      `x-telegram-bot-api-secret-token` checked in openclaw-runtime)
- [x] Invalid/missing secret attempts are logged with receipt evidence
- [x] No token values are written to logs/receipts (only `gotLen` is recorded,
      never the token itself)

### Gate 2 — End-to-End Message Loop (No Echo Stub) — PASS (source)

- [x] `POST /webhooks/telegram` routes to real gateway execution path
      (`OPENCLAW_GATEWAY_SERVICE`/`OPENCLAW_GATEWAY_URL`) — echo stub gone
- [x] User response is gateway/model output (not temporary echo)
- [x] Failure path returns graceful fallback and records stall receipt

### Gate 3 — Receipt Canonical Integrity — PASS (ported to main 2026-11-14)

- [x] Every inbound message creates a deposit receipt (when auth passes)
- [~] Every outbound message creates a corresponding receipt — true when the
  update has a `chat.id`; an update without one is silently skipped. Minor.
- [x] Receipt append path is concurrency-safe — `ReceiptSequencer` Durable
      Object serializes R2 appends (`RECEIPT_SEQ` binding in
      `cloudflare-sharedstate/wrangler.jsonc`); `/deposit` routes through
      `appendReceipt()` → `/seq/append`
- [x] Receipt chain continuity can be validated — `receipt-chain.ts`
      (`receiptContentDigest` / `validateReceiptChain`); DO exposes
      `GET /seq/validate?day=YYYY-MM-DD`. Unit tests cover digest stability and
      forgery detection.

### Gate 4 — Idempotency & Replay Safety — PASS (source on main)

- [x] Gateway calls include deterministic request IDs (`tg_<update_id>`)
- [x] Duplicate webhook deliveries do not create duplicate side effects —
      `POST /idempotency/claim` on SharedState (D1 `processed_requests`,
      claim-once)
- [x] Replay of same update is detected and handled safely (losing claim
      short-circuits with an audit receipt)

### Gate 5 — Security Envelope — PARTIAL

- [ ] Cloudflare Access protects non-public/admin routes — NOT present.
      App-level fail-closed bearer (`x-auth-token` / `authorization` /
      `x-api-key`) only. Needs Zero Trust/dashboard config — risk-accepted
      pending that work.
- [x] Secrets only in Wrangler secrets (not committed)
- [x] Redaction policy enforced server-side for mirror/mirrorfs —
      `secret-scan.ts` + shared `scripts/security/secret-patterns.cjs`; PUT
      mirror routes reject credential-shaped material (HTTP 422); `mirrorfs_ref`
      requires client attestation. Pattern screening, not format-aware rewrite.
- [~] No raw sensitive chat/session dumps mirrored by default — Telegram inbound
  receipts use bounded preview + length + sha256; mirror payloads still
  screened-or-attested as above.

## Supporting Gates (recommended)

### Gate 6 — SharedState Reliability

- [ ] `/deposit`, `/withdraw`, `/mirror/:runtime`, `/context/:runtime` pass
      smoke tests
- [ ] D1 pointer writes + R2 writes are validated
- [ ] Durable Object sequencer responds with monotonic sequencing

### Gate 7 — Observability & Incident Response

- [ ] Alerting exists for webhook failures, receipt failures, gateway timeouts
- [ ] Runbook includes exact recovery commands
- [ ] Stall/fallback behavior is tested and emits receipts

### Gate 8 — Repo/Release Hygiene

- [ ] Cloudflare-related changes committed in reviewable commits
- [ ] `.wrangler/` and transient artifacts are ignored
- [ ] Release note includes architecture + known limits
- [ ] Rollback steps tested once

### Gate 9 — Demo Proof Paths

- [ ] Happy path demo: inbound → receipt → gateway response → outbound receipt
- [ ] Failure path demo: gateway down → graceful fallback → stall receipt

## Decision Rule

- **GO**: All critical gates pass; only explicitly risk-accepted non-critical
  gaps remain.
- **NO-GO**: Any failure in Gates 1–5.

## Current Known Gaps (as of 2026-11-14)

- Gate 5: no Cloudflare Access on non-public/admin routes (needs Zero
  Trust/dashboard config; explicitly risk-accepted pending that work).
- Gate 5: mirror/mirrorfs server-side enforcement is pattern-based screening
  - rejection, not format-aware redaction; out-of-band refs are client-attested
    only.
- Gate 3: an inbound update with no `chat.id` gets no outbound-side receipt
  (minor edge case).
- Gate 6: live SharedState smoke against deployed workers still outstanding
  after the main-tree port.

## Resolved Since 2026-02-11

- Gate 3 (2026-11-14 on main): ported `cloudflare-sharedstate/src/`
  (`receipt-chain.ts`, `ReceiptSequencer`, `authorized.ts`, `secret-scan.ts`,
  `index.ts`) + `scripts/security/secret-patterns.cjs` from harness-absorption;
  unit tests 15/15.
- Gate 2: temporary echo block in openclaw-runtime is gone — real gateway path.
- Gate 1: webhook secret verification + failed-auth receipt audit trail.
- Gate 4: webhook idempotency via SharedState claim-once.
- Gate 5 (partial): server-side secret screening for mirror/mirrorfs; Telegram
  inbound receipts no longer store raw user message text by default.
