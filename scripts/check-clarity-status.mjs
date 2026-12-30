import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { stripTypeScriptTypes } from 'node:module';
import vm from 'node:vm';
import {webcrypto} from 'node:crypto';

const source = readFileSync(new URL('../src/scripts/cansu-portfolio.js', import.meta.url), 'utf8');
function fixture(payloadFor, ga4Payload = { ok: false }, searchValue = '') {
  const nodes = new Map();
  const clock = { now: Date.now() };
  class FixtureDate extends Date { static now() { return clock.now; } }
  const node = id => {
    if (!nodes.has(id)) nodes.set(id, { value: id === 'portfolio-source' ? 'umami' : id === 'portfolio-search' ? searchValue : '', dataset: {}, options: [{}], innerHTML: '', classList: { toggle() {}, add() {} }, replaceChildren() {}, addEventListener() {} });
    return nodes.get(id);
  };
  let calls=0,active=0,maxActive=0;
  const context = vm.createContext({ document: { getElementById: node, querySelectorAll: () => [] }, window: { addEventListener() {} }, Intl, Date: FixtureDate, Map, AbortSignal, fetch: async url => {
    if (url.startsWith('/api/ga4?site=')) {
      const key = new URL(url, 'https://example.com').searchParams.get('site');
      return { ok: true, json: async () => ({ ...ga4Payload, sites: (ga4Payload.sites || []).filter(site => site.key === key) }) };
    }
    calls++;active++;maxActive=Math.max(maxActive,active);await Promise.resolve();active--;
    const payload=payloadFor(new URL(url,'https://example.com').searchParams.get('site'));
    if(payload.html)return new Response('<!DOCTYPE html>private marker',{status:payload.status||504,headers:{'content-type':'text/html'}});
    return new Response(JSON.stringify(payload),{status:payload.status??(payload.ok||payload.code==='no_reported_data'?200:payload.code==='rate_limited'?429:502),headers:{'content-type':'application/json'}});
  } });
  node('clarity-overview-grid');
  node('ga4-overview-grid');
  vm.runInContext(source.replace('export async function refreshPortfolioReports','async function refreshPortfolioReports'), context);
  assert.equal(calls,0,'portfolio module must not export reports on load');
  return { nodes, context, clock, calls: () => calls,maxActive:()=>maxActive };
}
for (const [code, label] of [['rate_limited', 'Günlük istek limiti aşıldı'], ['missing_token', 'Proje bağlantısı eksik'], ['auth_error', 'Proje yetkisi doğrulanamadı'], ['upstream_error', 'Clarity API hatası']]) {
  const f = fixture(() => ({ ok: false, code, reason: '<img src=x onerror=alert(1)>' }));
  await vm.runInContext('loadClarity()', f.context);
  assert.equal(f.nodes.get('clarity-api-state').textContent, `Clarity · ${label}`);
  assert.equal(f.nodes.get('clarity-sessions').textContent, '—');
  const html = f.nodes.get('clarity-site-grid').innerHTML;
  assert.equal((html.match(/<article/g) || []).length, 7);
  assert.doesNotMatch(html,/&lt;img|onerror|private marker/);
  await vm.runInContext('loadClarity()', f.context);
  assert.equal(f.calls(), 7, 'Repeated renders must not repeat export requests');assert.ok(f.maxActive()<=2);
}
const success = { ok: true, generatedAt: new Date().toISOString(), data: [{ metricName: 'Traffic', information: [{ totalSessionCount: 3, distinctUserCount: 2 }] }] };
const mixed = fixture(key => key === 'ctseg' ? success : { ok: false, code: 'rate_limited', reason: 'Clarity API 429' });
await vm.runInContext('loadClarity()', mixed.context);
assert.equal(mixed.nodes.get('clarity-api-state').textContent, 'Clarity · kısmen bağlı');
assert.equal(mixed.nodes.get('clarity-sessions').textContent, '3');
const good = fixture(() => success);
await vm.runInContext('loadClarity()', good.context);
assert.equal(good.nodes.get('clarity-api-state').textContent, 'Clarity · bağlı');
assert.equal(good.nodes.get('clarity-sessions').textContent, '21');
assert.equal((good.nodes.get('clarity-overview-grid').innerHTML.match(/<article/g) || []).length, 3);
assert.match(good.nodes.get('clarity-overview-grid').innerHTML, /QCT Commerce/);
const filtered = fixture(() => success, { ok: false }, 'ctseg');
await vm.runInContext('loadClarity()', filtered.context);
assert.equal(filtered.calls(), 7, 'a filtered view must still load all seven projects once');
assert.equal((filtered.nodes.get('clarity-overview-grid').innerHTML.match(/<article/g) || []).length, 3);
assert.equal((filtered.nodes.get('clarity-site-grid').innerHTML.match(/<article/g) || []).length, 1);
filtered.clock.now += 2 * 60 * 60 * 1000;
await vm.runInContext('loadClarity()', filtered.context);
assert.equal(filtered.calls(), 7, 'a long-lived page must reuse its original seven-project export group');

