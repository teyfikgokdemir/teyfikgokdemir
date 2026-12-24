import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { resolve, extname } from 'node:path';
import { chromium } from 'playwright-core';

const executablePath=[process.env.CANSU_CHROMIUM_PATH,'/usr/bin/chromium','/usr/bin/chromium-browser','/usr/bin/google-chrome','/usr/bin/google-chrome-stable'].find(path=>path&&existsSync(path));
if(!executablePath)throw new Error('Chrome/Chromium executable not found');
const origin='https://login-fixture.invalid';
const browser=await chromium.launch({executablePath,headless:true,args:['--no-sandbox']});
try {
  for(const width of [320,390,768,1440]){
    const page=await browser.newPage({viewport:{width,height:900}});
    const calls=[],errors=[];
    let sendAttempts=0, verifyAttempts=0;
    page.on('pageerror',e=>errors.push(e.message));
    await page.route('**/*',async route=>{
      const request=route.request(),url=new URL(request.url());
      if(url.origin!==origin)return route.abort();
      if(url.pathname.startsWith('/api/')){
        calls.push({path:url.pathname,method:request.method(),query:url.search});
        if(url.pathname==='/api/access/request' && request.method()==='GET')return route.fulfill({status:200,json:{ok:true,whatsapp:true}});
        if(url.pathname==='/api/access/request' && request.method()==='POST'){
          sendAttempts++;
          return route.fulfill({status:sendAttempts===1?429:200,json:{ok:sendAttempts!==1}});
        }
        if(url.pathname==='/api/access/verify'&&request.method()==='POST'){
          assert.equal(request.postDataJSON().code,'000000'); // artificial fixture only
          verifyAttempts++;
          return route.fulfill({status:verifyAttempts===1?429:200,json:{ok:verifyAttempts!==1}});
        }
        return route.fulfill({status:404,json:{ok:false}});
      }
      if(url.pathname==='/')return route.fulfill({status:200,contentType:'text/html',body:'<!doctype html><title>Signed-in fixture</title>'});
      const path=url.pathname==='/login/'?'login/index.html':url.pathname.replace(/^\//,'');
      const type={'.html':'text/html','.js':'text/javascript','.css':'text/css'}[extname(path)]||'application/octet-stream';
      try{return route.fulfill({status:200,contentType:type,body:await readFile(resolve('dist',path))});}catch{return route.fulfill({status:404});}
    });
    await page.goto(origin+'/login/');
    await page.locator('#whatsapp').waitFor({state:'visible'});
    assert.equal(await page.locator('#verify').isVisible(),false);
    await page.locator('#request').click();
    await page.waitForFunction(()=>document.getElementById('status')?.textContent.includes('Talep sınırına'));
    assert.equal(await page.locator('#verify').isVisible(),false);
    await page.locator('#request').click();
    await page.locator('#verify').waitFor({state:'visible'});
    await page.locator('#code').fill('123');
    await page.locator('#verify button').click();
    assert.equal(calls.filter(x=>x.path==='/api/access/verify').length,0);
    await page.locator('#code').fill('000000');
    await page.locator('#verify button').click();
    await page.waitForFunction(()=>document.getElementById('status')?.textContent.includes('Çok fazla doğrulama denemesi'));
    await Promise.all([page.waitForURL(origin+'/'),page.locator('#verify button').click()]);
    assert.equal(calls.filter(x=>x.path==='/api/access/verify').length,2);
    assert.equal(calls.filter(x=>x.path==='/api/access/request'&&x.method==='POST'&&x.query==='?channel=email').length,2);
    assert.deepEqual(errors,[]);
    await page.close();
    console.log('PASS isolated login behavior '+width+'px');
  }
} finally { await browser.close(); }
