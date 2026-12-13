// VP Remote Worker entry. Routes:
//   /remote/admin/*  engineer only (password session cookie, or Cloudflare Access JWT), page from static assets, API in the hub
//   /remote/admin/login, /logout  sign in / sign out (password mode)
//   /api/remote/*    public: website box, downloads, RustDesk reports -> the hub
//   everything else  static assets (box.js, box-demo.html)
import { DurableObject, WorkerEntrypoint } from 'cloudflare:workers';
import settingsMod from './settings.js';
import publicMod from './public.js';
import adminMod from './admin.js';
import accessMod from './access.js';
import codesMod from './core/codes.js';
import limitMod from './core/rate-limit.js';
import sessionsMod from './core/sessions.js';
import storeMod from './rustdesk-store.js';
import chunkMod from './chunk-store.js';
import loginMod from './login.js';
import passwordMod from './password-auth.js';

const { readSettings } = settingsMod;
const { handlePublic } = publicMod;
const { handleAdmin, publicView } = adminMod;
const { verifyAccessJwt, createKeyFetcher } = accessMod;

const LOG_LIMIT = 500;
const BODY_LIMIT = 16384;
const ADMIN_EMAIL_HEADER = 'x-vpr-admin-email';

let keyFetcher = null;

const PUBLIC_ADMIN_FILES = new Set(['/remote/admin/login.html', '/remote/admin/admin.css']);

async function signedInEngineer(request, settings) {
  if (settings.devNoAuth) return 'dev@localhost';
  if (settings.adminPassword) {
    const ok = await passwordMod.readSessionCookie(request.headers.get('cookie'), settings.adminPassword);
    return ok ? settings.adminUser : null;
  }
  if (!settings.accessTeamDomain || !settings.accessAud) return null; // login not set up yet: locked
  keyFetcher ||= createKeyFetcher(settings.accessTeamDomain);
  const email = await verifyAccessJwt(request.headers.get('cf-access-jwt-assertion'), {
    teamDomain: settings.accessTeamDomain, aud: settings.accessAud, getKeys: keyFetcher,
  });
  return email && settings.adminEmails.includes(email) ? email : null;
}

function hubStub(env) {
  return env.HUB.get(env.HUB.idFromName('main'));
}

export default {
  async fetch(request, env) {
    let settings;
    try {
      settings = readSettings(env);
    } catch (err) {
      return new Response(`VP Remote is not set up yet: ${err.message}`, { status: 500 });
    }
    const { pathname } = new URL(request.url);
    if (pathname === '/') return publicMod.homeRedirect(settings);

    if (pathname === '/remote/admin' || pathname.startsWith('/remote/admin/')) {
      if (pathname === '/remote/admin/login') {
        if (request.method === 'POST') return hubStub(env).fetch(new Request(request));
        return env.ASSETS.fetch(request); // static assets serve login.html at /remote/admin/login
      }
      if (pathname === '/remote/admin/logout') return loginMod.handleLogout(settings);
      if (request.method === 'GET' && PUBLIC_ADMIN_FILES.has(pathname)) return env.ASSETS.fetch(request);
      const email = await signedInEngineer(request, settings);
      if (!email) {
        const wantsPage = request.method === 'GET' && !pathname.startsWith('/remote/admin/api/');
        if (wantsPage && settings.adminPassword) return Response.redirect(new URL('/remote/admin/login', request.url), 302);
        return new Response('Forbidden', { status: 403 });
      }
      if (pathname.startsWith('/remote/admin/api/')) {
        const forwarded = new Request(request);
        forwarded.headers.set(ADMIN_EMAIL_HEADER, email);
        return hubStub(env).fetch(forwarded);
      }
      if (pathname === '/remote/admin') return Response.redirect(new URL('/remote/admin/', request.url), 301);
      return env.ASSETS.fetch(request);
    }

    const rootReport = /^\/api\/(sysinfo|heartbeat|sysinfo_ver|audit\/conn)$/.test(pathname);
    if (pathname.startsWith('/api/remote/') || pathname.startsWith('/r/') || rootReport) {
      if (Number(request.headers.get('content-length')) > BODY_LIMIT) return new Response('Request too large', { status: 413 });
      const forwarded = new Request(request);
      forwarded.headers.delete(ADMIN_EMAIL_HEADER);
      return hubStub(env).fetch(forwarded);
    }

    return env.ASSETS.fetch(request);
  },
};

