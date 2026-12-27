import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { createRequire } from 'node:module';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readdirSync, readFileSync, rmSync, mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

// Temporary downstream Astro patch. Never use this script as an audit exception.
const ASTRO_VERSION = '7.5.3';
const UPSTREAM_INTEGRITY = 'sha512-R1V4+xE3ktJz8q1Tq8237oboYMC28Fh38t0pUx/A7NycT7e+GiAqh77aKHD2NzmG89UqgXYXbAz/cN0JSsraaA==';
const vendor = resolve('vendor/astro-7.5.3-no-svgo.tgz');
assert.doesNotMatch(readFileSync('astro.config.mjs', 'utf8'), /\b(svgOptimizer|svgoOptimizer)\b/, 'SVG optimizer must remain disabled while the temporary vendor opt-out is in use');
const lock = JSON.parse(readFileSync('package-lock.json', 'utf8'));
const sha = (bytes, algorithm='sha256') => createHash(algorithm).update(bytes).digest('hex');
const integrity = path => 'sha512-'+createHash('sha512').update(readFileSync(path)).digest('base64');
const astro = lock.packages['node_modules/astro'];
assert.equal(astro.version, ASTRO_VERSION);
assert.equal(astro.resolved, 'file:vendor/astro-7.5.3-no-svgo.tgz');
assert.equal(integrity(vendor), astro.integrity);
const blocked = /node_modules\/(svgo|css-select|css-what|domutils)(?:\/|$)/;
assert.deepEqual(Object.keys(lock.packages).filter(path => blocked.test(path)), []);
const req = createRequire(resolve('node_modules/astro/package.json'));
for (const name of ['svgo','css-select','css-what','domutils']) assert.throws(() => req.resolve(name), {code:'MODULE_NOT_FOUND'});
const {svgoOptimizer} = await import('../node_modules/astro/dist/assets/svg/svgo.js');
assert.throws(() => svgoOptimizer(), /SVG optimization is intentionally disabled/);

function files(root, sub = '') {
  const result = {};
  for (const entry of readdirSync(join(root, sub), {withFileTypes:true})) {
    const path = join(sub, entry.name);
    if (entry.isDirectory()) Object.assign(result, files(root, path));
    else { assert.ok(entry.isFile(), `Unexpected archive entry: ${path}`); result[path] = sha(readFileSync(join(root,path))); }
  }
  return result;
}
const temp = mkdtempSync(join(tmpdir(),'cansu-astro-provenance-'));
try {
  const upstreamDir=join(temp,'upstream'), patchedDir=join(temp,'patched');
  mkdirSync(upstreamDir); mkdirSync(patchedDir);
  const packed=JSON.parse(execFileSync('npm',['pack',`astro@${ASTRO_VERSION}`,'--ignore-scripts','--json','--registry=https://registry.npmjs.org','--pack-destination',temp],{encoding:'utf8'}));
  const original=join(temp,packed[0].filename);
  assert.equal(integrity(original), UPSTREAM_INTEGRITY,'Original npm Astro archive does not match the previously pinned integrity');
  execFileSync('tar',['-xzf',original,'-C',upstreamDir]);
  execFileSync('tar',['-xzf',vendor,'-C',patchedDir]);
  const before=files(upstreamDir), after=files(patchedDir);
  assert.deepEqual(Object.keys(before).sort(),Object.keys(after).sort());
  const changed=Object.keys(before).filter(path=>before[path]!==after[path]).sort();
  assert.deepEqual(changed,['package/dist/assets/svg/svgo.d.ts','package/dist/assets/svg/svgo.js','package/package.json']);
  const originalManifest=JSON.parse(readFileSync(join(upstreamDir,'package/package.json'),'utf8'));
  assert.equal(originalManifest.dependencies.svgo,'^4.1.0');
  delete originalManifest.dependencies.svgo;
  assert.deepEqual(JSON.parse(readFileSync(join(patchedDir,'package/package.json'),'utf8')),originalManifest);
  assert.equal(readFileSync(join(patchedDir,'package/dist/assets/svg/svgo.js'),'utf8'), '/** The optional built-in SVG optimizer is intentionally not shipped in this build. */\nexport function svgoOptimizer() {\n  throw new Error("SVG optimization is intentionally disabled in this build; use static SVG files or restore a reviewed upstream optimizer.");\n}\n');
  assert.equal(readFileSync(join(patchedDir,'package/dist/assets/svg/svgo.d.ts'),'utf8'), '/** The optional built-in SVG optimizer is disabled in this build. */\nexport declare function svgoOptimizer(config?: unknown): never;\n');
  console.log(`PASS: ${Object.keys(before).length} upstream archive files verified, only three expected changes; vulnerable optimizer physically absent, opt-in fails closed.`);
} finally { rmSync(temp,{recursive:true,force:true}); }
