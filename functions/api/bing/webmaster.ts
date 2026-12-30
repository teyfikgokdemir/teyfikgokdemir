interface Env {
  BING_WEBMASTER_CLIENT_ID?: string;
  BING_WEBMASTER_CLIENT_SECRET?: string;
  BING_WEBMASTER_REFRESH_TOKEN?: string;
  BING_WEBMASTER_TOKEN_KEY?: string;
  BING_WEBMASTER_ENROLLMENT_ENABLED?: string;
  CANSU_GSC_TOKENS?: KVNamespace;
  CANSU_ANALYTICS_DB?: D1Database;
  encryptedBingRefresh?: boolean;
}
const HOST = 'cansu.teyfikgokdemir.com';
// Microsoft API protocols document ssl.bing.com for JSON GET, separate from OAuth host.
const API = 'https://ssl.bing.com/webmaster/api.svc/json/';
const OAUTH = 'https://www.bing.com/webmasters/oauth/token';
const CACHE_TTL = 6 * 60 * 60;
const TRANSIENT_TTL=60;
const RATE_LIMIT_TTL=15*60;
const OTHER_ERROR_TTL=5*60;
const TOTAL_BUDGET=12000,PREREQUISITE_BUDGET=5000;
const sites = [
  {key:'teyfikgokdemir',name:'Teyfik Gökdemir',host:'teyfikgokdemir.com'},
  {key:'ctseg',name:'CTSEG',host:'ctseg.com.tr'},
  {key:'mythborn',name:'Mythborn',host:'mythborn.co'},
  {key:'qct-studio',name:'QCT Studio',host:'qctstudio.com'},
  {key:'qct-commerce-tr',name:'QCT Commerce',host:'qctcommerce.com'},
  {key:'qctone',name:'QCTONE',host:'qctone.com'},
  {key:'yzb-foods',name:'YZB Global Foods',host:'yzbglobalfoods.com'},
];
const methods = ['GetRankAndTrafficStats','GetCrawlStats','GetQueryStats','GetPageStats'] as const;
const json=(body:unknown,status=200)=>new Response(JSON.stringify(body),{
  status,headers:{'content-type':'application/json; charset=utf-8','cache-control':'no-store','x-robots-tag':'noindex, nofollow'}
});
function sameOrigin(request:Request) {
  const url=new URL(request.url);
  if(url.hostname!==HOST||url.protocol!=='https:') return false;
  const site=request.headers.get('sec-fetch-site'), origin=request.headers.get('origin'), referer=request.headers.get('referer');
  if(site&&!['same-origin','none'].includes(site)) return false;
  if(origin&&origin!==url.origin) return false;
  if(referer) {try{if(new URL(referer).origin!==url.origin)return false;}catch{return false;}}
  return true;
}
const day=(ago:number)=>new Date(Date.now()-ago*86400000).toISOString().slice(0,10);
const valid=(value:unknown):value is number=>typeof value==='number'&&Number.isSafeInteger(value)&&value>=0;
const n=(value:unknown)=>valid(value)?value:null;
type Period={from:string,through:string,days:number};
// Microsoft WCF JSON Date is epoch milliseconds plus original offset. Preserve that calendar date.
function providerDay(raw:unknown):string|null {
  if(typeof raw!=='string')return null;
  const match=/^\/Date\((-?\d+)([+-]\d{4})?\)\/$/.exec(raw);
  if(match){
    const t=Number(match[1]);const offset=match[2];
    if(!Number.isFinite(t))return null;
    let minutes=0;
    if(offset){
      const hh=Number(offset.slice(1,3)),mm=Number(offset.slice(3));
      if(hh>23||mm>59)return null;
      minutes=(offset[0]==='-'?-1:1)*(hh*60+mm);
    }
    const d=new Date(t+minutes*60000);
    return Number.isFinite(d.getTime())?d.toISOString().slice(0,10):null;
  }
  if(/^\d{4}-\d{2}-\d{2}(?:T|$)/.test(raw)&&Number.isFinite(Date.parse(raw))) return raw.slice(0,10);
  return null;
}
function canonicalHost(raw:unknown):string|null {
  if(typeof raw!=='string')return null;
  try{
    const url=new URL(raw);
    return url.protocol==='https:'&&!url.port&&!url.username&&!url.password&&url.pathname==='/'&&!url.search&&!url.hash?url.hostname:null;
  }catch{return null;}
}
function traffic(rows:any[],period:Period) {
  const entries=new Map<string,{clicks:number,impressions:number}>();
  for(const row of rows){
    const date=providerDay(row?.Date);
    if(!date)return null;
    if(date<period.from||date>period.through)continue;
    if(!valid(row.Clicks)||!valid(row.Impressions)||entries.has(date))return null;
    entries.set(date,{clicks:row.Clicks,impressions:row.Impressions});
  }
  if(!entries.size)return null;
  const values=[...entries.values()];
  return {clicks:values.reduce((sum,row)=>sum+row.clicks,0),impressions:values.reduce((sum,row)=>sum+row.impressions,0),days:entries.size,through:[...entries.keys()].sort().at(-1),stale:[...entries.keys()].sort().at(-1)!<period.through};
}
function crawl(rows:any[]) {
  const entries=rows.map(row=>({date:providerDay(row?.Date),row}));
  if(entries.some(item=>!item.date))return null;
  const selected=entries.filter(item=>item.date!<=day(0)).sort((a,b)=>b.date!.localeCompare(a.date!));
  if(!selected.length||selected[0].date===selected[1]?.date)return null;
  const {row,date}=selected[0];
  const result={indexed:n(row.InIndex),crawled:n(row.CrawledPages),errors:n(row.CrawlErrors),date,stale:date!<day(3)};
  return result.indexed!==null||result.crawled!==null||result.errors!==null?result:null;
}
function top(rows:any[],type:'query'|'page',host:string) {
  // Microsoft's weekly updated reports contain top subset rows, not an exhaustive site total.
  const entries=rows.map(row=>({date:providerDay(row?.Date),row}));
  if(entries.some(item=>!item.date))return null;
  const dates=entries.filter(item=>item.date!<=day(0)).map(item=>item.date!).sort();
  const date=dates.at(-1);
  if(!date)return null;
  const result:{label:string,clicks:number,impressions:number}[]=[];
  const labels=new Set<string>();
  for(const {row,date:rowDate} of entries){
    if(rowDate!==date)continue;
    if(typeof row.Query!=='string'||!row.Query.trim()||!valid(row.Clicks)||!valid(row.Impressions))return null;
    let label=row.Query.trim();
    if(type==='page'){
      try {
        const url=new URL(label);
        if(url.hostname!==host||url.protocol!=='https:'||url.username||url.password||url.port)continue;
        if(url.search||url.hash)continue;
        label=url.pathname;
      }catch{continue;}
    }else if(/@|\b\d{7,}\b/.test(label)){continue;} // avoid obvious identifiers in query summaries
    if(labels.has(label))return null;
    labels.add(label);
    result.push({label:label.slice(0,180),clicks:row.Clicks,impressions:row.Impressions});
  }
  if(!result.length)return null;
  return {date,stale:date<day(14),rows:result.sort((a,b)=>b.clicks-a.clicks||b.impressions-a.impressions).slice(0,5)};
}

