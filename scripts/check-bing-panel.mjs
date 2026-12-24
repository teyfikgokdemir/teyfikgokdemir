import assert from 'node:assert/strict';
import {existsSync,readFileSync} from 'node:fs';
import {chromium} from 'playwright-core';
const exe=[process.env.CANSU_CHROMIUM_PATH,'/usr/bin/chromium','/usr/bin/chromium-browser','/usr/bin/google-chrome','/usr/bin/google-chrome-stable'].find(p=>p&&existsSync(p));
if(!exe)throw Error('Chrome/Chromium executable not found');
const markup=readFileSync(new URL('../src/components/cansu/BingWebmasterPanel.astro',import.meta.url),'utf8').split('<script>')[0];
const script=readFileSync(new URL('../src/scripts/cansu-bing.js',import.meta.url),'utf8');
const origin='https://bing-fixture.invalid';
const browser=await chromium.launch({executablePath:exe,headless:true,args:['--no-sandbox']});
try{
 for(const width of [390,1024,1440,1912]){
  const page=await browser.newPage({viewport:{width,height:950}});
  const calls=[];const errors=[];
  page.on('pageerror',e=>errors.push(e.message));
  await page.route('**/*',async route=>{
   const u=new URL(route.request().url());
   if(u.origin!==origin)return route.abort();
   if(u.pathname==='/api/bing/webmaster'){
    calls.push(u.pathname);
    return route.fulfill({status:200,json:width===390?{ok:true,configured:false,reason:'not_configured',sites:[]}:{ok:true,configured:true,generatedAt:'2026-12-24T09:00:00Z',period:{from:'2026-11-22',through:'2026-12-21'},sites:[{name:'QCTONE',host:'qctone.com',status:'stale',traffic:{clicks:0,impressions:4,days:1,through:'2026-12-18',stale:true},crawl:{indexed:0,crawled:null,errors:0,date:'2026-12-17',stale:true},queries:{date:'2026-12-17',rows:[{label:'<img src=x onerror=alert(1)>',clicks:0,impressions:4}]},pages:null,errors:{GetPageStats:'no_reported_data'}}]}});
   }
   return route.fulfill({status:200,contentType:'text/html',body:'<!doctype html><html><body>'+markup+'</body></html>'});
  });
  await page.goto(origin+'/');
  // Astro imports this as an isolated browser module, not a classic global script.
  await page.addScriptTag({content:script,type:'module'});
  assert.equal(calls.length,0,'no startup polling');
  await Promise.all([page.waitForRequest(req=>req.url()===origin+'/api/bing/webmaster'),page.locator('#bing-refresh').click()]);
  await page.waitForFunction(()=>!document.getElementById('bing-refresh')?.disabled);
  assert.equal(calls.length,1);
  const text=await page.locator('#bing-content').textContent();
  if(width===390){assert.match(text,/yapılandırılmadı/);}
  else {assert.match(text,/QCTONE/);assert.match(text,/ESKİ \/ KISMİ/);assert.match(text,/1\/30 gün/);assert.match(text,/—/);assert.match(text,/<img src=x/);assert.equal(await page.locator('#bing-content img').count(),0);}
  assert.deepEqual(errors,[]);
  await page.close();
 }
 console.log('PASS Bing component fixture at four viewport sizes (source-specific layout mounts in coordinated dashboard PR)');
}finally{await browser.close();}
