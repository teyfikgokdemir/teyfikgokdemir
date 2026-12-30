interface Env {
  META_SOCIAL_ACCOUNTS_JSON?: string;
  META_SOCIAL_INSTAGRAM_ACCOUNTS_JSON?: string;
  META_SOCIAL_APP_SECRET?: string;
}
const HOST='https://cansu.teyfikgokdemir.com';
const VERSION='v27.0';
const SITE_KEYS=['qct-studio','qct-commerce-tr','ctseg','mythborn','teyfikgokdemir','qctone','yzb-foods'];
const DAY=86400000;
type Platform='facebook'|'instagram';
type Credential={id:string; token:string; login:'facebook'|'instagram'};
type Mapping={site:string; facebook?:Credential; instagram?:Credential};
type Reason='not_configured'|'invalid_config'|'timeout'|'network_error'|'redirect_blocked'|'token_invalid'|'permission_denied'|'rate_limited'|'metric_unavailable'|'provider_error'|'invalid_response';
type Metric={value:number|null; reason:Reason|null; period:'snapshot'|'week'|'range'; from:string|null; through:string|null};
const isCount=(v:unknown):v is number=>typeof v==='number'&&Number.isSafeInteger(v)&&v>=0;
const blank=(period:Metric['period'],reason:Reason='not_configured'):Metric=>({value:null,reason,period,from:null,through:null});
const response=(body:unknown,status=200)=>new Response(JSON.stringify(body),{status,headers:{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store','X-Robots-Tag':'noindex, nofollow'}});
const enc=new TextEncoder();
const hex=(value:ArrayBuffer)=>[...new Uint8Array(value)].map(b=>b.toString(16).padStart(2,'0')).join('');
function sameOrigin(request:Request){
  const url=new URL(request.url), origin=request.headers.get('origin'), site=request.headers.get('sec-fetch-site'), ref=request.headers.get('referer');
  if(url.origin!==HOST||!['/api/meta/social','/api/meta/social/'].includes(url.pathname)||request.method!=='GET'||(site&&!['same-origin','none'].includes(site))||(origin&&origin!==HOST))return false;
  if(ref){try{if(new URL(ref).origin!==HOST)return false;}catch{return false;}}
  return true;
}
function readMappings(raw:string|undefined,instagramOnly=false):Mapping[]{
  if(!raw)return [];
  if(raw.length>12000)throw Error('invalid_config');
  const source=JSON.parse(raw);
  if(!Array.isArray(source)||source.length>SITE_KEYS.length)throw Error('invalid_config');
  const seenSites=new Set(),seenAccounts=new Set();
  function cred(row:any, platform:Platform):Credential|undefined{
    if(row===undefined)return;
    if(!row||typeof row!=='object'||Array.isArray(row))throw Error('invalid_config');
    const field=platform==='facebook'?'pageId':'accountId';
    const allowed=platform==='facebook'?[field,'accessToken']:[field,'accessToken','login'];
    if(Object.keys(row).some(k=>!allowed.includes(k)))throw Error('invalid_config');
    const id=row[field], token=row.accessToken, login=platform==='facebook'?'facebook':row.login;
    if(typeof id!=='string'||!/^\d{1,30}$/.test(id)||typeof token!=='string'||!/^[-_A-Za-z0-9.]{20,2048}$/.test(token)||!['facebook','instagram'].includes(login))throw Error('invalid_config');
    const key=platform+':'+id;
    if(seenAccounts.has(key))throw Error('invalid_config');
    seenAccounts.add(key);
    return {id,token,login};
  }
  return source.map((row:any)=>{
    if(!row||typeof row!=='object'||Array.isArray(row)||Object.keys(row).some(k=>!(instagramOnly?['site','instagram']:['site','facebook','instagram']).includes(k))||!SITE_KEYS.includes(row.site)||seenSites.has(row.site))throw Error('invalid_config');
    seenSites.add(row.site);
    const facebook=cred(row.facebook,'facebook'),instagram=cred(row.instagram,'instagram');
    if(!facebook&&!instagram)throw Error('invalid_config');
    if(instagramOnly&&instagram?.login!=='instagram')throw Error('invalid_config');
    return {site:row.site,facebook,instagram};
  });
}
async function bounded<T>(work:()=>Promise<T>,ms:number,onTimeout?:()=>void):Promise<T>{
  if(ms<=0)throw Error('timeout');
  let timer:ReturnType<typeof setTimeout>|undefined;
  try{return await Promise.race([Promise.resolve().then(work),new Promise<T>((_,reject)=>{timer=setTimeout(()=>{onTimeout?.();reject(Error('timeout'));},ms);})]);}
  finally{if(timer!==undefined)clearTimeout(timer);}
}
const safeReason=(error:unknown):Reason=>error instanceof Error&&['timeout','network_error','redirect_blocked','token_invalid','permission_denied','rate_limited','metric_unavailable','provider_error','invalid_response'].includes(error.message)?error.message as Reason:'provider_error';
async function bodyJson(response:Response){
  const reader=response.body?.getReader();
  if(!reader)throw Error('invalid_response');
  let size=0, text='';
  const decoder=new TextDecoder();
  while(true){
    const {done,value}=await reader.read();
    if(done)break;
    size+=value.byteLength;
    if(size>65536){void reader.cancel().catch(()=>{});throw Error('invalid_response');}
    text+=decoder.decode(value,{stream:true});
  }
  text+=decoder.decode();
  try{return JSON.parse(text);}catch{throw Error('invalid_response');}
}
function graphError(code:unknown,status:number):Reason{
  if(status===429||[4,17,32,613,80001,80002].includes(Number(code)))return 'rate_limited';
  if(status===401||[102,190].includes(Number(code)))return 'token_invalid';
  if(status===403||[10,200,299].includes(Number(code)))return 'permission_denied';
  if([100,3001,3006].includes(Number(code)))return 'metric_unavailable';
  return 'provider_error';
}
async function get(cred:Credential,edge:''|'/insights',params:Record<string,string>,deadline:number,appSecret?:string){
  const origin=cred.login==='instagram'?'https://graph.instagram.com':'https://graph.facebook.com';
  const url=new URL(origin+'/'+VERSION+'/'+cred.id+edge);
  for(const [k,v] of Object.entries(params))url.searchParams.set(k,v);
  if(appSecret&&cred.login==='facebook'){
    const key=await crypto.subtle.importKey('raw',enc.encode(appSecret),{name:'HMAC',hash:'SHA-256'},false,['sign']);
    url.searchParams.set('appsecret_proof',hex(await crypto.subtle.sign('HMAC',key,enc.encode(cred.token))));
  }
  const controller=new AbortController();
  return bounded(async()=>{
    let result:Response;
    try{result=await fetch(url,{method:'GET',headers:{Authorization:'Bearer '+cred.token,Accept:'application/json'},redirect:'manual',signal:controller.signal});}
    catch{throw Error('network_error');}
    if((result.status>=300&&result.status<400)||result.type==='opaqueredirect')throw Error('redirect_blocked');
    let data:any;
    try{data=await bodyJson(result);}catch{throw Error(result.ok?'invalid_response':graphError(null,result.status));}
    if(!result.ok||data?.error)throw Error(graphError(data?.error?.code,result.status));
    if(!data||typeof data!=='object'||Array.isArray(data))throw Error('invalid_response');
    return data;
  },Math.min(4000,deadline-Date.now()),()=>controller.abort());
}
const dayIso=(ms:number)=>new Date(ms).toISOString().slice(0,10);
async function readMetric(period:Metric['period'],work:()=>Promise<Metric>):Promise<Metric>{
  try{return await work();}catch(e){return blank(period,safeReason(e));}
}
async function platformReport(platform:Platform,cred:Credential|undefined,deadline:number,appSecret?:string,configError=false){
  const period=platform==='facebook'?'week':'range';
  const reachMetric=platform==='facebook'?'page_total_media_view_unique':'reach';
  const interactionMetric=platform==='facebook'?'page_post_engagements':'total_interactions';
  const labels={followers:'followers_count',reach:reachMetric,interactions:interactionMetric};
  if(!cred){const status=configError?'invalid_config':'not_configured';return {platform,configured:false,status,labels,followers:blank('snapshot',status),reach:blank(period,status),interactions:blank(period,status)};}
  const now=Date.now(), end=Math.floor(now/DAY)*DAY-2*DAY, start=end-7*DAY;
  const followers=readMetric('snapshot',async()=>{
    const data=await get(cred,'',{fields:'id,followers_count'},deadline,appSecret);
    if(data.id!==cred.id)throw Error('invalid_response');
    return {value:isCount(data.followers_count)?data.followers_count:null,reason:isCount(data.followers_count)?null:'metric_unavailable',period:'snapshot',from:null,through:dayIso(now)};
  });
  const metric=(name:string)=>readMetric(period,async()=>{
    const params=platform==='facebook'?{metric:name,period:'week',since:String(Math.floor(start/1000)),until:String(Math.floor(end/1000))}:{metric:name,period:'day',metric_type:'total_value',since:String(Math.floor(start/1000)),until:String(Math.floor(end/1000)-1)};
    const data=await get(cred,'/insights',params,deadline,appSecret);
    if(!Array.isArray(data.data))throw Error('invalid_response');
    const matches=data.data.filter((r:any)=>r?.name===name);
    if(!matches.length)return blank(period,'metric_unavailable');
    if(matches.length!==1)throw Error('invalid_response');
    const row=matches[0];
    if(platform==='instagram'){
      if(row.period!=='day')throw Error('invalid_response');
      return {value:isCount(row.total_value?.value)?row.total_value.value:null,reason:isCount(row.total_value?.value)?null:'metric_unavailable',period:'range',from:dayIso(start),through:dayIso(end-1)};
    }
    if(row.period!=='week'||!Array.isArray(row.values))throw Error('invalid_response');
    // A weekly unique reach bucket is not additive. Return only the latest
    // provider-reported bucket and its exact UTC end timestamp, never sum.
    const valid=row.values.filter((v:any)=>typeof v?.end_time==='string'&&Number.isFinite(Date.parse(v.end_time))&&Date.parse(v.end_time)<=end&&Date.parse(v.end_time)>=start).sort((a:any,b:any)=>Date.parse(b.end_time)-Date.parse(a.end_time));
    if(!valid.length)return blank(period,'metric_unavailable');
    const latest=valid[0], time=Date.parse(latest.end_time);
    if(valid.length>1&&time===Date.parse(valid[1].end_time))throw Error('invalid_response');
    return {value:isCount(latest.value)?latest.value:null,reason:isCount(latest.value)?null:'metric_unavailable',period:'week',from:new Date(time-7*DAY).toISOString(),through:new Date(time).toISOString()};
  });
  const [f,r,i]=await Promise.all([followers,metric(reachMetric),metric(interactionMetric)]);
  const n=[f,r,i].filter(m=>m.value!==null).length;
  return {platform,configured:true,status:n===3?'reported':n?'partial':'unavailable',labels,followers:f,reach:r,interactions:i};
}
export const onRequestGet:PagesFunction<Env>=async context=>{
  const {request,env}=context;
  // Global Cansu middleware requires an active owner session before this route.
  if(!sameOrigin(request))return response({ok:false,reason:'forbidden'},403);
  const q=new URL(request.url).searchParams, site=q.get('site')||'';
  if(!SITE_KEYS.includes(site)||q.getAll('site').length!==1||[...q.keys()].some(k=>k!=='site'))return response({ok:false,reason:'invalid_site'},400);
  let base:Mapping[];
  try{base=readMappings(env.META_SOCIAL_ACCOUNTS_JSON);}catch{return response({ok:false,reason:'invalid_config'});}
  let instagramError=false, instagramOnly:Mapping[]=[];
  try{
    instagramOnly=readMappings(env.META_SOCIAL_INSTAGRAM_ACCOUNTS_JSON,true);
    // Never silently overwrite legacy platform mappings or reuse an account
    // across properties. Invalid additive configuration disables IG only;
    // existing Facebook credentials are neither overwritten nor invalidated.
    const existingSites=new Set(base.filter(m=>m.instagram).map(m=>m.site));
    const existingIds=new Set(base.flatMap(m=>m.instagram?[m.instagram.id]:[]));
    if(instagramOnly.some(m=>existingSites.has(m.site)||existingIds.has(m.instagram!.id)))throw Error('invalid_config');
  }catch{instagramError=true;instagramOnly=[];}
  const original=base.find(m=>m.site===site), added=instagramOnly.find(m=>m.site===site);
  const facebook=original?.facebook,instagram=instagramError?undefined:added?.instagram||original?.instagram;
  const mapping=facebook||instagram?{site,facebook,instagram}:undefined;
  const appSecret=env.META_SOCIAL_APP_SECRET;
  if(appSecret&&(!/^[a-fA-F0-9]{32}$/.test(appSecret)))return response({ok:false,reason:'invalid_config'});
  let key:Request|null=null;
  if(mapping){
    const digest=hex(await crypto.subtle.digest('SHA-256',enc.encode(JSON.stringify([mapping,appSecret||'',instagramError]))));
    key=new Request('https://cansu.internal/meta-social-v2/'+site+'/'+digest);
    try{
      const cached=await bounded(async()=>{const found=await caches.default.match(key!);return found?await found.json():null;},300);
      if(cached&&cached.site===site&&Number.isFinite(Date.parse(cached.generatedAt))&&Date.now()-Date.parse(cached.generatedAt)>=0&&Date.now()-Date.parse(cached.generatedAt)<900000&&Date.parse(cached.cacheUntil)>Date.now())return response({...cached,cached:true});
    }catch{/* cache is optional */}
  }
  const deadline=Date.now()+5000;
  const platforms=await Promise.all([platformReport('facebook',mapping?.facebook,deadline,appSecret),platformReport('instagram',mapping?.instagram,deadline,appSecret,instagramError)]);
  const result={ok:true,site,source:'Meta Graph API',version:VERSION,generatedAt:new Date().toISOString(),cached:false,platforms};
  if(!key)return response(result);
  const ttl=platforms.some(p=>[p.followers,p.reach,p.interactions].some(m=>m.reason==='rate_limited'))?900:platforms.every(p=>p.status==='not_configured'||p.status==='reported')?600:90;
  const data={...result,cacheUntil:new Date(Date.now()+ttl*1000).toISOString()};
  const job=bounded(()=>caches.default.put(key!,new Response(JSON.stringify(data),{headers:{'Content-Type':'application/json','Cache-Control':'public, max-age='+ttl}})),300).catch(()=>{});
  if(typeof context.waitUntil==='function')context.waitUntil(job);else await job;
  return response(data);
};
