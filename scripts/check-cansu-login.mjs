import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { readFile, mkdir } from 'node:fs/promises';
import { resolve } from 'node:path';
import { chromium } from 'playwright-core';

const executablePath=[process.env.CANSU_CHROMIUM_PATH,'/usr/bin/chromium','/usr/bin/chromium-browser','/usr/bin/google-chrome','/usr/bin/google-chrome-stable'].find(path=>path&&existsSync(path));
assert.ok(executablePath,'Chrome/Chromium executable required');
const login=['dist/login/index.html','dist/login.html'].find(existsSync);
assert.ok(login,'Built login page required');
const html=await readFile(login,'utf8');
const base='https://cansu-fixture.invalid';
const browser=await chromium.launch({executablePath,headless:true,args:['--no-sandbox']});
try{
  for(const width of [320,390,768,1440]){
    const page=await browser.newPage({viewport:{width,height:850}});
    let sends=0,attempts=[],failSend=true,failNetwork=false;
    const errors=[];
    page.on('pageerror',e=>errors.push(e.message));
    await page.route('**/*',async route=>{
      const req=route.request(),url=new URL(req.url());
      if(url.origin!==base)return route.abort();
      if(url.pathname==='/login')return route.fulfill({contentType:'text/html',body:html});
      if(url.pathname==='/api/access/request'){
        if(req.method()==='GET')return route.fulfill({json:{whatsapp:width!==320}});
        sends++;
        if(failSend){failSend=false;return route.fulfill({status:429,json:{ok:false}});}
        return route.fulfill({json:{ok:true,expiresIn:600}});
      }
      if(url.pathname==='/api/access/verify'){
        const value=req.postDataJSON().code; attempts.push(value);
        await new Promise(r=>setTimeout(r,100));
        if(failNetwork){failNetwork=false;return route.abort('failed');}
        return route.fulfill({status:value==='654321'?200:401,json:{ok:value==='654321'}});
      }
      if(url.pathname==='/')return route.fulfill({contentType:'text/html',body:'<h1>Fixture dashboard</h1>'});
      return route.fulfill({status:404,body:''});
    });
    await page.goto(base+'/login');
    assert.equal(await page.locator('#verify').isVisible(),false);
    if(width===320)assert.equal(await page.locator('#whatsapp').isVisible(),false);
    else await page.locator('#whatsapp').waitFor({state:'visible'});
    assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
    if(process.env.CANSU_PREVIEW_DIR){
      await mkdir(process.env.CANSU_PREVIEW_DIR,{recursive:true});
      await page.screenshot({path:resolve(process.env.CANSU_PREVIEW_DIR,'login-'+width+'.png')});
    }
    await page.locator('#request').click();
    await page.waitForFunction(()=>document.querySelector('#status').textContent.includes('Talep sınırına'));
    assert.equal(await page.locator('#verify').isVisible(),false);
    await page.locator(width===320?'#request':'#whatsapp').click();
    const field=page.locator('#code');
    await field.waitFor();
    assert.equal(await field.evaluate(el=>document.activeElement===el),true);
    assert.equal(await field.getAttribute('autocomplete'),'one-time-code');
    await field.fill('12345');
    await page.waitForTimeout(80);
    assert.equal(attempts.length,0);
    await field.fill('1234567');
    await page.waitForTimeout(80);
    assert.equal(attempts.length,0);
    await field.fill('111111');
    await page.waitForFunction(()=>document.querySelector('#code').disabled);
    await page.evaluate(()=>document.querySelector('#verify').dispatchEvent(new Event('submit',{bubbles:true,cancelable:true})));
    await page.waitForFunction(()=>document.querySelector('#status').textContent.includes('Kod geçersiz'));
    assert.deepEqual(attempts,['111111']);
    assert.equal(await field.inputValue(),'');
    failNetwork=true;
    await field.fill('654321');
    await page.waitForFunction(()=>document.querySelector('#status').textContent.includes('Bağlantı kurulamadı'));
    assert.equal(await field.inputValue(),'');
    assert.equal(await page.locator('#verify button').count(),0);
    await Promise.all([page.waitForURL(base+'/'),field.fill('654321')]);
    assert.deepEqual(attempts,['111111','654321','654321']);
    assert.equal(sends,2);
    assert.deepEqual(errors,[]);
    await page.close();

    const auto=await browser.newPage({viewport:{width,height:850}});
    let lastPosts=0;
    await auto.route('**/*',async route=>{
      const url=new URL(route.request().url());
      if(url.origin!==base)return route.abort();
      if(url.pathname==='/login')return route.fulfill({contentType:'text/html',body:html});
      if(url.pathname==='/api/access/request')return route.fulfill({json:{ok:true,whatsapp:false}});
      if(url.pathname==='/api/access/verify'){
        assert.equal(route.request().postDataJSON().code,'654321');
        lastPosts++;return route.fulfill({json:{ok:true}});
      }
      if(url.pathname==='/')return route.fulfill({contentType:'text/html',body:'Fixture dashboard'});
      return route.fulfill({status:404,body:''});
    });
    await auto.goto(base+'/login');
    await auto.locator('#request').click();
    await auto.locator('#code').fill('65432');
    await Promise.all([auto.waitForURL(base+'/'),auto.locator('#code').press('1')]);
    assert.equal(lastPosts,1,'Sixth digit submits exactly once without button');
    await auto.close();
    console.log('PASS Cansu login auto-code and responsive layout at '+width+'px');
  }
}finally{await browser.close();}
