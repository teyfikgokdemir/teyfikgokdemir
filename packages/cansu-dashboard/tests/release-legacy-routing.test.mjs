import assert from 'node:assert/strict';
import test from 'node:test';
import { readFile } from 'node:fs/promises';
import { onRequest as oldProjectMiddleware } from '../../../functions/_middleware.js';
import { onRequest as standaloneMiddleware } from '../functions/_middleware.js';

const canonical = 'https://cansu.teyfikgokdemir.com';
const apex = 'https://teyfikgokdemir.com';
const fixtureOrigin = 'https://qctone.com';

async function invoke(handler, url, method='POST') {
  let forwarded=0;
  const request = new Request(url, {method, headers:{origin:fixtureOrigin}});
  // No provider binding or D1 connection; middleware only. All downstream handlers
  // replaced by a synthetic sentinel. Nothing reaches the network.
  const response = await handler({request, env:{}, next:async()=>{forwarded++;return new Response(null,{status:204});}});
  return {forwarded,status:response.status};
}

test('canonical ingress and old apex compatibility are intentionally separate', async () => {
  for (const endpoint of ['/api/sources','/api/conversions','/api/counter']) {
    assert.equal((await invoke(standaloneMiddleware,canonical+endpoint)).forwarded,1,endpoint);
  }
  assert.equal((await invoke(oldProjectMiddleware,apex+'/api/conversions')).forwarded,1,
    'legacy apex conversion route must continue to reach existing backend');
  assert.equal((await invoke(oldProjectMiddleware,apex+'/api/umami-config?site=qctone','GET')).forwarded,1,
    'legacy apex Umami config fallback must still reach existing backend');
  assert.equal((await invoke(standaloneMiddleware,apex+'/api/conversions')).forwarded,0,
    'alternate hostname cannot reach new standalone writes');
  for (const alternate of ['https://cansu-dashboard.pages.dev','https://preview.cansu-dashboard.pages.dev']) {
    assert.equal((await invoke(standaloneMiddleware,alternate+'/api/conversions')).forwarded,0,
      'standalone preview cannot write production telemetry');
  }
});

test('immutable shared client source retains known primary and fallback URLs', async () => {
  const root = new URL('../../../public/',import.meta.url);
  const source = await readFile(new URL('cansu-source-beacon.js',root),'utf8');
  const events = await readFile(new URL('cansu-events.js',root),'utf8');
  const umami = await readFile(new URL('cansu-umami-loader.js',root),'utf8');
  assert.ok(source.includes(canonical+'/api/sources'));
  assert.ok(events.includes(apex+'/api/conversions'));
  assert.ok(umami.includes(canonical+'/api/umami-config'));
  assert.ok(umami.includes(apex+'/api/umami-config'));
});