/** One instance holds all codes, sessions and kept clients for this engineer. */
export class RemoteHub extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    this.env = env;
    this.settings = readSettings(env);
    this.hub = null;
    this.log = [];
    ctx.blockConcurrencyWhile(async () => {
      // Everything a client or engineer is waiting on is stored, so eviction or a deploy loses nothing.
      const saved = (await ctx.storage.get('sessions')) || (await ctx.storage.get('kept')) || [];
      const codes = (await ctx.storage.get('codes')) || [];
      this.log = (await ctx.storage.get('log')) || [];
      this.hub = {
        codes: codesMod.createCodeStore({ initial: codes, onChange: (entries) => { ctx.storage.put('codes', entries); } }),
        limiter: limitMod.createLimiter(),
        log: () => this.log,
        sessions: sessionsMod.createSessionCore({
          saved,
          onSave: (list) => { ctx.storage.put('sessions', list); },
          onLog: (line) => {
            this.log = [...this.log, line].slice(-LOG_LIMIT);
            ctx.storage.put('log', this.log);
          },
        }),
      };
    });
  }

  /** The pinned RustDesk build (fetched from the official release and stored on first use). */
  async getExe() {
    this.rustdesk ||= storeMod.createRustdeskStore({
      bucket: chunkMod.createChunkStore(this.ctx.storage),
      sha256: this.settings.rustdeskSha256,
      url: this.settings.clientUrl,
    });
    return this.rustdesk.getExe();
  }

  // Called only through AdminApi (VP Admin's service binding), never from the internet.
  remoteNewCode(ref) { return this.hub.codes.issue(ref ?? null); }

  remoteSessions() {
    return {
      asking: this.hub.sessions.list({ askingOnly: true }).map(publicView),
      kept: this.hub.sessions.list().filter((s) => s.mode === 'keep').map(publicView),
    };
  }

  remoteDone(token) { return this.hub.sessions.done(String(token)); }

  remoteRemove(token) { return this.hub.sessions.remove(String(token)); }

  remoteSetRef(token, ref) { return this.hub.sessions.setRef(String(token), ref ?? null); }
  remoteAddPc(rustdeskId, label) { const s = this.hub.sessions.addKnown(rustdeskId, label ?? null); return s ? publicView(s) : null; }
  remoteSetLabel(token, label) { return this.hub.sessions.setLabel(String(token), label ?? null); }

  async fetch(request) {
    const { pathname } = new URL(request.url);
    if (pathname === '/remote/admin/login' && request.method === 'POST') {
      this.loginLimiter ||= limitMod.createLimiter();
      return loginMod.handleLogin(request, { settings: this.settings, limiter: this.loginLimiter });
    }
    if (pathname.startsWith('/remote/admin/api/')) {
      const email = request.headers.get(ADMIN_EMAIL_HEADER);
      return handleAdmin(request, {
        settings: this.settings,
        hub: this.hub,
        verify: async () => email,
        serveAsset: async () => new Response('Not found', { status: 404 }),
      });
    }
    return handlePublic(request, { settings: this.settings, hub: this.hub, getExe: () => this.getExe() });
  }
}

/**
 * The engineer's admin app (VP Admin) reaches VP Remote through a Cloudflare service binding to this
 * entrypoint. Only Workers in the same Cloudflare account can bind to it; it has no public URL.
 */
export class AdminApi extends WorkerEntrypoint {
  #hub() { return this.env.HUB.get(this.env.HUB.idFromName('main')); }

  newCode(ref) { return this.#hub().remoteNewCode(ref ?? null); }

  sessions() { return this.#hub().remoteSessions(); }

  done(token) { return this.#hub().remoteDone(token); }

  remove(token) { return this.#hub().remoteRemove(token); }

  setRef(token, ref) { return this.#hub().remoteSetRef(token, ref); }
  setLabel(token, label) { return this.#hub().remoteSetLabel(token, label); }
  addPc(rustdeskId, label) { return this.#hub().remoteAddPc(rustdeskId, label); }
}
