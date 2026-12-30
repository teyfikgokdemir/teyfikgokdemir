import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { stripTypeScriptTypes } from 'node:module';
import { webcrypto } from 'node:crypto';
import vm from 'node:vm';

const source = readFileSync(new URL('../functions/api/yandex/webmaster.ts',import.meta.url),'utf8');
const middleware = readFileSync(new URL('../functions/_middleware.js',import.meta.url),'utf8');
const calls=[];
const stored=new Map();
const cache={default:{match:async req=>stored.get(req.url)?.clone(),put:async(req,res)=>stored.set(req.url,res.clone())}};
const date = daysAgo => new Date(Date.now()+3*3600000-daysAgo*86400000).toISOString().slice(0,10)+'T00:00:00.000+03:00';
const stats={indicators:{TOTAL_SHOWS:[{date:date(7),value:3},{date:date(6),value:0}],TOTAL_CLICKS:[{date:date(7),value:0}]}};
const hosts=[
 {host_id:'https:qctone.com:443',ascii_host_url:'https://qctone.com/',verified:true},
 {host_id:'https:www.qctone.com:443',ascii_host_url:'https://www.qctone.com/',verified:true},
 {host_id:'https:olivon.com.tr:443',ascii_host_url:'https://olivon.com.tr/',verified:true},
 {host_id:'https:ctseg.com.tr:443',ascii_host_url:'https://ctseg.com.tr/',verified:false},
 {host_id:'https:mythborn.co:443',ascii_host_url:'https://mythborn.co/',verified:true},
];
const fixtureResponse = (data,status=200) => new Response(JSON.stringify(data),{status});
const upstream=async(url,options)=>{
 calls.push({url:String(url),method:options.method,auth:options.headers.Authorization});
 assert.equal(options.redirect,'manual','older Workers runtime must not receive unsupported redirect:error');
 const path=new URL(url).pathname;
 if(path==='/v4/user') return fixtureResponse({user_id:123});
 if(path==='/v4/user/123/hosts') return fixtureResponse({hosts});
 if(path.includes('https:qctone.com:443/summary')) return fixtureResponse({searchable_pages_count:0,excluded_pages_count:2,sqi:0});
 if(path.includes('https:qctone.com:443/search-queries/')) return fixtureResponse(stats);
 if(path.includes('https:mythborn.co:443/summary')) return fixtureResponse({},200);
 if(path.includes('https:mythborn.co:443/search-queries/')) return fixtureResponse({},200);
 throw Error('unexpected fixture request');
};
const context=vm.createContext({Request,Response,URL,URLSearchParams,AbortSignal,AbortController,setTimeout,clearTimeout,Date,TextEncoder,TextDecoder,crypto:webcrypto,caches:cache,fetch:upstream});
vm.runInContext(stripTypeScriptTypes(source).replace('export const onRequestGet','globalThis.onRequestGet'),context);
const request=new Request('https://cansu.teyfikgokdemir.com/api/yandex/webmaster',{headers:{'sec-fetch-site':'same-origin'}});
let response=await context.onRequestGet({request,env:{}});
assert.equal((await response.json()).configured,false);
assert.equal(calls.length,0);
response=await context.onRequestGet({request:new Request('https://teyfikgokdemir.com/api/yandex/webmaster'),env:{YANDEX_WEBMASTER_TOKEN:'fixture-only'}});
assert.equal(response.status,403);
response=await context.onRequestGet({request:new Request(request.url,{headers:{origin:'https://other.example'}}),env:{YANDEX_WEBMASTER_TOKEN:'fixture-only'}});
assert.equal(response.status,403);
assert.equal(calls.length,0);
const env={YANDEX_WEBMASTER_TOKEN:'fixture-only'};
response=await context.onRequestGet({request,env});
const data=await response.json();
assert.equal(data.sites.length,7);
const one=data.sites.find(site=>site.key==='qctone');
assert.equal(one.status,'partial');
assert.equal(one.summary.indexed,0);
assert.equal(one.search.clicks.total,0);
assert.equal(one.search.clicks.days,1);
assert.equal(one.search.impressions.total,3);
assert.equal(one.search.impressions.days,2);
assert.equal(data.sites.find(site=>site.key==='ctseg').status,'not_verified');
assert.equal(data.sites.find(site=>site.key==='mythborn').status,'unavailable');
assert.equal(data.sites.find(site=>site.key==='mythborn').summary.indexed,null);
assert.ok(calls.every(call=>call.method==='GET' && call.auth==='OAuth fixture-only'));
assert.ok(calls.some(call=>new URL(call.url).pathname.includes('/hosts/https:qctone.com:443/summary')),'literal official host ID');
assert.ok(calls.every(call=>!new URL(call.url).pathname.includes('%3A')),'host IDs must not percent-encode colons');
assert.ok(calls.every(call=>!call.url.includes('www.qctone') && !call.url.includes('olivon')));
assert.ok(calls.some(call=>new URL(call.url).searchParams.getAll('query_indicator').join(',')==='TOTAL_SHOWS,TOTAL_CLICKS'));
assert.ok(!JSON.stringify(data).includes('fixture-only'));
const before=calls.length;
assert.equal((await (await context.onRequestGet({request,env})).json()).cached,true);
assert.equal(calls.length,before,'same token cached report uses no provider calls');
context.fetch=async()=>fixtureResponse({},429);
response=await context.onRequestGet({request,env:{YANDEX_WEBMASTER_TOKEN:'rotated-fixture'}});
assert.equal((await response.json()).reason,'rate_limited');
// Provider stages return bounded timeout instead of a hanging dashboard.
const makeContext=(fetcher,cacheOverride=cache)=> {
 const timers=(fn,ms)=>setTimeout(fn,Math.min(ms,24));
 const box=vm.createContext({Request,Response,URL,URLSearchParams,AbortSignal,AbortController,setTimeout:timers,clearTimeout,Date,TextEncoder,TextDecoder,crypto:webcrypto,caches:cacheOverride,fetch:fetcher});
 vm.runInContext(stripTypeScriptTypes(source).replace('export const onRequestGet','globalThis.onRequestGet'),box);
 return box;
};
const pending=()=>new Promise(()=>{});
const tokenFor=n=>({YANDEX_WEBMASTER_TOKEN:'fixture-'+n});
let userHang=makeContext(pending);
let start=Date.now();
let timeout=await (await userHang.onRequestGet({request,env:tokenFor('user-hang')})).json();
assert.equal(timeout.reason,'deadline_exceeded');assert.equal(timeout.reason_stage,'user');
assert.ok(Date.now()-start<1000);assert.ok(Date.parse(timeout.cacheUntil)-Date.parse(timeout.generatedAt)<=31000);
let hostHang=makeContext(async url=>new URL(url).pathname==='/v4/user'?fixtureResponse({user_id:123}):pending());
timeout=await (await hostHang.onRequestGet({request,env:tokenFor('host-hang')})).json();
assert.equal(timeout.reason,'deadline_exceeded');assert.equal(timeout.reason_stage,'hosts');
let noCache=makeContext(upstream,{default:{match:pending,put:pending}});
const jobs=[];
start=Date.now();
const uncached=await (await noCache.onRequestGet({request,env:tokenFor('cache-hang'),waitUntil:p=>jobs.push(p)})).json();
assert.equal(uncached.sites.length,7);assert.ok(Date.now()-start<1000);assert.equal(jobs.length,1);await Promise.all(jobs);
const allHosts=['teyfikgokdemir.com','ctseg.com.tr','mythborn.co','qctstudio.com','qctcommerce.com','qctone.com','yzbglobalfoods.com'].map(host=>({host_id:'https:'+host+':443',ascii_host_url:'https://'+host+'/',verified:true}));
let active=0, peak=0, batches=0;
const concurrent=makeContext(async url=>{
 const path=new URL(url).pathname;
 if(path==='/v4/user')return fixtureResponse({user_id:123});
 if(path==='/v4/user/123/hosts')return fixtureResponse({hosts:allHosts});
 active++;peak=Math.max(peak,active);batches++;
 await new Promise(resolve=>setTimeout(resolve,2));active--;
 if(path.includes('/summary'))return fixtureResponse({searchable_pages_count:0,excluded_pages_count:0,sqi:0});
 return fixtureResponse(stats);
});
const batched=await(await concurrent.onRequestGet({request,env:tokenFor('batch')})).json();
assert.equal(batched.sites.length,7);assert.equal(batches,14);assert.ok(peak<=6,'maximum 6 concurrent site subrequests');
const partialCtx=makeContext(async url=>{
 const path=new URL(url).pathname;
 if(path==='/v4/user')return fixtureResponse({user_id:123});
 if(path==='/v4/user/123/hosts')return fixtureResponse({hosts:allHosts});
 if(path.includes('qctone.com:443/search-queries'))return pending();
 if(path.includes('/summary'))return fixtureResponse({searchable_pages_count:0,excluded_pages_count:0,sqi:0});
 return fixtureResponse(stats);
});
const partial=await(await partialCtx.onRequestGet({request,env:tokenFor('partial')})).json();
assert.equal(partial.sites.find(x=>x.key==='qctone').status,'partial');
assert.equal(partial.sites.find(x=>x.key==='qctone').summary.indexed,0);
assert.equal(partial.sites.find(x=>x.key==='qctone').search,null);
assert.equal(partial.sites.find(x=>x.key==='qctone').searchError,'deadline_exceeded');
assert.ok(Date.parse(partial.cacheUntil)-Date.parse(partial.generatedAt)<=121000,'transient partial cache short');
const rateCtx=makeContext(async()=>fixtureResponse({},429));
const rate=await(await rateCtx.onRequestGet({request,env:tokenFor('rate')})).json();
assert.equal(rate.reason,'rate_limited');assert.equal(rate.reason_stage,'user');
assert.ok(Date.parse(rate.cacheUntil)-Date.parse(rate.generatedAt)>=899000);
// Separate, explicit account connection test. One provider call only; no raw identity.
const connectionRequest=new Request(request.url+'?mode=connection',{headers:{'sec-fetch-site':'same-origin'}});
const connectionCalls=[];
const connectionCtx=makeContext(async (url,options)=>{
 connectionCalls.push({url:String(url),method:options.method});
 assert.equal(options.redirect,'manual');
 assert.equal(new URL(url).pathname,'/v4/user');
 return fixtureResponse({user_id:987654321,login:'fixture-private-identity',extra:'fixture-secret-marker'});
});
const connected=await(await connectionCtx.onRequestGet({request:connectionRequest,env:tokenFor('connection')})).json();
assert.equal(connected.connected,true);assert.equal(connected.mode,'connection');assert.equal(connectionCalls.length,1);
assert.deepEqual(connected.sites,[]);
assert.ok(!JSON.stringify(connected).includes('987654321')&&!JSON.stringify(connected).includes('fixture-private-identity')&&!JSON.stringify(connected).includes('fixture-secret-marker'));
assert.ok(Date.parse(connected.cacheUntil)-Date.parse(connected.generatedAt)<=121000);
const cachedConnection=await(await connectionCtx.onRequestGet({request:connectionRequest,env:tokenFor('connection')})).json();
assert.equal(cachedConnection.cached,true);assert.equal(connectionCalls.length,1);
assert.ok([...stored.keys()].some(key=>key.includes('/connection/')),'connection cache has a separate namespace');
assert.equal((await connectionCtx.onRequestGet({request:new Request(request.url+'?mode=invalid'),env:tokenFor('connection')})).status,400);
assert.equal((await connectionCtx.onRequestGet({request:new Request(connectionRequest.url,{headers:{origin:'https://other.example'}}),env:tokenFor('connection')})).status,403);
assert.equal(connectionCalls.length,1);
for(const [name,fetcher,reason] of [
 ['diag-timeout',pending,'deadline_exceeded'],
 ['diag-network',async()=>{throw new TypeError('fixture sensitive network error');},'network_error'],
 ['diag-auth',async()=>fixtureResponse({provider_secret:'fixture'},401),'unauthorized'],
 ['diag-invalid',async()=>fixtureResponse({user_id:'invalid'}),'invalid_response']
]){
 const box=makeContext(fetcher);
 const result=await(await box.onRequestGet({request:connectionRequest,env:tokenFor(name)})).json();
 assert.equal(result.connected,false);assert.equal(result.reason,reason);assert.equal(result.reason_stage,'user');
 assert.ok(!JSON.stringify(result).includes('fixture sensitive')&&!JSON.stringify(result).includes('provider_secret'));
}
// Manual redirect mode must never follow a provider redirect or parse its body.
for (const status of [301,302,303,304,307,308]) {
 for (const req of [connectionRequest,request]) {
  let redirectCalls=0,bodyReads=0;
  const redirectCtx=makeContext(async (url,options)=>{
   redirectCalls++;
   assert.equal(options.redirect,'manual');
   assert.equal(new URL(url).origin,'https://api.webmaster.yandex.net');
   return {status,ok:false,headers:new Headers({location:'https://untrusted.example/fixture-private'}),json:async()=>{bodyReads++;throw Error('redirect body must not be read');}};
  });
  const result=await(await redirectCtx.onRequestGet({request:req,env:tokenFor('redirect-'+status+'-'+(req===connectionRequest?'connection':'report'))})).json();
  assert.equal(result.reason,'redirect_blocked');
  assert.equal(redirectCalls,1,'redirect never followed');assert.equal(bodyReads,0,'redirect body never read');
  assert.ok(!JSON.stringify(result).includes('untrusted.example'));
 }
}
// Parse only allowlisted error codes without revealing private payloads.
const errorFixtures=[
 [401,'INVALID_OAUTH_TOKEN','token_invalid'],
 [403,'INVALID_OAUTH_TOKEN','token_invalid'],
 [403,'ACCESS_FORBIDDEN','scope_missing'],
 [403,'INVALID_USER_ID','user_mismatch'],
 [403,'fixture-unknown','forbidden'],
 [401,'fixture-unknown','unauthorized'],
 [404,'HOST_NOT_FOUND','host_not_found'],
 [404,'HOST_NOT_VERIFIED','not_verified'],
 [404,'HOST_NOT_LOADED','host_not_loaded'],
 [404,'HOST_NOT_INDEXED','host_not_indexed'],
 [404,'fixture-unknown','not_available']
];
for(const [status,code,reason] of errorFixtures){
 const box=makeContext(async url=>{
  const path=new URL(url).pathname;
  if(path==='/v4/user')return fixtureResponse({user_id:123});
  if(path==='/v4/user/123/hosts')return fixtureResponse({hosts});
  assert.ok(path.includes('/hosts/https:'),'literal colon form expected');
  return fixtureResponse({error_code:code,error_message:'fixture sensitive marker',available_user_id:98989898,token:'fixture private token'},status);
 });
 const result=await(await box.onRequestGet({request,env:tokenFor('classified-'+status+'-'+code)})).json();
 const site=result.sites.find(x=>x.key==='qctone');
 assert.equal(site.summaryError,reason);assert.equal(site.searchError,reason);assert.equal(site.summary,null);assert.equal(site.search,null);
 const serialized=JSON.stringify(result);
 assert.ok(!serialized.includes('fixture sensitive')&&!serialized.includes('98989898')&&!serialized.includes('fixture private token')&&!serialized.includes('fixture-unknown'));
}
const oversized=makeContext(async()=>fixtureResponse({error_code:'ACCESS_FORBIDDEN',large:'x'.repeat(5000)},403));
const over=await(await oversized.onRequestGet({request:connectionRequest,env:tokenFor('oversize')})).json();
assert.equal(over.reason,'forbidden');
const badHost=makeContext(async url=>{
 const path=new URL(url).pathname;
 if(path==='/v4/user')return fixtureResponse({user_id:123});
 if(path==='/v4/user/123/hosts')return fixtureResponse({hosts:[{host_id:'https:qctone.com:443/../../other',ascii_host_url:'https://qctone.com/',verified:true}]});
 throw Error('unexpected provider call for invalid ID');
});
const bad=await(await badHost.onRequestGet({request,env:tokenFor('bad-host')})).json();
assert.equal(bad.sites.find(x=>x.key==='qctone').status,'invalid_host_id');
const mid=vm.createContext({Request,Response,URL,TextEncoder,crypto:webcrypto});
vm.runInContext(middleware.replace('export async function onRequest','globalThis.onRequest = async function onRequest'),mid);
assert.equal((await mid.onRequest({request,env:{},next:()=>{throw Error('unauthenticated request allowed')}})).status,401);
for(const url of ['https://teyfikgokdemir.com/api/yandex/webmaster','https://teyfikgokdemir.pages.dev/api/yandex/webmaster/']) assert.equal((await mid.onRequest({request:new Request(url),env:{},next:()=>{throw Error('public request allowed')}})).status,401);
console.log('PASS Yandex Webmaster: authenticated exact host, GET-only, zero vs missing, coverage, cached quota handling');
