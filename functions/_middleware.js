import { isCansuPwaPath, serveCansuPwa, decorateCansuDashboard } from './lib/cansu-private-pwa.mjs';
const CANSU_HOST = 'cansu.teyfikgokdemir.com';
const PERSONAL_HOSTS = new Set(['teyfikgokdemir.com', 'www.teyfikgokdemir.com', 'teyfikgokdemir.com.tr', 'www.teyfikgokdemir.com.tr']);
const PERSONAL_PAGES_HOST = /^(?:[a-z0-9-]+\.)?teyfikgokdemir\.pages\.dev$/;
const RETIRED_PUBLIC_ROUTES = [
  /^\/blog\/cam-rehberi(?:\/|$)/,
  /^\/blog\/turkiyeden-cam-tedariki\/?$/,
  /^\/en\/blog\/glass-sourcing-from-turkiye\/?$/,
  /^\/(?:en|fa|ru|mk|sr|sq|zh|vi)\/blog\/glass-guide(?:\/|$)/,
];

const PUBLIC_PATHS = new Set(['/login', '/login/', '/api/access/request', '/api/access/request/', '/api/access/verify', '/api/access/verify/', '/api/gsc/callback']);
const MACHINE_PATHS = new Set(['/api/umami-config', '/api/conversions', '/api/sources']);
// Public measurement clients must load without a dashboard session.
const MEASUREMENT_ASSETS = new Set(['/cansu-source-beacon.js', '/cansu-umami-loader.js', '/cansu-events.js']);
const enc = new TextEncoder();

function hex(bytes) { return [...new Uint8Array(bytes)].map(b => b.toString(16).padStart(2, '0')).join(''); }
async function sha256(value) { return hex(await crypto.subtle.digest('SHA-256', enc.encode(value))); }
function cookie(request, name) {
  const raw = request.headers.get('cookie') || '';
  for (const part of raw.split(';')) {
    const [k, ...v] = part.trim().split('=');
    if (k === name) { try { return decodeURIComponent(v.join('=')); } catch { return ''; } }
  }
  return '';
}
async function sessionValid(context) {
  const token = cookie(context.request, 'cansu_session');
  if (!token || !context.env.CANSU_ANALYTICS_DB) return false;
  const hash = await sha256(token);
  const now = Date.now();
  const row = await context.env.CANSU_ANALYTICS_DB.prepare(
    'SELECT expires_at, revoked_at FROM cansu_access_sessions WHERE token_hash = ? LIMIT 1'
  ).bind(hash).first();
  return !!row && !row.revoked_at && Number(row.expires_at) > now;
}

export async function onRequest(context) {
  const url = new URL(context.request.url);
  // Dedicated private PWA assets must never fall through to another Pages hostname.
  if (isCansuPwaPath(url.pathname)) return serveCansuPwa(context, sessionValid);
  if (url.hostname !== CANSU_HOST) {
    if ((PERSONAL_HOSTS.has(url.hostname) || PERSONAL_PAGES_HOST.test(url.hostname))
        && (context.request.method === 'GET' || context.request.method === 'HEAD')
        && RETIRED_PUBLIC_ROUTES.some((route) => route.test(url.pathname))) {
      return new Response(context.request.method === 'HEAD' ? null : 'This page is no longer available. / Bu sayfa artık yayında değil.', {
        status:410,
        headers:{ 'Content-Type':'text/plain; charset=utf-8', 'X-Robots-Tag':'noindex', 'Cache-Control':'public, max-age=300' },
      });
    }
    if (['/api/meta/social','/api/meta/social/'].includes(url.pathname)) return new Response(JSON.stringify({ok:false,error:'Use authenticated Cansu dashboard'}),{status:401,headers:{'content-type':'application/json','cache-control':'no-store'}});
    const isReport = ['/api/overview', '/api/umami', '/api/ga4', '/api/yandex/webmaster', '/api/yandex/webmaster/', '/api/bing/webmaster', '/api/bing/webmaster/', '/api/ga4/breakdown', '/api/ga4/breakdown/', '/api/sources', '/api/conversions'].includes(url.pathname);
    if (isReport && !['POST', 'OPTIONS'].includes(context.request.method)) {
      return new Response(JSON.stringify({ ok:false, error:'Use authenticated Cansu dashboard' }), { status:401, headers:{'content-type':'application/json', 'cache-control':'no-store'} });
    }
    if (url.pathname === '/cansu' || url.pathname.startsWith('/cansu/')) {
      return Response.redirect(`https://${CANSU_HOST}/`, 302);
    }
    return context.next();
  }

  if (url.pathname === '/api/umami-config') return context.next();
  if (MACHINE_PATHS.has(url.pathname) && ['POST', 'OPTIONS'].includes(context.request.method)) return context.next();
  if (MEASUREMENT_ASSETS.has(url.pathname)) return context.next();
  // Bing callback has its own single-use session-bound nonce (Strict dashboard cookie is not sent cross-site).
  if (url.origin==='https://cansu.teyfikgokdemir.com' && ['/api/bing/oauth/callback','/api/bing/oauth/complete'].includes(url.pathname) && context.request.method==='GET') return context.next();
  if (PUBLIC_PATHS.has(url.pathname)) return context.next();

  if (!(await sessionValid(context))) {
    if (url.pathname.startsWith('/api/')) {
      return new Response(JSON.stringify({ ok:false, error:'unauthorized' }), { status:401, headers:{'content-type':'application/json'} });
    }
    return Response.redirect(new URL('/login', url).toString(), 302);
  }

  if (url.pathname === '/' || url.pathname === '') {
    const target = new URL('/cansu/', url);
    const response = await context.env.ASSETS.fetch(new Request(target, context.request));
    const headers = new Headers(response.headers);
    headers.set('content-location', '/');
    return decorateCansuDashboard(new Response(response.body, { status:response.status, statusText:response.statusText, headers }), context.env);
  }

  if (url.pathname === '/cansu' || url.pathname === '/cansu/') {
    return decorateCansuDashboard(await context.next(), context.env);
  }
  return context.next();
}
