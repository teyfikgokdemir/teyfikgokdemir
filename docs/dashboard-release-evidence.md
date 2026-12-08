# Cansu: identifying the live release

A GitHub Actions build is a CI result, not a deployment. Dashboard cards show a release as verified only when Cloudflare’s canonical production deployment matches the current full GitHub main SHA, or, for Mythborn, when the production origin reports the expected commit in its release tag. Missing, untagged or unavailable records remain unverified; an older/different commit is displayed separately.

Pages status requires optional encrypted account-scoped **Pages: Read** tokens, configured only in the private dashboard project:
- `CF_PAGES_RELEASE_READ_TOKEN`: account holding the portfolio, CTSEG, QCT Commerce and QCT Studio Pages projects.
- `CF_PAGES_RELEASE_READ_TOKEN_QCTONE`: separate account holding QCTONE.

Do not copy either token to source control, client JavaScript or build output. Existing site health checks continue to work without the binding. Test locally with `node --experimental-strip-types --test tests/dashboard-production.test.mjs`; that suite mocks GitHub and Cloudflare and makes no live requests.
