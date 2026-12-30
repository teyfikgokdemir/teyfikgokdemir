interface Env {
  YANDEX_WEBMASTER_TOKEN?: string;
}

const HOST = 'cansu.teyfikgokdemir.com';
const API = 'https://api.webmaster.yandex.net/v4';
const CACHE_TTL = 6 * 60 * 60;
const REPORT_BUDGET_MS = 11500;
const ACCOUNT_BUDGET_MS = 8000;
const CALL_BUDGET_MS = 3300;
const CACHE_BUDGET_MS = 350;
const SITE_BATCH_SIZE = 3;
const sites = [
  { key:'teyfikgokdemir', name:'Teyfik Gökdemir', host:'teyfikgokdemir.com' },
  { key:'ctseg', name:'CTSEG', host:'ctseg.com.tr' },
  { key:'mythborn', name:'Mythborn', host:'mythborn.co' },
  { key:'qct-studio', name:'QCT Studio', host:'qctstudio.com' },
  { key:'qct-commerce-tr', name:'QCT Commerce', host:'qctcommerce.com' },
  { key:'qctone', name:'QCTONE', host:'qctone.com' },
  { key:'yzb-foods', name:'YZB Global Foods', host:'yzbglobalfoods.com' },
];

const json = (body: unknown, status=200) => new Response(JSON.stringify(body), {
  status, headers:{'content-type':'application/json; charset=utf-8', 'cache-control':'no-store', 'x-robots-tag':'noindex, nofollow'},
});

