# VP Remote by VantagePoint Networks

A **Remote support** button for an IT engineer's own website. The client types the 6-digit code their
engineer gives them, gets the official RustDesk (use once, or keep on their PC), and clicks **Accept**.
Runs free on the engineer's own Cloudflare account. No server or installer to look after.

[![Deploy to Cloudflare](https://deploy.workers.cloudflare.com/button)](https://deploy.workers.cloudflare.com/?url=https://github.com/Kymeira-MrH/VantagePoint-Remote/tree/main/worker)

**Setup guide:** [SETUP.md](SETUP.md) (about 20 minutes).

## How it works
- The website box (`/box.js`) asks for the code and the client's choice.
- The engineer's admin page (`/remote/admin`, behind Cloudflare Access) makes single-use codes and shows
  who is asking for help, with a **Connect** button that opens RustDesk.
- The client downloads the **official, signed RustDesk** release. Its file name tells it to report to this
  session only, so the engineer sees "JOHN-PC asking for help" within seconds.
- Returning clients who kept RustDesk just type a code and open it; no download.

## Develop
```
cd worker
npm install
npx wrangler dev          # needs worker/.dev.vars with DEV_NO_AUTH=1 (see wrangler.jsonc vars)
node --test "test/*.test.js"
```

## Licence
MIT (see LICENSE). RustDesk is AGPL-3.0 and is served unmodified from its official release.
