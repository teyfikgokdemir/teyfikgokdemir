// Network-only public-navigation PWA. No CacheStorage, background sync, queued requests or analytics.
const messages={
tr:['İnternet bağlantısı yok','Güncel içerikleri görmek için yeniden bağlanın. Bu ekrandan istek gönderilemez.','Ana sayfaya dön'],
en:['No internet connection','Reconnect to view current content. Requests cannot be sent from this screen.','Return to home'],
ru:['Нет подключения к интернету','Подключитесь снова, чтобы увидеть актуальный контент. Отправить запрос с этого экрана невозможно.','На главную'],
fa:['اتصال اینترنت برقرار نیست','برای مشاهده محتوای به‌روز دوباره متصل شوید. ارسال درخواست از این صفحه امکان‌پذیر نیست.','بازگشت به صفحه اصلی'],
mk:['Нема интернет-врска','Поврзете се повторно за тековни информации. Од овој екран не може да испраќате барања.','Назад кон почетната страница'],
sr:['Nema internet veze','Ponovo se povežite za aktuelni sadržaj. Zahtevi se ne mogu poslati sa ovog ekrana.','Povratak na početnu'],
sq:['Nuk ka lidhje me internetin','Rilidhuni për të parë përmbajtjen aktuale. Kërkesat nuk mund të dërgohen nga ky ekran.','Kthehu në faqen kryesore'],
zh:['无网络连接','请重新连接网络以查看最新内容。无法在此页面发送请求。','返回首页'],
vi:['Không có kết nối Internet','Kết nối lại để xem nội dung mới nhất. Không thể gửi yêu cầu từ màn hình này.','Về trang chủ']
};
const publicRoutes=/^(?:blog(?:\/[\p{L}\p{N}-]+)?|privacy-policy|terms|kvkk|ai-search-visibility|yapay-zeka-arama-gorunurlugu|مشاهده-پذیری-در-جستجوی-هوش-مصنوعی|vidlivost-vo-ai-prebaruvanje|vidljivost-u-ai-pretrazi|dukshmeria-ne-kerkimin-ai|stratejik-dijital-donusum-teklifi)?$/u;
self.addEventListener('activate',e=>e.waitUntil(self.clients.claim()));
function offline(lang){
 const [title,copy,label]=messages[lang],home=lang==='tr'?'/':'/'+lang+'/',dir=lang==='fa'?'rtl':'ltr';
 return new Response('<!doctype html><html lang="'+lang+'" dir="'+dir+'"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex"><title>'+title+' | Teyfik Gökdemir</title><style>body{margin:0;min-height:100vh;display:grid;place-items:center;background:#211c18;color:#f3eee6;font:16px system-ui}main{max-width:32rem;padding:2rem}strong{color:#d78263;letter-spacing:.08em}h1{font-size:clamp(1.8rem,6vw,2.7rem)}p{line-height:1.6}a{display:inline-block;padding:.8rem 1.2rem;background:#f3eee6;color:#211c18;border-radius:6px;text-decoration:none}</style></head><body><main><strong>TEYFİK GÖKDEMİR</strong><h1>'+title+'</h1><p>'+copy+'</p><a href="'+home+'">'+label+'</a></main></body></html>',{status:503,headers:{'Content-Type':'text/html; charset=utf-8','Cache-Control':'no-store','X-Robots-Tag':'noindex','Content-Security-Policy':"default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'"}});
}
self.addEventListener('fetch',e=>{
 const r=e.request;if(r.method!=='GET'||r.mode!=='navigate')return;
 const u=new URL(r.url);if(u.origin!==self.location.origin||u.search||/%(?:2f|5c)/i.test(u.pathname))return;
 let p;try{p=decodeURIComponent(u.pathname).replace(/^\//,'').replace(/\/$/,'').split('/')}catch{return}
 const lang=Object.hasOwn(messages,p[0])?p.shift():'tr';
 if(!publicRoutes.test(p.join('/')))return;
 e.respondWith(fetch(r).catch(()=>offline(lang)));
});
