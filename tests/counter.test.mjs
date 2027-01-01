import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

import { onRequest } from '../functions/api/counter.ts';
import { onRequestGet as onClarityRequest } from '../functions/api/clarity.ts';
import { onRequestGet as onGa4Request } from '../functions/api/ga4.ts';
import { onRequestGet as onSeoRequest } from '../functions/api/gsc/seo.ts';
import { onRequest as onSourcesRequest } from '../functions/api/sources.ts';

const ACTIVE_TIME = Date.parse('2026-12-15T12:00:00Z');
const EXPIRED_TIME = Date.parse('2027-01-02T00:00:00Z');
const REAL_NOW = Date.now;
const REAL_FETCH = globalThis.fetch;
const ACTIVE_SITES = [
  ['ctseg', 'https://ctseg.com.tr'],
  ['qct-commerce-tr', 'https://qctcommerce.com'],
  ['qct-studio', 'https://qctstudio.com'],
  ['teyfikgokdemir', 'https://teyfikgokdemir.com'],
  ['mythborn', 'https://mythborn.co'],
  ['qctone', 'https://qctone.com'],
];

class FakeStatement {
  constructor(database, sql) {
    this.database = database;
    this.sql = sql;
    this.params = [];
  }

  bind(...params) {
    this.params = params;
    return this;
  }

  async run() {
    this.database.operations.push({ kind: 'run', sql: this.sql, params: this.params });
    return { success: true };
  }

  async all() {
    this.database.operations.push({ kind: 'all', sql: this.sql, params: this.params });
    return { results: [] };
  }

  async first() {
    this.database.operations.push({ kind: 'first', sql: this.sql, params: this.params });
    return { views: 7, bot_views: 2 };
  }
}

class FakeDatabase {
  operations = [];

  prepare(sql) {
    return new FakeStatement(this, sql);
  }
}

class FakeKv {
  values = new Map();

  async get(key) {
    return this.values.get(key) ?? null;
  }

  async put(key, value) {
    this.values.set(key, value);
  }
}

const invoke = async ({
  method = 'POST',
  origin,
  body = JSON.stringify({ site: 'qctone', path: '/' }),
  headers = {},
  secret = '0123456789abcdef0123456789abcdef',
  now = ACTIVE_TIME,
  url = 'https://teyfikgokdemir.com/api/counter',
} = {}) => {
  Date.now = () => now;
  const database = new FakeDatabase();
  const requestHeaders = new Headers(headers);
  if (origin !== undefined) requestHeaders.set('origin', origin);
  const request = new Request(url, {
    method,
    headers: requestHeaders,
    body: method === 'GET' || method === 'HEAD' ? undefined : body,
  });
  Object.defineProperty(request, 'cf', { value: { country: 'TR' } });

  const response = await onRequest({
    request,
    env: { CANSU_ANALYTICS_DB: database, COUNTER_AUTH_SECRET: secret },
  });
  return { response, database };
};

const invokeSources = async ({
  method = 'POST',
  origin = 'https://qctone.com',
  body = JSON.stringify({ site: 'qctone', landing_path: '/', collector_version: '5' }),
  url = 'https://teyfikgokdemir.com/api/sources',
  headers = {},
} = {}) => {
  const database = new FakeDatabase();
  const requestHeaders = new Headers(headers);
  if (origin !== undefined) requestHeaders.set('origin', origin);
  const request = new Request(url, { method, headers: requestHeaders, body: method === 'GET' || method === 'HEAD' ? undefined : body });
  Object.defineProperty(request, 'cf', { value: { country: 'TR', botManagement: { verifiedBot: false, score: 90 } } });
  const response = await onSourcesRequest({ request, env: { CANSU_ANALYTICS_DB: database } });
  return { response, database };
};

test.afterEach(() => {
  Date.now = REAL_NOW;
  globalThis.fetch = REAL_FETCH;
});

test('accepts normal browser telemetry for the matching site and origin', async () => {
  const { response, database } = await invoke({
    origin: 'https://qctone.com',
    headers: { 'content-type': 'text/plain;charset=UTF-8' },
  });
  assert.equal(response.status, 200);
  assert.equal(response.headers.get('access-control-allow-origin'), 'https://qctone.com');
  assert.equal(database.operations.filter(({ sql }) => /INSERT INTO privacy_traffic_7d/.test(sql)).length, 1);
});

