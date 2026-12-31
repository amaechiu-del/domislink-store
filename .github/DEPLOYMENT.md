# DomisLink Webstore deployment

Existing Cloudflare Pages project: `domislink-store`. Canonical hostname: `webstore.domislink.com`. Do not change the separate `store.domislink.com` application.

Build from repository root with Node 22.12+ and npm: `npm ci`, `npm test`, `npm run lint`, `npm run build`. Pages output: `apps/web/dist`. Verify the exact branch deployment URL, root, hashed assets, manifest, service worker and icon before promoting. Existing review branch: `review/ca-com0001-0030-store`; production branch: `main`. Do not change primary branch or deploy production merely to repair a preview.

Preview builds leave `VITE_STORE_OIDC_CLIENT_ID` unset and `VITE_STORE_SANDBOX_CHECKOUT` off. Use the existing Central SSO registration and exact callback for authenticated acceptance; don't expose payment service credentials or administrative interfaces. Store API uses Cloudflare D1 and private R2. Never migrate or enable checkout solely to publish a catalog preview.

## Account acceptance

Webstore is an Android-lookalike browser PWA only; no native Android APK. Register an existing Central SSO public client with the exact HTTPS /account callback and set the matching frontend and Worker client IDs. The same-origin Worker must serve GET /v1/store/session to verify active membership before private UI is shown. Anonymous, expired and wrong-client tokens must return 401, service outages 503, and valid members 200 with only an authenticated flag and sandbox capability. A static SPA fallback is not a valid session response. Confirm two isolated buyer identities and a merchant through the existing authorized staging deployment; do not turn on checkout just to verify sign-in.

## Merchant onboarding and publication

Migration 0017 adds tenant-scoped merchant applications and atomic owner grants on reviewer approval. Apply it first to an isolated, authorized Store staging database; it has not been applied remotely. The applicant must have active Store membership; authorized reviewers cannot approve their own application. Approval is not identity verification. Publication readiness uses recorded Pay sandbox observations, exact price/currency and SKU collision checks; the existing publication operation revalidates readiness. No new payment provider or production catalog mutation is enabled by this batch.

Migration 0018 records reviewer-only suspension/reactivation of approved, single-owner merchant accounts. A revision-checked event atomically changes owner access and pauses that merchant's sandbox listings; reactivation does not republish. Past orders and purchase grants are retained. Before staging acceptance, verify concurrent/stale revisions, foreign tenant/self-reviews, paused-listing checkout retries, and explicit re-publication. Catalog search is authenticated and country/tenant-scoped. Digital delivery status distinguishes unverified payment, a missing merchant file, claim required, recorded grant, and revocation; downloads still require current Pay verification and a matching private R2 object version, checked again against the grant before returning bytes. No remote migrations, live checkout, or changes to existing storage are implied.

Migrations 0019–0020 introduce immutable merchant attribution on new sandbox orders and private, submission-scoped digital assets. No historical attribution is guessed. The dashboard reports recorded sandbox orders and verified/refunded amounts by currency and market, not settlements or revenue. Merchant uploads use the existing private STORE_DOWNLOADS binding; a unique server-generated object key, bounded 5 MB body, exact filename and ETag checks are enforced. Enable STORE_MERCHANT_ASSETS_ENABLED=true only in isolated sandbox alongside the existing sandbox Pay binding after staging acceptance. Authorized independent catalog reviewers inspect attachments and approve the exact immutable object; a buyer claim for a newly attributed merchant order cannot access a legacy product-wide file or another merchant's asset. Existing grants and legacy orders are preserved. Test storage absence, cross-tenant access, reviewer self-review, concurrent upload, and refund reconciliation before enabling. No remote database or R2 mutation was performed by construction.

Migration 0021 preserves all original merchant files and copies their metadata into an immutable revision history. Uploads require the current revision (zero on first upload); only one pending revision is allowed. Reviewers approve or reject the exact revision, and new orders pin the current approved version. A pre-approval order without a pinned revision receives the first approved version; an existing grant never changes. Buyers can retry fulfillment to get a verified delivery status, while the merchant queue exposes no buyer identity or storage keys. All changes remain sandbox-only for merchant uploads and sales. No remote migrations or file writes were executed by this build.

