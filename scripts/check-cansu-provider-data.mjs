import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { stripTypeScriptTypes } from 'node:module';
import vm from 'node:vm';
import {webcrypto} from 'node:crypto';

const modules = Object.fromEntries(['umami', 'umami-config', 'ga4', 'clarity', 'overview'].map(name => [name, readFileSync(new URL('../functions/api/'+name+'.ts', import.meta.url), 'utf8')]));
const fixture = (name, fetch) => {
  const globals = { Request, Response, URL, URLSearchParams, AbortController, AbortSignal, TextEncoder, crypto:webcrypto, fetch, setTimeout, clearTimeout, DOMException, caches:{default:{match:async()=>undefined,put:async()=>{}}} };
  const context = vm.createContext(globals);
  const source = stripTypeScriptTypes(modules[name]).replace('export const metricValue','const metricValue').replace(/export const (onRequest(?:Get|Options)?)/g, 'globalThis.$1');
  vm.runInContext(source,context);
  return context;
};
const json=(body)=>new Response(JSON.stringify(body),{headers:{'content-type':'application/json'}});
const umamiEnvironment={UMAMI_BASE_URL:'https://umami.example',UMAMI_API_KEY:'fixture-only'};
const websiteList=[
  {id:'wrong-subdomain',domain:'cansu.teyfikgokdemir.com'},
  {id:'right-site',domain:'teyfikgokdemir.com'},
  {id:'qctone-site',domain:'qctone.com'}
];
const valid={pageviews:0,visitors:{value:'0'},visits:0,bounces:0,totaltime:0};
const umamiWindows=[];
let u=fixture('umami',async url=>{if(String(url).endsWith('/websites'))return json({data:websiteList});const params=new URL(url).searchParams;umamiWindows.push([Number(params.get('startAt')),Number(params.get('endAt'))]);return json(String(url).includes('right-site')?valid:{visits:0});});
let result=await (await u.onRequestGet({env:umamiEnvironment})).json();
assert.equal(result.sites.find(s=>s.key==='teyfikgokdemir').websiteId,'right-site');
assert.equal(result.sites.find(s=>s.key==='teyfikgokdemir').periods.oneDay.visits,0);
const umamiWindow=result.sites.find(s=>s.key==='teyfikgokdemir').rolling24hWindow;
assert.equal(Date.parse(umamiWindow.to)-Date.parse(umamiWindow.from),86400000);
assert.ok(umamiWindows.every(([,end])=>end===Date.parse(umamiWindow.to)));
assert.ok(umamiWindows.some(([start,end])=>end-start===86400000));
assert.equal(result.sites.find(s=>s.key==='qctone').connected,false);
assert.equal(result.sites.find(s=>s.key==='qctone').periods,undefined);
assert.equal(result.sites.find(s=>s.key==='yzb-foods').connected,false);
assert.equal(result.sites.find(s=>s.key==='yzb-foods').periods,undefined);
for(const invalid of [{}, {...valid, visits:null}, {...valid, visits:''}, {...valid, visits:-1}, {...valid, visits:{value:null}}]) {
 u=fixture('umami',async url=>String(url).endsWith('/websites')?json(websiteList):json(invalid));
 result=await (await u.onRequestGet({env:umamiEnvironment})).json();
 assert.equal(result.connectedCount,0);
}
u=fixture('umami',async()=>json({error:'malformed'}));
assert.equal((await u.onRequestGet({env:umamiEnvironment})).status,502);
const config=fixture('umami-config',async()=>json({error:'malformed'}));
const configRequest=new Request('https://cansu.example/api/umami-config?site=qctone',{headers:{origin:'https://qctone.com'}});
const configResult=await config.onRequest({request:configRequest,env:umamiEnvironment});
assert.equal(configResult.status,502);
assert.equal((await configResult.json()).reason,'invalid-websites-response');
const clarityReq=new Request('https://cansu.teyfikgokdemir.com/api/clarity?site=qctone');
for(const payload of [{}, [], [{metricName:'Traffic',information:[]}], [{metricName:'Traffic',information:[{totalSessionCount:0}]}]]) {
 const c=fixture('clarity',async()=>json(payload));
 const r=await c.onRequestGet({request:clarityReq,env:{CLARITY_API_TOKEN_QCTONE:'fixture-only'}});
 const noData=Array.isArray(payload)&&(payload.length===0||payload[0]?.information?.length===0);
 assert.equal(r.status,noData?200:502);
 const body=await r.json();
 assert.equal(body.code,noData?'no_reported_data':'invalid_response');
 assert.equal(body.ok,false);
 assert.equal(body.data,undefined);
}
const c=fixture('clarity',async()=>json([{metricName:'Traffic',information:[{totalSessionCount:'0',distinctUserCount:0}]}]));
assert.equal((await c.onRequestGet({request:clarityReq,env:{CLARITY_API_TOKEN_QCTONE:'fixture-only'}})).status,200);
const gaReq=new Request('https://cansu.example/api/ga4?site=qctone');
const gaEnv={GSC_CLIENT_ID:'fixture',GSC_CLIENT_SECRET:'fixture',GA4_PROPERTY_QCTONE:'12345',CANSU_GSC_TOKENS:{get:async k=>k==='ga4_refresh_token'?'fixture':null,put:async()=>{}}};
const headers=['sessions','totalUsers','screenPageViews','averageSessionDuration','bounceRate'].map(name=>({name}));
const ga=payload=>fixture('ga4',async url=>String(url).includes('oauth2')?json({access_token:'fixture'}):json(payload));
for(const payload of [{},{metricHeaders:headers,rows:[{dimensionValues:[{value:'oneDay'}],metricValues:[{value:''},{value:'0'},{value:'0'},{value:'0'},{value:'0'}]}]}]) {
 const g=ga(payload);
 const result=await (await g.onRequestGet({request:gaReq,env:gaEnv})).json();
 assert.equal(result.sites[0].connected,false);
}
const g=ga({metricHeaders:headers});
const empty=await (await g.onRequestGet({request:gaReq,env:gaEnv})).json();
assert.equal(empty.sites[0].connected,true);
assert.equal(empty.sites[0].periods.oneDay.visits,0);
const yzbGaReq=new Request('https://cansu.example/api/ga4?site=yzb-foods');
const emptyYzb=await(await ga({metricHeaders:headers}).onRequestGet({request:yzbGaReq,env:gaEnv})).json();
assert.equal(emptyYzb.sites[0].connected,false);assert.equal(emptyYzb.sites[0].periods,undefined);
const reportedYzb=fixture('ga4',async(url)=>String(url).includes('oauth2')?json({access_token:'fixture'}):(
 assert.match(String(url),/571808253:runReport$/),json({metricHeaders:headers,rows:[{dimensionValues:[{value:'oneDay'}],metricValues:Array(5).fill({value:'0'})}]})));
