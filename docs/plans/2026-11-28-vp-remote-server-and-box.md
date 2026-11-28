# VP Remote — Phase 1: Engineer Server + Website Box Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A working VP Remote engineer server and drop-in website box: engineer makes a 6-digit code, client enters it on the website, downloads the official RustDesk client (use once or keep), and appears on the engineer's page ready to Connect.

**Architecture:** One Node 24 process with two HTTP listeners: a public one (published later by Cloudflare Tunnel) for the website box, downloads and RustDesk reports, and a 127.0.0.1-only one for the engineer page. Pure in-memory stores for codes and sessions with small JSON/JSONL files for kept clients and the session log. No npm dependencies.

**Tech Stack:** Node.js 24 (`node:http`, `node:crypto`, `node:fs`, `node:test`), plain HTML/CSS/JS for the engineer page and website box.

**Spec:** `VP Remote/DESIGN.md` (evidence in `RESEARCH.md`). Phases 2 (licensing/admin, Part C) and 3 (installer, Part D) get their own plans.

## Global Constraints
- Node.js >= 24, zero runtime npm dependencies. Tests: `node --test server/test/`.
- Client program = official RustDesk 1.5.3 `rustdesk-1.5.3-x86_64.exe`, SHA-256 checked at startup; refuse to start if it doesn't match.
- Download file name: `rustdesk--<reverse(urlsafe-base64-no-pad(JSON))>.exe`, JSON exactly `{"host":"","key":"","api":"<url>","relay":""}`.
- RustDesk reports to `<api>/api/sysinfo` and `<api>/api/heartbeat`; always reply `200 {}`.
- Codes: 6 digits, crypto-random, single use, valid 15 minutes. Use-once session tokens: 32 random bytes hex, valid 2 hours from download. Keep tokens: same format, valid until the engineer removes the client.
- Wrong codes: 5 failures from one IP within 15 minutes -> that IP blocked 15 minutes.
- Engineer listener binds 127.0.0.1 only. Public listener never serves engineer routes.
- Licence check is a stub in phase 1: `checkLicence()` resolves `{ active: true }`.
- Branding text: "VP Remote by VantagePoint Networks". Box also shows engineer name + phone, "We will never call you first asking for access.", a privacy line, and "RustDesk source" link `https://github.com/rustdesk/rustdesk` (AGPL).
- Box choice copy: **Use once** — "Nothing stays on your PC. You'll download it again next time." / **Keep on this PC** — "Install once. Next time just open VP Remote from your desktop."

## Review Focus
1. Client types the code with spaces or dashes ("482 913", "482-913") -> accepted (non-digits stripped). Test in Task 2.
2. Two people enter the same code -> first succeeds, second told "code not valid". Test in Task 2.
3. Browser saves the download as `rustdesk--….exe (1)` / `rustdesk--… (1).exe` -> name still decodes (RustDesk splits on `(`). Test in Task 3.
4. Client runs the downloaded file after the code expired but within 2 h -> still appears to the engineer (session token, not code, governs reports). Test in Task 4.
5. Server restarts -> kept clients still listed and still report; use-once sessions are gone. Test in Task 4.

---

### Task 1: Config loader

**Files:**
- Create: `server/package.json` (`{"name":"vp-remote-server","private":true,"type":"commonjs","engines":{"node":">=24"},"scripts":{"test":"node --test test/","start":"node src/main.js"}}`)
- Create: `server/src/config.js`, `server/config.example.json`
- Test: `server/test/config.test.js`

**Interfaces:**
- Produces: `loadConfig(path: string) -> Config` where Config = `{ publicPort:number, engineerPort:number, publicBaseUrl:string /* https://remote.example.com, no trailing slash */, allowedOrigins:string[], rustdeskExe:string, rustdeskSha256:string, dataDir:string, engineer:{ name:string, phone:string }, brand:{ title:string /*e.g. "Boondock Remote Support"*/, logoUrl:string /*https, optional*/, accent:string /*#rrggbb, default "#f5b335"*/ }, hours:{ days:number[] /*0=Sun*/, open:"HH:MM", close:"HH:MM" } }`. Defaults: publicPort 8080, engineerPort 8081, dataDir `./data`.

- [ ] **Step 1: Write failing tests** — `loads example config with defaults applied`; `throws "publicBaseUrl must start with https://"` for `http://x`; `throws "allowedOrigins required"` when empty; `strips trailing slash from publicBaseUrl`; `allows http://127.0.0.1 publicBaseUrl only when allowInsecureForLocalTest is true AND env VP_REMOTE_E2E=1` (used by Task 9).
- [ ] **Step 2: Run** `node --test server/test/config.test.js` — Expected: FAIL (module not found).
- [ ] **Step 3: Implement `loadConfig`** — returns a new frozen object; validate each field with a clear message naming the field.
- [ ] **Step 4: Run tests** — Expected: PASS.
- [ ] **Step 5: Commit** `feat: VP Remote server config loader`.