const ga4Payload = {
  ok: true,
  configured: true,
  connectedCount: 7,
  generatedAt: '2026-11-12T12:00:00Z',
  sites: ga4SitesFixture(),
};
function ga4SitesFixture() {
  return [
    ['qct-commerce-tr', 'QCT Commerce', 36], ['ctseg', 'CTSEG', 91], ['qct-studio', 'QCT Studio', 11],
    ['teyfikgokdemir', 'Teyfik Gökdemir', 15], ['mythborn', 'Mythborn', 1], ['qctone', 'QCT One', 4], ['yzb-foods','YZB Global Foods',0],
  ].map(([key, name, visits]) => ({ key, name, connected: true, periods: { sevenDays: { visits, visitors: visits, pageviews: visits } } }));
}
const ga4 = fixture(() => success, ga4Payload);
await vm.runInContext('loadGa4()', ga4.context);
assert.equal((ga4.nodes.get('ga4-overview-grid').innerHTML.match(/<article/g) || []).length, 3);
assert.match(ga4.nodes.get('ga4-overview-grid').innerHTML, /CTSEG/);
assert.match(ga4.nodes.get('ga4-overview-grid').innerHTML, /QCT Commerce/);
assert.doesNotMatch(ga4.nodes.get('ga4-overview-grid').innerHTML, /Mythborn/);