The integration manifest was generated with the existing Central Services Registry bootstrapper at 7f9d567840f1b0c17c6757dfa960e9b0fdd6d27c. The optional Registry adapter verifies only this application's canonical record using a dedicated SSO client credential, the existing Registry service binding and services:read. Do not reuse Pay credentials or enable the adapter until the service binding and actual issuer scope are verified. No Registry registration or other central-service changes were performed.

Rollback note: the original 0020 table is retained for evidence, but a pre-0021 Worker must not be redeployed after revision writes begin because it does not honor pinned order revisions. Disable new uploads/checkout and retain the revision-aware serving code when recovering. Verify migrated records and older grants before using the new feature.

Migration 0022 attaches locale and currency preferences to existing verified Store buyer memberships (no new identity service). The app vendors the Central Registry's existing language/currency adoption SDK at commit 5d7d8e33aabd7f6433bc13196cb9f72ffe823f9d, branch construction/global-app-integrations-i18n-v1. Only English is a complete reviewed Store UI; planned locales can be saved but explicitly fall back. Currency preference filters exact catalog currencies; Pay never receives a converted or client-supplied price. Cross-app preference sync remains unverified; no shared profile contract was found to activate it.

Branding Central README (blob 2a018d04b77861ef9502808b243de79cd6542c9c) directs apps to retain existing visual identity until reviewed adoption. The existing Webstore wordmark is reused throughout the storefront/account surfaces; no invented central palette or replacement logo is introduced. Central approved assets remain pending.

Review-only GitHub validation runs tests, lint, both preview builds and dependency audit without deployment, artifact upload, or credentials. It does not establish hosted Pages acceptance or remotely applied migrations.

Migration 0023 adds buyer-only saved products scoped to market and tenant. Listed prices are read fresh from the currently visible catalog. Paused or unavailable listings do not expose stale price/title, and removal never changes the catalog. The optional Communications service binding uses the existing private `POST /v1/email/consent/preflight` contract for a configured Webstore audience. Only Store reviewers receive validated aggregate consent counts. No recipient addresses are sent, consent is not inferred, and no messages are dispatched.

### Restore the existing Pages preview from GitHub
Review validation now includes a guarded optional preview upload job. On the existing repository, set Actions repository secret `STORE_PAGES_PREVIEW_TOKEN` to the scoped Pages Edit API token (never paste a value into chat), and Actions repository variable `STORE_PREVIEW_UPLOAD_ENABLED=true` only when preview publishing is intended. The next review-branch push triggers the validation then upload. The job refuses any repository, ref, account or existing project other than the exact approved Store review target; it also requires project production branch main. The static build leaves account login and checkout unconfigured. It validates the exact successful preview deployment and checks live HTML, bundled JS/CSS, manifest, worker and icon bytes against the tested artifact. It does not upload production or apply D1 migrations. A missing secret, wrong project, or unverified live artifact fails explicitly.


### Review restore and handoff checkout gate

The review branch contains the application workspaces missing from the current
main tree. A draft PR can be validated without merging; neither PR CI nor this
review candidate authorizes production restoration. Existing Pages root must
be repository root, build command npm run build, output apps/web/dist, and
review branch explicitly allowed. Keep main as production and do not redirect
its project settings to the review branch.

Migration 0031 adds an immutable nullable public product handoff ID to new
quotes, without guessing historical origins. A handoff quote must still match
its public consent, merchant, exact catalog, approved file and referring agent
curation before starting checkout or returning a pending provider URL. The
existing local order and payment reconciliation remains for historical payments;
an already issued external URL is not silently revoked by a later Store update.
Apply the migration only to an independently authorized isolated Store staging
database after local reconciliation. Once handoff quotes exist, do not roll
back to code that ignores the handoff guard; disable checkout on recovery.
