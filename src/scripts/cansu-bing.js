const button=document.getElementById('bing-refresh');
const content=document.getElementById('bing-content');
const number=new Intl.NumberFormat('tr-TR');
const val=x=>Number.isSafeInteger(x)&&x>=0?number.format(x):'—';
const date=x=>typeof x==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(x)?x:'—';
const enrollmentMessages={enrollment_pending:'Yetkilendirme henüz tamamlanmadı.',token_exchange_started:'Bing doğrulaması kabul edildi; token alma sonucu henüz bilinmiyor.',token_network_error:'Bing token sunucusuna ulaşılamadı.',provider_http_3xx:'Bing token sunucusu beklenmedik yönlendirme verdi.',provider_http_4xx:'Bing token sunucusu isteği kabul etmedi (4xx).',provider_http_5xx:'Bing token sunucusu hizmet hatası verdi (5xx).',provider_http_other:'Bing token sunucusu beklenmedik HTTP yanıtı verdi.',provider_invalid_response:'Bing token yanıtı geçersiz veya eksik.',scope_mismatch:'Bing izin kapsamı salt okunur olarak doğrulanamadı.',encrypted_store_error:'Bing erişim bilgisi şifreli depolamaya kaydedilemedi.',already_enrolled:'Önceden saklanmış Bing bağlantısı bulundu.',connected:'Bağlantı bilgisi kaydedildi; rapor henüz doğrulanmadı.'};
const stageLabels={token_refresh:'OAuth erişim yenileme',site_registry:'Site listesi',site_reports:'Site raporları'};
const reasons={
  redirect_blocked:'Bing API beklenmedik yönlendirme verdi; güvenlik nedeniyle izlenmedi.',
  not_configured:'Bing salt okunur OAuth bağlantısı yapılandırılmadı.',
  authorization:'Bing OAuth erişimi veya token geçerliliği kontrol edilmeli.',
  rate_limited:'Bing API istek limiti doldu.',
  not_available:'Bing verisi henüz kullanılamıyor.',
  network_or_timeout:'Bing API bağlantısı zaman aşımına uğradı.',
  upstream_error:'Bing API yanıt vermedi.',
  invalid_response:'Bing API geçerli bir yanıt vermedi.',
  no_reported_data:'Bing rapor verisi yok veya eksik.',
  not_verified:'Site doğrulaması eksik.',
  not_found:'Doğrulanmış HTTPS ana site hesapta bulunamadı.',
  ambiguous_host:'Birden fazla doğrulanmış HTTPS site kaydı.',
};
const statuses={reported:'RAPORLU',partial:'KISMİ',stale:'ESKİ / KISMİ',unavailable:'VERİ YOK',not_verified:'DOĞRULAMA EKSİK',not_found:'BULUNAMADI',ambiguous_host:'BELİRSİZ'};
const el=(tag,cls,text)=>{
 const node=document.createElement(tag); if(cls)node.className=cls; if(text!==undefined)node.textContent=String(text);return node;
};
function metric(label,value,detail){
 const node=el('div','seo-period');
 node.append(el('span','seo-period__label',label),el('strong','seo-period__value',val(value)));
 if(detail)node.append(el('span','seo-row-note',detail));
 return node;
}
function line(label,value){
 const row=el('div','quality-line');row.append(el('span','',label),el('strong','',value));return row;
}
function top(label,data){
 const box=el('div','quality-lines');box.append(el('h3','',label+' · haftalık güncellenen üst sıra örnekleri'));
 if(!data||!Array.isArray(data.rows)){box.append(el('p','country-empty','— · rapor yok'));return box;}
 box.append(el('p','seo-row-note',date(data.date)+(data.stale?' · eski veri':'')+' · yalnızca bildirilen en son tarih, site toplamı değildir'));
 for(const row of data.rows.slice(0,5)){const div=el('div','quality-line');const name=el('span','',row.label);name.style.overflowWrap='anywhere';div.append(name,el('strong','',val(row.clicks)+' tık / '+val(row.impressions)+' göst'));box.append(div);}
 return box;
}
function card(site){
 const item=el('article','seo-site');
 const head=el('div','seo-site__head');
 const title=el('div','');title.append(el('div','seo-site__name',site.name),el('div','seo-site__property',site.host));
 head.append(title,el('span','badge badge--'+(site.status==='reported'?'good':'warn'),statuses[site.status]||'VERİ YOK'));item.append(head);
 const t=site.traffic,c=site.crawl;
 const periods=el('div','seo-periods');
 const coverage=t?val(t.days)+'/30 gün · son: '+date(t.through)+(t.stale?' · eski rapor':''):'Rapor yok';
 periods.append(metric('30 gün · tıklama',t?.clicks,coverage),metric('30 gün · gösterim',t?.impressions,coverage));item.append(periods);
 const crawl=el('div','quality-lines');
 crawl.append(line('Dizin · sayfa',val(c?.indexed)),line('Taranan sayfa',val(c?.crawled)),line('Tarama hatası',val(c?.errors)),line('Tarama / dizin rapor tarihi',date(c?.date)+(c?.stale?' · eski':''))); item.append(crawl);
 item.append(top('En iyi sorgular',site.queries),top('En iyi sayfalar',site.pages));
 const errorCodes=[site.status,...Object.values(site.errors||{})];
 const messages=[...new Set(errorCodes.map(code=>reasons[code]).filter(Boolean))];
 if(messages.length)item.append(el('p','country-empty',messages.join(' ')));
 return item;
}
async function enroll(connect,status){
 if(connect.disabled)return;
 connect.disabled=true;status.textContent='Bing yetkilendirmesi hazırlanıyor…';
 try{
  const res=await fetch('/api/bing/oauth/start',{method:'POST',credentials:'same-origin',cache:'no-store',redirect:'error',headers:{accept:'application/json'},signal:AbortSignal.timeout(10000)});
  const data=await res.json();
  if(!res.ok||data.ok!==true){
   status.textContent=data.reason==='enrollment_pending'?'Önceki bağlantı denemesi bekliyor. 5 dakika sonra yeniden deneyin.':'Bing bağlantısı başlatılamadı. Lütfen yeniden deneyin.';
   return;
  }
  const url=new URL(data.authorizationUrl);
  if(url.origin!=='https://www.bing.com'||url.pathname!=='/webmasters/oauth/authorize'||url.username||url.password||url.hash||url.searchParams.get('scope')!=='webmaster.read'||url.searchParams.get('response_type')!=='code'||url.searchParams.get('redirect_uri')!=='https://cansu.teyfikgokdemir.com/api/bing/oauth/callback'||!/^[a-f0-9]{64}$/.test(url.searchParams.get('state')||'')||!url.searchParams.get('client_id'))throw Error('unexpected authorization target');
  status.textContent='Bing izin ekranına yönlendiriliyor…';
  window.location.assign(url.href);
 }catch{status.textContent='Bing bağlantısı başlatılamadı. Lütfen yeniden deneyin.';}
 finally{connect.disabled=false;}
}
export async function refreshBing(){
 if(!button||!content||button.disabled)return;
 button.disabled=true;content.textContent='Bing verileri alınıyor…';
 try{
  const res=await fetch('/api/bing/webmaster',{cache:'no-store',signal:AbortSignal.timeout(15000)});
  const data=await res.json();
  window.dispatchEvent?.(new CustomEvent('cansu:workspace-report',{detail:{key:'bing',data:res.ok&&data.ok&&data.configured?data:{}}}));
  if(!res.ok||!data.ok||!data.configured||!Array.isArray(data.sites)){
   content.textContent=(data?.cached?'Önbellek · ':'')+(reasons[data?.reason]||'Bing verisi alınamadı.')+(Object.hasOwn(stageLabels,data?.stage)?' Aşama: '+stageLabels[data.stage]+'.':'');
   if(data?.enrollmentDiagnostic&&Object.hasOwn(enrollmentMessages,data.enrollmentDiagnostic.code)){const diag=el('p','country-empty',enrollmentMessages[data.enrollmentDiagnostic.code]+' · '+String(data.enrollmentDiagnostic.at||'—'));content.append(diag);}
   if(data?.enrollmentAvailable===true){const connect=el('button','', 'Bing salt okunur bağlantısını kur');connect.type='button';const status=el('p','country-empty','');status.setAttribute('role','status');connect.addEventListener('click',()=>enroll(connect,status));content.append(connect,status);}
   return;
  }
  const note=el('p','panel__desc',(data.cached?'Önbellek · ':'API raporu · ')+String(data.generatedAt||'—')+' · dönem '+date(data.period?.from)+' – '+date(data.period?.through)+'. Alım zamanı verinin güncellik kanıtı değildir. Yalnızca bildirilen günler toplanır; eksik tarihler sıfır sayılmaz.');
  const grid=el('div','seo-sites-grid');for(const site of data.sites)grid.append(card(site));content.replaceChildren(note,grid);
 }catch{window.dispatchEvent?.(new CustomEvent('cansu:workspace-report',{detail:{key:'bing',data:{}}}));content.textContent='Bing verisi alınamadı; sıfır trafik anlamına gelmez.';}
 finally{button.disabled=false;}
}
// No startup or periodic requests.
button?.addEventListener('click',refreshBing);
