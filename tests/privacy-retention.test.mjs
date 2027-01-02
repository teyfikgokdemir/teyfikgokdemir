import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { readFileSync } from 'node:fs';

const DAY = '2027-01-02';
const CUTOFF = '2025-10-09';
const NEXT = '2027-01-03';
const MIGRATION = new URL('../migrations/20270102_privacy_retention_maintenance.sql', import.meta.url);
const schema = readFileSync(new URL('../migrations/0004_privacy_pageviews_daily.sql', import.meta.url), 'utf8');
let instance = 0;
const isolate = async () => (await import(`../functions/api/sources.ts?retention-isolate=${++instance}`)).onRequest;
function model(mode = 'guard') {
  const sql = new DatabaseSync(':memory:');
  sql.exec(schema);
  sql.exec(`INSERT INTO privacy_pageviews_daily VALUES ('qctone','2020-01-01','/',0,9),('ctseg','${CUTOFF}','/',1,2),('qctone','${DAY}','/',0,4);`);
  if (mode !== 'absent') {
    sql.exec(readFileSync(MIGRATION,'utf8'));
    if (mode === 'partial') sql.exec('DROP TRIGGER cansu_privacy_retention_after_update');
    sql.exec('CREATE TABLE fixture_updates(day TEXT); CREATE TRIGGER fixture_marker AFTER UPDATE ON cansu_privacy_retention_state BEGIN INSERT INTO fixture_updates VALUES(NEW.completed_day); END;');
  }
  const operations = [];
  const db = { prepare(query) {
    const stmt = sql.prepare(query); let args = [];
    return { bind(...a) { args = a; return this; }, async run() { operations.push(query); const result = stmt.run(...args); return { success: true, meta: { changes: Number(result.changes) } }; }, async first() { operations.push(query); return stmt.get(...args) ?? null; }, async all() { operations.push(query); return { results: stmt.all(...args) }; } };
  }};
  return { sql, db, operations, marker: () => sql.prepare('SELECT completed_day,cutoff_day FROM cansu_privacy_retention_state').get(), updates: () => sql.prepare('SELECT COUNT(*) n FROM fixture_updates').get().n, visits: (day, site='qctone', bot=0) => sql.prepare('SELECT views FROM privacy_pageviews_daily WHERE site=? AND day=? AND path=? AND is_bot=?').get(site,day,'/',bot)?.views ?? 0 };
}
const sites = [['qctone','https://qctone.com'],['ctseg','https://ctseg.com.tr'],['qct-commerce-tr','https://qctcommerce.com'],['qct-studio','https://qctstudio.com'],['teyfikgokdemir','https://teyfikgokdemir.com'],['mythborn','https://mythborn.co'],['yzb-foods','https://yzbglobalfoods.com']];
async function send(collect, m, [site,origin] = sites[0], extra = {}, ua = 'Normal browser') {
  const request = new Request('https://cansu.teyfikgokdemir.com/api/sources', {method:'POST',headers:{origin,'user-agent':ua},body:JSON.stringify({site,collector_version:'5',landing_path:'/', ...extra})});
  Object.defineProperty(request,'cf',{value:{country:'TR'}});
  return collect({request,env:{CANSU_ANALYTICS_DB:m.db}});
}
const at = (t, day) => { t.mock.timers.enable({apis:['Date'],now:Date.parse(day+'T12:00:00Z')}); };
const countDirect = m => m.operations.filter(q=>/^DELETE FROM privacy_pageviews_daily/.test(q)).length;
test('30 cold isolates run global cleanup only once, preserve cutoff & count all events', async t => {
  at(t, DAY); const m=model(); try {
    const workers=await Promise.all(Array.from({length:30},isolate));
    const result=await Promise.all(workers.map(w=>send(w,m)));
    assert.ok(result.every(r=>r.status===202));
    assert.equal(m.updates(),1);
    assert.equal(countDirect(m),0);
    assert.equal(m.marker().cutoff_day,CUTOFF);
    assert.equal(m.visits(DAY),34);assert.equal(m.visits(CUTOFF,'ctseg',1),2);assert.equal(m.visits('2020-01-01'),0);
    const attempts=m.operations.filter(s=>s.includes('INSERT INTO cansu_privacy_retention_state')).length;
    await Promise.all(workers.map(w=>send(w,m)));
    assert.equal(m.operations.filter(s=>s.includes('INSERT INTO cansu_privacy_retention_state')).length,attempts);
    assert.equal(m.visits(DAY),64);
    t.mock.timers.setTime(Date.parse(NEXT+'T12:00:00Z'));
    await Promise.all(workers.map(w=>send(w,m)));
    assert.equal(m.updates(),2);assert.equal(m.visits(CUTOFF,'ctseg',1),0);assert.equal(m.visits(NEXT),30);
    t.mock.timers.setTime(Date.parse(DAY+'T12:00:00Z'));
    assert.equal((await send(await isolate(),m)).status,202);assert.equal(m.updates(),2);assert.equal(m.marker().completed_day,NEXT);
  } finally {m.sql.close();}
});
test('cleanup failure does not lose or duplicate accepted pageview; marker rolls back, next request retries',async t=>{
  at(t,DAY); const m=model(); try {
    m.sql.exec("CREATE TRIGGER fixture_fail BEFORE DELETE ON privacy_pageviews_daily BEGIN SELECT RAISE(ABORT,'synthetic failure'); END;");
    const w=await isolate(); const result=await send(w,m);
    assert.equal(result.status,202);assert.equal(m.visits(DAY),5);assert.equal(m.marker().completed_day,'0001-01-01');assert.equal(m.visits('2020-01-01'),9);
    m.sql.exec('DROP TRIGGER fixture_fail');assert.equal((await send(w,m)).status,202);assert.equal(m.visits(DAY),6);assert.equal(m.marker().completed_day,DAY);assert.equal(m.visits('2020-01-01'),0);
  } finally {m.sql.close();}
});
test('absent or partial schema falls back to strict legacy cutoff without falsely marking complete',async t=>{
  at(t,DAY);for(const mode of ['absent','partial']){const m=model(mode);try{const w=await isolate();await Promise.all([send(w,m),send(w,m)]);assert.equal(countDirect(m),1);assert.equal(m.visits('2020-01-01'),0);assert.equal(m.visits(CUTOFF,'ctseg',1),2);assert.equal(m.visits(DAY),6);if(mode==='partial')assert.equal(m.marker().completed_day,'0001-01-01');}finally{m.sql.close();}}
});
test('seven-site consent-free and country/bot counts remain correct; client dates ignored',async t=>{
  at(t,DAY);const m=model();try{const w=await isolate();for(const s of sites){const r=await send(w,m,s,{day:'9999-12-31',cutoff:'9999-12-31'},'Googlebot');assert.equal(r.status,202);assert.equal((await r.json()).retentionDays,450);assert.equal(m.visits(DAY,s[0],1),1);}assert.equal(m.marker().completed_day,DAY);assert.equal(m.marker().cutoff_day,CUTOFF);assert.equal(m.sql.prepare('SELECT SUM(views) n FROM privacy_country_daily').get().n,7);assert.equal(m.sql.prepare('SELECT COUNT(*) n FROM privacy_pageviews_daily WHERE day=\'9999-12-31\'').get().n,0);}finally{m.sql.close();}
});

