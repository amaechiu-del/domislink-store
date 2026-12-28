# DomisLink Webstore deployment

Existing Cloudflare Pages project: `domislink-store`. Canonical hostname: `webstore.domislink.com`. Do not change the separate `store.domislink.com` application.

Build from repository root with Node 22.12+ and npm: `npm ci`, `npm test`, `npm run lint`, `npm run build`. Pages output: `apps/web/dist`. Verify the exact branch deployment URL, root, hashed assets, manifest, service worker and icon before promoting. Existing review branch: `review/ca-com0001-0030-store`; production branch: `main`. Do not change primary branch or deploy production merely to repair a preview.

Preview builds leave `VITE_STORE_OIDC_CLIENT_ID` unset and `VITE_STORE_SANDBOX_CHECKOUT` off. Use the existing Central SSO registration and exact callback for authenticated acceptance; don't expose payment service credentials or administrative interfaces. Store API uses Cloudflare D1 and private R2. Never migrate or enable checkout solely to publish a catalog preview.

## Account acceptance

Webstore is an Android-lookalike browser PWA only; no native Android APK. Register an existing Central SSO public client with the exact HTTPS /account callback and set the matching frontend and Worker client IDs. The same-origin Worker must serve GET /v1/store/session to verify active membership before private UI is shown. Anonymous, expired and wrong-client tokens must return 401, service outages 503, and valid members 200 with only an authenticated flag and sandbox capability. A static SPA fallback is not a valid session response. Confirm two isolated buyer identities and a merchant through the existing authorized staging deployment; do not turn on checkout just to verify sign-in.

## Merchant onboarding and publication

Migration 0017 adds tenant-scoped merchant applications and atomic owner grants on reviewer approval. Apply it first to an isolated, authorized Store staging database; it has not been applied remotely. The applicant must have active Store membership; authorized reviewers cannot approve their own application. Approval is not identity verification. Publication readiness uses recorded Pay sandbox observations, exact price/currency and SKU collision checks; the existing publication operation revalidates readiness. No new payment provider or production catalog mutation is enabled by this batch.

Migration 0018 records reviewer-only suspension/reactivation of approved, single-owner merchant accounts. A revision-checked event atomically changes owner access and pauses that merchant's sandbox listings; reactivation does not republish. Past orders and purchase grants are retained. Before staging acceptance, verify concurrent/stale revisions, foreign tenant/self-reviews, paused-listing checkout retries, and explicit re-publication. Catalog search is authenticated and country/tenant-scoped. Digital delivery status distinguishes unverified payment, a missing merchant file, claim required, recorded grant, and revocation; downloads still require current Pay verification and a matching private R2 object version, checked again against the grant before returning bytes. No remote migrations, live checkout, or changes to existing storage are implied.
