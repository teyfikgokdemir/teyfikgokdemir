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
export function isCansuPwaPath(path) {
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
export async function serveCansuPwa(context, sessionValid) {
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
export function decorateCansuDashboard(response, env) {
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
