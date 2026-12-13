/* VP Remote website box — "Remote support" button + panel.
 * Usage: <script src="https://<your-remote-address>/box.js" defer></script>
 * Optional: data-server="https://<your-remote-address>" (defaults to where this script came from).
 * Optional: data-position="left" | "top-right" | "top-left" (default bottom-right); top uses data-top (default 80px).
 * Header link instead of the floating button: give any link on the page data-vp-remote-open, e.g.
 *   <a href="#remote-support" data-vp-remote-open>Remote support</a>
 * The panel then drops from the top right; data-top="72px" sets how far down (default 80px).
 * data-light-class="light-mode": follow the site's light-mode class on <body> (used by the "mono" theme).
 * Runs in a shadow root so it neither inherits nor leaks page styles. Text is set with textContent only. */
(function (root) {
  'use strict';

  const KEEP_KEY = 'vpRemoteKeep';
  const LAST_KEY = 'vpRemoteLast';
  const TOKEN_RE = /^[A-Za-z0-9_-]{22}$/;
  const GENERIC_ERROR = 'Something went wrong. Please ring your engineer.';

  const cleanCode = (s) => String(s || '').replace(/\D/g, '').slice(0, 6);
  const formatCode = (s) => (s.length > 3 ? `${s.slice(0, 3)} ${s.slice(3)}` : s);

  function isWindowsDesktop(ua) {
    return /Windows NT/.test(ua) && !/Windows Phone|Mobile|Android/.test(ua);
  }

  /** getStorage is a function (or a storage object): reading window.localStorage itself throws when site data is blocked. */
  function keepStore(getStorage, key) {
    const storage = () => (typeof getStorage === 'function' ? getStorage() : getStorage);
    return {
      get() {
        try {
          const v = storage().getItem(key);
          return typeof v === 'string' && TOKEN_RE.test(v) ? v : null;
        } catch { return null; }
      },
      set(v) { try { storage().setItem(key, v); } catch { /* blocked: keep works, just no recognition */ } },
      clear() { try { storage().removeItem(key); } catch { /* ignore */ } },
    };
  }

  /** data-position: right (default), left, top-right, top-left. */
  const side = (value) => (/left$/.test(String(value || '').toLowerCase()) ? 'left' : 'right');
  const atTop = (value) => /^top-/.test(String(value || '').toLowerCase());

  /** A site link with data-vp-remote-open replaces the floating button; the panel then drops from the top. */
  const placement = ({ hasHeaderLink, position }) => ({
    floating: !hasHeaderLink,
    side: side(position),
    top: Boolean(hasHeaderLink) || atTop(position),
  });

  function outcome(status, body) {
    if (status === 200 && body && body.open) return { state: 'open', keepToken: body.keepToken };
    if (status === 200 && body && body.start && body.download) return { state: 'start', download: body.download, keepToken: body.keepToken || null, lastToken: body.lastToken || null };
    if (status === 200 && body && body.download) return { state: 'download', download: body.download, keepToken: body.keepToken || null, lastToken: body.lastToken || null };
    const message = body && typeof body.error === 'string' ? body.error : GENERIC_ERROR;
    return { state: 'error', message };
  }

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = { cleanCode, formatCode, isWindowsDesktop, keepStore, outcome, side, placement };
  }
  if (typeof document === 'undefined') return;

  const script = document.currentScript;
  const server = ((script && script.dataset.server) || (script && new URL(script.src).origin) || '').replace(/\/+$/, '');
  if (!server) return;
  const api = `${server}/api/remote`;
  const keep = keepStore(() => root.localStorage, KEEP_KEY);
  const last = keepStore(() => root.localStorage, LAST_KEY);

  const CSS = `
  :host { all: initial; --accent: #f5b335; --bg: #1a1816; --line: #4a4234; --ink: #ece7de; --muted: #b3ab9e; --dim: #8a8377; --ok: #7fc38a; --font: 'IBM Plex Sans', system-ui, -apple-system, 'Segoe UI', sans-serif; --mono: 'IBM Plex Mono', ui-monospace, Consolas, monospace; --head: var(--font); --accent-ink: #1a1408; --radius: 12px; --radius-sm: 10px; --radius-btn: 999px; }
  * { box-sizing: border-box; }
  .btn-open { position: fixed; z-index: 2147483000; right: max(16px, calc(env(safe-area-inset-right, 0px) + 16px)); bottom: calc(env(safe-area-inset-bottom, 0px) + 16px); display: flex; gap: 10px; align-items: center; background: var(--bg); color: var(--ink); border: 1px solid var(--line); border-radius: var(--radius); padding: 12px 16px; cursor: pointer; font: 500 15px/1 var(--font); box-shadow: 0 18px 40px -18px rgba(0,0,0,.8); }
  .btn-open:hover, .btn-open:focus-visible { border-color: var(--accent); outline: none; }
  .dot { width: 9px; height: 9px; border-radius: 50%; background: var(--dim); }
  .dot.open { background: #22c55e; box-shadow: 0 0 0 0 rgba(34,197,94,.6); }
  @media (prefers-reduced-motion: no-preference) { .dot.open { animation: vprpulse 2.4s ease-out infinite; } @keyframes vprpulse { 0% { box-shadow: 0 0 0 0 rgba(34,197,94,.55); } 70% { box-shadow: 0 0 0 7px rgba(34,197,94,0); } 100% { box-shadow: 0 0 0 0 rgba(34,197,94,0); } } }
  .panel { position: fixed; z-index: 2147483001; right: max(16px, calc(env(safe-area-inset-right, 0px) + 16px)); bottom: calc(env(safe-area-inset-bottom, 0px) + 76px); width: min(380px, calc(100vw - 32px)); max-height: calc(100vh - 100px); overflow: auto; background: var(--bg); color: var(--ink); border: 1px solid var(--line); border-radius: var(--radius); padding: 22px; display: grid; gap: 14px; box-shadow: 0 30px 70px -20px rgba(0,0,0,.85); font: 400 15.5px/1.5 var(--font); }
  .panel[hidden] { display: none; }
  .brand { display: flex; gap: 12px; align-items: center; padding-right: 28px; }
  .brand img { height: 36px; width: auto; }
  h2 { margin: 0; font: 600 22px/1.2 var(--head); }
  p { margin: 0; color: var(--muted); }
  .st { font-size: 14px; color: var(--dim); }
  .x { position: absolute; top: 10px; right: 12px; background: none; border: 0; color: var(--dim); font-size: 24px; cursor: pointer; line-height: 1; }
  .x:focus-visible { outline: 2px solid var(--accent); border-radius: 4px; }
  label.lbl, legend.lbl { font-size: 14px; color: var(--dim); }
  .modes { border: 0; margin: 0; padding: 0; display: grid; gap: 8px; }
  .modes legend { padding: 0; margin-bottom: 6px; }
  .opt { display: flex; gap: 10px; align-items: flex-start; padding: 10px 12px; border: 1px solid var(--line); border-radius: var(--radius-sm); cursor: pointer; }
  .opt input { margin-top: 4px; accent-color: var(--accent); }
  .opt span { display: grid; gap: 2px; }
  .opt:has(input:checked) { border-color: var(--accent); }
  input.code { background: transparent; border: 0; border-bottom: 1px solid var(--line); font: 500 30px/1 var(--mono); letter-spacing: .3em; padding: 8px 0; width: 100%; color: var(--ink); border-radius: 0; }
  input.code:focus { outline: none; border-bottom-color: var(--accent); }
  fieldset { border: 0; margin: 0; padding: 0; display: grid; gap: 8px; }
  legend { font-size: 14px; color: var(--dim); padding: 0; margin-bottom: 6px; }
  .choice { display: grid; grid-template-columns: auto 1fr; gap: 2px 10px; align-items: start; padding: 10px 12px; border: 1px solid var(--line); border-radius: var(--radius-sm); cursor: pointer; }
  .choice:has(input:checked) { border-color: var(--accent); }
  .choice input { margin: 4px 0 0; accent-color: var(--accent); }
  .choice b { font-weight: 600; color: var(--ink); }
  .choice span { grid-column: 2; font-size: 13.5px; color: var(--muted); }
  .go { display: block; width: 100%; text-align: center; text-decoration: none; background: var(--accent); color: var(--accent-ink); border: 0; border-radius: var(--radius-btn); padding: 14px; font: 600 16px/1 var(--font); cursor: pointer; }
  .go:hover { filter: brightness(1.07); }
  .go:focus-visible { outline: 2px solid var(--ink); outline-offset: 2px; }
  .go:disabled { opacity: .6; cursor: default; }
  .link { color: var(--accent); background: none; border: 0; padding: 0; font: inherit; cursor: pointer; text-decoration: underline; }
  .msg { font-size: 14.5px; color: var(--muted); min-height: 1em; }
  .msg.err { color: #f0a37a; }
  ol { margin: 0; padding-left: 20px; color: var(--muted); display: grid; gap: 6px; }
  ol b { color: var(--ink); }
  .trust { font-size: 13px; color: var(--dim); border-top: 1px solid var(--line); padding-top: 12px; display: grid; gap: 4px; }
  .trust a { color: var(--dim); }
  :host([data-theme="mono"]) { --bg: #111111; --line: rgba(255,255,255,0.14); --ink: #fafafa; --muted: #a3a3a3; --dim: #737373; --accent: #ffffff; --accent-ink: #080808; --font: 'Inter', system-ui, -apple-system, 'Segoe UI', sans-serif; --head: 'Syne', 'Inter', sans-serif; --radius: 4px; --radius-sm: 2px; --radius-btn: 2px; }
  :host([data-theme="mono"]) h2 { font-weight: 700; letter-spacing: -.01em; }
  :host([data-theme="mono"]) .go, :host([data-theme="mono"]) .btn-open { text-transform: uppercase; letter-spacing: .08em; font-size: 13px; }
  :host([data-theme="mono"][data-light]) { --bg: #f0f4f8; --line: rgba(0,120,180,0.25); --ink: #1a2332; --muted: #4a5f7a; --dim: #4a5f7a; --accent: #0078b4; --accent-ink: #ffffff; }
  :host(.left) .btn-open, :host(.left) .panel { right: auto; left: max(16px, calc(env(safe-area-inset-left, 0px) + 16px)); }
  :host(.no-float) .btn-open { display: none; }
  :host(.top) .panel { bottom: auto; top: var(--top, 80px); max-height: calc(100vh - var(--top, 80px) - 16px); }
  :host(.top:not(.no-float)) .btn-open { bottom: auto; top: var(--top, 80px); }
  :host(.top:not(.no-float)) .panel { top: calc(var(--top, 80px) + 56px); max-height: calc(100vh - var(--top, 80px) - 72px); }
  @media (prefers-reduced-motion: no-preference) { .panel:not([hidden]) { animation: rise .18s ease-out; } @keyframes rise { from { opacity: 0; transform: translateY(8px); } } }
  `;

  function h(tag, attrs, ...children) {
    const n = document.createElement(tag);
    for (const [k, v] of Object.entries(attrs || {})) {
      if (k === 'class') n.className = v;
      else if (k === 'text') n.textContent = v;
      else if (k.startsWith('on')) n.addEventListener(k.slice(2), v);
      else if (v === true) n.setAttribute(k, '');
      else if (v !== false && v != null) n.setAttribute(k, v);
    }
    for (const c of children) if (c) n.append(c);
    return n;
  }

  function build() {
    const place = placement({
      hasHeaderLink: Boolean(document.querySelector('[data-vp-remote-open]')),
      position: script && script.dataset.position,
    });
    const classes = [place.side, place.floating ? '' : 'no-float', place.top ? 'top' : ''].filter(Boolean).join(' ');
    const host = h('div', { 'data-vp-remote': '', class: classes });
    if (script && /^\d{1,3}px$/.test(script.dataset.top || '')) host.style.setProperty('--top', script.dataset.top);
    const shadow = host.attachShadow({ mode: 'open' });
    const dot = h('i', { class: 'dot' });
    const openBtn = h('button', { class: 'btn-open', type: 'button', 'aria-expanded': 'false', 'aria-controls': 'vpr-panel' }, dot, h('span', { text: 'Remote support' }));
    const panel = h('div', { class: 'panel', id: 'vpr-panel', role: 'dialog', 'aria-labelledby': 'vpr-title', hidden: true });
    shadow.append(h('style', { text: CSS }), openBtn, panel);
    document.body.append(host);
    return { host, dot, openBtn, panel };
  }

  function init() {
    const ui = build();
    let status = null;

    let opener = ui.openBtn;

    function show(open) {
      ui.panel.hidden = !open;
      for (const el of [ui.openBtn, ...document.querySelectorAll('[data-vp-remote-open]')]) el.setAttribute('aria-expanded', String(open));
      if (open) {
        const first = ui.panel.querySelector('input.code, .go, .x');
        if (first) first.focus();
      } else if (opener && opener.isConnected) {
        opener.focus();
      }
    }

    function toggle(from) {
      opener = from;
      const opening = ui.panel.hidden;
      if (opening) renderStart();
      show(opening);
    }

    function header() {
      const brand = h('div', { class: 'brand' });
      if (status && status.brand.logoUrl && status.brand.logoUrl.startsWith('https://')) brand.append(h('img', { src: status.brand.logoUrl, alt: '' }));
      brand.append(h('h2', { id: 'vpr-title', text: status ? status.brand.title : 'Remote support' }));
      return [h('button', { class: 'x', type: 'button', 'aria-label': 'Close', text: '×', onclick: () => show(false) }), brand];
    }

    function trust() {
      const t = h('div', { class: 'trust' });
      if (status) t.append(h('span', { text: `${status.engineer.name} · ${status.engineer.phone}` }));
      t.append(h('span', { text: 'We will never call you first asking for access. You click Accept before anyone can see your screen.' }));
      t.append(h('span', { text: 'Your PC name is shared with your engineer for this session.' }));
      const foot = h('span');
      if (!status || status.poweredBy) foot.append(h('a', { href: 'https://vpnetworks.co.uk/', target: '_blank', rel: 'noopener', text: 'Powered by VP Remote · VantagePoint Networks' }), ' · ');
      foot.append(h('a', { href: 'https://github.com/rustdesk/rustdesk', target: '_blank', rel: 'noopener', text: 'RustDesk source' }));
      t.append(foot);
      return t;
    }

    function render(...body) {
      // Optional parts are passed as null; replaceChildren would print them as the text "null".
      ui.panel.replaceChildren(...header(), ...body.filter((n) => n != null), trust());
    }

    const name = () => (status ? status.engineer.name : 'your engineer');
    const app = () => (status && status.appName ? status.appName : 'RustDesk');
    const fileName = () => app().replace(/[^A-Za-z0-9]+/g, '-');
    const phone = () => (status ? status.engineer.phone : '');

    function renderUnsupported() {
      render(h('p', { text: `Remote support works on Windows PCs for now. Please ring ${name()}${phone() ? ` on ${phone()}` : ''}.` }));
    }

    function renderForm(errorText) {
      const input = h('input', { class: 'code', id: 'vpr-code', inputmode: 'numeric', autocomplete: 'one-time-code', placeholder: '000 000', maxlength: '7', 'aria-describedby': 'vpr-msg' });
      input.addEventListener('input', () => { input.value = formatCode(cleanCode(input.value)); });
      const msg = h('p', { class: `msg${errorText ? ' err' : ''}`, id: 'vpr-msg', 'aria-live': 'polite', text: errorText || '' });
      const go = h('button', { class: 'go', type: 'submit', text: 'Connect' });
      const form = h('form', { novalidate: true }, h('label', { class: 'lbl', for: 'vpr-code', text: 'Session code' }), input);
      form.style.display = 'grid';
      form.style.gap = '14px';
      // A PC we already know skips the choice: it is set up for next time.
      const choice = keep.get() ? null : modeChoice();
      if (choice) form.append(choice);
      form.append(go, msg);
      form.addEventListener('submit', async (e) => {
        e.preventDefault();
        const code = cleanCode(input.value);
        if (code.length !== 6) { msg.className = 'msg err'; msg.textContent = `Enter the 6 digits ${name()} gave you.`; input.focus(); return; }
        go.disabled = true;
        msg.className = 'msg';
        msg.textContent = 'Checking…';
        const picked = form.querySelector('input[name="vpr-mode"]:checked');
        await submit(code, picked ? picked.value : 'keep');
      });
      const hours = status && !status.open ? h('p', { class: 'st', text: 'Outside our usual hours, but if we gave you a code you can go ahead.' }) : null;
      render(hours, h('p', { text: `${name()} gives you a 6-digit code on the phone. Enter it here to let ${name()} help you.` }), form);
      input.focus();
    }

    /** First visit: help just this once (nothing installed) or set up for next time (installed). */
    function modeChoice() {
      const option = (value, title, hint, checked) => {
        const radio = h('input', { type: 'radio', name: 'vpr-mode', value });
        radio.checked = checked;
        return h('label', { class: 'opt' }, radio, h('span', {}, h('b', { text: title }), h('span', { class: 'st', text: hint })));
      };
      return h('fieldset', { class: 'modes' }, h('legend', { class: 'lbl', text: 'How often will you need help?' }),
        option('once', 'Just this once', 'Nothing stays on your PC.', true),
        option('keep', 'Set up for next time', `${app()} stays installed. Next time you just open it and type a code.`, false));
    }

    async function submit(code, mode = 'keep') {
      let res;
      let body = {};
      try {
        res = await fetch(`${api}/code`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ code, mode, keepToken: keep.get() || undefined, lastToken: last.get() || undefined }) });
        body = await res.json().catch(() => ({}));
      } catch {
        return renderForm(`Can't reach remote support right now. Please ring ${name()}.`);
      }
      const out = outcome(res.status, body);
      if (out.state === 'error') return renderForm(out.message);
      if (out.state === 'open') { keep.set(out.keepToken); return renderReady(out.keepToken); }
      if (out.keepToken) keep.set(out.keepToken);
      if (out.lastToken) last.set(out.lastToken);
      if (out.state === 'start') return renderStartApp(out.download, out.keepToken);
      return renderDownload(out.download, out.keepToken || out.lastToken, Boolean(out.keepToken));
    }

    function startDownload(path) {
      const a = h('a', { href: `${server}${path}` });
      a.style.display = 'none';
      ui.panel.append(a);
      a.click();
      a.remove();
    }

    /** Safety net: the client types the ID shown in their RustDesk window. */
    function idForm(token) {
      const input = h('input', { class: 'code', inputmode: 'numeric', placeholder: '123 456 789', maxlength: '13', 'aria-label': 'Your RustDesk ID' });
      const msg = h('p', { class: 'msg', 'aria-live': 'polite' });
      const send = h('button', { class: 'link', type: 'submit', text: 'Send my ID' });
      const form = h('form', { novalidate: true }, h('p', { class: 'st', text: `${name()} can't see you? Type the ID shown under "ID" in your ${app()} window:` }), input, send, msg);
      form.style.display = 'grid';
      form.style.gap = '8px';
      form.addEventListener('submit', async (e) => {
        e.preventDefault();
        msg.className = 'msg';
        msg.textContent = 'Sending…';
        try {
          const r = await fetch(`${api}/claim`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ token, id: input.value }) });
          const j = await r.json().catch(() => ({}));
          if (r.ok) msg.textContent = `Thanks. ${name()} can see you now. Click Accept when asked.`;
          else { msg.className = 'msg err'; msg.textContent = j.error || GENERIC_ERROR; }
        } catch { msg.className = 'msg err'; msg.textContent = GENERIC_ERROR; }
      });
      return form;
    }

    const openFile = () => h('li', {}, 'Open the file that just downloaded (', h('b', { text: `${fileName()}--….exe` }), '). If Windows asks, click Run.');
    const accept = () => h('li', {}, 'When ', h('b', { text: name() }), ' connects, click ', h('b', { text: 'Accept' }), '.');

    function renderDownload(path, token, keepIt = true) {
      startDownload(path);
      const steps = keepIt
        ? h('ol', {}, openFile(),
          h('li', {}, `In ${app()}, click `, h('b', { text: 'Install' }), '. You only do this once.'),
          h('li', {}, `If ${app()} says the service is not running, click it to `, h('b', { text: 'start' }), ' it.'),
          accept())
        : h('ol', {}, openFile(),
          h('li', {}, 'Leave the window open. You do not need to install anything.'),
          accept(),
          h('li', {}, `When we have finished, close ${app()}. You can delete the file from your Downloads.`));
      const next = keepIt
        ? h('p', { class: 'st' }, 'Next time: click Start, type ', h('b', { text: app() }), ' and open it, then type your new code here. You can delete the downloaded file once it is installed.')
        : null;
      render(
        h('p', { text: 'Your download has started.' }), steps, next,
        h('button', { class: 'link', type: 'button', text: "Download didn't start? Try again", onclick: () => startDownload(path) }),
        token ? idForm(token) : null,
      );
    }

    /** Returning client whose installed app is not running: start it from the Start menu, not Downloads. */
    function renderStartApp(path, token) {
      render(
        h('p', {}, h('b', { text: `Welcome back. ${app()} is already on this PC.` })),
        h('ol', {},
          h('li', {}, 'Click ', h('b', { text: 'Start' }), ', type ', h('b', { text: app() }), ' and open it.'),
          h('li', {}, 'Leave it open. ', h('b', { text: name() }), ' will connect in a moment.'),
          h('li', {}, 'When asked, click ', h('b', { text: 'Accept' }), '.')),
        idForm(token),
        h('button', { class: 'link', type: 'button', text: `Can't find ${app()}? Download it again`, onclick: () => renderDownload(path, token, true) }),
      );
    }

    /** Returning client: RustDesk is already installed on this PC. Nothing to download. */
    function renderReady(token) {
      render(
        h('p', {}, h('b', { text: 'Thanks. That is all you need to do.' })),
        h('p', {}, h('b', { text: name() }), ` can see you are asking for help and will connect in a moment. When ${app()} asks, click `, h('b', { text: 'Accept' }), '.'),
        idForm(token),
        h('button', { class: 'link', type: 'button', text: `${app()} not on this PC any more? Download it again`, onclick: () => renderDownload(`/api/remote/download/${token}`, token) }),
      );
    }

    function renderStart() {
      if (!isWindowsDesktop(navigator.userAgent)) return renderUnsupported();
      return renderForm('');
    }

    ui.openBtn.addEventListener('click', () => toggle(ui.openBtn));
    document.addEventListener('click', (e) => {
      const link = e.target instanceof Element && e.target.closest('[data-vp-remote-open]');
      if (!link) return;
      e.preventDefault();
      toggle(link);
    });
    ui.panel.addEventListener('keydown', (e) => { if (e.key === 'Escape') show(false); });

    // Follow the site's own light-mode switch, e.g. data-light-class="light-mode" (class on <body>).
    const lightClass = script && script.dataset.lightClass;
    if (lightClass && /^[A-Za-z0-9_-]+$/.test(lightClass)) {
      const sync = () => ui.host.toggleAttribute('data-light', document.body.classList.contains(lightClass));
      sync();
      new MutationObserver(sync).observe(document.body, { attributes: true, attributeFilter: ['class'] });
    }

    fetch(`${api}/status`).then((r) => r.json()).then((s) => {
      status = s;
      if (s.brand.theme === 'mono') ui.host.setAttribute('data-theme', 'mono');
      else if (/^#[0-9a-f]{6}$/i.test(s.brand.accent)) ui.host.style.setProperty('--accent', s.brand.accent);
      ui.dot.classList.add('open'); // green: remote support is online
      ui.dot.title = 'Remote support is online';
    }).catch(() => { ui.dot.title = 'Remote support is offline'; });
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})(typeof window !== 'undefined' ? window : globalThis);
