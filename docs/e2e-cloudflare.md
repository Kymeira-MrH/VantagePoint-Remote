# VP Remote — local end-to-end results (28 Nov 2026)

Setup: `wrangler dev` (4.162.0) on 127.0.0.1:8787 with `.dev.vars` (DEV_NO_AUTH=1), local Durable Object and
local R2 holding official RustDesk 1.5.3 (`rustdesk-523ba0ef….exe`, SHA-256 matches GitHub's published digest).

| Check | Result |
|---|---|
| Worker boots in the real runtime | Failed first: random value at global scope (public.js). Fixed; regression test `global-scope.test.js` |
| Status endpoint | OK; reports closed on a Saturday (UK hours) |
| Admin New code -> client code (keep) -> download | OK; 26,233,712 bytes, SHA-256 verified, file name decodes |
| Report -> admin "asking for help" | OK |
| Returning kept client + new code | `{open: true}`, no download |
| Box in browser (1280x800) | Matches Boondock mockup; no console errors |
| Admin page in browser | New code with countdown; asking + kept lists; Connect link |
| Real RustDesk run, use once | **Failed first**: 200-char file name; Windows MAX_PATH (260) refused to start it from a long folder. Fixed: api-only JSON, 22-char tokens, `/r/<token>` path, name cap 130, settings check. |
| Real RustDesk run after fix | Name 89 chars; started; admin showed the PC (hostname, Windows 11, RustDesk ID) after ~6 s |
| Defender | No detections during the run |
| Cleanup | %APPDATA%\RustDesk restored (19 files), %LOCALAPPDATA%\rustdesk removed, no RustDesk processes |

Not yet tested (needs a second PC and the live deployment): the Connect -> Accept prompt across networks,
keep-mode install persistence, `rustdesk://` opening the installed app from the browser, Cloudflare Access login.

## VP main site (local copy, 28 Nov 2026)
- `tools/add-header-link.py <site> <box.js URL>` adds "Remote support" after Contact in `.nav-links` and the
  box script on 218 pages (skips 404, privacy and the two London landing pages, which have no main menu).
- Panel opens from the header link and drops from the top right; floating button hidden; wrong code shows the
  API error (cross-origin call from :5500 to :8787 works).
- Header fit (Edge headless): 961 px clips the strategy-call button — **the original site clips there too**;
  1060-1920 px fit. 1180 px: socials run off the edge — **also in the original**. Mid-size style hides Home
  (logo links home) and tightens spacing.
