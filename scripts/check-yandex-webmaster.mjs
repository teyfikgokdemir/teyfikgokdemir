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
 const path=decodeURIComponent(new URL(url).pathname);
 if(path==='/v4/user') return fixtureResponse({user_id:123});
 if(path==='/v4/user/123/hosts') return fixtureResponse({hosts});
 if(path.includes('https:qctone.com:443/summary')) return fixtureResponse({searchable_pages_count:0,excluded_pages_count:2,sqi:0});
 if(path.includes('https:qctone.com:443/search-queries/')) return fixtureResponse(stats);
 if(path.includes('https:mythborn.co:443/summary')) return fixtureResponse({},200);
 if(path.includes('https:mythborn.co:443/search-queries/')) return fixtureResponse({},200);
 throw Error('unexpected fixture request');
};
const context=vm.createContext({Request,Response,URL,URLSearchParams,AbortSignal,Date,TextEncoder,crypto:webcrypto,caches:cache,fetch:upstream});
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
assert.equal(data.sites.length,6);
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
assert.ok(calls.every(call=>!call.url.includes('www.qctone') && !call.url.includes('olivon')));
assert.ok(calls.some(call=>new URL(call.url).searchParams.getAll('query_indicator').join(',')==='TOTAL_SHOWS,TOTAL_CLICKS'));
assert.ok(!JSON.stringify(data).includes('fixture-only'));
const before=calls.length;
assert.equal((await (await context.onRequestGet({request,env})).json()).cached,true);
assert.equal(calls.length,before,'same token cached report uses no provider calls');
context.fetch=async()=>fixtureResponse({},429);
response=await context.onRequestGet({request,env:{YANDEX_WEBMASTER_TOKEN:'rotated-fixture'}});
assert.equal((await response.json()).reason,'rate_limited');
const mid=vm.createContext({Request,Response,URL,TextEncoder,crypto:webcrypto});
vm.runInContext(middleware.replace('export async function onRequest','globalThis.onRequest = async function onRequest'),mid);
assert.equal((await mid.onRequest({request,env:{},next:()=>{throw Error('unauthenticated request allowed')}})).status,401);
for(const url of ['https://teyfikgokdemir.com/api/yandex/webmaster','https://teyfikgokdemir.pages.dev/api/yandex/webmaster/']) assert.equal((await mid.onRequest({request:new Request(url),env:{},next:()=>{throw Error('public request allowed')}})).status,401);
console.log('PASS Yandex Webmaster: authenticated exact host, GET-only, zero vs missing, coverage, cached quota handling');
