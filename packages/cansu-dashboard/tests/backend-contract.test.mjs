import test from 'node:test';
import assert from 'node:assert/strict';
import { readdir, readFile } from 'node:fs/promises';
import { DatabaseSync } from 'node:sqlite';
import { onRequest } from '../functions/_middleware.js';
import { onRequestPost as verify } from '../functions/api/access/verify.js';
import { onRequestGet as start } from '../functions/api/gsc/start.ts';
import { onRequestGet as callback } from '../functions/api/gsc/callback.ts';
import { onRequest as conversions } from '../functions/api/conversions.ts';

const HOST='https://cansu.teyfikgokdemir.com',TOKEN='x'.repeat(43);
const req=(path,options={})=>new Request(HOST+path,options);
const cookie={cookie:'cansu_session='+TOKEN};
function d1(row) {
 return {prepare(sql){assert.match(sql,/SELECT expires_at, revoked_at/);return {bind(hash){assert.match(hash,/^[a-f0-9]{64}$/);assert.notEqual(hash,TOKEN);return {first:async()=>row};}};}};
}
async function middleware(request, row=null) {
 let next=0,read=0;
 const response=await onRequest({request,env:{CANSU_ANALYTICS_DB:d1(row),ASSETS:{fetch:async r=>{read++;assert.equal(new URL(r.url).pathname,'/cansu/');return new Response('fixture');}}},next:async()=>{next++;return new Response('fixture',{headers:{'cache-control':'public, max-age=600'}});}});
 return {response,next,read};
}
const valid={expires_at:Date.now()+60_000,revoked_at:null};
test('canonical HTTPS only, deny all preview hosts and personal site regardless of session',async()=>{
 for(const host of ['https://teyfikgokdemir.com','https://cansu.pages.dev','https://branch.cansu.pages.dev','http://cansu.teyfikgokdemir.com','https://cansu.teyfikgokdemir.com:8443']){
  for(const [path,method] of [['/api/ga4','GET'],['/api/sources','POST'],['/login/','GET'],['/cansu-source-beacon.js','GET']]){
   const r=await middleware(new Request(host+path,{method,headers:{...cookie,origin:'https://qctone.com'}}),valid);
   assert.equal(r.response.status,401);assert.equal(r.next,0);
  }
 }
});
test('private API deny without session, revoked, expired; exact allowed auth gets no-store',async()=>{
 const paths=['/api/overview','/api/ga4','/api/ga4/breakdown','/api/gsc/seo','/api/bing/webmaster','/api/yandex/webmaster','/api/umami','/api/clarity','/api/conversions','/api/sources','/api/counter','/api/gsc/start','/api/gsc/callback'];
 for(const path of paths){
  for(const row of [null,{expires_at:Date.now()-1,revoked_at:null},{expires_at:Date.now()+60000,revoked_at:1}]){
   const r=await middleware(req(path,{headers:cookie}),row);assert.equal(r.response.status,401);assert.equal(r.next,0);
  }
  const r=await middleware(req(path,{headers:cookie}),valid);assert.equal(r.response.status,200);assert.equal(r.next,1);assert.equal(r.response.headers.get('cache-control'),'no-store');
 }
 assert.equal((await middleware(req('/api/clarity',{headers:{...cookie,origin:'https://evil.example'}}),valid)).response.status,403);
 assert.equal((await middleware(req('/api/clarity',{method:'POST',headers:cookie}),valid)).response.status,405);
});
test('root and login assets use exact routes, dashboard assets require session',async()=>{
 assert.equal((await middleware(req('/'))).response.status,302);
 assert.equal((await middleware(req('/cansu-assets/dashboard.js'))).response.status,302);
 for(const path of ['/login/','/cansu-assets/login.css','/cansu-assets/login.js','/cansu-source-beacon.js','/cansu-umami-loader.js','/cansu-events.js'])assert.equal((await middleware(req(path))).next,1);
 const r=await middleware(req('/',{headers:cookie}),valid);assert.equal(r.read,1);assert.equal(r.response.headers.get('content-location'),'/');assert.equal(r.response.headers.get('cache-control'),'no-store');
 assert.equal((await middleware(req('/api/access/request',{method:'POST',headers:{origin:'https://evil.example'}}))).response.status,403);
 assert.equal((await middleware(req('/api/access/verify',{method:'POST'}))).response.status,403);
});
test('collector methods only; exact registry origins; no CORS preflight for report',async()=>{
 for(const path of ['/api/sources','/api/conversions','/api/counter']){
  for(const origin of ['https://qctone.com','https://www.ctseg.com.tr']){
   assert.equal((await middleware(req(path,{method:'POST',headers:{origin}}))).next,1);
   assert.equal((await middleware(req(path,{method:'OPTIONS',headers:{origin,'access-control-request-method':'POST'}}))).next,1);
   assert.equal((await middleware(req(path,{method:'OPTIONS',headers:{origin,'access-control-request-method':'GET'}}))).response.status,403);
  }
  for(const origin of ['https://evildomain.example','https://evil.pages.dev','https://qctone.com.evil.example','http://qctone.com','null'])assert.equal((await middleware(req(path,{method:'POST',headers:{origin}}))).response.status,403);
  assert.equal((await middleware(req(path,{method:'POST'}))).response.status,403);
 }
 assert.equal((await middleware(req('/api/umami-config?site=qct-commerce-tr',{headers:{origin:'https://abc.qct-commerce-tr.pages.dev'}}))).next,1);
 assert.equal((await middleware(req('/api/umami-config?site=qctone',{headers:{origin:'https://abc.qct-commerce-tr.pages.dev'}}))).response.status,403);
 assert.equal((await middleware(req('/api/umami-config?site=qctone',{headers:{origin:'https://evil.pages.dev'}}))).response.status,403);
});
test('cross-brand fake conversion rejected before any DB mutation',async()=>{
 const response=await conversions({request:req('/api/conversions',{method:'POST',headers:{origin:'https://ctseg.com.tr','content-type':'application/json'},body:JSON.stringify({site:'qctone',event_type:'form_submit'})}),env:{CANSU_ANALYTICS_DB:{prepare:()=>{throw Error('must not call DB');}}}});
 assert.equal(response.status,403);
});
test('OTP is one-time: failed atomic consume never creates session, successful creates hashed cookie',async()=>{
 for(const changes of [0,1]){
  let inserted=0;
  const db={prepare(sql){return {bind(...values){return {first:async()=>({id:1,expires_at:Date.now()+60000,used_at:null}),run:async()=>{
   if(sql.startsWith('INSERT INTO cansu_access_verify_attempts'))return {meta:{changes:1}};
   if(sql.startsWith('DELETE FROM cansu_access_verify_attempts'))return {meta:{changes:0}};
   if(sql.startsWith('UPDATE')) return {meta:{changes}};
   if(sql.startsWith('INSERT')){inserted++;assert.match(values[0],/^[a-f0-9]{64}$/);return {meta:{changes:1}};}
   throw Error('unexpected SQL');
  }};}};}};
  const r=await verify({request:req('/api/access/verify',{method:'POST',headers:{origin:HOST,'content-type':'application/json'},body:'{"code":"123456"}'}),env:{CANSU_ANALYTICS_DB:db}});
  assert.equal(r.status,changes?200:401);assert.equal(inserted,changes);
  if(changes){assert.match(r.headers.get('set-cookie'),/HttpOnly; Secure; SameSite=Strict/);assert.doesNotMatch(await r.text(),/cansu_session|123456/);}
  else assert.equal(r.headers.get('set-cookie'),null);
 }
 const bad=await verify({request:req('/api/access/verify',{method:'POST',headers:{origin:'https://evil.example'},body:'{"code":"123456"}'}),env:{}});assert.equal(bad.status,403);
});
test('Google enrollment held: all OAuth states, denies, replay and fake codes produce no provider calls or secret writes',async()=>{
 const old=globalThis.fetch;globalThis.fetch=()=>{throw Error('no network allowed');};
 const env={CANSU_GSC_TOKENS:{get(){throw Error('no state reads');},put(){throw Error('no secret writes');},delete(){throw Error('no state writes');}}};
 try {
  for(const query of ['','?code=fake-code','?state=random&code=fake-code','?state=random&code=fake-code','?error=access_denied']){
   const r=await callback({request:req('/api/gsc/callback'+query),env});assert.equal(r.status,503);assert.equal(r.headers.get('cache-control'),'no-store');assert.doesNotMatch(await r.text(),/fake-code|access_denied|state=random/);
  }
  assert.equal((await start({request:req('/api/gsc/start?analytics=1'),env})).status,503);
 } finally{globalThis.fetch=old;}
});
test('all API route modules copied, no Bing OAuth callback present',async()=>{
 const names=(await readdir(new URL('../functions/api/',import.meta.url),{recursive:true})).filter(x=>/\.(js|ts)$/.test(x)).sort();
 assert.deepEqual(names,['access/request.js','access/verify.js','bing/webmaster.ts','clarity.ts','conversions.ts','counter.ts','ga4.ts','ga4/breakdown.ts','gsc/callback.ts','gsc/seo.ts','gsc/start.ts','overview.ts','sources.ts','umami-config.ts','umami.ts','yandex/webmaster.ts'].sort());
});

