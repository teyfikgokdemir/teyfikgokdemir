import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {readFile} from 'node:fs/promises';
import {resolve,extname,sep} from 'node:path';
import {createRequire} from 'node:module';
const {chromium,webkit}=createRequire(import.meta.url)('playwright-core');
const dist=resolve('dist');
const mime={'.html':'text/html; charset=utf-8','.css':'text/css','.js':'application/javascript','.webmanifest':'application/manifest+json','.png':'image/png','.webp':'image/webp','.svg':'image/svg+xml','.woff2':'font/woff2'};
const disconnectedPaths=new Set();
const server=createServer(async(req,res)=>{
 try {
  const p=decodeURIComponent(new URL(req.url,'http://localhost').pathname);
  if(disconnectedPaths.has(p)){req.socket.destroy();return;}
  const file=resolve(dist,'.'+p+(p.endsWith('/')?'index.html':''));
  if(!file.startsWith(dist+sep)){res.writeHead(403);res.end();return;}
  const bytes=await readFile(file);
  res.writeHead(200,{'Content-Type':mime[extname(file)]||'application/octet-stream','Cache-Control':'no-store'});res.end(bytes);
 }catch {res.writeHead(404);res.end();}
});
await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
const origin='http://127.0.0.1:'+server.address().port;
try {
 for(const [name,engine] of [['chromium',chromium],['webkit',webkit]]){
  const browser=await engine.launch();
  try {
   const context=await browser.newContext({viewport:{width:390,height:844},isMobile:true,hasTouch:true});
   await context.route('**/*',r=>r.request().url().startsWith(origin+'/')?r.continue():r.abort());
   const page=await context.newPage();
   const res=await page.goto(origin+'/',{waitUntil:'domcontentloaded'});assert.equal(res.status(),200);
   await page.evaluate(()=>navigator.serviceWorker.ready);
   await page.waitForFunction(()=>!!navigator.serviceWorker.controller,{},{timeout:15000});
   assert.equal(await page.locator('link[rel="manifest"]').count(),1);
   assert.equal(await page.locator('link[rel="apple-touch-icon"]').count(),1);
   for(const asset of ['/site.webmanifest','/pwa/personal-192.png','/pwa/personal-512.png','/pwa/personal-180.png']){
    assert.equal((await context.request.get(origin+asset)).status(),200,asset);
   }
   if(name==='chromium'){
    const cdp=await context.newCDPSession(page);
    const errors=await cdp.send('Page.getInstallabilityErrors');
    assert.deepEqual(errors.installabilityErrors,[],JSON.stringify(errors));
   }
   // WebKit's offline emulation produced an internal navigation error in CI.
   // Independently exercise the same worker network-failure path by closing the local socket.
   if(name==='chromium') await context.setOffline(true);
   else {disconnectedPaths.add('/fa/blog/');disconnectedPaths.add('/blog/');}
   for(const [path,copy] of [['/fa/blog/','اتصال اینترنت برقرار نیست'],['/blog/','İnternet bağlantısı yok']]){
    const offline=await page.goto(origin+path);assert.equal(offline.status(),503);assert.equal(await page.locator('h1').innerText(),copy);assert.equal(await page.locator('form').count(),0);
   }
   if(name==='chromium') await context.setOffline(false);
   disconnectedPaths.clear();
   assert.equal((await page.goto(origin+'/vi/',{waitUntil:'domcontentloaded'})).status(),200);
   assert.deepEqual(await page.evaluate(()=>caches.keys()),[]);
   console.log(name+': service worker control, icons, FA/TR '+(name==='chromium'?'offline emulation':'server disconnect')+' no-data safety and online recovery PASS');
   await context.close();
  } finally {await browser.close();}
 }
} finally {server.close();}
