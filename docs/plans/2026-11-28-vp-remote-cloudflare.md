# VP Remote — Cloudflare template Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: superpowers:executing-plans. Steps use checkbox (`- [ ]`) syntax.

**Goal:** A one-click-deployable Cloudflare Worker that makes the website "Remote support" box real: code entry, Use once / Keep, RustDesk download linked to the session, returning kept clients without download, and an Access-protected admin page. First deployment: vpnetworks.co.uk.

**Architecture:** One Worker. Public routes and admin routes are pure `(Request, deps) -> Response` handlers (testable in Node 24, which has Request/Response). State (codes, limiter, sessions, kept clients, log) lives in one Durable Object `RemoteHub` (single instance `idFromName("main")`) that persists kept clients + log in its storage. RustDesk exe in R2. Admin page and `box.js` as Worker static assets.

**Tech Stack:** Cloudflare Workers (`nodejs_compat`), Durable Objects (SQLite-backed, free plan), R2, Workers static assets, Cloudflare Access; wrangler 4.162.0; tests `node --test "worker/test/*.test.js"`.

**Spec:** `DESIGN.md` v2 (+ option B). Reuses Tasks 1-5 of `2026-11-28-vp-remote-server-and-box.md` (branch phase1-server-box).

## Global Constraints
- Every session starts with a code. Kept clients are "asking for help" only after a valid code, for 2 hours.
- Codes 6 digits, single use, 15 min; wrong codes 5/IP/15 min -> 15 min block. Error copy as in v1 Task 5.
- Download name `rustdesk--<encoded {host:"",key:"",api,relay:""}>.exe`, api = `<PUBLIC_BASE_URL>/api/remote/c/<token>`.
- Admin routes require Cloudflare Access (`Cf-Access-Authenticated-User-Email` header present and in `ADMIN_EMAILS`); only bypass when `DEV_NO_AUTH === "1"` (local dev).
- Settings as Worker vars: `PUBLIC_BASE_URL, ALLOWED_ORIGINS (comma list), ENGINEER_NAME, ENGINEER_PHONE, BRAND_TITLE, BRAND_LOGO_URL, BRAND_ACCENT, HOURS ("1-5 09:00-17:30"), ADMIN_EMAILS, RUSTDESK_SHA256, POWERED_BY ("1" default)`.
- Box copy: Use once — "Nothing stays on your PC. You'll download it again next time." / Keep on this PC — "Install once. Next time just type the code and open RustDesk." Trust: "We will never call you first asking for access." Footer: "Powered by VP Remote · VantagePoint Networks" (when POWERED_BY=1) + RustDesk source link.

## Review Focus
1. Returning kept client in the same browser enters a code -> no download, "Open RustDesk", admin shows them asking. (T2)
2. Kept client whose keep token was removed by the engineer -> treated as new (download offered). (T2)
3. Admin request without Access header in production -> 403, never data. (T3)
4. Client opens the box on a phone/Mac -> clear "Windows PCs only for now" message, no download. (T4)
5. Download requested twice for the same once-token (browser retry) -> both work until expiry. (T2)

---

### Task 1: Shared core moves into the worker; session core becomes storage-agnostic
**Files:** move `server/src/{codes,rate-limit,rustdesk-name}.js` + tests to `worker/src/core/` and `worker/test/`; create `worker/src/core/sessions.js` (from `server/src/sessions.js`), test `worker/test/sessions.test.js`.
**Interfaces — Produces:** `createSessionCore({ now, onceTtlMs = 7200000, askTtlMs = 7200000, kept = [], onKeptChange(list), onLog(line) })` -> `{ create(mode), get(token), report(token, kind, body), ask(token): boolean /*kept: mark asking for askTtlMs*/, list({ askingOnly }), remove(token) }`. Session gains `askingUntil` (once: = expiresAt; keep: set by `ask`).
- [ ] Port v1 session tests to callbacks (no fs) + new: `ask marks a kept client asking`, `list({askingOnly:true}) hides kept clients not asking`, `asking expires after 2 h`, `ask on a once/unknown token returns false`. Run: FAIL.
- [ ] Implement; run all worker tests: PASS. Commit `refactor: storage-agnostic session core in worker`.

