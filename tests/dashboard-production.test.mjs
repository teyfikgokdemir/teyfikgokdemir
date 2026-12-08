import test from 'node:test';
import assert from 'node:assert/strict';
import { pickWorkflowRuns, assessPagesRelease, assessWorkerRelease } from '../src/lib/dashboard-production.mjs';
const sha = '1'.repeat(40), older = '2'.repeat(40);
const run = (name, event='push', head_branch='main') => ({name,event,head_branch,conclusion:'success'});
test('a Pages build and generic smoke test are CI, never production proof', () => {
 const build = run('Cloudflare Pages Build Verification'), smoke = run('Production Verification');
 const preview = run('Pages Deployment', 'pull_request', 'feat/example');
 const result = pickWorkflowRuns([preview, build, smoke], 'qct-commerce-tr');
 assert.equal(result.deploy, null);
 assert.equal(result.ci, build);
});
test('an exact Worker publishing workflow is an attempt, not proof; PRs are excluded', () => {
 const preview = run('Deploy Mythborn to Cloudflare Workers','pull_request','main');
 const actual = run('Deploy Mythborn to Cloudflare Workers');
 assert.equal(pickWorkflowRuns([preview, actual],'mythborn').deploy, actual);
 assert.equal(pickWorkflowRuns([actual],'ctseg').deploy,null);
});
test('Pages proof requires the canonical production deploy, expected branch and matching main commit', () => {
 const deployment = {environment:'production',latest_stage:{status:'success'},deployment_trigger:{metadata:{branch:'main',commit_hash:sha}}};
 assert.equal(assessPagesRelease(deployment,sha).status,'verified');
 assert.equal(assessPagesRelease({...deployment,environment:'preview'},sha).status,'unknown');
 assert.equal(assessPagesRelease(deployment,older).status,'behind');
 assert.equal(assessPagesRelease({...deployment,latest_stage:{status:'failure'}},sha).status,'unknown');
});
test('Workers proof rejects malformed and stale live release tags', () => {
 assert.equal(assessWorkerRelease(sha+'-12678-1',sha).status,'verified');
 assert.equal(assessWorkerRelease(sha,sha).status,'unknown');
 assert.equal(assessWorkerRelease(older+'-12678-1',sha).status,'behind');
});

test('the dashboard distinguishes a public 200, a build success and a verified Pages release', async t => {
 const env = { CF_PAGES_RELEASE_READ_TOKEN: 'mock-read-only' };
 const { onRequestGet } = await import('../functions/api/overview.ts');
 const apis = [];
 t.mock.method(globalThis,'fetch',async (input,options) => {
   const url = new URL(input);
   if (options.method === 'HEAD') return new Response(null,{status:200});
   if (url.hostname === 'api.github.com' && url.pathname.endsWith('/actions/runs')) {
     return Response.json({workflow_runs:[run('Cloudflare Pages Build Verification')]});
   }
   if (url.hostname === 'api.github.com' && url.pathname.endsWith('/commits')) {
     assert.equal(url.searchParams.get('sha'),'main');
     return Response.json([{sha}]);
   }
   if (url.hostname === 'api.cloudflare.com') {
     assert.equal(options.headers.authorization,'Bearer mock-read-only');
     apis.push(url.pathname);
     return Response.json({success:true,result:{canonical_deployment:{
       environment:'production',latest_stage:{status:'success'},
       deployment_trigger:{metadata:{branch:'main',commit_hash:sha}}
     }}});
   }
   if (url.hostname === 'mythborn.co' && url.pathname === '/api/_release') {
     return Response.json({tag:older+'-12678-1'});
   }
   throw new Error('unexpected request');
 });
 const {sites} = await (await onRequestGet({env})).json();
 const commerce = sites.find(site=>site.key==='qct-commerce-tr');
 assert.equal(commerce.health.ok,true);
 assert.equal(commerce.github.workflow.ci.conclusion,'success');
 assert.equal(commerce.github.workflow.production,null);
 assert.equal(commerce.github.workflow.release.status,'verified');
 assert.equal(sites.find(site=>site.key==='mythborn').github.workflow.release.status,'behind');
 assert.equal(sites.find(site=>site.key==='qctone').github.workflow.release.status,'unknown');
 assert.equal(apis.length,4);
});
