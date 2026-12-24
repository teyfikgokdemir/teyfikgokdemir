import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readFile, mkdtemp, mkdir, writeFile, rm, readdir, copyFile } from 'node:fs/promises';
import { resolve, dirname, join } from 'node:path';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';
import { createHash } from 'node:crypto';
import { execFileSync, spawnSync } from 'node:child_process';

const pkg=resolve(dirname(fileURLToPath(import.meta.url)),'..');
const repo=resolve(pkg,'../..');
const read=(root,path)=>readFile(join(root,path),'utf8');
const output=path=>read(pkg,'dist/'+path);
const source=path=>read(repo,path);
const sha=text=>createHash('sha256').update(text).digest('hex');
const scripts=text=>[...text.matchAll(/<script>([\s\S]*?)<\/script>/g)].map(x=>x[1]);
const styles=text=>[...text.matchAll(/<style(?: is:global)?>([\s\S]*?)<\/style>/g)].map(x=>x[1]);
const manifest=JSON.parse(await read(pkg,'build-manifest.json'));

test('independent lock: no production npm libraries or Astro/SVGO', async()=>{
  const lock=JSON.parse(await read(pkg,'package-lock.json'));
  assert.deepEqual(Object.keys(lock.packages).sort(),['','node_modules/playwright-core']);
  assert.equal(lock.packages['node_modules/playwright-core'].dev,true);
  assert.equal(lock.packages['node_modules/playwright-core'].version,'1.65.0');
  assert(!lock.packages[''].dependencies);
});
test('every source and emitted artifact digest is verified; manifest not public',async()=>{
  for(const [name,digest] of Object.entries(manifest.sources))assert.equal(sha(await source(name)),digest,name);
  for(const [name,digest] of Object.entries(manifest.outputs))assert.equal(sha(await output(name)),digest,name);
  assert.equal(Object.keys(manifest.sources).length,12);
  assert.equal(Object.keys(manifest.outputs).length,19);
  assert(!Object.keys(manifest.outputs).some(name=>name.includes('manifest')));
  const list=async(root)=> (await Promise.all((await readdir(root,{withFileTypes:true})).map(async e=>e.isDirectory()?(await list(join(root,e.name))).map(p=>e.name+'/'+p):[e.name]))).flat();
  assert.deepEqual((await list(join(pkg,'dist'))).sort(),Object.keys(manifest.outputs).sort());
});
test('all approved original browser algorithms unchanged except held Google enrollment and OTP error text',async()=>{
  const main=await source('src/pages/cansu.astro');
  let expected=scripts(main)[1].replace(`<a class="seo-connect" href="/api/gsc/start?analytics=1"><i class="fa-brands fa-google"></i> GA4 + Search Console'u Yeniden Bağla</a>`,`<span class="seo-connect" aria-disabled="true">Bağlantı yenileme güvenlik incelemesi bekliyor; mevcut bağlı raporlar kullanılmaya devam eder.</span>`);
  assert.equal(await output('cansu-assets/dashboard.js'),expected);
  assert.equal(await output('cansu-assets/dashboard.css'),styles(main)[0]);
  for(const [from,to] of [['src/scripts/cansu-portfolio.js','portfolio.js'],['src/scripts/cansu-bing.js','bing.js'],['src/scripts/cansu-social-sources.mjs','social-sources.mjs']])assert.equal(await output('cansu-assets/'+to),await source(from));
  for(const name of ['cansu-source-beacon.js','cansu-umami-loader.js','cansu-events.js'])assert.equal(await output(name),await source('public/'+name));
  const login=await source('src/pages/login.astro');
  const expectedLogin=scripts(login)[0].replace("if(r.ok){location.replace('/');return;}status.textContent='Kod geçersiz, kullanılmış veya süresi dolmuş.';","if(r.ok){location.replace('/');return;}status.textContent=r.status===429?'Çok fazla doğrulama denemesi. 10 dakika sonra tekrar deneyin.':r.status===503?'Doğrulama geçici olarak kullanılamıyor. Lütfen daha sonra tekrar deneyin.':'Kod geçersiz, kullanılmış veya süresi dolmuş.';");
  assert.equal(await output('cansu-assets/login.js'),expectedLogin);
  assert.equal(await output('cansu-assets/login.css'),styles(login)[0]);
  assert(!expected.includes('href="/api/gsc/start'));
});
test('all eleven independent views, login and protected route coverage present',async()=>{
  const html=await output('cansu/index.html'), login=await output('login/index.html');
  assert.deepEqual([...html.matchAll(/data-tab="([^"]+)"/g)].map(x=>x[1]),['overview','umami','ga4','seo','yandex','bing','clarity','cloudflare','social','traffic','health']);
  for(const marker of ['data-ga4-geo-pages','data-cansu-social-panel','d1-pages-card','d1-countries-card','mobile-view-select','yandex-refresh','bing-refresh','portfolio-ga4-connect','clarity-source-panel'])assert(html.includes(marker),marker);
  assert(!html.includes('href="/api/gsc/start'));
  assert(html.includes('Google bağlantı yenilemesi bekliyor'));
  for(const page of [html,login]){
    assert.match(page,/<meta name="robots" content="noindex, ?nofollow">/);
    for(const [,asset] of page.matchAll(/(?:src|href)="\/cansu-assets\/([^"]+)"/g)) assert(await output('cansu-assets/'+asset));
    assert(!/<(?:Ga4GeoPagePanel|BingWebmasterPanel|SocialMediaPanel)\s*\/>/.test(page));
  }
  for(const path of ['login.js','login.css'])assert(login.includes('/cansu-assets/'+path));
  assert.deepEqual(JSON.parse(await output('_routes.json')),{version:1,include:['/*'],exclude:[]});
  assert.equal(await output('robots.txt'),'User-agent: *\nDisallow: /\n');
  const headers=await output('_headers');
  assert.match(headers,/X-Frame-Options: DENY/);
  assert.match(headers,/Cache-Control: private, no-store/);
  assert.match(headers,/X-Robots-Tag: noindex, nofollow/);
  assert.match(await output('cansu-assets/ga4-geo.css'),/\[data-ga4-geo-pages\] table/);
  assert.match(await output('cansu-assets/social.css'),/\[data-cansu-social-panel\] table/);
});
test('all emitted JavaScript parses under pinned Node and output is deterministic',async()=>{
  for(const name of Object.keys(manifest.outputs).filter(x=>/\.(?:js|mjs)$/.test(x)))execFileSync(process.execPath,['--check',join(pkg,'dist',name)],{stdio:'pipe'});
  execFileSync(process.execPath,[join(pkg,'build.mjs')],{stdio:'pipe'});
  assert.deepEqual(JSON.parse(await read(pkg,'build-manifest.json')),manifest);
});
test('unknown template fails closed: no partial output',async()=>{
  const temp=await mkdtemp(join(tmpdir(),'cansu-standalone-contract-'));
  try{
    const dest=join(temp,'packages/cansu-dashboard');
    await mkdir(dest,{recursive:true});
    await copyFile(join(pkg,'build.mjs'),join(dest,'build.mjs'));
    for(const name of Object.keys(manifest.sources)){
      const path=join(temp,name);await mkdir(dirname(path),{recursive:true});
      const text=await source(name);
      await writeFile(path,name==='src/pages/cansu.astro'?text.replace('</body>','<UnsupportedTemplate />\n</body>'):text);
    }
    const r=spawnSync(process.execPath,[join(dest,'build.mjs')],{encoding:'utf8'});
    assert.notEqual(r.status,0);assert.match(r.stderr,/unsupported dynamic template/);
    await assert.rejects(readdir(join(dest,'dist')),error=>error.code==='ENOENT');
  }finally{await rm(temp,{recursive:true,force:true});}
});
