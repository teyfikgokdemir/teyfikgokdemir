const ORIGIN='https://cansu.teyfikgokdemir.com';
const CALLBACK=ORIGIN+'/api/bing/oauth/callback';
const TOKEN_URL='https://www.bing.com/webmasters/oauth/token';
const ENVELOPE='bing_readonly_refresh_v1';
const enc=new TextEncoder(),dec=new TextDecoder();
const hex=b=>[...new Uint8Array(b)].map(x=>x.toString(16).padStart(2,'0')).join('');
const hash=async s=>hex(await crypto.subtle.digest('SHA-256',enc.encode(s)));
const random=()=>hex(crypto.getRandomValues(new Uint8Array(32)));
const b64=b=>btoa(String.fromCharCode(...new Uint8Array(b))).replaceAll('+','-').replaceAll('/','_').replace(/=+$/,'');
const unb64=s=>Uint8Array.from(atob(s.replaceAll('-','+').replaceAll('_','/')+'='.repeat((4-s.length%4)%4)),x=>x.charCodeAt(0));
const headers={'cache-control':'no-store','referrer-policy':'no-referrer','x-robots-tag':'noindex, nofollow','content-type':'application/json','content-security-policy':"default-src 'none'; frame-ancestors 'none'"};
const cookie=(r,n)=>{const matches=(r.headers.get('cookie')||'').split(';').map(x=>x.trim()).filter(x=>x.startsWith(n+'='));return matches.length===1?matches[0].slice(n.length+1):'';};
const nonceCookie='__Secure-cansu_bing_enroll';
const COOKIE_PATH='/api/bing/oauth/callback';
const clear=nonceCookie+'=; Path='+COOKIE_PATH+'; Max-Age=0; HttpOnly; Secure; SameSite=Lax';
const resp=(status,reason,extra={})=>new Response(JSON.stringify({ok:false,reason}),{status,headers:{...headers,...extra}});
// Redirect authorization query off the visible callback URL; the completion route is
// strictly generic and independently public only on canonical HTTPS host.
const COMPLETE=ORIGIN+'/api/bing/oauth/complete';
const done=()=>new Response(null,{status:303,headers:{...headers,location:COMPLETE,'set-cookie':clear}});
export function complete({request}){
 const url=new URL(request.url);
 if(url.origin!==ORIGIN||url.pathname!=='/api/bing/oauth/complete'||request.method!=='GET'||url.search)return resp(403,'forbidden');
 return new Response('<!doctype html><html lang="tr"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Bing bağlantısı · Cansu</title><main><h1>Bing bağlantısı</h1><p>İşlem sona erdi. Sonucu Cansu panelinde kontrol edebilirsiniz.</p><a href="/cansu/" rel="noreferrer">Cansu paneline dön</a></main></html>',{status:200,headers:{...headers,'content-type':'text/html; charset=utf-8'}});
}
const DIAGNOSTICS=new Set(['enrollment_pending','token_exchange_started','token_network_error','provider_http_3xx','provider_http_4xx','provider_http_5xx','provider_http_other','provider_invalid_response','scope_mismatch','encrypted_store_error','already_enrolled','connected']);
async function recordStatus(db,sh,usedAt,status){
 if(!DIAGNOSTICS.has(status))return;
 try{await db.prepare('UPDATE cansu_bing_oauth_state SET status=?,status_at=? WHERE id=1 AND state_hash=? AND used_at=?').bind(status,Date.now(),sh,usedAt).run();}catch{/* No sensitive errors/logs; unavailable is shown by report. */}
}
export async function readEnrollmentDiagnostic(env){
 if(!env.CANSU_ANALYTICS_DB)return null;
 try{const row=await env.CANSU_ANALYTICS_DB.prepare('SELECT status,status_at FROM cansu_bing_oauth_state WHERE id=1 LIMIT 1').first();
 return row&&DIAGNOSTICS.has(row.status)&&Number.isSafeInteger(Number(row.status_at))&&Number(row.status_at)>0?{code:row.status,at:new Date(Number(row.status_at)).toISOString()}:null;}catch{return null;}
}
const key=async env=>{const s=env.BING_WEBMASTER_TOKEN_KEY;if(typeof s!=='string'||!/^[A-Za-z0-9_-]{43}$/.test(s))throw Error('missing');const bytes=unb64(s);if(bytes.length!==32)throw Error('missing');return crypto.subtle.importKey('raw',bytes,'AES-GCM',false,['encrypt','decrypt']);};
const aad=env=>enc.encode(ORIGIN+'|bing-readonly-v1|'+env.BING_WEBMASTER_CLIENT_ID);
// OAuth documentation omits scope in token response; the authorization request itself specifies read-only.
export const acceptedScope=payload=>!Object.hasOwn(payload,'scope')||(typeof payload.scope==='string'&&['read','webmaster.read'].includes(payload.scope.trim().toLowerCase()));
export async function readEncryptedRefresh(env){
 if(!env.CANSU_GSC_TOKENS||!env.BING_WEBMASTER_TOKEN_KEY||!env.BING_WEBMASTER_CLIENT_ID)return null;
 try{const raw=await env.CANSU_GSC_TOKENS.get(ENVELOPE);if(!raw)return null;const e=JSON.parse(raw);
 if(e.v!==1||typeof e.iv!=='string'||typeof e.ciphertext!=='string')return null;
 const plain=dec.decode(await crypto.subtle.decrypt({name:'AES-GCM',iv:unb64(e.iv),additionalData:aad(env)},await key(env),unb64(e.ciphertext)));
 return plain.length>0&&plain.length<=16384?plain:null;
 }catch{return null;}
}
async function writeEncryptedRefresh(env,token){
 const iv=crypto.getRandomValues(new Uint8Array(12));const ciphertext=await crypto.subtle.encrypt({name:'AES-GCM',iv,additionalData:aad(env)},await key(env),enc.encode(token));
 await env.CANSU_GSC_TOKENS.put(ENVELOPE,JSON.stringify({v:1,iv:b64(iv),ciphertext:b64(ciphertext)}));
}
const enabled=env=>env.BING_WEBMASTER_ENROLLMENT_ENABLED==='1'&&Boolean(env.BING_WEBMASTER_CLIENT_ID?.trim()&&env.BING_WEBMASTER_CLIENT_SECRET?.trim()&&env.BING_WEBMASTER_TOKEN_KEY&&env.CANSU_GSC_TOKENS&&env.CANSU_ANALYTICS_DB&&!env.BING_WEBMASTER_REFRESH_TOKEN);
async function sessionValid(db,sessionHash,now){
 const row=await db.prepare('SELECT expires_at, revoked_at FROM cansu_access_sessions WHERE token_hash=? LIMIT 1').bind(sessionHash).first();
 return !!row&&!row.revoked_at&&Number(row.expires_at)>now;
}
export async function start({request,env}){
 if(new URL(request.url).origin!==ORIGIN||request.method!=='POST'||request.headers.get('origin')!==ORIGIN||!['same-origin','none',null].includes(request.headers.get('sec-fetch-site')))return resp(403,'forbidden');
 if(request.headers.get('accept')!=='application/json')return resp(406,'json_required');
 if(!enabled(env))return resp(503,'enrollment_disabled');
 try{
  await key(env);const session=cookie(request,'cansu_session');if(!/^[A-Za-z0-9_-]{43}$/.test(session))return resp(401,'unauthorized');
  const now=Date.now(),sessionHash=await hash(session),db=env.CANSU_ANALYTICS_DB;
  if(!await sessionValid(db,sessionHash,now))return resp(401,'unauthorized');
  if(await env.CANSU_GSC_TOKENS.get(ENVELOPE))return resp(409,'already_enrolled');
  const state=random(),nonce=random();
  const result=await db.prepare(`INSERT INTO cansu_bing_oauth_state(id,state_hash,nonce_hash,session_hash,expires_at,used_at,status,status_at) VALUES(1,?,?,?,?,NULL,'enrollment_pending',?) ON CONFLICT(id) DO UPDATE SET state_hash=excluded.state_hash,nonce_hash=excluded.nonce_hash,session_hash=excluded.session_hash,expires_at=excluded.expires_at,used_at=NULL,status=excluded.status,status_at=excluded.status_at WHERE cansu_bing_oauth_state.expires_at<=?`).bind(await hash(state),await hash(nonce),sessionHash,now+300000,now,now).run();
  if(result?.meta?.changes!==1)return resp(409,'enrollment_pending');
  const url=new URL('https://www.bing.com/webmasters/oauth/authorize');url.search=new URLSearchParams({client_id:env.BING_WEBMASTER_CLIENT_ID,redirect_uri:CALLBACK,response_type:'code',scope:'webmaster.read',state});
  return new Response(JSON.stringify({ok:true,authorizationUrl:url.href}),{status:200,headers:{...headers,'set-cookie':nonceCookie+'='+nonce+'; Path='+COOKIE_PATH+'; Max-Age=300; HttpOnly; Secure; SameSite=Lax'}});
 }catch{return resp(503,'enrollment_unavailable');}
}
export async function callback({request,env}){
 const url=new URL(request.url);if(url.origin!==ORIGIN||url.pathname!==COOKIE_PATH||request.method!=='GET')return resp(403,'forbidden');
 if(!enabled(env))return done('disabled');
 const params=url.searchParams,state=params.get('state'),code=params.get('code'),nonce=cookie(request,nonceCookie);
 // Missing or duplicate provider state always fails closed. Never accept a code alone.
 if(params.getAll('state').length!==1||params.getAll('code').length!==1||params.has('error')||!/^[a-f0-9]{64}$/.test(state||'')||!/^[a-f0-9]{64}$/.test(nonce)||typeof code!=='string'||!code||code.length>4096)return done('rejected');
 try{
  await key(env);const now=Date.now(),db=env.CANSU_ANALYTICS_DB;
  const sh=await hash(state),nh=await hash(nonce);
  const row=await db.prepare('SELECT session_hash FROM cansu_bing_oauth_state WHERE id=1 AND state_hash=? AND nonce_hash=? AND expires_at>? AND used_at IS NULL LIMIT 1').bind(sh,nh,now).first();
  if(!row||!await sessionValid(db,row.session_hash,now))return done('rejected');
  const consumed=await db.prepare(`UPDATE cansu_bing_oauth_state SET used_at=?,status='token_exchange_started',status_at=? WHERE id=1 AND state_hash=? AND nonce_hash=? AND session_hash=? AND expires_at>? AND used_at IS NULL AND EXISTS(SELECT 1 FROM cansu_access_sessions WHERE token_hash=? AND revoked_at IS NULL AND expires_at>?)`).bind(now,now,sh,nh,row.session_hash,now,row.session_hash,now).run();
  if(consumed?.meta?.changes!==1)return done('rejected');
  const finish=async status=>{await recordStatus(db,sh,now,status);return done();};
  let response;try{
   response=await fetch(TOKEN_URL,{method:'POST',redirect:'manual',signal:AbortSignal.timeout(8000),headers:{'content-type':'application/x-www-form-urlencoded',accept:'application/json'},body:new URLSearchParams({grant_type:'authorization_code',code,client_id:env.BING_WEBMASTER_CLIENT_ID,client_secret:env.BING_WEBMASTER_CLIENT_SECRET,redirect_uri:CALLBACK})});
  }catch{return finish('token_network_error');}
  if(!response.ok){const cls=Math.floor(response.status/100);return finish([3,4,5].includes(cls)?'provider_http_'+cls+'xx':'provider_http_other');}
  let payload;try{payload=await response.json();}catch{return finish('provider_invalid_response');}
  const refresh=payload?.refresh_token;
  if(typeof refresh!=='string'||!refresh||refresh.length>16384||typeof payload.access_token!=='string'||!payload.access_token||String(payload.token_type).toLowerCase()!=='bearer')return finish('provider_invalid_response');
  if(!acceptedScope(payload))return finish('scope_mismatch');
  try{
   if(await env.CANSU_GSC_TOKENS.get(ENVELOPE))return finish('already_enrolled');
   await writeEncryptedRefresh(env,refresh);
  }catch{return finish('encrypted_store_error');}
  return finish('connected');
 }catch{return done('unavailable');}
}
