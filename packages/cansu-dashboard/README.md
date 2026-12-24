# Cansu independent candidate — do not publish automatically

This package emits Cansu's approved PR157 frontend directly from its source templates and ES modules, using Node standard library only. It does **not** execute Astro, SVGO, the personal site build, or its lockfile. The existing personal-site project remains unchanged. The package's sole npm dev dependency is pinned Playwright Core for browser fixtures; there are no runtime or build npm dependencies.

## Reproduce

Use Node `22.24.0` (`.node-version`). From **repository checkout**, not from a copy of only the package:

```sh
cd packages/cansu-dashboard
npm ci --ignore-scripts
npm audit --audit-level=high
npm run build
npm test
npm run test:browser
```

`npm run build` reads exactly twelve direct source files in the parent checkout. The emitter is deliberately limited to the approved templates; unknown dynamic expressions/components or CSS rules fail closed. It strips existing client TypeScript annotations using Node's strip-only API, scopes only the existing component stylesheet rules, keeps direct scripts/collectors unchanged except explicit new-security UI states, and records SHA-256 source/output hashes in `build-manifest.json` **outside** public dist. No generated HTML is checked in. No live requests, credentials, database replication, or migrations are needed for these tests. Browser fixture routes intercept all requests and use synthetic values.

The independently extracted backend intentionally holds NEW Google enrollment (old token exchange requires security review), while existing authorized GA4/GSC report reads remain unchanged. The frontend therefore does not advertise new connection as working. Existing login request/verify behavior and codes are unchanged, with an explicit response message for the new backend verification throttle and temporary unavailability.

## Candidate separate Pages build configuration (not applied here)

- Repository: existing repo checkout. **Separate new Pages project**, never the existing shared personal/Cansu project.
- Root directory: `packages/cansu-dashboard`. Output: `dist`.
- Framework: none. Build command: `npm run build` (or `node build.mjs`).
- Build image V3, `NODE_VERSION=22.24.0` (docs support exact version and `.node-version`); `SKIP_DEPENDENCY_INSTALL=1` for deployment build **only**, because no runtime/build modules are installed. The independent CI still installs and audits the full test lock.
- Root `functions/` adjacent to `dist/`; Cloudflare Pages Functions source bundling is platform-managed. Its actual deployment compile/runtime behavior must be verified before any cutover. `dist/_routes.json` requires every asset request to invoke middleware. Set **Fail Closed** explicitly, never Fail Open. Do not attach a custom host or production bindings for unapproved preview.
- See `docs/backend-deployment.md` and `docs/release-validation.md` for credential, auth, migration and release gates. New migration 0006 is reviewed draft only; no production execution.
- Use only the independently validated branch/commit for any authorized new deployment. Existing personal site's build, root npm security gate, and production configuration remain untouched. Upstream dependency failure in old shared repo is not waived.

[Cloudflare Pages build image](https://developers.cloudflare.com/pages/configuration/build-image/) · [Pages monorepos](https://developers.cloudflare.com/pages/configuration/monorepos/) · [Functions routing](https://developers.cloudflare.com/pages/functions/routing/)
