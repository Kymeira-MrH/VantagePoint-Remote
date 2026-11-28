"""Add VP Remote to a static site: a "Remote support" header link (after Contact in .nav-links),
the box script, a mid-size menu style, and optionally a footer "Staff login" link to the admin page.

Usage: python -I add-header-link.py <site_dir> <remote_base_url> [--staff-link] [--light-class light-mode]
Example: python -I add-header-link.py output https://remote.vpnetworks.co.uk --staff-link --light-class light-mode
Idempotent; preserves each file's bytes/line endings apart from the insertions."""
import argparse
import pathlib
import re

ap = argparse.ArgumentParser()
ap.add_argument('site')
ap.add_argument('base')
ap.add_argument('--staff-link', action='store_true')
ap.add_argument('--light-class', default='')
args = ap.parse_args()

site = pathlib.Path(args.site)
base = args.base.rstrip('/')
if not re.fullmatch(r'https?://[A-Za-z0-9.:-]+', base):
    raise SystemExit('remote_base_url must look like https://remote.example.com')
if args.light_class and not re.fullmatch(r'[A-Za-z0-9_-]+', args.light_class):
    raise SystemExit('--light-class must be a plain class name')

LINK = b'<li><a href="#remote-support" data-vp-remote-open>Remote support</a></li>'
light = f' data-light-class="{args.light_class}"' if args.light_class else ''
SCRIPT = f'<script src="{base}/box.js" data-top="72px"{light} defer></script>'.encode()
STAFF = f' &middot; <a href="{base}/remote/admin/" rel="nofollow" style="color:inherit">Staff login</a>'.encode()
# Mid-size screens: the menu was sized for seven items. Hide Home there (the logo links home) and tighten spacing.
STYLE = (b'<style id="vp-remote-nav">@media(min-width:961px) and (max-width:1380px){'
         b'.nav-links>li:first-child{display:none}.nav-links{gap:1.05rem}.nav-links a{letter-spacing:.06em}}'
         b'@media(min-width:961px) and (max-width:1180px){.nav-links{gap:.75rem}.nav-links a{font-size:.72rem;letter-spacing:.03em}}</style>')
CONTACT = re.compile(rb'<li><a href="/contact"(?: aria-current="page")?>Contact</a></li>')
FOOTER = re.compile(rb'<div class="footer-copy">.*?</div>', re.S)

changed = skipped = 0
for page in site.rglob('*.html'):
    data = original = page.read_bytes()
    nav = data.find(b'class="nav-links"')
    m = CONTACT.search(data, nav) if nav >= 0 else None
    if m and b'data-vp-remote-open' not in data:
        data = data[:m.end()] + LINK + data[m.end():]
        head = data.find(b'</head>')
        if head >= 0 and b'id="vp-remote-nav"' not in data:
            data = data[:head] + STYLE + b'\n' + data[head:]
        body = data.rfind(b'</body>')
        if body >= 0 and b'/box.js' not in data:
            data = data[:body] + SCRIPT + b'\n' + data[body:]
    if args.staff_link and b'/remote/admin/' not in data:
        f = FOOTER.search(data)
        if f:
            end = f.end() - len(b'</div>')
            data = data[:end] + STAFF + data[end:]
    if data != original:
        page.write_bytes(data)
        changed += 1
    else:
        skipped += 1
print(f'changed {changed}, unchanged {skipped}')