### Task 2: Codes + wrong-code limiter

**Files:**
- Create: `server/src/codes.js`, `server/src/rate-limit.js`
- Test: `server/test/codes.test.js`, `server/test/rate-limit.test.js`

**Interfaces:**
- Produces: `createCodeStore({ ttlMs = 900000, now = Date.now })` -> `{ issue(): { code: string /*6 digits*/, expiresAt: number }, redeem(input: string): { ok: true } | { ok: false } }`. `redeem` strips non-digits, succeeds once, removes the code.
- Produces: `createLimiter({ max = 5, windowMs = 900000, blockMs = 900000, now = Date.now })` -> `{ isBlocked(ip: string): boolean, fail(ip: string): void }`.

- [ ] **Step 1: Write failing tests** — `issue returns 6 digits incl. leading zeros allowed` (regex `^\d{6}$` over 200 issues); `no duplicate live codes`; `redeem("482 913")` and `redeem("482-913")` succeed for code `482913` (Review Focus 1); `second redeem of same code fails` (RF2); `expired code fails` (fake `now` +15 min +1 ms); limiter: `blocked after 5 fails within window`, `not blocked after 4`, `unblocked after blockMs`, `old fails outside window don't count`.
- [ ] **Step 2: Run** `node --test server/test/` — Expected: FAIL.
- [ ] **Step 3: Implement** using `crypto.randomInt(0, 1_000_000)` padded to 6; re-roll on collision with a live code; prune expired entries on each call.
- [ ] **Step 4: Run tests** — Expected: PASS.
- [ ] **Step 5: Commit** `feat: single-use 6-digit codes and wrong-code limiter`.

### Task 3: RustDesk file name encoder

**Files:**
- Create: `server/src/rustdesk-name.js`
- Test: `server/test/rustdesk-name.test.js`

**Interfaces:**
- Produces: `encodeRustdeskName(api: string) -> string` (full file name incl. `.exe`); `decodeRustdeskName(fileName: string) -> { host, key, api, relay }` (test helper mirroring `custom_server.rs get_custom_server_from_string`: strip `.exe`, split on `--`, then on `(`, reverse, urlsafe-base64 decode, JSON parse).

- [ ] **Step 1: Write failing tests** — round trip for `https://remote.example.com/c/<64 hex>`; name matches `^rustdesk--[A-Za-z0-9_-]+\.exe$` (no `/`, `+`, `=`); name length < 200; decoded object has exactly the keys host, key, api, relay with host/key/relay `""`; RF3: `decodeRustdeskName(name.replace(".exe"," (1).exe"))` still returns the api.
- [ ] **Step 2: Run** — Expected: FAIL.
- [ ] **Step 3: Implement** — `Buffer.from(json).toString('base64url')` then reverse the string.
- [ ] **Step 4: Run** — Expected: PASS.
- [ ] **Step 5: Commit** `feat: encode RustDesk exe-name config`.

### Task 4: Sessions, kept clients, session log

**Files:**
- Create: `server/src/sessions.js`
- Test: `server/test/sessions.test.js`

**Interfaces:**
- Produces: `createSessionStore({ dataDir: string, now = Date.now, onceTtlMs = 7200000 })` -> `{ create(mode: 'once'|'keep'): Session, get(token): Session|undefined, report(token, kind: 'sysinfo'|'heartbeat', body: object): boolean, list(): Session[], remove(token): boolean }`.
  Session = `{ token, mode, createdAt, expiresAt /*null for keep*/, rustdeskId?, hostname?, username?, os?, lastSeen? }`. `list()` returns copies, newest `lastSeen` first.
- Files: `<dataDir>/kept.json` (array of keep Sessions, rewritten on change), `<dataDir>/sessions.log` (JSONL: `{t, event:'created'|'first-report'|'removed'|'expired', token8, mode, hostname?, rustdeskId?}` — first 8 chars of token only).

- [ ] **Step 1: Write failing tests** — `report attaches id/hostname/username/os from sysinfo body` (use spike body: id `123456789`, hostname `TEST-PC`); `heartbeat updates lastSeen`; `report on unknown token returns false and creates nothing`; RF4: `once session accepts reports 20 min after creation`; `once session rejects reports after 2 h`; RF5: `keep session survives a new store on the same dataDir`, `once session does not`; `remove deletes keep from kept.json`; `log has created + first-report lines with token8 only` (assert full token not in file).
- [ ] **Step 2: Run** — Expected: FAIL.
- [ ] **Step 3: Implement** — token `crypto.randomBytes(32).toString('hex')`; ignore body fields other than id/hostname/username/os; cap strings at 128 chars; write kept.json via temp file + rename.
- [ ] **Step 4: Run** — Expected: PASS.
- [ ] **Step 5: Commit** `feat: session store with kept clients and session log`.

