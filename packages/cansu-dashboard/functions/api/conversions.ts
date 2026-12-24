interface Env {
  CANSU_ANALYTICS_DB: D1Database;
}

const SITES = new Set(['teyfikgokdemir', 'ctseg', 'mythborn', 'qct-studio', 'qct-commerce-tr', 'qctone']);
const EVENT_TYPES = new Set(['form_submit', 'rfq_submit', 'whatsapp_click', 'telegram_click', 'phone_click', 'email_click', 'purchase', 'lead']);
const ORIGINS = new Set([
  'https://teyfikgokdemir.com',
  'https://www.teyfikgokdemir.com',
  'https://ctseg.com.tr',
  'https://www.ctseg.com.tr',
  'https://mythborn.co',
  'https://www.mythborn.co',
  'https://qctstudio.com',
  'https://www.qctstudio.com',
  'https://qctcommerce.com',
  'https://www.qctcommerce.com',
  'https://qctone.com',
  'https://www.qctone.com',
]);

const SITE_ORIGINS: Record<string, string[]> = {
  teyfikgokdemir: ['https://teyfikgokdemir.com', 'https://www.teyfikgokdemir.com'],
  ctseg: ['https://ctseg.com.tr', 'https://www.ctseg.com.tr'],
  mythborn: ['https://mythborn.co', 'https://www.mythborn.co'],
  'qct-studio': ['https://qctstudio.com', 'https://www.qctstudio.com'],
  'qct-commerce-tr': ['https://qctcommerce.com', 'https://www.qctcommerce.com'],
  qctone: ['https://qctone.com', 'https://www.qctone.com'],
};

const clean = (value: unknown, max: number) =>
  String(value ?? '').trim().slice(0, max).replace(/[\u0000-\u001f\u007f]/g, '');

const cors = (origin: string | null) => ({
  'access-control-allow-origin': origin && ORIGINS.has(origin) ? origin : 'null',
  'access-control-allow-methods': 'GET, POST, OPTIONS',
  'access-control-allow-headers': 'content-type',
  'cache-control': 'no-store',
});

const json = (body: unknown, status: number, origin: string | null) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { ...cors(origin), 'content-type': 'application/json; charset=utf-8' },
  });

const sourceName = (body: Record<string, unknown>) => {
  const utmSource = clean(body.utm_source, 80).toLowerCase();
  const utmMedium = clean(body.utm_medium, 80).toLowerCase();
  const referrer = clean(body.referrer_host, 160).toLowerCase().replace(/^www\./, '');
  if (utmSource) return utmMedium ? `${utmSource} / ${utmMedium}` : utmSource;
  if (!referrer) return 'direct';
  if (referrer.includes('google.')) return 'google';
  if (referrer.includes('bing.')) return 'bing';
  if (referrer.includes('chatgpt.com')) return 'chatgpt';
  return referrer;
};

const dayString = (daysAgo = 0) => {
  const d = new Date(Date.now() - daysAgo * 24 * 60 * 60 * 1000);
  return d.toISOString().slice(0, 10);
};

const ensureSchema = async (env: Env) => {
  await env.CANSU_ANALYTICS_DB.prepare(
    `CREATE TABLE IF NOT EXISTS conversion_events (
      site TEXT NOT NULL,
      day TEXT NOT NULL,
      event_type TEXT NOT NULL,
      landing_path TEXT NOT NULL DEFAULT '/',
      source TEXT NOT NULL DEFAULT 'unknown',
      event_quality TEXT NOT NULL DEFAULT 'browser',
      count INTEGER NOT NULL DEFAULT 0,
      PRIMARY KEY (site, day, event_type, landing_path, source, event_quality)
    )`
  ).run();
  await env.CANSU_ANALYTICS_DB.prepare(
    'CREATE INDEX IF NOT EXISTS idx_conversion_events_day_site ON conversion_events(day, site)'
  ).run();
};

