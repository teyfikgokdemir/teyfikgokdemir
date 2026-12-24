import test from 'node:test';
import assert from 'node:assert/strict';
import {sanitizeReport,onRequestGet} from '../functions/api/ga4/breakdown.ts';
const header={dimensionHeaders:[{name:'countryId'},{name:'pagePath'}],metricHeaders:[{name:'screenPageViews'}],metadata:{timeZone:'Europe/Istanbul'}};
const row=(country,path,views)=>({dimensionValues:[{value:country},{value:path}],metricValues:[{value:String(views)}]});
test('only allowlisted public paths and aggregate country cells, drop small counts',()=>{
 const out=sanitizeReport({...header,rowCount:4,rows:[row('TR','/',12),row('US','/secret/email@example.com',8),row('TR','/about/',4),row('NL','/about/',6)]},new Set(['/','/about/']));
 assert.deepEqual(out.rows,[{country:'TR',path:'/',views:12},{country:'NL',path:'/about/',views:6}]);
 assert.equal(out.status,'partial');assert.equal(out.coverage.suppressedRows,1);assert.equal(out.coverage.unlistedRows,1);
 assert.equal(JSON.stringify(out).includes('secret'),false);
});
test('report thresholding, sampling and truncation stay partial and no fake zero row',()=>{
 const out=sanitizeReport({...header,rowCount:3,rows:[row('TR','/',10)],metadata:{subjectToThresholding:true,samplingMetadatas:[{}],dataLossFromOtherRow:true}},new Set(['/']));
 assert.equal(out.status,'partial');assert.equal(out.coverage.thresholded,true);assert.equal(out.coverage.truncated,true);assert.equal(out.coverage.sampled,true);assert.equal(out.coverage.other,true);
 const empty=sanitizeReport({...header,rowCount:0},new Set(['/']));
 assert.deepEqual(empty.rows,[]);assert.equal(empty.status,'reported');
});
test('malformed or contradictory GA4 response rejected',()=>{
 for(const payload of [{...header,rowCount:2,rows:[]},{...header,rowCount:1,rows:[row('TR','/',-1)]},{...header,rowCount:2,rows:[row('TR','/',5),row('TR','/',8)]},{...header,rowCount:0,dimensionHeaders:[]}]) assert.throws(()=>sanitizeReport(payload,new Set(['/'])));
});
test('read-only endpoint validates host and config and requests only selected property aggregate',async()=>{
 const old=global.fetch;
 let calls=[];
 global.fetch=async(url,init)=>{
  calls.push({url,init});
  if(String(url).includes('oauth2.googleapis.com'))return Response.json({access_token:'unit-test-token'});
  return Response.json({...header,rowCount:1,rows:[row('TR','/',9)]});
 };
 try{
  const env={GSC_CLIENT_ID:'mock-client',GSC_CLIENT_SECRET:'mock-secret',CANSU_GSC_TOKENS:{get:async()=> 'mock-refresh-token'}};
  let r=await onRequestGet({request:new Request('https://teyfikgokdemir.com/api/ga4/breakdown?site=ctseg&period=7d'),env});assert.equal(r.status,403);assert.equal(calls.length,0);
  r=await onRequestGet({request:new Request('https://cansu.teyfikgokdemir.com/api/ga4/breakdown?site=unknown&period=7d'),env});assert.equal(r.status,400);assert.equal(calls.length,0);
  r=await onRequestGet({request:new Request('https://cansu.teyfikgokdemir.com/api/ga4/breakdown?site=qctone&period=7d'),env});assert.equal(r.status,503);assert.equal(calls.length,0);
  r=await onRequestGet({request:new Request('https://cansu.teyfikgokdemir.com/api/ga4/breakdown?site=ctseg&period=7d'),env});assert.equal(r.status,200);assert.equal(calls.length,2);
  assert.ok(calls[1].url.endsWith('547090229:runReport'));const body=JSON.parse(calls[1].init.body);
  assert.deepEqual(body.dimensions,[{name:'countryId'},{name:'pagePath'}]);assert.deepEqual(body.metrics,[{name:'screenPageViews'}]);assert.deepEqual(body.dateRanges,[{startDate:'7daysAgo',endDate:'yesterday'}]);assert.equal(body.limit,'100');
  const result=await r.json();assert.deepEqual(result.rows,[{country:'TR',path:'/',views:9}]);assert.equal(JSON.stringify(result).includes('mock-'),false);assert.ok(r.headers.get('cache-control').includes('no-store'));
 }finally{global.fetch=old;}
});
