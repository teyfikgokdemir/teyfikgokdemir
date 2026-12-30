import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { stripTypeScriptTypes } from 'node:module';
import vm from 'node:vm';
import {webcrypto} from 'node:crypto';

const modules = Object.fromEntries(['umami', 'umami-config', 'ga4', 'clarity'].map(name => [name, readFileSync(new URL('../functions/api/'+name+'.ts', import.meta.url), 'utf8')]));
const fixture = (name, fetch) => {
  const globals = { Request, Response, URL, URLSearchParams, AbortSignal, TextEncoder, crypto:webcrypto, fetch, caches:{default:{match:async()=>undefined,put:async()=>{}}} };
  const context = vm.createContext(globals);
  const source = stripTypeScriptTypes(modules[name]).replace('export const metricValue','const metricValue').replace(/export const (onRequest(?:Get)?)/, 'globalThis.$1');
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
let u=fixture('umami',async url=>String(url).endsWith('/websites')?json({data:websiteList}):json(String(url).includes('right-site')?valid:{visits:0}));
let result=await (await u.onRequestGet({env:umamiEnvironment})).json();
assert.equal(result.sites.find(s=>s.key==='teyfikgokdemir').websiteId,'right-site');
assert.equal(result.sites.find(s=>s.key==='teyfikgokdemir').periods.oneDay.visits,0);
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
console.log('PASS: provider response validation distinguishes confirmed zero from malformed responses, and aligns Umami project selection.');
