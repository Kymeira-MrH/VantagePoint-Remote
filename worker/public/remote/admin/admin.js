'use strict';
(() => {
  const API = '/remote/admin/api';
  const POLL_MS = 3000;
  const STALE_MS = 45000;
  const $ = (id) => document.getElementById(id);
  let current = null; // { code, expiresAt }

  const fmtCode = (c) => `${c.slice(0, 3)} ${c.slice(3)}`;

  function ago(t) {
    if (!t) return 'not seen yet';
    const s = Math.max(0, Math.round((Date.now() - t) / 1000));
    return s < 60 ? `seen ${s}s ago` : `seen ${Math.round(s / 60)} min ago`;
  }

  function showError(msg) {
    $('error').textContent = msg;
    $('error').hidden = !msg;
  }

  async function api(path, init) {
    const res = await fetch(`${API}${path}`, { credentials: 'same-origin', ...init });
    if (res.status === 403) { location.href = '/remote/admin/login'; throw new Error('Signed out.'); }
    if (!res.ok && res.status !== 204) throw new Error(`Server said ${res.status}`);
    return res.status === 204 ? null : res.json();
  }

  async function loadBrand() {
    try {
      const s = await (await fetch('/api/remote/status')).json();
      $('title').textContent = s.brand.title;
      document.title = `${s.brand.title} · Admin`;
      $('who').textContent = s.engineer.name;
      if (s.brand.theme === 'mono') document.documentElement.dataset.theme = 'mono';
      else if (/^#[0-9a-f]{6}$/i.test(s.brand.accent)) document.documentElement.style.setProperty('--accent', s.brand.accent);
      if (s.brand.logoUrl && s.brand.logoUrl.startsWith('https://')) { $('logo').src = s.brand.logoUrl; $('logo').hidden = false; }
      $('powered').hidden = !s.poweredBy;
      if (/^https?:\/\//.test(s.website)) $('backSite').href = s.website;
    } catch { /* branding is cosmetic */ }
  }

  function tickCode() {
    if (!current) return;
    const left = Math.round((current.expiresAt - Date.now()) / 1000);
    if (left <= 0) {
      $('code').textContent = '— — —';
      $('codeMeta').textContent = 'Code expired. Make a new one.';
      $('copyCode').disabled = true;
      current = null;
      return;
    }
    $('codeMeta').textContent = `Valid for ${Math.floor(left / 60)}:${String(left % 60).padStart(2, '0')} · works once`;
  }

  async function newCode() {
    $('newCode').disabled = true;
    try {
      current = await api('/new-code', { method: 'POST' });
      $('code').textContent = fmtCode(current.code);
      $('copyCode').disabled = false;
      tickCode();
      showError('');
    } catch (e) {
      showError(e.message);
    } finally {
      $('newCode').disabled = false;
    }
  }

  async function copyCode() {
    if (!current) return;
    try { await navigator.clipboard.writeText(current.code); $('codeMeta').textContent = 'Copied.'; } catch { /* clipboard may be blocked */ }
  }

  function el(tag, cls, text) {
    const n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text !== undefined) n.textContent = text;
    return n;
  }

  function stateText(s) {
    if (s.state === 'online') return ['Online · ready to connect', 'live'];
    if (s.state === 'installed') return ['Asking for help · RustDesk installed on their PC: click Connect, they click Accept', 'live'];
    if (s.state === 'waiting') return ['Waiting for RustDesk to open on their PC…', 'stale'];
    return [`RustDesk is closed on their PC (${ago(s.lastSeen)}) · ask them to open it`, 'stale'];
  }

  function showConnectHelp(s) {
    const id = String(s.rustdeskId);
    try { navigator.clipboard.writeText(id); } catch { /* clipboard may be blocked */ }
    const box = $('connectHelp');
    const item = (...parts) => { const li = el('li'); li.append(...parts); return li; };
    const b = (t) => el('b', '', t);
    box.replaceChildren(
      el('p', '', `Connecting to ${s.hostname || 'their PC'} · ID ${id.replace(/(\d{3})(?=\d)/g, '$1 ')} (copied)`),
      el('ol', ''),
    );
    box.lastChild.append(
      item('RustDesk opens on this PC. If it shows a ', b('password'), ' box, leave it open: they click ', b('Accept'), ' on their PC and you are in.'),
      item('Nothing opened? RustDesk is not installed on this PC: use ', b('Download RustDesk for Windows'), ' above, run it, click ', b('Install'), ', then Connect again. Or open RustDesk and paste the ID.'),
      item(b('"ID does not exist"'), '? Your RustDesk uses another server. In RustDesk: ', b('≡ → Settings → Network → ID/Relay server'), ', clear every box, OK.'),
    );
    box.hidden = false;
  }

  async function finish(tokens) {
    try {
      for (const t of tokens) await api(`/sessions/${t}/done`, { method: 'POST' }).catch(() => {});
      $('connectHelp').hidden = true;
      refresh();
      refreshLog();
    } catch (e) { showError(e.message); }
  }

  async function removeTokens(tokens, label) {
    if (!confirm(`Remove ${label} from your list?`)) return;
    try {
      for (const t of tokens) await api(`/sessions/${t}`, { method: 'DELETE' }).catch(() => {});
      refresh();
    } catch (e) { showError(e.message); }
  }

  function row(s, { kept }) {
    const li = el('li', 'row');
    const main = el('div', 'row-main');
    const title = el('div');
    title.append(el('span', 'pc', s.hostname || 'New client'));
    const bits = [s.username, s.os, s.rustdeskId && `ID ${s.rustdeskId}`].filter(Boolean).join(' · ');
    const detail = el('div', 'detail', bits);
    const [text, cls] = kept ? [ago(s.lastSeen), s.lastSeen && Date.now() - s.lastSeen < STALE_MS ? 'live' : 'stale'] : stateText(s);
    main.append(title, detail, el('div', `detail ${cls}`, text));
    const actions = el('div', 'row-actions');
    if (!kept && s.rustdeskId) {
      const a = el('a', `btn${s.online || s.state === 'installed' ? ' btn-accent' : ''}`, 'Connect');
      a.href = `rustdesk://connection/new/${encodeURIComponent(s.rustdeskId)}`;
      a.addEventListener('click', () => showConnectHelp(s));
      actions.append(a);
    }
    const x = el('button', 'btn', kept ? 'Remove' : 'Done');
    x.type = 'button';
    x.title = kept ? 'Remove this client from your list' : 'Finished helping: end this session';
    x.addEventListener('click', () => (kept
      ? removeTokens([s.token], s.hostname || 'this client')
      : finish(s.tokens || [s.token])));
    actions.append(x);
    li.append(main, actions);
    return li;
  }

  const EVENT_TEXT = { created: 'code used', 'first-report': 'connected', asked: 'asked for help', done: 'session finished', identified: 'ID entered by client', removed: 'removed', expired: 'session ended' };

  async function refreshLog() {
    try {
      const lines = await api('/log');
      $('log').replaceChildren(...lines.map((l) => {
        const when = new Date(l.t).toLocaleString('en-GB', { dateStyle: 'short', timeStyle: 'short' });
        const what = [EVENT_TEXT[l.event] || l.event, l.mode === 'keep' ? 'kept' : 'once', l.hostname].filter(Boolean).join(' · ');
        return el('li', '', `${when}  ${what}`);
      }));
      $('logEmpty').hidden = lines.length > 0;
    } catch { /* shown by refresh() */ }
  }

  async function refresh() {
    try {
      const data = await api('/sessions');
      const asking = window.VPRows.groupAsking(data.asking, Date.now());
      $('asking').replaceChildren(...asking.map((s) => row(s, { kept: false })));
      $('kept').replaceChildren(...data.kept.map((s) => row(s, { kept: true })));
      $('askingEmpty').hidden = asking.length > 0;
      $('keptEmpty').hidden = data.kept.length > 0;
      showError('');
    } catch (e) {
      showError(e.message);
    }
  }

  $('newCode').addEventListener('click', newCode);
  $('copyCode').addEventListener('click', copyCode);
  loadBrand();
  refresh();
  refreshLog();
  setInterval(refresh, POLL_MS);
  setInterval(refreshLog, POLL_MS * 5);
  setInterval(tickCode, 1000);
})();