const yzbReport=await(await reportedYzb.onRequestGet({request:yzbGaReq,env:gaEnv})).json();
assert.equal(yzbReport.sites[0].connected,true);assert.equal(yzbReport.sites[0].periods.oneDay.visits,0);
assert.equal((await(await c.onRequestGet({request:new Request('https://cansu.teyfikgokdemir.com/api/clarity?site=yzb-foods'),env:{}})).json()).code,'missing_token');
// Exact CF aggregate uses shared start/end, independently of legacy full-hour
// queries. An unsupported/invalid adaptive result must not erase old data.
const rollingQueries=[];
const cfFixture=fixture('overview',async (url,init)=>{
 if(String(url).includes('api.github.com'))return json(String(url).includes('/commits')?[]:{workflow_runs:[]});
 if(String(url).includes('api.cloudflare.com')){
   const {query,variables}=JSON.parse(init.body);
   if(query.includes('httpRequestsAdaptiveGroups')&&!query.includes('countries:')){
     rollingQueries.push(variables);
     if(variables.zoneTag==='396b01121d2d8eb17483069761857f3b')return json({errors:[{message:'fixture unavailable'}]});
     return json({data:{viewer:{zones:[{totals:[{count:25,sum:{edgeResponseBytes:100}}]}]}}});
   }
   const zone=query.includes('countries:')?{totals:[{count:2,sum:{edgeResponseBytes:10}}],countries:[]}:{hourly:[{sum:{requests:10,bytes:150,cachedBytes:0},uniq:{uniques:1},dimensions:{datetime:'2026-12-31T08:00:00Z'}}]};
   return json({data:{viewer:{zones:[zone]}}});
 }
 return new Response(null,{status:200});
});
const cfResult=await(await cfFixture.onRequestGet({env:{CF_API_TOKEN:'fixture',CF_API_TOKEN_QCTONE:'fixture',CF_API_TOKEN_YZB:'fixture'}})).json();
assert.equal(rollingQueries.length,7);
assert.ok(rollingQueries.every(q=>q.since===rollingQueries[0].since&&q.until===rollingQueries[0].until));
assert.equal(Date.parse(rollingQueries[0].until)-Date.parse(rollingQueries[0].since),86400000);
assert.equal(cfResult.sites.find(s=>s.key==='qctone').cloudflare.rolling24h.available,false);
assert.equal(cfResult.sites.find(s=>s.key==='qctone').cloudflare.last24h.requests,10);
assert.equal(cfResult.sites.find(s=>s.key==='ctseg').cloudflare.rolling24h.requests,25);
assert.equal(cfResult.sites.find(s=>s.key==='ctseg').cloudflare.last24h.requests,10);
assert.equal(cfResult.sites.find(s=>s.key==='ctseg').cloudflare.rolling24h.window.to,rollingQueries[0].until);
console.log('PASS: provider response validation distinguishes confirmed zero from malformed responses, and aligns Umami project selection.');
