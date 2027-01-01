import test from 'node:test';
import assert from 'node:assert/strict';
import { onRequest } from '../functions/_middleware.js';
const ORIGIN='https://cansu.teyfikgokdemir.com';
const PREFIX='/__cansu-pwa';
const PRIVATE='private, no-store, max-age=0';
const html='<!doctype html><html><head><title>Fixture</title></head><body>Synthetic dashboard</body></html>';
const token='synthetic-test-session';
function pngFixture(size){
 const bytes=new Uint8Array(33);bytes.set([137,80,78,71,13,10,26,10]);
 const view=new DataView(bytes.buffer);view.setUint32(8,13);bytes.set([73,72,68,82],12);view.setUint32(16,size);view.setUint32(20,size);
 return bytes.buffer;
}
function context(endpoint,{origin=ORIGIN,auth=false,revoked=false,expired=false,binding=true,method='GET',badPng=false}={}){
 const seen={session:0,kv:[],next:0,assets:0};
 const request=new Request(origin+endpoint,{method,headers:auth?{Cookie:'cansu_session='+token}:{}});
 const env={
  CANSU_ANALYTICS_DB:{prepare(){return {bind(){return {async first(){seen.session++;return {expires_at:Date.now()+(expired?-1:10000),revoked_at:revoked?1:null}}}}}}},
  ASSETS:{async fetch(){seen.assets++;return new Response(html,{headers:{'content-type':'text/html'}})}},
 };
 if(binding)env.CANSU_PWA_ICONS={async get(key,options){seen.kv.push(key);assert.equal(options.type,'arrayBuffer');return pngFixture(badPng?1:Number(key.match(/portrait-(\d+)/)[1]))}};
 return {context:{request,env,async next(){seen.next++;return new Response('next',{headers:{'content-type':'text/plain'}})}},seen};
}
async function request(path,opts){const x=context(path,opts);return {response:await onRequest(x.context),seen:x.seen}}
function checkPrivate(r){assert.equal(r.headers.get('Cache-Control'),PRIVATE);assert.match(r.headers.get('X-Robots-Tag'),/noindex/);assert.equal(r.headers.get('Cross-Origin-Resource-Policy'),'same-origin')}
test('all PWA paths deny alternate host, preview, HTTP, and malformed or unknown paths',async()=>{
 for(const origin of ['https://teyfikgokdemir.com','https://www.teyfikgokdemir.com','https://teyfikgokdemir.com.tr','https://teyfikgokdemir.pages.dev','https://pr123.teyfikgokdemir.pages.dev','http://cansu.teyfikgokdemir.com','https://cansu.teyfikgokdemir.com:444']){
  const {response:r,seen}=await request(PREFIX+'/portrait-512.png',{origin,auth:true});assert.equal(r.status,404);checkPrivate(r);assert.equal(seen.session,0);assert.deepEqual(seen.kv,[]);assert.equal(seen.next,0);
 }
 for(const p of [PREFIX,PREFIX+'/unknown.png',PREFIX+'/manifest.webmanifest?x=1']){
   const {response:r,seen}=await request(p,{auth:true});assert.equal(r.status,404);checkPrivate(r);assert.deepEqual(seen.kv,[]);
 }
});
test('logged-out, expired or revoked Cansu sessions never read or obtain the manifest or portrait',async()=>{
 for(const path of [PREFIX+'/manifest.webmanifest',...([180,192,512].map(n=>PREFIX+'/portrait-'+n+'.png'))]){
 for(const opts of [{auth:false},{auth:true,revoked:true},{auth:true,expired:true}]){
 const {response:r,seen}=await request(path,opts);assert.equal(r.status,401);checkPrivate(r);assert.equal(await r.text(),'');assert.deepEqual(seen.kv,[]);
 }}
});
test('authenticated manifest uses same-origin stable standalone app identity and no portrait payload',async()=>{
 const {response:r,seen}=await request(PREFIX+'/manifest.webmanifest',{auth:true});assert.equal(r.status,200);checkPrivate(r);
 assert.match(r.headers.get('Content-Type'),/^application\/manifest\+json/);
 const m=await r.json();assert.equal(m.id,'/cansu-operations');assert.equal(m.start_url,'/');assert.equal(m.scope,'/');assert.equal(m.display,'standalone');assert.deepEqual(m.icons.map(x=>x.sizes),['192x192','512x512']);assert.ok(m.icons.every(x=>x.src.startsWith(PREFIX+'/')));assert.deepEqual(seen.kv,[]);
});
test('authenticated icon path reads only fixed isolated KV key and validates PNG dimensions',async()=>{
 for(const n of [180,192,512]){
 const p=PREFIX+'/portrait-'+n+'.png';const {response:r,seen}=await request(p,{auth:true});assert.equal(r.status,200);checkPrivate(r);assert.equal(r.headers.get('content-type'),'image/png');assert.deepEqual(new Uint8Array(await r.arrayBuffer()),new Uint8Array(pngFixture(n)));assert.deepEqual(seen.kv,['portrait-'+n+'.png']);
 const head=await request(p,{auth:true,method:'HEAD'});assert.equal(head.response.status,200);assert.equal((await head.response.arrayBuffer()).byteLength,0);
 }
 const wrong=await request(PREFIX+'/portrait-512.png',{auth:true,badPng:true});assert.equal(wrong.response.status,503);assert.equal(await wrong.response.text(),'');
});
test('missing binding, methods and storage errors fail closed, without altering public routing',async()=>{
 const missing=await request(PREFIX+'/manifest.webmanifest',{auth:true,binding:false});assert.equal(missing.response.status,503);checkPrivate(missing.response);
 const post=await request(PREFIX+'/portrait-512.png',{auth:true,method:'POST'});assert.equal(post.response.status,405);assert.deepEqual(post.seen.kv,[]);
 const x=context(PREFIX+'/portrait-512.png',{auth:true});x.context.env.CANSU_PWA_ICONS.get=async()=>{throw Error('synthetic unavailable')};const r=await onRequest(x.context);assert.equal(r.status,503);assert.equal(await r.text(),'');
 const publicResult=await request('/',{origin:'https://teyfikgokdemir.com'});assert.equal(publicResult.seen.next,1);assert.equal(await publicResult.response.text(),'next');
 const login=await request('/login');assert.equal(login.seen.next,1);
 const unauth=await request('/');assert.equal(unauth.response.status,302);assert.equal(unauth.response.headers.get('location'),ORIGIN+'/login');
 const measurement=await request('/cansu-events.js');assert.equal(measurement.seen.next,1);
});
test('only authenticated Cansu dashboard with private binding gets manifest and Apple icon; no service worker',async()=>{
 const Rewriter=globalThis.HTMLRewriter;
 class FakeHTMLRewriter{
  on(selector,handler){assert.equal(selector,'head');this.handler=handler;return this}
  transform(response){let fragment='';this.handler.element({append(value,options){assert.equal(options.html,true);fragment+=value}});assert.match(fragment,/crossorigin="use-credentials"/);assert.match(fragment,/rel="apple-touch-icon"/);assert.doesNotMatch(fragment,/serviceWorker/);return response;}
 }
 globalThis.HTMLRewriter=FakeHTMLRewriter;
 try{
 const enabled=await request('/',{auth:true});checkPrivate(enabled.response);assert.equal(enabled.seen.assets,1);
 const disabled=await request('/',{auth:true,binding:false});assert.equal(await disabled.response.text(),html);checkPrivate(disabled.response);
 }finally{if(Rewriter===undefined)delete globalThis.HTMLRewriter;else globalThis.HTMLRewriter=Rewriter}
});
