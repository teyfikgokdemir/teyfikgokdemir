import test from 'node:test';
import assert from 'node:assert/strict';
import {socialPlatform,summarizeSocialSite} from '../src/scripts/cansu-social-sources.mjs';

test('strict platform allowlist includes actual hosts and tagged source names only',()=>{
 assert.equal(socialPlatform('l.instagram.com'),'instagram');
 assert.equal(socialPlatform('IG / organic_social'),'instagram');
 assert.equal(socialPlatform('m.facebook.com'),'facebook');
 assert.equal(socialPlatform('facebook / cpc'),'facebook');
 assert.equal(socialPlatform('lnkd.in'),'linkedin');
 for(const source of ['facebook.com.evil.tld','notfacebook.com','unknown instagram','google','(direct)','x.com','youtube.com','Doğrudan / bilinmiyor']) assert.equal(socialPlatform(source),null);
});
test('matched counts reflect first-party aggregate; absence is zero only with complete coverage',()=>{
 const model=summarizeSocialSite({sourceOk:true,total:7,sources:[{source:'l.instagram.com',views:2},{source:'ig / social',views:1},{source:'facebook / cpc',views:1},{source:'Google',views:3}]});
 assert.deepEqual(model,{status:'complete',values:{instagram:3,facebook:1,linkedin:0}});
});
test('rank-truncated data is lower bound; missing source is unknown',()=>{
 assert.deepEqual(summarizeSocialSite({sourceOk:true,total:120,sources:[{source:'facebook',views:8}]}),{status:'partial',values:{instagram:null,facebook:8,linkedin:null}});
});
test('a successful empty report means no captured sessions, not a failed report',()=>{
 assert.deepEqual(summarizeSocialSite({sourceOk:true,total:0,sources:[]}),{status:'complete',values:{instagram:0,facebook:0,linkedin:0}});
});
test('failure, malformed metric, duplicate grouping and inconsistent total cannot become zeros',()=>{
 const unavailable={status:'unavailable',values:{instagram:null,facebook:null,linkedin:null}};
 for(const input of [null,{sourceOk:false,total:0,sources:[]},{sourceOk:true,total:2,sources:[{source:'instagram',views:3}]},{sourceOk:true,total:2,sources:[{source:'ig',views:1},{source:'ig',views:1}]},{sourceOk:true,total:2,sources:[{source:'ig',views:-1}]}]) assert.deepEqual(summarizeSocialSite(input),unavailable);
});
