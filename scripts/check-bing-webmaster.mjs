import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {stripTypeScriptTypes} from 'node:module';
import {webcrypto} from 'node:crypto';
import vm from 'node:vm';

const source=readFileSync(new URL('../functions/api/bing/webmaster.ts',import.meta.url),'utf8');
const middleware=readFileSync(new URL('../functions/_middleware.js',import.meta.url),'utf8');
const current=ago=>new Date(Date.now()-ago*86400000).toISOString().slice(0,10);
const date=ago=>'/Date('+Date.parse(current(ago)+'T00:00:00+03:00')+'+0300)/';
const posts=[],gets=[];
const stored=new Map();
const caches={default:{match:async req=>stored.get(req.url)?.clone(),put:async(req,res)=>stored.set(req.url,res.clone())}};
const json=(data,status=200)=>new Response(JSON.stringify(data),{status});
const propertyList=[
 {Url:'https://qctone.com/',IsVerified:true,AuthenticationCode:'omit-me',DnsVerificationCode:'omit-dns'},
 {Url:'https://www.qctone.com/',IsVerified:true},
 {Url:'https://ctseg.com.tr/',IsVerified:false},
 {Url:'https://mythborn.co/',IsVerified:true},
 {Url:'https://olivon.com.tr/',IsVerified:true}
];
let active=0,maxActive=0;
const upstream=async(url,init)=>{
 assert.equal(init.redirect,'manual','older Workers compatibility rejects redirect:error; never follow redirects');
 const endpoint=new URL(url);
 if(endpoint.pathname==='/webmasters/oauth/token'){
  posts.push({url,fields:Object.fromEntries(init.body),method:init.method});
  return json({access_token:'fixture-access',token_type:'Bearer',scope:'Read',expires_in:3599});
 }
 active++;maxActive=Math.max(maxActive,active);
 try{
  await Promise.resolve();
  gets.push({method:init.method,auth:init.headers.Authorization,url});
  const method=endpoint.pathname.split('/').at(-1);
  if(method==='GetUserSites')return json({d:propertyList});
  if(endpoint.searchParams.get('siteUrl')==='https://mythborn.co/')return json({d:[]});
  assert.equal(endpoint.searchParams.get('siteUrl'),'https://qctone.com/');
  if(method==='GetRankAndTrafficStats')return json({d:[{Date:date(8),Clicks:0,Impressions:4},{Date:date(7),Clicks:0,Impressions:0},{Date:date(1),Clicks:999,Impressions:999}]});
  if(method==='GetCrawlStats')return json({d:[{Date:date(9),CrawledPages:3,InIndex:0,CrawlErrors:0}]});
  if(method==='GetQueryStats')return json({d:[{Date:date(5),Query:'old grouping',Clicks:4,Impressions:6},{Date:date(3),Query:'new grouping',Clicks:0,Impressions:2},{Date:date(3),Query:'sensitive@example.com',Clicks:10,Impressions:20}]});
  if(method==='GetPageStats')return json({d:[{Date:date(3),Query:'https://qctone.com/page/',Clicks:2,Impressions:3},{Date:date(3),Query:'https://qctone.com/checkout?private=1',Clicks:9,Impressions:10}]});
  throw Error('unexpected request');
 }finally{active--;}
};
const ctx=vm.createContext({Request,Response,URL,URLSearchParams,AbortSignal,TextEncoder,Date,crypto:webcrypto,caches,fetch:upstream});
vm.runInContext(stripTypeScriptTypes(source).replace('export const onRequestGet','globalThis.onRequestGet'),ctx);
const request=new Request('https://cansu.teyfikgokdemir.com/api/bing/webmaster',{headers:{'sec-fetch-site':'same-origin'}});
const env={BING_WEBMASTER_CLIENT_ID:'fixture-client',BING_WEBMASTER_CLIENT_SECRET:'fixture-secret',BING_WEBMASTER_REFRESH_TOKEN:'fixture-refresh'};
assert.equal((await (await ctx.onRequestGet({request,env:{}})).json()).configured,false);
assert.equal((await ctx.onRequestGet({request:new Request('https://teyfikgokdemir.com/api/bing/webmaster'),env})).status,403);
assert.equal((await ctx.onRequestGet({request:new Request(request.url,{headers:{origin:'https://other.example'}}),env})).status,403);
assert.equal(posts.length+gets.length,0);
const response=await (await ctx.onRequestGet({request,env})).json();
assert.equal(response.sites.length,7);assert.ok(response.sites.some(x=>x.key==='yzb-foods'&&x.host==='yzbglobalfoods.com'));
const one=response.sites.find(s=>s.key==='qctone');
assert.equal(one.traffic.clicks,0);assert.equal(one.traffic.impressions,4);assert.equal(one.traffic.days,2);
assert.equal(one.traffic.through,current(7));assert.equal(one.status,'stale');
assert.equal(one.crawl.indexed,0);assert.equal(one.crawl.date,current(9));
assert.equal(one.queries.rows.length,1);assert.equal(one.queries.rows[0].label,'new grouping');
assert.equal(one.pages.rows.length,1);assert.equal(one.pages.rows[0].label,'/page/');
assert.equal(response.sites.find(s=>s.key==='ctseg').status,'not_verified');
assert.equal(response.sites.find(s=>s.key==='mythborn').status,'unavailable');
assert.equal(response.sites.find(s=>s.key==='mythborn').traffic,null);
assert.equal(response.aiVisibility,'portal_only');
assert.ok(!JSON.stringify(response).includes('omit-me'));
assert.ok(!JSON.stringify(response).includes('fixture-access'));
assert.ok(!JSON.stringify(response).includes('fixture-secret'));
assert.ok(gets.every(call=>new URL(call.url).origin==='https://ssl.bing.com'&&call.method==='GET'&&call.auth==='Bearer fixture-access'&&!call.url.includes('www.qctone')&&!call.url.includes('olivon')));
assert.ok(maxActive<=4);
assert.equal(posts.length,1);
assert.equal(posts[0].fields.grant_type,'refresh_token');
assert.equal(posts[0].method,'POST');assert.equal(posts[0].url,'https://www.bing.com/webmasters/oauth/token');
const before=gets.length;
assert.equal((await(await ctx.onRequestGet({request,env})).json()).cached,true);
assert.equal(gets.length,before);assert.equal(posts.length,1);
ctx.fetch=async()=>json({},429);
assert.equal((await(await ctx.onRequestGet({request,env:{...env,BING_WEBMASTER_REFRESH_TOKEN:'new-fixture'}})).json()).reason,'rate_limited');
ctx.fetch=async()=>json({access_token:'fixture-access',token_type:'Bearer',scope:'Manage'});
assert.equal((await(await ctx.onRequestGet({request,env:{...env,BING_WEBMASTER_REFRESH_TOKEN:'other-fixture'}})).json()).reason,'authorization');
// Distinguish prerequisite failures and avoid six-hour transient lockout, without retries.
let count=0;
const timeoutEnv={...env,BING_WEBMASTER_REFRESH_TOKEN:'timeout-token-fixture'};
ctx.fetch=async()=>{count++;throw Error('fixture timeout');};
let fail=await(await ctx.onRequestGet({request,env:timeoutEnv})).json();
assert.equal(fail.reason,'network_or_timeout');assert.equal(fail.stage,'token_refresh');assert.equal(count,1);
let [cacheId,cacheResponse]=[...stored.entries()].at(-1);assert.equal(cacheResponse.headers.get('cache-control'),'public, max-age=60');
assert.equal((await(await ctx.onRequestGet({request,env:timeoutEnv})).json()).cached,true);assert.equal(count,1);
const expired={...fail,generatedAt:new Date(Date.now()-61000).toISOString()};stored.set(cacheId,json(expired));
count=0;ctx.fetch=async(url,init)=>{count++;if(new URL(url).pathname==='/webmasters/oauth/token')return json({access_token:'fixture-access',token_type:'Bearer'});assert.equal(new URL(url).hostname,'ssl.bing.com');throw Error('fixture registry timeout');};
fail=await(await ctx.onRequestGet({request,env:timeoutEnv})).json();assert.equal(fail.reason,'network_or_timeout');assert.equal(fail.stage,'site_registry');assert.equal(count,2);
assert.equal((await(await ctx.onRequestGet({request,env:timeoutEnv})).json()).cached,true);assert.equal(count,2);
ctx.fetch=async(url)=>{if(new URL(url).pathname==='/webmasters/oauth/token')return json({access_token:'fixture-access',token_type:'Bearer'});if(new URL(url).pathname.endsWith('GetUserSites'))return json({d:propertyList});throw Error('fixture site timeout');};
const partial=await(await ctx.onRequestGet({request,env:{...env,BING_WEBMASTER_REFRESH_TOKEN:'site-timeout-fixture'}})).json();assert.equal(partial.ok,true);assert.equal(partial.sites.find(s=>s.key==='qctone').traffic,null);assert.equal(partial.sites.find(s=>s.key==='qctone').errors.GetRankAndTrafficStats,'network_or_timeout');assert.equal([...stored.values()].at(-1).headers.get('cache-control'),'public, max-age=60');
ctx.fetch=async()=>json({},429);
const limit=await(await ctx.onRequestGet({request,env:{...env,BING_WEBMASTER_REFRESH_TOKEN:'quota-fixture'}})).json();assert.equal(limit.stage,'token_refresh');assert.equal(limit.reason,'rate_limited');assert.equal([...stored.values()].at(-1).headers.get('cache-control'),'public, max-age=900');
ctx.fetch=async()=>new Response(null,{status:302,headers:{location:'https://evil.invalid'}});
const redirect=await(await ctx.onRequestGet({request,env:{...env,BING_WEBMASTER_REFRESH_TOKEN:'redirect-fixture'}})).json();assert.equal(redirect.reason,'redirect_blocked');assert.equal(redirect.stage,'token_refresh');
const mid=vm.createContext({Request,Response,URL,TextEncoder,crypto:webcrypto});
vm.runInContext(middleware.replace('export async function onRequest','globalThis.onRequest = async function onRequest'),mid);
assert.equal((await mid.onRequest({request,env:{},next:()=>{throw Error('unauthenticated request allowed')}})).status,401);
for(const url of ['https://teyfikgokdemir.com/api/bing/webmaster','https://teyfikgokdemir.pages.dev/api/bing/webmaster/'])
 assert.equal((await mid.onRequest({request:new Request(url),env:{},next:()=>{throw Error('public request allowed')}})).status,401);
console.log('PASS Bing Webmaster: authenticated GET-only reporting, readonly refresh, offset dates, stale/zero/absent, top subset, cache and quota handling');