test('reapplying migration is idempotent; zero-expired days still advance only once',async t=>{
  at(t,DAY);const m=model();try{
    m.sql.exec("DELETE FROM privacy_pageviews_daily WHERE day < '2025-10-09'");
    m.sql.exec(readFileSync(MIGRATION,'utf8'));
    const w=await isolate();assert.equal((await send(w,m)).status,202);assert.equal(m.updates(),1);
    m.sql.exec(readFileSync(MIGRATION,'utf8'));assert.equal(m.marker().completed_day,DAY);
    assert.equal((await send(await isolate(),m)).status,202);assert.equal(m.updates(),1);assert.equal(m.visits(CUTOFF,'ctseg',1),2);
  }finally{m.sql.close();}
});
test('same retained data produces identical complete dashboard reporting for all periods and seven sites',async t=>{
  at(t,DAY);const legacy=model('absent'),guard=model();try{
    const old=await isolate(),fresh=await isolate();
    for(const site of sites){for(const [w,m] of [[old,legacy],[fresh,guard]]){assert.equal((await send(w,m,site)).status,202);assert.equal((await send(w,m,site,{},'Googlebot')).status,202);}}
    for(const period of ['today','7d','30d','all']){
      for(const site of ['',...sites.map(s=>s[0])]){
        const url=`https://cansu.teyfikgokdemir.com/api/sources?version=summary&period=${period}${site?'&site='+site:''}`;
        const a=await old({request:new Request(url),env:{CANSU_ANALYTICS_DB:legacy.db}});const b=await fresh({request:new Request(url),env:{CANSU_ANALYTICS_DB:guard.db}});
        assert.equal(a.status,200);assert.equal(b.status,200);assert.deepEqual(await b.json(),await a.json());
      }
    }
    assert.deepEqual(guard.sql.prepare('SELECT * FROM privacy_pageviews_daily ORDER BY site,day,path,is_bot').all(),legacy.sql.prepare('SELECT * FROM privacy_pageviews_daily ORDER BY site,day,path,is_bot').all());
  }finally{legacy.sql.close();guard.sql.close();}
});
test('UTC rollover cannot use a cutoff newer than the stored event day',async t=>{
  at(t,DAY);const m=model();const w=await isolate();const original=Date.now;let calls=0;try{
    const req=new Request('https://cansu.teyfikgokdemir.com/api/sources',{method:'POST',headers:{origin:sites[0][1]},body:JSON.stringify({site:'qctone',collector_version:'5',landing_path:'/'})});
    Date.now=()=>Date.parse((calls++===0?DAY+'T23:59:59.999Z':NEXT+'T00:00:00Z'));
    assert.equal((await w({request:req,env:{CANSU_ANALYTICS_DB:m.db}})).status,202);
    assert.equal(m.marker().completed_day,DAY);assert.equal(m.marker().cutoff_day,CUTOFF);assert.equal(m.visits(CUTOFF,'ctseg',1),2);assert.equal(m.visits(DAY),5);
  }finally{Date.now=original;m.sql.close();}
});
