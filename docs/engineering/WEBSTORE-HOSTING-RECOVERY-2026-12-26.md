# Webstore hosting recovery — 2026-12-26
- Existing project: domislink-store; production hostname webstore.domislink.com. Do not change store.domislink.com (Aviation).
- Production main currently contains no frontend. Restore using the existing review/ca-com0001-0030-store branch and cumulative buyer-receipts patch, not a new repository.
- Static preview: root = repository root, build = `npm ci && npm run build` (or Pages automatic install plus `npm run build`), output = `apps/web/dist`. Build performs an explicit entry/assets check. Avoid project-wide changes until production branch availability is reconciled.
- Deployment target for initial verification: existing Pages project, non-production branch store-static-acceptance. Do not promote a preview before checking hosted root and assets.
- No VITE_STORE_OIDC_CLIENT_ID or VITE_STORE_SANDBOX_CHECKOUT variables for this read-only candidate. All catalogue products identified as demo, checkout unavailable. No API deployment, migrations, live payment integration, authentication or new storage.
- Local build after upgrading Vite to 7.3.8: 40 tests pass, lint pass, npm audit 0. Fresh browser test blocked by missing Chromium executable in test environment; previous buyer-receipts browser acceptance is not hosted acceptance.

## Preview build recovery (05:52 WAT)
- Owner confirmed Pages build settings: repository root, `npm run build`, `apps/web/dist`; preview branch allowlist includes `review/ca-com0001-0030-store`. Production branch `main` and its automatic deployment setting are unchanged.
- The tested source at `8c428bc4f5d22b0d07e4a7150af7dced61d2b928` adds a Cloudflare-only guard and three regression tests (43 total passed); lint, build and audit passed. This documentation-only commit triggers the newly enabled preview without changing the compiled assets.
- Inspect the resulting preview deployment and its commit, homepage and asset responses; no production promotion, checkout, SSO activation, migrations or data changes are included.
