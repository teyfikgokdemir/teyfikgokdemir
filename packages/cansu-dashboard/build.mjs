// Dependency-free, deliberately narrow source emitter for Cansu's approved Astro templates.
import { readFile, writeFile, mkdir, mkdtemp, rename, rm } from 'node:fs/promises';
import { resolve, dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createHash } from 'node:crypto';
import { stripTypeScriptTypes } from 'node:module';
import assert from 'node:assert/strict';

const packageRoot = dirname(fileURLToPath(import.meta.url));
const repoRoot = resolve(packageRoot, '../..');
const sources = {};
const emitted = new Map();
const sha = value => createHash('sha256').update(value).digest('hex');
const read = async path => {
  const bytes = await readFile(join(repoRoot, path), 'utf8');
  sources[path] = sha(bytes);
  return bytes;
};
const put = (name, value) => {
  assert(!emitted.has(name), 'Duplicate output: '+name);
  emitted.set(name, value);
};
const replaceOnce = (text, needle, replacement) => {
  const first = text.indexOf(needle);
  assert(first !== -1 && text.indexOf(needle, first + needle.length) === -1, 'Missing or ambiguous source marker: '+needle.slice(0,80));
  return text.slice(0,first)+replacement+text.slice(first+needle.length);
};
const escape = text => text.replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;');
const splitFrontmatter = text => {
  if (!text.startsWith('---\n')) return {front:'',body:text};
  const match = /^---\n([\s\S]*?)\n?---\n/.exec(text);
  assert(match, 'Malformed source frontmatter');
  return {front:match[1].trim(),body:text.slice(match[0].length)};
};
const removeBlock = (text, tag, attr='') => {
  const open = '<'+tag+attr+'>', end = '</'+tag+'>';
  const start = text.indexOf(open), stop = text.indexOf(end,start);
  assert(start >= 0 && stop >= 0, 'Missing source '+tag+' block');
  return { content:text.slice(start+open.length,stop), before:text.slice(0,start), after:text.slice(stop+end.length)};
};
const moduleTag = file => '<script type="module" src="/cansu-assets/'+file+'"></script>';
const styleTag = file => '<link rel="stylesheet" href="/cansu-assets/'+file+'">';
const noUnknownTemplate = (html,label) => {
  const markup=html.replace(/<!--[\s\S]*?-->/g,'');
  assert(!/[{}]|<[A-Z][A-Za-z0-9]*(?:\s|\/|>)/.test(markup),label+': unsupported dynamic template left in HTML');
  assert(!/<script(?!\s+type="module"\s+src="\/cansu-assets\/)/i.test(markup),label+': unexpected inline script');
  assert(!/<style(?:\s|>)/i.test(markup),label+': unexpected inline style');
};
// The original component styles are scoped by Astro. This emitter only accepts
// the simple rule syntax used by these two components, recurses into @media,
// and scopes selectors to the actual component root. It rejects new syntax.
function scopeCss(css, scope) {
  let rest=css.trim(), output='';
  while(rest) {
    const at=rest.indexOf('{');
    assert(at>0,'Malformed scoped CSS');
    const sel=rest.slice(0,at).trim();
    let level=1,i=at+1;
    while(i<rest.length && level) {
      if(rest[i]==='{')level++;
      else if(rest[i]==='}')level--;
      i++;
    }
    assert(level===0,'Unclosed scoped CSS');
    const content=rest.slice(at+1,i-1);
    if(sel.startsWith('@media')) {
      assert(/^@media\s*\(\s*max-width:\s*\d+px\s*\)$/.test(sel),'Unsupported scoped media rule');
      output+=sel+'{'+scopeCss(content,scope)+'}\n';
    } else {
      assert(!/[{}@]/.test(content), 'Unsupported scoped declaration');
      const selectors=sel.split(',').map(v=>{
        const clean=v.trim();
        assert(/^(?:[.#]?[a-zA-Z][\w-]*)(?:\s+[.#]?[a-zA-Z][\w-]*)*$/.test(clean),'Unsupported scoped selector: '+clean);
        return scope+' '+clean;
      });
      output+=selectors.join(', ')+'{'+content+'}\n';
    }
    rest=rest.slice(i).trim();
  }
  return output;
}
async function main() {
  const page=splitFrontmatter(await read('src/pages/cansu.astro'));
  const constant = name => {
    const match=new RegExp("^const "+name+" = '([^'\\\\]*)';$","m").exec(page.front);
    assert(match,'Unsupported frontmatter constant: '+name);
    return match[1];
  };
  const expectedImports=[
    "import BingWebmasterPanel from '../components/cansu/BingWebmasterPanel.astro';",
    "import SocialMediaPanel from '../components/cansu/SocialMediaPanel.astro';",
    "import Ga4GeoPagePanel from '../components/cansu/Ga4GeoPagePanel.astro';",
  ];
  const names=['title','description','canonical'];
  assert.deepEqual(page.front.split('\n').map(s=>s.trim()).filter(Boolean),[...expectedImports,...names.map(n=>"const "+n+" = '"+constant(n)+"';")]);
  let html=replaceOnce(page.body,'<title>{title}</title>','<title>'+escape(constant('title'))+'</title>');
  html=replaceOnce(html,'content={description}','content="'+escape(constant('description'))+'"');
  html=replaceOnce(html,'href={canonical}','href="'+escape(constant('canonical'))+'"');
  const style=removeBlock(html,'style',' is:global');
  put('cansu-assets/dashboard.css',style.content);
  html=style.before+styleTag('dashboard.css')+style.after;
  html=replaceOnce(html,"<script>import '../scripts/cansu-portfolio.js';</script>",moduleTag('portfolio.js'));
  const dashboard=removeBlock(html,'script');
  // Independent backend deliberately holds NEW Google OAuth enrollment until
  // the old refresh-token exchange is replaced; existing report reads stay.
  const heldGoogle='Bağlantı yenileme güvenlik incelemesi bekliyor; mevcut bağlı raporlar kullanılmaya devam eder.';
  const dashboardCode=replaceOnce(dashboard.content,`<a class="seo-connect" href="/api/gsc/start?analytics=1"><i class="fa-brands fa-google"></i> GA4 + Search Console'u Yeniden Bağla</a>`,`<span class="seo-connect" aria-disabled="true">${heldGoogle}</span>`);
  put('cansu-assets/dashboard.js',dashboardCode);
  html=dashboard.before+moduleTag('dashboard.js')+dashboard.after;
  html=replaceOnce(html,'<a id="pipe-google-action" class="badge badge--warn" href="/api/gsc/start?analytics=1" style="text-decoration:none;">YENİLE</a>','<span id="pipe-google-action" class="badge badge--warn" title="'+heldGoogle+'">KONTROL</span>');
  html=replaceOnce(html,'<a id="portfolio-ga4-connect" class="seo-connect" href="/api/gsc/start?analytics=1"><i class="fa-brands fa-google"></i> GA4 bağlantısını yenile</a>','<span id="portfolio-ga4-connect" class="seo-connect" aria-disabled="true" title="'+heldGoogle+'">Google bağlantı yenilemesi bekliyor</span>');
  put('cansu-assets/portfolio.js',await read('src/scripts/cansu-portfolio.js'));
  put('cansu-assets/bing.js',await read('src/scripts/cansu-bing.js'));
  put('cansu-assets/social-sources.mjs',await read('src/scripts/cansu-social-sources.mjs'));

  const bing=splitFrontmatter(await read('src/components/cansu/BingWebmasterPanel.astro'));
  assert.equal(bing.front,'');
  const bingScript=removeBlock(bing.body,'script');
  assert.equal(bingScript.content.trim(),"import '../../scripts/cansu-bing.js';");
  html=replaceOnce(html,'<BingWebmasterPanel />',bingScript.before+moduleTag('bing.js')+bingScript.after);

  for(const [name,filename,scope] of [
    ['Ga4GeoPagePanel','ga4-geo','[data-ga4-geo-pages]'],
    ['SocialMediaPanel','social','[data-cansu-social-panel]']
  ]) {
    const part=splitFrontmatter(await read('src/components/cansu/'+name+'.astro'));
    assert.equal(part.front,'');
    const css=removeBlock(part.body,'style');
    const script=removeBlock(css.before+css.after,'script');
    let markup=script.before+moduleTag(filename+'.js')+script.after;
    if(name==='SocialMediaPanel') {
      const expression=/\{\['Instagram','Facebook','LinkedIn'\]\.map\(name => \(\s*([\s\S]*?)\s*\)\)\}/;
      const match=expression.exec(markup);
      assert(match && (match[1].match(/\{name\}/g)||[]).length===1,'Unsupported social template');
      markup=replaceOnce(markup,match[0],['Instagram','Facebook','LinkedIn'].map(name=>match[1].replace('{name}',name)).join('\n'));
    }
    let code=script.content;
    if(name==='SocialMediaPanel')code=replaceOnce(code,"from '../../scripts/cansu-social-sources.mjs'","from './social-sources.mjs'");
    // Built-in Node strip-only mode: no executable template evaluation, no npm transpiler.
    put('cansu-assets/'+filename+'.js',stripTypeScriptTypes(code,{mode:'strip'}));
    put('cansu-assets/'+filename+'.css',scopeCss(css.content,scope));
    html=replaceOnce(html,'<'+name+' />',markup);
  }
  html=replaceOnce(html,styleTag('dashboard.css'),styleTag('ga4-geo.css')+'\n'+styleTag('social.css')+'\n'+styleTag('dashboard.css'));
  noUnknownTemplate(html,'Cansu dashboard');
  assert.equal((html.match(/data-tab="/g)||[]).length,11);
  assert.equal((html.match(/<script type="module"/g)||[]).length,5);
  put('cansu/index.html',html);

  const login=splitFrontmatter(await read('src/pages/login.astro'));
  const loginTitle=/^const title='([^'\\\\]*)';$/.exec(login.front);
  assert(loginTitle,'Unsupported login frontmatter');
  let loginHtml=replaceOnce(login.body,'{title}',escape(loginTitle[1]));
  const loginStyle=removeBlock(loginHtml,'style');
  put('cansu-assets/login.css',loginStyle.content);
  loginHtml=loginStyle.before+styleTag('login.css')+loginStyle.after;
  const loginScript=removeBlock(loginHtml,'script');
  const loginCode=replaceOnce(loginScript.content,"if(r.ok){location.replace('/');return;}status.textContent='Kod geçersiz, kullanılmış veya süresi dolmuş.';","if(r.ok){location.replace('/');return;}status.textContent=r.status===429?'Çok fazla doğrulama denemesi. 10 dakika sonra tekrar deneyin.':r.status===503?'Doğrulama geçici olarak kullanılamıyor. Lütfen daha sonra tekrar deneyin.':'Kod geçersiz, kullanılmış veya süresi dolmuş.';");
  put('cansu-assets/login.js',loginCode);
  loginHtml=loginScript.before+moduleTag('login.js')+loginScript.after;
  noUnknownTemplate(loginHtml,'Cansu login');
  put('login/index.html',loginHtml);

  for (const name of ['cansu-source-beacon.js','cansu-umami-loader.js','cansu-events.js']) {
    put(name,await read('public/'+name));
  }
  // Maintain the existing global security headers. The independent app is
  // private, so add explicit no-store/noindex for dashboard and login HTML.
  let headers=await read('public/_headers');
  assert(headers.startsWith('/*\n') && headers.includes('X-Frame-Options: DENY'));
  const globalHeaders=headers.split(/\n\s*\n/)[0];
  put('_headers',globalHeaders+'\n\n/cansu/*\n  Cache-Control: private, no-store\n  X-Robots-Tag: noindex, nofollow\n\n/login/*\n  Cache-Control: private, no-store\n  X-Robots-Tag: noindex, nofollow\n\n/\n  Cache-Control: private, no-store\n  X-Robots-Tag: noindex, nofollow\n\n/cansu-assets/*\n  Cache-Control: private, no-store\n  X-Robots-Tag: noindex, nofollow\n');
  put('robots.txt','User-agent: *\nDisallow: /\n');
  // Every request must execute middleware; no asset-path auth bypass.
  put('_routes.json',JSON.stringify({version:1,include:['/*'],exclude:[]},null,2)+'\n');

  // A manifest is generated outside the deployable public directory to verify
  // source parity and deterministic builds without exposing repo paths publicly.
  const manifest={schema:1,sources,outputs:Object.fromEntries([...emitted].map(([k,v])=>[k,sha(v)]))};
  const temp=await mkdtemp(join(packageRoot,'.dist-'));
  try{
    for(const [name,value] of emitted){
      const path=join(temp,name);
      await mkdir(dirname(path),{recursive:true});
      await writeFile(path,value,'utf8');
    }
    const target=join(packageRoot,'dist');
    await rm(target,{recursive:true,force:true});
    await rename(temp,target);
    await writeFile(join(packageRoot,'build-manifest.json'),JSON.stringify(manifest,null,2)+'\n');
  }catch(error){await rm(temp,{recursive:true,force:true});throw error;}
  console.log('Cansu standalone emitted '+emitted.size+' files from '+Object.keys(sources).length+' direct sources; no Astro/SVGO used.');
}
await main();
