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
const periodPicker = document.getElementById('site-workspace-period');
const periodNote = document.getElementById('site-period-note');
const isRolling = () => periodPicker?.value !== 'source';
const number = n => typeof n === 'number' && Number.isFinite(n) ? new Intl.NumberFormat('tr-TR').format(n) : '—';
const txt = v => v === null || v === undefined || v === '' ? '—' : String(v);
const date = v => v && Number.isFinite(Date.parse(v)) ? new Date(v).toLocaleString('tr-TR',{timeZone:'Europe/Istanbul'})+' TRT' : '—';
const validWindow = window => window && Number.isFinite(Date.parse(window.from)) && Number.isFinite(Date.parse(window.to)) && Date.parse(window.to)-Date.parse(window.from)===86400000;
const windowLabel = window => validWindow(window) ? date(window.from)+' → '+date(window.to) : 'Kesin dönem bilgisi yok';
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
 const r=reports[key], s=siteFrom(r?.data), rolling=isRolling();
 const supported=key==='umami' && validWindow(s?.rolling24hWindow);
 const p=s?.connected?rolling?(supported?s.periods?.oneDay:null):s.periods?.sevenDays:null;
 const labelPeriod=rolling?'24s':'7g';
 const detail=!s?.connected?(s?.reason||missing(key)):rolling?key==='ga4'?'Kesin son 24 saat raporu yok; GA4 bugün ve günlük dönemlerle raporlar. Kaynak dönemlerini seçebilirsiniz.':supported?'Aralık: '+windowLabel(s.rolling24hWindow)+(r.cached?' · Önbellekteki önceki aralık':''):'Kesin dönem bilgisi yok.':'Alım: '+date(s.stale?s.cachedAt:r.data.generatedAt);
 return card(label,s?.connected?(p?(s.stale?'ESKİ VERİ':r.cached?'ÖNBELLEK':'RAPORLU'):'24S VERİ YOK'):'VERİ YOK',
 rowsFor(p,[['Oturum · '+labelPeriod,'visits'],['Ziyaretçi · '+labelPeriod,'visitors'],['Görüntüleme · '+labelPeriod,'pageviews']]),
 detail,key,p&&!s.stale&&!r.cached?'good':'warn');
}
const sumNumber = (rows,key) => rows?.length && rows.every(r=>r[key]!==null && r[key]!==undefined && /^\d+$/.test(String(r[key]))) ? rows.reduce((v,r)=>v+Number(r[key]),0) : null;
function render() {
 if(!root||!grid||!selected)return;
 const cfg=sites.find(s=>s[0]===selected);if(!cfg)return;
 document.getElementById('site-workspace-name').textContent=cfg[1];
 document.getElementById('site-workspace-domain').textContent=cfg[2];
 document.getElementById('site-workspace-icon').textContent=cfg[3];
 const a=document.getElementById('site-workspace-link');a.href='https://'+cfg[2]+'/';
 const rolling=isRolling();
 if(periodNote)periodNote.textContent=rolling?'Son 24 saat, rapor alım anından geriye doğru hesaplanır. Sayfayı yeniledikten sonra güncel veri almak için Tüm verileri yenile düğmesini kullanın. Günlük veya sabit dönemli kaynaklar ayrıca belirtilir.':'Kaynakların mevcut günlük ve tam saatlik raporları. Her kartın kendi dönemi belirtilir.';
 const d=d1.get(selected), ds=d?.site, dConfigured=ds&&ds.configured!==false;
 const dPeriod=({today:'Bugün UTC','7d':'7 gün UTC','30d':'30 gün UTC',all:'Saklanan tüm dönem'}[d?.period]||d?.period||'—');
 const ov=siteFrom(reports.overview),cf=ov?.cloudflare,cfp=rolling?(cf?.rolling24h?.available&&validWindow(cf.rolling24h.window)?cf.rolling24h:null):cf?.available?cf.last24h:null;
 const h=ov?.health,g=ov?.github, gs=siteFrom(reports.gsc?.data), gsp=gs?.ok?gs.periods?.thirtyDays:null;
 const y=siteFrom(reports.yandex),b=siteFrom(reports.bing);
 const cl=reports.clarity?.find(s=>s.key===selected), traffic=cl?.ok?cl.payload?.data?.find(x=>x.metricName==='Traffic')?.information:null;
 const clStale=cl?.ok&&(cl.payload.stale===true||!cl.payload.generatedAt||Date.now()-Date.parse(cl.payload.generatedAt)>=10800000||Date.now()<Date.parse(cl.payload.generatedAt));
 const source=siteFrom(reports.sources),social=summarizeSocialSite(siteFrom(reports.social));
 const conversions=reports.conversions?.periods?.thirtyDays?.bySite;
 const conversionValue=selected==='yzb-foods'?null:conversions&&Object.hasOwn(conversions,selected)?conversions[selected]:null;
 const countLabel=social.status==='partial'?'≥ ':'';
 grid.replaceChildren(
 card('D1 · Anonim trafik',dConfigured?(rolling?'24S VERİ YOK':'RAPORLU'):'VERİ YOK',[
 ['Bot işaretsiz · '+(rolling?'24s':dPeriod),number(!rolling&&dConfigured?ds.humanViews:null)],['Bot işaretli · '+(rolling?'24s':dPeriod),number(!rolling&&dConfigured?ds.botViews:null)],['Çerez kabul oranı',!rolling&&dConfigured&&Number.isFinite(ds.consent?.acceptRate)?'%'+ds.consent.acceptRate:'—']],
 ds?.configured===false?'D1 ölçümü henüz bağlı değil.':rolling?'Kesin son 24 saat raporu yok; D1 anonim trafik ve çerez verisi UTC takvim gününe göre saklanır. Önceki dönemleri görmek için kaynak dönemlerini seçin.':dConfigured?'Dönem: '+dPeriod+' · Alım: '+date(d.generatedAt):'D1 raporu yok. Yenile düğmesini kullanın.','overview',dConfigured&&!rolling?'good':'warn'),
 card('Cloudflare · Edge',cfp?'RAPORLU':'VERİ YOK',rowsFor(cfp,rolling?[['HTTP istek · 24s','requests'],['Aktarılan bayt · 24s','bytes']]:[['HTTP istek · 24 tam saat','requests'],['Saatlik tekil toplamı · 24 tam saat','uniqueVisitors'],['Günlük tekil toplamı · 7g','uniqueVisitors7d']]),
 rolling?(cfp?'Aralık: '+windowLabel(cfp.window)+' · Örneklem ağırlıklı, ziyaret kaynağı filtreli HTTP isteği; kişi ya da sayfa görüntüleme değildir. Sağlayıcı gecikmesi olabilir.':reports.overview?'Kesin 24 saatlik Cloudflare raporu alınamadı. Tam saat raporu varsa kaynak dönemlerinde görünür.':missing('overview')):cfp?'HTTP istekleri; kişiler veya sayfa görüntülemeleri değildir. '+date(reports.overview?.generatedAt):cf?.reason||missing('overview'),'cloudflare',cfp?'good':'warn'),
 analytics('umami','Umami · Trafik'),analytics('ga4','Google Analytics · GA4'),
 card('Microsoft Clarity',cl?.ok?(rolling?'24S ARALIĞI YOK':clStale?'ESKİ VERİ':cl.payload.cached?'ÖNBELLEK':'RAPORLU'):'VERİ YOK',[
 ['Oturum · '+(rolling?'24s':'API 1 gün'),number(rolling?null:sumNumber(traffic,'totalSessionCount'))],['Tekil ziyaretçi · '+(rolling?'24s':'API 1 gün'),number(rolling?null:sumNumber(traffic,'distinctUserCount'))]],
 cl?.ok?rolling?'Clarity 1 günlük sağlayıcı raporu sunar; kesin başlangıç ve bitiş saatlerini doğrulamaz. Kaynak dönemlerinde rapor alımını görebilirsiniz.':'Alım: '+date(cl.payload.generatedAt):clarityReasons[cl?.payload?.code]||missing('clarity'),'clarity',cl?.ok&&!clStale&&!rolling?'good':'warn'),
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
periodPicker?.addEventListener('change',render);
window.addEventListener('cansu:umami',e=>saveWorkspaceReport('umami',e.detail));
window.addEventListener('cansu:workspace-report',e=>saveWorkspaceReport(e.detail.key,e.detail.data));
window.addEventListener('cansu:social-sources',e=>saveWorkspaceReport('social',e.detail));
if(window.cansuUmamiSnapshot)saveWorkspaceReport('umami',window.cansuUmamiSnapshot);
if(window.cansuSocialSourceSnapshot)saveWorkspaceReport('social',window.cansuSocialSourceSnapshot);
