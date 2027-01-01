interface Env {
  CF_API_TOKEN?: string;
  CF_API_TOKEN_QCTONE?: string;
  CF_API_TOKEN_YZB?: string;
  CF_PAGES_READ_TOKEN_YZB?: string;
  CF_PAGES_READ_TOKEN_QCTONE?: string;
  CF_ACCOUNT_ID?: string;
  GITHUB_TOKEN?: string;
  CANSU_ANALYTICS_DB?: D1Database;
}

type Site = {
  key: string;
  name: string;
  url: string;
  repo: string;
  actions: string;
  zoneTag?: string;
};

const sites: Site[] = [
  { key: 'teyfikgokdemir', name: 'teyfikgokdemir', url: 'https://teyfikgokdemir.com/', repo: 'teyfikgokdemir', actions: 'https://github.com/teyfikgokdemir/teyfikgokdemir/actions', zoneTag: 'db88586009be5a14e565581ef22e23ed' },
  { key: 'ctseg', name: 'ctseg', url: 'https://ctseg.com.tr/', repo: 'ctseg', actions: 'https://github.com/teyfikgokdemir/ctseg/actions', zoneTag: '0b834d9e86bbda2d06ecbc19ca17ef12' },
  { key: 'mythborn', name: 'mythborn', url: 'https://mythborn.co/', repo: 'mythborn', actions: 'https://github.com/teyfikgokdemir/mythborn/actions', zoneTag: '34c09ccff54518baf27771540dc7801a' },
  { key: 'qct-studio', name: 'qct-studio', url: 'https://qctstudio.com/', repo: 'qct-studio', actions: 'https://github.com/teyfikgokdemir/qct-studio/actions', zoneTag: '44ba26775a815ed1d94f1655e8b830dd' },
  { key: 'qct-commerce-tr', name: 'qct-commerce-tr', url: 'https://qctcommerce.com/', repo: 'qct-commerce-tr', actions: 'https://github.com/teyfikgokdemir/qct-commerce-tr/actions', zoneTag: '851672489bf8dd324e518cf18d3af4c6' },
  { key: 'qctone', name: 'QCTONE', url: 'https://qctone.com/', repo: 'qct-global', actions: 'https://github.com/teyfikgokdemir/qct-global/actions', zoneTag: '396b01121d2d8eb17483069761857f3b' },
  { key: 'yzb-foods', name: 'YZB Global Foods', url: 'https://yzbglobalfoods.com/', repo: 'yzb-foods', actions: 'https://github.com/teyfikgokdemir/yzb-foods/actions', zoneTag: 'eccccd3195a3a4588f2f82f84eb40336' },
];

const json = (data: unknown, status = 200) => new Response(JSON.stringify(data), {
  status,
  headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' },
});

async function checkSite(site: Site) {
  const started = Date.now();
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 15_000);
  try {
    const response = await fetch(site.url, { method: 'HEAD', redirect: 'follow', signal: controller.signal });
    clearTimeout(timer);
    const isHttps = (response.url || site.url).startsWith('https://');
    return {
      ok: response.ok,
      status: response.status,
      ms: Date.now() - started,
      checkedAt: new Date().toISOString(),
      ssl: { valid: isHttps && response.ok, protocol: isHttps ? 'https' : 'http' },
    };
  } catch (error) {
    clearTimeout(timer);
    const isTimeout = error instanceof DOMException && error.name === 'AbortError';
    return {
      ok: false,
      status: 0,
      ms: Date.now() - started,
      checkedAt: new Date().toISOString(),
      ssl: { valid: false, protocol: site.url.startsWith('https://') ? 'https' : 'http', error: isTimeout ? 'Zaman aşımı (15s)' : 'Bağlantı hatası' },
    };
  }
}

const runSummary = (run: Record<string, unknown> | undefined) => run ? ({
  name: String(run.name ?? ''),
  status: String(run.status ?? ''),
  conclusion: run.conclusion ? String(run.conclusion) : null,
  event: String(run.event ?? ''),
  branch: String(run.head_branch ?? ''),
  created_at: String(run.created_at ?? ''),
  updated_at: String(run.updated_at ?? ''),
  html_url: String(run.html_url ?? ''),
}) : null;

