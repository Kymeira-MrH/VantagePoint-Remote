# VP Remote — design (approved by owner 28 Nov 2026: "build away, we are on the same page")

## Intent
A free "call for help" remote support tool from VantagePoint Networks for independent IT engineers.
Engineers sign up on vpnetworks.co.uk (and are asked to follow VP on LinkedIn), are approved by VP,
and get an installer. Their clients get help by typing a 6-digit code on the engineer's own website.
Why: marketing for VantagePoint (every engineer's client sees "VP Remote by VantagePoint Networks"),
plus the owner's own need for remote support on vpnetworks.co.uk.

## Goals
- Client: enter code on the engineer's site -> run the downloaded program -> Accept. ~30 s, no install.
- Regular clients: optional "Keep VP Remote on this PC" (install once, desktop icon, no code/download after).
- Engineer: one installer, no router changes, no subscriptions; New code -> see client -> Connect.
- VP: approve sign-ups by hand, switch any engineer off, publish updates, block bad RustDesk versions.

## Non-goals (v1)
- Mac clients (planned later). Unattended access without the client present. Session recording.
- Rebranding the RustDesk program itself (would break its Microsoft-trusted signature).
- VP seeing engineers' client data (keeps VP out of GDPR for those clients).

## Anti-goals
- Anything antivirus blocks on client PCs (why MeshCentral was rejected).
- A tool that lets anyone reach a PC without the client clicking Accept (no password access, ever).
- VP's name on an open tool for scammers: no use without a VP-approved licence.

## Constraints
- Client program = official signed RustDesk release, unmodified, SHA-256 pinned (RESEARCH.md).
- Engineer's VP Remote runs on their own always-on Windows PC behind their own Cloudflare Tunnel.
- Remote session traffic over RustDesk public servers (own hbbs/hbbr = later upgrade).
- No purchases.

## Approaches considered
1. MeshCentral invite codes — perfect flow, but Defender quarantines its agent. Rejected.
2. Quick Assist — free and trusted, but cannot be driven from a website. Rejected.
3. Paid services (Zoho Assist, ScreenConnect) — work, but cost money and aren't VP's product. Rejected.
4. **Chosen: official RustDesk + our pairing server**, exe-name config with a per-session api URL
   (spike passed 28 Nov 2026).

## Parts
### A. Engineer server ("VP Remote", Node 24, runs as a Windows service)
- **Public port** (published by Cloudflare Tunnel, e.g. remote.<engineer-domain>):
  - `POST /api/code` {code} -> valid? returns a one-time download URL. Rate-limited per IP; wrong
    codes count; 5 failures in 15 min = 15 min block.
  - `GET /download/<token>[?keep=1]` -> streams the pinned RustDesk exe named
    `rustdesk--<reverse(urlsafe-b64(json))>.exe`, json = {host:"", key:"", relay:"",
    api:"https://<public host>/c/<token>"}. Keep mode uses a per-client permanent token.
  - `POST /c/<token>/api/sysinfo|heartbeat` -> attach RustDesk ID/PC name to that session; `{}` reply.
    Unknown/expired tokens ignored.
  - `GET /api/status` -> {online, hours} for the website box (offline/outside-hours message).
  - CORS: only the engineer's configured website origin(s).
- **Engineer port** (127.0.0.1 only, never published): engineer page — New code (6 digits,
  crypto-random, single use, 15 min), live sessions (PC name, user, ID, last seen), Connect button
  (`rustdesk://connection/new/<id>`), kept clients list (forget/remove), session log (JSONL).
- **Licence check**: on start, daily, and before every New code -> vpnetworks.co.uk licence API.
  Disabled -> no new codes, status offline. API unreachable -> 7-day grace.

### B. Website box (from the Boondock mockup panel)
Drop-in HTML/JS snippet: code entry, then the client's choice with one line of explanation each:
**Use once** (nothing kept; fresh download each visit) or **Keep on this PC** (install once, desktop
icon "RustDesk", next time just open it — no code, no download; still Accept every connection).
Also: status line, trust text (engineer name + number, "we never call
you first asking for access"), privacy line, small "Powered by VP Remote · VantagePoint Networks",
RustDesk AGPL source link. Calls the engineer's public port.

### C. VP licensing + admin (vpnetworks.co.uk, Vercel + Supabase)
- Sign-up page: name, email, company, website, LinkedIn URL, GDPR consent, LinkedIn follow button.
- Status: waiting -> approved (owner clicks Approve; email with download + licence key) -> off.
- Licence API: key + install id -> {active, latestVersion, blockedRustdeskVersions}. Stores last seen,
  version, session count only.
- Admin page (owner login): list, approve/reject, switch on/off, publish update, block version.

### D. Installer (Windows)
Installs VP Remote service + bundled Node runtime, cloudflared (engineer signs in to Cloudflare
once), RustDesk for the engineer, power settings (no sleep), Start-menu "VP Remote" (engineer page).
Asks for licence key and website origin. Tested from clean in Windows Sandbox.

## Branding (owner, 28 Nov 2026: engineers want to promote themselves)
- Engineer brand leads: logo, accent colour, title (e.g. "Boondock Remote Support"), name, phone — on the
  website box, the download-started message and the engineer page. Set in the installer, editable later.
- VantagePoint is always present but secondary: "Powered by VP Remote · VantagePoint Networks" (small,
  linked to the VP sign-up page) on the box and engineer page.
- Cannot brand: the RustDesk program, its window and its desktop shortcut (name "RustDesk") — changing
  them breaks the signature. Correction: kept clients' desktop icon says RustDesk, not VP Remote.
- To verify: the client's Accept window shows the engineer's RustDesk display name; set it to
  "<name> – <business>" on the engineer's RustDesk.

## Calls I made (owner can correct)
- Manual approval of sign-ups (owner didn't pick; recommended to start).
- Engineer page local-only (no login needed, nothing exposed); remote engineer access is a later add.
- Session data in memory + JSONL log file; no database on the engineer PC.
- Codes 15 min, single use; Keep-mode tokens until the engineer removes the client.

## Left to the builder
Exact UI styling (follow VP site style), file layout, test tooling, installer technology.

## Open risks (gate go-live) — see PLAN.md "Gaps": ESET/other AV, office firewalls, keep-mode config
persistence, approve-mode click-only on installed clients, CVE fix in pinned version.
