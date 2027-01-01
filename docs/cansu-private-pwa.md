# Cansu private install shortcut
This is an opt-in, credential-protected manifest and icon set for the Cansu dashboard origin only.
No portrait, real session, private data, key, token or namespace ID belongs in this public repository.
## Deployment prerequisites
- Separate private Workers KV namespace, not shared with analytics or GSC.
- Store three PNG values under fixed keys portrait-180.png, portrait-192.png, portrait-512.png. Verify sizes and hashes privately before enabling any binding.
- Only after owner approves live release: bind namespace to CANSU_PWA_ICONS in the production Pages environment, preserving all existing configuration and bindings. Do not bind to preview. Keep the namespace ID out of this public repository.
- The dashboard adds the credentialed manifest and Apple touch icon only after the existing authenticated Cansu route check and only when the production binding exists. Without binding the ordinary dashboard remains usable; private endpoints fail closed.
- Existing authentication and session lifetime remain unchanged. Logged-out launch returns existing login screen. A browser/OS that omits session credentials from manifest/icon requests cannot install the private icon; never weaken protection for installability. Real hardware testing is necessary.
- No service worker, background synchronization, offline dashboard data, queued actions, or changes to analytics. Internet is required. Device OS may retain a chosen home-screen icon locally after installation; this is intentionally different from server/browser dashboard-data caching.
## Validation
Run `node --test tests/cansu-private-pwa.test.mjs` with synthetic session and KV fixtures. No real data, OTP, provider requests, or portrait required. All alternate hosts and unauthenticated paths must deny, and public routing/measurement assets must remain unchanged. After release, check logged-out HEAD/GET deny without redirect or leaking image; authenticated device check only through owner-provided session. Production root still redirects logged-out users to login.
