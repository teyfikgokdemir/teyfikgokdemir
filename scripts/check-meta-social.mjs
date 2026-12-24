import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {stripTypeScriptTypes} from 'node:module';
import {webcrypto} from 'node:crypto';
import vm from 'node:vm';
const source=readFileSync(new URL('../functions/api/meta/social.ts',import.meta.url),'utf8');
const middleware=readFileSync(new URL('../functions/_middleware.js',import.meta.url),'utf8');
const fixture={site:'qct-studio',facebook:{pageId:'111111111111111111',accessToken:'fixture_facebook_token_123456789'},instagram:{accountId:'222222222222222222',accessToken:'fixture_instagram_token_123456789',login:'instagram'}};
const env={META_SOCIAL_ACCOUNTS_JSON:JSON.stringify([fixture]),META_SOCIAL_APP_SECRET:'0123456789abcdef0123456789abcdef'};
const stored=new Map(),calls=[];
const cache={default:{match:async req=>stored.get(req.url)?.clone(),put:async(req,res)=>stored.set(req.url,res.clone())}};
const json=(data,status=200)=>new Response(JSON.stringify(data),{status});
const fake=async(url,options)=>{
 const u=new URL(url);calls.push({url:String(url),method:options.method,redirect:options.redirect});
 assert.equal(options.method,'GET');assert.equal(options.redirect,'manual');assert.ok(!u.searchParams.has('access_token'));
 assert.ok(['graph.facebook.com','graph.instagram.com'].includes(u.hostname));
 const fb=u.hostname==='graph.facebook.com',id=fb?fixture.facebook.pageId:fixture.instagram.accountId;
 assert.equal(options.headers.Authorization,'Bearer '+(fb?fixture.facebook.accessToken:fixture.instagram.accessToken));
 assert.ok(u.pathname.startsWith('/v27.0/'+id));
 assert.equal(u.searchParams.has('appsecret_proof'),fb);
 if(!u.pathname.endsWith('/insights'))return json({id,followers_count:fb?0:7,username:'private-fixture'});
 const metric=u.searchParams.get('metric');
 if(!fb){assert.equal(u.searchParams.get('metric_type'),'total_value');assert.equal(u.searchParams.get('period'),'day');return json({data:metric==='reach'?[{name:metric,period:'day',total_value:{value:0}}]:[]});}
 assert.equal(u.searchParams.get('period'),'week');
 const end=new Date(Number(u.searchParams.get('until'))*1000).toISOString();
 return json({data:[{name:metric,period:'week',values:[{value:4,end_time:new Date(Date.parse(end)-86400000).toISOString()},{value:metric==='page_total_media_view_unique'?12:5,end_time:end}]}],paging:{next:'https://untrusted.example/secret'}});
};
function context(fetcher=fake){
 const box=vm.createContext({Request,Response,URL,URLSearchParams,TextEncoder,TextDecoder,Date,AbortController,crypto:webcrypto,setTimeout:(fn,ms)=>setTimeout(fn,Math.min(ms,40)),clearTimeout,caches:cache,fetch:fetcher});
 vm.runInContext(stripTypeScriptTypes(source).replace('export const onRequestGet','globalThis.onRequestGet'),box);
 return box;
}
const request=new Request('https://cansu.teyfikgokdemir.com/api/meta/social?site=qct-studio',{headers:{'sec-fetch-site':'same-origin'}});
const box=context();
const data=await(await box.onRequestGet({request,env})).json();
assert.equal(calls.length,6);assert.equal(data.platforms[0].followers.value,0);assert.equal(data.platforms[0].reach.value,12);assert.equal(data.platforms[0].interactions.value,5);assert.equal(data.platforms[0].status,'reported');
assert.equal(data.platforms[1].followers.value,7);assert.equal(data.platforms[1].reach.value,0);assert.equal(data.platforms[1].interactions.value,null);assert.equal(data.platforms[1].status,'partial');
for(const secret of [fixture.facebook.pageId,fixture.instagram.accountId,fixture.facebook.accessToken,fixture.instagram.accessToken,'private-fixture','untrusted.example'])assert.ok(!JSON.stringify(data).includes(secret));
assert.ok(![...stored.keys()].some(k=>k.includes(fixture.facebook.accessToken)));
assert.equal((await(await box.onRequestGet({request,env})).json()).cached,true);assert.equal(calls.length,6);
const no=await(await box.onRequestGet({request,env:{}})).json();assert.ok(no.platforms.every(p=>p.status==='not_configured'));assert.equal(calls.length,6);
for(const url of ['https://teyfikgokdemir.com/api/meta/social?site=qct-studio','https://cansu.teyfikgokdemir.com/api/meta/social?site=invalid','https://cansu.teyfikgokdemir.com/api/meta/social?site=qct-studio&account=arbitrary','https://cansu.teyfikgokdemir.com/api/meta/social?site=qct-studio&site=ctseg']){
 const r=await box.onRequestGet({request:new Request(url),env});assert.ok([400,403].includes(r.status));
}
assert.equal((await box.onRequestGet({request:new Request(request.url,{headers:{origin:'https://other.example'}}),env})).status,403);assert.equal(calls.length,6);
const bad=await(await box.onRequestGet({request,env:{META_SOCIAL_ACCOUNTS_JSON:JSON.stringify([fixture,{...fixture,site:'ctseg'}])}})).json();assert.equal(bad.reason,'invalid_config');assert.equal(calls.length,6);
for(const [status,code,reason] of [[403,200,'permission_denied'],[400,190,'token_invalid'],[429,4,'rate_limited'],[400,100,'metric_unavailable'],[302,null,'redirect_blocked']]){
 let n=0;
 const c=context(async()=>{n++;return json({error:{code,message:'private fixture error'}},status)});
 const f={...fixture,facebook:{...fixture.facebook,accessToken:'fixture_test_'+String(status)+'_'+String(code)+'_abcdefghijkl'},instagram:undefined};
 const d=await(await c.onRequestGet({request,env:{META_SOCIAL_ACCOUNTS_JSON:JSON.stringify([f])}})).json();
 assert.equal(n,3);assert.equal(d.platforms[0].reach.reason,reason);assert.equal(d.platforms[0].reach.value,null);assert.ok(!JSON.stringify(d).includes('private fixture error'));
}
// Independent additive Instagram secret must preserve the existing Facebook
// mapping without decrypting/replacing it. Duplicate IG IDs/sites fail closed.
const baseMapping={site:fixture.site,facebook:fixture.facebook};
const igMapping={site:fixture.site,instagram:fixture.instagram};
const baseSecret=JSON.stringify([baseMapping]);
const separate={META_SOCIAL_ACCOUNTS_JSON:baseSecret,META_SOCIAL_INSTAGRAM_ACCOUNTS_JSON:JSON.stringify([igMapping]),META_SOCIAL_APP_SECRET:env.META_SOCIAL_APP_SECRET};
const startSeparate=calls.length;
const independent=await(await box.onRequestGet({request,env:separate})).json();
assert.equal(independent.platforms[0].status,'reported');assert.equal(independent.platforms[1].status,'partial');
// Same effective configuration may reuse the existing aggregate cache.
assert.ok(calls.length===startSeparate||calls.length===startSeparate+6);
const fbOnly=await(await box.onRequestGet({request,env:{...separate,META_SOCIAL_INSTAGRAM_ACCOUNTS_JSON:undefined}})).json();
assert.equal(fbOnly.platforms[0].status,'reported');assert.equal(fbOnly.platforms[1].status,'not_configured');
for(const invalid of [
 JSON.stringify([igMapping,igMapping]),
 JSON.stringify([{...igMapping,instagram:{...igMapping.instagram,login:'facebook'}}]),
 JSON.stringify([{...igMapping,facebook:fixture.facebook}]),
 '{malformed-json',
 JSON.stringify([{...igMapping,site:'ctseg'},{...igMapping,site:'qct-studio'}])
]){
 const before=calls.length;
 const report=await(await box.onRequestGet({request,env:{...separate,META_SOCIAL_INSTAGRAM_ACCOUNTS_JSON:invalid}})).json();
 assert.equal(report.platforms[0].status,'reported');assert.equal(report.platforms[1].status,'invalid_config');
 assert.ok(calls.slice(before).every(x=>new URL(x.url).hostname==='graph.facebook.com'));
}
for(const duplicate of [igMapping,{...igMapping,site:'ctseg'}]){
 const report=await(await box.onRequestGet({request,env:{...env,META_SOCIAL_INSTAGRAM_ACCOUNTS_JSON:JSON.stringify([duplicate])}})).json();
 assert.equal(report.platforms[0].status,'reported');assert.equal(report.platforms[1].status,'invalid_config');
}
const hang=context(()=>new Promise(()=>{}));const h=await(await hang.onRequestGet({request,env:{META_SOCIAL_ACCOUNTS_JSON:JSON.stringify([{...fixture,facebook:{...fixture.facebook,accessToken:'fixture_time_out_1234567890'},instagram:undefined}])}})).json();assert.equal(h.platforms[0].reach.reason,'timeout');
const mid=vm.createContext({Request,Response,URL,TextEncoder,crypto:webcrypto});
vm.runInContext(middleware.replace('export async function onRequest','globalThis.onRequest=async function onRequest'),mid);
for(const url of [request.url,'https://teyfikgokdemir.com/api/meta/social?site=qct-studio','https://preview.teyfikgokdemir.pages.dev/api/meta/social?site=qct-studio']){
 const result=await mid.onRequest({request:new Request(url),env:{},next:()=>{throw Error('unauthorized passed middleware')}});assert.equal(result.status,401);
}
const ok=await mid.onRequest({request:new Request(request.url,{headers:{cookie:'cansu_session=fixture'}}),env:{CANSU_ANALYTICS_DB:{prepare:()=>({bind:()=>({first:async()=>({expires_at:Date.now()+100000,revoked_at:null})})})}},next:()=>new Response('allowed')});assert.equal(await ok.text(),'allowed');
console.log('PASS Meta social: owner host and session, exact configured IDs, only GET, no redirects, bounded errors/cache, zero and missing distinguished, no identities or tokens returned');
