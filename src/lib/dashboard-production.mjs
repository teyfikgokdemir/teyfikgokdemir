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
      deploy?.is_skipped === true || deploy?.latest_stage?.name !== 'deploy' ||
      deploy?.latest_stage?.status !== 'success' || meta?.branch !== 'main' ||
      !shaPattern.test(text(meta?.commit_hash))) return { status: 'unknown', source: 'cloudflare-pages' };
  const sha = meta.commit_hash.toLowerCase();
  return { status: sha === expectedSha.toLowerCase() ? 'verified' : 'different', sha, source: 'cloudflare-pages' };
}

export function assessWorkerRelease(tag, expectedSha, source = 'worker-release-marker') {
  const match = /^([a-f0-9]{40})-[0-9]+-[0-9]+$/i.exec(text(tag));
  if (!match || !shaPattern.test(text(expectedSha))) return { status: 'unknown', source };
  const sha = match[1].toLowerCase();
  return { status: sha === expectedSha.toLowerCase() ? 'verified' : 'different', sha, source };
}

export function collectReleaseIssues(sites, formatTime = () => '—') {
  const issues = [];
  for (const site of sites) {
    const add = (title, detail, tone = 'warn') => issues.push({ site: site.name, title, detail, tone });
    const health = site.health;
    if (!health?.ok) add('Site erişilemiyor', `HTTP ${health?.status || 'yanıt yok'}`, 'bad');
    else if (health.ssl?.valid === false) add('SSL/TLS hatası', health.ssl.error || 'Sertifika doğrulanamadı', 'bad');

    const github = site.github;
    if (!github?.ok) {
      add('GitHub doğrulanamadı', github?.error || 'GitHub durum bilgisi yok.');
      continue;
    }
    const workflow = github.workflow;
    if (workflow?.production?.conclusion === 'failure') {
      add('GitHub yayın denemesi başarısız', formatTime(workflow.production.updated_at));
    }
    if (workflow?.ci?.conclusion === 'failure') add('CI başarısız', formatTime(workflow.ci.updated_at));
    if (workflow?.prCheck?.conclusion === 'failure') add('PR kontrolü başarısız', formatTime(workflow.prCheck.updated_at));

    if (workflow?.release?.status === 'different') {
      add('Canlı sürüm main dalından farklı', 'Canlı sürümün commit kimliği güncel main ile eşleşmiyor.');
    } else if (workflow?.release?.status !== 'verified') {
      add('Canlı sürüm doğrulanmadı', 'HTTP erişimi tek başına yayın kanıtı değil.');
    }
  }
  return issues;
}