const latestRun = (runs: Array<Record<string, unknown>>, predicate: (run: Record<string, unknown>) => boolean) =>
  runs.find(predicate);

const isMainPush = (run: Record<string, unknown>) =>
  String(run.event ?? '') === 'push' && String(run.head_branch ?? '') === 'main';

const isDeployRun = (run: Record<string, unknown>) => {
  if (run.event === 'workflow_run') {
    return run.head_branch === 'main' && run.name === 'Production Verification';
  }
  if (!isMainPush(run)) return false;
  const name = String(run.name ?? '').toLowerCase();
  // A Pages build-only check is CI; a production verification is live evidence.
  return /deploy|production verification|publish/.test(name) && !/preview|build verification/.test(name);
};

const isCiRun = (run: Record<string, unknown>) => {
  if (!isMainPush(run)) return false;
  const name = String(run.name ?? '').toLowerCase();
  return /(^|\b)ci(\b|$)|quality|validation|verify|verification|security|audit|test/.test(name) && !isDeployRun(run);
};

const isPrCheckRun = (run: Record<string, unknown>) => {
  if (String(run.event ?? '') !== 'pull_request') return false;
  const name = String(run.name ?? '').toLowerCase();
  return /preview|ci|quality|validation|verify|verification|security|audit|test/.test(name);
};

// Pages deployment verification is isolated by account/project and exact production SHA.
async function pagesProduction(repo: 'qct-global'|'yzb-foods', sha: string, env: Env) {
  const yzb=repo==='yzb-foods';
  const token=yzb?env.CF_PAGES_READ_TOKEN_YZB:env.CF_PAGES_READ_TOKEN_QCTONE;
  const account=yzb?'24bd7f5164845fb9de1075818a6ac561':'ffa9360a1aa21a626d8798d1f4cb1420';
  const host=yzb?'yzbglobalfoods.com':'qctone.com';
  if (!token || !/^[a-f0-9]{40}$/.test(sha)) return null;
  try {
    const response = await fetch(`https://api.cloudflare.com/client/v4/accounts/${account}/pages/projects/${repo}`, {
      headers: { authorization: `Bearer ${token}` },
      redirect: 'manual', signal: AbortSignal.timeout(4000),
    });
    if (!response.ok) return null;
    const { success, result: project } = await response.json() as {
      success: boolean;
      result?: {
        name: string; production_branch: string; domains: string[];
        source?: { config?: { owner: string; repo_name: string } };
        canonical_deployment?: PagesDeployment; latest_deployment?: PagesDeployment;
      };
    };
    const source = project?.source?.config;
    if (!success || project?.name !== repo || project.production_branch !== 'main' ||
        !project.domains.includes(host) || source?.owner !== 'teyfikgokdemir' ||
        source.repo_name !== repo) return null;
    const latest = project.latest_deployment;
    const live = project.canonical_deployment;
    const deployment = latest?.environment === 'production' && latest.latest_stage?.status !== 'success'
      ? latest : live;
    const meta = deployment?.deployment_trigger?.metadata;
    if (deployment?.environment !== 'production' || meta?.branch !== 'main' || meta.commit_hash !== sha) return null;
    const stage = deployment.latest_stage;
    const conclusion = stage?.status === 'success' && deployment === live ? 'success' :
      stage?.status === 'failure' ? 'failure' : stage?.status === 'canceled' ? 'cancelled' : null;
    return runSummary({ name: 'Cloudflare Pages', event: 'pages', head_branch: 'main',
      status: conclusion ? 'completed' : 'in_progress', conclusion, updated_at: stage?.ended_on,
      html_url: 'https://'+host+'/' });
  } catch { return null; }
}

