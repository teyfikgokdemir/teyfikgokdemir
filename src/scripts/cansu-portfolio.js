const period = document.getElementById('portfolio-period');
const search = document.getElementById('portfolio-search');
const rows = document.getElementById('portfolio-rows');
const state = document.getElementById('portfolio-state');
const source = document.getElementById('portfolio-source');
const sourceTabs = [...document.querySelectorAll('[data-source]')];
const clarityPanel = document.getElementById('clarity-source-panel');
const clarityState = document.getElementById('clarity-api-state');
const clarityStatus = document.getElementById('clarity-api-status');
const clarityUpdated = document.getElementById('clarity-api-updated');
const claritySessions = document.getElementById('clarity-sessions');
const clarityVisitors = document.getElementById('clarity-visitors');
const claritySiteGrid = document.getElementById('clarity-site-grid');
const ga4OverviewGrid = document.getElementById('ga4-overview-grid');
const clarityOverviewGrid = document.getElementById('clarity-overview-grid');
const claritySites = [
  ['qct-commerce-tr', 'QCT Commerce'], ['ctseg', 'CTSEG'], ['qct-studio', 'QCT Studio'],
  ['teyfikgokdemir', 'Kişisel site'], ['mythborn', 'Mythborn'], ['qctone', 'QCT One'], ['yzb-foods','YZB Global Foods']
];
const snapshots = {};
let clarityLoadPromise;
let clarityInFlight=false;
const escapeHtml = value => String(value).replace(/[&<>"']/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[char]));
const clarityLabels={missing_token:'Proje bağlantısı eksik',rate_limited:'Günlük istek limiti aşıldı',auth_error:'Proje yetkisi doğrulanamadı',upstream_error:'Clarity API hatası',upstream_timeout:'Clarity API zaman aşımı',redirect_blocked:'Beklenmedik yönlendirme engellendi',invalid_response:'Geçersiz API yanıtı',no_reported_data:'Clarity henüz trafik raporu üretmedi',cooldown:'İstek aralığı dolmadı',edge_timeout:'Cansu ağ geçidi zaman aşımı',non_json:'Cansu JSON olmayan yanıt verdi',session_required:'Cansu oturumu doğrulanamadı',request_timeout:'Cansu bağlantısı zaman aşımı veya ağ hatası',http_error:'Cansu HTTP hatası'};
const clarityFailureLabel=code=>Object.hasOwn(clarityLabels,code)?clarityLabels[code]:'API kullanılamıyor';
const clarityStale=result=>result.ok&&(result.payload.stale===true||!result.payload.generatedAt||Date.now()-Date.parse(result.payload.generatedAt)>=3*3600000||Date.now()<Date.parse(result.payload.generatedAt));
const clarityReason=payload=>clarityFailureLabel(payload?.code)+(Number.isInteger(payload?.httpStatus)&&payload.httpStatus>=400&&payload.httpStatus<=599?' · HTTP '+payload.httpStatus:'');
const number = value => new Intl.NumberFormat('tr-TR').format(value);
const overviewCard = (name, label, value, detail, stale = false) => `<article class="quality-card"><div class="quality-card__head"><div class="quality-card__name">${escapeHtml(name)}</div><span class="status-pill ${stale ? 'status-pill--warn' : 'status-pill--good'}">${stale ? 'ÖNBELLEK' : 'BAĞLI'}</span></div><div class="quality-lines"><div class="quality-line"><span>${escapeHtml(label)}</span><strong>${number(value)}</strong></div><div class="quality-line"><span>Durum</span><strong>${escapeHtml(detail)}</strong></div></div></article>`;
const renderGa4Overview = data => {
  if (!ga4OverviewGrid) return;
  const sites = (data?.sites || []).filter(site => site.connected).sort((a, b) => Number(b.periods?.sevenDays?.visits || 0) - Number(a.periods?.sevenDays?.visits || 0)).slice(0, 3);
  ga4OverviewGrid.innerHTML = sites.map(site => overviewCard(site.name, 'Oturum · 7g', Number(site.periods?.sevenDays?.visits || 0), site.stale ? `Son başarılı GA4 verisi · ${site.cachedAt ? new Date(site.cachedAt).toLocaleString('tr-TR') : 'tarih yok'}` : 'GA4 rapor verisi', Boolean(site.stale))).join('') || '<div class="country-empty">GA4 verisi bekleniyor…</div>';
};
const renderClarityOverview = results => {
  if (!clarityOverviewGrid) return;
  const trafficFor = result => result.payload.data?.find(item => item.metricName === 'Traffic')?.information || [];
  const sites = results.filter(result => result.ok&&!clarityStale(result)).map(result => ({ ...result, sessions: trafficFor(result).reduce((total, row) => total + Number(row.totalSessionCount || 0), 0) })).sort((a, b) => b.sessions - a.sessions).slice(0, 3);
  clarityOverviewGrid.innerHTML = sites.map(site => overviewCard(site.name, 'Oturum · 24s', site.sessions, 'Clarity API verisi')).join('') || '<div class="country-empty">Clarity verisi bekleniyor…</div>';
};
const loadAllClaritySites = () => {
  if (clarityLoadPromise) return clarityLoadPromise;
  clarityInFlight=true;
  clarityLoadPromise = (async()=>{
    const results=new Array(claritySites.length);let cursor=0;
    // Two Clarity requests in flight at most; no retry or reload on tab changes.
    await Promise.all(Array.from({length:2},async()=>{
      while(cursor<claritySites.length){
        const i=cursor++,[key,name]=claritySites[i];
        const failed=(code,httpStatus)=>({key,name,payload:{code,httpStatus},ok:false});
        try{
          const response=await fetch(`/api/clarity?numOfDays=1&site=${encodeURIComponent(key)}`,{signal:AbortSignal.timeout(12000),cache:'no-store',redirect:'manual'});
          if(response.type==='opaqueredirect'||response.redirected||[401,403].includes(response.status)){results[i]=failed('session_required',response.status);continue;}
          if(response.status===504){results[i]=failed('edge_timeout',504);continue;}
          if(!/^application\/(?:[\w.+-]+\+)?json\s*(?:;|$)/i.test(response.headers.get('content-type')||'')){
            results[i]=failed(response.ok?'non_json':response.status===429?'rate_limited':'non_json',response.status);continue;
          }
          let payload;try{payload=await response.json();}catch{results[i]=failed('invalid_response',response.status);continue;}
          if(!response.ok||payload?.ok!==true){results[i]=failed(response.status===429?'rate_limited':payload?.code||'http_error',response.status);continue;}
          const traffic=Array.isArray(payload.data)&&payload.data.length===1&&payload.data[0]?.metricName==='Traffic'&&payload.data[0].information;
          const numeric=v=>typeof v==='number'&&Number.isSafeInteger(v)&&v>=0||typeof v==='string'&&/^\d+$/.test(v.trim())&&Number.isSafeInteger(Number(v));
          if(!Array.isArray(traffic)||!traffic.length||!traffic.every(r=>numeric(r?.totalSessionCount)&&numeric(r?.distinctUserCount))){results[i]=failed('invalid_response',response.status);continue;}
          results[i]={key,name,payload:{data:payload.data,generatedAt:typeof payload.generatedAt==='string'&&Number.isFinite(Date.parse(payload.generatedAt))?payload.generatedAt:null,stale:payload.stale===true,cached:payload.cached===true,code:payload.code},ok:true};
        }catch{results[i]=failed('request_timeout');}
      }
    }));
    return results;
  })().finally(()=>{clarityInFlight=false;});
  clarityLoadPromise.then(results => {
    const status = { connected: results.filter(result => result.ok&&!clarityStale(result)).length, stale:results.filter(result=>result.ok&&clarityStale(result)).length, generatedAt: results.find(result => result.ok&&!clarityStale(result))?.payload.generatedAt || null };
    window.cansuClarityStatus = status;
    window.dispatchEvent?.(new CustomEvent('cansu:clarity-status', {detail: status}));
    renderClarityOverview(results);
    window.dispatchEvent?.(new CustomEvent('cansu:workspace-report',{detail:{key:'clarity',data:results}}));
  });
  return clarityLoadPromise;
};
function render() {
  const isClarity = source.value === 'clarity';
  period.options[0].textContent = source.value === 'ga4' ? 'Bugün' : 'Son 24 saat';
  rows.replaceChildren();
  if (clarityPanel) clarityPanel.hidden = !isClarity;
  sourceTabs.forEach(tab => { const active = tab.dataset.source === source.value; tab.classList.toggle('is-active', active); tab.setAttribute('aria-selected', String(active)); });
  if (isClarity) { state.textContent = 'Clarity davranış görünümü etkin'; if(clarityLoadPromise)loadClarity(); else if(clarityState)clarityState.textContent='Rapor için Yenile düğmesine basın.'; return; }
  const snapshot = snapshots[source.value];
  if (!snapshot) { state.textContent = 'Veri almak için Yenile düğmesine basın.'; return; }
  const { data, cached } = snapshot;
  if ((!data.configured || data.ok === false) && !Array.isArray(data.sites)) {
    state.textContent = data.reason || 'Veri kaynağı hazır değil';
    return;
  }
  const staleCount = (data.sites || []).filter(site => site.stale).length;
  state.textContent = `${cached ? 'Önbellek' : 'Son alınan veri'} · ${data.connectedCount ?? 0}/${data.sites?.length ?? 7} site raporlu${staleCount ? ` · ${staleCount} son başarılı veri` : ''} · ${data.generatedAt ? new Date(data.generatedAt).toLocaleString('tr-TR') : 'zaman bilgisi yok'}`;
  const sites = (data.sites || []).filter(site => !search.value || site.key === search.value);
  sites.sort((a,b) => (b.periods?.[period.value]?.visits || 0) - (a.periods?.[period.value]?.visits || 0));
  for (const site of sites) {
    const metrics = site.connected ? site.periods?.[period.value] : null;
    const visits = Number(metrics?.visits || 0);
    const values = [site.name, metrics ? number(visits) : '—', metrics ? number(metrics.visitors) : '—', metrics ? number(metrics.pageviews) : '—', metrics && visits ? `${number(Math.round(metrics.totaltime / visits))} sn` : '—', metrics && visits ? `${number(Math.round(metrics.bounces / visits * 100))}%` : '—', site.stale ? 'Son başarılı veri · Google yanıtı gecikti' : site.connected ? (cached ? 'Önbellek' : source.value === 'ga4' && visits > 0 && Number(metrics?.pageviews) === 0 ? 'Oturum var, page_view bekleniyor' : 'Bağlı') : (site.reason || 'Veri yok')];
    const row = document.createElement('tr');
    for (const value of values) {
      const cell = document.createElement('td');
      cell.textContent = String(value);
      cell.style.cssText = 'padding:.9rem .6rem;border-bottom:1px solid #334155;white-space:nowrap';
      row.append(cell);
    }
    rows.append(row);
  }
  if (!sites.length) state.textContent += ' · Seçilen site için veri bulunamadı';
}
window.addEventListener('cansu:umami', event => { snapshots.umami = event.detail; render(); });
if (window.cansuUmamiSnapshot) snapshots.umami = window.cansuUmamiSnapshot;
render();
source.addEventListener('change', render);
sourceTabs.forEach(tab => tab.addEventListener('click', () => { source.value = tab.dataset.source; render(); }));
async function loadClarity() {
  if (clarityState?.dataset.loading === 'true') return;
  if (clarityState) clarityState.dataset.loading = 'true';
  try {
    const allResults = await loadAllClaritySites();
    const results = search.value ? allResults.filter(result => result.key === search.value) : allResults;
    const connected=results.filter(result=>result.ok&&!clarityStale(result)).length;
    const stale=results.filter(result=>result.ok&&clarityStale(result));
    const failed=results.filter(result=>!result.ok);
    const failureLabel = failed.every(result => result.payload.code === failed[0]?.payload.code) ? clarityFailureLabel(failed[0]?.payload.code) : 'API bağlantıları kontrol edilmeli';
    if (clarityState) {
      clarityState.textContent = `Clarity · ${connected === results.length ? 'bağlı' : connected ? 'kısmen bağlı' : stale.length ? 'son başarılı veri' : failureLabel}`;
      clarityState.classList.toggle('is-warning', failed.length > 0||stale.length>0);
    }
    if(clarityStatus)clarityStatus.textContent=`${connected}/${results.length} güncel rapor${stale.length?' · '+stale.length+' eski rapor':''}${failed.length?' · '+failed.map(result=>result.name+': '+clarityReason(result.payload)).join(' · '):''}`;
    const generatedAt=results.find(result=>result.ok&&!clarityStale(result))?.payload.generatedAt;
    if (clarityUpdated) clarityUpdated.textContent = generatedAt ? new Date(generatedAt).toLocaleString('tr-TR') : '—';
    const trafficFor = result => result.payload.data?.find(item => item.metricName === 'Traffic')?.information || [];
    renderClarityOverview(allResults);
    const traffic = results.filter(result=>result.ok&&!clarityStale(result)).flatMap(trafficFor);
    if(claritySessions?.previousElementSibling)claritySessions.previousElementSibling.textContent='Güncel raporlu '+connected+' site · oturum';
    if(clarityVisitors?.previousElementSibling)clarityVisitors.previousElementSibling.textContent='Güncel raporlu '+connected+' site · kullanıcı toplamı';
    const sum = key => traffic.reduce((total, row) => total + Number(row[key] || 0), 0);
    if (claritySessions) claritySessions.textContent = connected ? number(sum('totalSessionCount')) : '—';
    if (clarityVisitors) clarityVisitors.textContent = connected ? number(sum('distinctUserCount')) : '—';
    if (claritySiteGrid) claritySiteGrid.innerHTML = results.map(result => {
      const rows = trafficFor(result); const sessions = rows.reduce((total, row) => total + Number(row.totalSessionCount || 0), 0); const visitors = rows.reduce((total, row) => total + Number(row.distinctUserCount || 0), 0);
      return `<article class="quality-card"><div class="quality-card__head"><div class="quality-card__name">${result.name}</div><span class="status-pill ${result.ok&&!clarityStale(result) ? 'status-pill--good' : 'status-pill--warn'}">${result.ok ? clarityStale(result)?'ESKİ VERİ':result.payload.cached?'ÖNBELLEK':'BAĞLI' : escapeHtml(clarityFailureLabel(result.payload.code))}</span></div><div class="quality-lines"><div class="quality-line"><span>Oturum · 24s</span><strong>${result.ok ? number(sessions) : '—'}</strong></div><div class="quality-line"><span>Tekil ziyaretçi · 24s</span><strong>${result.ok ? number(visitors) : '—'}</strong></div><div class="quality-line"><span>Durum</span><strong>${result.ok ? clarityStale(result)?escapeHtml('Son başarılı veri · '+(result.payload.generatedAt?new Date(result.payload.generatedAt).toLocaleString('tr-TR'):'tarih yok')+' · '+clarityReason(result.payload)):'Clarity API verisi alındı' : escapeHtml(clarityReason(result.payload))}</strong></div></div></article>`;
    }).join('');
  } catch (error) {
    if (clarityState) { clarityState.textContent = 'Clarity · API kullanılamıyor'; clarityState.classList.add('is-warning'); }
    if (clarityStatus) clarityStatus.textContent = 'Clarity verisi alınamadı';
    if (claritySiteGrid) claritySiteGrid.textContent = 'Clarity verisi alınamadı.';
  } finally { if (clarityState) clarityState.dataset.loading = 'false'; }
}
let ga4LoadPromise;
function loadGa4() {
  if (ga4LoadPromise) return ga4LoadPromise;
  ga4LoadPromise = (async () => {
    const sites = [];
    for (const [key, name] of claritySites) {
      try {
        const response = await fetch(`/api/ga4?site=${encodeURIComponent(key)}`, {signal:AbortSignal.timeout(15000)});
        const payload = await response.json();
        if (!response.ok || payload.ok !== true || payload.configured === false) throw new Error(payload.reason || 'GA4 raporu alınamadı');
        const site = (payload.sites || []).find(item => item.key === key);
        if (!site || (site.connected && !site.periods)) throw new Error('GA4 mülk raporu eksik');
        sites.push(site);
      } catch (error) {
        sites.push({key, name, connected:false, reason:error instanceof Error ? error.message : 'GA4 raporu alınamadı'});
      }
    }
    const data = {ok:true,configured:true,source:'GA4',generatedAt:new Date().toISOString(),connectedCount:sites.filter(site=>site.connected).length,sites};
    snapshots.ga4 = {data,cached:false};
    window.dispatchEvent?.(new CustomEvent('cansu:workspace-report',{detail:{key:'ga4',data:snapshots.ga4}}));
    const status = { fresh: sites.filter(site => site.connected && !site.stale).length, stale: sites.filter(site => site.connected && site.stale).length };
    window.cansuGa4Status = status;
    window.dispatchEvent?.(new CustomEvent('cansu:ga4-status', {detail: status}));
    renderGa4Overview(data);
    render();
  })().finally(() => { ga4LoadPromise = undefined; });
  return ga4LoadPromise;
}
// The dashboard owns explicit manual refresh; no startup export.
export async function refreshPortfolioReports(kind){
  if(kind==='manual'&&!clarityInFlight)clarityLoadPromise=undefined;
  await Promise.allSettled([loadGa4(),loadAllClaritySites()]);
  if(source.value==='clarity')await loadClarity();
}
period.addEventListener('change', render);
search.addEventListener('change', render);
