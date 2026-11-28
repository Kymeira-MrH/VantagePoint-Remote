# VP Remote v3 — a VantagePoint product (28 Nov 2026)

## Why v3
v2 used the official RustDesk client and pointed it at our page through its file name. Live tests showed it
breaks once RustDesk is installed or already running (the installed copy forgets the address), so the website
became a one-off doorway to plain RustDesk. Owner: it must be **a VantagePoint product**, not a doorway.

## What the owner wants (in his words, condensed)
- Client: press **Remote support**, type a fresh code, sit back. First visit installs VP Remote once.
- Every session is temporary: new code each time, cleaned up when finished, client accepts each time.
- Engineer: sees clients on the admin page (who is online, who is asking), Connect, Done.
- VantagePoint's own branded app, not RustDesk. Other engineers later.

## Decisions (owner opted out of further questions: "people have built this")
- **Audience first: VantagePoint's own clients** (one app, VP admin). Other engineers later. (Claude's call.)
- **App = fork of RustDesk** (`Kymeira-MrH/vp-remote-app`, public, AGPL) with a small VP patch:
  - `APP_NAME = "VP Remote"` (also separates its settings folder from any stock RustDesk).
  - Locked settings (`OVERWRITE_SETTINGS`): `api-server = https://remote.vpnetworks.co.uk`,
    `approve-mode = click` (no password access: every session needs Accept).
  - Loaded by our own loader next to `load_custom_client()` in `src/common.rs` (no RustDesk-signed file).
  - Later: VP icon/logo, VantagePoint rendezvous server + key (`RENDEZVOUS_SERVERS`, `RS_PUB_KEY`).
- **Build:** GitHub Actions in the fork, Windows only (`VP Remote - Windows build`, `windows-only` input).
- **Connections:** RustDesk public servers for now; own server later (needs an always-on host + router ports).
- **Signing:** unsigned while testing; code-signing certificate (~£200–400/yr) decided by the owner at the end.

## How identification works in v3
- Installed VP Remote reports to `<api>/api/heartbeat` and `/api/sysinfo` with its RustDesk ID
  (no token in the path). The Worker gains root-level report routes that match by RustDesk ID
  -> engineer page knows each known client's online/offline state.
- First visit: the website download keeps the per-session token in the file name (first run reports to the
  session), so the code-entry visit is linked to the PC's ID; the typed-ID safety net stays.
- Repeat visit: code on the website -> known client marked asking -> Connect -> Accept. No download.

## Status
- [x] Fork created; Windows-only build switch; first stock build started (run 46162749551).
- [ ] Prove stock build -> add VP patch -> build VP Remote.exe.
- [ ] Worker: root-level `/api/heartbeat` + `/api/sysinfo` by RustDesk ID; website serves VP Remote.exe.
- [ ] End-to-end on laptop: first visit, repeat visit (no download), Done, temporary sessions.
- [ ] Branding (icon), own server, signing — later.