function sameOrigin(request: Request) {
  const url = new URL(request.url);
  if (url.hostname !== HOST || url.protocol !== 'https:') return false;
  const site = request.headers.get('sec-fetch-site');
  const origin = request.headers.get('origin');
  const referer = request.headers.get('referer');
  if (site && !['same-origin','none'].includes(site)) return false;
  if (origin && origin !== url.origin) return false;
  if (referer) { try { if (new URL(referer).origin !== url.origin) return false; } catch { return false; } }
  return true;
}
const day = (daysAgo: number) => new Date(Date.now() + 3 * 3600000 - daysAgo * 86400000).toISOString().slice(0,10);
const validNumber = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value) && value >= 0;
const count = (value: unknown) => validNumber(value) && Number.isSafeInteger(value) ? value : null;
type Period = { from: string; through: string; days: number };
type Indicator = { total: number|null; days: number; through: string|null };
function indicator(rows: unknown, range: Period): Indicator {
  if (!Array.isArray(rows)) return {total:null,days:0,through:null};
  const values = new Map<string,number>();
  for (const row of rows) {
    if (!row || typeof row.date !== 'string' || !/^\d{4}-\d{2}-\d{2}T/.test(row.date) || !Number.isFinite(Date.parse(row.date)) || !validNumber(row.value))
      return {total:null,days:0,through:null};
    const date = row.date.slice(0,10);
    if (date < range.from || date > range.through) continue;
    if (values.has(date)) return {total:null,days:0,through:null};
    values.set(date,row.value);
  }
  return {total:values.size ? [...values.values()].reduce((a,b)=>a+b,0) : null, days:values.size,through: [...values.keys()].sort().at(-1) || null};
}
// The timer covers both fetch and JSON parsing, even if a provider or cache
// implementation does not settle promptly after an abort.
async function bounded<T>(work: () => Promise<T>, ms: number, abort?: () => void): Promise<T> {
  if (ms <= 0) throw new Error('deadline_exceeded');
  let timer: ReturnType<typeof setTimeout>|undefined;
  try {
    return await Promise.race([
      Promise.resolve().then(work),
      new Promise<T>((_,reject)=>{timer=setTimeout(()=>{abort?.();reject(new Error('deadline_exceeded'));},ms);})
    ]);
  } finally { if(timer!==undefined)clearTimeout(timer); }
}
// Inspect only a small, bounded error payload; never export provider messages,
// identities, URLs, token data or arbitrary error codes.
async function providerError(response:Response):Promise<string>{
  const fallback=response.status===401?'unauthorized':response.status===403?'forbidden':'not_available';
  try{
    const reader=response.body?.getReader();
    if(!reader)return fallback;
    const decoder=new TextDecoder();
    let text='', size=0;
    while(true){
      const {done,value}=await reader.read();
      if(done)break;
      size+=value.byteLength;
      if(size>4096){void reader.cancel().catch(()=>{});return fallback;}
      text+=decoder.decode(value,{stream:true});
    }
    text+=decoder.decode();
    const code=JSON.parse(text)?.error_code;
    // Only documented codes on the corresponding HTTP status are accepted.
    if(response.status===401||response.status===403){
      if(code==='INVALID_OAUTH_TOKEN')return 'token_invalid';
      if(response.status===403&&code==='ACCESS_FORBIDDEN')return 'scope_missing';
      if(response.status===403&&code==='INVALID_USER_ID')return 'user_mismatch';
    }
    if(response.status===404){
      if(code==='HOST_NOT_FOUND')return 'host_not_found';
      if(code==='HOST_NOT_VERIFIED')return 'not_verified';
      if(code==='HOST_NOT_LOADED')return 'host_not_loaded';
      if(code==='HOST_NOT_INDEXED')return 'host_not_indexed';
    }
  }catch{/* fail closed without disclosing raw response */}
  return fallback;
}
async function get(path: string, token: string, deadline: number): Promise<Record<string,any>> {
  const ms=Math.min(path==='/user'?ACCOUNT_BUDGET_MS:CALL_BUDGET_MS,deadline-Date.now());
  const controller=new AbortController();
  return bounded(async()=>{
    let response:Response;
    try { response=await fetch(API+path,{method:'GET',headers:{Authorization:'OAuth '+token,Accept:'application/json'},signal:controller.signal,redirect:'manual'}); }
    catch { throw new Error('network_error'); }
    // Older Workers compatibility dates do not support redirect:'error'.
    // Manual mode is supported; reject every redirect before reading any body.
    if ((response.status >= 300 && response.status < 400) || response.type === 'opaqueredirect') throw new Error('redirect_blocked');
    if (!response.ok) {
      if (response.status === 429) throw new Error('rate_limited');
      if ([401,403,404].includes(response.status)) throw new Error(await providerError(response));
      throw new Error('upstream_error');
    }
    let body:any;
    try { body=await response.json(); } catch { throw new Error('invalid_response'); }
    if (!body || typeof body !== 'object' || Array.isArray(body)) throw new Error('invalid_response');
    return body;
  },ms,()=>controller.abort());
}
const failure = (error: unknown) => error instanceof Error && ['rate_limited','authorization','not_available','upstream_error','invalid_response','deadline_exceeded','network_error','redirect_blocked','unauthorized','forbidden','token_invalid','scope_missing','user_mismatch','host_not_found','not_verified','host_not_loaded','host_not_indexed'].includes(error.message) ? error.message : 'network_error';
const normalizeHost = (value: unknown) => {
  try {
    const url = new URL(String(value));
    if (url.protocol !== 'https:' || url.port || url.username || url.password || url.pathname !== '/' || url.search || url.hash) return null;
    return url.hostname;
  } catch { return null; }
};
async function cacheRequest(token: string, mode: string) {
  const digest = await crypto.subtle.digest('SHA-256',new TextEncoder().encode(token));
  const hash = [...new Uint8Array(digest)].map(b=>b.toString(16).padStart(2,'0')).join('');
  return new Request('https://cansu.internal/yandex-webmaster-v6/'+mode+'/'+hash);
}
async function readCache(key: Request) {
  try {
    return await bounded(async()=>{
      const cached=await caches.default.match(key);
      return cached ? await cached.json() : null;
    },CACHE_BUDGET_MS);
  } catch { return null; }
}
async function writeCache(key: Request, data: any, ttl: number) {
  try {
    await bounded(()=>caches.default.put(key,new Response(JSON.stringify(data),{headers:{'content-type':'application/json','cache-control':'public, max-age='+ttl}})),CACHE_BUDGET_MS);
  } catch { /* best effort; cannot delay report */ }
}
function cacheTtl(data: any): number {
  if (data.mode==='connection') return data.connected?120:data.reason==='rate_limited'?900:['authorization','token_invalid','scope_missing','user_mismatch','unauthorized','forbidden'].includes(data.reason)?300:60;
  if (!data.ok) return data.reason==='rate_limited'?900:['authorization','token_invalid','scope_missing','user_mismatch','unauthorized','forbidden'].includes(data.reason)?300:30;
  const errors=data.sites.flatMap((site:any)=>[site.summaryError,site.searchError]);
  if(errors.includes('rate_limited'))return 900;
  // Transient site failures should not lock the owner out for six hours.
  if(errors.some((e:any)=>['network_or_timeout','deadline_exceeded','network_error','upstream_error','invalid_response','authorization','redirect_blocked','unauthorized','forbidden','token_invalid','scope_missing','user_mismatch','host_not_found','not_verified','host_not_loaded','host_not_indexed'].includes(e)))return 120;
  return CACHE_TTL;
}
async function cacheResponse(key: Request, data: any, waitUntil?: (promise:Promise<unknown>)=>void) {
  const ttl=cacheTtl(data);
  const result={...data,cacheUntil:new Date(Date.now()+ttl*1000).toISOString()};
  const job=writeCache(key,result,ttl);
  if(typeof waitUntil==='function') {
    try {waitUntil(job);} catch { await job; }
  } else { await job; }
  return result;
}
export const onRequestGet: PagesFunction<Env> = async (context) => {
  const {request,env}=context;
  // Host and CSRF checks are defense in depth; existing Cansu middleware requires an active session.
  if (!sameOrigin(request)) return json({ok:false,reason:'forbidden'},403);
  const query=new URL(request.url).searchParams;
  const mode=query.get('mode')||'report';
  if(!['report','connection'].includes(mode)||query.getAll('mode').length>1)return json({ok:false,reason:'invalid_mode'},400);
  const token = env.YANDEX_WEBMASTER_TOKEN?.trim();
  if (!token) return json({ok:true,configured:false,source:'Yandex Webmaster',mode,sites:[],reason:'not_configured'});
  const cacheKey = await cacheRequest(token,mode);
  const cached = await readCache(cacheKey);
  if (cached && typeof cached.generatedAt === 'string' && typeof cached.cacheUntil==='string' && Date.now()-Date.parse(cached.generatedAt)>=0 && Date.parse(cached.cacheUntil)>Date.now() && Date.parse(cached.cacheUntil)-Date.parse(cached.generatedAt)<=CACHE_TTL*1000+1000 && Array.isArray(cached.sites))
    return json({...cached,cached:true});
  // Diagnostic is manually requested, one upstream account call only.
  // Never persist/export the user ID or the raw upstream response.
  if(mode==='connection'){
    const started=Date.now();
    const base={mode,configured:true,source:'Yandex Webmaster',sites:[],reason_stage:'user'};
    const elapsedBand=()=>{
      const elapsed=Date.now()-started;
      return elapsed<1000?'under_1s':elapsed<3000?'1_to_3s':elapsed<6000?'3_to_6s':'6_to_8s';
    };
    try{
      const account=await get('/user',token,started+ACCOUNT_BUDGET_MS);
      if(!/^\d+$/.test(String(account.user_id??'')))throw new Error('invalid_response');
      return json(await cacheResponse(cacheKey,{...base,ok:true,connected:true,generatedAt:new Date().toISOString(),elapsed_band:elapsedBand()},context.waitUntil?.bind(context)));
    }catch(error){
      return json(await cacheResponse(cacheKey,{...base,ok:false,connected:false,reason:failure(error),generatedAt:new Date().toISOString(),elapsed_band:elapsedBand()},context.waitUntil?.bind(context)));
    }
  }
  // One total wall-clock budget; seven sites in bounded batches, no retries.
  const deadline=Date.now()+REPORT_BUDGET_MS;
  let stage='user';
  const period={from:day(32),through:day(3),days:30};
  try {
    const user=await get('/user',token,deadline);
    const userId=String(user.user_id ?? '');
    if (!/^\d+$/.test(userId)) throw new Error('invalid_response');
    stage='hosts';
    const hosts=await get('/user/'+userId+'/hosts',token,deadline);
    if (!Array.isArray(hosts.hosts)) throw new Error('invalid_response');
    const params=new URLSearchParams({device_type_indicator:'ALL',date_from:period.from+'T00:00:00+03:00',date_to:period.through+'T23:59:59+03:00'});
    params.append('query_indicator','TOTAL_SHOWS');
    params.append('query_indicator','TOTAL_CLICKS');
    stage='site_reports';
    const loadSite=async (site:typeof sites[number])=>{
      const matches=hosts.hosts.filter((row:any)=>row && normalizeHost(row.ascii_host_url)===site.host);
      const verified=matches.filter((row:any)=>row.verified===true && typeof row.host_id==='string' && row.host_id);
      if (verified.length!==1) return {...site,status:verified.length?'ambiguous_host':matches.length?'not_verified':'not_found',summary:null,search:null};
      // The provider's official example uses literal scheme/port separators.
      // Allow only the exact expected HTTPS identifier for this fixed site.
      const hostId='https:'+site.host+':443';
      if(verified[0].host_id!==hostId)return {...site,status:'invalid_host_id',summary:null,search:null};
      const property='/user/'+userId+'/hosts/'+hostId;
      const [summaryResult,historyResult]=await Promise.allSettled([get(property+'/summary',token,deadline),get(property+'/search-queries/all/history?'+params.toString(),token,deadline)]);
      const raw=summaryResult.status==='fulfilled'?summaryResult.value:null;
      const summary=raw?{indexed:count(raw.searchable_pages_count),excluded:count(raw.excluded_pages_count),sqi:count(raw.sqi)}:null;
      const rawMetrics=historyResult.status==='fulfilled'?historyResult.value.indicators:null;
      const search=rawMetrics?{impressions:indicator(rawMetrics.TOTAL_SHOWS,period),clicks:indicator(rawMetrics.TOTAL_CLICKS,period)}:null;
      const summaryOk=summary!==null && summary.indexed!==null && summary.excluded!==null;
      const historyOk=search!==null && search.impressions.total!==null && search.clicks.total!==null;
      const historyHas=search!==null && (search.impressions.total!==null || search.clicks.total!==null);
      const fullCoverage=historyOk && search!.impressions.days===period.days && search!.clicks.days===period.days;
      return {...site,status:summaryOk && fullCoverage?'reported':summaryOk||historyHas?'partial':'unavailable',summary,search,
        summaryError:summaryOk?null:summaryResult.status==='rejected'?failure(summaryResult.reason):'invalid_response',
        searchError:historyOk?null:historyResult.status==='rejected'?failure(historyResult.reason):'no_reported_data'};
    };
    const reports=[];
    for(let i=0;i<sites.length;i+=SITE_BATCH_SIZE)reports.push(...await Promise.all(sites.slice(i,i+SITE_BATCH_SIZE).map(loadSite)));
    const data={ok:true,configured:true,source:'Yandex Webmaster',generatedAt:new Date().toISOString(),period,sites:reports,cached:false};
    return json(await cacheResponse(cacheKey,data,context.waitUntil?.bind(context)));
  } catch(error) {
    const data={ok:false,configured:true,source:'Yandex Webmaster',generatedAt:new Date().toISOString(),reason:failure(error),reason_stage:stage,sites:[]};
    return json(await cacheResponse(cacheKey,data,context.waitUntil?.bind(context)));
  }
};
