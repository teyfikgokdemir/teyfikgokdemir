// This module contains no portrait, private data, or storage credentials.
// Production-only CANSU_PWA_ICONS is an isolated KV binding; unset means ordinary website.
const ORIGIN = 'https://cansu.teyfikgokdemir.com';
const PREFIX = '/__cansu-pwa';
const MANIFEST = PREFIX + '/manifest.webmanifest';
const SIZES = [180, 192, 512];
const ICONS = new Map(SIZES.map(size => [PREFIX + '/portrait-' + size + '.png', size]));
const privateHeaders = {
  'Cache-Control': 'private, no-store, max-age=0',
  'X-Robots-Tag': 'noindex, nofollow, noarchive',
  'X-Content-Type-Options': 'nosniff',
  'Cross-Origin-Resource-Policy': 'same-origin',
  'Vary': 'Cookie',
};
function isCansuPwaPath(path) {
  return path === PREFIX || path.startsWith(PREFIX + '/');
}
function noBody(status, extra = {}) {
  return new Response(null, {status, headers: {...privateHeaders, ...extra}});
}
function reply(body, method, type) {
  return new Response(method === 'HEAD' ? null : body, {
    status: 200, headers: {...privateHeaders, 'Content-Type': type},
  });
}
function isValidPng(buffer, size) {
  if (!(buffer instanceof ArrayBuffer) || buffer.byteLength < 33) return false;
  const b = new Uint8Array(buffer);
  const sig = [137,80,78,71,13,10,26,10];
  const view = new DataView(buffer);
  return sig.every((v,i)=>b[i]===v) && view.getUint32(8)===13 &&
    String.fromCharCode(...b.slice(12,16))==='IHDR' &&
    view.getUint32(16)===size && view.getUint32(20)===size;
}
async function serveCansuPwa(context, sessionValid) {
  const request = context.request;
  const url = new URL(request.url);
  if (url.origin !== ORIGIN || url.search || (!ICONS.has(url.pathname) && url.pathname !== MANIFEST)) return noBody(404);
  if (request.method !== 'GET' && request.method !== 'HEAD') return noBody(405, {Allow:'GET, HEAD'});
  try {
    if (!(await sessionValid(context))) return noBody(401);
    const kv = context.env?.CANSU_PWA_ICONS;
    if (!kv || typeof kv.get !== 'function') return noBody(503);
    if (url.pathname === MANIFEST) {
      const manifest = {
        name: 'Cansu Operations Center', short_name: 'Cansu',
        id: '/cansu-operations', start_url: '/', scope: '/', display:'standalone',
        background_color:'#060911', theme_color:'#060911', lang:'tr',
        icons:[192,512].map(size=>({src:PREFIX+'/portrait-'+size+'.png',sizes:size+'x'+size,type:'image/png',purpose:'any'}))
      };
      return reply(JSON.stringify(manifest), request.method, 'application/manifest+json; charset=utf-8');
    }
    const size = ICONS.get(url.pathname);
    const bytes = await kv.get('portrait-'+size+'.png', {type:'arrayBuffer'});
    if (!isValidPng(bytes,size)) return noBody(503);
    return reply(bytes, request.method, 'image/png');
  } catch {
    // Fail closed without revealing storage/session details.
    return noBody(503);
  }
}
function decorateCansuDashboard(response, env) {
  // Called only after existing Cansu host/session guard succeeds.
  const headers = new Headers(response.headers);
  for (const [key,value] of Object.entries(privateHeaders)) headers.set(key, value);
  const safeResponse = new Response(response.body, {status:response.status,statusText:response.statusText,headers});
  if (response.status !== 200 || !headers.get('Content-Type')?.includes('text/html') ||
      typeof env?.CANSU_PWA_ICONS?.get !== 'function' || typeof HTMLRewriter !== 'function') return safeResponse;
  return new HTMLRewriter().on('head', {element(head) {
    head.append('<link rel="manifest" href="'+MANIFEST+'" crossorigin="use-credentials"><link rel="apple-touch-icon" sizes="180x180" href="'+PREFIX+'/portrait-180.png">', {html:true});
  }}).transform(safeResponse);
}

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
