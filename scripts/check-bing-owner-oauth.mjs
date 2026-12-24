import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync} from 'node:fs';
import {start,callback,complete,readEncryptedRefresh,acceptedScope,readEnrollmentDiagnostic} from '../functions/lib/bing-owner-oauth.mjs';
for(const payload of [{},{scope:'Read'},{scope:'webmaster.read'},{scope:' WEBMASTER.READ '}])assert.equal(acceptedScope(payload),true);
for(const payload of [{scope:'Manage'},{scope:'webmaster.manage'},{scope:'Read Manage'},{scope:'read webmaster.read'},{scope:''},{scope:null},{scope:['read']}])assert.equal(acceptedScope(payload),false);
const ORIGIN='https://cansu.teyfikgokdemir.com',PATH='/api/bing/oauth/callback',TOKEN='s'.repeat(43),enc=new TextEncoder();
const db=new DatabaseSync(':memory:');db.exec(readFileSync(new URL('../migrations/0003_cansu_access.sql',import.meta.url),'utf8'));db.exec(readFileSync(new URL('../migrations/0007_cansu_bing_oauth_state.sql',import.meta.url),'utf8'));
// Additive diagnostic migration preserves the pre-existing state row.
db.exec(readFileSync(new URL('../migrations/0008_cansu_bing_oauth_diagnostics.sql',import.meta.url),'utf8'));
const digest=Buffer.from(await crypto.subtle.digest('SHA-256',enc.encode(TOKEN))).toString('hex');
db.prepare('INSERT INTO cansu_access_sessions(token_hash,created_at,expires_at) VALUES(?,?,?)').run(digest,Date.now(),Date.now()+600000);
const d1={prepare(sql){return {first:async()=>db.prepare(sql).get(),bind(...args){const s=db.prepare(sql);return {first:async()=>s.get(...args),run:async()=>({meta:{changes:Number(s.run(...args).changes)}})};}};}};
let storageFailure=false;const kv=new Map(),env={CANSU_ANALYTICS_DB:d1,CANSU_GSC_TOKENS:{get:async k=>kv.get(k),put:async(k,v)=>{if(storageFailure)throw Error('private upstream failure');kv.set(k,v);}},BING_WEBMASTER_CLIENT_ID:'fixture-id',BING_WEBMASTER_CLIENT_SECRET:'fixture-secret',BING_WEBMASTER_TOKEN_KEY:Buffer.alloc(32,7).toString('base64url'),BING_WEBMASTER_ENROLLMENT_ENABLED:'1'};
let calls=0,providerScope='Read',providerOutcome='success';globalThis.fetch=async(url,init)=>{calls++;assert.equal(url,'https://www.bing.com/webmasters/oauth/token');assert.equal(init.body.get('grant_type'),'authorization_code');assert.equal(init.body.get('code'),'fixture-code');assert.equal(init.body.get('redirect_uri'),ORIGIN+PATH);if(providerOutcome==='network')throw Error('private network detail');if(providerOutcome==='http4')return Response.json({error:'private provider detail'},{status:400});if(providerOutcome==='http5')return Response.json({error:'private provider detail'},{status:502});if(providerOutcome==='http3')return new Response(null,{status:302,headers:{location:'https://evil.invalid'}});if(providerOutcome==='invalid')return new Response('private malformed provider detail',{status:200});return Response.json({refresh_token:'fixture-refresh',access_token:'fixture-access',token_type:'Bearer',scope:providerScope});};
const request=(origin=ORIGIN)=>new Request(ORIGIN+'/api/bing/oauth/start',{method:'POST',headers:{origin,cookie:'cansu_session='+TOKEN,'sec-fetch-site':'same-origin',accept:'application/json'}});
assert.equal((await start({request:request(),env:{...env,BING_WEBMASTER_ENROLLMENT_ENABLED:undefined}})).status,503);
assert.equal((await start({request:request('https://evil.example'),env})).status,403);
assert.equal((await start({request:new Request(ORIGIN+'/api/bing/oauth/start',{method:'POST',headers:{origin:ORIGIN,cookie:'cansu_session='+TOKEN}}),env})).status,406);
let response=await start({request:request(),env});assert.equal(response.status,200);
let loc=new URL((await response.json()).authorizationUrl),state=loc.searchParams.get('state'),nonce=response.headers.get('set-cookie').split(';')[0];
assert.match(state,/^[a-f0-9]{64}$/);assert.equal(loc.searchParams.get('scope'),'webmaster.read');assert.doesNotMatch(loc.href,/fixture-secret/);assert.match(response.headers.get('set-cookie'),/HttpOnly; Secure; SameSite=Lax/);
const neutral=async r=>{assert.equal(r.status,303);assert.equal(r.headers.get('location'),ORIGIN+'/api/bing/oauth/complete');assert.equal(r.headers.get('referrer-policy'),'no-referrer');assert.equal(r.headers.get('cache-control'),'no-store');assert.doesNotMatch(r.headers.get('location'),/code=|state=|fixture/);assert.equal(await r.text(),'');const page=complete({request:new Request(r.headers.get('location'))});assert.equal(page.status,200);assert.equal(page.headers.get('referrer-policy'),'no-referrer');assert.equal(page.headers.get('cache-control'),'no-store');const body=await page.text();assert.match(body,/href="\/cansu\/"/);assert.doesNotMatch(body,/fixture-code|fixture-refresh|fixture-access|private provider detail|private network detail/);};
assert.equal(complete({request:new Request('https://evil.example/api/bing/oauth/complete')}).status,403);
assert.equal(complete({request:new Request(ORIGIN+'/api/bing/oauth/complete?unexpected=1')}).status,403);
const status=async()=> (await readEnrollmentDiagnostic(env))?.code;
const cb=(query,ck=nonce,origin=ORIGIN)=>callback({request:new Request(origin+PATH+query,{headers:{cookie:ck}}),env});
for(const [q,c] of [['?code=fixture-code',nonce],['?code=fixture-code&state='+state+'&state='+state,nonce],['?code=fixture-code&state='+'a'.repeat(64),nonce],['?code=fixture-code&state='+state,''],['?error=access_denied&state='+state,nonce]]){let r=await cb(q,c);await neutral(r);}
assert.equal((await cb('?code=fixture-code&state='+state,nonce,'https://evil.example')).status,403);
db.prepare('UPDATE cansu_bing_oauth_state SET expires_at=?').run(Date.now()-1000);await neutral(await cb('?code=fixture-code&state='+state));
db.prepare('UPDATE cansu_bing_oauth_state SET expires_at=?').run(Date.now()+300000);
db.prepare('UPDATE cansu_access_sessions SET revoked_at=?').run(Date.now());await neutral(await cb('?code=fixture-code&state='+state));
db.prepare('UPDATE cansu_access_sessions SET revoked_at=NULL').run();
assert.equal(calls,0);assert.equal(kv.size,0);
const restart=async()=>{db.prepare('UPDATE cansu_bing_oauth_state SET expires_at=?').run(Date.now()-1000);response=await start({request:request(),env});assert.equal(response.status,200);loc=new URL((await response.json()).authorizationUrl);state=loc.searchParams.get('state');nonce=response.headers.get('set-cookie').split(';')[0];assert.equal(await status(),'enrollment_pending');};
providerScope='Read Manage';await neutral(await cb('?code=fixture-code&state='+state));assert.equal(await status(),'scope_mismatch');assert.equal(kv.size,0);assert.equal(calls,1);
providerScope='Read';
for(const [scenario,expected] of [['network','token_network_error'],['http4','provider_http_4xx'],['http5','provider_http_5xx'],['http3','provider_http_3xx'],['invalid','provider_invalid_response']]){
 await restart();providerOutcome=scenario;await neutral(await cb('?code=fixture-code&state='+state));assert.equal(await status(),expected);assert.equal(kv.size,0);
}
await restart();providerOutcome='success';storageFailure=true;await neutral(await cb('?code=fixture-code&state='+state));assert.equal(await status(),'encrypted_store_error');assert.equal(kv.size,0);
await restart();storageFailure=false;const before=calls;
const results=await Promise.all([cb('?code=fixture-code&state='+state),cb('?code=fixture-code&state='+state)]);
assert.equal(calls,before+1);for(const r of results)await neutral(r);assert.equal(await status(),'connected');
assert.doesNotMatch(JSON.stringify(await readEnrollmentDiagnostic(env)),/fixture-refresh|fixture-access|fixture-code|private/);
assert.equal(kv.size,1);assert.doesNotMatch([...kv.values()][0],/fixture-refresh|fixture-access|fixture-secret|fixture-code/);assert.equal(await readEncryptedRefresh(env),'fixture-refresh');
assert.equal(await readEncryptedRefresh({...env,BING_WEBMASTER_TOKEN_KEY:Buffer.alloc(32,8).toString('base64url')}),null);
assert.equal((await start({request:request(),env})).status,409);
db.close();console.log('PASS Bing owner enrollment guard, replay, auth, scope and ciphertext-only persistence; mocked provider only');
