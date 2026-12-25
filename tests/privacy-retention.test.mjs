import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { readFileSync } from 'node:fs';
import { createPrivacyRetentionCleanup } from '../functions/lib/privacy-retention.mjs';
import { onRequest as collect } from '../functions/api/sources.ts';
const migration=readFileSync(new URL('../migrations/20261224_privacy_retention_maintenance.sql',import.meta.url),'utf8');
const day='2026-12-25', cutoff=new Date(Date.parse(day+'T00:00:00Z')-450*86400000).toISOString().slice(0,10);
function model(withMigration=true){
 const sql=new DatabaseSync(':memory:');
 sql.exec('CREATE TABLE privacy_pageviews_daily(site TEXT,day TEXT,path TEXT,is_bot INTEGER,views INTEGER,PRIMARY KEY(site,day,path,is_bot));');
 const insert=sql.prepare('INSERT INTO privacy_pageviews_daily VALUES(?,?,?,?,?)');
 insert.run('qctone','2020-01-01','/',0,1);
 insert.run('ctseg',cutoff,'/',1,2);
 insert.run('legacy-retired','2020-01-01','/',0,3);
 insert.run('qctone',day,'/',0,4);
 if(withMigration){
  sql.exec(migration);
  sql.exec('CREATE TABLE fixture_marker_updates(day TEXT); CREATE TRIGGER fixture_count AFTER UPDATE ON cansu_privacy_retention_state BEGIN INSERT INTO fixture_marker_updates VALUES(NEW.completed_day); END;');
 }
 let directDeletes=0, stateAttempts=0;
 const db={prepare(query){
   if(query.startsWith('DELETE FROM privacy_pageviews_daily'))directDeletes++;
   if(query.startsWith('INSERT INTO cansu_privacy_retention_state'))stateAttempts++;
   const statement=sql.prepare(query);let args=[];
   return {bind(...values){args=values;return this;},async run(){statement.run(...args);return {success:true};},async first(){return statement.get(...args)??null;}};
 }};
 return {sql,db,counts:()=>({directDeletes,stateAttempts})};
}
test('one global daily cleanup across independent isolates, exact cutoff inclusive retention, no extra scan on repeated days',async()=>{
 const {sql,db,counts}=model();
 const isolates=Array.from({length:30},()=>createPrivacyRetentionCleanup());
 await Promise.all(isolates.map(run=>run(db,day,cutoff)));
 assert.equal(sql.prepare('SELECT COUNT(*) AS n FROM fixture_marker_updates').get().n,1,'only one guarded marker update triggers cleanup');
 assert.deepEqual(sql.prepare('SELECT day,views FROM privacy_pageviews_daily ORDER BY day').all().map(r=>[r.day,r.views]),[[cutoff,2],[day,4]]);
 assert.equal(sql.prepare('SELECT completed_day FROM cansu_privacy_retention_state').get().completed_day,day);
 assert.equal(counts().directDeletes,0,'no direct repeated DELETE');
 const before=counts().stateAttempts;
 await Promise.all(isolates.map(run=>run(db,day,cutoff)));
 assert.equal(counts().stateAttempts,before,'isolate-local success avoids even metadata writes');
 const stale=createPrivacyRetentionCleanup();
 await stale(db,'2026-12-24',new Date(Date.parse(cutoff)-86400000).toISOString().slice(0,10));
 assert.equal(sql.prepare('SELECT COUNT(*) AS n FROM fixture_marker_updates').get().n,1,'older day cannot regress marker');
 const next='2026-12-26', nextCutoff=new Date(Date.parse(cutoff)+86400000).toISOString().slice(0,10);
 await Promise.all(isolates.map(run=>run(db,next,nextCutoff)));
 assert.equal(sql.prepare('SELECT COUNT(*) AS n FROM fixture_marker_updates').get().n,2);
 assert.equal(sql.prepare('SELECT COUNT(*) AS n FROM privacy_pageviews_daily').get().n,1);
 sql.close();
});
test('cleanup failure rolls back marker and same day retry succeeds',async()=>{
 const {sql,db}=model();
 sql.exec("CREATE TRIGGER fixture_fail BEFORE DELETE ON privacy_pageviews_daily BEGIN SELECT RAISE(ABORT,'fixture failure'); END;");
 const run=createPrivacyRetentionCleanup();
 await assert.rejects(run(db,day,cutoff),/fixture failure/);
 assert.equal(sql.prepare('SELECT completed_day FROM cansu_privacy_retention_state').get().completed_day,'0001-01-01');
 assert.equal(sql.prepare('SELECT COUNT(*) AS n FROM privacy_pageviews_daily').get().n,4);
 sql.exec('DROP TRIGGER fixture_fail;');
 await run(db,day,cutoff);
 assert.equal(sql.prepare('SELECT completed_day FROM cansu_privacy_retention_state').get().completed_day,day);
 assert.equal(sql.prepare('SELECT COUNT(*) AS n FROM privacy_pageviews_daily').get().n,2);
 sql.close();
});
test('migration absent or partial preserves previous exact retention behavior',async()=>{
 for(const partial of [false,true]){
  const {sql,db,counts}=model(partial);
  if(partial)sql.exec('DROP TRIGGER cansu_privacy_retention_after_update;');
  const run=createPrivacyRetentionCleanup();
  await Promise.all([run(db,day,cutoff),run(db,day,cutoff)]);
  assert.equal(counts().directDeletes,1);
  assert.equal(sql.prepare('SELECT COUNT(*) AS n FROM privacy_pageviews_daily').get().n,2);
  sql.close();
 }
});

test('public collector ignores claimed client day and cutoff; only trusted server UTC dates advance marker',async()=>{
 const {sql,db}=model();
 const serverDay=new Date().toISOString().slice(0,10);
 const expectedCutoff=new Date(Date.now()-450*86400000).toISOString().slice(0,10);
 const request=new Request('https://cansu.teyfikgokdemir.com/api/sources',{
  method:'POST',headers:{origin:'https://qctone.com','content-type':'application/json'},
  body:JSON.stringify({collector_version:'5',site:'qctone',landing_path:'/',day:'9999-12-31',cutoff:'9999-12-30',completed_day:'9999-12-31',cutoff_day:'9999-12-30'})
 });
 const response=await collect({request,env:{CANSU_ANALYTICS_DB:db}});
 assert.equal(response.status,202);
 const marker=sql.prepare('SELECT completed_day,cutoff_day FROM cansu_privacy_retention_state').get();
 assert.equal(marker.completed_day,serverDay);assert.equal(marker.cutoff_day,expectedCutoff);
 assert.ok(sql.prepare('SELECT COUNT(*) AS n FROM privacy_pageviews_daily WHERE day=?').get(serverDay).n>=1);
 sql.close();
});