test('accepts telemetry for all six active analytics sites', async () => {
  for (const [site, origin] of ACTIVE_SITES) {
    const { response, database } = await invoke({
      origin,
      body: JSON.stringify({ site, path: '/' }),
    });
    assert.equal(response.status, 200, `${site} should be accepted`);
    assert.equal(
      database.operations.filter(({ sql }) => /INSERT INTO privacy_traffic_7d/.test(sql)).length,
      1,
      `${site} should write one aggregate row`,
    );
  }
});

test('rejects the retired Olivon site identifier before touching D1', async () => {
  const { response, database } = await invoke({
    origin: 'https://qctone.com',
    body: JSON.stringify({ site: 'olivon-agency', path: '/' }),
  });
  assert.equal(response.status, 400);
  assert.equal(database.operations.length, 0);
});

test('rejects the retired Olivon Origin before touching D1', async () => {
  const { response, database } = await invoke({
    origin: 'https://olivon.com.tr',
    body: JSON.stringify({ site: 'olivon-agency', path: '/' }),
  });
  assert.equal(response.status, 403);
  assert.equal(database.operations.length, 0);
});

test('rejects the retired Olivon site in analytics reporting APIs', async () => {
  const response = await onClarityRequest({
    request: new Request('https://cansu.teyfikgokdemir.com/api/clarity?site=olivon-agency'),
    env: {},
  });
  assert.equal(response.status, 400);
  assert.deepEqual(await response.json(), { ok: false, code: 'invalid_site' });
});

test('rejects a POST without Origin before touching D1', async () => {
  const { response, database } = await invoke();
  assert.equal(response.status, 403);
  assert.equal(database.operations.length, 0);
});

test('rejects an unauthorized Origin before touching D1', async () => {
  const { response, database } = await invoke({ origin: 'https://attacker.example' });
  assert.equal(response.status, 403);
  assert.equal(database.operations.length, 0);
});

test('rejects an Origin that does not match the claimed site', async () => {
  const { response, database } = await invoke({ origin: 'https://ctseg.com.tr' });
  assert.equal(response.status, 403);
  assert.equal(database.operations.filter(({ sql }) => /INSERT INTO privacy_traffic_7d/.test(sql)).length, 0);
});

test('rejects an invalid site identifier', async () => {
  const { response, database } = await invoke({
    origin: 'https://qctone.com',
    body: JSON.stringify({ site: 'not-registered', path: '/' }),
  });
  assert.equal(response.status, 400);
  assert.equal(database.operations.filter(({ sql }) => /INSERT INTO privacy_traffic_7d/.test(sql)).length, 0);
});

test('rejects malformed JSON', async () => {
  const { response, database } = await invoke({ origin: 'https://qctone.com', body: '{' });
  assert.equal(response.status, 400);
  assert.equal(database.operations.filter(({ sql }) => /INSERT INTO privacy_traffic_7d/.test(sql)).length, 0);
});

test('rejects a payload larger than 1024 bytes even without Content-Length', async () => {
  const { response, database } = await invoke({
    origin: 'https://qctone.com',
    body: JSON.stringify({ site: 'qctone', path: '/', padding: 'x'.repeat(1300) }),
  });
  assert.equal(response.status, 413);
  assert.equal(database.operations.length, 0);
});

test('rejects an unauthorized administrative GET', async () => {
  const { response } = await invoke({ method: 'GET', origin: 'https://teyfikgokdemir.com', headers: {} });
  assert.equal(response.status, 401);
});

test('accepts an authorized administrative GET', async () => {
  const { response } = await invoke({
    method: 'GET',
    origin: 'https://teyfikgokdemir.com',
    headers: { authorization: 'Bearer 0123456789abcdef0123456789abcdef' },
  });
  assert.equal(response.status, 200);
});

test('returns 204 after monitoring expiry without touching D1', async () => {
  const { response, database } = await invoke({ origin: 'https://qctone.com', now: EXPIRED_TIME });
  assert.equal(response.status, 204);
  assert.equal(database.operations.length, 0);
});

test('rejects unsupported methods without touching D1', async () => {
  const { response, database } = await invoke({ method: 'PUT', origin: 'https://qctone.com' });
  assert.equal(response.status, 405);
  assert.equal(database.operations.length, 0);
});

