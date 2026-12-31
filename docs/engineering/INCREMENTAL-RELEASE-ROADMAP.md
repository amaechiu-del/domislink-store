# Approved incremental release roadmap — 2026-12-03

Owner approval: deploy now, connect existing Pay, and release incrementally as development proceeds. This supersedes the requirement to finish all 200 batches before deployment, not security or financial acceptance gates.

## Release sequence
1. Recover and verify existing Store frontend build; inspect existing Cloudflare deployment ownership before changing configuration.
2. Deploy catalog-preview release to webstore.domislink.com using existing infrastructure. Clearly identify demo inventory; checkout disabled.
3. Connect server-side Store integration to existing pay.domislink.com and sso.domislink.com. Reuse Pay catalog, service identity, idempotency and verified status contracts. Never expose secrets or accept client prices.
4. Implement persistent catalog, merchant ownership, orders, D1/R2 fulfilment and verified purchase entitlements. Enable checkout only after authenticated sandbox and fulfilment acceptance, with separate explicit approval for live payments.
5. Continue CA-EXEC001–200 in dependency-ordered batches; independently release accepted increments without waiting for unrelated blockers.

## Release gates
Build → Test → Commit → Deploy → Verify → Continue. Record exact commit, observed tests, deployment target, health checks and rollback reference. Maximum five repairs per batch. No fabricated evidence. Preserve existing services, no competing repositories or payment engines, no paid infrastructure or unauthorized remote migrations. Stop or roll back failed releases.

## Candidate configuration (unverified)
Branch review/ca-com0001-0030-store; frontend root apps/web; npm run build; output dist; Node 22.16.0. Confirm lockfile, build, existing hosting type and domain ownership before release. Do not create a competing deployment.

## Current gates
Authenticated Cloudflare access and actual frontend build verification pending. Store checkout integration not mounted. No deployment or live payment activation verified. Earlier reported local pricing test result requires independent runtime revalidation. Continue independent implementation while deployment access is pending.

## December 28 update
Review branch now includes 21 local migration files, merchant onboarding/access, stock, review, sandbox checkout, buyer fulfillment and immutable merchant asset revisions. Central Registry bootstrap manifest and guarded reader use the existing central service. Hosted preview, staging bindings, SSO registration, migration acceptance and production deployment remain unverified. Native Android packages are excluded: the Store is an installable browser PWA.

### December 28: product discovery batch
- Merchant draft editing now supports bounded plain-text descriptions and a shared category taxonomy. Submissions snapshot both fields; independent reviewers see exactly what was submitted.
- Buyer catalog filters by category, country, currency and literal title/description search. Saved items display current approved metadata; unavailable items hide it.
- Local schema migration 0024 is additive. Existing items retain their identifiers, amounts, visibility and grants. Apply only to the approved staging target after checking its ledger; no remote migration was run here.
- No change to payment flags, central service permissions, production deployment or hosted SSO acceptance. The guarded Pages preview job still requires a configured Pages token and explicit preview-enable repository variable.

### December 28: global account onboarding and independent account readiness
- Existing Central SSO authorization-code/PKCE login remains the only identity path. Under explicit staging configuration `enableBuyerEnrollment: true`, a verified subject with a verified email and no existing membership may opt in with Join Store. No password or local identity is created; no merchant or reviewer privilege is granted. Inactive memberships and orphaned privilege records cannot be activated through enrollment.
- The new `/ready/account` reports account configuration/schema only, not live SSO acceptance. Full `/ready` remains subject to commerce readiness checks. This enables incremental account testing without requiring Pay or R2 availability.
- Enrollment uses the existing membership table, requiring no additional migration. The flag remains off by default. Hosted SSO audience, callback and tenant ownership still require acceptance on the existing staging Worker.

### December 28: safe quote review and cancellation
- New checkout admission rechecks the original product identity, country, enabled status, amount and currency, including non-sandbox catalog rows, before starting a Pay request. Already-admitted orders retain their idempotency and verification contract; stale unbound quotes cannot open a payment.
- Buyers may cancel their own unstarted quote without deleting history or issuing a refund. Admission and cancellation are mutually exclusive; any existing checkout session or bound intent blocks cancellation. Cancelled quotes remain in buyer history but not merchant order/fulfillment totals.
- Browser verifies the returned quote against its requested order, market and SKU, highlights price changes, and hides checkout for cancelled quotes. Migration 0025 is additive, local only; no production or Pay flags changed.

### December 28: public discovery without commerce activation
- Existing merchant submissions can opt into display of reviewed title, description, category and listed price. Independent reviewers publish or pause only approved consented snapshots. Optimistic revision checks prevent stale changes, an audit table records visibility changes, and managed merchant suspension pauses publication without automatic republishing.
- Anonymous `/v1/store/public-catalog` is fixed to the configured Store tenant, independently gated by `STORE_PUBLIC_CATALOG_ENABLED` (default off), read-only, no-store, and returns only allowlisted public metadata. No buyer subjects, merchant identities, payment identifiers, private file references, or sandbox checkout links are returned.
- The mobile PWA shows published products separately from the clearly marked demo shop. The public showcase is informational, not checkout. Migration 0026 is local-only until an approved staging ledger is verified.
