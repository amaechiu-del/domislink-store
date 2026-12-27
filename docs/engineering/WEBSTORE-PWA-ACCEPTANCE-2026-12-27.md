# Webstore PWA acceptance — 2026-12-27

Existing review branch; production remains unchanged. This is an incremental static preview of the demo catalog, not a commerce activation.

- Add standalone manifest and 192/512-pixel application icons, including a maskable icon.
- Offer the browser's app install prompt when available, otherwise provide browser menu guidance.
- Install an offline screen with only the public icon and offline document cached. Root navigation remains network-first. Account, API, checkout, download, query-bearing, authenticated and cross-origin requests are not intercepted. Never store private records or API responses in service-worker caches.
- Retain existing local demo cart and disabled checkout. No D1/R2 migrations, new infrastructure, payment activation or backend changes.
- Local validation: lint, build, 47 Node tests (including four PWA regressions). Browser acceptance pending: local Chromium binary unavailable; hosted preview and production returned 404 before this batch. Test install and standalone launch on an Android device, then disconnect, reload root, verify offline screen, confirm account/API routes are not cached, reconnect and verify cart. Do not label this preview as live commerce.
- Deployment target: existing Cloudflare Pages project domislink-store, non-production review/ca-com0001-0030-store branch; build command npm run build, output apps/web/dist. No redirect, DNS or main update.