test('client telemetry remains cookie-free and sends no credentials', async () => {
  const source = await readFile(new URL('../public/traffic-counter.js', import.meta.url), 'utf8');
  assert.doesNotMatch(source, /document\.cookie|cookie\s*=/i);
  assert.match(source, /credentials:\s*['"]omit['"]/);
});

test('persistent anonymous aggregate accepts all six sites without session identity', async () => {
  for (const [site, origin] of ACTIVE_SITES) {
    const { response, database } = await invokeSources({ origin, body: JSON.stringify({ site, landing_path: '/safe', collector_version: '5' }) });
    assert.equal(response.status, 202, site);
    assert.equal((await response.json()).collector, 'privacy-pageviews-v5', site);
    const insert = database.operations.find(({ sql }) => /INSERT INTO privacy_pageviews_daily/.test(sql));
    assert.ok(insert, `${site} should insert a daily aggregate`);
    assert.equal(insert.params[0], site);
    assert.equal(insert.params[2], '/other', 'unrecognized path segments must be bucketed instead of stored');
    assert.doesNotMatch(JSON.stringify(insert), /session|referrer|utm|email/i);
  }
  const granular = await invokeSources({
    origin: 'https://qctcommerce.com',
    body: JSON.stringify({ site: 'qct-commerce-tr', landing_path: '/en/amazon-turkiye-store-setup/', collector_version: '5' }),
  });
  assert.equal(granular.response.status, 202);
  const granularInsert = granular.database.operations.find(({ sql }) => /INSERT INTO privacy_pageviews_daily/.test(sql));
  assert.equal(granularInsert.params[2], '/en/amazon-turkiye-store-setup');
});

test('persistent anonymous aggregate rejects cross-site origin claims', async () => {
  const { response, database } = await invokeSources({ origin: 'https://ctseg.com.tr', body: JSON.stringify({ site: 'qctone', landing_path: '/', collector_version: '5' }) });
  assert.equal(response.status, 403);
  assert.equal(database.operations.length, 0);
});

test('legacy collectors also reject cross-site origin claims', async () => {
  const { response, database } = await invokeSources({ origin: 'https://ctseg.com.tr', body: JSON.stringify({ site: 'qctone', landing_path: '/', collector_version: '3', session_id: 'abcdefghijkl' }) });
  assert.equal(response.status, 403);
  assert.equal(database.operations.length, 0);
});

test('anonymous reporting returns aggregate pageviews without visitor or session claims', async () => {
  for (const [site] of ACTIVE_SITES) {
    const { response } = await invokeSources({ method: 'GET', origin: 'https://teyfikgokdemir.com', url: `https://teyfikgokdemir.com/api/sources?site=${site}&version=anonymous&period=today` });
    assert.equal(response.status, 200, site);
    const body = await response.json();
    assert.equal(body.pageviews, 7);
    assert.equal(body.botPageviews, 2);
    assert.equal(body.uniqueVisitors, null);
    assert.equal(body.sessions, null);
  }
});

test('persistent privacy loader is cookie-free, credential-free and carries no durable identity', async () => {
  const source = await readFile(new URL('../public/privacy-traffic.js', import.meta.url), 'utf8');
  assert.doesNotMatch(source, /document\.cookie|localStorage|sessionStorage|fingerprint|session[_-]?id|visitor[_-]?id/i);
  assert.match(source, /credentials:\s*['"]omit['"]/);
  assert.match(source, /collector_version:\s*['"]5['"]/);
});

test('Umami loader is consent-independent, DNT-aware and uses no distinct ID', async () => {
  const source = await readFile(new URL('../public/cansu-umami-loader.js', import.meta.url), 'utf8');
  assert.doesNotMatch(source, /__qctAnalyticsConsent/);
  assert.match(source, /doNotTrack/);
  assert.doesNotMatch(source, /distinct[_-]?id|\.identify\(/i);
});

test('Cansu dashboard labels the seven-site analytics scope', async () => {
  const source = await readFile(new URL('../src/pages/cansu.astro', import.meta.url), 'utf8');
  assert.match(source, /7 site · kaynak bazlı operasyon/);
  assert.doesNotMatch(source, /6 site · kaynak bazlı operasyon/);
  assert.match(source, /version=anonymous/);
  assert.match(source, /anonim toplu sayfa görüntüleme/);
  assert.match(source, /site\.cloudflare\?\.last24h\?\.requests/);
  assert.match(source, /topCloudflare = \[\.\.\.data\.sites\]\.filter\(\(site\) => site\.cloudflare\?\.available\)/);
  assert.doesNotMatch(source, /cloudflare\?\.requests24h/);
});

test('consent-v1 records allowlisted cookie banner actions without storing identity', async () => {
  for (const action of ['banner_shown', 'accept', 'reject', 'dismiss', 'ignored']) {
    const { response, database } = await invokeSources({
      origin: 'https://qctcommerce.com',
      body: JSON.stringify({ site: 'qct-commerce-tr', action, collector_version: 'consent-v1' }),
    });
    assert.equal(response.status, 202, action);
    const body = await response.json();
    assert.equal(body.collector, 'consent-actions-v1');
    assert.equal(body.timezone, 'UTC');
    assert.equal(body.trackingUntil, undefined);
    assert.ok(database.operations.some(({ sql }) => /INSERT INTO consent_actions_daily/.test(sql)));
  }

  const invalid = await invokeSources({
    origin: 'https://qctcommerce.com',
    body: JSON.stringify({ site: 'qct-commerce-tr', action: 'evil_action', collector_version: 'consent-v1' }),
  });
  assert.equal(invalid.response.status, 400);

  const spoofed = await invokeSources({
    origin: 'https://ctseg.com.tr',
    body: JSON.stringify({ site: 'qct-commerce-tr', action: 'accept', collector_version: 'consent-v1' }),
  });
  assert.equal(spoofed.response.status, 403);
});

test('D1 summary reports all seven active collectors including YZB', async () => {
  const { response } = await invokeSources({
    method: 'GET',
    origin: 'https://teyfikgokdemir.com',
    url: 'https://teyfikgokdemir.com/api/sources?version=summary&period=all',
  });
  assert.equal(response.status, 200);
  const body = await response.json();
  assert.equal(body.ok, true);
  assert.equal(body.timezone, 'UTC');
  assert.equal(body.trackingUntil, undefined);
  assert.equal(body.sites.length, 7);
  const yzb = body.sites.find(s => s.key === 'yzb-foods');
  assert.ok(yzb && typeof yzb.humanViews === 'number');
  assert.ok(body.sites.every((s) => s.consent && typeof s.consent.accept === 'number' && typeof s.consent.reject === 'number' && typeof s.consent.dismiss === 'number'));
});

test('YZB D1 collector accepts matching origin and reports summary', async () => {
  const { response, database } = await invokeSources({
    method: 'GET',
    url: 'https://cansu.teyfikgokdemir.com/api/sources?version=summary&site=yzb-foods',
  });
  assert.equal(response.status, 200);
  const data = await response.json();
  assert.equal(data.ok, true);
  assert.equal(data.sites.length, 1);
  assert.equal(data.sites[0].key, 'yzb-foods');
  assert.ok(database.operations.length > 0);
  const write = await invokeSources({
    origin: 'https://yzbglobalfoods.com',
    body: JSON.stringify({ collector_version: '5', site: 'yzb-foods', landing_path: '/' }),
  });
  assert.equal(write.response.status, 202);
});

test('Cansu dashboard always exposes a same-origin GA4 reconnect action', async () => {
  const source = await readFile(new URL('../src/pages/cansu.astro', import.meta.url), 'utf8');
  assert.match(source, /href=["']\/api\/gsc\/start\?analytics=1["']/);
  assert.match(source, /GA4 bağlantısını yenile<\/a>/);
});

test('GA4 endpoint requests all three reporting periods once per property', async () => {
  const source = await readFile(new URL('../functions/api/ga4.ts', import.meta.url), 'utf8');
  assert.match(source, /:runReport/);
  assert.doesNotMatch(source, /:batchRunReports/);
  assert.match(source, /body:JSON\.stringify\(\{dateRanges,/);
});

test('GA4 endpoint limits property report concurrency to two', async () => {
  const source = await readFile(new URL('../functions/api/ga4.ts', import.meta.url), 'utf8');
  assert.match(source, /index \+= 2/);
  assert.match(source, /selectedSites\.slice\(index,index \+ 2\)/);
});

test('Cansu requests GA4 properties through isolated site endpoints', async () => {
  const endpoint = await readFile(new URL('../functions/api/ga4.ts', import.meta.url), 'utf8');
  const client = await readFile(new URL('../src/scripts/cansu-portfolio.js', import.meta.url), 'utf8');
  assert.match(endpoint, /searchParams\.get\('site'\)/);
  assert.match(client, /\/api\/ga4\?site=/);
});

test('GA4 endpoint serves the last successful site report when Google temporarily fails', async () => {
  const kv = new FakeKv();
  kv.values.set('ga4_refresh_token', 'refresh-token');
  let reportShouldFail = false;
  globalThis.fetch = async (url) => {
    if (String(url).includes('oauth2.googleapis.com/token')) {
      return new Response(JSON.stringify({ access_token: 'access-token' }), { status: 200 });
    }
    if (reportShouldFail) throw new Error('temporary Google timeout');
    return new Response(JSON.stringify({
      metricHeaders: ['sessions','totalUsers','screenPageViews','averageSessionDuration','bounceRate'].map(name => ({ name })),
      rows: [
        { dimensionValues: [{ value: 'oneDay' }], metricValues: [{ value: '2' }, { value: '2' }, { value: '3' }, { value: '9' }, { value: '.5' }] },
        { dimensionValues: [{ value: 'sevenDays' }], metricValues: [{ value: '8' }, { value: '7' }, { value: '11' }, { value: '12' }, { value: '.25' }] },
        { dimensionValues: [{ value: 'thirtyDays' }], metricValues: [{ value: '20' }, { value: '18' }, { value: '31' }, { value: '15' }, { value: '.2' }] },
      ],
    }), { status: 200 });
  };
  const context = {
    request: new Request('https://teyfikgokdemir.com/api/ga4?site=ctseg'),
    env: { CANSU_GSC_TOKENS: kv, GSC_CLIENT_ID: 'client', GSC_CLIENT_SECRET: 'secret' },
  };

  const live = await onGa4Request(context);
  const liveBody = await live.json();
  assert.equal(liveBody.sites[0].periods.sevenDays.visits, 8);
  assert.equal(liveBody.sites[0].stale, undefined);

  reportShouldFail = true;
  const cached = await onGa4Request(context);
  const cachedBody = await cached.json();
  assert.equal(cachedBody.connectedCount, 1);
  assert.equal(cachedBody.sites[0].connected, true);
  assert.equal(cachedBody.sites[0].stale, true);
  assert.equal(cachedBody.sites[0].periods.sevenDays.visits, 8);
});

test('Search Console reports all seven sites without the retired CTSEG Glass query', async () => {
  const kv = new FakeKv();
  kv.values.set('gsc_refresh_token', 'refresh-token');
  const requestedDimensions = [];
  globalThis.fetch = async (url, init = {}) => {
    if (String(url).includes('oauth2.googleapis.com/token')) {
      return new Response(JSON.stringify({ access_token: 'access-token' }), { status: 200 });
    }
    requestedDimensions.push(JSON.parse(String(init.body)).dimensions);
    return new Response(JSON.stringify({ rows: [] }), { status: 200 });
  };

  const response = await onSeoRequest({
    request: new Request('https://cansu.teyfikgokdemir.com/api/gsc/seo', { headers: { 'sec-fetch-site': 'same-origin' } }),
    env: { CANSU_GSC_TOKENS: kv, GSC_CLIENT_ID: 'client', GSC_CLIENT_SECRET: 'secret' },
  });
  const body = await response.json();

  assert.equal(body.sites.length, 7);
  assert.ok(body.sites.some(site=>site.key==='yzb-foods'&&site.property==='sc-domain:yzbglobalfoods.com'));
  assert.ok(body.sites.some((site) => site.key === 'qctone' && site.property === 'sc-domain:qctone.com'));
  assert.ok(requestedDimensions.every((dimensions) => dimensions.join(',') !== 'query,page'));
  assert.ok(body.sites.every((site) => !('glassSeo' in site)));
});

test('Search Console preserves totals on detail failures, bounds concurrency and denies public host',async()=>{
  const kv=new FakeKv();kv.values.set('gsc_refresh_token','fixture-token');
  const env={CANSU_GSC_TOKENS:kv,GSC_CLIENT_ID:'fixture-client',GSC_CLIENT_SECRET:'fixture-secret'};
  let active=0,peak=0,calls=0;
  globalThis.fetch=async(url,init)=>{
    assert.equal(init.redirect,'manual');
    if(String(url).includes('oauth2.googleapis.com/token'))return Response.json({access_token:'fixture-abc'});
    calls++;active++;peak=Math.max(peak,active);
    await new Promise(r=>setTimeout(r,2));active--;
    const dim=JSON.parse(init.body).dimensions;
    if(dim[0]==='query')return Response.json({error:{message:'private fixture token'}},{status:503});
    if(dim[0]==='page')return Response.json({rows:[]});
    return Response.json({rows:[{clicks:0,impressions:4,ctr:0,position:8}]});
  };
  const u='https://cansu.teyfikgokdemir.com/api/gsc/seo';
  const result=await(await onSeoRequest({request:new Request(u),env})).json();
  assert.equal(calls,28);assert.ok(peak<=4);
  assert.ok(result.sites.every(s=>s.status==='partial'&&s.periods.sevenDays.clicks===0&&s.periods.thirtyDays.impressions===4&&s.topQueries===null&&Array.isArray(s.topPages)));
  assert.ok(!JSON.stringify(result).includes('private fixture token'));
  const before=calls;
  const one=await(await onSeoRequest({request:new Request(u+'?site=qctone'),env})).json();
  assert.equal(one.sites.length,1);assert.equal(calls-before,4);
  for(const url of ['https://teyfikgokdemir.com/api/gsc/seo','https://preview.teyfikgokdemir.pages.dev/api/gsc/seo']){
   assert.equal((await onSeoRequest({request:new Request(url),env})).status,403);
  }
  assert.equal((await onSeoRequest({request:new Request(u,{headers:{origin:'https://other.example'}}),env})).status,403);
  for(const [code,reason] of [['invalid_grant','authorization'],['invalid_client','not_configured'],['fixture-other','invalid_response']]){
   globalThis.fetch=async()=>Response.json({error:code,error_description:'private fixture token'},{status:400});
   const report=await(await onSeoRequest({request:new Request(u),env})).json();
   assert.equal(report.reason,reason);assert.ok(!JSON.stringify(report).includes('private fixture token'));
  }
});

test('analytics infrastructure contains no Olivon tracking or reporting targets', async () => {
  const files = [
    '../functions/api/conversions.ts',
    '../functions/api/clarity.ts',
    '../functions/api/counter.ts',
    '../functions/api/ga4.ts',
    '../functions/api/gsc/seo.ts',
    '../functions/api/overview.ts',
    '../functions/api/sources.ts',
    '../functions/api/umami-config.ts',
    '../functions/api/umami.ts',
    '../infra/umami/README.md',
    '../migrations/0004_privacy_pageviews_daily.sql',
    '../public/cansu-source-beacon.js',
    '../public/privacy-traffic.js',
    '../public/traffic-counter.js',
    '../scripts/check-umami-cors.mjs',
    '../src/pages/cansu.astro',
    '../src/scripts/cansu-portfolio.js',
  ];

  for (const file of files) {
    const source = await readFile(new URL(file, import.meta.url), 'utf8');
    assert.doesNotMatch(source, /olivon(?:-agency|agency)?|olivon\.com\.tr|olivon\.agency/i, file);
  }
});

test('bot score zero is unscored; only 1–29, verified bots and bot UAs are flagged', async () => {
  for (const [score, verifiedBot, ua, expected] of [
    [0, false, 'Mozilla/5.0', 0],
    [1, false, 'Mozilla/5.0', 1],
    [29, false, 'Mozilla/5.0', 1],
    [30, false, 'Mozilla/5.0', 0],
    [undefined, false, 'Mozilla/5.0', 0],
    [0, true, 'Mozilla/5.0', 1],
    [0, false, 'Googlebot', 1],
  ]) {
    const database = new FakeDatabase();
    const request = new Request('https://cansu.teyfikgokdemir.com/api/sources', {
      method: 'POST', headers: { origin: 'https://qctone.com', 'user-agent': ua },
      body: JSON.stringify({ collector_version: '5', site: 'qctone', landing_path: '/' }),
    });
    Object.defineProperty(request, 'cf', { value: { country: 'TR', botManagement: { score, verifiedBot } } });
    assert.equal((await onSourcesRequest({ request, env: { CANSU_ANALYTICS_DB: database } })).status, 202);
    assert.equal(database.operations.find(op => op.sql.includes('INSERT INTO privacy_pageviews_daily')).params[3], expected);
  }
});

test('report queries include post-2027 records and separate legacy QCTONE counts without double counting', async () => {
  const { DatabaseSync } = await import('node:sqlite');
  const sql = new DatabaseSync(':memory:');
  sql.exec(`
    CREATE TABLE privacy_pageviews_daily(site TEXT, day TEXT, path TEXT, is_bot INTEGER, views INTEGER);
    CREATE TABLE qctone_cookieless_daily(day TEXT, path TEXT, views INTEGER);
    INSERT INTO privacy_pageviews_daily VALUES ('qctone','2026-12-31','/',0,5),('qctone','2027-01-02','/',0,3),('qctone','2027-01-02','/',1,2);
    INSERT INTO qctone_cookieless_daily VALUES ('2026-12-31','/',4);
  `);
  const adapter = { prepare(query) {
    const statement = sql.prepare(query);
    let params = [];
    return { bind(...p) { params = p; return this; }, async run() { statement.run(...params); return { success:true }; }, async all() { return {results:statement.all(...params)}; }, async first() { return statement.get(...params); } };
  } };
  try {
    Date.now = () => Date.parse('2027-01-02T12:00:00Z');
    const result = await onSourcesRequest({ request: new Request('https://cansu.teyfikgokdemir.com/api/sources?version=summary&period=all&site=qctone'), env:{CANSU_ANALYTICS_DB:adapter} });
    assert.equal(result.status,200);
    const report = await result.json();
    assert.equal(report.totals.humanViews, 8);
    assert.equal(report.totals.allTimeHuman, 8);
    assert.equal(report.totals.botViews, 2);
    assert.equal(report.legacyQctoneViews, 4);
    assert.equal(report.totals.totalViews, 10);
  } finally { sql.close(); }
});

test('D1 query failure is not returned as a valid zero', async () => {
  const database = { prepare() { throw new Error('fixture db unavailable'); } };
  for (const query of ['version=summary&period=all','version=anonymous&period=today&site=qctone','version=v2&period=today&site=qctone']) {
    const result = await onSourcesRequest({request:new Request('https://cansu.teyfikgokdemir.com/api/sources?'+query),env:{CANSU_ANALYTICS_DB:database}});
    assert.equal(result.status,503);
    assert.equal((await result.json()).ok,false);
  }
});

test('conversion periods use 1, 7 and 30 UTC calendar dates, not 2, 8 and 31', async () => {
  const { onRequest: onConversions } = await import('../functions/api/conversions.ts');
  const database = new FakeDatabase();
  Date.now = () => Date.parse('2026-12-18T12:00:00Z');
  const result = await onConversions({ request:new Request('https://cansu.teyfikgokdemir.com/api/conversions'),env:{CANSU_ANALYTICS_DB:database} });
  assert.equal(result.status,200);
  assert.deepEqual(database.operations.filter(op => op.kind === 'all').map(op => op.params[0]), ['2026-12-18','2026-12-12','2026-11-19']);
});

test('overview only grades current main commit and sums complete hourly CF groups, not a daily total', async () => {
  const { onRequestGet: onOverview } = await import('../functions/api/overview.ts');
  const latestSha = 'a'.repeat(40);
  let pagesCalls = 0, denyPages = false;
  globalThis.fetch = async (input, init) => {
    const url = String(input);
    if (url.includes('/commits?')) return Response.json([{sha:latestSha, commit:{message:'fixture'}}]);
    if (url.includes('event=pull_request')) return Response.json({workflow_runs:[{name:'CI',event:'pull_request',head_branch:'feature',status:'completed',conclusion:'failure',head_sha:'pr-fixture'}]});
    if (url.includes('/actions/runs?')) {
      // Commerce 50832555964 and Studio 49875556660 follow their CI via workflow_run.
      const chained = /\/(qct-commerce-tr|qct-studio)\//.test(url);
      assert.match(url, chained ? /branch=main&per_page=/ : /branch=main&event=push/);
      const row = {event:'push',head_branch:'main',status:'completed',conclusion:'success',head_sha:latestSha};
      return Response.json({workflow_runs:[
        {...row,name:'Cloudflare Pages Build Verification'},
        ...(url.includes('/qct-global/') ? [] : [{...row,name:'Production Verification',event:chained?'workflow_run':'push'}]),
        {...row,name:'Production Verification',event:'workflow_run',head_branch:'preview',conclusion:'failure'},
        {...row,name:'CI'},
        {...row,name:'CI',head_sha:'old-main',conclusion:'failure'},
      ]});
    }
    if (url.endsWith('/pages/projects/qct-global')) {
      pagesCalls++;
      assert.equal(init.headers.authorization, 'Bearer pages-fixture');
      if (denyPages) return new Response(null, {status:403});
      // QCTONE quality 50697752716 is CI, only the canonical production SHA proves release.
      return Response.json({success:true,result:{name:'qct-global',production_branch:'main',domains:['qctone.com'],
        source:{config:{owner:'teyfikgokdemir',repo_name:'qct-global'}},
        canonical_deployment:{environment:'production',deployment_trigger:{metadata:{branch:'main',commit_hash:latestSha}},latest_stage:{status:'success'}}}});
    }
    if (url.includes('api.cloudflare.com')) {
      if(JSON.parse(init.body).variables.zoneTag==='eccccd3195a3a4588f2f82f84eb40336'){
        assert.equal(init.headers.authorization,'Bearer yzb-fixture');assert.match(JSON.parse(init.body).query,/requestSource:"eyeball"/);
        return Response.json({data:{viewer:{zones:[{totals:[{count:123,sum:{edgeResponseBytes:456}}],countries:[{count:100,sum:{edgeResponseBytes:400},dimensions:{clientCountryName:'TR'}}]}]}}});
      }
      assert.equal(init.headers.authorization, 'Bearer fixture');
      const variables = JSON.parse(init.body).variables;
      assert.equal(Date.parse(variables.until)-Date.parse(variables.since),24*3600000-1);
      return Response.json({data:{viewer:{zones:[{daily:[{sum:{requests:999,bytes:999}}], sevenDays:[{uniq:{uniques:2}},{uniq:{uniques:3}}],thirtyDays:[{uniq:{uniques:4}}],hourly:[
        {dimensions:{datetime:'2026-12-17T11:00:00Z'},sum:{requests:6,bytes:40,cachedBytes:10},uniq:{uniques:2}},
        {dimensions:{datetime:'2026-12-17T12:00:00Z'},sum:{requests:7,bytes:50,cachedBytes:5},uniq:{uniques:3}},
      ]}]}}});
    }
    return new Response(null,{status:200});
  };
  const data = await (await onOverview({env:{CF_API_TOKEN:'fixture',CF_API_TOKEN_QCTONE:'fixture',CF_PAGES_READ_TOKEN_QCTONE:'pages-fixture',CF_API_TOKEN_YZB:'yzb-fixture',GITHUB_TOKEN:'fixture'}})).json();
  assert.equal(data.sites.length,7);
  const yzb=data.sites.find(s=>s.key==='yzb-foods');
  assert.equal(yzb.cloudflare.last24h.requests,123);assert.equal(yzb.cloudflare.last24h.uniqueVisitors,null);assert.equal(yzb.cloudflare.measurement,'adaptive_weighted_requests');
  for (const site of data.sites.filter(s=>s.key!=='yzb-foods')) {
    assert.equal(site.github.workflow.production.name,site.key==='qctone'?'Cloudflare Pages':'Production Verification');
    assert.equal(site.github.workflow.production.conclusion,'success');
    assert.equal(site.github.workflow.ci.conclusion,'success');
    assert.equal(site.github.workflow.prCheck.conclusion,'failure');
    assert.equal(site.cloudflare.last24h.requests,13);
    assert.equal(site.cloudflare.last24h.bytes,90);
    assert.equal(site.cloudflare.last24h.uniqueVisitors,5);
    assert.deepEqual(site.cloudflare.sources,[]);
  }
  assert.equal(pagesCalls, 1);
  denyPages = true;
  for (const token of [undefined, 'pages-fixture']) {
    const response = await onOverview({env:{CF_API_TOKEN_QCTONE:'fixture',CF_PAGES_READ_TOKEN_QCTONE:token}});
    const all=(await response.json()).sites;
    assert.equal(all.find(s=>s.key==='yzb-foods').cloudflare.available,false);
    const site = all.find(s => s.key === 'qctone');
    assert.equal(site.github.workflow.production, null);
    assert.equal(site.github.workflow.ci.conclusion, 'success');
    assert.equal(site.cloudflare.last24h.requests, 13);
    assert.equal(pagesCalls, token ? 2 : 1);
  }
});