### Task 5: Public HTTP app

**Files:**
- Create: `server/src/public-app.js`, `server/src/http-util.js` (`readJson(req, limit=16384)`, `sendJson(res, status, obj, headers)`, `clientIp(req)` — uses `cf-connecting-ip` header only when `trustCloudflare` true)
- Test: `server/test/public-app.test.js` (start on port 0, real `fetch`)

**Interfaces:**
- Consumes: Tasks 1-4.
- Produces: `createPublicServer({ config, codes, limiter, sessions, checkLicence, isOpenNow }) -> http.Server`. Routes:
  - `GET /api/status` -> `{ online: boolean, open: boolean, engineer: {name, phone}, brand: {title, logoUrl, accent} }` (online = licence active).
  - `POST /api/code` body `{ code, mode: 'once'|'keep' }` -> 200 `{ download: "/download/<token>" }` | 400 `{ error: "Code not valid. Check the 6 digits with your engineer." }` | 429 `{ error: "Too many tries. Please wait 15 minutes or ring your engineer." }` | 503 `{ error: "Remote support is offline. Please ring your engineer." }`.
  - `GET /download/<token>` -> streams `config.rustdeskExe`, `Content-Type: application/vnd.microsoft.portable-executable`, `Content-Disposition: attachment; filename="<encodeRustdeskName(publicBaseUrl + '/c/' + token)>"`. 404 for unknown/expired token. Each token downloadable until its session expires.
  - `POST /c/<token>/api/sysinfo`, `POST /c/<token>/api/heartbeat`, `POST /c/<token>/api/sysinfo_ver` -> always `200 {}` (sysinfo_ver returns `""` body so the client uploads sysinfo).
  - CORS: `Access-Control-Allow-Origin` only for origins in `allowedOrigins`, on `/api/*`; OPTIONS preflight handled.
  - Anything else -> 404. Engineer routes must 404 here.

- [ ] **Step 1: Write failing tests** — status shape; good code -> download URL; download headers: filename decodes (Task 3 helper) to `publicBaseUrl/c/<token>`, body bytes equal a small fake exe fixture; wrong code 400 and 6th wrong from same IP 429; licence `active:false` -> `/api/code` 503 and status online false; report to `/c/<token>/api/sysinfo` then `sessions.get(token).hostname` set; report to unknown token still 200 `{}`; CORS header present for allowed origin, absent for `https://evil.example`; `GET /engineer` -> 404; body over 16 KB -> 413.
- [ ] **Step 2: Run** — Expected: FAIL.
- [ ] **Step 3: Implement** with `node:http`, a small route table, `fs.createReadStream` for downloads.
- [ ] **Step 4: Run** — Expected: PASS.
- [ ] **Step 5: Commit** `feat: public API for website box, downloads and RustDesk reports`.

### Task 6: Engineer app + page

**Files:**
- Create: `server/src/engineer-app.js`, `server/public/engineer.html`, `server/public/engineer.js`, `server/public/engineer.css`
- Test: `server/test/engineer-app.test.js`

**Interfaces:**
- Consumes: Tasks 2, 4.
- Produces: `createEngineerServer({ config, codes, sessions, checkLicence }) -> http.Server`, routes: `GET /` (page), static `/engineer.js|.css`, `POST /api/new-code` -> `{ code, expiresAt }` (503 `{error}` if licence inactive), `GET /api/sessions` -> `Session[]`, `DELETE /api/sessions/<token>` -> 204. Reject requests whose `Host` isn't `127.0.0.1:<port>` or `localhost:<port>` (DNS-rebinding guard) and any `Origin` other than that host.
- Page: big **New code** button showing the code as `482 913` + countdown + Copy; live list polled every 3 s: PC name, user, Windows version, RustDesk ID, "seen 5 s ago", mode badge (Once/Kept), **Connect** (`href="rustdesk://connection/new/<id>"`), Remove (kept only). Empty state: "Waiting for a client… give them the code." Style: VP site look (dark, IBM Plex) per Boondock console-amber, using the engineer's logo, title and accent colour; "Powered by VP Remote · VantagePoint Networks" footer.

- [ ] **Step 1: Write failing tests** — new-code returns 6 digits redeemable via the shared `codes`; sessions list reflects a report; delete removes a kept client; request with `Host: evil.example` -> 403; licence inactive -> 503.
- [ ] **Step 2: Run** — Expected: FAIL.
- [ ] **Step 3: Implement** server + page.
- [ ] **Step 4: Run** — Expected: PASS. Then manually open `http://127.0.0.1:8081/`, click New code, confirm display.
- [ ] **Step 5: Commit** `feat: engineer page`.

