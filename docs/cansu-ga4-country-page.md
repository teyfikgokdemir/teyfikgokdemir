# GA4 country × public page report (read-only draft)

The GA4 Data API documents `countryId`, `pagePath` (without query string), and `screenPageViews`: https://developers.google.com/analytics/devguides/reporting/data/v1/api-schema. `runReport` supports dimension pairs and rows, with `analytics.readonly`: https://developers.google.com/analytics/devguides/reporting/data/v1/rest/v1beta/properties/runReport. The exact pair/metric compatibility has not been tested against live properties; Google rejects invalid combinations. Fail closed if unauthorized, incompatible, timed out, rate limited or malformed; do not replace with zero. See https://developers.google.com/analytics/devguides/reporting/data/v1/rest/v1beta/properties/checkCompatibility.

## Data boundaries
- One manually selected authenticated Cansu property per request; existing Google read-only connection, exactly one OAuth refresh and one aggregate report call, no auto polling, no extra GA4 calls until user clicks, no new scope, quota/spend promises, D1/Neon query, permanent storage or analytics events. Existing root middleware authenticates Cansu session; endpoint additionally checks canonical host and same-origin headers. API response no-store.
- Period 7 or 30 days ending yesterday, property reporting timezone if returned. Report only up to 100 rows ordered by repeated page views, local country and path filtering only over that returned subset. GA4 may still revise recent dates; not a count of unique people, landing sessions or sales. Do not sum into D1.
- Never expose arbitrary provider path labels. Static canonical public sitemap path inventory checked 2026-12-24 via non-executing public GET. Exact path match, ASCII path only, no query/hash, account/admin/login/private/checkout/order/user/api/Cansu paths excluded. Refresh reviewed inventory with future releases; missing paths are deliberately omitted, never counted as zero. No personal URLs or raw referrers, query strings, IPs, identifiers, custom event values or cookies returned. Country IDs only. The 5 pageview minimum is an extra row visibility restriction, not evidence of five people or a guarantee of anonymization.
- Report coverage flags `subjectToThresholding`, `samplingMetadatas`, `dataLossFromOtherRow`, `rowCount` vs returned row limit, and omitted low-count or unlisted row counts separately. Empty valid report gives no rows; errors give unavailable. No invented counts or rows.

## Current source dimensions, not interchangeable
| Source | Existing country | Existing page | Country × page |
|---|---|---|---|
| D1 anonymous `/api/sources?version=summary` | Top 20 grouped country counts, best-effort geo writes | Top 20 grouped path buckets | Impossible retrospectively: two independent aggregate tables. D1 site/date filter already works; no new reads. |
| D1 consented v3 `first_party_sessions_v2` | Stored country | Stored landing-path bucket | Possible future grouped query but existing GET only top 12 source labels + session total. Explicit consented-only denominator, low-cell privacy necessary; not implemented. |
| GA4 `/api/ga4` | No dimension, only period totals | No dimension | Proposed isolated manual report only. |
| GSC `/api/gsc/seo` | None | 30-day top pages; report uses finalized search clicks/impressions | Official Search Analytics supports country/page grouping; additional query only, not implemented. |
| Umami `/api/umami` | None | None; period totals | Separate provider report capability to verify, not queried or inferred. |
| Clarity `/api/clarity` | Device export only | Device export only | Export API date/dimension limits, quota; no additional queries. Validate support before selective country/URL export; not inferred. |
| Cloudflare `/api/overview` | 24h request/byte countryMap | No URL report | No pairing in existing query. Requests are not pageviews. |
| Bing Webmaster draft #154 | None | Weekly top page subset, provider traffic/crawl data | Not implemented; no actual authorization. |
| Yandex Webmaster draft #152 | None | Site summary/all-query search history; no page breakdown | Not implemented; no actual authorization. |

Mount `Ga4GeoPagePanel.astro` in the GA4 panel of the separate Cansu redesign after imports are reconciled. This feature is not automatically active. No code deployment; dependency security gate stays in force.

## References
Sitemap sources: ctseg (1286 paths): https://ctseg.com.tr/sitemap-index.xml, https://ctseg.com.tr/sitemap-0.xml; qct-commerce-tr (354 paths): https://qctcommerce.com/sitemap-index.xml, https://qctcommerce.com/sitemap-0.xml; qct-studio (204 paths): https://qctstudio.com/sitemap-index.xml, https://qctstudio.com/sitemap-0.xml; teyfikgokdemir (191 paths): https://teyfikgokdemir.com/sitemap-index.xml, https://teyfikgokdemir.com/sitemap.xml; mythborn (191 paths): https://mythborn.co/sitemap.xml; qctone (124 paths): https://qctone.com/sitemap-index.xml, https://qctone.com/sitemap-0.xml.
Google reports and limitations: https://developers.google.com/analytics/devguides/reporting/data/v1/reporting-data-expectations and https://developers.google.com/analytics/devguides/reporting/data/v1/rest/v1beta/ResponseMetaData.