export const onRequest: PagesFunction<Env> = async ({ request, env }) => {
  const origin = request.headers.get('origin');

  if (request.method === 'OPTIONS') {
    return new Response(null, { status: 204, headers: cors(origin) });
  }

  if (!env.CANSU_ANALYTICS_DB) {
    return json({ ok: false, error: 'Analytics database is not configured' }, 503, origin);
  }

  if (request.method === 'POST') {
    if (!(origin && ORIGINS.has(origin))) return json({ ok: false, error: 'Origin not allowed' }, 403, origin);
    try {
      const raw = await request.text();
      if(new TextEncoder().encode(raw).byteLength > 4096) return json({ok:false,error:'Payload too large'},413,origin);
      const body = JSON.parse(raw) as Record<string, unknown>;
      const site = clean(body.site, 40);
      const eventType = clean(body.event_type, 40);
      if (!SITES.has(site)) return json({ ok: false, error: 'Unknown site' }, 400, origin);
      if (!origin || !SITE_ORIGINS[site]?.includes(origin)) return json({ok:false,error:'Origin mismatch for site identifier'},403,origin);
      if (!EVENT_TYPES.has(eventType)) return json({ ok: false, error: 'Unknown event type' }, 400, origin);

      const landingPath = clean(body.landing_path, 180) || '/';
      const source = sourceName(body);
      const requestedQuality = clean(body.event_quality, 20).toLowerCase();
      const eventQuality = requestedQuality === 'server' ? 'server' : 'browser';
      const day = dayString();

      await ensureSchema(env);
      await env.CANSU_ANALYTICS_DB.prepare(
        `INSERT INTO conversion_events (site, day, event_type, landing_path, source, event_quality, count)
         VALUES (?, ?, ?, ?, ?, ?, 1)
         ON CONFLICT(site, day, event_type, landing_path, source, event_quality)
         DO UPDATE SET count = count + 1`
      ).bind(site, day, eventType, landingPath, source, eventQuality).run();

      return json({ ok: true }, 202, origin);
    } catch {
      return json({ ok: false, error: 'Invalid conversion event' }, 400, origin);
    }
  }

  if (request.method === 'GET') {
    await ensureSchema(env);
    const url = new URL(request.url);
    const site = clean(url.searchParams.get('site'), 40);
    if (site && !SITES.has(site)) return json({ ok: false, error: 'Unknown site' }, 400, origin);
    const siteFilter = site || null;

    const queryPeriod = async (since: string) => {
      const sql = siteFilter
        ? `SELECT site, event_type, event_quality, SUM(count) AS count
           FROM conversion_events
           WHERE day >= ? AND site = ?
           GROUP BY site, event_type, event_quality
           ORDER BY count DESC`
        : `SELECT site, event_type, event_quality, SUM(count) AS count
           FROM conversion_events
           WHERE day >= ?
           GROUP BY site, event_type, event_quality
           ORDER BY count DESC`;

      const statement = env.CANSU_ANALYTICS_DB.prepare(sql);
      const result = siteFilter
        ? await statement.bind(since, siteFilter).all<{ site: string; event_type: string; event_quality: string; count: number }>()
        : await statement.bind(since).all<{ site: string; event_type: string; event_quality: string; count: number }>();

      return result.results ?? [];
    };

    const [oneDay, sevenDays, thirtyDays] = await Promise.all([
      queryPeriod(dayString(0)),
      queryPeriod(dayString(6)),
      queryPeriod(dayString(29)),
    ]);

    const summarize = (rows: Array<{ site: string; event_type: string; event_quality: string; count: number }>) => ({
      total: rows.reduce((sum, row) => sum + Number(row.count || 0), 0),
      bySite: rows.reduce<Record<string, number>>((acc, row) => {
        acc[row.site] = (acc[row.site] || 0) + Number(row.count || 0);
        return acc;
      }, {}),
      byQuality: rows.reduce<Record<string, number>>((acc, row) => {
        acc[row.event_quality] = (acc[row.event_quality] || 0) + Number(row.count || 0);
        return acc;
      }, {}),
      byType: rows.reduce<Record<string, number>>((acc, row) => {
        acc[row.event_type] = (acc[row.event_type] || 0) + Number(row.count || 0);
        return acc;
      }, {}),
      rows,
    });

    return json({
      ok: true,
      generatedAt: new Date().toISOString(),
      site: siteFilter,
      timezone: 'UTC',
      periods: {
        oneDay: summarize(oneDay),
        sevenDays: summarize(sevenDays),
        thirtyDays: summarize(thirtyDays),
      },
    }, 200, origin);
  }

  return json({ ok: false, error: 'Method not allowed' }, 405, origin);
};
