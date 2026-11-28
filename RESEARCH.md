# VP Remote — research log

Goal (owner, 28 Nov 2026): client on any PC/IP visits the engineer's website, clicks Remote support,
types a 6-digit code the engineer generated on a private page, and the engineer gets remote control.
No subscriptions or third-party sign-ups. Must be installable by any engineer (us, Ashley at Boondock).

## Hard limits (verified)
- **A web page alone cannot control a PC.** Browsers can share a screen (view-only, getDisplayMedia)
  but never inject mouse/keyboard; something must run on the client PC.
  Sources: W3C public-webrtc list 2019-03; discuss-webrtc thread; MDN Screen Capture API.
- **Quick Assist cannot be driven from a website.** No public API; its code is generated in the
  helper's Quick Assist app and typed into the client's Quick Assist app. Helper needs a Microsoft account.
  Windows only, poor with UAC prompts, heavily abused by scammers.
- **The client-side program must be signed and trusted by antivirus**, or it is blocked on client PCs.

## Option 1 — MeshCentral 1.3.2 (tested 28 Nov 2026) — REJECTED
- Fits the flow perfectly on paper: `/invite` page takes a POST `inviteCode`; invite codes are any
  strings on a device group (so 6 digits works); wrong codes count as failed logins (IP blocking);
  flag 1 = run-without-install agent. Confirmed in source (webserver.js handleInviteRequest,
  meshuser.js editmesh, meshctrl.js editdevicegroup --invitecodes).
- **Blocker:** Windows Defender quarantined `meshcentral-data/agentbuilds/legacy-1.2.6/MeshService.exe`
  as `HackTool:Win32/Meshagent.MBZ!MTB` (severity 4) the moment the server built it on ByteMe,
  08:26 28 Nov 2026. Deliberate classification (attackers abuse MeshAgent), so every client PC with
  Defender would block the download. Signing our own copy costs a certificate and may not clear a
  behaviour-based HackTool detection. Tactical RMM's signed agents need paid sponsorship.
- Leftovers: `dev-server/` (local test install, localhost only, stopped). `tools/New-SupportCode.ps1`
  (MeshCentral code tool, unused).

## Option 2 — RustDesk (tested 28 Nov 2026) — PROMISING
- Official Windows client 1.5.3 (released 11 Sep 2026), `rustdesk-1.5.3-x86_64.exe`, 26,233,712 bytes.
- Authenticode signature **Valid**, signer CN=PURSLANE (RustDesk's publisher), Singapore.
- Defender custom scan (MpCmdRun -ScanType 3): **no threats**, file left in place.
- Caveats: some AV vendors and secondary sources report PUA flags on RustDesk; fake download sites
  (e.g. rustdesk[.]work, Jan 2026) bundle backdoors — only ever link the official GitHub release.
  CVE-2026-131827 (local privilege escalation, client 1.5.0) — confirm fixed in 1.5.3 before go-live.
- Free (OSS) RustDesk flow is reversed: client's program shows ID + one-time password, client reads
  it to the engineer. Engineer-issued pairing code / custom preset client = RustDesk Server Pro (paid)
  or self-built client (unsigned -> AV risk, same problem as MeshCentral).
- Self-hosted RustDesk server (hbbs/hbbr) is free OSS but needs TCP/UDP ports 21115-21119 open on the
  engineer's router; Cloudflare Tunnel cannot carry it. RustDesk's free public servers need no setup.

## Option 2b — RustDesk + our own pairing page — CHOSEN (spike passed 28 Nov 2026)
Keeps the owner's flow (engineer issues the code) with only the official, signed RustDesk client.

Source facts (rustdesk 1.5.3):
- `src/custom_server.rs`: the exe file name carries server settings. Besides `rustdesk-host=..,key=..,api=..`,
  it accepts `rustdesk--<config>.exe` where `<config>` = **reverse( URL-safe base64( JSON ) )** of
  `{"host","key","api","relay"}`. Plain JSON is accepted **unsigned** (line 34). URL-safe base64 has no
  `/` or `+`, so `api` can be a full URL with a path — impossible with the plain `api=` form.
- `src/common.rs get_api_server_`: api from the exe name is used verbatim; heartbeat URL = `<api>/api/heartbeat`.
- `src/hbbs_http/sync.rs`: client POSTs `<api>/api/sysinfo` (id, hostname, username, os, cpu, memory,
  uuid, version) and `<api>/api/heartbeat` (id, uuid, ver) on a timer.
- `src/server/connection.rs` ~3066: login with **empty password** -> connection manager opens on the
  client with Accept/Dismiss. So the engineer connects by ID with no password; client clicks Accept.

Spike on ByteMe, 08:32 28 Nov 2026 (localhost only: host/relay 127.0.0.1, api http://127.0.0.1:8099/c/TESTTOKEN42):
- Renamed exe (138-char name) — Authenticode still **Valid**.
- Within 4 s: `POST /c/TESTTOKEN42/api/sysinfo` with id 123456789, hostname, username, Windows 11 Pro,
  then `/api/heartbeat` every ~15 s. **Portable (not installed) mode reports.**
- Defender: no detection from RustDesk (the only recent detections were the 08:26 MeshService.exe ones).
- Side effect: "portable" run unpacks ~65 MB to `%LOCALAPPDATA%\rustdesk` and runs from there. No Start
  menu entry, no Run key. Test copy removed; owner's existing `%APPDATA%\RustDesk` backed up and restored.
- Note: our response `{}` was accepted; the client keeps heartbeating.

Still to prove: real connection over RustDesk public servers (host/key empty) with a cross-network
client, Accept prompt, UAC elevation request, Mac client behaviour (no exe-name config on macOS —
needs `--config` or manual paste), CVE-2026-131827 fixed in 1.5.3, browser keeps the long file name.

## Option 3 — Paid services (not chosen: no purchases until finished)
Zoho Assist, ScreenConnect, Splashtop SOS, BeyondTrust: signed clients and a real
"client enters code on your web page" flow (BeyondTrust/Zoho have session APIs).

## Sources
- https://docs.meshcentral.com/meshcentral/assistant/
- https://discussion.scottibyte.com/t/remote-assistance-tools-for-the-home-lab-meshcentral/683
- https://lists.w3.org/Archives/Public/public-webrtc/2019Mar/0004.html
- https://groups.google.com/g/discuss-webrtc/c/a-QZiFFZ69M
- https://developer.mozilla.org/en-US/docs/Web/API/Screen_Capture_API/Using_Screen_Capture
- https://en.wikipedia.org/wiki/Quick_Assist
- https://github.com/rustdesk/rustdesk-server-pro/discussions/846
- https://www.openmsp.ai/blog/rustdesk-review
- https://hol.org/guard/security/cves/CVE-2026-131827-rustdesk-client-for-windows-regrecovery-missing
- https://blog.gridinsoft.com/rustdesk-appeared-on-computer/
- https://rustdesk.com/docs/en/self-host/client-configuration/
- https://cloudraptor.io/self-hosted-rmm/
- https://beyondtrust.com/docs/remote-support/how-to/integrations/api/session-gen/index.htm
