/* Groups "asking for help" sessions into one row per PC for the admin page. Browser + Node (tests). */
(function (root) {
  'use strict';
  const ONLINE_MS = 45000; // RustDesk checks in about every 15 s
  const ORDER = { online: 0, installed: 1, waiting: 2, closed: 3 };

  // Installed (kept) RustDesk no longer reports to the page but runs all the time on the client's PC.
  function stateOf(s, now) {
    if (!s.lastSeen) return 'waiting';
    if (now - s.lastSeen < ONLINE_MS) return 'online';
    return s.mode === 'keep' ? 'installed' : 'closed';
  }

  /** @returns {Array<object>} one row per RustDesk ID (sessions without an ID stay separate) */
  function groupAsking(sessions, now) {
    const byPc = new Map();
    for (const s of sessions) {
      const key = s.rustdeskId ? `id:${s.rustdeskId}` : `tok:${s.token}`;
      const prev = byPc.get(key);
      const newer = !prev || (s.lastSeen || s.createdAt || 0) > (prev.lastSeen || prev.createdAt || 0);
      const tokens = prev ? [...prev.tokens, s.token] : [s.token];
      byPc.set(key, newer ? { ...s, tokens } : { ...prev, tokens });
    }
    return [...byPc.values()]
      .map((r) => ({ ...r, state: stateOf(r, now), online: stateOf(r, now) === 'online' }))
      .sort((a, b) => ORDER[a.state] - ORDER[b.state] || (b.lastSeen || b.createdAt || 0) - (a.lastSeen || a.createdAt || 0));
  }

  const api = { groupAsking, ONLINE_MS };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.VPRows = api;
})(typeof window !== 'undefined' ? window : globalThis);
