# Native Meta social metrics in Cansu

This is a manually requested, owner-session-only account-level report, separate from D1 consented referral counts. API route `GET /api/meta/social?site=<fixed-site-key>`; no write, login callback, messages, ads, publishing, demographic breakdowns, account discovery, post content or automatic polling. LinkedIn remains a separate enrollment. Six configured property keys allowed; only explicitly mapped provider accounts are queried.

## Enrollment (owner only, never paste credentials into chat/PR/logs)
Configure encrypted Cloudflare Pages Secret `META_SOCIAL_ACCOUNTS_JSON` (one approved mapping per site, no duplicate platform IDs). Example structure only, with nonfunctional placeholders:

```json
[
  {"site":"qct-studio","facebook":{"pageId":"<verified Facebook Page numeric ID>","accessToken":"<Page access token>"},"instagram":{"accountId":"<verified professional IG numeric ID>","accessToken":"<IG user access token>","login":"instagram"}},
  {"site":"qct-commerce-tr","facebook":{"pageId":"<verified Page ID>","accessToken":"<Page token>"}}
]
```

Omit the platform field (not empty or fabricated) until verified.

**Independent Instagram enrollment (recommended):** set a second encrypted Pages secret `META_SOCIAL_INSTAGRAM_ACCOUNTS_JSON` containing only rows shaped as `[{"site":"qct-studio","instagram":{"accountId":"<verified numeric ID>","accessToken":"<Instagram User token>","login":"instagram"}}]`. Do not read, replace or decrypt the existing Facebook secret. The server merges approved property mappings only; duplicate Instagram site entries or IDs across either binding are rejected without overwriting. If the additive secret is invalid or ambiguous, Instagram is marked configuration-invalid and Facebook reading continues. Existing legacy combined mappings remain supported when the additive secret is absent. Remove only the relevant mapping to stop that account's reports.

 Facebook Page token requires `pages_read_engagement`, `read_insights`, and the ANALYZE Page task; enrollment may need `pages_show_list`. Instagram Login uses Instagram User token, `instagram_business_basic` and `instagram_business_manage_insights`, professional account and appropriate app access. Alternative `login:"facebook"` uses Facebook User token, `instagram_basic`, `instagram_manage_insights`, `pages_read_engagement`. If role granted via Business Manager, Meta documents additional ads permissions; do not use that route in this read-only integration. Prefer Instagram Login. Do not request ads/publish/message scopes or app-wide business permissions. Standard app access for only own/managed accounts added to app; advanced access may be necessary for other accounts, which this first increment does not support. Owner must independently validate app permissions/account mapping and expiry before saving; no tokens need to be shared here.

Optional `META_SOCIAL_APP_SECRET` encrypted binding (same Facebook app for all graph.facebook.com tokens), if app requires appsecret_proof. Generates HMAC server-side. Instagram Login does not use that Facebook app secret. Always send tokens in authorization header, never URLs. Revoke/replace within Meta and update encrypted config if needed; no refresh flow in this increment. Remove mapping to stop all requests.

## Metric definitions and limits (Meta Graph API v27.0)
- Facebook Page `followers_count` snapshot; `page_total_media_view_unique` = unique media viewers (not a fake equivalent of deprecated page_impressions_unique); `page_post_engagements` = post engagements. Use latest provider-reported weekly bucket and exact UTC end time, never sum weekly or unique buckets.
- Instagram `followers_count` snapshot; `reach` = estimated unique accounts reached; `total_interactions` = total content interactions. Request total_value on explicit seven completed days ending two days before today's UTC boundary because data may be delayed up to 48h. Retain explicit requested dates, do not sum daily unique reach. Meta may include boosted content; do not infer organic only or sales.
- Null/absent metrics, insufficient audience, invalid/expired token, permission denial, rate limit, unsupported metric or network failure are separate statuses. Numeric zero only when actually reported.
- Cache aggregate-only responses, no raw provider body/account IDs/tokens/logging or paging links. Per selected mapping digest cache ≤15 minutes; short error cache. At most six GET requests, 4s request deadline and no redirects (manual compatibility; explicitly block 3xx). No public access. No live metrics have been verified merely by deploying code. No costs/integration entitlement promised.

Official references: [IG insights and permissions](https://developers.facebook.com/documentation/instagram-platform/insights), [IG metric reference](https://developers.facebook.com/documentation/instagram-platform/api-reference/instagram-user/insights), [IG user fields](https://developers.facebook.com/docs/graph-api/reference/shadow-ig-user), [Facebook Page insights](https://developers.facebook.com/docs/graph-api/reference/insights), [Meta Insights setup](https://developers.facebook.com/docs/insights/get-started), [Graph API versions](https://developers.facebook.com/docs/graph-api/changelog/versions).