const failure=(error:unknown)=>error instanceof Error&&['rate_limited','authorization','not_available','upstream_error','invalid_response','redirect_blocked'].includes(error.message)?error.message:'network_or_timeout';
function checkStatus(response:Response) {
  if(response.ok)return;
  if(response.status===429)throw new Error('rate_limited');
  if(response.status>=300&&response.status<400)throw new Error('redirect_blocked');
  if([400,401,403].includes(response.status))throw new Error('authorization');
  if(response.status===404)throw new Error('not_available');
  throw new Error('upstream_error');
}
async function getAccessToken(env:Env,signal:AbortSignal) {
  // Cansu's 2026-07-22 compatibility date predates fetch redirect:'error'.
  // Manual explicitly prevents forwarding confidential data to redirected destinations.
  const response=await fetch(OAUTH,{method:'POST',headers:{'content-type':'application/x-www-form-urlencoded',accept:'application/json'},body:new URLSearchParams({
    client_id:env.BING_WEBMASTER_CLIENT_ID!,client_secret:env.BING_WEBMASTER_CLIENT_SECRET!,refresh_token:env.BING_WEBMASTER_REFRESH_TOKEN!,grant_type:'refresh_token'
  }),signal,redirect:'manual'});
  checkStatus(response);
  let body;try{body=await response.json();}catch{throw new Error('invalid_response');}
  if(!body||typeof body.access_token!=='string'||!body.access_token||String(body.token_type||'').toLowerCase()!=='bearer')throw new Error('invalid_response');
  if(body.scope&& !['read','webmaster.read'].includes(String(body.scope).toLowerCase()))throw new Error('authorization');
  // Microsoft documents access-token-only refresh. Unexpected rotation needs separately reviewed persistence.
  if(env.encryptedBingRefresh&&typeof body.refresh_token==='string'&&body.refresh_token!==env.BING_WEBMASTER_REFRESH_TOKEN)throw new Error('authorization');
  return body.access_token;
}
type ApiMethod='GetUserSites'|typeof methods[number];
async function get(method:ApiMethod,token:string,signal:AbortSignal,siteUrl?:string):Promise<any[]> {
  const endpoint=new URL(API+method);
  if(siteUrl)endpoint.searchParams.set('siteUrl',siteUrl);
  const response=await fetch(endpoint.toString(),{method:'GET',headers:{Authorization:'Bearer '+token,accept:'application/json'},signal,redirect:'manual'});
  checkStatus(response);
  let body;try{body=await response.json();}catch{throw new Error('invalid_response');}
  if(!body||!Array.isArray(body.d))throw new Error('invalid_response');
  return body.d;
}
async function cacheRequest(env:Env) {
  const digest=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(JSON.stringify([env.BING_WEBMASTER_CLIENT_ID,env.BING_WEBMASTER_CLIENT_SECRET,env.BING_WEBMASTER_REFRESH_TOKEN])));
  return new Request('https://cansu.internal/bing-webmaster-v3/'+[...new Uint8Array(digest)].map(b=>b.toString(16).padStart(2,'0')).join(''));
}
async function readCache(key:Request) {try{const response=await caches.default.match(key);return response?await response.json():null;}catch{return null;}}
function reportTtl(data:any) {
  const errors:string[]=[data.reason,...(Array.isArray(data.sites)?data.sites.flatMap((s:any)=>Object.values(s.errors||{})):[])].filter(Boolean);
  if(errors.includes('rate_limited'))return RATE_LIMIT_TTL;
  if(errors.includes('network_or_timeout'))return TRANSIENT_TTL;
  if(errors.some(e=>!['no_reported_data'].includes(e)))return OTHER_ERROR_TTL;
  return CACHE_TTL;
}
async function writeCache(key:Request,data:unknown) {
  try{await caches.default.put(key,new Response(JSON.stringify(data),{headers:{'content-type':'application/json','cache-control':'public, max-age='+reportTtl(data)}}));}catch{/* best effort */}
}
export const onRequestGet:PagesFunction<Env>=async({request,env})=>{
  // Existing authenticated dashboard session middleware is required. Explicit host/origin defense in depth.
  if(!sameOrigin(request))return json({ok:false,reason:'forbidden'},403);
  if(!env.BING_WEBMASTER_REFRESH_TOKEN?.trim()&&env.BING_WEBMASTER_TOKEN_KEY&&env.CANSU_GSC_TOKENS&&env.BING_WEBMASTER_CLIENT_ID&&env.BING_WEBMASTER_CLIENT_SECRET){
    try{const {readEncryptedRefresh}=await import('../../lib/bing-owner-oauth.mjs');const refresh=await readEncryptedRefresh(env);if(refresh)env={...env,BING_WEBMASTER_REFRESH_TOKEN:refresh,encryptedBingRefresh:true};}catch{/* report disconnected */}
  }
  if(!env.BING_WEBMASTER_CLIENT_ID?.trim()||!env.BING_WEBMASTER_CLIENT_SECRET?.trim()||!env.BING_WEBMASTER_REFRESH_TOKEN?.trim()){
    let enrollmentDiagnostic=null;
    if(env.CANSU_ANALYTICS_DB){try{const {readEnrollmentDiagnostic}=await import('../../lib/bing-owner-oauth.mjs');enrollmentDiagnostic=await readEnrollmentDiagnostic(env);}catch{/* diagnostic unavailable */}}
    return json({ok:true,configured:false,source:'Bing Webmaster',sites:[],reason:'not_configured',enrollmentDiagnostic,enrollmentAvailable:env.BING_WEBMASTER_ENROLLMENT_ENABLED==='1'&&Boolean(env.BING_WEBMASTER_CLIENT_ID&&env.BING_WEBMASTER_CLIENT_SECRET&&env.BING_WEBMASTER_TOKEN_KEY&&env.CANSU_GSC_TOKENS&&env.CANSU_ANALYTICS_DB)});
  }
  const cacheKey=await cacheRequest(env);
  const cached=await readCache(cacheKey);
  if(cached&&typeof cached.generatedAt==='string'&&Date.now()-Date.parse(cached.generatedAt)>=0&&Date.now()-Date.parse(cached.generatedAt)<reportTtl(cached)*1000&&Array.isArray(cached.sites))return json({...cached,cached:true});
  const deadline=Date.now()+TOTAL_BUDGET;
  const signal=AbortSignal.timeout(TOTAL_BUDGET);
  const prerequisite=()=>AbortSignal.timeout(Math.max(1,Math.min(PREREQUISITE_BUDGET,deadline-Date.now())));
  let stage='token_refresh';
  const period={from:day(32),through:day(3),days:30};
  try {
    const token=await getAccessToken(env,prerequisite());
    stage='site_registry';
    const properties=await get('GetUserSites',token,prerequisite());
    stage='site_reports';
    // Do not retain or return site verification secrets from GetUserSites.
    const allowed=properties.filter(row=>row&&sites.some(site=>canonicalHost(row.Url)===site.host)).map(row=>({url:row.Url,verified:row.IsVerified===true}));
    const sourceSites=sites.map(site=>{
      const matched=allowed.filter(row=>canonicalHost(row.url)===site.host);
      const verified=matched.filter(row=>row.verified);
      return {site,url:verified.length===1?verified[0].url:null,status:verified.length>1?'ambiguous_host':matched.length?'not_verified':'not_found'};
    });
    // First prioritize traffic across all properties, before secondary reports, with same call cap.
    const work=methods.flatMap(method=>sourceSites.flatMap((entry,i)=>entry.url?[{i,method,url:entry.url!}]:[]));
    const results=sourceSites.map(()=>({} as Record<string,any>));
    // Four GETs in flight at most; shared deadline and no retries.
    let cursor=0;
    let rateLimited=false;
    await Promise.all(Array.from({length:Math.min(4,work.length)},async()=>{
      while(cursor<work.length){
        const item=work[cursor++];
        if(rateLimited||signal.aborted){results[item.i][item.method]={error:rateLimited?'rate_limited':'network_or_timeout'};continue;}
        try {results[item.i][item.method]={rows:await get(item.method,token,signal,item.url)};}
        catch(error){const code=failure(error);if(code==='rate_limited')rateLimited=true;results[item.i][item.method]={error:code};}
      }
    }));
    const reports=sourceSites.map((entry,i)=>{
      if(!entry.url)return {...entry.site,status:entry.status,traffic:null,crawl:null,queries:null,pages:null,errors:{}};
      const response=results[i];
      const t=response.GetRankAndTrafficStats?.rows?traffic(response.GetRankAndTrafficStats.rows,period):null;
      const c=response.GetCrawlStats?.rows?crawl(response.GetCrawlStats.rows):null;
      const queries=response.GetQueryStats?.rows?top(response.GetQueryStats.rows,'query',entry.site.host):null;
      const pages=response.GetPageStats?.rows?top(response.GetPageStats.rows,'page',entry.site.host):null;
      const all=t&&c&&queries&&pages&&t.days===period.days&&c.indexed!==null&&c.crawled!==null&&c.errors!==null;
      const any=t||c||queries||pages;
      const stale=Boolean(t?.stale||c?.stale||queries?.stale||pages?.stale);
      const errs=Object.fromEntries(methods.map((method,index)=>[method,(index===0?t:index===1?c:index===2?queries:pages)?null:response[method]?.error||'no_reported_data']));
      return {...entry.site,status:all&&!stale?'reported':any?stale?'stale':'partial':'unavailable',traffic:t,crawl:c,queries,pages,errors:errs};
    });
    const data={ok:true,configured:true,source:'Bing Webmaster',generatedAt:new Date().toISOString(),period,sites:reports,cached:false,aiVisibility:'portal_only'};
    await writeCache(cacheKey,data);return json(data);
  }catch(error){
    const data={ok:false,configured:true,source:'Bing Webmaster',generatedAt:new Date().toISOString(),reason:failure(error),stage,sites:[]};
    await writeCache(cacheKey,data);return json(data);
  }
};