type PagesDeployment = {
  environment: string;
  deployment_trigger?: { metadata?: { branch: string; commit_hash: string } };
  latest_stage?: { status: string; ended_on?: string };
};

async function githubRun(repo: string, env: Env) {
  const baseHeaders: Record<string, string> = {
    accept: 'application/vnd.github+json',
    'user-agent': 'cansu-dashboard',
  };
  const requestReports = async (authenticated: boolean, signal: AbortSignal) => {
    const headers: Record<string, string> = {
      ...baseHeaders,
      ...(authenticated && env.GITHUB_TOKEN ? { authorization: `Bearer ${env.GITHUB_TOKEN}` } : {}),
    };
    return Promise.all([
      fetch(`https://api.github.com/repos/teyfikgokdemir/${repo}/actions/runs?branch=main&${['qct-commerce-tr', 'qct-studio'].includes(repo) ? '' : 'event=push&'}per_page=50`, { headers, signal }),
      fetch(`https://api.github.com/repos/teyfikgokdemir/${repo}/commits?sha=main&per_page=1`, { headers, signal }),
      fetch(`https://api.github.com/repos/teyfikgokdemir/${repo}/actions/runs?event=pull_request&per_page=10`, { headers, signal }).catch(() => new Response(null, { status: 503 })),
    ]);
  };

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 15_000);
  try {
    let [runsResponse, commitsResponse, prResponse] = await requestReports(Boolean(env.GITHUB_TOKEN), controller.signal);
    let authFallback = false;

    if (env.GITHUB_TOKEN && (runsResponse.status === 401 || runsResponse.status === 403)) {
      const remaining = runsResponse.headers.get('x-ratelimit-remaining');
      const isRateLimit = runsResponse.status === 403 && remaining === '0';
      if (!isRateLimit) {
        [runsResponse, commitsResponse, prResponse] = await requestReports(false, controller.signal);
        authFallback = runsResponse.ok;
      }
    }

    clearTimeout(timer);
    if (!runsResponse.ok) {
      if (runsResponse.status === 401) return { ok: false, error: 'GitHub token geçersiz', errorType: 'authentication' as const, status: runsResponse.status };
      if (runsResponse.status === 403 && runsResponse.headers.get('x-ratelimit-remaining') === '0') return { ok: false, error: 'GitHub API rate limit', errorType: 'rate-limit' as const, status: runsResponse.status };
      if (runsResponse.status === 403) return { ok: false, error: 'GitHub erişimi reddedildi', errorType: 'authentication' as const, status: runsResponse.status };
      if (runsResponse.status === 404) return { ok: false, error: 'Repository unavailable', errorType: 'repository' as const, status: runsResponse.status };
      return { ok: false, error: `GitHub ${runsResponse.status}`, errorType: 'api' as const, status: runsResponse.status };
    }
    const data = await runsResponse.json() as { workflow_runs?: Array<Record<string, unknown>> };
    const runs = data.workflow_runs ?? [];
    const commits = commitsResponse.ok ? await commitsResponse.json() as Array<{ sha?: string; commit?: { message?: string; author?: { name?: string; date?: string } }; html_url?: string }> : [];
    const latestSha = commits[0]?.sha;
    const currentRuns = latestSha ? runs.filter(run => run.head_sha === latestSha) : [];
    // Consider every named current-commit check, not an unrelated scheduled or PR run.
    const representative = (predicate: (run: Record<string, unknown>) => boolean) => {
      const matching = currentRuns.filter(predicate);
      const latestPerWorkflow = [...new Map(matching.slice().reverse().map(run => [String(run.name), run])).values()];
      return latestPerWorkflow.find(run => ['failure', 'timed_out', 'action_required', 'cancelled', 'startup_failure'].includes(String(run.conclusion))) ||
        latestPerWorkflow.find(run => run.status !== 'completed' || run.conclusion !== 'success') || latestPerWorkflow[0];
    };
    const latest = runs.find(isMainPush);
    const production = runSummary(representative(isDeployRun)) ??
      ((repo === 'qct-global'||repo === 'yzb-foods') && latestSha ? await pagesProduction(repo,latestSha,env) : null);
    const ci = runSummary(representative(isCiRun));
    const latestMain = runSummary(currentRuns.find(isMainPush));
    const prData = prResponse.ok ? await prResponse.json() as { workflow_runs?: Array<Record<string, unknown>> } : {};
    const prCheck = runSummary(latestRun(prData.workflow_runs ?? [], isPrCheckRun));
    const failed24h = runs.filter((run) => {
      const created = Date.parse(String(run.created_at ?? ''));
      return Date.now() - created < 24 * 60 * 60 * 1000 &&
        run.conclusion === 'failure' &&
        (isDeployRun(run) || isCiRun(run));
    }).length;
    let latestCommit: { sha: string; message: string; author: string; date: string; url: string } | null = null;
    const first = commits[0];
    if (first) {
      latestCommit = {
        sha: first.sha?.slice(0, 7) ?? '',
        message: first.commit?.message?.split('\n')[0] ?? '',
        author: first.commit?.author?.name ?? '',
        date: first.commit?.author?.date ?? '',
        url: first.html_url ?? '',
      };
    }
    return {
      ok: true,
      latest: runSummary(latest),
      workflow: {
        production,
        ci,
        prCheck,
        latestMain,
        prAvailable: prResponse.ok,
      },
      failed24h,
      latestCommit,
      authFallback,
    };
  } catch {
    clearTimeout(timer);
    return { ok: false, error: 'GitHub erişilemedi', errorType: 'network' as const };
  }
}

