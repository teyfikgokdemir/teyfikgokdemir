// Site workspace is a presentation-only consumer of existing report batches.
// No provider fetches, cache writes, timers, tracking or new permissions.
import { summarizeSocialSite } from './cansu-social-sources.mjs';
export const sites = [
 ['ctseg','CTSEG','ctseg.com.tr','CT'], ['qct-commerce-tr','QCT Commerce','qctcommerce.com','QC'],
 ['qct-studio','QCT Studio','qctstudio.com','QS'], ['qctone','QCTONE','qctone.com','Q1'],
 ['mythborn','MythBorn','mythborn.co','MB'], ['teyfikgokdemir','Teyfik Gökdemir','teyfikgokdemir.com','TG'],
 ['yzb-foods','YZB Global Foods','yzbglobalfoods.com','YZ']
];
const reports = {};
const d1 = new Map();
let selected = '';
const root = document.getElementById('site-workspace');
const grid = document.getElementById('site-workspace-grid');
const number = n => typeof n === 'number' && Number.isFinite(n) ? new Intl.NumberFormat('tr-TR').format(n) : '—';
const txt = v => v === null || v === undefined || v === '' ? '—' : String(v);
const date = v => v && Number.isFinite(Date.parse(v)) ? new Date(v).toLocaleString('tr-TR',{timeZone:'Europe/Istanbul'})+' TRT' : '—';
const elem = (tag, cls, value) => { const e=document.createElement(tag); if(cls)e.className=cls;if(value!==undefined)e.textContent=txt(value);return e; };
const siteFrom = (report) => report?.sites?.find(s=>s.key===selected);
const clarityReasons={missing_token:'Proje bağlantısı eksik',rate_limited:'Günlük istek limiti',auth_error:'Proje yetkisi doğrulanamadı',no_reported_data:'Clarity veri bildirmedi',upstream_error:'Clarity API hatası',upstream_timeout:'Clarity API zaman aşımı'};
const missing = key => reports[key] ? 'Veri alınamadı / rapor yok' : 'Henüz rapor istenmedi';
function metric(label,value) {
 const el=elem('div','site-metric');el.append(elem('span','',label),elem('strong','',value));return el;
}
function card(title, status, rows, detail, source, tone='neutral') {
 const el=elem('article','site-report-card');
 el.dataset.siteSource=source;
 const head=elem('div','site-report-head');
 head.append(elem('h3','',title),elem('span','badge badge--'+tone,status));el.append(head);
 const metrics=elem('div','site-report-metrics');
 for(const [label,value] of rows)metrics.append(metric(label,value));
 el.append(metrics,elem('p','site-report-detail',detail));
 const btn=elem('button','site-detail-link','Kaynak ayrıntısı ↗');btn.type='button';btn.dataset.siteDetail=source;el.append(btn);
 return el;
}
const rowsFor = (period, fields) => fields.map(([label,key])=>[label,number(period?.[key])]);
function analytics(key,label) {
 const r=reports[key], s=siteFrom(r?.data), p=s?.connected?s.periods?.sevenDays:null;
 return card(label,s?.connected?(s.stale?'ESKİ VERİ':r.cached?'ÖNBELLEK':'RAPORLU'):'VERİ YOK',
 rowsFor(p,[['Oturum · 7g','visits'],['Ziyaretçi · 7g','visitors'],['Görüntüleme · 7g','pageviews']]),
 s?.connected?(s.stale?'Son başarılı rapor · '+date(s.cachedAt):'Alım: '+date(r.data.generatedAt)):(s?.reason||missing(key)),key,s?.connected&&!s.stale&&!r.cached?'good':'warn');
}
const sumNumber = (rows,key) => rows?.length && rows.every(r=>r[key]!==null && r[key]!==undefined && /^\d+$/.test(String(r[key]))) ? rows.reduce((v,r)=>v+Number(r[key]),0) : null;
function render() {
 if(!root||!grid||!selected)return;
 const cfg=sites.find(s=>s[0]===selected);if(!cfg)return;
 document.getElementById('site-workspace-name').textContent=cfg[1];
 document.getElementById('site-workspace-domain').textContent=cfg[2];
 document.getElementById('site-workspace-icon').textContent=cfg[3];
 const a=document.getElementById('site-workspace-link');a.href='https://'+cfg[2]+'/';
 const d=d1.get(selected), ds=d?.site, dConfigured=ds&&ds.configured!==false;
 const ov=siteFrom(reports.overview),cf=ov?.cloudflare,cfp=cf?.available?cf.last24h:null;
 const h=ov?.health,g=ov?.github, gs=siteFrom(reports.gsc?.data), gsp=gs?.ok?gs.periods?.thirtyDays:null;
 const y=siteFrom(reports.yandex),b=siteFrom(reports.bing);
 const cl=reports.clarity?.find(s=>s.key===selected), traffic=cl?.ok?cl.payload?.data?.find(x=>x.metricName==='Traffic')?.information:null;
 const clStale=cl?.ok&&(cl.payload.stale===true||!cl.payload.generatedAt||Date.now()-Date.parse(cl.payload.generatedAt)>=10800000||Date.now()<Date.parse(cl.payload.generatedAt));
 const source=siteFrom(reports.sources),social=summarizeSocialSite(siteFrom(reports.social));
 const conversions=reports.conversions?.periods?.thirtyDays?.bySite;
 const conversionValue=selected==='yzb-foods'?null:conversions&&Object.hasOwn(conversions,selected)?conversions[selected]:null;
 const countLabel=social.status==='partial'?'≥ ':'';
 grid.replaceChildren(
 card('D1 · Anonim trafik',dConfigured?'RAPORLU':'VERİ YOK',[
 ['Bot işaretsiz',number(dConfigured?ds.humanViews:null)],['Bot işaretli',number(dConfigured?ds.botViews:null)],['Çerez kabul oranı',dConfigured&&Number.isFinite(ds.consent?.acceptRate)?'%'+ds.consent.acceptRate:'—']],
 ds?.configured===false?'D1 ölçümü henüz bağlı değil.':dConfigured?'Dönem: '+({today:'Bugün','7d':'7 gün','30d':'30 gün',all:'Saklanan tüm dönem'}[d.period]||d.period)+' · dönem UTC · Alım: '+date(d.generatedAt):'D1 raporu yok. Yenile düğmesini kullanın.','overview',dConfigured?'good':'warn'),
 card('Cloudflare · Edge',cfp?'RAPORLU':'VERİ YOK',rowsFor(cfp,[['HTTP istek · 24s','requests'],['Saatlik tekil toplamı · 24s','uniqueVisitors'],['Günlük tekil toplamı · 7g','uniqueVisitors7d']]),
 cfp?'HTTP istekleri; kişiler veya sayfa görüntülemeleri değildir. '+date(reports.overview?.generatedAt):cf?.reason||missing('overview'),'cloudflare',cfp?'good':'warn'),
 analytics('umami','Umami · Trafik'),analytics('ga4','Google Analytics · GA4'),
 card('Microsoft Clarity',cl?.ok?(clStale?'ESKİ VERİ':cl.payload.cached?'ÖNBELLEK':'RAPORLU'):'VERİ YOK',[
 ['Oturum · 24s',number(sumNumber(traffic,'totalSessionCount'))],['Tekil ziyaretçi · 24s',number(sumNumber(traffic,'distinctUserCount'))]],
 cl?.ok?'Alım: '+date(cl.payload.generatedAt):clarityReasons[cl?.payload?.code]||missing('clarity'),'clarity',cl?.ok&&!clStale?'good':'warn'),
 card('Google Search Console',gs?.ok?(reports.gsc.stale?'ESKİ VERİ':gs.status==='reported'?'RAPORLU':'KISMİ'):'VERİ YOK',
 rowsFor(gsp,[['Tıklama · 30g','clicks'],['Gösterim · 30g','impressions'],['Ort. konum · 30g','position']]),gs?.ok?'Dönem sonu: '+txt(reports.gsc.data.dataThrough)+' · Alım: '+date(gs.generatedAt||reports.gsc.data.generatedAt):missing('gsc'),'seo',gs?.ok&&gs.status==='reported'&&!reports.gsc.stale?'good':'warn'),
 card('Yandex Webmaster',y?.status==='reported'?'RAPORLU':y?.status==='partial'?'KISMİ':'VERİ YOK',[
 ['Tıklama · 30g',number(y?.search?.clicks?.total)],['Gösterim · 30g',number(y?.search?.impressions?.total)],['Aramadaki sayfalar',number(y?.summary?.indexed)]],
 y?'Tıklama kapsamı: '+number(y.search?.clicks?.days)+'/30 gün · son: '+txt(y.search?.clicks?.through)+' · Alım: '+date(reports.yandex?.generatedAt):missing('yandex'),'yandex',y?.status==='reported'?'good':'warn'),
 card('Bing Webmaster',b?.status==='reported'?'RAPORLU':b?.status==='partial'||b?.status==='stale'?'KISMİ / ESKİ':'VERİ YOK',[
 ['Tıklama · 30g',number(b?.traffic?.clicks)],['Gösterim · 30g',number(b?.traffic?.impressions)],['Dizin · sayfa',number(b?.crawl?.indexed)]],
 b?'Kapsam: '+number(b.traffic?.days)+'/30 gün · son: '+txt(b.traffic?.through)+' · Alım: '+date(reports.bing?.generatedAt)+(b.traffic?.stale?' · eski rapor':''):missing('bing'),'bing',b?.status==='reported'&&!b.traffic?.stale?'good':'warn'),
 card('Dönüşüm ve kaynaklar',source?.sourceOk?'KAYNAK RAPORU':'VERİ YOK',[
 ['Onaylı oturum · bugün UTC',number(source?.sourceOk?source.total:null)],['D1 olay · 30g',number(conversionValue)]],
 'Tıklama, form/RFQ girişimi ve bildirilen olaylar satış değildir. '+(selected==='yzb-foods'?'YZB D1 bağlı değil.':'Eksik kayıt sıfır değildir.'),'traffic',source?.sourceOk?'good':'warn'),
 card('Sosyal medya',social.status==='complete'?'RAPORLU':social.status==='partial'?'KISMİ':'VERİ YOK',[
 ['Instagram · bugün UTC',social.values.instagram===null?'—':countLabel+number(social.values.instagram)],['Facebook · bugün UTC',social.values.facebook===null?'—':countLabel+number(social.values.facebook)],['LinkedIn · bugün UTC',social.values.linkedin===null?'—':countLabel+number(social.values.linkedin)]],
 'D1 kaynak eşleşmesi; yerel Meta hesabı raporu ayrı ayrıntı ekranında. Alım: '+date(reports.social?.generatedAt),'social',social.status==='complete'?'good':'warn'),
 card('Sistem ve yayınlar',h?.ok&&h.ssl?.valid===true?'HTTP / SSL CANLI':h?'KONTROL GEREKLİ':'VERİ YOK',[
 ['HTTP',number(h?.status)],['SSL',h?.ssl?.valid===true?'Geçerli':h?.ssl?.valid===false?'Sorun':'—'],['GitHub CI',g?.workflow?.ci?.conclusion||'—'],['Yayın kontrolü',g?.workflow?.production?.conclusion||'—']],
 g?.latestCommit?'Ana dal: '+txt(g.latestCommit.sha)+' · '+date(h?.checkedAt):missing('overview'),'health',h?.ok&&h.ssl?.valid===true&&g?.workflow?.ci?.conclusion==='success'&&g?.workflow?.production?.conclusion==='success'?'good':'warn')
 );
}
export function selectWorkspace(key){selected=key;render();}
export function saveWorkspaceReport(key,data){reports[key]=data;render();}
export function saveWorkspaceD1(data,period,filter){
 if(!data){ if(filter)d1.delete(filter);else d1.clear(); }
 else {if(!filter)d1.clear();for(const site of data.sites||[]){if(!filter||site.key===filter)d1.set(site.key,{site,period,generatedAt:data.generatedAt});}}
 render();
}
window.addEventListener('cansu:umami',e=>saveWorkspaceReport('umami',e.detail));
window.addEventListener('cansu:workspace-report',e=>saveWorkspaceReport(e.detail.key,e.detail.data));
window.addEventListener('cansu:social-sources',e=>saveWorkspaceReport('social',e.detail));
if(window.cansuUmamiSnapshot)saveWorkspaceReport('umami',window.cansuUmamiSnapshot);
if(window.cansuSocialSourceSnapshot)saveWorkspaceReport('social',window.cansuSocialSourceSnapshot);
