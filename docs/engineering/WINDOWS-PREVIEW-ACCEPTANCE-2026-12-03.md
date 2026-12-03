# Windows preview acceptance — 2026-12-03

Evidence: owner-supplied PowerShell transcript, commit 37c70a73ca9e614d6d70d60540408bd648f52161. Node v24.22.2, npm 11.21.1. npm ci installed 171 packages. Vite 7.3.7 transformed 28 modules and built in 2.14s. Output index.html 648 bytes, CSS 19.43 kB (gzip 5.22), JS 156.28 kB (gzip 50.13). npm run test:commerce: 6 pass, 0 fail, 162.382 ms. Preview server started at 127.0.0.1:4173; browser rendering not independently verified.

Security gate: npm reported 13 vulnerabilities (2 low, 2 moderate, 6 high, 3 critical). Obtain npm audit and npm audit --omit=dev reports, triage exposure and remediate before public release. Do not use forced dependency upgrades. Existing Cloudflare hosting ownership and authentication pending. No deployment or Pay connection verified. This transcript establishes actual Windows acceptance of the pricing tests, not D1 or payment integration.
