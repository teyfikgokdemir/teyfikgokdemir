interface Env {
  GSC_CLIENT_ID?: string;
  GSC_CLIENT_SECRET?: string;
  CANSU_GSC_TOKENS?: KVNamespace;
}

type SearchRow = { keys?: string[]; clicks?: number; impressions?: number; ctr?: number; position?: number };
type PropertyConfig = { key: string; name: string; property: string };

const properties: PropertyConfig[] = [
  { key: 'teyfikgokdemir', name: 'teyfikgokdemir', property: 'sc-domain:teyfikgokdemir.com' },
  { key: 'ctseg', name: 'ctseg', property: 'sc-domain:ctseg.com.tr' },
  { key: 'mythborn', name: 'mythborn', property: 'sc-domain:mythborn.co' },
  { key: 'qct-studio', name: 'qct-studio', property: 'sc-domain:qctstudio.com' },
  { key: 'qct-commerce-tr', name: 'qct-commerce-tr', property: 'sc-domain:qctcommerce.com' },
  { key: 'qctone', name: 'qctone', property: 'sc-domain:qctone.com' },
  { key: 'yzb-foods', name: 'YZB Global Foods', property: 'sc-domain:yzbglobalfoods.com' },
];

const json = (data: unknown, status = 200) => new Response(JSON.stringify(data), {
  status,
  headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', 'x-robots-tag': 'noindex, nofollow' },
});

function sameOriginBrowser(request: Request) {
  const url = new URL(request.url);
  if (url.origin!=='https://cansu.teyfikgokdemir.com')return false;
  const secFetchSite = request.headers.get('sec-fetch-site');
  const origin = request.headers.get('origin');
  const referer = request.headers.get('referer');
  if (secFetchSite && !['same-origin', 'none'].includes(secFetchSite)) return false;
  if (origin && origin !== url.origin) return false;
  if (referer) {
    try { if (new URL(referer).origin !== url.origin) return false; } catch { return false; }
  }
  return true;
}

function isoDate(daysAgo: number) {
  const date = new Date();
  date.setUTCHours(0, 0, 0, 0);
  date.setUTCDate(date.getUTCDate() - daysAgo);
  return date.toISOString().slice(0, 10);
}

const TOTAL_MS=12000,CALL_MS=3500,CONCURRENCY=4;
const reason=(e:unknown)=>e instanceof Error&&['timeout','network_error','redirect_blocked','authorization','rate_limited','invalid_response','provider_error','not_configured'].includes(e.message)?e.message:'provider_error';
function statusError(status:number){return status===429?'rate_limited':status===401||status===403?'authorization':status===400?'invalid_response':status>=300&&status<400?'redirect_blocked':'provider_error';}
async function bounded<T>(work:(signal:AbortSignal)=>Promise<T>,deadline:number):Promise<T>{
  const ms=Math.min(CALL_MS,deadline-Date.now());
  if(ms<=0)throw Error('timeout');
  const controller=new AbortController();let timer:ReturnType<typeof setTimeout>|undefined;
  try{return await Promise.race([work(controller.signal),new Promise<T>((_,reject)=>{timer=setTimeout(()=>{controller.abort();reject(Error('timeout'));},ms);})]);}
  finally{if(timer!==undefined)clearTimeout(timer);}
}
async function fetchJson(url:string,init:RequestInit,deadline:number){
  return bounded(async signal=>{
    let res:Response;
    try{res=await fetch(url,{...init,signal,redirect:'manual'});}catch{throw Error('network_error');}
    if(!res.ok||res.type==='opaqueredirect'){
      if(url==='https://oauth2.googleapis.com/token'&&(res.status===400||res.status===401)){
        let code:unknown;try{code=(await res.json())?.error;}catch{/* sanitized fallback */}
        if(code==='invalid_grant')throw Error('authorization');
        if(code==='invalid_client')throw Error('not_configured');
      }
      throw Error(res.type==='opaqueredirect'?'redirect_blocked':statusError(res.status));
    }
    try{return await res.json();}catch{throw Error('invalid_response');}
  },deadline);
}
async function accessToken(env: Env, refreshToken: string,deadline:number) {
  const payload = await fetchJson('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ client_id: env.GSC_CLIENT_ID || '', client_secret: env.GSC_CLIENT_SECRET || '', refresh_token: refreshToken, grant_type: 'refresh_token' }),
  },deadline);
  if (!payload || typeof payload.access_token!=='string'||!payload.access_token) throw Error('invalid_response');
  return payload.access_token;
}

async function queryProperty(property: PropertyConfig, token: string, startDate: string, endDate: string, dimensions: string[],deadline:number) {
  const endpoint = `https://www.googleapis.com/webmasters/v3/sites/${encodeURIComponent(property.property)}/searchAnalytics/query`;
  const payload = await fetchJson(endpoint, {
    method: 'POST',
    headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
    body: JSON.stringify({ startDate, endDate, dimensions, rowLimit: dimensions.length?25000:1, dataState: 'final' }),
  },deadline);
  if(!payload||typeof payload!=='object'||Array.isArray(payload)||(payload.rows!==undefined&&!Array.isArray(payload.rows))||payload.error)throw Error('invalid_response');
  const rows=(payload.rows||[]) as SearchRow[];
  if(rows.some(r=>!r||![r.clicks,r.impressions,r.ctr,r.position].every(v=>typeof v==='number'&&Number.isFinite(v)&&v>=0)||(dimensions.length>0&&typeof r.keys?.[0]!=='string')))throw Error('invalid_response');
  return rows;
}

