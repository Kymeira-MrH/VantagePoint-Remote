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

  function row(s, { kept }) {
    const li = el('li', 'row');
    const main = el('div', 'row-main');
    const title = el('div');
    title.append(el('span', 'pc', s.hostname || 'Waiting for RustDesk to open…'), el('span', 'mode', s.mode === 'keep' ? 'Kept' : 'Once'));
    const live = s.lastSeen && Date.now() - s.lastSeen < STALE_MS;
    const bits = [s.username, s.os, s.rustdeskId && `ID ${s.rustdeskId}`].filter(Boolean).join(' · ');
    const detail = el('div', 'detail', bits);
    const seen = el('div', `detail ${live ? 'live' : 'stale'}`, ago(s.lastSeen));
    main.append(title, detail, seen);
    const actions = el('div', 'row-actions');
    if (!kept && s.rustdeskId) {
      const a = el('a', 'btn btn-accent', 'Connect');
      a.href = `rustdesk://connection/new/${encodeURIComponent(s.rustdeskId)}`;
      actions.append(a);
    }
    if (kept) {
      const b = el('button', 'btn', 'Remove');
      b.type = 'button';
      b.addEventListener('click', async () => {
        if (!confirm(`Remove ${s.hostname || 'this client'}? Next time they will need to download RustDesk again.`)) return;
        try { await api(`/sessions/${s.token}`, { method: 'DELETE' }); refresh(); } catch (e) { showError(e.message); }
      });
      actions.append(b);
    }
    li.append(main, actions);
    return li;
  }

  const EVENT_TEXT = { created: 'code used', 'first-report': 'connected', asked: 'asked for help (kept)', removed: 'removed', expired: 'session ended' };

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
      $('asking').replaceChildren(...data.asking.map((s) => row(s, { kept: false })));
      $('kept').replaceChildren(...data.kept.map((s) => row(s, { kept: true })));
      $('askingEmpty').hidden = data.asking.length > 0;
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
