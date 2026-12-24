interface Env {
  YANDEX_WEBMASTER_TOKEN?: string;
}

const HOST = 'cansu.teyfikgokdemir.com';
const API = 'https://api.webmaster.yandex.net/v4';
const CACHE_TTL = 6 * 60 * 60;
const sites = [
  { key:'teyfikgokdemir', name:'Teyfik Gökdemir', host:'teyfikgokdemir.com' },
  { key:'ctseg', name:'CTSEG', host:'ctseg.com.tr' },
  { key:'mythborn', name:'Mythborn', host:'mythborn.co' },
  { key:'qct-studio', name:'QCT Studio', host:'qctstudio.com' },
  { key:'qct-commerce-tr', name:'QCT Commerce', host:'qctcommerce.com' },
  { key:'qctone', name:'QCTONE', host:'qctone.com' },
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
async function get(path: string, token: string, signal: AbortSignal): Promise<Record<string,any>> {
  const response = await fetch(API+path,{method:'GET',headers:{Authorization:'OAuth '+token,Accept:'application/json'},signal,redirect:'error'});
  if (!response.ok) {
    if (response.status === 429) throw new Error('rate_limited');
    if (response.status === 401 || response.status === 403) throw new Error('authorization');
    if (response.status === 404) throw new Error('not_available');
    throw new Error('upstream_error');
  }
  const body = await response.json();
  if (!body || typeof body !== 'object' || Array.isArray(body)) throw new Error('invalid_response');
  return body;
}
const failure = (error: unknown) => error instanceof Error && ['rate_limited','authorization','not_available','upstream_error','invalid_response'].includes(error.message) ? error.message : 'network_or_timeout';
const normalizeHost = (value: unknown) => {
  try {
    const url = new URL(String(value));
    if (url.protocol !== 'https:' || url.port || url.username || url.password || url.pathname !== '/' || url.search || url.hash) return null;
    return url.hostname;
  } catch { return null; }
};
async function cacheRequest(token: string) {
  const digest = await crypto.subtle.digest('SHA-256',new TextEncoder().encode(token));
  const hash = [...new Uint8Array(digest)].map(b=>b.toString(16).padStart(2,'0')).join('');
  return new Request('https://cansu.internal/yandex-webmaster-v1/'+hash);
}
async function readCache(key: Request) {
  try { const cached = await caches.default.match(key); return cached ? await cached.json() : null; } catch { return null; }
}
async function writeCache(key: Request, data: unknown) {
  try { await caches.default.put(key,new Response(JSON.stringify(data),{headers:{'content-type':'application/json','cache-control':'public, max-age='+CACHE_TTL}})); } catch { /* best effort */ }
}
export const onRequestGet: PagesFunction<Env> = async ({request,env}) => {
  // Host and CSRF checks are defense in depth; existing Cansu middleware requires an active session.
  if (!sameOrigin(request)) return json({ok:false,reason:'forbidden'},403);
  const token = env.YANDEX_WEBMASTER_TOKEN?.trim();
  if (!token) return json({ok:true,configured:false,source:'Yandex Webmaster',sites:[],reason:'not_configured'});
  const cacheKey = await cacheRequest(token);
  const cached = await readCache(cacheKey);
  if (cached && typeof cached.generatedAt === 'string' && Date.now()-Date.parse(cached.generatedAt)>=0 && Date.now()-Date.parse(cached.generatedAt)<CACHE_TTL*1000 && Array.isArray(cached.sites))
    return json({...cached,cached:true});
  // Single shared budget. No retries or new periodic jobs.
  const signal=AbortSignal.timeout(12000);
  const period={from:day(32),through:day(3),days:30};
  try {
    const user=await get('/user',token,signal);
    const userId=String(user.user_id ?? '');
    if (!/^\d+$/.test(userId)) throw new Error('invalid_response');
    const hosts=await get('/user/'+userId+'/hosts',token,signal);
    if (!Array.isArray(hosts.hosts)) throw new Error('invalid_response');
    const params=new URLSearchParams({device_type_indicator:'ALL',date_from:period.from+'T00:00:00+03:00',date_to:period.through+'T23:59:59+03:00'});
    params.append('query_indicator','TOTAL_SHOWS');
    params.append('query_indicator','TOTAL_CLICKS');
    const reports=await Promise.all(sites.map(async site=>{
      const matches=hosts.hosts.filter((row:any)=>row && normalizeHost(row.ascii_host_url)===site.host);
      const verified=matches.filter((row:any)=>row.verified===true && typeof row.host_id==='string' && row.host_id);
      if (verified.length!==1) return {...site,status:verified.length?'ambiguous_host':matches.length?'not_verified':'not_found',summary:null,search:null};
      const property='/user/'+userId+'/hosts/'+encodeURIComponent(verified[0].host_id);
      const [summaryResult,historyResult]=await Promise.allSettled([get(property+'/summary',token,signal),get(property+'/search-queries/all/history?'+params.toString(),token,signal)]);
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
    }));
    const data={ok:true,configured:true,source:'Yandex Webmaster',generatedAt:new Date().toISOString(),period,sites:reports,cached:false};
    // Cache quota and partial statuses for the same period as a successful report. Do not store tokens or raw provider rows.
    await writeCache(cacheKey,data);
    return json(data);
  } catch(error) {
    const data={ok:false,configured:true,source:'Yandex Webmaster',generatedAt:new Date().toISOString(),reason:failure(error),sites:[]};
    // A quota response should not be hammered by repeatedly reopening the dashboard.
    await writeCache(cacheKey,data);
    return json(data);
  }
};
