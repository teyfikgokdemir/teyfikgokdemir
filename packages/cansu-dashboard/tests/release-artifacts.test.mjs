import assert from 'node:assert/strict';
import test from 'node:test';
import { readFile, readdir } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { dirname, resolve, relative } from 'node:path';

const packageRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const repoRoot = resolve(packageRoot, '../..');
const dist = resolve(packageRoot, 'dist');
const collectors = ['cansu-source-beacon.js','cansu-umami-loader.js','cansu-events.js'];
const read = path => readFile(path, 'utf8');

test('isolated build serves exactly unchanged public collector scripts', async () => {
  for (const file of collectors) {
    const expected = await readFile(resolve(repoRoot, 'public', file));
    const actual = await readFile(resolve(dist, file));
    assert.deepEqual(actual, expected, file + ' differs from existing public client contract');
  }
});

test('dashboard and login do not install public analytics collectors', async () => {
  for (const path of ['cansu/index.html','login/index.html']) {
    const html = await read(resolve(dist, path));
    assert.match(html, /<!doctype html>/i);
    assert.match(html, /<html\b[^>]*lang=/i);
    for (const tag of html.matchAll(/<script\b[^>]*\bsrc\s*=\s*["']([^"']+)["']/gi)) {
      const src = tag[1];
      assert.ok(!collectors.some(file => src.replace(/[?#].*$/,'').endsWith('/'+file)), path+' unnecessarily installs a shared tracker');
      assert.ok(!/googletagmanager\.com|google-analytics\.com|clarity\.ms|cansu-umami\.onrender\.com/i.test(src), path+' must not generate analytics page views');
    }
  }
});

test('standalone robots deny crawling, security and cache headers are retained', async () => {
  const robots = await read(resolve(dist,'robots.txt'));
  assert.match(robots,/User-agent:\s*\*[\s\S]*Disallow:\s*\//i);
  const headers = await read(resolve(dist,'_headers'));
  for (const rule of ['X-Content-Type-Options','X-Frame-Options','Referrer-Policy','Content-Security-Policy','X-Robots-Tag','noindex','Cache-Control','no-store']) {
    assert.ok(headers.toLowerCase().includes(rule.toLowerCase()), 'missing '+rule);
  }
  assert.doesNotMatch(headers,/Access-Control-Allow-Origin:\s*\*/i);
});

async function walk(dir) {
  const entries = await readdir(dir, {withFileTypes:true});
  return (await Promise.all(entries.map(entry=>{
    const full = resolve(dir,entry.name);
    return entry.isDirectory() ? walk(full) : [full];
  }))).flat();
}

test('distribution does not contain private configuration or source repository', async () => {
  const files = (await walk(dist)).map(file=>relative(dist,file).replaceAll('\\','/'));
  for (const file of files) {
    assert.doesNotMatch(file, /(^|\/)(\.env(?:\.|$)|\.dev\.vars(?:\.|$)|\.git(?:\/|$)|node_modules(?:\/|$)|\.github(?:\/|$)|functions(?:\/|$)|wrangler(?:\.toml|\.jsonc?)$)/i);
  }
  assert.ok(files.includes('cansu/index.html'));
  assert.ok(files.includes('login/index.html'));
});

test('standalone package dependency manifest does not rely on Astro', async () => {
  const manifest = JSON.parse(await read(resolve(packageRoot,'package.json')));
  const declared = {...manifest.dependencies,...manifest.devDependencies,...manifest.optionalDependencies};
  assert.ok(!Object.keys(declared).some(name=>name==='astro'||name.startsWith('@astrojs/')));
  assert.doesNotMatch(manifest.scripts?.build||'', /\bastro\s+build\b/);
  const lock = JSON.parse(await read(resolve(packageRoot,'package-lock.json')));
  assert.ok(!Object.keys(lock.packages||{}).some(name=>/(?:^|\/)node_modules\/(?:astro$|@astrojs\/|svgo$)/.test(name)), 'standalone lock unexpectedly retains Astro/SVGO vulnerable chain');
});
