# Cansu · Yandex Webmaster (read only)

The separate SEO panel requests one report manually, not as part of the 5-minute dashboard refresh. There are no indexing, verification, sitemap, or recrawl write operations. It does not modify visitor measurement, D1 traffic collection, or Neon/Umami usage. As with existing dashboard routes, the authenticated Cansu middleware protects this endpoint; the handler additionally refuses non-Cansu and cross-origin requests.

## Authorization
Create/authorize a Yandex OAuth app for the account holding the six verified host properties. Request the data-reading access `webmaster:hostinfo` first; do not add verification/write permissions as speculative fallbacks. The official general OAuth guidance lists both hostinfo and verify for full API usage, so confirm read-only authorization actually works in the owner-approved test. Configure **only** the resulting owner-approved token as the secret `YANDEX_WEBMASTER_TOKEN` in Cloudflare Pages production project `teyfikgokdemir`. Never place it in source, logs, screenshots, or chat. Without the secret, the UI reports unavailable without sending any upstream calls.

## API and coverage
* [OAuth](https://yandex.com/dev/webmaster/doc/en/tasks/how-to-get-oauth)
* [User](https://yandex.com/dev/webmaster/doc/en/reference/user), [hosts](https://yandex.com/dev/webmaster/doc/en/reference/hosts)
* [Site summary](https://yandex.com/dev/webmaster/doc/en/reference/host-id-summary), [query history](https://yandex.com/dev/webmaster/doc/en/reference/host-search-queries-history-all)
* Hosts are matched by exact HTTPS apex origin in the provider's verified host list: ctseg.com.tr, mythborn.co, qctcommerce.com, qctone.com, qctstudio.com, teyfikgokdemir.com. HTTP/www/other properties are not mixed.
* Summary measures search inclusion, excluded pages, SQI. Provider does not state a data publication timestamp in the summary, so the UI explicitly does not equate fetch time to data freshness.
* Query history requests 30 Moscow-calendar dates ending three days ago; it reports totals of days returned, number of days present and last date returned, not assumed zero for missing dates. Google and Yandex totals remain separate. No visitor records or search terms are exported.
* Read-only API uses a shared 12s timeout, maximum 14 requests in one refresh (user, host list, summary + aggregate query history for six verified sites), no retry on 429. Best-effort six-hour edge cache keyed by digest of secret; token rotation cannot reuse a previous cached response. This is not a globally enforced rate limit across edge locations. No D1/Neon cache storage or background scheduler changes. Authentication/authorization and quotas must be validated in preview using only an explicitly approved secure token before any deployment.