### Task 7: Main entry, hours, RustDesk pin

**Files:**
- Create: `server/src/main.js`, `server/src/hours.js`, `server/src/rustdesk-pin.js`, `server/src/licence.js` (stub)
- Test: `server/test/hours.test.js`, `server/test/rustdesk-pin.test.js`

**Interfaces:**
- Produces: `isOpenNow(hours, date = new Date()) -> boolean` (Europe/London local time); `verifyRustdeskExe(path, sha256) -> Promise<void>` (throws `RustDesk client missing or not the pinned version`); `checkLicence() -> Promise<{active:boolean}>` (stub true).
- `main.js`: `node src/main.js --config <path>` -> load config, verify exe, create stores, start both servers, log one line each `VP Remote public on :8080`, `VP Remote engineer page http://127.0.0.1:8081`.

- [ ] **Step 1: Write failing tests** — hours: Mon 09:00 open, Mon 17:30 closed (close exclusive), Sat closed, BST date handled; pin: wrong hash throws, missing file throws, right hash resolves (temp file fixture).
- [ ] **Step 2: Run** — Expected: FAIL.
- [ ] **Step 3: Implement**; add `server/vendor/README.md` saying where to put `rustdesk-1.5.3-x86_64.exe` and its SHA-256 (compute from the downloaded official file, record in config.example.json).
- [ ] **Step 4: Run all** `node --test server/test/` — Expected: all PASS.
- [ ] **Step 5: Commit** `feat: server entry point, opening hours, pinned RustDesk client`.

### Task 8: Website box

**Files:**
- Create: `widget/vp-remote-box.js` (self-contained, injects its own styles), `widget/demo.html`, `widget/README.md` (paste-in instructions)
- Test: `widget/test/box.e2e.test.js` (Playwright if available locally, else manual checklist in README — record which)

**Interfaces:**
- Consumes: Task 5 public API.
- Usage: `<script src="vp-remote-box.js" data-server="https://remote.example.com" defer></script>` adds the floating **Remote support** button and panel (layout from Boondock `site/console-amber/index.html:903-934`).
- Panel states: loading -> offline ("Remote support is offline. Please ring <phone>.") / closed (hours text) / ready (code input, `inputmode="numeric"`, Use once / Keep on this PC choice with the Global Constraints copy, Connect) -> success ("Your download has started. Open it, then click **Accept** when <name> connects.") with Windows-only note -> errors from API verbatim. Engineer brand from `/api/status` leads the panel (logo, title, accent colour as CSS variable, name, phone); success text names them ("…click **Accept** when <name> from <title> connects"). Trust + privacy + small "Powered by VP Remote · VantagePoint Networks" (link to VP sign-up page) + RustDesk source link always visible. Accent validated `^#[0-9a-f]{6}$` before use; logo only if https. Text via `textContent` only (no innerHTML with server data). Esc closes; focus trapped while open; works at 320 px width.

- [ ] **Step 1: Write failing e2e** — against a test server: offline state shows phone; ready state; wrong code shows API error; good code triggers download whose suggested filename starts `rustdesk--`; keep mode sends `mode:"keep"`.
- [ ] **Step 2: Run** — Expected: FAIL.
- [ ] **Step 3: Implement**.
- [ ] **Step 4: Run** — Expected: PASS; screenshot demo at 320 and 1440 px.
- [ ] **Step 5: Commit** `feat: drop-in website box`.

### Task 9: Local end-to-end with the real client

**Files:**
- Create: `docs/e2e-phase1.md` (results log)

- [ ] **Step 1:** Start server with the real pinned exe and `config.e2e.json` (`publicBaseUrl` `http://127.0.0.1:8080`, `allowInsecureForLocalTest: true`, env `VP_REMOTE_E2E=1`, see Task 1).
- [ ] **Step 2:** Back up `%APPDATA%\RustDesk`; via `widget/demo.html`, New code -> enter -> Use once -> run download. Expected: engineer page shows `TEST-PC` within 20 s.
- [ ] **Step 3:** Stop RustDesk processes, delete `%LOCALAPPDATA%\rustdesk`, restore `%APPDATA%\RustDesk`. Record results and Defender detections (expect none) in `docs/e2e-phase1.md`.
- [ ] **Step 3b:** Note for phase 3 (needs a real connection): check the client's Accept window shows the engineer's RustDesk display name.
- [ ] **Step 4:** Update `PLAN.md` status and `RESEARCH.md`; commit `test: phase 1 local end-to-end`.
- Real remote connection + Accept prompt + keep-mode install is tested in phase 3 with tower1 (needs the owner's tunnel and a second PC).
