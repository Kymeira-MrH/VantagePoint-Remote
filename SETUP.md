# Set up VP Remote on your website

**VP Remote by VantagePoint Networks** puts a **Remote support** button on your website. Your client clicks it,
types the 6-digit code you give them on the phone, and RustDesk connects you to their PC after they click
**Accept**. It runs free on your own Cloudflare account. You install nothing except RustDesk on your own PC.

Time: about 20 minutes. You need: a free Cloudflare account, your website, and a Windows PC with RustDesk.

> Screenshots for each step are added after our first live deployment. Steps marked **(confirm)** will be
> checked word for word then.

---

## 1. Install RustDesk on your own PC
Download it from the official site, **rustdesk.com**, and install it. This is the app you use to connect.
(Never download RustDesk from anywhere else: fake copies exist.)

## 2. Deploy VP Remote to your Cloudflare account
1. Sign in to Cloudflare (or create a free account).
2. Click **Deploy to Cloudflare** on the VP Remote page.
3. Name it `vp-remote` and click **Create and deploy**. Cloudflare creates the storage it needs for you.
4. When it finishes, note your address, for example `https://vp-remote.yourname.workers.dev`. **(confirm)**

Optional but recommended: use your own subdomain such as `remote.yourbusiness.co.uk`
(Workers > vp-remote > Settings > Domains & Routes > Add > Custom domain). This needs your domain on Cloudflare.

## 3. Fill in your details
Workers > vp-remote > **Settings > Variables and Secrets**. Edit these, then **Deploy**:

| Setting | What to put |
|---|---|
| `PUBLIC_BASE_URL` | Your address from step 2, e.g. `https://remote.yourbusiness.co.uk` |
| `ALLOWED_ORIGINS` | Your website address(es), e.g. `https://www.yourbusiness.co.uk,https://yourbusiness.co.uk` |
| `ENGINEER_NAME` | Your first name, as clients know you |
| `ENGINEER_PHONE` | The number clients ring |
| `BRAND_TITLE` | e.g. `Boondock Remote Support` |
| `BRAND_LOGO_URL` | Optional: an `https://` link to your logo |
| `BRAND_ACCENT` | Optional: your colour, e.g. `#f5b335` |
| `HOURS` | Days and hours, e.g. `1-5 09:00-17:30` (0 = Sunday) |

Leave `RUSTDESK_SHA256` as it is: it makes sure only the genuine RustDesk is ever given to your clients.

## 4. Set your admin username and password
Your admin page (`/remote/admin`) is where you make codes. Only you should be able to open it.
1. Workers & Pages > vp-remote > **Settings > Variables and Secrets > Add**.
2. **Type: Text**, name `ADMIN_USER`, value: the username you want (e.g. `ashley`).
3. **Add** again: **Type: Secret**, name `ADMIN_PASSWORD`, value: your password (10 or more characters).
   A secret is stored encrypted and can never be read back, only replaced.
4. Click **Deploy**.

Check: open `https://<your address>/remote/admin/`. You should see a sign-in page; after signing in you see
**Give a client a code**. You stay signed in on that browser for 30 days; **Sign out** returns to your website.
Five wrong passwords from one address lock sign-in for 15 minutes.

To change your password later, replace the `ADMIN_PASSWORD` secret the same way (this signs you out everywhere).

(Advanced, optional: instead of a password you can protect `/remote/admin` with Cloudflare Zero Trust Access
and set `ADMIN_EMAILS`, `ACCESS_TEAM_DOMAIN` and `ACCESS_AUD`. Leave `ADMIN_PASSWORD` unset to use that.)

## 5. Add the button to your website
Paste this line just before `</body>` on every page (or in your site's footer template):

```html
<script src="https://<your address>/box.js" defer></script>
```

Already have a chat button bottom-right? Put Remote support on the left:

```html
<script src="https://<your address>/box.js" data-position="left" defer></script>
```

Prefer a link in your menu instead of a floating button? Add this link to your header menu on every page,
styled like your other menu items, as well as the script line above. The floating button then hides itself
and the panel drops down from the top right:

```html
<a href="#remote-support" data-vp-remote-open>Remote support</a>
```

If your header is taller or shorter than 80 px, add `data-top="72px"` (your header height) to the script line.

Floating at the top right instead (just under your menu bar): `data-position="top-right" data-top="88px"`.

**Button not showing?** If your website has a Content Security Policy (a security header, e.g. in
`vercel.json`, `_headers` or your host's settings), add your VP Remote address to **script-src** and
**connect-src**, e.g. `https://remote.yourbusiness.co.uk`. Otherwise the browser silently blocks the box.

## 6. Test it
1. On your PC: open your admin page, click **New code**.
2. On a second Windows PC (or ask a friend): open your website, click **Remote support**, type the code,
   choose **Use once**, click **Connect**, open the downloaded file.
3. Within a few seconds the PC appears under **Asking for help**. Click **Connect**; RustDesk opens.
4. On the other PC, click **Accept**. You are in.

---

## How your clients use it
- **First time / new PC:** code, then **Use once** (nothing kept) or **Keep on this PC** (installed once),
  then open the download, then **Accept**.
- **Next time, if they kept it:** code, then **Open RustDesk**, then **Accept**. No download.
- They always click **Accept**. Nobody can connect without them.

## Free plan limits
Cloudflare's free plan allows **100,000 requests a day**. Codes, downloads and your admin page use very few.
The main use is clients who **kept** RustDesk: while their PC is switched on, RustDesk checks in about every
15 seconds (about 2,000 check-ins in a 9-hour office day, about 5,800 if the PC is on all day).
That means roughly **40 kept PCs on during office hours, or 15 left on day and night**, fit in the free plan.
Above that, switch the Worker to **Workers Paid** (US$5 a month) in the Cloudflare dashboard.
Removing a kept client on your admin page does not stop their installed RustDesk from checking in; ask them
to uninstall RustDesk (Windows Settings > Apps) if they no longer need it.

Settings you change in the Cloudflare dashboard are kept when VP Remote is updated (`keep_vars`).

## Troubleshooting
- **Client sees "Code not valid"**: codes work once and last 15 minutes. Make a new one.
- **"Too many tries"**: 5 wrong codes from one address blocks it for 15 minutes.
- **Client's antivirus warns about RustDesk**: it is the official, signed RustDesk; some antivirus products
  warn about any remote-control tool. The client can allow it, or you can help by phone.
- **Client never appears on your admin page**: their network may block RustDesk (some office firewalls do).
  Ask them to try from another network, or contact their IT.
- **Mac or phone**: not supported yet; the button tells them to ring you.
- **Can't sign in**: check `ADMIN_USER` and the `ADMIN_PASSWORD` secret (step 4); after 5 wrong tries wait 15 minutes.

## What is stored
Your clients' PC name, Windows username and RustDesk ID while they ask for help, and for clients who keep
RustDesk until you remove them. A short session log (no tokens). All of it in **your** Cloudflare account.
VantagePoint Networks receives nothing. Mention remote support in your privacy notice.

## Credits
Remote control by [RustDesk](https://github.com/rustdesk/rustdesk) (AGPL-3.0), served unmodified from its
official release. VP Remote is by VantagePoint Networks.