test('SQLite verifies real rolling cap and additive migration with no production D1',async()=>{
 const sql=new DatabaseSync(':memory:');
 try {
  sql.exec(await readFile(new URL('../migrations/0003_cansu_access.sql',import.meta.url),'utf8'));
  const now=Date.now();
  // Prior sessions/codes are preserved by additive migration, not recreated or removed.
  sql.prepare('INSERT INTO cansu_access_codes(code_hash,requested_at,expires_at) VALUES (?,?,?)').run('previous-code',now-1000,now+10000);
  sql.exec(await readFile(new URL('../migrations/0006_cansu_access_verify_attempts.sql',import.meta.url),'utf8'));
  assert.equal(sql.prepare('SELECT count(*) AS n FROM cansu_access_codes').get().n,1);
  const db={prepare(statement){return {bind(...values){const query=sql.prepare(statement);return {first:async()=>query.get(...values),run:async()=>({meta:{changes:Number(query.run(...values).changes)}})};}};}};
  const attempt=ip=>verify({request:req('/api/access/verify',{method:'POST',headers:{origin:HOST,'content-type':'application/json','CF-Connecting-IP':ip},body:'{"code":"123456"}'}),env:{CANSU_ANALYTICS_DB:db}});
  const results=await Promise.all(Array.from({length:8},()=>attempt('192.0.2.1')));
  assert.equal(results.filter(r=>r.status===401).length,5);assert.equal(results.filter(r=>r.status===429).length,3);
  assert.equal(sql.prepare('SELECT count(*) AS n FROM cansu_access_verify_attempts').get().n,5);
  const distributed=await Promise.all(Array.from({length:30},(_,i)=>attempt('198.51.100.'+(i+1))));
  assert.equal(distributed.filter(r=>r.status===401).length,25);assert.equal(distributed.filter(r=>r.status===429).length,5);
  assert.equal(sql.prepare('SELECT count(*) AS n FROM cansu_access_verify_attempts').get().n,30);
  assert.equal(sql.prepare('SELECT count(*) AS n FROM cansu_access_sessions').get().n,0);
  assert.ok(sql.prepare('SELECT requester_ip_hash FROM cansu_access_verify_attempts').all().every(r=>/^[a-f0-9]{64}$/.test(r.requester_ip_hash)));
  // Rolling-window expiry restores capacity; accepted attempts clean up old retained rows.
  sql.prepare('UPDATE cansu_access_verify_attempts SET attempted_at=?').run(now-25*60*60*1000);
  assert.equal((await attempt('192.0.2.1')).status,401);
  assert.equal(sql.prepare('SELECT count(*) AS n FROM cansu_access_verify_attempts').get().n,1);
  sql.exec('DROP TABLE cansu_access_verify_attempts');
  assert.equal((await attempt('192.0.2.1')).status,503);
 } finally {sql.close();}
});
