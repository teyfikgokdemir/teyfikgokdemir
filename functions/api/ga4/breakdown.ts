import { PUBLIC_PATHS, INVENTORY_DATE, YZB_INVENTORY_DATE } from '../../lib/cansu-public-paths.mjs';

interface Env {
  GSC_CLIENT_ID?: string;
  GSC_CLIENT_SECRET?: string;
  GA4_PROPERTY_QCTONE?: string;
  CANSU_GSC_TOKENS?: KVNamespace;
}
const HOST='cansu.teyfikgokdemir.com';
const PROPERTIES:Record<string,string>={
 'qct-commerce-tr':'537161539',ctseg:'547090229','qct-studio':'546070664',
 teyfikgokdemir:'546781081',mythborn:'533726221','yzb-foods':'571808253',
};
const DIMENSIONS=['countryId','pagePath'];
const METRICS=['screenPageViews'];
const ROW_LIMIT=100;
const MIN_VIEWS=5;
const json=(body:unknown,status=200)=>new Response(JSON.stringify(body),{status,headers:{'content-type':'application/json; charset=utf-8','cache-control':'private, no-store','x-content-type-options':'nosniff'}});
const count=(n:unknown)=>typeof n==='number'&&Number.isSafeInteger(n)&&n>=0;
function allowed(request:Request){
 const u=new URL(request.url);
 if(u.hostname!==HOST || u.protocol!=='https:' || u.port || u.username || u.password)return false;
 const origin=request.headers.get('origin');
 const fetchSite=request.headers.get('sec-fetch-site');
 return (!origin || origin==='https://'+HOST) && (!fetchSite || fetchSite==='same-origin' || fetchSite==='none');
}
async function fetchJson(url:string, init:RequestInit){
 const r=await fetch(url,{...init,signal:AbortSignal.timeout(6000)});
 if(!r.ok)throw new Error(r.status===429?'rate_limit':[401,403].includes(r.status)?'authorization':r.status===400?'unsupported_report':'upstream_error');
 const j=await r.json();
 if(!j || typeof j!=='object' || Array.isArray(j))throw new Error('invalid_response');
 return j;
}

// Do not echo unvalidated paths or country labels, errors, provider rows, credentials, or device IDs.
export function sanitizeReport(report:Record<string,any>,allowedPaths:Set<string>){
 if(report.dimensionHeaders?.map((h:any)=>h.name).join(',')!==DIMENSIONS.join(',') ||
    report.metricHeaders?.map((h:any)=>h.name).join(',')!==METRICS.join(',')||
    !count(report.rowCount)|| (report.rows!==undefined&&!Array.isArray(report.rows)))throw new Error('invalid_response');
 const returned=report.rows||[];
 if(returned.length>ROW_LIMIT || returned.length>report.rowCount ||
    (report.rowCount>0 && returned.length===0))throw new Error('invalid_response');
 const rows:{country:string;path:string;views:number}[]=[];
 const seen=new Set<string>();
 let lowCount=0, omitted=0;
 for(const r of returned){
   if(!Array.isArray(r.dimensionValues)||r.dimensionValues.length!==2||!Array.isArray(r.metricValues)||r.metricValues.length!==1)throw new Error('invalid_response');
   const country=r.dimensionValues[0]?.value, path=r.dimensionValues[1]?.value, raw=r.metricValues[0]?.value;
   if(typeof raw!=='string'||!/^(0|[1-9]\d*)$/.test(raw)||!count(Number(raw)))throw new Error('invalid_response');
   if(Number(raw)<MIN_VIEWS){lowCount++;continue;}
   if(typeof country!=='string'||!/^[A-Z]{2}$/.test(country)||typeof path!=='string'||!allowedPaths.has(path)){omitted++;continue;}
   const key=country+'\n'+path;
   if(seen.has(key))throw new Error('invalid_response');
   seen.add(key); rows.push({country,path,views:Number(raw)});
 }
 const meta=report.metadata||{};
 const timezone=typeof meta.timeZone==='string'&&/^[A-Za-z_+\-/0-9]{1,70}$/.test(meta.timeZone)?meta.timeZone:null;
 const thresholded=meta.subjectToThresholding===true;
 const sampled=Array.isArray(meta.samplingMetadatas)&&meta.samplingMetadatas.length>0;
 const other=meta.dataLossFromOtherRow===true;
 const truncated=returned.length<report.rowCount;
 return {rows,timezone,status:thresholded||sampled||other||truncated||lowCount>0||omitted>0?'partial':'reported',coverage:{providerRows:report.rowCount,receivedRows:returned.length,displayedRows:rows.length,suppressedRows:lowCount,unlistedRows:omitted,thresholded,sampled,other,truncated}};
}

export const onRequestGet:PagesFunction<Env>=async({request,env})=>{
 // Existing root Pages middleware requires a valid Cansu dashboard session.
 // Host/origin defense-in-depth; no public route fallback.
 if(!allowed(request))return json({ok:false,status:'forbidden'},403);
 const params=new URL(request.url).searchParams;
 const site=params.get('site')||'';
 const period=params.get('period')||'7d';
 if(!Object.hasOwn(PUBLIC_PATHS,site)||!['7d','30d'].includes(period))return json({ok:false,status:'invalid_request'},400);
 const property=site==='qctone'?env.GA4_PROPERTY_QCTONE:PROPERTIES[site];
 if(typeof property!=='string'||!/^\d{6,15}$/.test(property))return json({ok:false,status:'not_configured'},503);
 const refresh=await env.CANSU_GSC_TOKENS?.get('ga4_refresh_token').catch(()=>null);
 if(!refresh||!env.GSC_CLIENT_ID||!env.GSC_CLIENT_SECRET)return json({ok:false,status:'not_configured'},503);
 try{
   const token=await fetchJson('https://oauth2.googleapis.com/token',{method:'POST',body:new URLSearchParams({client_id:env.GSC_CLIENT_ID,client_secret:env.GSC_CLIENT_SECRET,refresh_token:refresh,grant_type:'refresh_token'})});
   if(typeof token.access_token!=='string'||!token.access_token)throw new Error('authorization');
   const report=await fetchJson('https://analyticsdata.googleapis.com/v1beta/properties/'+property+':runReport',{
     method:'POST',headers:{authorization:'Bearer '+token.access_token,'content-type':'application/json'},
     body:JSON.stringify({dateRanges:[{startDate:period==='30d'?'30daysAgo':'7daysAgo',endDate:'yesterday'}],dimensions:DIMENSIONS.map(name=>({name})),metrics:METRICS.map(name=>({name})),orderBys:[{metric:{metricName:'screenPageViews'},desc:true}],limit:String(ROW_LIMIT),keepEmptyRows:false}),
   });
   const sanitized=sanitizeReport(report,PUBLIC_PATHS[site]);
   return json({ok:true,source:'GA4',site,period,generatedAt:new Date().toISOString(),inventoryDate:site==='yzb-foods'?YZB_INVENTORY_DATE:INVENTORY_DATE,minViews:MIN_VIEWS,rowLimit:ROW_LIMIT,...sanitized});
 }catch(error){
   const code=error instanceof Error&&['rate_limit','authorization','unsupported_report','invalid_response','upstream_error'].includes(error.message)?error.message:'timeout_or_network';
   return json({ok:false,status:code},code==='rate_limit'?429:502);
 }
};
