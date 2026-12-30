# Read-only hosted Webstore pilot preflight

No deploy, storage write, migrations, credential creation or payment operation.
Run Node 24 from the repository root. Anonymous checks only:

    npm run verify:hosted-store

A blocked result and nonzero exit are expected without existing read access.
For the exact static review build, build without account/checkout fixture
variables, then supply the exact review SHA and artifact directory:

    npm run verify:hosted-store -- <review-commit-sha> apps/web/dist <existing-staging-config.json>

Set existing scoped read credentials through your private shell/approved secret
mechanism, not chat or the config file:

- STORE_PAGES_READ_TOKEN: existing primary Cloudflare account Pages Read.
- STORE_WORKERS_READ_TOKEN: existing isolated account Workers Scripts Read,
  D1 Read, and R2 metadata Read, with access limited to the actual staging
  account where possible.

No new tokens or resources are created by this command. Config is the input to
scripts/store-staging-config.mjs plus workerOrigin (the existing staging
DomisLink custom domain). Supply only observed existing account/Worker/D1/R2
and sandbox Pay service identifiers and explicitly authorized tenant, SSO and
owner client/subject identifiers. Do not guess, reuse production resources,
or include secret values. Require enableSandboxCheckout, enableMerchantAssets,
enableResellers, enableResellerFinance and enablePilotReadiness true only on
the isolated, separately authorized candidate. All defaults remain disabled.

The command checks the exact successful Pages deployment on the existing
domislink-store project and review branch, verifies the nine static assets
byte for byte, checks Worker bindings and secret presence by name (not value),
matches its staging custom domain and D1 identity against the inventory, and
requires managed and custom R2 public access disabled. It then checks anonymous
health, account/pilot readiness and unauthenticated session denial.

The new /ready/pilot endpoint is opt-in, sandbox only, and reports configuration
and read-only schema/storage readiness, not successful SSO, Pay or delivery.
It reads no private products and creates no probe object. Every hosted sign-in,
sandbox payment, private file delivery and refund test still requires separate
authorized staging acceptance. The command never claims release acceptance.

Official Cloudflare read contracts:
https://developers.cloudflare.com/api/workers/domains/methods/list/
https://developers.cloudflare.com/workers/configuration/multipart-upload-metadata/
https://developers.cloudflare.com/api/r2/buckets/domains/managed/
https://developers.cloudflare.com/api/r2/buckets/domains/custom/methods/list/