// YZB Free-plan evidence is the sampled/weighted edge HTTP-request dataset.
// No session identifiers, raw paths or inferred unique visitors are requested.
async function yzbAdaptiveTraffic(zoneTag:string, token:string) {
  const query=`query($zoneTag:String!, $since:Time!, $until:Time!) { viewer { zones(filter:{zoneTag:$zoneTag}) {
    totals:httpRequestsAdaptiveGroups(limit:1,filter:{datetime_geq:$since,datetime_lt:$until,requestSource:"eyeball"}){count sum{edgeResponseBytes}}
    countries:httpRequestsAdaptiveGroups(limit:100,filter:{datetime_geq:$since,datetime_lt:$until,requestSource:"eyeball"},orderBy:[count_DESC]){count sum{edgeResponseBytes} dimensions{clientCountryName}}
  } } }`;
  try {
    const until=new Date(Date.now() - Date.now()%3600000), since=new Date(until.getTime()-24*3600000);
    const res=await fetch('https://api.cloudflare.com/client/v4/graphql',{method:'POST',headers:{authorization:`Bearer ${token}`,'content-type':'application/json'},body:JSON.stringify({query,variables:{zoneTag,since:since.toISOString(),until:until.toISOString()}}),redirect:'manual',signal:AbortSignal.timeout(12000)});
    if(!res.ok)return {ok:false,available:false,reason:'YZB Cloudflare Analytics erişimi doğrulanamadı'};
    const payload=await res.json() as any;
    const zone=payload?.data?.viewer?.zones?.[0], total=zone?.totals?.[0];
    const valid=(v:unknown)=>typeof v==='number'&&Number.isFinite(v)&&v>=0;
    if(payload?.errors?.length||!zone||!total||!valid(total.count)||!valid(total.sum?.edgeResponseBytes)||!Array.isArray(zone.countries))return {ok:false,available:false,reason:'YZB Cloudflare henüz geçerli rapor üretmedi'};
    const rows=zone.countries.filter((r:any)=>typeof r.dimensions?.clientCountryName==='string'&&/^[A-Z]{2}$/.test(r.dimensions.clientCountryName)&&valid(r.count)&&valid(r.sum?.edgeResponseBytes));
    const countries=rows.map((r:any)=>({country:r.dimensions.clientCountryName,requests:r.count,bytes:r.sum.edgeResponseBytes,requestShare:total.count?r.count/total.count*100:0,bytesShare:total.sum.edgeResponseBytes?r.sum.edgeResponseBytes/total.sum.edgeResponseBytes*100:0})).slice(0,10);
    return {ok:true,available:true,measurement:'adaptive_weighted_requests',last24h:{requests:total.count,bytes:total.sum.edgeResponseBytes,cachedBytes:null,uniqueVisitors:null,uniqueVisitors7d:null,uniqueVisitors30d:null},countries,sources:[],locations:[],hourly:[]};
  }catch{return {ok:false,available:false,reason:'YZB Cloudflare Analytics erişilemedi'};}
}

