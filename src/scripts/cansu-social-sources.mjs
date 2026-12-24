// This model consumes only an existing first-party v2 aggregate snapshot.
// A matched source is a referrer/UTM label, not a verified social account.
export const SOCIAL_PLATFORMS = [
  {key:'instagram', name:'Instagram'},
  {key:'facebook', name:'Facebook'},
  {key:'linkedin', name:'LinkedIn'},
];
const aliases = {
  instagram:new Set(['instagram','ig','instagram.com']),
  facebook:new Set(['facebook','fb','facebook.com','fb.com']),
  linkedin:new Set(['linkedin','linkedin.com','lnkd.in']),
};
export function socialPlatform(source) {
  if (typeof source !== 'string') return null;
  const label = source.split(' / ', 1)[0].trim().toLowerCase().replace(/\.$/, '');
  for (const {key} of SOCIAL_PLATFORMS) {
    if (aliases[key].has(label)) return key;
    const domain = key + '.com';
    if (label.endsWith('.' + domain) && /^[a-z0-9.-]+$/.test(label)) return key;
  }
  return null;
}
const validCount = value => Number.isSafeInteger(value) && value >= 0;

export function summarizeSocialSite(site) {
  const unavailable = () => ({status:'unavailable', values:Object.fromEntries(SOCIAL_PLATFORMS.map(({key})=>[key,null]))});
  if (!site || site.sourceOk !== true || !Array.isArray(site.sources) || !validCount(site.total)) return unavailable();
  const observed = Object.fromEntries(SOCIAL_PLATFORMS.map(({key})=>[key,null]));
  const seen = new Set();
  let covered = 0;
  for (const row of site.sources) {
    if (!row || typeof row.source !== 'string' || !validCount(row.views) || seen.has(row.source)) return unavailable();
    seen.add(row.source);
    covered += row.views;
    if (!Number.isSafeInteger(covered) || covered > site.total) return unavailable();
    const platform = socialPlatform(row.source);
    if (platform) observed[platform] = (observed[platform] ?? 0) + row.views;
  }
  const complete = covered === site.total;
  return {status:complete?'complete':'partial', values:Object.fromEntries(SOCIAL_PLATFORMS.map(({key}) => [key,observed[key] ?? (complete?0:null)]))};
}
