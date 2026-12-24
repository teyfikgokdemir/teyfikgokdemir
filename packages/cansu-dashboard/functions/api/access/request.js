const enc = new TextEncoder();
function hex(bytes) { return [...new Uint8Array(bytes)].map(b=>b.toString(16).padStart(2,'0')).join(''); }
async function sha256(v){ return hex(await crypto.subtle.digest('SHA-256', enc.encode(v))); }
function json(body,status=200){ return new Response(JSON.stringify(body),{status,headers:{'content-type':'application/json','cache-control':'no-store'}}); }
function randomCode(){ const a=new Uint32Array(1); crypto.getRandomValues(a); return String(a[0] % 1000000).padStart(6,'0'); }


function whatsappReady(e) {
  return Boolean(e.CANSU_WA_TOKEN && /^\d+$/.test(e.CANSU_WA_PHONE_ID || '') &&
    /^[1-9]\d{7,14}$/.test(e.CANSU_WA_TO || '') && /^[a-z0-9_]+$/.test(e.CANSU_WA_TEMPLATE || ''));
}

export function onRequestGet({env}) {
  return json({whatsapp: whatsappReady(env)});
}

// Only retain the latest failure category privately. Never persist provider text.
async function recordMailFailure(db, status, reason) {
  try {
    await db.prepare('CREATE TABLE IF NOT EXISTS cansu_mail_failure (id INTEGER PRIMARY KEY CHECK(id=1), observed_at INTEGER, status INTEGER, reason TEXT)').run();
    await db.prepare('INSERT OR REPLACE INTO cansu_mail_failure VALUES(1,?,?,?)')
      .bind(Date.now(), status, reason).run();
  } catch { console.error('Cansu mail diagnostic unavailable'); }
}

function mailReason(data) {
  const known = ['invalid_api_key','restricted_api_key','missing_api_key','invalid_from_address',
    'validation_error','rate_limit_exceeded','daily_quota_exceeded','monthly_quota_exceeded',
    'application_error','internal_server_error','invalid_access','security_error'];
  if (/domain.*not verified/i.test(data?.message)) return 'domain_unverified';
  if (/testing emails/i.test(data?.message)) return 'test_only';
  return known.includes(data?.name) ? data.name : 'provider_rejection';
}

export async function onRequestPost(context){
  const {env, request} = context;
  const url = new URL(request.url);
  if (url.origin !== 'https://cansu.teyfikgokdemir.com' || request.headers.get('Origin') !== url.origin)
    return json({ok:false,error:'forbidden'},403);
  const channel = url.searchParams.get('channel') || 'email';
  const wa = channel === 'whatsapp';
  if (!wa && channel !== 'email') return json({ok:false,error:'invalid_channel'},400);
  if (wa && !whatsappReady(env)) return json({ok:false,error:'channel_unavailable'},503);
  const key = env.CANSU_RESEND_API_KEY?.trim() || env.RESEND_API_KEY?.trim();
  const owner = env.CANSU_ACCESS_EMAIL?.trim();
  if (!wa && (!key || !owner)) {
    console.error('Cansu missing mail setting', !key ? 'Resend key' : 'CANSU_ACCESS_EMAIL');
    return json({ok:false,error:'mail_not_configured'},503);
  }
  const db=context.env.CANSU_ANALYTICS_DB;
  if(!db) return json({ok:false,error:'db_unavailable'},503);
  const now=Date.now();
  const ip=context.request.headers.get('CF-Connecting-IP')||'unknown';
  const ipHash=await sha256(ip);
  const windowStart = now - 15 * 60 * 1000;
  const requestLimit = 10;

  const code=randomCode();
  const hash=await sha256(code);
  const expires=now+10*60*1000;
  const ua=(context.request.headers.get('user-agent')||'').slice(0,240);
  // Count attempts even on provider failure, without storing a usable code.
  const pending = await sha256(crypto.randomUUID());
  // Reserve the slot atomically so concurrent clicks share the same limit.
  const slot = await db.prepare(`
    INSERT INTO cansu_access_codes(code_hash,requested_at,expires_at,requester_ip_hash,requester_ua)
    SELECT ?,?,?,?,?
    WHERE (SELECT COUNT(*) FROM cansu_access_codes
           WHERE requester_ip_hash=? AND requested_at>?) < ?
  `).bind(pending,now,expires,ipHash,ua,ipHash,windowStart,requestLimit).run();
  if (slot.meta.changes === 0) return json({ok:false,error:'rate_limited'},429);

  const parameters = [{type:'text',text:code}];
  const payload = wa ? {
    messaging_product:'whatsapp', to:env.CANSU_WA_TO, type:'template',
    template:{name:env.CANSU_WA_TEMPLATE, language:{code:'tr'}, components:[
      {type:'body',parameters},
      {type:'button',sub_type:'url',index:'0',parameters}
    ]}
  } : {
    from:env.CANSU_ACCESS_FROM || 'Cansu Access <onboarding@resend.dev>',
    to:[owner], subject:'Cansu erişim kodu',
    text:'Cansu Operations Center giriş kodunuz: '+code+'\n10 dakika geçerlidir. Kodu kimseyle paylaşmayın.'
  };
  const endpoint = wa ? 'https://graph.facebook.com/v27.0/'+env.CANSU_WA_PHONE_ID+'/messages' : 'https://api.resend.com/emails';
  let status = 0;
  try {
    const result = await fetch(endpoint, {
      // Pages compatibility date predates fetch_redirect_error. Reject 3xx via result.ok.
      method:'POST', redirect:'manual', signal:AbortSignal.timeout(12000),
      headers:{
        authorization:'Bearer '+(wa ? env.CANSU_WA_TOKEN : key),
        'content-type':'application/json',
        ...(!wa ? {'user-agent':'Cansu-Access/1.0'} : {})
      },
      body:JSON.stringify(payload)
    });
    status = result.status;
    const data = await result.json().catch(() => null);
    if (!result.ok || !(wa ? data?.messages?.[0]?.id : data?.id)) {
      if (!wa) await recordMailFailure(db, status, !data ? 'non_json' : result.ok ? 'missing_id' : mailReason(data));
      console.error('Cansu delivery refused',channel,result.status);
      return json({ok:false,error:'delivery_failed'},502);
    }
  } catch (error) {
    if (!wa) await recordMailFailure(db, status, error?.name === 'TimeoutError' ? 'timeout' :
      !/^re_\S+$/.test(key) ? 'key_format' : 'transport');
    console.error("Cansu delivery transport or response error",channel);
    return json({ok:false,error:'delivery_failed'},502);
  }
  const activated = await db.prepare('UPDATE cansu_access_codes SET code_hash=? WHERE code_hash=? AND used_at IS NULL')
    .bind(hash,pending).run();
  if (activated.meta.changes !== 1) return json({ok:false,error:'activation_failed'},503);
  return json({ok:true,expiresIn:600});
}