// Isolated optional exact rolling range; never replace the existing complete-hour
// series or infer visitors. A zone/plan that does not support adaptive groups
// retains its original reports and returns an explicit unavailable result.
async function rollingEdgeTraffic(site: Site, env: Env, endAt: number) {
  const token=site.key==='yzb-foods'?env.CF_API_TOKEN_YZB:site.key==='qctone'?env.CF_API_TOKEN_QCTONE:env.CF_API_TOKEN;
  const window={from:new Date(endAt-86400000).toISOString(),to:new Date(endAt).toISOString()};
  const unavailable={available:false,window};
  const remaining=endAt+10000-Date.now();
  if(!token||!site.zoneTag||remaining<=0)return unavailable;
  const query=`query($zoneTag:String!, $since:Time!, $until:Time!) { viewer { zones(filter:{zoneTag:$zoneTag}) { totals:httpRequestsAdaptiveGroups(limit:1,filter:{datetime_geq:$since,datetime_lt:$until,requestSource:"eyeball"}){count sum{edgeResponseBytes}} } } }`;
  try {
    const res=await fetch('https://api.cloudflare.com/client/v4/graphql',{method:'POST',headers:{authorization:`Bearer ${token}`,'content-type':'application/json'},body:JSON.stringify({query,variables:{zoneTag:site.zoneTag,since:window.from,until:window.to}}),redirect:'manual',signal:AbortSignal.timeout(remaining)});
    if(!res.ok)return unavailable;
    const payload=await res.json() as any;
    const zones=payload?.data?.viewer?.zones;
    const total=Array.isArray(zones)&&zones.length===1?zones[0]?.totals?.[0]:null;
    const valid=(v:unknown)=>typeof v==='number'&&Number.isFinite(v)&&v>=0;
    if(payload?.errors?.length||!total||!valid(total.count)||!valid(total.sum?.edgeResponseBytes))return unavailable;
    return {available:true,window,requests:total.count,bytes:total.sum.edgeResponseBytes,measurement:'adaptive_weighted_eyeball_requests'};
  } catch { return unavailable; }
}

async function rollingEdgePortfolio(env: Env, endAt: number) {
  const results=new Array(sites.length);let cursor=0;
  await Promise.all(Array.from({length:3},async()=>{
    while(cursor<sites.length){const i=cursor++;results[i]=await rollingEdgeTraffic(sites[i],env,endAt);}
  }));
  return results;
}

