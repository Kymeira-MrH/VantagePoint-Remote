# VP Remote — build plan (v1 below is SUPERSEDED by DESIGN.md v2: everything lives in the engineer's website; no engineer-PC server or installer)

Self-hosted remote support for an engineer (us, Ashley at Boondock, any VP client).
No subscriptions, no third-party sign-ups (only the engineer's own free Cloudflare account for their domain).
Evidence for every design choice is in `RESEARCH.md`.

## The flow
1. Engineer opens their private VP Remote page, clicks **New code** -> 6-digit code (valid 15 min).
2. Client visits the engineer's website, clicks **Remote support**, types the code, clicks Connect.
3. VP Remote checks the code and serves the **official signed RustDesk client**, file-named with an
   encoded config whose `api` is `https://<engineer-domain>/c/<random session token>`.
4. Client runs it (no install). RustDesk reports its ID + PC name to that session URL.
5. Engineer's page shows "JOHN-PC connected" -> **Connect** opens RustDesk on the engineer's PC
   (`rustdesk://` link) with that ID, no password.
6. Client clicks **Accept**. Engineer has control. Session ends -> token dead.

## Architecture
- **VP Remote server**: one small Node app (no framework), runs as a Windows service on the engineer's PC.
  - `/` (public)            code entry page / API used by the website box
  - `/c/<token>/api/*`      receives RustDesk sysinfo + heartbeat for that session only
  - `/engineer` (private)   new code, live sessions, Connect button. Login + 2FA; Cloudflare Access optional
  - `/download/<token>`     streams the official RustDesk exe with the encoded file name
- **Cloudflare Tunnel** publishes it at e.g. `remote.vpnetworks.co.uk` (HTTPS, no router ports).
- **RustDesk public servers** carry the actual remote session (encrypted end to end). Self-hosted
  hbbs/hbbr is an optional later upgrade (needs router ports 21115-21119).
- **Website box**: the mockup's panel, posting the code to the VP Remote server.

## Security rules
- Codes: crypto-random, single use, 15-minute expiry, wrong-code rate limit per IP.
- Session token (in the RustDesk api URL) is long random, separate from the 6-digit code.
- Heartbeats for unknown/expired tokens are ignored; only the matching session is shown.
- Client must click Accept for every connection; nothing persists after the session.
- Serve only the official RustDesk release, SHA-256 pinned, signature checked at startup.

## Two client modes (owner agreed 28 Nov 2026)
- **One-off**: code -> download -> run (no install) -> Accept. Fresh download each visit, tied to that session.
- **Keep on this PC**: same signed client installed once with a per-client permanent token; desktop icon
  "VP Remote"; client opens it, appears on engineer page, Accept every connection. No code, no download.
  Verify the exe-name config (api) persists into the installed client.

## Gaps to close before go-live
1. [ ] ESET (Ashley resells it) and other AV: test RustDesk for PUA flags
2. [ ] Office firewalls blocking 21115-21119: test restricted network; document websocket / own-server fallback
3. [ ] Mac client path (no exe-name config; Screen Recording + Accessibility permissions)
4. [ ] Installed clients: approve-mode **click only** (no password access ever)
5. [ ] RustDesk version pinning + update routine; confirm CVE-2026-131827 fixed in served version
6. [ ] UAC elevation + reboot behaviour (portable vs installed)
7. [ ] Box shows offline / outside hours when the server is unreachable
8. [ ] Public RustDesk servers performance; own hbbs/hbbr as later upgrade
9. [ ] Branding: client sees "RustDesk" (renaming breaks signature); shortcut named VP Remote
10. [ ] Portable leftovers (~65 MB in %LOCALAPPDATA%\rustdesk): clean-up option
11. [ ] Session log (code, PC, start/end) for invoices/audit
12. [ ] Privacy notice + consent line on the box (GDPR)
13. [ ] Anti-scam trust text: engineer name/number, "we never call you first asking for access"
14. [ ] AGPL: link to RustDesk source in small print

## Build order
1. [x] Research; MeshCentral tried and rejected (Defender HackTool); RustDesk spike passed
2. [ ] VP Remote server (code + session + heartbeat + download) with tests
3. [ ] Engineer page
4. [ ] Website box (from the Boondock mockup) wired to the server
5. [ ] End-to-end test: tower1 as client, ByteMe as engineer, over the internet via tunnel
6. [ ] Installer (Node app + service + cloudflared + RustDesk for the engineer) — Windows Sandbox test
7. [ ] Live on vpnetworks.co.uk, then package for Ashley
8. [ ] Mac client path

## Folder
- `RESEARCH.md` evidence and sources · `spike/` RustDesk report test · `dev-server/` + `tools/` MeshCentral leftovers (rejected)
