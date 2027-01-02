# Existing Webstore public catalogue gateway

The one public route is `GET /v1/store/public-catalog`. The Pages Function uses the existing Store Worker's public projection, never buyer, merchant administration, identity, Pay, R2 or direct database access. It forwards only normalized market, category, currency, search, cursor and optional approved agent slug. Browser cookies, authorization, origin and tenant input are not forwarded. The response is bounded to 128 KiB, timed out at 4 seconds, validated, stripped to public fields and explicitly no-store/checkout-disabled.

Configuration defaults to unavailable (HTTP 503 JSON). Enable only after independent verification of an already-existing Store Worker service and its exact isolated tenant/D1 configuration, public catalogue flag and approved-public publication policy:
- `STORE_CATALOG_API`: Cloudflare Pages service binding to the existing Store API Worker in the intended environment. No public HTTP fallback.
- `STORE_PUBLIC_CATALOG_GATEWAY_ENABLED=true`: explicit deployment environment flag.
- `STORE_PUBLIC_CATALOG_GATEWAY_MODE=preview` on the isolated preview; accepts immutable preview host only. `production` accepts only https://webstore.domislink.com. Never configure preview with a production Worker or database.

The review workflow reads the current Pages project configuration via its existing scoped Pages token; it reports only presence and approved enum states. It deploys a disabled/unbound review preview only when no catalogue service binding or enabling flag is present, and then checks 503 JSON, invalid scope 400, exact static assets and unchanged canonical production deployment. `_routes.json` is generated in the validated preview upload directory to invoke only this path. No production release, Pages binding change, new Worker, new database, storage change, publication approval, SSO, checkout or payments are included. Production activation and actual published rows remain unverified until the existing Worker and its binding/tenant are verified with an appropriate scoped read-only inventory.

Official Cloudflare routing: https://developers.cloudflare.com/pages/functions/routing/
Service bindings: https://developers.cloudflare.com/pages/functions/bindings/