async function cloudflareTraffic(site: Site, env: Env) {
  const token = site.key === 'yzb-foods' ? env.CF_API_TOKEN_YZB : site.key === 'qctone' ? env.CF_API_TOKEN_QCTONE : env.CF_API_TOKEN;
  if (!token || !site.zoneTag) return { ok: false, available: false, reason: site.key==='yzb-foods' ? 'YZB New hesabı için salt okunur Cloudflare bağlantısı gerekli' : 'Cloudflare secret yapılandırılmadı' };
  if(site.key==='yzb-foods')return yzbAdaptiveTraffic(site.zoneTag,token);
  const query = `query($zoneTag:String!, $date:Date!, $date7:Date!, $date30:Date!, $since:Time!, $until:Time!) { viewer { zones(filter:{zoneTag:$zoneTag}) { daily:httpRequests1dGroups(limit:1, filter:{date_geq:$date}) { sum { requests bytes cachedBytes } uniq { uniques } } sevenDays:httpRequests1dGroups(limit:7, filter:{date_geq:$date7}) { uniq { uniques } } thirtyDays:httpRequests1dGroups(limit:30, filter:{date_geq:$date30}) { uniq { uniques } } hourly:httpRequests1hGroups(limit:24, filter:{datetime_geq:$since, datetime_leq:$until}, orderBy:[datetime_ASC]) { dimensions { datetime } sum { requests bytes cachedBytes countryMap { clientCountryName requests bytes } } uniq { uniques } } } } }`;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 15_000);
  try {
    const untilHour = Math.floor(Date.now() / 3600000) * 3600000;
    const until = new Date(untilHour - 1);
    const since = new Date(untilHour - 24 * 3600000);
    const since7 = new Date(until.getTime() - 6 * 24 * 60 * 60 * 1000);
    const since30 = new Date(until.getTime() - 29 * 24 * 60 * 60 * 1000);
    const response = await fetch('https://api.cloudflare.com/client/v4/graphql', {
      method: 'POST',
      headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
      body: JSON.stringify({ query, variables: { zoneTag: site.zoneTag, date: since.toISOString().slice(0, 10), date7: since7.toISOString().slice(0, 10), date30: since30.toISOString().slice(0, 10), since: since.toISOString(), until: until.toISOString() } }),
      signal: controller.signal,
    });
    clearTimeout(timer);
    const payload = await response.json() as { data?: { viewer?: { zones?: Array<{ daily?: Array<{ sum?: { requests?: number; bytes?: number; cachedBytes?: number }; uniq?: { uniques?: number } }>; sevenDays?: Array<{ uniq?: { uniques?: number } }>; thirtyDays?: Array<{ uniq?: { uniques?: number } }>; hourly?: Array<{ sum?: { requests?: number; bytes?: number; cachedBytes?: number; countryMap?: Array<{ clientCountryName?: string; requests?: number; bytes?: number }> }; uniq?: { uniques?: number }; dimensions?: { datetime?: string } }> }> } }; errors?: Array<{ message?: string }> };
    if (!response.ok || payload.errors?.length) return { ok: false, available: false, reason: payload.errors?.[0]?.message || `Cloudflare ${response.status}` };
    const zone = payload.data?.viewer?.zones?.[0];
    if (!zone || !Array.isArray(zone.hourly)) return { ok: false, available: false, reason: 'Cloudflare bölge verisi alınamadı' };
    const groups = zone.hourly;
    const hourlySum = (metric: 'requests' | 'bytes' | 'cachedBytes') => groups.reduce((sum, group) => sum + (group.sum?.[metric] || 0), 0);
    const hourlyUniqueSum = groups.reduce((sum, group) => sum + (group.uniq?.uniques || 0), 0);
    const countryTotals = new Map<string, { requests: number; bytes: number }>();
    for (const group of groups) {
      for (const country of group.sum?.countryMap || []) {
        const name = country.clientCountryName || 'Bilinmiyor';
        const current = countryTotals.get(name) || { requests: 0, bytes: 0 };
        current.requests += country.requests || 0;
        current.bytes += country.bytes || 0;
        countryTotals.set(name, current);
      }
    }
    const totalCountryRequests = Array.from(countryTotals.values()).reduce((sum, item) => sum + item.requests, 0);
    const totalCountryBytes = Array.from(countryTotals.values()).reduce((sum, item) => sum + item.bytes, 0);
    const countries = Array.from(countryTotals, ([country, metrics]) => ({
      country,
      ...metrics,
      requestShare: totalCountryRequests ? (metrics.requests / totalCountryRequests) * 100 : 0,
      bytesShare: totalCountryBytes ? (metrics.bytes / totalCountryBytes) * 100 : 0,
    })).sort((a, b) => b.requests - a.requests).slice(0, 10);
    const uniqueVisitors7d = (zone?.sevenDays || []).reduce((sum, group) => sum + (group.uniq?.uniques || 0), 0);
    const uniqueVisitors30d = (zone?.thirtyDays || []).reduce((sum, group) => sum + (group.uniq?.uniques || 0), 0);
    let sources: Array<{ host: string; requests: number; visits: number; bytes: number }> = [];
    let locations: Array<{ country: string; region: string; city: string; views: number }> = [];
    if (env.CANSU_ANALYTICS_DB) {
      const previousDay = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
      const sourceRows = await env.CANSU_ANALYTICS_DB.prepare(
        'SELECT source, SUM(views) AS views FROM source_events WHERE site = ? AND day >= ? GROUP BY source ORDER BY views DESC LIMIT 12',
      ).bind(site.key, previousDay).all<{ source: string; views: number }>().catch(() => ({ results: [] }));
      sources = (sourceRows.results ?? []).map((item) => ({
        host: item.source || 'Doğrudan / bilinmiyor',
        requests: Number(item.views || 0),
        visits: Number(item.views || 0),
        bytes: 0,
      }));
      try {
        const geoRows = await env.CANSU_ANALYTICS_DB.prepare(
          'SELECT country, region, city, SUM(views) AS views FROM geo_events WHERE site = ? AND day >= ? GROUP BY country, region, city ORDER BY views DESC LIMIT 10',
        ).bind(site.key, previousDay).all<{ country: string; region: string; city: string; views: number }>();
        locations = (geoRows.results ?? []).map((item) => ({
          country: item.country || 'Bilinmiyor',
          region: item.region || 'Bilinmiyor',
          city: item.city || 'Bilinmiyor',
          views: Number(item.views || 0),
        }));
      } catch {
        locations = [];
      }
    }
    return {
      ok: true,
      available: true,
      last24h: {
        requests: hourlySum('requests'),
        bytes: hourlySum('bytes'),
        cachedBytes: hourlySum('cachedBytes'),
        uniqueVisitors: hourlyUniqueSum,
        uniqueVisitors7d,
        uniqueVisitors30d,
      },
      automationSignal: (() => {
        const requests = hourlySum('requests');
        const visitors = hourlyUniqueSum;
        const requestPerVisitor = visitors ? requests / visitors : 0;
        const topCountryShare = countries[0]?.requestShare || 0;
        const score = requestPerVisitor >= 15 || topCountryShare >= 45 ? 'high' : requestPerVisitor >= 8 || topCountryShare >= 25 ? 'medium' : 'low';
        return { level: score, requestPerVisitor: Number(requestPerVisitor.toFixed(1)), topCountryShare: Number(topCountryShare.toFixed(1)), note: 'Heuristik sinyaldir; kesin bot tespiti değildir.' };
      })(),
      countries,
      locations,
      sources,
      hourly: groups.map((group) => ({ at: group.dimensions?.datetime, requests: group.sum?.requests || 0, uniqueVisitors: group.uniq?.uniques || 0 })),
    };
  } catch {
    clearTimeout(timer);
    return { ok: false, available: false, reason: 'Cloudflare Analytics erişilemedi' };
  }
}

export const onRequestGet: PagesFunction<Env> = async ({ env }) => {
  const endAt=Date.now();
  const [health, github, traffic, rollingTraffic] = await Promise.all([
    Promise.all(sites.map(checkSite)),
    Promise.all(sites.map((site) => githubRun(site.repo, env))),
    Promise.all(sites.map((site) => cloudflareTraffic(site, env))),
    rollingEdgePortfolio(env,endAt),
  ]);
  const result = sites.map((site, index) => ({ ...site, health: health[index], github: github[index], cloudflare: { ...traffic[index], rolling24h: rollingTraffic[index] } }));
  return json({ generatedAt: new Date().toISOString(), source: { github: true, health: true, cloudflareAnalytics: traffic.some((item) => item.available) }, sites: result });
};

export const onRequestOptions: PagesFunction<Env> = async () => new Response(null, {
  status: 204,
  headers: { 'access-control-allow-origin': '*', 'access-control-allow-methods': 'GET, OPTIONS' },
});
