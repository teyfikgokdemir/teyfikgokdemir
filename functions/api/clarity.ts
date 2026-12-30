interface Env {
  CLARITY_API_TOKEN?: string;
  CANSU_GSC_TOKENS?: KVNamespace;
  [key: string]: unknown;
}
const SITES = new Set(['teyfikgokdemir', 'ctseg', 'mythborn', 'qct-studio', 'qct-commerce-tr', 'qctone', 'yzb-foods']);
const HOUR=3600000, FRESH=3*HOUR, STALE=24*HOUR, RETENTION=27*60*60;
const ERRORS:Record<string,string>={missing_token:'Clarity proje bağlantısı yapılandırılmamış',rate_limited:'Clarity günlük istek limiti aşıldı',auth_error:'Clarity proje yetkisi doğrulanamadı',upstream_error:'Clarity API yanıt vermedi',upstream_timeout:'Clarity API zaman aşımı veya bağlantı sorunu',redirect_blocked:'Clarity API beklenmedik yönlendirme verdi',invalid_response:'Clarity API yanıtı geçersiz',no_reported_data:'Clarity henüz trafik raporu üretmedi',cooldown:'Clarity istek aralığı dolmadı'};
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), {
  status,headers:{'content-type':'application/json; charset=utf-8','cache-control':'no-store','x-robots-tag':'noindex, nofollow'}
});
const count=(v:unknown):number|null=>{
 if(typeof v==='string'&&/^\d+$/.test(v.trim()))v=Number(v.trim());
 return typeof v==='number'&&Number.isSafeInteger(v)&&v>=0?v:null;
};
type Aggregate={metricName:'Traffic',information:{totalSessionCount:number,distinctUserCount:number}[]};
type Snapshot={generatedAt:string,data:Aggregate[]};
type Failure={code:string,status:number};
type RecordState={updatedAt:number,nextAllowed:number,lastFailure?:Failure,snapshots:Record<string,Snapshot>};
function normalize(data:unknown):{data?:Aggregate[],code?:string}{
 if(!Array.isArray(data))return {code:'invalid_response'};
 const traffic=data.filter(row=>row&&row.metricName==='Traffic');
 if(!traffic.length)return {code:'no_reported_data'};
 if(traffic.length!==1||!Array.isArray(traffic[0].information))return {code:'invalid_response'};
 if(!traffic[0].information.length)return {code:'no_reported_data'};
 if(traffic[0].information.length>1000)return {code:'invalid_response'};
 const information=[];let totalSessions=0,totalUsers=0;
 for(const row of traffic[0].information){
  if(!row||typeof row!=='object')return {code:'invalid_response'};
  const totalSessionCount=count(row.totalSessionCount),distinctUserCount=count(row.distinctUserCount);
  if(totalSessionCount===null||distinctUserCount===null)return {code:'invalid_response'};
  totalSessions+=totalSessionCount;totalUsers+=distinctUserCount;
  if(!Number.isSafeInteger(totalSessions)||!Number.isSafeInteger(totalUsers))return {code:'invalid_response'};
  information.push({totalSessionCount,distinctUserCount});
 }
 return {data:[{metricName:'Traffic',information}]};
}
function age(s:Snapshot,now:number){return now-Date.parse(s.generatedAt);}
function validState(raw:any):RecordState|null{
 if(!raw||!Number.isSafeInteger(raw.updatedAt)||!Number.isSafeInteger(raw.nextAllowed)||!raw.snapshots||typeof raw.snapshots!=='object')return null;
 const snapshots:Record<string,Snapshot>={};
 for(const days of ['1','2','3']){
  const s=raw.snapshots[days],formatted=s&&normalize(s.data);
  if(s&&typeof s.generatedAt==='string'&&Number.isFinite(Date.parse(s.generatedAt))&&age(s,Date.now())>=0&&age(s,Date.now())<STALE&&formatted?.data)snapshots[days]={generatedAt:s.generatedAt,data:formatted.data};
 }
 const failure=raw.lastFailure;
 const lastFailure=failure&&Object.hasOwn(ERRORS,failure.code)&&[429,502,503].includes(failure.status)?{code:failure.code,status:failure.status}:undefined;
 return {updatedAt:raw.updatedAt,nextAllowed:raw.nextAllowed,snapshots,lastFailure};
}
async function keyFor(site:string,token:string){
 const digest=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(token));
 return 'clarity-report-v2:'+site+':'+[...new Uint8Array(digest)].map(b=>b.toString(16).padStart(2,'0')).join('');
}
const cacheKey=(k:string)=>new Request('https://cansu.internal/'+encodeURIComponent(k));
async function load(env:Env,k:string):Promise<RecordState|null>{
 let edge=null,shared=null;
 try{const r=await caches.default.match(cacheKey(k));if(r)edge=validState(await r.json());}catch{}
 try{const raw=await env.CANSU_GSC_TOKENS?.get(k);if(raw)shared=validState(JSON.parse(raw));}catch{}
 return edge&&shared?(edge.updatedAt>=shared.updatedAt?edge:shared):edge||shared;
}
async function save(env:Env,k:string,state:RecordState){
 // Best-effort cross-edge coordination. No token, raw provider data, or personal records.
 const data=JSON.stringify(state);let saved=false;
 try{await caches.default.put(cacheKey(k),new Response(data,{headers:{'content-type':'application/json','cache-control':'public,max-age='+RETENTION}}));saved=true;}catch{}
 try{if(env.CANSU_GSC_TOKENS){await env.CANSU_GSC_TOKENS.put(k,data,{expirationTtl:RETENTION});saved=true;}}catch{}
 return saved;
}
function result(site:string,days:string,state:RecordState,code?:string,status=502){
 const now=Date.now(),snapshot=state.snapshots[days];
 if(snapshot&&age(snapshot,now)>=0&&age(snapshot,now)<STALE){
  const stale=!!code||age(snapshot,now)>=FRESH;
  return json({ok:true,site,numOfDays:days,generatedAt:snapshot.generatedAt,data:snapshot.data,cached:true,stale,...(stale?{code:code||'cooldown',reason:ERRORS[code||'cooldown']}:{}),nextAllowedAt:new Date(state.nextAllowed).toISOString()});
 }
 return json({ok:false,site,code:code||'cooldown',reason:ERRORS[code||'cooldown'],nextAllowedAt:new Date(state.nextAllowed).toISOString()},code==='no_reported_data'?200:status);
}
export const onRequestGet: PagesFunction<Env> = async ({ request, env }) => {
  const url=new URL(request.url);
  // Dashboard auth middleware supplies the session; never serve private aggregates on another host.
  if(url.origin!=='https://cansu.teyfikgokdemir.com'||(request.headers.get('origin')&&request.headers.get('origin')!==url.origin))return json({ok:false,code:'forbidden'},403);
  const site=url.searchParams.get('site')||'ctseg';
  if(!SITES.has(site))return json({ok:false,code:'invalid_site'},400);
  const secretName=site==='ctseg'?'CLARITY_API_TOKEN':`CLARITY_API_TOKEN_${site.replace(/[^a-z0-9]+/gi,'_').toUpperCase()}`;
  const token=typeof env[secretName]==='string'?String(env[secretName]).trim():'';
  if(!token)return json({ok:false,site,code:'missing_token',reason:ERRORS.missing_token},503);
  const requested=url.searchParams.get('numOfDays')||'1',days=['1','2','3'].includes(requested)?requested:'1';
  const k=await keyFor(site,token), now=Date.now();
  const prior=await load(env,k)||{updatedAt:now,nextAllowed:0,snapshots:{}};
  const priorSnapshot=prior.snapshots[days];
  if(priorSnapshot&&age(priorSnapshot,now)>=0&&age(priorSnapshot,now)<FRESH)return result(site,days,prior);
  if(prior.nextAllowed>now)return result(site,days,prior,prior.lastFailure?.code||'cooldown',prior.lastFailure?.status||503);
  // Reserve one attempt per project (all supported periods share this gate). No automatic retries.
  const state:RecordState={updatedAt:now,nextAllowed:now+FRESH,snapshots:prior.snapshots,lastFailure:{code:'cooldown',status:503}};
  if(!await save(env,k,state))return result(site,days,state,'cooldown',503);
  const fail=async(code:string,status=502)=>{
    state.updatedAt=Date.now();state.lastFailure={code,status};
    if(code==='rate_limited')state.nextAllowed=Math.max(state.nextAllowed,state.updatedAt+STALE);
    await save(env,k,state);return result(site,days,state,code,status);
  };
  try{
    const upstream=await fetch(`https://www.clarity.ms/export-data/api/v1/project-live-insights?numOfDays=${days}&dimension1=Device`,{
      headers:{authorization:`Bearer ${token}`,accept:'application/json'},redirect:'manual',signal:AbortSignal.timeout(8000)
    });
    if(upstream.status>=300&&upstream.status<400)return fail('redirect_blocked');
    if(!upstream.ok)return upstream.status===429?fail('rate_limited',429):fail([401,403].includes(upstream.status)?'auth_error':'upstream_error');
    if(!/^application\/(?:[\w.+-]+\+)?json\s*(?:;|$)/i.test(upstream.headers.get('content-type')||''))return fail('invalid_response');
    let raw;try{raw=await upstream.json();}catch{return fail('invalid_response');}
    const normalized=normalize(raw);
    if(!normalized.data)return fail(normalized.code||'invalid_response');
    const generatedAt=new Date().toISOString();
    state.updatedAt=Date.now();state.lastFailure=undefined;state.snapshots[days]={generatedAt,data:normalized.data};
    await save(env,k,state);
    return json({ok:true,site,numOfDays:days,generatedAt,data:normalized.data,cached:false,stale:false,nextAllowedAt:new Date(state.nextAllowed).toISOString()});
  }catch{return fail('upstream_timeout');}
};