### Task 2: Public handler
**Files:** `worker/src/public.js`, `worker/src/settings.js` (`readSettings(env) -> Settings`, validates like v1 config), test `worker/test/public.test.js`.
**Interfaces — Produces:** `handlePublic(request, { settings, hub, getExe }) -> Promise<Response>`; `hub` = `{ codes, limiter, sessions }` (Task 1 objects); `getExe() -> Promise<{ body: ReadableStream, size: number } | null>`.
Routes (prefix `/api/remote`): `GET /status`; `POST /code {code, mode, keepToken?}` -> `{download}` | `{open: true}` (valid keepToken of an existing kept session: `sessions.ask`) ; `GET /download/<token>`; `POST /c/<token>/api/(sysinfo|heartbeat|sysinfo_ver)`; CORS for ALLOWED_ORIGINS; OPTIONS. Response for keep mode also returns `keepToken`.
- [ ] Port v1 public-app tests to Request/Response + RF1, RF2, RF5. Run: FAIL. Implement. Run: PASS. Commit `feat: public handler for website box`.

### Task 3: Admin handler + page
**Files:** `worker/src/admin.js`, `worker/public/remote/admin/index.html|admin.js|admin.css`, test `worker/test/admin.test.js`.
**Interfaces — Produces:** `handleAdmin(request, { settings, hub, env }) -> Promise<Response>`; routes `/remote/admin/api/new-code` (POST), `/remote/admin/api/sessions` (GET, asking only + `kept` list), `/remote/admin/api/sessions/<token>` (DELETE). `requireAccess(request, env) -> string|null` (email).
Page: New code (482 913 + countdown + Copy), "Asking for help" list (PC, user, Windows version, Once/Kept, seen) with Connect `rustdesk://connection/new/<id>`, Kept clients (Remove), engineer branding.
- [ ] Tests: no Access header -> 403 (RF3); email not in ADMIN_EMAILS -> 403; DEV_NO_AUTH=1 -> allowed; new code redeemable; list shows asking only. FAIL -> implement -> PASS. Commit `feat: admin page behind Cloudflare Access`.

### Task 4: Website box
**Files:** `worker/public/box.js` (self-contained), `worker/public/box-demo.html`, test `worker/test/box-logic.test.js` (pure helpers exported via `box-logic.js` and bundled by copy into box.js? — keep pure helpers in `worker/public/box-logic.js`, loaded by box.js).
- [ ] Usage `<script src="<PUBLIC_BASE_URL>/box.js" defer></script>`. States from DESIGN v2 flows; keepToken in localStorage (try/catch) + returned flow; Open RustDesk = `rustdesk://`; non-Windows -> RF4 message; textContent only; Esc/focus trap; 320 px.
- [ ] Unit tests for helpers (`formatCode`, `isWindows(ua)`, keep-token storage wrapper). FAIL -> implement -> PASS. Manual browser check of demo. Commit `feat: website box`.

### Task 5: Worker entry, Durable Object, config, local end-to-end
**Files:** `worker/src/index.js` (fetch -> admin/public/assets; DO class `RemoteHub`), `worker/wrangler.jsonc`, `worker/scripts/fetch-rustdesk.mjs` (downloads official 1.5.3, checks SHA-256, uploads to R2 via `wrangler r2 object put`), `docs/e2e-cloudflare.md`.
- [ ] `wrangler dev` locally with real RustDesk in local R2; via box-demo: once flow, keep flow, returning kept flow; engineer page shows the PC. Back up/restore `%APPDATA%\RustDesk`, clean `%LOCALAPPDATA%\rustdesk`. Record results. Commit `feat: worker entry and local e2e`.

### Task 6: Setup guide + VP main site (local)
**Files:** `SETUP.md` (engineer guide, numbered steps, screenshots placeholders filled during real deploy), `README.md`, `LICENSE` (MIT, pending owner OK), Deploy button.
- [ ] Add box to a local copy of `VP-MAIN SITE/output` and test. No push to the main site or the public repo without owner OK. Commit `docs: setup guide`.

Owner steps after Task 6: `npx wrangler login` once; then deploy, R2 upload, Access toggle; OK to push box to vpnetworks.co.uk; live test on tower1.