function summary(rows: SearchRow[]) {
  if(!rows.length)return null;
  if(rows.some(r=>![r.clicks,r.impressions,r.ctr,r.position].every(v=>typeof v==='number'&&Number.isFinite(v)&&v>=0)))throw Error('invalid_response');
  const clicks = rows.reduce((sum, row) => sum + (row.clicks || 0), 0);
  const impressions = rows.reduce((sum, row) => sum + (row.impressions || 0), 0);
  const ctr = impressions ? clicks / impressions : 0;
  const positionWeight = rows.reduce((sum, row) => sum + (row.position || 0) * (row.impressions || 0), 0);
  return { clicks, impressions, ctr, position: impressions ? positionWeight / impressions : 0 };
}


function opportunityRows(rows: SearchRow[]) {
  return rows
    .filter((row) => {
      const impressions = row.impressions || 0;
      const position = row.position || 0;
      return impressions >= 10 && position >= 4 && position <= 20 && Boolean(row.keys?.[0]);
    })
    .map((row) => {
      const impressions = row.impressions || 0;
      const position = row.position || 0;
      const ctr = row.ctr || 0;
      const opportunityScore = impressions * Math.max(1, 21 - position) * Math.max(0.2, 1 - ctr);
      return {
        value: row.keys?.[0] || 'Bilinmeyen sorgu',
        clicks: row.clicks || 0,
        impressions,
        ctr,
        position,
        opportunityScore,
      };
    })
    .sort((a, b) => b.opportunityScore - a.opportunityScore)
    .slice(0, 10);
}

function topRows(rows: SearchRow[], type: 'query' | 'page') {
  const sorted = [...rows].sort((a, b) => {
    const clickDiff = (b.clicks || 0) - (a.clicks || 0);
    if (clickDiff !== 0) return clickDiff;
    const impDiff = (b.impressions || 0) - (a.impressions || 0);
    if (impDiff !== 0) return impDiff;
    const ctrDiff = (b.ctr || 0) - (a.ctr || 0);
    if (ctrDiff !== 0) return ctrDiff;
    const posA = a.position || 999;
    const posB = b.position || 999;
    return posA - posB;
  });
  return sorted.slice(0, 10).map((row) => ({
    value: row.keys?.[0] || (type === 'query' ? 'Bilinmeyen sorgu' : 'Bilinmeyen sayfa'),
    clicks: row.clicks || 0,
    impressions: row.impressions || 0,
    ctr: row.ctr || 0,
    position: row.position || 0,
  }));
}


export const onRequestGet: PagesFunction<Env> = async ({ request, env }) => {
  if (!sameOriginBrowser(request)) return new Response('Forbidden', { status: 403, headers: { 'cache-control': 'no-store', 'x-robots-tag': 'noindex, nofollow' } });
  const query=new URL(request.url).searchParams,site=query.get('site');
  if([...query.keys()].some(k=>k!=='site')||query.getAll('site').length>1||(site&&!properties.some(p=>p.key===site)))return json({ok:false,connected:false,reason:'invalid_site'},400);
  if (!env.GSC_CLIENT_ID || !env.GSC_CLIENT_SECRET || !env.CANSU_GSC_TOKENS) return json({ ok:false,connected:false,reason:'not_configured' },503);
  const deadline=Date.now()+TOTAL_MS;
  try {
    const refreshToken=await bounded(()=>env.CANSU_GSC_TOKENS!.get('gsc_refresh_token'),deadline);
    if(!refreshToken)return json({ok:true,connected:false,reason:'not_authorized'});
    const token=await accessToken(env,refreshToken,deadline);
    const endDate=isoDate(3), periods={sevenDays:{startDate:isoDate(9),endDate},thirtyDays:{startDate:isoDate(32),endDate}};
    const selected=site?properties.filter(p=>p.key===site):properties;
    const results=selected.map(p=>({...p,ok:false,status:'unavailable',periods:{sevenDays:null as ReturnType<typeof summary>,thirtyDays:null as ReturnType<typeof summary>},topQueries:null as ReturnType<typeof topRows>|null,topPages:null as ReturnType<typeof topRows>|null,opportunities:null as ReturnType<typeof opportunityRows>|null,errors:{} as Record<string,string>}));
    const jobs=(['sevenDays','thirtyDays','queries','pages'] as const).flatMap(field=>selected.map((p,index)=>({p,index,field})));
    let cursor=0;
    await Promise.all(Array.from({length:Math.min(CONCURRENCY,jobs.length)},async()=>{
      while(cursor<jobs.length){
        const {p,index,field}=jobs[cursor++],target=results[index];
        try{
          const range=field==='sevenDays'?periods.sevenDays:periods.thirtyDays;
          const rows=await queryProperty(p,token,range.startDate,range.endDate,field==='queries'?['query']:field==='pages'?['page']:[],deadline);
          if(field==='sevenDays'||field==='thirtyDays'){target.periods[field]=summary(rows);if(!target.periods[field])target.errors[field]='no_reported_data';}
          else if(field==='queries'){target.topQueries=topRows(rows,'query');target.opportunities=opportunityRows(rows);}
          else target.topPages=topRows(rows,'page');
        }catch(e){target.errors[field]=reason(e);}
      }
    }));
    for(const result of results){
      const complete=result.periods.sevenDays!==null&&result.periods.thirtyDays!==null&&result.topQueries!==null&&result.topPages!==null;
      result.ok=result.periods.sevenDays!==null||result.periods.thirtyDays!==null||result.topQueries!==null||result.topPages!==null;
      result.status=complete?'reported':result.ok?'partial':'unavailable';
    }
    const generatedAt=new Date().toISOString();
    return json({ok:true,connected:true,generatedAt,dataThrough:endDate,sites:results.map(r=>({...r,generatedAt}))});
  }catch(e){return json({ok:false,connected:false,reason:reason(e)});}
};
