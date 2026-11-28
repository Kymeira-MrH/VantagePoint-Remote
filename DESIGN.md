# VP Remote — design v2 (owner, 28 Nov 2026)

> v1 put a server + installer on the engineer's PC. Owner: "wrong approach". The goal was always to make
> the Boondock mockup's **Remote support** box real **on the engineer's own website**. v2 does that.

## Intent
Make the mockup real for Boondock's own website: a client visits the site, clicks Remote support, types the
6-digit code Ashley gives them, and Ashley gets remote control. Nothing to install on Ashley's PC beyond the
remote tool he uses (RustDesk); for the client, the official RustDesk program, kept only if they want.
Later, the same thing is made repeatable for other engineers ("VP Remote by VantagePoint Networks").

## Flows
**Every session starts with a code.** The code is the client asking for help now.

- **New client / new PC:** Remote support -> code -> choose **Use once** or **Keep on this PC** -> download the
  official RustDesk -> open it -> Ashley's page shows "JOHN-PC asking for help" -> Ashley clicks Connect
  (opens his RustDesk) -> client clicks **Accept**.
- **Returning client who kept it (same browser):** Remote support -> code -> no download; **Open RustDesk**
  button (`rustdesk://`, registered by the installed app) -> Ashley sees "JOHN-PC asking for help (code 482 913)"
  -> Connect -> Accept.
- **Returning client, other browser/PC:** after the code: "Already installed? **Open RustDesk**. Otherwise
  **Download**." Either path links to Ashley's session.
- **Use once:** download every time; nothing kept.

## Rules
- A kept client appears on Ashley's page as **asking for help** only after entering a valid code in that
  session. Installed RustDesk alone never makes them connectable from Ashley's page.
- Client clicks Accept every connection (RustDesk, empty password -> Accept prompt; RESEARCH.md).
- Codes: 6 digits, crypto-random, single use, 15 min. Wrong codes: 5 per IP per 15 min, then 15 min block.
- Ashley's admin page is behind a login. Session log: who, which PC, start/end.

## Architecture (all part of the website, no engineer PC server)
- **Website box** (the mockup panel) -> calls the site's own `/api/remote/*`.
- **Back end = website functions + one small state store**, hosted with the site. Planned host: Cloudflare
  (Workers/Pages Functions + one Durable Object for codes/sessions + R2 for the 26 MB RustDesk file) — free
  tier, business use allowed. If Boondock's site lives elsewhere, the back end sits beside it on Cloudflare.
- Kept-client recognition: on a Keep download the site stores the client's keep id in the browser
  (localStorage + cookie). Next time the code links the session to that kept client; no download.
- RustDesk link trick unchanged (RESEARCH.md): download named `rustdesk--<encoded {api}>.exe`, api =
  `https://<site>/api/remote/c/<token>`; client reports ID/PC name there.
- **Ashley's admin page** `/remote/admin`: login, New code, clients asking for help (PC, user, kept/once,
  seen), Connect (`rustdesk://connection/new/<id>`), kept clients list, session log.

## Distribution: option B (owner, 28 Nov 2026 — "I have enough to do")
- Each engineer deploys **their own copy** to their own free Cloudflare account via a **Deploy to Cloudflare**
  button on the public GitHub repo (Kymeira-MrH/VantagePoint-Remote). Boondock is the first deployment.
- Setup = Deploy button -> fill name, phone, logo URL, accent colour -> upload/fetch official RustDesk ->
  Cloudflare Access protects `/remote/admin` (engineer's email) -> paste one `<script>` line into their site.
- VantagePoint runs nothing. No enforced sign-up, no on/off switch (code is public). Promotion instead:
  VP products page (email + LinkedIn follow next to the Deploy button, optional), LinkedIn series, blog,
  Boondock case study, and "Powered by VP Remote · VantagePoint Networks" on by default in every box.
- Public repo carries only code, setup guide, licence (proposed MIT) and README. Internal notes
  (RESEARCH.md, plans, test-PC details, business plans) stay in a private place — owner approves the
  public file list before the first push.

## Reused from v1 (built + tested on branch phase1-server-box)
codes.js, rate-limit.js, rustdesk-name.js, sessions logic, public API behaviour and messages, tests.
They move from node:http/fs into the website back end (store becomes the Durable Object's storage).
Dropped: engineer-PC server, Cloudflare Tunnel, Windows service, engineer installer.

## Branding
The box and admin page are Boondock's (logo, colours, name, phone). Later, for other engineers:
small "Powered by VP Remote · VantagePoint Networks".

## Non-goals (now)
Mac clients; VP-hosted multi-engineer service, enforced sign-up, licence on/off (option A, declined);
session recording.

## Open risks (unchanged, see PLAN.md gaps)
ESET/other AV on RustDesk; office firewalls blocking RustDesk ports; installed-client "Accept only"
setting; RustDesk version pinning/CVE; browser keeping the long file name; `rustdesk://` opening the
installed app from the browser.