const html=fixture(key=>key==='qctone'?{html:true,status:504}:success);
await vm.runInContext('loadClarity()',html.context);
assert.match(html.nodes.get('clarity-site-grid').innerHTML,/Cansu ağ geçidi zaman aşımı/);
assert.doesNotMatch(html.nodes.get('clarity-site-grid').innerHTML,/DOCTYPE|private marker/);
assert.equal(html.nodes.get('clarity-sessions').textContent,'18');
const notReported=fixture(key=>key==='qctone'?{ok:false,code:'no_reported_data'}:success);
await vm.runInContext('loadClarity()',notReported.context);
assert.match(notReported.nodes.get('clarity-site-grid').innerHTML,/Clarity henüz trafik raporu üretmedi/);
assert.doesNotMatch(notReported.nodes.get('clarity-site-grid').innerHTML,/HTTP 502/);
assert.equal(notReported.nodes.get('clarity-sessions').textContent,'18');
assert.match(notReported.nodes.get('clarity-api-status').textContent,/6\/7 güncel rapor/);
const stale=fixture(key=>key==='qctone'?{...success,stale:true,cached:true,code:'upstream_timeout'}:success);
await vm.runInContext('loadClarity()',stale.context);
assert.match(stale.nodes.get('clarity-site-grid').innerHTML,/ESKİ VERİ/);
assert.equal(stale.nodes.get('clarity-sessions').textContent,'18');
assert.match(stale.nodes.get('clarity-api-status').textContent,/6\/7 güncel rapor · 1 eski rapor/);
const apiSource=stripTypeScriptTypes(readFileSync(new URL('../functions/api/clarity.ts',import.meta.url),'utf8')).replace('export const onRequestGet','globalThis.onRequestGet');
const edge=new Map(),shared=new Map(),clock={now:Date.now()};let calls=0;
class ApiDate extends Date{constructor(...args){super(...(args.length?args:[clock.now]));}static now(){return clock.now;}}
const api=vm.createContext({Request,Response,URL,AbortSignal,TextEncoder,Date:ApiDate,crypto:webcrypto,caches:{default:{match:async req=>edge.get(req.url)?.clone(),put:async(req,res)=>edge.set(req.url,res.clone())}},fetch:async()=>new Response('{}',{status:429})});
vm.runInContext(apiSource,api);
const request=new Request('https://cansu.teyfikgokdemir.com/api/clarity?site=ctseg');
const kv={get:async k=>shared.get(k),put:async(k,v)=>shared.set(k,v)};
assert.equal((await(await api.onRequestGet({request,env:{}})).json()).code,'missing_token');
assert.equal((await api.onRequestGet({request:new Request('https://example.com/api/clarity'),env:{}})).status,403);
for(const [status,code] of [[429,'rate_limited'],[401,'auth_error'],[403,'auth_error'],[500,'upstream_error'],[302,'redirect_blocked']]){
 api.fetch=async(_,init)=>{calls++;assert.equal(init.redirect,'manual');return new Response('SENSITIVE_PROVIDER_DETAIL',{status});};
 const env={CLARITY_API_TOKEN:'fixture-'+status,CANSU_GSC_TOKENS:kv};
 let response=await api.onRequestGet({request,env});assert.equal(response.status,status===429?429:502);let body=await response.json();assert.equal(body.code,code);
 assert.doesNotMatch(JSON.stringify(body),/fixture-|SENSITIVE_PROVIDER_DETAIL/);
 const before=calls;edge.clear();body=await(await api.onRequestGet({request,env})).json();assert.equal(body.code,code);assert.equal(calls,before);
}
for(const [i,empty] of [[],[{metricName:'Traffic',information:[]}]].entries()){
 const env={CLARITY_API_TOKEN:'fixture-no-data-'+i,CANSU_GSC_TOKENS:kv};
 api.fetch=async()=>{calls++;return Response.json(empty);};
 let response=await api.onRequestGet({request,env});
 assert.equal(response.status,200);
 let body=await response.json();assert.equal(body.ok,false);assert.equal(body.code,'no_reported_data');assert.equal(body.data,undefined);
 const priorCalls=calls;edge.clear();
 response=await api.onRequestGet({request,env});assert.equal(response.status,200);
 body=await response.json();assert.equal(body.ok,false);assert.equal(body.code,'no_reported_data');assert.equal(body.data,undefined);assert.equal(calls,priorCalls);
}
const env={CLARITY_API_TOKEN:'fixture-success',CANSU_GSC_TOKENS:kv};
api.fetch=async()=>{calls++;return Response.json([{metricName:'Traffic',information:[{totalSessionCount:'0',distinctUserCount:0,unneeded:'private metric'}]}]);};
let body=await(await api.onRequestGet({request,env})).json();assert.equal(body.data[0].information[0].totalSessionCount,0);assert.doesNotMatch(JSON.stringify(body),/private metric/);
const first=body.generatedAt,before=calls;
edge.clear();body=await(await api.onRequestGet({request,env})).json();assert.equal(body.cached,true);assert.equal(body.stale,false);assert.equal(calls,before);
const secondPeriod=new Request(request.url+'&numOfDays=3');body=await(await api.onRequestGet({request:secondPeriod,env})).json();assert.equal(body.code,'cooldown');assert.equal(calls,before);
clock.now+=3*3600000+1;api.fetch=async()=>{calls++;throw Error('private exception');};
body=await(await api.onRequestGet({request,env})).json();assert.equal(body.stale,true);assert.equal(body.code,'upstream_timeout');assert.equal(body.generatedAt,first);
assert.equal(calls,before+1);
clock.now+=24*3600000;body=await(await api.onRequestGet({request,env})).json();assert.equal(body.ok,false);assert.equal(body.code,'upstream_timeout');
assert.doesNotMatch(JSON.stringify(body),/private exception|fixture-success/);
console.log('PASS: Clarity error classification, cards, partial data, request reuse, HTML escaping and API failures');
