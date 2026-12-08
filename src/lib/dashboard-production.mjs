const shaPattern = /^[a-f0-9]{40}$/i;
const text = value => String(value ?? '');
const isMainPush = run => run.event === 'push' && run.head_branch === 'main';
const buildOrCheck = name => /(^|\b)ci(\b|$)|quality|validation|verify|verification|security|audit|test|build/i.test(name);
const previewOrCheck = name => /preview|(^|\b)ci(\b|$)|quality|validation|verify|verification|security|audit|test|build/i.test(name);

export function isGithubDeployAttempt(run, repo) {
  return repo === 'mythborn' && isMainPush(run) && run.name === 'Deploy Mythborn to Cloudflare Workers';
}
export function isGithubMainCheck(run) {
  return isMainPush(run) && buildOrCheck(text(run.name));
}
export function pickWorkflowRuns(runs, repo) {
  return {
    deploy: runs.find(run => isGithubDeployAttempt(run, repo)) ?? null,
    ci: runs.find(isGithubMainCheck) ?? null,
    main: runs.find(isMainPush) ?? null,
    pr: runs.find(run => run.event === 'pull_request' && previewOrCheck(text(run.name))) ?? null,
  };
}

export function assessPagesRelease(deploy, expectedSha) {
  const meta = deploy?.deployment_trigger?.metadata;
  if (!shaPattern.test(text(expectedSha)) || deploy?.environment !== 'production' ||
      !['success','active'].includes(deploy?.latest_stage?.status) || meta?.branch !== 'main' ||
      !shaPattern.test(text(meta?.commit_hash))) return { status: 'unknown', source: 'cloudflare-pages' };
  const sha = meta.commit_hash.toLowerCase();
  return { status: sha === expectedSha.toLowerCase() ? 'verified' : 'behind', sha, source: 'cloudflare-pages' };
}

export function assessWorkerRelease(tag, expectedSha, source = 'worker-release-marker') {
  const match = /^([a-f0-9]{40})-[0-9]+-[0-9]+$/i.exec(text(tag));
  if (!match || !shaPattern.test(text(expectedSha))) return { status: 'unknown', source };
  const sha = match[1].toLowerCase();
  return { status: sha === expectedSha.toLowerCase() ? 'verified' : 'behind', sha, source };
}
