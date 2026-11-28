"""Add the VP Remote header link (after Contact in .nav-links) and the box script to every page.
Usage: python -I add_remote_link.py <site_dir> <box_script_src>
Idempotent; preserves each file's bytes/line endings apart from the two insertions."""
import pathlib
import re
import sys

site = pathlib.Path(sys.argv[1])
src = sys.argv[2]
LINK = b'<li><a href="#remote-support" data-vp-remote-open>Remote support</a></li>'
SCRIPT = ('<script src="%s" data-top="72px" defer></script>' % src).encode()
# Mid-size screens: the menu was sized for seven items. Hide Home there (the logo links home) and tighten spacing.
STYLE = (b'<style id="vp-remote-nav">@media(min-width:961px) and (max-width:1380px){'
         b'.nav-links>li:first-child{display:none}.nav-links{gap:1.05rem}.nav-links a{letter-spacing:.06em}}'
         b'@media(min-width:961px) and (max-width:1180px){.nav-links{gap:.75rem}.nav-links a{font-size:.72rem;letter-spacing:.03em}}</style>')
CONTACT = re.compile(rb'<li><a href="/contact"(?: aria-current="page")?>Contact</a></li>')

changed = skipped = 0
for page in site.rglob('*.html'):
    data = page.read_bytes()
    if b'data-vp-remote-open' in data:
        skipped += 1
        continue
    nav = data.find(b'class="nav-links"')
    if nav < 0:
        skipped += 1
        continue
    m = CONTACT.search(data, nav)
    if not m:
        skipped += 1
        continue
    data = data[:m.end()] + LINK + data[m.end():]
    head = data.find(b'</head>')
    if head >= 0 and b'id="vp-remote-nav"' not in data:
        data = data[:head] + STYLE + b'\n' + data[head:]
    body = data.rfind(b'</body>')
    if body >= 0 and b'/box.js' not in data:
        data = data[:body] + SCRIPT + b'\n' + data[body:]
    page.write_bytes(data)
    changed += 1
print(f'changed {changed}, skipped {skipped}')
