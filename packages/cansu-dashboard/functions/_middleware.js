const CANSU_ORIGIN = 'https://cansu.teyfikgokdemir.com';
const LOGIN_ASSETS = new Set(['/cansu-assets/login.css', '/cansu-assets/login.js']);
const MEASUREMENT_ASSETS = new Set(['/cansu-source-beacon.js', '/cansu-umami-loader.js', '/cansu-events.js']);
const COLLECTORS = new Set(['/api/sources', '/api/conversions', '/api/counter']);
const LOGIN = new Set(['/login','/api/access/request','/api/access/verify']);
const COLLECTOR_ORIGINS = new Set([
 'https://teyfikgokdemir.com','https://www.teyfikgokdemir.com','https://ctseg.com.tr','https://www.ctseg.com.tr',
 'https://mythborn.co','https://www.mythborn.co','https://qctstudio.com','https://www.qctstudio.com',
 'https://qctcommerce.com','https://www.qctcommerce.com','https://qctone.com','https://www.qctone.com'
]);
const enc = new TextEncoder();
function json(status, error) {
 return new Response(JSON.stringify({ok:false,error}),{status,headers:{
  'content-type':'application/json; charset=utf-8','cache-control':'no-store','x-robots-tag':'noindex, nofollow','referrer-policy':'no-referrer'
 }});
}
function cookie(request, name) {
 for (const part of (request.headers.get('cookie')||'').split(';')) {
  const [k,...v] = part.trim().split('=');
  if (k === name) { try { return decodeURIComponent(v.join('=')); } catch { return ''; } }
 }
 return '';
}
async function sessionValid(context) {
 const token=cookie(context.request,'cansu_session');
 if (!/^[A-Za-z0-9_-]{43}$/.test(token)||!context.env.CANSU_ANALYTICS_DB) return false;
 const hash=[...new Uint8Array(await crypto.subtle.digest('SHA-256', enc.encode(token)))].map(b=>b.toString(16).padStart(2,'0')).join('');
 try {
  const row=await context.env.CANSU_ANALYTICS_DB.prepare('SELECT expires_at, revoked_at FROM cansu_access_sessions WHERE token_hash = ? LIMIT 1').bind(hash).first();
  return !!row&&!row.revoked_at&&Number(row.expires_at)>Date.now();
 } catch { return false; }
}
function browserSameOrigin(request) {
 const origin=request.headers.get('origin'), site=request.headers.get('sec-fetch-site');
 if (origin&&origin!==CANSU_ORIGIN) return false;
 if (site&&!['same-origin','none'].includes(site)) return false;
 return true;
}
function allowedUmami(request,url) {
 const origin=request.headers.get('origin');
 if (!origin) return request.method==='GET' && browserSameOrigin(request);
 if (COLLECTOR_ORIGINS.has(origin)||origin===CANSU_ORIGIN) return true;
 // The pre-existing precisely scoped Commerce preview exception is not a general pages.dev exemption.
 if (url.searchParams.get('site')!=='qct-commerce-tr') return false;
 try { const u=new URL(origin); return u.protocol==='https:'&&!u.port&&u.origin===origin&&
 (u.hostname==='qct-commerce-tr.pages.dev'||/^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.qct-commerce-tr\.pages\.dev$/.test(u.hostname)); } catch { return false; }
}
function privateResponse(response) {
 const h=new Headers(response.headers); h.set('cache-control','no-store'); h.set('x-robots-tag','noindex, nofollow');h.set('referrer-policy','no-referrer');
 return new Response(response.body,{status:response.status,statusText:response.statusText,headers:h});
}
export async function onRequest(context) {
 const {request,env}=context; const url=new URL(request.url); const method=request.method;
 const path=url.pathname.replace(/\/$/,'')||'/';
 // This is a separate private Pages app, not the public personal site's middleware.
 // Fail closed on previews and alternate hosts, even with a valid-looking cookie.
 if(url.origin!==CANSU_ORIGIN) return json(401,'Use authenticated Cansu dashboard');
 if(MEASUREMENT_ASSETS.has(path)||LOGIN_ASSETS.has(path)) {
  return ['GET','HEAD'].includes(method)? context.next():json(405,'method_not_allowed');
 }
 if(COLLECTORS.has(path)&&['POST','OPTIONS'].includes(method)) {
  if(!COLLECTOR_ORIGINS.has(request.headers.get('origin')))return json(403,'origin_not_allowed');
  if(method==='OPTIONS'&&request.headers.get('access-control-request-method')!=='POST')return json(403,'method_not_allowed');
  return context.next();
 }
 if(path==='/api/umami-config') {
  if(!['GET','OPTIONS'].includes(method))return json(405,'method_not_allowed');
  if(!allowedUmami(request,url)||method==='OPTIONS'&&request.headers.get('access-control-request-method')!=='GET')return json(403,'origin_not_allowed');
  return context.next();
 }
 if(LOGIN.has(path)) {
  if(path==='/login'&&['GET','HEAD'].includes(method))return privateResponse(await context.next());
  if(!browserSameOrigin(request))return json(403,'forbidden');
  if(method==='POST'&&request.headers.get('origin')!==CANSU_ORIGIN)return json(403,'forbidden');
  if(path==='/api/access/request'&&['GET','POST'].includes(method)||path==='/api/access/verify'&&method==='POST')return privateResponse(await context.next());
  return json(405,'method_not_allowed');
 }
 if(!(await sessionValid(context))) {
  if(path.startsWith('/api/'))return json(401,'unauthorized');
  return privateResponse(Response.redirect(new URL('/login/',url).toString(),302));
 }
 if(!browserSameOrigin(request))return json(403,'forbidden');
 if(path.startsWith('/api/')&&!['GET','HEAD'].includes(method))return json(405,'method_not_allowed');
 if(path==='/') {
   if(!['GET','HEAD'].includes(method))return json(405,'method_not_allowed');
   if(!env.ASSETS)return json(503,'static_assets_unavailable');
   const response=await env.ASSETS.fetch(new Request(new URL('/cansu/',url),request));
   const h=new Headers(response.headers);h.set('content-location','/');
   return privateResponse(new Response(response.body,{status:response.status,statusText:response.statusText,headers:h}));
 }
 return privateResponse(await context.next());
}
