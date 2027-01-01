import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { readFile, mkdir } from 'node:fs/promises';
import { resolve, extname } from 'node:path';
import { chromium } from 'playwright-core';

const executablePath = [process.env.CANSU_CHROMIUM_PATH, '/usr/bin/chromium','/usr/bin/chromium-browser','/usr/bin/google-chrome','/usr/bin/google-chrome-stable'].find(path => path && existsSync(path));
if (!executablePath) throw new Error('Chrome/Chromium executable not found');
const base = 'https://cansu-fixture.invalid';
const previewDir = process.env.CANSU_PREVIEW_DIR;
if (previewDir) await mkdir(previewDir,{recursive:true});
const keys = ['qct-commerce-tr','ctseg','qct-studio','teyfikgokdemir','mythborn','qctone','yzb-foods'];
const time = '2026-12-18T10:00:00Z';
const metric = {visits:4,visitors:3,pageviews:6,totaltime:12,bounces:1};
const oneDayMetric={...metric,visits:19,visitors:17,pageviews:29};
const periods = {oneDay:oneDayMetric,sevenDays:metric,thirtyDays:metric};
const consent = {accept:0,reject:0,dismiss:0,ignored:0,banner_shown:0,acceptRate:null};
const run = {conclusion:'success',status:'completed'};
const browser = await chromium.launch({executablePath,headless:true,args:['--no-sandbox']});
try {
  for (const width of [320,360,375,390,430,768,1024,1440,1912]) {
    const page = await browser.newPage({viewport:{width,height:950}});
    const errors = [];
    const calls = [];
    let reportEndAt=Date.parse(time);
    const rollingWindow=()=>({from:new Date(reportEndAt-86400000).toISOString(),to:new Date(reportEndAt).toISOString()});
    page.on('pageerror', error => errors.push(error.message));
    await page.addInitScript(() => {
      window.cansuIntervals = [];
      const realNow=Date.now.bind(Date); let offset=0; Date.now=()=>realNow()+offset;
      window.advanceCansuClock=ms=>{offset+=ms;};
      const original = window.setInterval.bind(window);
      window.setInterval = (fn, ms, ...args) => {
        window.cansuIntervals.push(ms);
        return original(fn, ms, ...args);
      };
    });
    await page.route('**/*', async route => {
      const url = new URL(route.request().url());
      if (url.origin !== base) return route.abort();
      const key = url.searchParams.get('site');
      const answer = (data,status=200) => route.fulfill({status,json:data});
      if (url.pathname.startsWith('/api/')) {
        calls.push(url.pathname+url.search);
        if (url.pathname === '/api/clarity') return key === 'ctseg'
          ? answer({ok:true,generatedAt:new Date().toISOString(),data:[{metricName:'Traffic',information:[{totalSessionCount:3,distinctUserCount:2}]}]})
          : answer({ok:false,code:'rate_limited'},429);
        if (url.pathname === '/api/ga4' && key==='yzb-foods') return answer({ok:true,configured:true,sites:[{key,name:'YZB Global Foods',connected:false,reason:'GA4 mülkü henüz trafik raporu üretmedi'}]});
        if (url.pathname === '/api/ga4') { await new Promise(resolve=>setTimeout(resolve,20)); return answer({ok:true,configured:true,sites:[{key,name:key,connected:true,stale:key==='mythborn',periods}]}); }
        if (url.pathname === '/api/gsc/seo') return key?answer({connected:false,reason:'timeout'}):answer({connected:true,dataThrough:'2026-12-15',generatedAt:time,sites:keys.map(key=>({key,name:key,property:key,ok:true,status:key==='qctone'?'partial':'reported',periods:{sevenDays:{clicks:1},thirtyDays:{clicks:2}},topQueries:key==='qctone'?null:[],topPages:[],opportunities:[],errors:key==='qctone'?{queries:'timeout'}:{}}))});
        if (url.pathname === '/api/yandex/webmaster' && url.searchParams.get('mode')==='connection') return answer(width===390?{ok:false,configured:true,connected:false,reason:'deadline_exceeded',elapsed_band:'6_to_8s'}:{ok:true,configured:true,connected:true,elapsed_band:'under_1s'});
        if (url.pathname === '/api/yandex/webmaster') return answer(width===390?{ok:true,configured:false,reason:'not_configured',sites:[]}:{ok:true,configured:true,generatedAt:time,period:{from:'2026-11-14',through:'2026-12-13'},sites:[{key:'qctone',name:'QCTONE',host:'qctone.com',status:'partial',summary:{indexed:0,excluded:2,sqi:null},search:{clicks:{total:0,days:1,through:'2026-12-12'},impressions:{total:null,days:0,through:null}}},{key:'ctseg',name:'CTSEG',host:'ctseg.com.tr',status:'unavailable',summary:null,search:null,summaryError:'scope_missing',searchError:'scope_missing'}]});
        if (url.pathname === '/api/meta/social') {
          const missing={value:null,reason:'metric_unavailable',period:'range',from:null,through:null};
          const value={value:0,reason:null,period:'snapshot',from:null,through:'2026-12-23'};
          return answer({ok:true,site:key,generatedAt:time,platforms:key==='qct-studio'?[{platform:'facebook',configured:true,status:'partial',followers:value,reach:missing,interactions:missing},{platform:'instagram',configured:false,status:'invalid_config'}]:[{platform:'facebook',configured:false,status:'not_configured'},{platform:'instagram',configured:false,status:'not_configured'}]});
        }
        if (url.pathname === '/api/bing/webmaster') return answer({ok:true,configured:false,reason:'not_configured',sites:[]});
        if (url.pathname === '/api/ga4/breakdown') return answer({ok:true,site:key,period:url.searchParams.get('period'),status:'reported',rows:[{country:'TR',path:'/',views:8},{country:'US',path:'/products/',views:5}],coverage:{providerRows:2,suppressedRows:0,unlistedRows:0,truncated:false,thresholded:false,sampled:false,other:false},rowLimit:100,timezone:'Europe/Istanbul',inventoryDate:'2026-12-24'});
        if (url.pathname === '/api/umami') {reportEndAt+=60000;return answer({ok:true,configured:true,connectedCount:5,sites:keys.map(key=>({key,name:key,connected:key!=='qctone'&&key!=='yzb-foods',periods,rolling24hWindow:rollingWindow()}))});}
        if (url.pathname === '/api/overview') return answer({generatedAt:time,sites:keys.map(key=>({key,name:key,health:{ok:true,status:200,ssl:{valid:true}},github:key==='mythborn'?{ok:false}:{ok:true,latest:{conclusion:'failure'},latestCommit:{sha:'abc',url:'https://github.com/',message:'fixture'},workflow:{ci:run,production:run}},cloudflare:{available:true,last24h:{requests:10},rolling24h:key==='mythborn'?{available:false,window:rollingWindow()}:{available:true,requests:23,bytes:1000,window:rollingWindow()},countries:[{country:'US',requests:59140,bytes:837700000},{country:'GB',requests:75,bytes:1200000},{country:'AE',requests:12,bytes:70000}]}}))});
        if (url.pathname === '/api/conversions') {
          const events = {total:8,byType:{whatsapp_click:2,rfq_submit:3,purchase:3}};
          return answer({ok:true,periods:{oneDay:events,sevenDays:events,thirtyDays:events}});
        }
        if (url.pathname === '/api/sources') {
          const version = url.searchParams.get('version');
          if(key==='yzb-foods')return answer({ok:true,configured:false,sites:[{key,name:'YZB Global Foods',configured:false}]});
          if (version === 'summary') return answer({ok:true,generatedAt:time,retentionDays:450,totals:{humanViews:8,botViews:2,totalViews:10,allTimeHuman:8,allTimeBot:2,consent},sites:keys.map(key=>key==='yzb-foods'?({key,name:'YZB Global Foods',configured:false}):({key,name:key,humanViews:1,botViews:1,totalViews:2,todayHuman:1,allTimeHuman:1,consent})),dailySeries:[1,2,0,1,3,0,1].map((humanViews,i)=>({day:'2026-12-'+(12+i),humanViews,botViews:[0,0,1,0,0,1,0][i],accept:0,reject:0})),topCountries:[{country:'TR',humanViews:5,botViews:1},{country:'US',humanViews:3,botViews:1}],topPaths:[{path:'/',humanViews:6,botViews:1},{path:'/example/',humanViews:2,botViews:1}],legacyQctoneViews:4});
          if (key === 'qctone') return answer({ok:false},503);
          return version === 'v2' ? answer({ok:true,totalSessions:16,sources:[{source:'Direct',views:2},{source:'instagram.com',views:3}]}) : answer({ok:true,pageviews:7,botPageviews:2});
        }
        return answer({ok:false},404);
      }
      const path = url.pathname === '/cansu/' ? 'cansu/index.html' : url.pathname.replace(/^\//,'');
      const type = {'.html':'text/html','.js':'text/javascript','.css':'text/css'}[extname(path)] || 'application/octet-stream';
      try { return route.fulfill({status:200,contentType:type,body:await readFile(resolve('dist',path))}); }
      catch { return route.fulfill({status:404}); }
    });
    await page.goto(base+'/cansu/'+(width===360?'#site-yzb-foods':''),{waitUntil:'domcontentloaded'});
    if(width===360){
      await page.waitForFunction(()=>document.getElementById('site-workspace-name')?.textContent==='YZB Global Foods');
      assert.match(await page.locator('#site-workspace-grid [data-site-source="umami"]').textContent(),/Henüz rapor istenmedi/);
      await page.evaluate(()=>location.hash='overview');
      await page.waitForFunction(()=>document.getElementById('module-heading')?.textContent==='Trafik ve operasyon');
    }
    await page.waitForTimeout(50);
    assert.deepEqual(calls,[],'no report requests upon opening');
    await page.evaluate(()=>{window.advanceCansuClock(1800001);document.dispatchEvent(new Event('visibilitychange'));});
    await page.waitForTimeout(50);
    assert.deepEqual(calls,[],'idle/return to tab does not start reports');
    assert.deepEqual(await page.evaluate(()=>window.cansuIntervals),[],'no global timer');
    await page.locator('#header-refresh').click();
    await page.evaluate(()=>location.hash='site-yzb-foods');
    await page.waitForFunction(()=>document.getElementById('site-workspace-name')?.textContent==='YZB Global Foods');
    await page.waitForFunction(()=>!document.getElementById('header-refresh')?.disabled);
    assert.match(await page.locator('#site-workspace-grid [data-site-source="ga4"]').textContent(),/GA4 mülkü henüz trafik raporu üretmedi/);
    assert.match(await page.locator('#site-workspace-grid [data-site-source="overview"]').textContent(),/henüz bağlı değil/);
    await page.evaluate(()=>location.hash='overview');
    await page.waitForFunction(()=>document.getElementById('module-heading')?.textContent==='Trafik ve operasyon');
    for(const [pathname,count] of [['/api/overview',1],['/api/ga4',7],['/api/clarity',7],['/api/bing/webmaster',1],['/api/yandex/webmaster',1],['/api/meta/social',1],['/api/ga4/breakdown',1],['/api/sources',15]]) assert.equal(calls.filter(c=>c.split('?')[0]===pathname).length,count,'first global refresh '+pathname);
    await page.waitForFunction(()=>document.getElementById('pipe-google-val')?.textContent.includes('GA4 5/7') && document.getElementById('pipe-clarity-val')?.textContent.includes('1/7') && document.getElementById('conversion-overview')?.textContent==='2');
    assert.match(await page.title(), /Cansu Operations Center/);
    assert.equal(await page.locator('.executive-glass-hero').isVisible(), true, 'approved hero visible in overview');
    assert.equal(await page.evaluate(()=>getComputedStyle(document.documentElement).colorScheme), 'dark', 'executive glass dark theme');
    assert.equal(await page.locator('#lossless-chart .daily-stack').count(),7,'one stack per actual D1 day');
    assert.match(await page.locator('#lossless-chart .daily-stack').nth(2).locator('title').textContent(),/Bot işaretsiz: 0 · Bot: 1/);
    assert.equal(await page.locator('#lossless-chart .daily-stack').nth(2).locator('.chart-human').getAttribute('height'),'0');

    await page.waitForFunction(()=>!document.getElementById('header-refresh')?.disabled);
    const reportCount=calls.filter(c=>c.startsWith('/api/sources?')&&c.includes('version=summary')).length;
    assert.equal(reportCount,1,'one explicit report load');
    await page.evaluate(()=>document.dispatchEvent(new Event('visibilitychange')));
    await page.waitForTimeout(40);
    assert.equal(calls.filter(c=>c.startsWith('/api/sources?')&&c.includes('version=summary')).length,reportCount,'visibility never refreshes reports');
    assert.deepEqual(await page.evaluate(()=>window.cansuIntervals),[],'no global timer');
    assert.match(await page.locator('#data-source-note').textContent(),/Otomatik yenileme kapalı/);
    if (previewDir && [390,430,1440].includes(width)) {
      await page.evaluate(()=>{
        const banner=document.createElement('div');
        banner.textContent='TASARIM ÖN İZLEMESİ · TÜM SAYILAR ÖRNEK VERİDİR · CANLI DEĞİL';
        banner.setAttribute('style','font-size:11px;font-weight:750;letter-spacing:.08em;background:#e7d4b1;color:#4b3924;border:1px solid #c9b38f;border-radius:7px;padding:8px 10px;margin:0 0 20px;');
        document.querySelector('.workspace-main').prepend(banner);
      });
      await page.screenshot({path:resolve(previewDir,'overview-'+width+'.png'),animations:'disabled'});
      if ([390,430].includes(width)) {
        await page.evaluate(()=>{
          const b=document.createElement('div');b.id='chart-fixture-mark';b.textContent='ÖN İZLEME · ÖRNEK VERİ · CANLI DEĞİL';
          b.setAttribute('style','position:fixed;bottom:8px;right:8px;z-index:9999;background:#e7d4b1;color:#4b3924;padding:7px 10px;border:1px solid #c9b38f;border-radius:6px;font-weight:750;font-size:11px;');
          document.body.append(b);
          document.querySelector('.dimension-shortcuts').scrollIntoView({block:'start'});
        });
        await page.screenshot({path:resolve(previewDir,'mobile-chart-'+width+'.png'),animations:'disabled'});
        await page.evaluate(()=>{document.getElementById('chart-fixture-mark').remove();window.scrollTo(0,0)});
      }
    }
    assert.equal(await page.locator('.sidebar-brand__name').textContent(),'Cansu');
    assert.equal(await page.locator('[data-tab="overview"]').getAttribute('aria-current'),'page');
    assert.equal(await page.locator('#pipe-google-action').textContent(),'KISMİ / HATA');
    assert.equal(await page.locator('#pipe-clarity-badge').textContent(),'KISMİ');
    assert.equal(await page.locator('#pipe-umami-badge').textContent(),'KISMİ');
    assert.equal(calls.filter(call=>call.startsWith('/api/clarity')).length,7,'one shared export per site');
    assert.match(await page.locator('#conversion-overview-detail').textContent(),/3 form\/RFQ girişimi · satış doğrulanmadı/);
    assert.match(await page.locator('#d1-coverage-note').textContent(),/4 sınıflandırılmamış/);
    assert.match(await page.locator('#lossless-site-rows tr').filter({hasText:'YZB Global Foods'}).textContent(),/Ölçüm henüz bağlı değil · —/);
    assert.match(await page.locator('#attention-grid').textContent(),/GITHUB VERİSİ YOK/);
    assert.match(await page.locator('tr[data-site="teyfikgokdemir"] td').nth(3).textContent(),/SAĞLIKLI/);
    const navigate = async tab => {
      if(width<=900)return page.locator('#mobile-view-select').selectOption(tab);
      if(tab!=='overview'&&!tab.startsWith('site-'))await page.locator('.source-nav-details').evaluate(e=>e.open=true);
      return page.locator('[data-tab="'+tab+'"]').click();
    };
    const beforeSiteNavigation=calls.length;
    for(const key of keys){
      await navigate('site-'+key);
      assert.equal(await page.locator('#site-workspace').isVisible(),true);
      assert.equal(await page.locator('#site-workspace-grid .site-report-card').count(),11);
      assert.equal(await page.locator('[data-tab="site-'+key+'"]').getAttribute('aria-current'),'page');
      assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),'site view has no horizontal overflow');
      if(key==='yzb-foods'){
        assert.match(await page.locator('#site-workspace-grid [data-site-source="overview"]').textContent(),/henüz bağlı değil/);
        assert.match(await page.locator('#site-workspace-grid [data-site-source="umami"]').textContent(),/VERİ YOK/);
      }
      if(key==='ctseg'){
        const scoped=source=>page.locator('#site-workspace-grid [data-site-source="'+source+'"]');
        assert.equal(await page.locator('#site-workspace-period').inputValue(),'rolling24h');
        assert.match(await scoped('overview').textContent(),/Kesin son 24 saat raporu yok/);
        assert.match(await scoped('ga4').textContent(),/Kesin son 24 saat raporu yok/);
        assert.match(await scoped('clarity').textContent(),/24S ARALIĞI YOK/);
        assert.match(await scoped('umami').textContent(),/Oturum · 24s19/);
        assert.match(await scoped('cloudflare').textContent(),/HTTP istek · 24s23/);
        assert.match(await scoped('umami').textContent(),/Aralık:/);
        const beforePeriodChange=calls.length;
        await page.locator('#site-workspace-period').selectOption('source');
        assert.match(await scoped('overview').textContent(),/7 gün UTC/);
        assert.match(await scoped('clarity').textContent(),/RAPORLU/);
        assert.match(await scoped('umami').textContent(),/Oturum · 7g4/);
        assert.match(await scoped('cloudflare').textContent(),/HTTP istek · 24 tam saat10/);
        await page.locator('#site-workspace-period').selectOption('rolling24h');
        assert.equal(calls.length,beforePeriodChange,'period selection does not fetch providers');
        if(previewDir&&[360,390,1440].includes(width)){
          if(width===360)await page.evaluate(()=>{const n=document.createElement('div');n.id='site-fixture-label';n.textContent='ÖRNEK VERİ · CANLI DEĞİL';n.style.cssText='padding:8px;background:#e7d4b1;color:#4b3924;font-size:11px;font-weight:750';document.querySelector('.workspace-main').prepend(n);});
          await page.screenshot({path:resolve(previewDir,'site-ctseg-'+width+'.png'),animations:'disabled'});
          if(width===360)await page.evaluate(()=>document.getElementById('site-fixture-label')?.remove());
        }
      }
    }
    assert.equal(calls.length,beforeSiteNavigation,'site navigation never fetches providers');
    await page.goBack(); await page.waitForFunction(()=>location.hash==='#site-qctone'||location.hash==='#site-mythborn'||location.hash==='#site-teyfikgokdemir');
    await page.goForward(); await page.waitForFunction(()=>location.hash==='#site-yzb-foods');
    assert.equal(await page.locator('#site-workspace-name').textContent(),'YZB Global Foods');
    await page.evaluate(()=>location.hash='site-ctseg');await page.waitForFunction(()=>document.getElementById('site-workspace-name')?.textContent==='CTSEG');
    assert.equal(calls.length,beforeSiteNavigation,'hash and history navigation are presentation-only');
    await navigate('overview');
    if (width <= 900) {
      assert.ok(await page.locator('#mobile-view-select').isVisible());
      assert.ok((await page.locator('#mobile-view-select').boundingBox()).height >= 44);
    }
    await navigate('traffic');
    const qctone = page.locator('#first-party-source-grid .source-panel').filter({hasText:'QCT One'});
    assert.match(await qctone.textContent(),/— anonim görüntüleme/);
    assert.match(await qctone.textContent(),/VERİ EKSİK/);
    assert.match(await page.locator('#first-party-source-grid .source-panel').filter({hasText:'CTSEG'}).textContent(),/16 onaylı oturum/);
    assert.match(await page.locator('#conversion-types').textContent(),/Satın alma bildirimi \(doğrulanmamış\)/);
    for (const tab of ['umami','ga4','clarity','cloudflare','seo','bing','yandex','social','traffic','health','overview']) {
      await navigate(tab);
      assert.equal(await page.locator('[data-tab="'+tab+'"]').getAttribute('aria-current'),'page');
      const provider = ['umami','ga4','clarity'].includes(tab);
      assert.ok(await page.locator('[data-dashboard-panel="'+(provider?'services':tab)+'"].is-active-panel').count());
      if (provider) {
        assert.equal(await page.locator('#portfolio-source').inputValue(),tab);
        assert.equal(await page.locator('[data-provider-panel="umami"]').isVisible(),tab==='umami');
        assert.equal(await page.locator('[data-provider-panel="clarity"]').isVisible(),tab==='clarity');
      }
      if(tab==='seo'){
        assert.match(await page.locator('#seo-content').textContent(),/KISMİ/);
        assert.match(await page.locator('#seo-content').textContent(),/Google bu tabloda sonuç bildirmedi/);
        assert.match(await page.locator('#seo-content').textContent(),/Rapor alınamadı veya eksik/);
        await page.locator('[data-gsc-site="qctone"]').click();
        await page.waitForFunction(()=>document.getElementById('seo-content')?.textContent.includes('ESKİ VERİ'));
        assert.equal(calls.filter(call=>call==='/api/gsc/seo?site=qctone').length,1);
      }
      if (tab === 'bing') {
        assert.equal(calls.filter(c=>c==='/api/bing/webmaster').length,1,'only global manual Bing refresh');
        await page.locator('#bing-refresh').click();
        await page.waitForFunction(()=>!document.getElementById('bing-refresh')?.disabled);
        assert.equal(calls.filter(call=>call==='/api/bing/webmaster').length,2);
        assert.match(await page.locator('#bing-content').textContent(),/yapılandırılmadı/);
      }
      if (tab === 'yandex') {
        assert.equal(calls.filter(c=>c==='/api/yandex/webmaster').length,1,'only global manual Yandex refresh');
        await page.locator('#yandex-connect-check').click();
        await page.waitForFunction(()=>!document.getElementById('yandex-connect-check')?.disabled);
        assert.equal(calls.filter(call=>call==='/api/yandex/webmaster?mode=connection').length,1);
        assert.match(await page.locator('#yandex-connect-state').textContent(),width===390?/yanıt süresi sınırı aşıldı/:/hesabına erişim doğrulandı/);
        assert.equal(calls.filter(call=>call==='/api/yandex/webmaster').length,1,'connection check does not fetch report');
        await page.locator('#yandex-refresh').click();
        await page.waitForFunction(()=>!document.getElementById('yandex-refresh')?.disabled);
        assert.equal(calls.filter(call=>call==='/api/yandex/webmaster').length,2);
        assert.match(await page.locator('#yandex-content').textContent(),width===390?/yapılandırılmadı/:/QCTONE.*KISMİ.*1\/30 gün/);
        if(width!==390){
          const text=await page.locator('#yandex-content').textContent();
          assert.equal((text.match(/Yandex API uygulama yetkisini yetersiz bildirdi/g)||[]).length,1,'deduplicated precise provider reason');
        }
      }
      if (tab === 'ga4') {
        assert.equal(calls.filter(c=>c.startsWith('/api/ga4/breakdown')).length,1,'only global manual geo refresh');
        await page.locator('[data-geo-load]').click();
        await page.waitForFunction(()=>!document.querySelector('[data-geo-load]')?.disabled);
        assert.equal(calls.filter(call=>call.startsWith('/api/ga4/breakdown')).length,2);
        assert.match(await page.locator('[data-geo-state]').textContent(),/GA4 raporu alındı/);
        await page.locator('[data-geo-country]').selectOption('TR');
        assert.equal(await page.locator('[data-geo-rows] tr').count(),1);
        if (width<=430) {
          const [country,path] = await Promise.all([page.locator('[data-geo-country]').boundingBox(),page.locator('[data-geo-path]').boundingBox()]);
          assert.ok(country.x+country.width+4<=path.x,'GA4 geo filter controls must not overlap: '+width);
          assert.ok(country.height>=44 && path.height>=44,'GA4 geo tap targets '+JSON.stringify({width,country,path}));
        }
      }
      if (tab === 'social') {
        assert.match(await page.locator('[data-social-state]').textContent(),/D1 kaynak raporu/);
        assert.match(await page.locator('[data-cansu-social-panel]').textContent(),/Hesap bağlantısı yok/);
        assert.match(await page.locator('[data-social-rows] tr').first().textContent(),/≥.*3/);
        assert.equal(calls.filter(c=>c.startsWith('/api/meta/social')).length,1,'only global manual Meta refresh');
        await page.locator('#meta-social-refresh').click();
        await page.waitForFunction(()=>!document.getElementById('meta-social-refresh')?.disabled);
        assert.equal(calls.filter(call=>call==='/api/meta/social?site=qct-studio').length,2);
        assert.match(await page.locator('#meta-social-platforms').textContent(),/Facebook.*Kısmi veri.*Takipçi.*0.*—.*Instagram.*Bağlantı ayarı geçersiz/);
        await page.locator('#meta-social-site').selectOption('ctseg');
        assert.equal(calls.filter(call=>call.startsWith('/api/meta/social')).length,2,'property change does not auto-fetch');
        await page.locator('#meta-social-refresh').click();
        await page.waitForFunction(()=>!document.getElementById('meta-social-refresh')?.disabled);
        assert.match(await page.locator('#meta-social-state').textContent(),/yetkili Meta hesabı bağlanmadı/);
        assert.equal(calls.filter(call=>call==='/api/meta/social?site=ctseg').length,1);
        const button=await page.locator('#meta-social-refresh').boundingBox();
        assert.ok(button.height>=44,'Meta refresh tap target');
      }
      if (tab === 'cloudflare') {
        await page.waitForSelector('.country-row__traffic');
        const layout = await page.locator('#country-grid').evaluate(grid => {
          const cards = [...grid.querySelectorAll('.country-panel')];
          const rects = cards.map(card => card.getBoundingClientRect());
          return {
            count: cards.length,
            columns: rects.filter(r => r.top === rects[0].top).length,
            equal: rects.every(r => r.top !== rects[0].top || r.height === rects[0].height),
            fits: cards.every(card => [...card.querySelectorAll('.country-row > span')].every(el =>
              el.scrollWidth <= el.clientWidth + 1 && el.getBoundingClientRect().right <= card.getBoundingClientRect().right))
          };
        });
        assert.equal(layout.count,7);
        assert.ok(layout.equal && layout.fits, JSON.stringify({width,layout}));
        if (width <= 430) assert.equal(layout.columns,1);
        if (width === 1912) assert.equal(layout.columns,3);
      }
      if (previewDir && [390,430,1440].includes(width) && ['ga4','bing','social'].includes(tab)) {
        if (tab==='ga4') await page.evaluate(()=>{
          const b=document.createElement('div');b.id='ga4-fixture-mark';b.textContent='ÖN İZLEME · ÖRNEK VERİ · CANLI DEĞİL';
          b.setAttribute('style','position:fixed;bottom:8px;right:8px;z-index:9999;background:#e7d4b1;color:#4b3924;padding:7px 10px;border:1px solid #c9b38f;border-radius:6px;font-weight:750;font-size:11px;');
          document.body.append(b);
        });
        await page.screenshot({path:resolve(previewDir,tab+'-'+width+'.png'),animations:'disabled'});
        if (tab==='ga4') await page.locator('#ga4-fixture-mark').evaluate(el=>el.remove());
      }
      const size = await page.evaluate(() => ({body:document.body.scrollWidth, viewport:window.innerWidth}));
      assert.ok(size.body <= size.viewport + 1, tab+' overflows the viewport at '+width+'px');
    }
    assert.match(await page.locator('#lossless-countries').textContent(),/Türkiye/);
    assert.match(await page.locator('#lossless-paths').textContent(),/\/example\//);
    for (const id of ['d1-countries-card','d1-pages-card']) {
      await page.locator('[data-dimension-jump="'+id+'"]').click();
      assert.equal(await page.evaluate(()=>document.activeElement.id),id);
      assert.equal(new URL(page.url()).hash,'#overview');
    }
    if (previewDir && [390,430,1440].includes(width)) {
      await page.evaluate(()=>{
        const banner=document.createElement('div'); banner.id='fixture-watermark';
        banner.textContent='ÖN İZLEME · ÖRNEK VERİ · CANLI DEĞİL';
        banner.setAttribute('style','position:fixed;bottom:8px;right:8px;z-index:9999;background:#e7d4b1;color:#4b3924;padding:7px 10px;border:1px solid #c9b38f;border-radius:6px;font-weight:750;font-size:11px;');
        document.body.append(banner);
      });
      await page.screenshot({path:resolve(previewDir,'country-page-'+width+'.png'),animations:'disabled'});
      await page.locator('#fixture-watermark').evaluate(el=>el.remove());
    }
    await Promise.all([
      page.waitForRequest(req => req.url().includes('/api/sources') && req.url().includes('version=summary') && req.url().includes('site=qctone')),
      page.locator('#lossless-site-filter').selectOption('qctone')
    ]);
    await Promise.all([
      page.waitForRequest(req => req.url().includes('/api/sources') && req.url().includes('version=summary') && req.url().includes('period=today') && req.url().includes('site=qctone')),
      page.locator('[data-lossless-period="today"]').click()
    ]);
    const last=calls.filter(c=>c.startsWith('/api/sources?')&&c.includes('version=summary')).length;
    await page.locator('[data-lossless-period="today"]').click();
    await page.waitForTimeout(40);
    assert.equal(calls.filter(c=>c.startsWith('/api/sources?')&&c.includes('version=summary')).length,last,'current date selection does not refetch');
    // Home refresh must request every provider (including the selected detail
    // reports) once, complete all work and reject immediate duplicate clicks.
    await navigate('site-ctseg');
    const oldRollingLabel=await page.locator('#site-workspace-grid [data-site-source="umami"] .site-report-detail').textContent();
    const beforeGlobal = calls.length;
    await page.evaluate(()=>window.advanceCansuClock(61000));
    await page.locator('#header-refresh').click();
    await page.waitForFunction(()=>!document.getElementById('header-refresh')?.disabled);
    const newRollingLabel=await page.locator('#site-workspace-grid [data-site-source="umami"] .site-report-detail').textContent();
    assert.notEqual(oldRollingLabel,newRollingLabel,'rolling window advances on manual refresh');
    const globalCalls = calls.slice(beforeGlobal);
    for(const [pathname,count] of [
      ['/api/overview',1], ['/api/gsc/seo',1], ['/api/umami',1], ['/api/conversions',1],
      ['/api/ga4',7], ['/api/clarity',7], ['/api/bing/webmaster',1],
      ['/api/yandex/webmaster',1], ['/api/ga4/breakdown',1], ['/api/meta/social',1],
      ['/api/sources',15]
    ]) assert.equal(globalCalls.filter(c=>c.split('?')[0]===pathname).length,count,'manual refresh: '+pathname+' at '+width);
    const afterGlobal=calls.length;
    await page.locator('#header-refresh').click();
    await page.evaluate(()=>document.dispatchEvent(new Event('visibilitychange')));
    await page.waitForTimeout(40);
    assert.equal(calls.length,afterGlobal,'manual cooldown and visibility do not repeat requests');
    assert.deepEqual(errors,[]);
    await page.close();
    console.log('PASS Cansu partial-data dashboard at '+width+'px');
  }
} finally { await browser.close(); }
